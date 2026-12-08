/** Inventory epochs remain a separate clock from records and image acquisition dates. */
export type HistoricalClock='records'|'imagery'|'outlines';
export interface OutlineEpoch {date:string;year:number;features:any[]}
export function outlineDate(value:unknown):string|null {
 if(typeof value!=='string')return null;const match=/^(\d{4})-(\d{2})-(\d{2})(?:T|$)/.exec(value);if(!match)return null;
 const [year,month,day]=match.slice(1).map(Number),d=new Date(Date.UTC(year,month-1,day));
 return year>=1000&&year<=2100&&d.getUTCFullYear()===year&&d.getUTCMonth()===month-1&&d.getUTCDate()===day?value.slice(0,10):null;
}
export function outlineEpochs(data:any):OutlineEpoch[]{
 const groups=new Map<string,any[]>();
 for(const f of data?.features||[]){const p=f.properties||{},date=outlineDate(p.src_date);if(!date||p.line_type!=='glac_bound'||p.rec_status!=='okay'||!['Polygon','MultiPolygon'].includes(f.geometry?.type)||!f.geometry.coordinates?.length)continue;const rows=groups.get(date)||[];rows.push(f);groups.set(date,rows);}
 return [...groups].sort(([a],[b])=>a.localeCompare(b)).map(([date,features])=>({date,year:Number(date.slice(0,4)),features}));
}
/** Default to a real available epoch; never manufacture a year between surveys. */
export function resolveOutlineDate(epochs:OutlineEpoch[],requested:string|null):string|null{return epochs.find(e=>e.date===requested)?.date??epochs.at(-1)?.date??null;}
/** Record mode draws only same-year geometry. Several surveys in one year remain separately selectable. */
export function outlineForYear(epochs:OutlineEpoch[],year:number,requested:string|null=null):OutlineEpoch|null {
 const same=epochs.filter(e=>e.year===year);return same.find(e=>e.date===requested)??same.at(-1)??null;
}
export function historicalSceneYear(clock:HistoricalClock,recordYear:number,date:string|null){return clock==='outlines'&&outlineDate(date)?Number(date!.slice(0,4)):recordYear;}
