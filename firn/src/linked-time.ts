import {EvidenceTime,nearestEvidenceYear} from './evidence-time';
import {OutlineEpoch,outlineForYear,HistoricalClock} from './outline-time';
export type LayerLinks=Record<HistoricalClock,boolean>;
export function restoreLinks(value:string|null,legacy:boolean):LayerLinks{if(value===null)return{records:legacy,imagery:legacy,outlines:legacy};const keys=new Set(value.split(','));return{records:keys.has('records'),imagery:keys.has('imagery'),outlines:keys.has('outlines')};}
export function matchReference(time:EvidenceTime,links:LayerLinks,year:number,recordYears:number[],epochs:OutlineEpoch[]):EvidenceTime{
 const next={...time,linked:false};
 if(links.records)next.records=nearestEvidenceYear(recordYears,year);
 if(links.imagery)next.imagery=year;
 if(links.outlines){next.outlineYear=year;next.outlineDate=outlineForYear(epochs,year)?.date??null;}
 return next;
}
export function tickPosition(date:string|number,min:number,max:number){const y=typeof date==='number'?date:Number(date.slice(0,4))+(date.length>=10?(Date.parse(date+'T00:00:00Z')-Date.UTC(Number(date.slice(0,4)),0,1))/(Date.UTC(Number(date.slice(0,4))+1,0,1)-Date.UTC(Number(date.slice(0,4)),0,1)):0);return max===min?50:100*(y-min)/(max-min);}
