import {bucket,fresh,paths,STATUS,Q_COLORS,type Station,type River} from './hydrology.ts';
import {mercator,dischargeWidth} from './map-performance.ts';
import {stationComparison,referenceMean,type ComparisonBasis} from './hydro-reference.ts';
import {estimateVelocity,type VelocitySource,type VelocityEstimate} from './flow-motion.ts';
export type ViewRequest={id:number;cx:number;cy:number;resolution:number;width:number;height:number;area:number;minQ:number;mode:'discharge'|'condition';infer:boolean;stationKeys?:string[];showStations?:boolean;showLabels?:boolean;dpr?:number;velocityMode:'auto'|'constant'|'schematic'|'data';comparisonBasis?:ComparisonBasis};
export type DrawPath={id:number;xy:Float32Array;color:string;width:number;alpha:number;derived:boolean;velocity:number|null;velocitySource?:VelocitySource;velocityRatio?:number|null;order:number;length:number;animate:boolean;course:string;from:string;to:string;phase:number};
export type MapFrame={id:number;camera:ViewRequest;paths:DrawPath[];stats:{total:number;drawn:number;direct:number;derived:number;missing:number;stations:number;vertices:number;fine:boolean;velocityFields:number;velocityProxies:number;velocityAssumptions:number};source:string;bitmap?:ImageBitmap};
export type Segment={id:number;raw:any;river:River;paths:number[][][];bounds:number[];length:number;order:number;q:number|null;modelSource:string;from:string;to:string;course:string;hidden:boolean;direct?:{station:Station;distance:number};comparison?:{station:Station;distance:number;derived:boolean};};
const canon=(v:any)=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
const distance=(x:number,y:number,p:number[][])=>{let best=Infinity;for(let i=1;i<p.length;i++){const a=p[i-1],b=p[i],dx=b[0]-a[0],dy=b[1]-a[1],t=Math.max(0,Math.min(1,((x-a[0])*dx+(y-a[1])*dy)/(dx*dx+dy*dy||1)));best=Math.min(best,Math.hypot(x-a[0]-t*dx,y-a[1]-t*dy));}return best;};
export function clipPath(path:number[][],box:number[]):number[][][]{
 const out:number[][][]=[];let part:number[][]=[];
 for(let i=1;i<path.length;i++){
  const a=path[i-1],b=path[i],dx=b[0]-a[0],dy=b[1]-a[1];let t0=0,t1=1,ok=true;
  const ps=[-dx,dx,-dy,dy],qs=[a[0]-box[0],box[2]-a[0],a[1]-box[1],box[3]-a[1]];
  for(let j=0;j<4;j++){if(ps[j]===0){if(qs[j]<0)ok=false;}else{const t=qs[j]/ps[j];if(ps[j]<0)t0=Math.max(t0,t);else t1=Math.min(t1,t);}}ok=ok&&t0<=t1;
  if(!ok){if(part.length>1)out.push(part);part=[];continue;}
  const aa=[a[0]+t0*dx,a[1]+t0*dy],bb=[a[0]+t1*dx,a[1]+t1*dy];
  if(part.length&&Math.hypot(part.at(-1)![0]-aa[0],part.at(-1)![1]-aa[1])>1e-6){out.push(part);part=[];}
  if(!part.length)part.push(aa);part.push(bb);
  if(t1<1){out.push(part);part=[];}
 }if(part.length>1)out.push(part);return out;
}
export function simplify(path:number[][],tolerance:number){
 if(path.length<3)return path;const keep=new Uint8Array(path.length);keep[0]=keep[path.length-1]=1;const stack=[0,path.length-1],t2=tolerance*tolerance;
 while(stack.length){const end=stack.pop()!,start=stack.pop()!,a=path[start],b=path[end],dx=b[0]-a[0],dy=b[1]-a[1],dd=dx*dx+dy*dy;let max=t2,index=-1;
  for(let i=start+1;i<end;i++){const p=path[i],t=dd?Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/dd)):0,d=(p[0]-a[0]-t*dx)**2+(p[1]-a[1]-t*dy)**2;if(d>max){max=d;index=i;}}
  if(index>=0){keep[index]=1;stack.push(start,index,index,end);}
 }return path.filter((_,i)=>keep[i]);
}
export class NetworkEngine{
 segments:Segment[]=[];byId=new Map<number,Segment>();grid=new Map<string,Segment[]>();incoming=new Map<string,Segment[]>();outgoing=new Map<string,Segment[]>();fine=false;stations:Station[]=[];visibleIds=new Set<number>();lastView:ViewRequest|null=null;
 constructor(rivers:River[],fineRaw:any[]=[],stations:Station[]=[]){
  this.fine=fineRaw.length>0;
  const source:any[]=this.fine?fineRaw:rivers;
  for(const raw of source){
   const isFine=!raw.geometry;
   const river:River=isFine?{type:'Feature',geometry:{type:'LineString',coordinates:raw.coordinates},properties:{HYRIV_ID:Number(raw.id),NEXT_DOWN:raw.nextDown??null,MAIN_RIV:null,UPLAND_SKM:null,DIS_AV_CMS:raw.annualMQ??null,ORD_STRA:raw.order??null,LENGTH_KM:raw.lengthM/1000,NAME:raw.name??'',DIRECTION_KNOWN:true,SOURCE:'gwn25',MONTHLY_MQ:raw.monthlyMQ??null,WATERCOURSE_ID:raw.watercourseId??raw.gewissId??null}}:raw;
   const pp=paths(river).map(p=>p.map(mercator));let xmin=Infinity,ymin=Infinity,xmax=-Infinity,ymax=-Infinity,length=0;
   for(const p of pp)for(let i=0;i<p.length;i++){const [x,y]=p[i];xmin=Math.min(xmin,x);ymin=Math.min(ymin,y);xmax=Math.max(xmax,x);ymax=Math.max(ymax,y);if(i)length+=Math.hypot(x-p[i-1][0],y-p[i-1][1]);}
   const s:Segment={id:river.properties.HYRIV_ID,raw,river,paths:pp,bounds:[xmin,ymin,xmax,ymax],length:isFine?raw.lengthM:length*.68,order:Number(river.properties.ORD_STRA??3),q:river.properties.DIS_AV_CMS,modelSource:isFine?'BAFU MQ-GWN · 1981–2000':'HydroRIVERS · 1971–2000',from:isFine?String(raw.fromNode):'',to:isFine?String(raw.toNode):'',course:String(raw.watercourseId??raw.gewissId??''),hidden:!!raw.underground||raw.type==='Seeachse'};
   this.segments.push(s);this.byId.set(s.id,s);
   if(s.from){const a=this.outgoing.get(s.from)??[];a.push(s);this.outgoing.set(s.from,a);const b=this.incoming.get(s.to)??[];b.push(s);this.incoming.set(s.to,b);}
   for(let x=Math.floor(xmin/5000);x<=Math.floor(xmax/5000);x++)for(let y=Math.floor(ymin/5000);y<=Math.floor(ymax/5000);y++){const k=x+','+y,a=this.grid.get(k)??[];a.push(s);this.grid.set(k,a);}
  }
  // The coarse global model is only a clearly-labelled width/reference fallback
  // for large Swiss rivers whose official MQ deliberately has no model value.
  if(this.fine&&rivers.length){
   const coarse=rivers.map(r=>({r,p:paths(r).map(p=>p.map(mercator))}));const bins=new Map<string,typeof coarse>();
   for(const c of coarse){const p=c.p.flat();const xx=p.map(x=>x[0]),yy=p.map(x=>x[1]);for(let x=Math.floor(Math.min(...xx)/5000);x<=Math.floor(Math.max(...xx)/5000);x++)for(let y=Math.floor(Math.min(...yy)/5000);y<=Math.floor(Math.max(...yy)/5000);y++){const k=x+','+y,a=bins.get(k)??[];a.push(c);bins.set(k,a);}}
   for(const s of this.segments){if(s.q!==null||s.order<5)continue;const p=s.paths[0],m=p[Math.floor(p.length/2)];let best=Infinity,hit:River|undefined;
    for(let x=Math.floor(m[0]/5000)-1;x<=Math.floor(m[0]/5000)+1;x++)for(let y=Math.floor(m[1]/5000)-1;y<=Math.floor(m[1]/5000)+1;y++)for(const c of bins.get(x+','+y)??[]){const d=Math.min(...c.p.map(p=>distance(m[0],m[1],p)));if(d<best){best=d;hit=c.r;}}
    if(hit&&best<900&&hit.properties.DIS_AV_CMS!==null){s.q=hit.properties.DIS_AV_CMS;s.modelSource='HydroRIVERS-Modell · räumlich auf GWN25 übertragen';s.river.properties.DIS_AV_CMS=s.q;s.river.properties.MODEL_NOTE=s.modelSource;}
   }
  }
  this.updateStations(stations);
 }
 candidates(box:number[]){const found=new Set<Segment>();for(let x=Math.floor(box[0]/5000);x<=Math.floor(box[2]/5000);x++)for(let y=Math.floor(box[1]/5000);y<=Math.floor(box[3]/5000);y++)for(const s of this.grid.get(x+','+y)??[])if(s.bounds[0]<=box[2]&&s.bounds[2]>=box[0]&&s.bounds[1]<=box[3]&&s.bounds[3]>=box[1])found.add(s);return [...found];}
 updateStations(stations:Station[],now=Date.now()){
  this.stations=stations;for(const s of this.segments){s.direct=undefined;s.comparison=undefined;}
  for(const station of stations){if(station.kind!=='river'||station.unit!=='m³/s'||station.value===null||!fresh(station,now))continue;const [x,y]=mercator([station.longitude,station.latitude]),radius=this.fine?450:1000,name=canon(station.waterbody);
   const near=this.candidates([x-radius,y-radius,x+radius,y+radius]).filter(s=>!s.hidden).map(s=>({s,d:Math.min(...s.paths.map(p=>distance(x,y,p))),match:name&&canon(s.river.properties.NAME).includes(name)})).filter(a=>a.d<radius).sort((a,b)=>(a.d-(a.match?120:0))-(b.d-(b.match?120:0)));
   if(!near.length)continue;const a=near[0],b=near[1];if(b&&a.d>15&&Math.abs(b.d-a.d)<20&&a.s.course!==b.s.course&&a.s.to!==b.s.from&&b.s.to!==a.s.from&&!a.match)continue;
   if(!a.s.direct||a.d<a.s.direct.distance)a.s.direct={station,distance:a.d};
  }
  for(const s of this.segments)if(s.direct&&(s.direct.station.status!=='no_data'||referenceMean(s.direct.station)!==null))s.comparison={...s.direct,distance:0,derived:false};
  // Same named/identified watercourse, connected original nodes, <=20 km;
  // never cross another gauge or a major tributary. Only the class is extended,
  // never a fictitious current discharge measurement.
  for(const anchor of this.segments){if(!anchor.direct||!anchor.comparison||anchor.comparison.derived||!anchor.course||!this.fine)continue;const station=anchor.comparison.station;
   for(const down of [true,false]){let at=anchor,travel=0;const seen=new Set<number>([at.id]);
    while(travel<20000){const node=down?at.to:at.from,next=(down?this.outgoing:this.incoming).get(node)??[],same=next.filter(s=>s.course===anchor.course&&!s.hidden&&!seen.has(s.id));
     if(same.length!==1)break;const n=same[0];if(n.direct)break;
     const tributaries=(this.incoming.get(node)??[]).filter(s=>s.course!==anchor.course);
     if(tributaries.some(s=>s.order>=Math.max(3,at.order-1)))break;
     travel+=n.length;if(travel>20000)break;seen.add(n.id);
     if(!n.comparison||n.comparison.derived&&travel<n.comparison.distance)n.comparison={station,distance:travel,derived:true};at=n;
    }
   }
  }
 }
 frame(v:ViewRequest):MapFrame{
  this.lastView=v;this.visibleIds.clear();
  const box=[v.cx-v.width*v.resolution/2,v.cy-v.height*v.resolution/2,v.cx+v.width*v.resolution/2,v.cy+v.height*v.resolution/2];
  const requestedOrder=({30:1,100:2,500:3,2000:5} as Record<number,number>)[v.area]??2;
  const minOrder=Math.max(requestedOrder,v.resolution>180?5:v.resolution>60?4:v.resolution>15?3:1);
  const records=this.candidates(box).filter(s=>!s.hidden&&s.order>=minOrder&&(v.minQ===0||(s.direct?.station.value??s.q??0)>=v.minQ)).sort((a,b)=>(b.q??b.order)-(a.q??a.order));
  const stats={total:records.length,drawn:0,direct:0,derived:0,missing:0,stations:this.stations.filter(s=>fresh(s)).length,vertices:0,fine:this.fine,velocityFields:0,velocityProxies:0,velocityAssumptions:0};
  const draw:DrawPath[]=[];
  const metrics=new Map(this.stations.map(station=>[station.key,stationComparison(station,v.comparisonBasis??'official')]));
  const velocities=new Map(this.stations.map(station=>[station.key,estimateVelocity(station.velocity?.unit==='m/s'&&fresh({...station,measuredAt:station.velocity.measuredAt})?station.velocity.value:null,fresh(station)?station.value:null,referenceMean(station))]));
  for(const s of records){const c=s.comparison,metric=c?metrics.get(c.station.key):null;if(metric&&c&&!c.derived)stats.direct++;else if(metric&&c?.derived&&v.infer)stats.derived++;else stats.missing++;
   const velocity=this.velocityFor(s,v.infer,velocities);if(velocity.source==='field')stats.velocityFields++;else if(velocity.source==='proxy')stats.velocityProxies++;else stats.velocityAssumptions++;
   if(draw.length>=16000||stats.vertices>=100000)continue;
   const use=c&&metric&&(!c.derived||v.infer)?c:null,q=s.direct?.station.value??s.q,b=bucket(q);
   const color=v.mode==='condition'?(use?STATUS[metric!.status].color:'#486373'):b<0?'#557d91':Q_COLORS[b];
   const width=q===null?Math.min(3,.6+s.order*.3):dischargeWidth(q),alpha=v.mode==='condition'?(use?.derived ? .6 : use ? 1 : .24):s.direct?1:.8;
   for(const full of s.paths)for(const clipped of clipPath(full,box)){
    const p=simplify(clipped,v.resolution*.6);if(p.length<2||draw.length>=16000||stats.vertices+p.length>100000)continue;
    const xy=new Float32Array(p.length*2);let length=0;for(let i=0;i<p.length;i++){xy[2*i]=v.width/2+(p[i][0]-v.cx)/v.resolution;xy[2*i+1]=v.height/2-(p[i][1]-v.cy)/v.resolution;if(i)length+=Math.hypot(xy[2*i]-xy[2*i-2],xy[2*i+1]-xy[2*i-1]);}
    this.visibleIds.add(s.id);draw.push({id:s.id,xy,color,width,alpha,derived:!!use?.derived,velocity:velocity.value,velocitySource:velocity.source,velocityRatio:velocity.ratio,order:s.order,length,animate:s.river.properties.DIRECTION_KNOWN!==false&&length>0,course:s.course,from:Math.hypot(clipped[0][0]-full[0][0],clipped[0][1]-full[0][1])<1?s.from:'',to:Math.hypot(clipped.at(-1)![0]-full.at(-1)![0],clipped.at(-1)![1]-full.at(-1)![1])<1?s.to:'',phase:-(s.raw.upstreamMainLengthM??s.id*91)/(v.resolution*.68)});stats.vertices+=p.length;
   }
  }
  stats.drawn=draw.length;return {id:v.id,camera:v,paths:mergeDrawPaths(draw),stats,source:this.fine?'GWN25 · BAFU / swisstopo · 1:25’000':this.segments[0]?.river.properties.SOURCE==='service'?'Hydrology_Switzerland':'HydroRIVERS · Reserve'};
 }
 velocityFor(s:Segment,infer=true,cache?:Map<string,VelocityEstimate>){const explicit=s.river.properties.VELOCITY_MS;if(explicit!==null&&explicit!==undefined&&Number.isFinite(explicit)&&explicit>=0)return estimateVelocity(explicit,null,null);const gauge=s.direct?.station??(infer?s.comparison?.station:null);return gauge?(cache?.get(gauge.key)??estimateVelocity(gauge.velocity?.unit==='m/s'&&fresh({...gauge,measuredAt:gauge.velocity.measuredAt})?gauge.velocity.value:null,fresh(gauge)?gauge.value:null,referenceMean(gauge))):estimateVelocity(null,null,null);}
 hit(x:number,y:number,tolerance:number){let best=Infinity,found:Segment|undefined;for(const s of this.candidates([x-tolerance,y-tolerance,x+tolerance,y+tolerance])){if(s.hidden||this.lastView&&!this.visibleIds.has(s.id))continue;const d=Math.min(...s.paths.map(p=>distance(x,y,p)));if(d<best){best=d;found=s;}}
  if(!found||best>tolerance)return null;return {river:found.river,station:found.direct?.station??null,distance:found.direct?.distance??null,comparison:found.comparison&&(!found.comparison.derived||this.lastView?.infer!==false)?{station:found.comparison.station,derived:found.comparison.derived,distance:found.comparison.distance,metric:stationComparison(found.comparison.station,this.lastView?.comparisonBasis??'official')}:null,velocity:this.velocityFor(found,this.lastView?.infer!==false),velocityStation:found.direct?.station??found.comparison?.station??null,modelSource:found.modelSource};
 }
}

export function mergeDrawPaths(input:DrawPath[]){
 const style=(p:DrawPath)=>[p.course,p.color,p.width,p.derived,p.velocity,p.velocitySource].join('|');
 const starts=new Map<string,number[]>(),ends=new Map<string,number[]>();
 for(let i=0;i<input.length;i++){const p=input[i];if(!p.course)continue;const a=style(p)+'|'+p.from,b=style(p)+'|'+p.to;starts.set(a,[...(starts.get(a)??[]),i]);ends.set(b,[...(ends.get(b)??[]),i]);}
 const visited=new Set<number>(),output:DrawPath[]=[];
 for(let i=0;i<input.length;i++){if(visited.has(i))continue;let first=i;const local=new Set<number>([i]);
  while(input[first].course&&input[first].from){const prev=ends.get(style(input[first])+'|'+input[first].from)??[];if(prev.length!==1||visited.has(prev[0])||local.has(prev[0]))break;first=prev[0];local.add(first);}
  const parts:DrawPath[]=[];let at=first;
  while(!visited.has(at)){const p=input[at];parts.push(p);visited.add(at);const next=p.course&&p.to?starts.get(style(p)+'|'+p.to)??[]:[];if(next.length!==1||visited.has(next[0]))break;at=next[0];}
  if(parts.length===1){output.push(parts[0]);continue;}
  const n=parts.reduce((sum,p)=>sum+p.xy.length,0)-(parts.length-1)*2,xy=new Float32Array(n);let offset=0;
  for(let j=0;j<parts.length;j++){const a=j?parts[j].xy.subarray(2):parts[j].xy;xy.set(a,offset);offset+=a.length;}
  output.push({...parts[0],xy,length:parts.reduce((sum,p)=>sum+p.length,0),to:parts.at(-1)!.to});
 }
 return output;
}
