#!/usr/bin/env python3
"""Refresh public Swiss surface-water observations and reproducible references.
Python 3.10+; no packages or credentials required. Original source responses are
cached by URL/request hash. Failed sources retain their last successful import.
"""
import argparse,calendar,concurrent.futures,datetime as dt,fcntl,hashlib,html,importlib.util,json,math,os,re,sys,tempfile,time,urllib.request
from pathlib import Path
from zoneinfo import ZoneInfo
ROOT=Path(__file__).resolve().parents[1]; CACHE=ROOT/'.data-cache'; PUBLIC=ROOT/'public/data'
HEADERS={'User-Agent':'Mozilla/5.0 (compatible; SwissHydrologyAtlas/1.0)','Accept':'*/*'}
def stamp():return dt.datetime.now(dt.timezone.utc).isoformat().replace('+00:00','Z')
def num(v):
 try:
  n=float(str(v).replace("'",'').replace(',','.').strip());return n if math.isfinite(n) and n>-999 else None
 except:return None
def text(v):return html.unescape(re.sub('<[^>]*>',' ',str(v or ''))).strip()
def iso(v):
 if v is None or v=='':return None
 try:
  if isinstance(v,(int,float)) or re.fullmatch(r'\d{10,13}',str(v)):
   return dt.datetime.fromtimestamp(float(v)/(1000 if float(v)>1e11 else 1),dt.timezone.utc).isoformat().replace('+00:00','Z')
  z=str(v).strip().replace('Z','+00:00')
  try:d=dt.datetime.fromisoformat(z)
  except ValueError:
   d=next((dt.datetime.strptime(z,f) for f in ['%d.%m.%Y %H:%M:%S','%d.%m.%Y %H:%M','%d.%m.%Y','%d/%m/%Y %H:%M'] if _date_ok(z,f)),None)
   if d is None:return None
  if d.tzinfo is None:d=d.replace(tzinfo=ZoneInfo('Europe/Zurich'))
  return d.astimezone(dt.timezone.utc).isoformat().replace('+00:00','Z')
 except:return None
def _date_ok(z,f):
 try:dt.datetime.strptime(z,f);return True
 except:return False
def lv95(e,n):
 e,n=float(e),float(n)
 if e<1e6:e+=2e6;n+=1e6
 y=(e-2600000)/1000000;x=(n-1200000)/1000000
 lat=(16.9023892+3.238272*x-.270978*y*y-.002528*x*x-.0447*y*y*x-.014*x*x*x)*100/36
 lon=(2.6779094+4.728982*y+.791484*y*x+.1306*y*x*x-.0436*y*y*y)*100/36
 return lon,lat
def atomic(p,data):
 p=Path(p);p.parent.mkdir(parents=True,exist_ok=True)
 q=p.with_suffix(p.suffix+'.tmp');q.write_text(json.dumps(data,ensure_ascii=False,separators=(',',':')),encoding='utf8');q.replace(p)
class Context:
 def __init__(self,args):self.args=args;self.raw=CACHE/'requests';self.raw.mkdir(parents=True,exist_ok=True)
 def get(self,url,payload=None,refresh=None,headers=None):
  body=None if payload is None else (payload if isinstance(payload,bytes) else json.dumps(payload).encode())
  if refresh is False and getattr(self.args,'refresh_archives',False):refresh=True
  key=hashlib.sha256(url.encode()+b'\n'+(body or b'')).hexdigest();p=self.raw/key
  if p.exists() and not (self.args.refresh if refresh is None else refresh):return p.read_bytes()
  h={**HEADERS,**(headers or {})}
  if body:h['Content-Type']='application/json'
  last=None
  for attempt in range(2):
   try:
    with urllib.request.urlopen(urllib.request.Request(url,data=body,headers=h),timeout=30) as r:b=r.read(200_000_001)
    if len(b)>200_000_000:raise ValueError('Response exceeds safe import limit')
    q=p.with_suffix('.tmp');q.write_bytes(b);q.replace(p);return b
   except Exception as e:last=e
  raise last
 def js(self,url,payload=None,refresh=None,headers=None):return json.loads(self.get(url,payload,refresh,headers))
 def txt(self,url,payload=None,refresh=None,headers=None):return self.get(url,payload,refresh,headers).decode('utf8','replace')
 def gql(self,table,where,fields,limit=10000,refresh=None):
  query='{water{observations{'+table+'(limit:'+str(limit)+((',where:'+where) if where else '')+'){'+fields+'}}}}'
  d=self.js('https://data.bafu.admin.ch/api',{'query':query},refresh)
  if d.get('errors'):raise ValueError(str(d['errors'])[:400])
  return d['data']['water']['observations'][table]
def station(key,name,waterbody,lon,lat,source,**kw):
 s=dict(id=int(hashlib.sha256(str(key).encode()).hexdigest()[:7],16),key=str(key),name=name,waterbody=waterbody or '',kind='river',longitude=num(lon),latitude=num(lat),status='no_data',value=None,unit='m³/s',measuredAt=None,min24h=None,mean24h=None,max24h=None,waterLevel=None,discharge=None,thresholds=[],failure=None,source=source)
 s.update(kw);return s
def observation(value,unit,measuredAt,**kw):return dict(value=num(value),unit=unit,measuredAt=iso(measuredAt),**kw)
def assign(s,param,value,time,unit=None,**kw):
 value=num(value);time=iso(time)
 if value is None:return
 if param in ('Q','q','Abfluss'):
  factor=.001 if unit=='l/s' else 1/60000 if unit=='l/min' else 1
  if unit in ('l/s','l/min','cumec','m3/s'):unit='m³/s'
  value*=factor
  for k in ['min24h','mean24h','max24h']:
   if num(kw.get(k)) is not None:kw[k]=num(kw[k])*factor
  if s.get('measuredAt') and (time or '')<s['measuredAt']:return
  s.update(value=value,measuredAt=time,unit=unit or 'm³/s');s.update({k:v for k,v in kw.items() if k in ('min24h','mean24h','max24h')})
 elif param in ('T','WT','temperature'):s['temperature']=observation(value,unit or '°C',time,**kw)
 elif param in ('H','W','level'):s['level']=observation(value,unit or 'm',time,**kw)
 elif param in ('v','V','velocity'):s['velocity']=observation(value,unit or 'm/s',time,**kw)
def source(id,cantons,url,**kw):
 d=dict(id=id,cantons=cantons,url=url,status='ok',stationCount=0,retrievedAt=stamp());d.update(kw);return d
def compact(points,max_points=900):
 points=sorted(points,key=lambda x:x.get('time','') if isinstance(x,dict) else str(x[0]));stride=max(1,math.ceil(len(points)/max_points));return points[::stride]+([points[-1]] if points and points[-1] not in points[::stride] else [])
def trace(param,points):
 vals=[]
 for p in points:
  t,v=(p.get('time') or p.get('date'),p.get('value')) if isinstance(p,dict) else p[:2]
  t=iso(t);v=num(v)
  if t and v is not None:vals.append({'time':t,'value':v})
 return {'name':{'Q':'Abfluss','H':'Wasserstand','T':'Wassertemperatur','v':'Geschwindigkeit'}.get(param,param),'unit':{'Q':'m³/s','H':'m','T':'°C','v':'m/s'}.get(param,''),'color':{'Q':'#56c8df','H':'#9eacff','T':'#f2b66a','v':'#70c798'}.get(param,'#56c8df'),'points':compact(vals)}
def monthly_reference(rows,key,provider,url,parameter='Q'):
 bins={}
 for r in rows:
  t,v=(r.get('date') or r.get('time') or r.get('timestamp'),r.get('value')) if isinstance(r,dict) else r[:2]
  v=num(v)
  try:y,m=int(str(t)[:4]),int(str(t)[5:7])
  except:continue
  if v is not None and (parameter!='Q' or v>=0):bins.setdefault((y,m),[]).append(v)
 years=sorted({y for y,m in bins});preferred=[y for y in years if 1991<=y<=2020];chosen=preferred if len(preferred)>=10 else years
 if not chosen:return None
 means=[];counts=[]
 for m in range(1,13):
  a=[sum(v)/len(v) for (y,mm),v in bins.items() if mm==m and y in chosen];means.append(sum(a)/len(a) if a else None);counts.append(len(a))
 return dict(key=key,source=provider,parameter=parameter,periodStart=min(chosen),periodEnd=max(chosen),sampleYears=len(chosen),spanYears=max(chosen)-min(chosen)+1,monthlySampleYears=counts,monthlyMeans=means,sourceUrl=url,method='annual_months_equal_weight',fetchedAt=stamp(),notes='Kalendermonat: gleiche Gewichtung der verfügbaren Jahresmonatsmittel; Messlücken und Qualitätsstatus siehe Importprotokoll.')
def bafu(ctx):
 report=source('BAFU',['CH'],'https://data.bafu.admin.ch/dataproduct-water-observations');out={'stations':[],'references':{},'temperatureReferences':{},'series':{},'sources':[report]}
 url='https://www.hydrodaten.admin.ch/web-hydro-maps/hydro_sensor_pq.geojson'
 data=ctx.js(url);stations={}
 for f in data['features']:
  p=f['properties'];key=str(p['key']);lon,lat=lv95(*f['geometry']['coordinates'][:2]);unit=p.get('unit_short') or p.get('unit') or '';factor=.001 if unit=='l/s' else 1
  numeric=lambda v:num(re.match(r'[-+0-9.,]+',str(v or '')).group()) if re.match(r'[-+0-9.,]+',str(v or '')) else None
  s=station(key,p.get('name') or p.get('label') or key,p.get('hydro_body_name') or '',lon,lat,'BAFU',sourceUrl='https://www.hydrodaten.admin.ch/de/seen-und-fluesse/stationen-und-daten/'+key,kind=p.get('kind') or 'river',status={'1':'very_low','2':'low','3':'normal','4':'high','5':'very_high'}.get(str(p.get('icon'))[-1:],'no_data'),failure=p.get('failure_text'),thresholds=[numeric(p.get('wl_'+str(i))) for i in range(1,5)])
  scaled=lambda v:None if numeric(v) is None else numeric(v)*factor
  s['thresholds']=[scaled(p.get('wl_'+str(i))) for i in range(1,5)]
  q=numeric(p.get('last_value'));assign(s,'Q',q*factor if q is not None else None,p.get('last_measured_at'),'m³/s' if unit=='l/s' else unit,**{k:scaled(p.get(v)) for k,v in [('min24h','min_24h'),('mean24h','mean_24h'),('max24h','max_24h')]})
  if s['kind']=='lake':s['unit']=unit
  elif unit not in ('m³/s','m3/s','l/s'):
   s.update(value=None,measuredAt=None,unit='m³/s',min24h=None,mean24h=None,max24h=None)
   assign(s,'H',numeric(p.get('last_value')),p.get('last_measured_at'),unit)
  assign(s,'H',numeric(p.get('sensor_waterlevel_last_value')),p.get('sensor_waterlevel_measured_at'),'m ü. M.')
  stations[key]=s
 try:
  rows=ctx.gql('stations','','no name riverName latitude longitude status adminName coverageFrom coverageTo',3000);atomic(PUBLIC/'station-catalog.json',{'retrievedAt':stamp(),'stations':rows})
  catalog={str(r['no']):r for r in rows}
  for key,s in stations.items():s['canton']=catalog.get(key,{}).get('adminName')
 except Exception as e:report['metadataWarning']=str(e);catalog={}
 try:
  since=(dt.datetime.now(dt.timezone.utc)-dt.timedelta(minutes=35)).isoformat().replace('+00:00','Z')
  rows=ctx.gql('data_live','{timestamp:{_gte:"'+since+'"}}','stationNo parameterName timestamp value',10000)
  for r in sorted(rows,key=lambda r:r['timestamp']):
   key=str(r['stationNo']);s=stations.get(key)
   if not s and key in catalog:
    c=catalog[key];s=station(key,(c.get('riverName') or '')+' – '+c['name'],c.get('riverName') or '',c['longitude'],c['latitude'],'BAFU',sourceUrl='https://www.hydrodaten.admin.ch/de/seen-und-fluesse/stationen-und-daten/'+key,canton=c.get('adminName'));stations[key]=s
   if s and r['parameterName']!='Q':assign(s,{'WT':'T','W':'H'}.get(r['parameterName'],r['parameterName']),r['value'],r['timestamp'],'°C' if r['parameterName']=='WT' else 'm ü. M.' if r['parameterName']=='W' else 'm³/s')
 except Exception as e:report['liveWarning']=str(e)
 if ctx.args.archives:
  def getyear(y):
   rows=ctx.gql('data_1month_mean','{parameterName:{_in:["Q","WT"]},timestamp:{_gte:"'+str(y)+'-01-01T00:00:00Z",_lt:"'+str(y+1)+'-01-01T00:00:00Z"}}','station{no} parameterName timestamp value releaseState unitSymbol',10000,refresh=False)
   if len(rows)>=10000:raise ValueError('Unvollständiges Jahresfenster '+str(y))
   return rows
  allrows=[];errors=[]
  with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
   futures={pool.submit(getyear,y):y for y in range(ctx.args.history_start,dt.datetime.now().year+1)}
   for f in concurrent.futures.as_completed(futures):
    try:allrows+=f.result()
    except Exception as e:errors.append(str(futures[f])+': '+str(e))
  atomic(CACHE/'bafu-monthly-archive.json',{'retrievedAt':stamp(),'rows':allrows,'failed':errors})
  grouped={}
  for r in allrows:
   if str(r.get('releaseState')) not in ('2','3'):continue
   if r['parameterName'] not in ('Q','WT'):continue
   grouped.setdefault((str(r['station']['no']),r['parameterName']),[]).append((r['timestamp'],r['value']*(.001 if r.get('unitSymbol')=='l/s' else 1/60000 if r.get('unitSymbol')=='l/min' else 1)))
  for (key,param),rows in grouped.items():
   ref=monthly_reference(rows,key,'BAFU',report['url'],'T' if param=='WT' else 'Q')
   if ref:out['temperatureReferences' if param=='WT' else 'references'][key]=ref
  report.update(archiveRecordCount=len(allrows),archiveErrors=errors,archiveScope='Alle über die API verfügbaren freigegebenen Monatswerte ab '+str(ctx.args.history_start)+'. Hochfrequente Vollarchive sind nicht heruntergeladen.')
 out['stations']=list(stations.values());report['stationCount']=len(stations);return out

def assemble(groups):
 old=json.loads((PUBLIC/'stations-snapshot.json').read_text()) if (PUBLIC/'stations-snapshot.json').exists() else {'stations':[]}
 oldrefs=json.loads((PUBLIC/'historical-references.json').read_text())['stations'] if (PUBLIC/'historical-references.json').exists() else {}
 stations={s['key']:s for s in old.get('stations',[])};refs=dict(oldrefs);trefs=json.loads((PUBLIC/'temperature-references.json').read_text()).get('stations',{}) if (PUBLIC/'temperature-references.json').exists() else {};sources=[]
 for g in groups:
  sources+=g.get('sources',[]);aliases={s['key']:str(s.get('canonicalKey') or s['key']) for s in g.get('stations',[])}
  for target,field in [(refs,'references'),(trefs,'temperatureReferences')]:
   for k,v in g.get(field,{}).items():
    key=aliases.get(k,k);target[key]={**v,'key':key}
  for s in g.get('stations',[]):
   key=str(s.get('canonicalKey') or s['key']);s['key']=key
   if not s.get('longitude') or not s.get('latitude') or not (5.7<s['longitude']<10.8 and 45.6<s['latitude']<48):continue
   dest=stations.get(key)
   if not dest:stations[key]=s;continue
   obs={p:max([x for x in [dest.get(p),s.get(p)] if x],key=lambda x:x.get('measuredAt') or '',default=None) for p in ['temperature','level','velocity']}
   official={p:dest.get(p) for p in ['status','thresholds']}
   if ((s.get('measuredAt') or '')>(dest.get('measuredAt') or '') or (s.get('measuredAt')==dest.get('measuredAt') and s.get('source')==dest.get('source'))) and s.get('value') is not None:dest.update(s)
   else:
    for p,v in s.items():
     if dest.get(p) is None and v is not None:dest[p]=v
   if dest.get('status')=='no_data' and official['status']!='no_data':dest.update(official)
   dest.update({p:v for p,v in obs.items() if v})
  for key,series in g.get('series',{}).items():atomic(PUBLIC/'series'/f'{aliases.get(key,key)}.json',series if isinstance(series,dict) else {'traces':series})
 for s in stations.values():
  if s.get('kind')=='river' and s.get('unit') not in ('m³/s','m3/s') and s.get('value') is not None:
   if s.get('unit') in ('m','m ü. M.','m ü.M.','cm') and not s.get('level'):s['level']=observation(s['value'],s['unit'],s.get('measuredAt'))
   s.update(value=None,measuredAt=None,unit='m³/s',min24h=None,mean24h=None,max24h=None)
  s['measuredAt']=iso(s.get('measuredAt'))
  for field in ['temperature','level','velocity']:
   if s.get(field):s[field]['measuredAt']=iso(s[field].get('measuredAt'))
  s['reference']=refs.get(s['key']);s['temperatureReference']=trefs.get(s['key'])
  if s.get('status') not in ('very_low','low','normal','high','very_high','no_data'):s['sourceStatus']=s.get('status');s['status']='no_data'
 vals=sorted(stations.values(),key=lambda s:s['name']);meta={'retrievedAt':stamp(),'counts':{'stations':len(vals),'temperature':sum(bool(s.get('temperature')) for s in vals),'level':sum(bool(s.get('level')) for s in vals),'velocity':sum(bool(s.get('velocity')) for s in vals),'references':len(refs),'temperatureReferences':len(trefs)}}
 atomic(PUBLIC/'stations-snapshot.json',{'stations':vals,'updatedAt':max([t for s in vals for t in [s.get('measuredAt')]+[s.get(p,{}).get('measuredAt') for p in ['temperature','level','velocity'] if s.get(p)] if t],default=None),'source':'import','meta':meta})
 atomic(PUBLIC/'historical-references.json',{'meta':{'counts':{'all':len(refs)},'retrievedAt':stamp()},'stations':refs});atomic(PUBLIC/'temperature-references.json',{'meta':meta,'stations':trefs})
 register=json.loads((ROOT/'scripts/data/source-register.json').read_text())
 atomic(PUBLIC/'source-status.json',{**meta,'cantons':register['cantons'],'sources':sources,'scope':'Verfügbare numerische Oberflächenwasserquellen. Offene und blockierte Zusatzquellen im Protokoll; kein Anspruch auf vollständige Archive aller Stationen.'})
 print(json.dumps({'result':'assembled',**meta['counts'],'sources':len(sources),'cantons':len(register['cantons'])}),flush=True)
def main():
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('--refresh',action='store_true');p.add_argument('--archives',action='store_true');p.add_argument('--refresh-archives',action='store_true');p.add_argument('--history-start',type=int,default=1900);p.add_argument('--assemble-only',action='store_true');p.add_argument('--sources',default='bafu,east,central,romandie,mountain');args=p.parse_args()
 CACHE.mkdir(parents=True,exist_ok=True);PUBLIC.mkdir(parents=True,exist_ok=True)
 with open(CACHE/'refresh.lock','w') as lock:
  fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB);ctx=Context(args)
  if not args.assemble_only:
   for name in args.sources.split(','):
    print('Import '+name+' …',flush=True)
    try:
     if name=='bafu':g=bafu(ctx)
     else:
      spec=importlib.util.spec_from_file_location(name,ROOT/'scripts/data/providers'/f'{name}.py');mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod);g=mod.collect(ctx,sys.modules[__name__])
     atomic(CACHE/'groups'/f'{name}.json',g);(CACHE/'groups'/f'{name}-failure.json').unlink(missing_ok=True);print(json.dumps({'source':name,'stations':len(g.get('stations',[]))}),flush=True)
    except Exception as e:
     print(name+': '+str(e),file=sys.stderr,flush=True);atomic(CACHE/'groups'/f'{name}-failure.json',{'sources':[source(name,[],'',status='failed',message=str(e))]})
  assemble([json.loads(f.read_text()) for f in (CACHE/'groups').glob('*.json')])
if __name__=='__main__':main()
