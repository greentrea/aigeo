import type {ImagerySource} from './imagery-frames';
export const SENTINEL_INFO='https://cloudless.eox.at/';
export const SENTINEL_CAPABILITIES='https://tiles.maps.eox.at/wmts/1.0.0/WMTSCapabilities.xml';
/** Annual cloudless composites, not single acquisitions. Verified against EOX WMTS. */
export function sentinelSource(year:number):ImagerySource{return{key:'sentinel/'+year,year,title:`Sentinel-2 · EOX annual mosaic ${year}`,urlTemplate:`https://tiles.maps.eox.at/wmts/1.0.0/${year===2016?'s2cloudless':'s2cloudless-'+year}_3857/default/g/{level}/{row}/{col}.jpg`,maxLevel:14,copyright:`EOxCloudless · EOX IT Services GmbH · Contains modified Copernicus Sentinel data ${year} · CC BY-NC-SA 4.0`};}
export class SentinelCatalogue{
 private pending:Promise<number[]>|null=null;fallback=false;
 constructor(private loader=async()=>{const r=await fetch(SENTINEL_CAPABILITIES,{signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error('Sentinel catalogue unavailable');return r.text();}){}
 years(){return this.pending??=this.loader().then(xml=>{
  const years=[...xml.matchAll(/>s2cloudless-(\d{4})_3857</g)].map(match=>Number(match[1]));
  if(/>s2cloudless_3857</.test(xml))years.push(2016);
  if(!years.length)throw Error('No Sentinel mosaics listed');return[...new Set(years)].sort((a,b)=>a-b);
 }).catch(()=>{this.fallback=true;return[2017,2018,2019,2020,2021,2022,2023,2024,2025];});}
 reset(){this.pending=null;this.fallback=false;}
}
