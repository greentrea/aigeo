import {Glacier,displayName} from './data';
/** Editorial starting points for teaching, not a measured popularity ranking. */
export const familiarIds=[360,473,7,899,1536,1074,3458,3639,3754,3113,1659,27193,122,86,353,290,57,332,94,205,695,391,1673,359,389,491];
export interface CatalogueFilter{query:string;region:string;country:string;type:string;year:number|null}
const searchNames=new WeakMap<Glacier,{full:string;core:string;compact:string;names:string[]}>();
/** Source names often omit the generic glacier suffix (e.g. WGMS “STEIN”). */
function normalise(text:string){return text.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/ß/g,'ss').replace(/ae/g,'a').replace(/oe/g,'o').replace(/ue/g,'u').replace(/[^\p{L}\p{N}]+/gu,' ').trim();}
function glacierRoot(text:string){return text.replace(/(?:gletscher|glaciers?|glaciares?|glaciars?|glaciar|glace|jokull|ferner|breen|glacieren|glaciaren)/g,' ').replace(/\s+/g,' ').trim();}
function searchKey(g:Glacier){let key=searchNames.get(g);if(!key){const names=[normalise(g.name),normalise(displayName(g))],full=names.join(' '),core=glacierRoot(full);key={full,core,compact:core.replaceAll(' ',''),names:names.map(n=>glacierRoot(n).replaceAll(' ',''))};searchNames.set(g,key);}return key;}
export function filterCatalogue(rows:Glacier[],f:CatalogueFilter){
 const q=normalise(f.query),root=glacierRoot(q)||q,compact=root.replaceAll(' ',''),terms=root.split(' '),id=/^(?:wgms\s*)?(\d+)$/.exec(q)?.[1];
 const filtered=rows.filter(g=>(!f.region||g.region===f.region)&&(!f.country||g.country===f.country)&&(!f.type||g.types?.includes(f.type))&&(!f.year||g.first!=null&&g.last!=null&&g.first<=f.year&&g.last>=f.year));
 if(!q)return filtered;
 const matches:{g:Glacier;score:number}[]=[];
 for(const g of filtered){
  if(id){if(String(g.id)===id)matches.push({g,score:0});continue;}
  const key=searchKey(g);if(!key.full.includes(q)&&!key.compact.includes(compact)&&!terms.every(t=>key.core.includes(t)))continue;
  matches.push({g,score:key.names.includes(compact)?0:key.names.some(n=>n.startsWith(compact))?1:2});
 }
 if(q)matches.sort((a,b)=>a.score-b.score);
 return matches.map(m=>m.g);
}
export function orderCatalogue(rows:Glacier[],order:string){const rank=new Map(familiarIds.map((id,i)=>[id,i]));return [...rows].sort((a,b)=>order==='name'?displayName(a).localeCompare(displayName(b))||a.id-b.id:order==='recent'?(b.last??-Infinity)-(a.last??-Infinity)||a.id-b.id:order==='span'?((b.last??0)-(b.first??0))-((a.last??0)-(a.first??0))||a.id-b.id:(rank.get(a.id)??1e8)-(rank.get(b.id)??1e8)||a.id-b.id);}
