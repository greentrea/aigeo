import shapefile,json,gzip,collections,math,time
from pathlib import Path
from pyproj import Transformer
B=Path('/workspace/scratch/2df873ab537d/river-research')
R=shapefile.Reader(str(B/'floz/FLOZ_LV95/LV95/FLOZ'),encoding='utf-8')
M=shapefile.Reader(str(B/'mq-gwn/MQ-GWN-CH/Datensatz/MittlererAbfluss_Regimetyp'),encoding='utf-8')
mq={int(r['OBJECTID_G']):r.as_dict() for r in M.iterRecords()}
byFrom=collections.defaultdict(list); attrs={}; counts=collections.Counter(); vertexCounts=collections.Counter(); joinCounts=collections.Counter(); t=time.time()
for rr in R.iterRecords():
 r=rr.as_dict(); i=int(r['OBJECTID']); attrs[i]=(int(r['FLOZ']),float(r['Total_Leng']),int(r['TNODE_']))
 byFrom[int(r['FNODE_'])].append(i); counts[r['OBJECTVAL']]+=1
meta={
 'title':'Schweizer Gewässernetz GWN25 mit Strahler-Ordnung und MQ-GWN-CH',
 'geometrySource':'BAFU FLOZ, GWN25 / VECTOR25, 1:25000; source geometry preserved; coordinates only transformed and rounded to 6 decimals',
 'sourceDownload':'https://www.bafu.admin.ch/dam/de/sd-web/beh3IJKG3bLy/flussordnungszahlenflozfuerdasdigitalegewaessernetzderschweiz.zip',
 'sourceInfo':'https://www.bafu.admin.ch/de/wasser-geodaten',
 'sourceDownloadPublished':'2024-04-25',
 'sourceDatasetDate':'2014 (BAFU download catalogue); historical GWN25 geometry, not a current 2024 survey',
 'sourceCRS':'EPSG:2056 (LV95), from FLOZ.prj; embedded legacy XML still names LV03 and is stale',
 'crs':'EPSG:4326',
 'direction':'Original coordinate order from FNODE_ upstream to TNODE_ downstream, preserved. GWN25 model specifies flowing-water edges digitized in flow direction.',
 'directionSource':'https://www.bafu.admin.ch/dam/de/sd-web/wVWITwjL9TDW/strukturierung_undadressierungdesgewaessernetzes125000nachmodell.pdf',
 'qSource':'MQ-GWN-CH (BAFU), annual and monthly natural modeled mean discharge 1981–2000, not live measurements or observed historical normals',
 'qInfo':'https://www.bafu.admin.ch/de/mq-gwn-ch-d',
 'qDownload':'https://www.bafu.admin.ch/dam/de/sd-web/wc8gsG3gFBax/mittlere_abfluessemqfuerdasgewaessernetzgwnderschweiz.1.zip',
 'qJoin':'Exact original GWN25 OBJECTID = MQ OBJECTID_G, not a spatial or river-name match. 84 MQ reaches have no exact ID in FLOZ.',
 'qUnits':'m3/s',
 'qReferencePeriod':'1981–2000',
 'qNullPolicy':'Absent MQ rows or nonpositive annual values become null. Source zero annual/monthly values are flagged mqSourceZero=true; no unverified zero-flow claims.',
 'monthlyOrder':['Jan','Feb','Mar','Apr','Mai','Jun','Jul','Aug','Sep','Okt','Nov','Dez'],
 'attribution':'Gewässernetz © swisstopo; Flussordnungszahlen und MQ-GWN-CH © BAFU',
 'types':dict(counts),
 'schema':{
  'id':'Original GWN25 OBJECTID, equals FLOZ.OBI_ID',
  'fromNode':'Original FNODE_, upstream node',
  'toNode':'Original TNODE_, downstream node',
  'nextDown':'Next directed arc selected at toNode; prefer same nonempty watercourseId, then highest Strahler, then highest cumulative upstream network length. All alternatives retained in downChoices when there is a bifurcation.',
  'downChoices':'Only present at bifurcations; all arcs with fromNode equal to this toNode',
  'watercourseId':'Original GWLNR; null when unassigned',
  'gewissId':'Original GEWISSNR; null when zero/unassigned',
  'runId':'Original LAUFNR',
  'type':'Original OBJECTVAL: Bach/Bachachs/Fluss/Seeachse/Bach_U/Kanal/Fluss_U',
  'underground':'true for source _U type or nonempty UNTERIRDIS',
  'order':'FLOZ, Strahler stream order (1–9)',
  'lengthM':'Original Shape_Leng, metres',
  'upstreamMainLengthM':'Original Main_Lengt, cumulative upstream main branch length, metres; not discharge or catchment area',
  'upstreamNetworkLengthM':'Original Total_Leng, cumulative upstream watercourse-network length, metres; not catchment area',
  'sourceId':'Original Quell_ID, source arc id associated with cumulative main branch',
  'annualMQ':'MQN_JAHR or null',
  'monthlyMQ':'MQN_JAN through MQN_DEZ or null; 12 values when present',
  'mqRegime':'MQ-GWN-CH REGIMETYP, only when exact ID join exists',
  'mqRegimeId':'MQ-GWN-CH REGIMENUMM',
  'mqVariability':'MQ-GWN-CH ABFLUSSVAR, original value',
  'coordinates':'Original single LineString points in downstream order, [longitude,latitude], 6 decimals, no geometry smoothing or simplification'
 }
}
# One extra id->watercourse dictionary allows downstream choices to prefer the same official watercourse.
watercourse={int(rr['OBJECTID']):rr['GWLNR'].strip() for rr in R.iterRecords()}
paths={ 'all':B/'gwn25-full.json', 'major':B/'gwn25-order3.json'}
handles={k:p.open('w',encoding='utf-8') for k,p in paths.items()}
for k,f in handles.items():
 m=dict(meta);m['filter']='all 228899 GWN25 directed arcs' if k=='all' else 'Strahler order >= 3, original geometry; nextDown can reference a full-network arc omitted by this filter'
 f.write('{"meta":'+json.dumps(m,ensure_ascii=False,separators=(',',':'))+',"rivers":[')
first={k:True for k in handles}; totals=collections.Counter(); verts=collections.Counter(); extent=[180,90,-180,-90]
tr=Transformer.from_crs(2056,4326,always_xy=True)
monthkeys=['MQN_'+m for m in ['JAN','FEB','MAR','APR','MAI','JUN','JUL','AUG','SEP','OKT','NOV','DEZ']]
for sr in R.iterShapeRecords():
 a=sr.record.as_dict();i=int(a['OBJECTID']); typ=a['OBJECTVAL'];wid=a['GWLNR'].strip() or None
 down=byFrom.get(int(a['TNODE_']),[])
 down=sorted(down,key=lambda x:(bool(wid and watercourse[x]==wid),attrs[x][0],attrs[x][1]),reverse=True)
 xx,yy=tr.transform(*zip(*sr.shape.points))
 co=[[round(x,6),round(y,6)] for x,y in zip(xx,yy)]
 extent=[min(extent[0],min(xx)),min(extent[1],min(yy)),max(extent[2],max(xx)),max(extent[3],max(yy))]
 q=mq.get(i); annual=q['MQN_JAHR'] if q and q['MQN_JAHR'] and q['MQN_JAHR']>0 else None
 item={'id':i,'fromNode':int(a['FNODE_']),'toNode':int(a['TNODE_']),'nextDown':down[0] if down else None,'watercourseId':wid,'gewissId':int(a['GEWISSNR']) or None,'runId':int(a['LAUFNR']),'name':a['NAME'] or None,'type':typ,'underground':typ.endswith('_U') or bool(a['UNTERIRDIS'].strip()),'order':int(a['FLOZ']),'lengthM':round(a['Shape_Leng'],2),'upstreamMainLengthM':a['Main_Lengt'],'upstreamNetworkLengthM':a['Total_Leng'],'sourceId':a['Quell_ID'],'annualMQ':annual,'monthlyMQ':[q[k] if q[k] and q[k]>0 else None for k in monthkeys] if annual else None,'coordinates':co}
 if len(down)>1:item['downChoices']=down
 if q:
  item['mqRegime']=q['REGIMETYP'];item['mqRegimeId']=q['REGIMENUMM'];item['mqVariability']=q['ABFLUSSVAR']
  if not annual:item['mqSourceZero']=True
  joinCounts['allMatched']+=1
  if annual:joinCounts['positiveAnnual']+=1
 s=json.dumps(item,ensure_ascii=False,separators=(',',':'),allow_nan=False)
 for k,f in handles.items():
  if k=='major' and item['order']<3:continue
  if not first[k]:f.write(',')
  f.write(s);first[k]=False;totals[k]+=1;verts[k]+=len(co)
for f in handles.values():f.write(']}');f.close()
summary={'featureCounts':dict(totals),'vertexCounts':dict(verts),'mqJoin':dict(joinCounts),'bbox4326':extent,'elapsedSeconds':round(time.time()-t,2),'schema':meta['schema'],'source':meta}
for k,p in paths.items():
 with p.open('rb') as f,gzip.open(str(p)+'.gz','wb',compresslevel=6) as g:
  while chunk:=f.read(1024*1024):g.write(chunk)
 summary[k]={'json':str(p),'jsonBytes':p.stat().st_size,'gzip':str(p)+'.gz','gzipBytes':Path(str(p)+'.gz').stat().st_size}
(B/'gwn25-meta.json').write_text(json.dumps(summary,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps({k:v for k,v in summary.items() if k not in ['schema','source']},ensure_ascii=False,indent=2))
