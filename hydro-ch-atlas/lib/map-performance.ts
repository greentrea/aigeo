export function dischargeWidth(q:number|null){return q===null||!Number.isFinite(q)||q<0?1:Math.min(6,.7+1.6*Math.log10(1+q));}
export function mercator(p:number[]){const lat=Math.max(-85,Math.min(85,p[1]));return [p[0]*Math.PI/180*6378137,Math.log(Math.tan(Math.PI/4+lat*Math.PI/360))*6378137];}
export function flowPixelsPerSecond(velocity:number|null,mode:'schematic'|'data',resolution:number,latitude:number){
 if(mode==='schematic')return 22;
 return velocity===null||!Number.isFinite(velocity)||velocity<0?0:velocity*3600/(Math.cos(latitude*Math.PI/180)*resolution);
}
