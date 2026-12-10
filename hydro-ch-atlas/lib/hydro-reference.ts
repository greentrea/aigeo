import {fresh, type HydroStatus, type Station} from './hydrology.ts';

export type HydroReference = {
  key:string; source:string; periodStart:number; periodEnd:number;
  monthlyMeans:Array<number|null>; annualMean?:number|null;
  sampleYears?:number|null; spanYears?:number; sourceUrl:string;
  method:string; notes?:string;archiveNotes?:string|null; fetchedAt?:string;
};
export type ComparisonBasis = 'monthly'|'official';
export type StationComparison = {
  status:HydroStatus; basis:ComparisonBasis; label:string;
  value:number; valueKind:'24h'|'instant'; mean:number|null;
  ratio:number|null; deviation:number|null; reference:HydroReference|null;
};
export const MONTHLY_LABELS:Record<HydroStatus,string> = {
  very_low:'stark unter dem Monatsmittel', low:'unter dem Monatsmittel',
  normal:'nahe am Monatsmittel', high:'über dem Monatsmittel',
  very_high:'stark über dem Monatsmittel', no_data:'ohne Referenz',
};
const monthFormat = new Intl.DateTimeFormat('en',{timeZone:'Europe/Zurich',month:'numeric'});
export function observationMonth(station:Station){
  const date=new Date(station.measuredAt??'');
  return Number.isFinite(date.getTime())?Number(monthFormat.format(date))-1:new Date().getMonth();
}
export function referenceMean(station:Station){
  const q=station.reference?.monthlyMeans[observationMonth(station)];
  return q!==null&&q!==undefined&&Number.isFinite(q)&&q>0?q:null;
}
export function monthlyStatus(ratio:number):HydroStatus{
  return ratio<.5?'very_low':ratio<.8?'low':ratio<=1.2?'normal':ratio<=2?'high':'very_high';
}
export function stationComparison(station:Station,basis:ComparisonBasis='monthly',now=Date.now()):StationComparison|null{
  if(station.kind!=='river'||station.unit!=='m³/s'||!fresh(station,now))return null;
  const value=basis==='monthly'?(station.mean24h??station.value):station.value;
  if(value===null||!Number.isFinite(value)||value<0)return null;
  if(basis==='official')return station.status==='no_data'?null:{status:station.status,basis,label:'BAFU-Tagesperzentilklasse',value,valueKind:'instant',mean:null,ratio:null,deviation:null,reference:null};
  const mean=referenceMean(station);if(mean===null||!station.reference)return null;
  const ratio=value/mean,status=monthlyStatus(ratio);
  return {status,basis,label:MONTHLY_LABELS[status],value,valueKind:station.mean24h!==null?'24h':'instant',mean,ratio,deviation:(ratio-1)*100,reference:station.reference};
}
export const percentLabel=(value:number|null)=>value===null?'–':`${value>0?'+':''}${new Intl.NumberFormat('de-CH',{maximumFractionDigits:0}).format(Math.abs(value)<.5?0:value)} %`;
