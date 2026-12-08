import {HistoricalClock,OutlineEpoch,outlineForYear} from './outline-time';

/** Every displayed evidence family keeps its own date, even when another clock is active. */
export interface EvidenceTime {
 active:HistoricalClock;
 linked:boolean;
 records:number;
 imagery:number;
 outlineYear:number;
 outlineDate:string|null;
}
export function nearestEvidenceYear(years:number[],target:number):number {
 const valid=years.filter(Number.isFinite);
 return valid.length?valid.reduce((a,b)=>Math.abs(b-target)<Math.abs(a-target)||(Math.abs(b-target)===Math.abs(a-target)&&b<a)?b:a):target;
}
export function evidenceReferenceYear(time:EvidenceTime):number {
 return time.active==='imagery'?time.imagery:time.active==='outlines'?time.outlineYear:time.records;
}
/** Linked matching selects real records, exact-year outlines and an imagery target; no interpolation. */
export function selectEvidenceTime(time:EvidenceTime,clock:HistoricalClock,year:number,epochs:OutlineEpoch[],recordYears:number[],date:string|null=null):EvidenceTime {
 if(!Number.isInteger(year))return time;
 const selected=clock==='outlines'?outlineForYear(epochs,year,date):null;
 if(clock==='outlines'&&!selected)return time;
 const next={...time,active:clock};
 if(clock==='records')next.records=year;
 if(clock==='imagery')next.imagery=year;
 if(clock==='outlines'){next.outlineYear=year;next.outlineDate=selected!.date;}
 if(time.linked){
  next.records=clock==='records'?year:nearestEvidenceYear(recordYears,year);
  next.imagery=year;
  next.outlineYear=year;
  next.outlineDate=outlineForYear(epochs,year,clock==='outlines'?date:null)?.date??null;
 }
 return next;
}
