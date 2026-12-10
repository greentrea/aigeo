"""Official ZH HTML, TG OGD surface-water records/archives, Basel OGD."""
import concurrent.futures,csv,gzip,io,json,re,subprocess,unicodedata
from urllib.parse import urlencode

def collect(ctx,a):
 out={'stations':[],'references':{},'temperatureReferences':{},'series':{},'sources':[]}
 def save():a.atomic(a.CACHE/'groups/east.json',out)
 # Reuse the verified pure Zurich parser, then join the independent temperature table.
 base='https://hydroproweb.zh.ch/'
 report=a.source('ZH',['ZH'],base+'Listen/AktuelleWerte/aktuelle_werte.html');out['sources'].append(report)
 try:
  maps=[ctx.txt(base+'Karten/A1%20Pegel%20und%20Abfl%C3%BCsse/PegelAbfl.html'),ctx.txt(base+'Karten/A4%20Wassertemperaturen/Wassertemp.html')]
  tables=[ctx.txt(report['url']),ctx.txt(base+'Listen/AktuelleWerte/AktWassertemp.html')]
  script="""import {parseZhLocations,parseZhCurrent,zurichISO} from './lib/zh-parser.mjs';import fs from 'node:fs';const p=JSON.parse(fs.readFileSync(0,'utf8'));const locations={...JSON.parse(fs.readFileSync('lib/zh-station-locations.json','utf8')),...parseZhLocations(p.maps[0]),...parseZhLocations(p.maps[1])};console.log(JSON.stringify({stations:parseZhCurrent(p.tables[0],locations),locations}));"""
  data=json.loads(subprocess.check_output(['node','--input-type=module','-e',script],input=json.dumps({'maps':maps,'tables':tables}).encode(),cwd=a.ROOT))
  stations={s['key']:s for s in data['stations']};norm=lambda x:re.sub('[^a-z0-9]','',unicodedata.normalize('NFKD',x.lower()).encode('ascii','ignore').decode())
  lookup={norm(l['name']):l for l in data['locations'].values()}
  for row in re.findall(r'<tr\b[^>]*>(.*?)</tr>',tables[1],re.S|re.I):
   cells=[a.text(t) for t in re.findall(r'<t[dh]\b[^>]*>(.*?)</t[dh]>',row,re.S|re.I)]
   if len(cells)!=9 or cells[1] not in ('°C','C'):continue
   loc=lookup.get(norm(cells[0]));m=re.search(r'(\d\d:\d\d(?::\d\d)?)\s+(\d\d\.\d\d\.\d{4})',cells[2])
   if not loc or not m:continue
   s=stations.setdefault(loc['key'],a.station(loc['key'],loc['name'],loc.get('waterbody'),loc['longitude'],loc['latitude'],'ZH',sourceUrl=base+'Listen/AktuelleWerte/AktWassertemp.html'))
   a.assign(s,'T',cells[3],m[2]+' '+m[1],'°C',min24h=a.num(cells[8]),mean24h=a.num(cells[6]),max24h=a.num(cells[7]))
  out['stations']+=list(stations.values());report.update(stationCount=len(stations),message='Aktuelle Q/H-Tabelle und separate Temperaturtabelle; historische Q-Jahrbuchreferenzen bleiben erhalten. Kein vollständiges Zürcher Temperaturarchiv.');save()
 except Exception as e:report.update(status='partial',message=str(e));save()
 # TG metadata explicitly separates OW surface and GW groundwater networks.
 root='https://data.tg.ch/api/explore/v2.1/catalog/datasets/'
 report=a.source('TG_OGD',['TG','SH'], 'https://data.tg.ch/explore/dataset/dbu-afu-11/',status='partial');out['sources'].append(report)
 try:
  metadata=[]
  for offset in range(0,600,100):metadata+=ctx.js(root+'dbu-afu-11/records?'+urlencode({'limit':100,'offset':offset}))['results']
  valid={str(r['obj_id']):r for r in metadata if str(r.get('messnetz_name','')).startswith('OW-') and r.get('lon') and r.get('lat')}
  bykey={};objkeys={}
  for oid,r in valid.items():
   code=r['messgruppierung_code_eindeutig'];key=re.sub(r'\s+','',code)
   if r.get('verantwortlichkeit_abkuerzung')=='BAFU':
    match=re.search(r'(2\d{3})',code)
    if match:key=match[1]
   objkeys[oid]=key;bykey.setdefault(key,a.station(key,r['messgruppierung_ortsbezeichnung'],r['messgruppierung_ortsbezeichnung'].split()[0],r['lon'],r['lat'],'TG',sourceUrl=report['url'],canton='SH' if code.startswith('SH') else 'TG',sourceNotes='Ungeprüfte, nicht plausibilisierte Sensordaten; Messnetz Oberflächenwasser.'))
  jobs=[]
  for ds,param in [('dbu-afu-3','Q'),('dbu-afu-2','Q'),('dbu-afu-9','T'),('dbu-afu-10','T'),('dbu-afu-6','H'),('dbu-afu-7','H'),('dbu-afu-8','H')]:
   try:
    recent=ctx.js(root+ds+'/records?'+urlencode({'select':'obj_id,max(timestamp) as latest','group_by':'obj_id','limit':100}))['results']
    jobs += [(ds,param,str(r['obj_id'])) for r in recent if str(r['obj_id']) in valid]
   except Exception as e:report.setdefault('warnings',[]).append(ds+': '+str(e))
  def getjob(job):
   ds,param,oid=job;rows=ctx.js(root+ds+'/records?'+urlencode({'where':"obj_id='"+oid+"'",'order_by':'timestamp desc','limit':100}))['results'];return param,oid,rows
  traces={}
  with concurrent.futures.ThreadPoolExecutor(max_workers=5) as pool:
   for f in [pool.submit(getjob,j) for j in jobs]:
    try:
     param,oid,rows=f.result();r=valid[oid];s=bykey[objkeys[oid]]
     vals=[(x['timestamp'],x['wert']) for x in rows if x.get('wert') is not None]
     if vals:
      vals.sort();a.assign(s,param,vals[-1][1],vals[-1][0],r['einheit'],quality='ungeprüft');traces.setdefault(s['key'],{})[param]=a.trace(param,vals)
    except Exception as e:report.setdefault('warnings',[]).append(str(e))
  report['stationCount']=len(bykey);report['status']='ok';report['message']='OW-Messnetze über obj_id verknüpft; GW ausgeschlossen. OGD kann gegenüber dem Portal verzögert sein. SH nur soweit in diesen Tabellen enthalten.'
  if ctx.args.archives:
   for param,file in [('Q','abfluss_m3_s_full.csv.gz'),('T','wassertemperatur_c_full.csv.gz')]:
    url='https://ogdtg.ch/hydrodaten/'+file;body=ctx.get(url,refresh=False);groups={};count=0
    with gzip.GzipFile(fileobj=io.BytesIO(body)) as gz:
     for row in csv.DictReader(io.TextIOWrapper(gz,encoding='utf-8-sig')):
      count+=1;oid=str(row.get('obj_id'));v=a.num(row.get('wert'));t=row.get('timestamp')
      if oid in valid and v is not None and t:groups.setdefault(objkeys[oid],[]).append((t,v))
    for key,rows in groups.items():
     ref=a.monthly_reference(rows,key,'TG',url,param)
     if ref:ref['notes']='Ungeprüfte Rohreihe; keine Vollständigkeitsgarantie je Monat. '+ref['notes'];out['temperatureReferences' if param=='T' else 'references'][key]=ref
    report.setdefault('archives',[]).append({'parameter':param,'url':url,'recordCount':count,'surfaceStationCount':len(groups),'quality':'raw/unvalidated'})
  out['stations']+=list(bykey.values());out['series'].update({key:{'traces':list(v.values())} for key,v in traces.items()});save()
 except Exception as e:report.update(status='partial',message=str(e));save()
 for ds,key,name,e,n,param,field in [('100089','2289','Rhein – Basel, Rheinhalle',2613389,1267678,'Q','abfluss'),('100235','2199','Wiese – Basel',2611808,1269699,'Q','abfluss'),('100269','BS_WIESE_T','Wiese – Basel, Temperaturmessstelle',2611543,1270112,'T','temperatur')]:
  url='https://data.bs.ch/api/explore/v2.1/catalog/datasets/'+ds+'/records?order_by='+('timestamp_text' if param=='T' else 'timestamp')+'%20desc&limit=100';report=a.source('BS_'+ds,['BS'],url);out['sources'].append(report)
  try:
   rows=ctx.js(url)['results'];lon,lat=a.lv95(e,n);s=a.station(key,name,name.split(' – ')[0],lon,lat,'BS',sourceUrl='https://data.bs.ch/explore/dataset/'+ds+'/');vals=[]
   for row in sorted(rows,key=lambda x:x.get('timestamp_text') or x.get('timestamp') or ''):
    t=row.get('timestamp_text') or row.get('timestamp');v=row.get(field);a.assign(s,param,v,t,'°C' if param=='T' else 'm³/s');vals.append((t,v))
    if param=='Q':a.assign(s,'H',row.get('pegel_mum') or row.get('pegel_mu_m') or row.get('pegel'),t,'m ü. M.')
   out['stations'].append(s);out['series'].setdefault(key,{'traces':[]})['traces'].append(a.trace(param,vals));report['stationCount']=1
  except Exception as e:report.update(status='partial',message=str(e))
 save();return out
