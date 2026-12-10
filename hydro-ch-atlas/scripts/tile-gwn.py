import json,math,gzip,collections,time
from pathlib import Path
B=Path('/workspace/scratch/2df873ab537d/river-research');D=B/'swiss-network';D.mkdir(exist_ok=True)
t=time.time();d=json.loads((B/'gwn25-full.json').read_text(encoding='utf-8')); print('loaded',len(d['rivers']),flush=True)
R=6378137;S=50000;groups=collections.defaultdict(list);bounds={};overview=[]
def merc(p):return [R*math.radians(p[0]),R*math.log(math.tan(math.pi/4+math.radians(p[1])/2))]
for r in d['rivers']:
 co=r['coordinates'];mid=merc(co[len(co)//2]);col=math.floor(mid[0]/S);row=math.floor(mid[1]/S);tid=f'{col}-{row}'
 groups[tid].append(r)
 box=bounds.setdefault(tid,[float('inf'),float('inf'),-float('inf'),-float('inf')])
 for p in co:
  x,y=merc(p);box[0]=min(box[0],x);box[1]=min(box[1],y);box[2]=max(box[2],x);box[3]=max(box[3],y)
 if r['order']>=5:overview.append(r)
files=[]
def write(name,obj):
 p=D/name
 with p.open('w',encoding='utf-8') as f:json.dump(obj,f,ensure_ascii=False,separators=(',',':'),allow_nan=False)
 with p.open('rb') as f,gzip.open(str(p)+'.gz','wb',compresslevel=6) as g:
  while chunk:=f.read(1024*1024):g.write(chunk)
 return p.stat().st_size,Path(str(p)+'.gz').stat().st_size
ovsize,ovgz=write('overview.json',{'rivers':overview})
for tid,rows in sorted(groups.items()):
 name=f'tile-{tid}.json';size,gzsize=write(name,{'rivers':rows})
 files.append({'id':tid,'file':name,'bounds':[round(x,2) for x in bounds[tid]],'count':len(rows),'vertices':sum(len(x['coordinates']) for x in rows),'bytes':size,'gzipBytes':gzsize})
meta=d['meta'];meta['tileCRS']='EPSG:3857';meta['tileMethod']='Each complete original arc assigned to one 50km EPSG:3857 grid cell using its middle vertex; manifest bounds cover every coordinate in the assigned arcs. No duplication between tiles.';meta['overviewFilter']='Strahler order >= 5, original full geometry, overview arcs also exist in tiles (deduplicate by id).';meta['overviewCount']=len(overview);meta['overviewVertices']=sum(len(x['coordinates']) for x in overview);meta['featureCount']=len(d['rivers']);meta['vertexCount']=sum(len(x['coordinates']) for x in d['rivers']);meta['mqExactIdMatches']=sum(x['mqRegimeId'] is not None for x in d['rivers'] if 'mqRegimeId' in x);meta['mqPositiveAnnualCount']=sum(x['annualMQ'] is not None for x in d['rivers']);meta['qExactJoinNoMatchCount']=35037-meta['mqExactIdMatches'];meta['bounds3857']=[min(x['bounds'][0] for x in files),min(x['bounds'][1] for x in files),max(x['bounds'][2] for x in files),max(x['bounds'][3] for x in files)]
manifest={'meta':meta,'overviewUrl':'overview.json','overviewBytes':ovsize,'overviewGzipBytes':ovgz,'tiles':files}
write('manifest.json',manifest)
print(json.dumps({'directory':str(D),'tiles':len(files),'maxTileBytes':max(x['bytes'] for x in files),'overviewCount':len(overview),'overviewBytes':ovsize,'overviewGzipBytes':ovgz,'totalBytes':sum(x['bytes'] for x in files)+ovsize,'elapsedSeconds':round(time.time()-t,2),'sourceFeatures':len(d['rivers']),'sourceVertices':meta['vertexCount'],'mqExactMatches':meta['mqExactIdMatches'],'mqAnnualAvailable':meta['mqPositiveAnnualCount']},indent=2),flush=True)
