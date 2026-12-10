export type VelocitySource='field'|'proxy'|'assumed';
export type VelocityEstimate={value:number;source:VelocitySource;ratio:number|null};
/** Uncalibrated display proxy, not a hydraulic velocity measurement. The
 * reference assumption is 1 m/s at normal discharge; Q alone is insufficient
 * to determine v without the section geometry. */
export function estimateVelocity(explicit:number|null|undefined,currentQ:number|null|undefined,meanQ:number|null|undefined):VelocityEstimate{
  if(explicit!==null&&explicit!==undefined&&Number.isFinite(explicit)&&explicit>=0)return {value:explicit,source:'field',ratio:null};
  if(currentQ!==null&&currentQ!==undefined&&Number.isFinite(currentQ)&&currentQ>=0&&meanQ!==null&&meanQ!==undefined&&Number.isFinite(meanQ)&&meanQ>0){
    const ratio=currentQ/meanQ;
    return {value:currentQ===0?0:Math.max(.1,Math.min(3,ratio**.4)),source:'proxy',ratio};
  }
  return {value:1,source:'assumed',ratio:null};
}
export function effectiveVelocity(estimate:VelocityEstimate,mode:string,assumed:number){
  const base=Number.isFinite(assumed)?Math.max(.1,Math.min(3,assumed)):1;
  if(mode==='constant'||mode==='schematic')return base;
  if(mode==='data')return estimate.source==='field'?estimate.value:0;
  return estimate.source==='field'?estimate.value:estimate.value*base;
}
/** Cartographic speed is deliberately zoom-normalized, preserving ratios
 * between velocities instead of implying a fixed physical time factor. */
export const wavePixelsPerSecond=(velocity:number)=>Number.isFinite(velocity)&&velocity>=0?24*velocity:0;
export function cumulativeDistances(xy:Float32Array){
  const d=new Float32Array(xy.length/2);
  for(let i=1;i<d.length;i++)d[i]=d[i-1]+Math.hypot(xy[2*i]-xy[2*i-2],xy[2*i+1]-xy[2*i-1]);
  return d;
}
export function sampleLine(xy:Float32Array,d:Float32Array,position:number){
  if(d.length<2)return null;
  const at=Math.max(0,Math.min(d[d.length-1],position));let lo=1,hi=d.length-1;
  while(lo<hi){const mid=(lo+hi)>>1;if(d[mid]<at)lo=mid+1;else hi=mid;}
  while(lo<d.length-1&&d[lo]===d[lo-1])lo++;
  const dx=xy[2*lo]-xy[2*lo-2],dy=xy[2*lo+1]-xy[2*lo-1],length=Math.hypot(dx,dy);
  if(!length)return null;
  const t=(at-d[lo-1])/(d[lo]-d[lo-1]||1);
  return {x:xy[2*lo-2]+t*dx,y:xy[2*lo-1]+t*dy,tx:dx/length,ty:dy/length};
}
/** Straight bank-to-bank front, perpendicular to the local river tangent. */
export function ripplePoints(point:{x:number;y:number;tx:number;ty:number},width:number){
 const half=width/2;return [[point.x+point.ty*half,point.y-point.tx*half],[point.x-point.ty*half,point.y+point.tx*half]];
}
/** Follow the actual curve upstream; transparency increases towards the front. */
export function trailingSections(xy:Float32Array,dist:Float32Array,at:number,width:number,tail=14,steps=8){
 const start=Math.max(0,at-tail),out:Array<{points:number[][];alpha:number}>=[];
 for(let i=0;i<=steps;i++){const position=start+(at-start)*i/steps,p=sampleLine(xy,dist,position);if(p)out.push({points:ripplePoints(p,width),alpha:((position-(at-tail))/tail)**1.7});}return out;
}
