import {Row,nearestByYear} from './data';
export interface LearningControls {temperature:number;snow:number;precipitation:number;phase:'snow'|'rain'|'auto';years:number}
export const defaultLearningControls:LearningControls={temperature:0,snow:1,precipitation:0,phase:'auto',years:0};
export const teachingParameters={snowFactor:.0035,iceFactor:.0055,days:150,referenceDegreeDays:800,referenceElevation:2800,lapseRate:.0065,eventTemperature:1,iceDensity:900,waterDensity:1000,waterHeatCapacity:4186,latentHeat:334000};
export interface LearningBand {lower:number;upper:number;z:number;area:number;observed:number;winter:number;value:number;solidFraction:number}
export interface LearningModel {year:number;record:Row;bands:LearningBand[];controls:LearningControls;crossings:number[];observedMean:number;mean:number;status:string;parameters:typeof teachingParameters}
export function snowFraction(t:number){return Math.max(0,Math.min(1,(2-t)/2));}
export function temperatureIndexMelt(storage:number,degreeDays:number){const p=teachingParameters,s=Math.max(0,storage),d=Math.max(0,degreeDays);return Math.min(s,p.snowFactor*d)+p.iceFactor*Math.max(d-s/p.snowFactor,0);}
export function rainHeatMelt(rainMetres:number,t:number){const p=teachingParameters;return Math.max(0,rainMetres)*p.waterHeatCapacity/p.latentHeat*Math.max(t,0);}
export function profileValue(bands:LearningBand[],z:number,observed=false):number|null{
 const first=bands[0],last=bands.at(-1);if(!first||z<first.lower||z>last!.upper)return null;
 const v=(b:LearningBand)=>observed?b.observed:b.value;
 if(z<=first.z)return v(first);if(z>=last!.z)return v(last!);
 for(let i=1;i<bands.length;i++){const a=bands[i-1],b=bands[i];if(z<=b.z){if(a.upper!==b.lower)return z<=a.upper?v(a):z>=b.lower?v(b):null;const f=(z-a.z)/(b.z-a.z);return v(a)+(v(b)-v(a))*f;}}
 return null;
}
export function elaCrossings(bands:LearningBand[]){const out=bands.filter(b=>b.value===0).map(b=>b.z);for(let i=1;i<bands.length;i++){const a=bands[i-1],b=bands[i];if(a.upper!==b.lower)continue;if(a.value*b.value<0)out.push(a.z-a.value*(b.z-a.z)/(b.value-a.value));}return [...new Set(out)].sort((a,b)=>a-b);}
export function buildLearningModel(data:Row,year:number,controls:LearningControls):LearningModel|null{
 const available=[...new Set<number>((data.mass_balance_band||[]).filter((r:Row)=>Number.isFinite(r.annual_balance)&&Number.isFinite(r.winter_balance)).map((r:Row)=>r.year))];
 const near=nearestByYear(available,year,y=>y);if(near.year==null)return null;
 const source=(data.mass_balance_band||[]).filter((r:Row)=>r.year===near.year&&Number.isFinite(r.annual_balance)&&Number.isFinite(r.winter_balance)&&r.upper_elevation>r.lower_elevation).sort((a:Row,b:Row)=>a.lower_elevation-b.lower_elevation);
 if(source.length<2)return null;const p=teachingParameters;
 const bands:LearningBand[]=source.map((r:Row)=>{
  const z=(r.lower_elevation+r.upper_elevation)/2,t0=p.referenceDegreeDays/p.days-p.lapseRate*(z-p.referenceElevation),d0=p.days*Math.max(t0,0),d1=p.days*Math.max(t0+controls.temperature,0),s0=Math.max(0,r.winter_balance);
  const eventT=p.eventTemperature-p.lapseRate*(z-p.referenceElevation)+controls.temperature,solid=controls.phase==='snow'?1:controls.phase==='rain'?0:snowFraction(eventT),event=Math.max(0,controls.precipitation)/1000;
  const s1=s0*controls.snow+event*solid,change=(s1-s0)-(temperatureIndexMelt(s1,d1)-temperatureIndexMelt(s0,d0))-rainHeatMelt(event*(1-solid),eventT);
  return{lower:r.lower_elevation,upper:r.upper_elevation,z,area:Math.max(0,r.area||0),observed:r.annual_balance,winter:r.winter_balance,value:r.annual_balance+change,solidFraction:solid};
 });
 const area=bands.reduce((s,b)=>s+b.area,0),weight=(field:'observed'|'value')=>area?bands.reduce((s,b)=>s+b[field]*b.area,0)/area:bands.reduce((s,b)=>s+b[field],0)/bands.length;
 const crossings=elaCrossings(bands);return{year:near.year,record:(data.mass_balance||[]).find((r:Row)=>r.year===near.year)||{},bands,controls:{...controls},crossings,observedMean:weight('observed'),mean:weight('value'),status:crossings.length>1?'Multiple zero crossings':crossings.length?'Illustrative ELA':bands.every(b=>b.value<0)?'No equilibrium line within the observed elevation range':'No zero crossing within the observed elevation range',parameters:p};
}
export function crackOrientation(exx:number,eyy:number,shear:number){const largest=(exx+eyy)/2+Math.hypot((exx-eyy)/2,shear);return{extension:largest,angle:.5*Math.atan2(2*shear,exx-eyy)+Math.PI/2,opens:largest>0};}
