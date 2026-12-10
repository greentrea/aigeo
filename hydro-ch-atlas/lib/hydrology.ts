import type {HydroReference} from './hydro-reference.ts';
export type HydroStatus = 'very_low'|'low'|'normal'|'high'|'very_high'|'no_data';
export type Observation={value:number;unit:string;measuredAt:string|null;min24h?:number|null;mean24h?:number|null;max24h?:number|null;depthM?:number;quality?:string;method?:string;note?:string};
export type Station = {id:number;key:string;name:string;waterbody:string;kind:'river'|'lake';longitude:number;latitude:number;status:HydroStatus;value:number|null;unit:string;measuredAt:string|null;min24h:number|null;mean24h:number|null;max24h:number|null;waterLevel:string|null;discharge:string|null;thresholds:Array<number|null>;failure:string|null;source?:string;sourceUrl?:string;sourceNotes?:string;reference?:HydroReference|null;temperatureReference?:HydroReference|null;temperature?:Observation|null;level?:Observation|null;velocity?:Observation|null;canton?:string;quality?:string};
export type River = {type:'Feature';geometry:{type:'LineString'|'MultiLineString';coordinates:any};properties:{HYRIV_ID:number;NEXT_DOWN:number|null;MAIN_RIV:number|null;UPLAND_SKM:number|null;DIS_AV_CMS:number|null;ORD_STRA:number|null;LENGTH_KM:number|null;VELOCITY_MS?:number|null;NAME?:string;DIRECTION_KNOWN?:boolean;SOURCE?:'service'|'gwn25';MONTHLY_MQ?:Array<number|null>|null;WATERCOURSE_ID?:string|number|null;MODEL_NOTE?:string}};
export const Q_COLORS=['#2462a9','#2f86cf','#40acd9','#67cedc','#a8e7ed','#e2fbff'];
export const Q_CUTS=[1,5,25,100,500];
export const STATUS:Record<HydroStatus,{label:string;short:string;color:string;tint:string}>={
very_low:{label:'sehr tief',short:'Sehr tief',color:'#ef745e',tint:'#382824'},low:{label:'tief',short:'Tief',color:'#e8b967',tint:'#373123'},normal:{label:'durchschnittlich',short:'Normal',color:'#70c798',tint:'#22362f'},high:{label:'hoch',short:'Hoch',color:'#56c8df',tint:'#20343c'},very_high:{label:'sehr hoch',short:'Sehr hoch',color:'#9eacff',tint:'#2b2f47'},no_data:{label:'nicht eingeordnet',short:'Ohne Klasse',color:'#71899c',tint:'#26323f'}};
export function bucket(q:number|null){if(q===null||!Number.isFinite(q)||q<0)return -1;return Q_CUTS.filter(c=>q>=c).length;}
export function fresh(s:Station,now=Date.now()){const t=Date.parse(s.measuredAt??'');return Number.isFinite(t)&&now-t<=3*3600000&&now-t>=-300000&&!s.failure;}
export function paths(r:River):number[][][]{return r.geometry.type==='LineString'?[r.geometry.coordinates]:r.geometry.coordinates;}
export function distanceToRiver(s:{longitude:number;latitude:number},r:River){
 const kx=111320*Math.cos(s.latitude*Math.PI/180),ky=111320;let best=Infinity;
 for(const p of paths(r))for(let i=1;i<p.length;i++){
 const ax=(p[i-1][0]-s.longitude)*kx,ay=(p[i-1][1]-s.latitude)*ky,bx=(p[i][0]-s.longitude)*kx,by=(p[i][1]-s.latitude)*ky,dx=bx-ax,dy=by-ay;
 const t=Math.max(0,Math.min(1,-(ax*dx+ay*dy)/(dx*dx+dy*dy||1)));best=Math.min(best,Math.hypot(ax+t*dx,ay+t*dy));
 }return best;
}
// Spatial associations are explicitly estimates, never measurements of an entire reach.
// No propagation across confluences, no lake-level mixing, no stale readings.
export function associate(rivers:River[],stations:Station[],now=Date.now()){
 const result=new Map<number,{station:Station;distance:number}>();
 // Broad-phase bounding boxes avoid scanning every river vertex for each gauge.
 const indexed=rivers.map(r=>{let xmin=Infinity,ymin=Infinity,xmax=-Infinity,ymax=-Infinity;for(const path of paths(r))for(const [x,y] of path){xmin=Math.min(xmin,x);ymin=Math.min(ymin,y);xmax=Math.max(xmax,x);ymax=Math.max(ymax,y);}return {r,xmin,ymin,xmax,ymax};});
 for(const s of stations){if(s.kind!=='river'||s.unit!=='m³/s'||s.value===null||!fresh(s,now))continue;
 const dx=700/(111320*Math.cos(s.latitude*Math.PI/180)),dy=700/111320;
 const sorted=indexed.filter(b=>b.xmin<=s.longitude+dx&&b.xmax>=s.longitude-dx&&b.ymin<=s.latitude+dy&&b.ymax>=s.latitude-dy).map(({r})=>({r,d:distanceToRiver(s,r)})).filter(x=>x.d<700).sort((a,b)=>a.d-b.d);
 if(!sorted.length)continue;const a=sorted[0],b=sorted[1];
 // Reject close alternative branches. Adjacent reaches in a chain are acceptable.
 if(b&&b.d-a.d<100&&a.r.properties.NEXT_DOWN!==b.r.properties.HYRIV_ID&&b.r.properties.NEXT_DOWN!==a.r.properties.HYRIV_ID)continue;
 const id=a.r.properties.HYRIV_ID,old=result.get(id);if(!old||a.d<old.distance)result.set(id,{station:s,distance:a.d});
 }return result;
}

export function riverVisible(r:River,area:number,minQ:number,stationValue:number|null=null){const a=r.properties.UPLAND_SKM,q=stationValue??r.properties.DIS_AV_CMS;return (a===null||a>=area)&&(minQ===0||(q!==null&&q>=minQ));}
