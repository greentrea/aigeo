import {fetchData,nearestByYear,Row} from './data';
import {normaliseSwissMetadata,swissMetadataUrl,SourceFootprint} from './imagery';
export interface SwissImageMatch {targetYear:number;mosaicYear:number;flightYear:number|null;deltaYears:number|null;sourceUrl:string;attributes:Record<string,unknown>|null;retrievedAt:string;status:'matched'|'unavailable';limited:boolean;metadataError?:string}
export interface SwissImageHistory {years:number[];basis:'flight'|'mosaic';sourceUrl:string;retrievedAt:string;limited:boolean;warning?:string}
export function closestMosaicYear(year:number,available:number[]):number{if(!available.length)throw Error('No verified SWISSIMAGE time states');return available.reduce((a,b)=>Math.abs(b-year)<Math.abs(a-year)||(Math.abs(b-year)===Math.abs(a-year)&&b<a)?b:a,available[0]);}
/** Flight years are compared independently of the WMTS mosaic-state year. */
export function chooseSwissAcquisition(rows:SourceFootprint[],year:number,available:number[]){
 const states=new Set(available);const candidates=rows.map(r=>({flightYear:Number(r.attributes.flightyear),mosaicYear:Number(r.attributes.bgdi_flugjahr),attributes:r.attributes})).filter(r=>Number.isInteger(r.flightYear)&&r.flightYear>=1926&&states.has(r.mosaicYear)&&r.flightYear<=r.mosaicYear);
 candidates.sort((a,b)=>Math.abs(a.flightYear-year)-Math.abs(b.flightYear-year)||a.flightYear-b.flightYear||Math.abs(a.mosaicYear-year)-Math.abs(b.mosaicYear-year)||a.mosaicYear-b.mosaicYear||String(a.attributes.kbnum).localeCompare(String(b.attributes.kbnum)));return candidates[0]||null;
}
export function observationSelection(rows:Row[],year:number,choice=0){const near=nearestByYear(rows,year,r=>typeof r.year==='number'?r.year:null),candidates=rows.filter(r=>r.year===near.year);return{near,candidates,row:candidates[Math.max(0,Math.min(choice,candidates.length-1))]||near.row};}
export class SwissTimeMatcher{
 private years:Promise<number[]>|null=null;
 private points=new Map<string,Promise<{rows:SourceFootprint[];sourceUrl:string;retrievedAt:string;limited:boolean}>>();
 constructor(private loader:(url:string)=>Promise<any>=fetchData){}
 private async sources(lon:number,lat:number){
  if(!this.years)this.years=this.loader('/data/imagery-products.json').then(p=>{if(!p.swiss?.availableYears?.length)throw Error('SWISSIMAGE time states unavailable');return p.swiss.availableYears as number[];}).catch(e=>{this.years=null;throw e;});
  const url=swissMetadataUrl(lon,lat,null);
  if(!this.points.has(url)){if(this.points.size>=30)this.points.delete(this.points.keys().next().value!);this.points.set(url,this.loader(url).then(d=>({rows:normaliseSwissMetadata(d),sourceUrl:url,retrievedAt:new Date().toISOString(),limited:(d.results?.length||0)>=200})).catch(e=>{this.points.delete(url);throw e;}));}
  const[years,data]=await Promise.all([this.years,this.points.get(url)!.then(data=>({...data,metadataError:undefined as string|undefined})).catch(e=>({rows:[] as SourceFootprint[],sourceUrl:url,retrievedAt:new Date().toISOString(),limited:false,metadataError:e.message||String(e)}))]);return{years,data};
 }
 async history(lon:number,lat:number):Promise<SwissImageHistory>{
  const{years,data}=await this.sources(lon,lat);
  const flights=[...new Set(data.rows.map(r=>Number(r.attributes.flightyear)).filter(y=>Number.isInteger(y)&&y>=1926&&chooseSwissAcquisition(data.rows,y,years)?.flightYear===y))].sort((a,b)=>a-b);
  return{years:flights.length?flights:[...years].sort((a,b)=>a-b),basis:flights.length?'flight':'mosaic',sourceUrl:data.sourceUrl,retrievedAt:data.retrievedAt,limited:data.limited,warning:data.metadataError?'Flight metadata unavailable; slider dates are mosaic states, not capture dates.':undefined};
 }
 async match(lon:number,lat:number,year:number):Promise<SwissImageMatch>{
  const{years,data}=await this.sources(lon,lat);const c=chooseSwissAcquisition(data.rows,year,years);
  return {targetYear:year,mosaicYear:c?.mosaicYear??closestMosaicYear(year,years),flightYear:c?.flightYear??null,deltaYears:c?c.flightYear-year:null,sourceUrl:data.sourceUrl,attributes:c?.attributes??null,retrievedAt:data.retrievedAt,status:c?'matched':'unavailable',limited:data.limited,metadataError:data.metadataError};
 }
}
