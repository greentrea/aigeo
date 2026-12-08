import {WaybackRelease,waybackMetadataUrl,WAYBACK_INFO} from './wayback';
import {esc,fmt,fetchData} from './data';
import type {Photo} from './data';
import type {ImagerySource} from './imagery-frames';
import {SENTINEL_INFO} from './sentinel';

export interface ImageryContext {
 product:'swiss'|'wayback'|'sentinel'|'world'|'none'|'photo';
 source?:ImagerySource;
 year:number|null;
 release?:WaybackRelease|null;
 lon:number;
 lat:number;
 level:number;
 status:string;
 photo?:Photo|null;
 temporalMatch?:{targetYear:number;flightYear:number|null;deltaYears:number|null;mosaicYear:number;sourceUrl:string;limited:boolean}|null;
 matchLoading?:boolean;matchError?:string|null;targetYear?:number;
}
export interface TileRecord {
 url:string;product:'swiss'|'wayback'|'world'|'other';level:number;row:number;col:number;
 year:string|null;releaseNum?:number;observedAt:number;duration:number|null;
}
type Attributes=Record<string,unknown>;
export interface SourceFootprint {attributes:Attributes;date:string|null;resolution:string;name:string}
interface MetadataResult {kind:'swiss'|'wayback'|'world';url:string;footprints:SourceFootprint[]}
const SWISS_METADATA='https://api3.geo.admin.ch/rest/services/api/MapServer/identify';
const WORLD_METADATA='https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/4/query';

function finite(value:unknown):number|null {return typeof value==='number'&&Number.isFinite(value)?value:null;}
function value(a:Attributes,key:string):string {return a[key]==null||a[key]===''?'Not supplied':String(a[key]);}
function link(label:string,url:string):string {
 try {const u=new URL(url);if(!['https:','http:'].includes(u.protocol))return esc(label);}
 catch{return esc(label);}
 return `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`;
}
function fact(label:string,content:unknown):string {return `<div><dt>${esc(label)}</dt><dd>${esc(content??'Not supplied')}</dd></div>`;}
function query(url:string,params:Record<string,string>):string {const u=new URL(url);for(const [k,v] of Object.entries(params))u.searchParams.set(k,v);return u.toString();}
function pointValid(lon:number,lat:number):boolean {return Number.isFinite(lon)&&Number.isFinite(lat)&&Math.abs(lon)<=180&&Math.abs(lat)<=90;}

/** Actual centre-point footprint query; the selected mosaic year is not a flight date. */
export function swissMetadataUrl(lon:number,lat:number,year:number|null):string {
 const params:Record<string,string>={geometry:`${lon},${lat}`,geometryType:'esriGeometryPoint',sr:'4326',mapExtent:`${lon-.02},${lat-.02},${lon+.02},${lat+.02}`,imageDisplay:'1000,1000,96',tolerance:'0',returnGeometry:'false',lang:'en',layers:'all:ch.swisstopo.swissimage-product.metadata'};
 if(year!==null&&Number.isFinite(year))params.timeInstant=String(Math.trunc(year));
 return query(SWISS_METADATA,params);
}
export function worldMetadataUrl(lon:number,lat:number,level:number):string {
 const lod=Math.max(0,Math.min(23,Math.round(level)));
 return query(WORLD_METADATA,{f:'json',geometry:`${lon},${lat}`,geometryType:'esriGeometryPoint',inSR:'4326',spatialRel:'esriSpatialRelIntersects',outFields:'*',returnGeometry:'false',where:`MinMapLevel <= ${lod} AND MaxMapLevel >= ${lod}`});
}
/** Read acquisition metadata, never a cache release name or fetch timestamp. */
export function imageryDate(a:Attributes):string|null {
 const millis=finite(a.SRC_DATE2);
 if(millis!==null&&millis>0){const d=new Date(millis);if(Number.isFinite(d.getTime()))return d.toISOString().slice(0,10);}
 const encoded=String(a.SRC_DATE??'');
 if(/^\d{8}$/.test(encoded)){
  const date=`${encoded.slice(0,4)}-${encoded.slice(4,6)}-${encoded.slice(6,8)}`;
  const d=new Date(`${date}T00:00:00Z`);
  if(Number.isFinite(d.getTime())&&d.toISOString().startsWith(date))return date;
 }
 return null;
}
export function normaliseSwissMetadata(data:any):SourceFootprint[] {
 if(data?.error)throw new Error(String(data.error.message||'SWISSIMAGE metadata query failed'));
 return (Array.isArray(data?.results)?data.results:[]).filter((r:any)=>r.layerBodId==='ch.swisstopo.swissimage-product.metadata').map((r:any)=>{
  const a=r.attributes||{};const y=Number(a.flightyear);
  return {attributes:a,date:Number.isInteger(y)&&y>=1800&&y<=2200?String(y):null,resolution:value(a,'gsd'),name:`SWISSIMAGE ${value(a,'kbnum')}`};
 });
}
export function normaliseWorldMetadata(data:any):SourceFootprint[] {
 if(data?.error)throw new Error(String(data.error.message||'World Imagery metadata query failed'));
 return (Array.isArray(data?.features)?data.features:[]).map((r:any)=>{
  const a=r.attributes||{};const res=finite(a.SRC_RES)??finite(a.SAMP_RES);
  return {attributes:a,date:imageryDate(a),resolution:res!==null&&res>0?`${fmt(res, res<1?2:1)} m`:'Not supplied',name:String(a.NICE_NAME||a.SRC_DESC||'World Imagery source footprint')};
 });
}
/** Parse only observed resource URLs; no request is issued by this function. */
export function parseImageryTileUrl(input:string,observedAt=Date.now(),duration:number|null=null):TileRecord|null {
 let u:URL;try{u=new URL(input);}catch{return null;}
 if(!['https:','http:'].includes(u.protocol))return null;
 const swiss=u.pathname.match(/\/ch\.swisstopo\.swissimage(?:-product)?\/default\/([^/]+)\/3857\/(\d+)\/(\d+)\/(\d+)\.(?:jpe?g|png)$/i);
 if(swiss&&/(?:^|\.)geo\.admin\.ch$/i.test(u.hostname))return {url:u.toString(),product:'swiss',year:swiss[1],level:Number(swiss[2]),col:Number(swiss[3]),row:Number(swiss[4]),observedAt,duration};
 const archive=u.pathname.match(/\/MapServer\/tile\/(\d+)\/(\d+)\/(\d+)\/(\d+)\/?$/i);
 if(archive&&/^wayback(?:-[ab])?\.maptiles\.arcgis\.com$/i.test(u.hostname))return{url:u.toString(),product:'wayback',releaseNum:Number(archive[1]),year:null,level:Number(archive[2]),row:Number(archive[3]),col:Number(archive[4]),observedAt,duration};
 const esri=u.pathname.match(/\/tile\/(\d+)\/(\d+)\/(\d+)\/?$/i);
 if(esri&&/(?:^|\.)(?:arcgis\.com|arcgisonline\.com)$/i.test(u.hostname))return {url:u.toString(),product:/\/World_Imagery\/MapServer\/tile\//i.test(u.pathname)?'world':'other',year:null,level:Number(esri[1]),row:Number(esri[2]),col:Number(esri[3]),observedAt,duration};
 return null;
}

/** View-centre source metadata plus a passive ledger of imagery tile resource URLs. */
export class ImageryInspector {
 private context:ImageryContext|null=null;
 private contextKey='';
 private result:MetadataResult|null=null;
 private state:'idle'|'loading'|'ready'|'error'='idle';
 private error='';
 private ticket=0;
 private destroyed=false;
 private opened=false;
 private observer:PerformanceObserver|null=null;
 private cache=new Map<string,Promise<MetadataResult>>();
 private ledger=new Map<string,TileRecord>();
 private summary=document.getElementById('imagery-summary');
 private toggle=document.getElementById('imagery-toggle');
 private panel=document.getElementById('imagery-panel');
 private close=document.getElementById('imagery-close');
 private details=document.getElementById('imagery-details');
 private onToggle=()=>this.setOpen(!this.opened);
 private onClose=()=>this.setOpen(false);
 private onKey=(e:KeyboardEvent)=>{if(e.key==='Escape'&&this.opened){this.setOpen(false);this.toggle?.focus();}};
 constructor(){
  this.toggle?.addEventListener('click',this.onToggle);
  this.close?.addEventListener('click',this.onClose);
  document.addEventListener('keydown',this.onKey);
  this.setOpen(false);
  this.observeTiles();
 }
 /** Call after a product/year change or after navigation becomes stationary. Errors render in-panel. */
 async update(next:ImageryContext):Promise<void> {
  if(this.destroyed)return;
  const key=JSON.stringify([next.product,next.year,next.release,next.lon,next.lat,next.level,next.status,next.photo,next.temporalMatch,next.matchLoading,next.matchError,next.targetYear]);
  if(key===this.contextKey&&this.state!=='error')return;
  this.contextKey=key;
  const ticket=++this.ticket;
  this.context={...next};this.error='';
  if(next.product==='none'||next.product==='photo'||next.product==='sentinel') {this.result=null;this.state='ready';this.render();return;}
  if(!pointValid(next.lon,next.lat)||(next.product==='world'&&!Number.isFinite(next.level))){
   this.state='error';this.error='Source metadata needs a valid view centre and imagery level.';this.render();return;
  }
  const kind=next.product;
  const url=kind==='swiss'?swissMetadataUrl(next.lon,next.lat,next.year):kind==='wayback'&&next.release?waybackMetadataUrl(next.release,next.lon,next.lat,next.level):worldMetadataUrl(next.lon,next.lat,next.level);
  if(this.result?.url===url){this.state='ready';this.render();return;}
  this.result=null;this.state='loading';this.render();
  let pending=this.cache.get(url);
  if(!pending){
   if(this.cache.size>=80)this.cache.delete(this.cache.keys().next().value!);
   pending=fetchData(url).then(data=>({kind,url,footprints:kind==='swiss'?normaliseSwissMetadata(data):normaliseWorldMetadata(data)}));
   this.cache.set(url,pending);
   pending.catch(()=>{if(this.cache.get(url)===pending)this.cache.delete(url);});
  }
  try{
   const result=await pending;
   if(this.destroyed||ticket!==this.ticket)return;
   this.result=result;this.state='ready';this.render();
  }catch(e){
   if(this.destroyed||ticket!==this.ticket)return;
   this.state='error';this.error=e instanceof Error?e.message:String(e);this.render();
  }
 }
 setOpen(open:boolean):void {
  this.opened=open;
  if(this.panel)this.panel.hidden=!open;
  this.toggle?.setAttribute('aria-expanded',String(open));
  if(open)this.render();
 }
 destroy():void {
  this.destroyed=true;++this.ticket;this.observer?.disconnect();
  this.toggle?.removeEventListener('click',this.onToggle);this.close?.removeEventListener('click',this.onClose);
  document.removeEventListener('keydown',this.onKey);this.cache.clear();
 }
 private observeTiles():void {
  if(typeof performance!=='undefined')for(const entry of performance.getEntriesByType('resource'))this.record(entry as PerformanceResourceTiming);
  if(typeof PerformanceObserver==='undefined')return;
  try{
   this.observer=new PerformanceObserver(list=>{let changed=false;for(const entry of list.getEntries())changed=this.record(entry as PerformanceResourceTiming)||changed;if(changed&&this.opened)this.renderLedger();});
   this.observer.observe({type:'resource',buffered:true});
  }catch{this.observer?.disconnect();this.observer=null;}
 }
 private record(entry:PerformanceResourceTiming):boolean {
  const observedAt=(typeof performance!=='undefined'?performance.timeOrigin:Date.now())+entry.startTime;
  const tile=parseImageryTileUrl(entry.name,observedAt,Number.isFinite(entry.duration)?entry.duration:null);
  if(!tile)return false;
  const old=this.ledger.get(tile.url);if(old&&old.observedAt>=tile.observedAt)return false;
  this.ledger.delete(tile.url);this.ledger.set(tile.url,tile);
  while(this.ledger.size>80)this.ledger.delete(this.ledger.keys().next().value!);
  return true;
 }
 private summaryText():string {
  const c=this.context;if(!c)return 'Imagery source information';
  if(c.product==='none')return 'No imagery layer active';
  if(c.product==='photo')return `Photograph · ${c.photo?.captureDate||'Capture date unavailable'}`;
  if(c.product==='sentinel')return `Sentinel-2 · annual mosaic ${c.year} · 10 m · EOX`;
  const prefix=c.product==='swiss'?`SWISSIMAGE · mosaic ${c.year??'current'}`:c.product==='wayback'?`Wayback · release ${c.release?.date??'unknown'}`:'World Imagery';
  if(c.product==='swiss'&&c.matchLoading)return `${prefix} · matching flight to ${c.targetYear}…`;
  if(this.state==='loading')return `${prefix} · checking view-centre source…`;
  if(this.state==='error')return `${prefix} · source lookup unavailable`;
  const sources=this.result?.footprints||[];
  if(!sources.length)return `${prefix} · no source footprint returned at centre`;
  if(sources.length>1)return `${prefix} · ${sources.length} source footprints at centre`;
  const s=sources[0];return `${prefix} · ${c.product==='swiss'?'flight':'acquired'} ${s.date??'date unavailable'} · ${s.resolution}`;
 }
 private render():void {
  if(this.summary)this.summary.textContent=this.summaryText();
  if(!this.opened||!this.details||!this.context)return;
  const c=this.context;
  const scope=`<p class="imagery-scope">Source metadata at the view centre: ${esc(fmt(Math.abs(c.lat),5))}° ${c.lat<0?'S':'N'}, ${esc(fmt(Math.abs(c.lon),5))}° ${c.lon<0?'W':'E'}. It does not describe every pixel across the scene.</p>`;
  let content='';
  if(c.product==='none')content='<p>No imagery layer is active. Terrain and other visible layers have their own source records.</p>';
  else if(c.product==='photo')content=this.photoDetails(c.photo);
  else if(c.product==='sentinel')content=`<p>Sentinel-2 annual cloudless mosaic ${c.year}. This combines acquisitions; it is not one dated photograph.</p><p>${esc(c.source?.copyright)}</p><a href="${SENTINEL_INFO}" target="_blank" rel="noopener">EOX source and licence</a>`;
  else if(this.state==='loading')content='<p role="status">Looking up the source footprint at the current view centre…</p>';
  else if(this.state==='error')content=`<p class="imagery-error" role="status">Source metadata is unavailable: ${esc(this.error)}</p><p>The imagery can remain visible while its source service is unavailable.</p>`;
  else if(this.result)content=this.metadataDetails(this.result,c);
  this.details.innerHTML=`<div class="imagery-current"><h3>${esc(c.product==='swiss'?'SWISSIMAGE source':c.product==='wayback'?'World Imagery Wayback source':c.product==='world'?'World Imagery source':c.product==='photo'?'Photograph source':'Imagery state')}</h3>${c.status?`<p class="imagery-state">${esc(c.status)}</p>`:''}${c.product==='swiss'||c.product==='world'||c.product==='wayback'?scope:''}${content}</div><section class="imagery-ledger"><h3>Observed tile requests</h3><p>Session resource URLs. A requested mosaic year is a product state, not its aerial capture date.</p><div id="imagery-tile-ledger"></div></section>`;
  this.renderLedger();
 }
 private photoDetails(p?:Photo|null):string {
  if(!p)return '<p>No photograph metadata supplied.</p>';
  return `<dl class="imagery-facts">${fact('Capture date',p.captureDate||p.captureDateText||'Unknown')}${fact('Date precision',p.datePrecision)}${fact('Photographer / credit',p.credit)}${fact('Provider',p.provider)}${fact('Licence / rights',p.licence)}</dl><p>${link('Original photograph',String(p.originalImageUrl||p.imagePath))} · ${link('Archive source and metadata',p.sourcePage)} · ${link('Rights',p.licenceUrl)}</p><p>A dated photograph does not establish the acquisition date or geometry of the terrain behind it.</p>`;
 }
 private metadataDetails(result:MetadataResult,c:ImageryContext):string {
  const m=c.temporalMatch;
  const temporal=result.kind==='swiss'?(m?.flightYear!=null?`<p class="imagery-state">Linked to ${esc(m.targetYear)}: nearest documented glacier-point flight ${esc(m.flightYear)} (${m.deltaYears!>0?'+':''}${esc(m.deltaYears)} years).${m.limited?' Closest among returned records; provider result limit reached.':''} ${link('Temporal source records',m.sourceUrl)}</p>`:c.matchError?`<p>Temporal matching unavailable: ${esc(c.matchError)}. Mosaic state is provisional.</p>`:'') :'';
  const requested=result.kind==='wayback'?`Wayback release ${c.release?.date??'unknown'} (archive ID ${c.release?.releaseNum??'unknown'}). This is a publication date, not the image acquisition date. Source metadata is selected for zoom ${Math.floor(c.level)}.`:result.kind==='swiss'?`Requested mosaic state: ${c.year??'current'}. Flight years below are the actual source acquisition years.`:`Requested metadata level: ${Math.max(0,Math.min(23,Math.round(c.level)))}. Overlapping footprints are listed separately.`;
  const items=result.footprints.map((s,i)=>{
   const a=s.attributes;
   const rows=result.kind==='swiss'?
    fact('Actual flight year',s.date||'Not supplied')+fact('Ground sample distance',s.resolution)+fact('Source tile / sheet',value(a,'kbnum'))+fact('Colour mode',value(a,'colormode'))+fact('Provider mosaic state',value(a,'bgdi_flugjahr')):
    fact('Acquisition date',s.date||'Not supplied')+fact('Source resolution',s.resolution)+(finite(a.SAMP_RES)!==null?fact('Tile sampling',`${fmt(finite(a.SAMP_RES),2)} m`):'')+fact('Reported accuracy',finite(a.SRC_ACC)!==null&&Number(a.SRC_ACC)>=0?`${fmt(finite(a.SRC_ACC),2)} m`:'Not supplied')+fact('Source description',value(a,'SRC_DESC'))+fact('Credit / provider',value(a,'NICE_DESC'))+fact('Metadata levels',`${value(a,'MinMapLevel')}–${value(a,'MaxMapLevel')}`)+fact('Source block',value(a,'BlockName'))+fact('Cache release',value(a,'ReleaseName'));
   return `<article class="imagery-source-record"><h4>${esc(s.name)}${result.footprints.length>1?` · ${i+1}/${result.footprints.length}`:''}</h4><dl class="imagery-facts">${rows}</dl><details><summary>Original source attributes</summary><pre class="raw-inspector">${esc(JSON.stringify(a,null,2))}</pre></details></article>`;
  }).join('');
  return `${temporal}${result.kind==='wayback'&&c.release?`<p>${link('Exact Wayback release item','https://www.arcgis.com/home/item.html?id='+c.release.itemID)}</p>`:''}<p>${esc(requested)}</p>${items||'<p>No source footprint was returned for this centre and product state. No capture date is inferred.</p>'}<p>${link('Open this source metadata query',result.url)} · ${link('Provider service',result.kind==='swiss'?'https://map.geo.admin.ch/':result.kind==='wayback'?WAYBACK_INFO:'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer')}</p>`;
 }
 private renderLedger():void {
  const holder=this.details?.querySelector('#imagery-tile-ledger');if(!holder)return;
  const c=this.context;
  const all=[...this.ledger.values()].reverse();
  const relevant=c?.product==='swiss'||c?.product==='world'||c?.product==='wayback'?all.filter(r=>r.product===c.product):all;
  const rows=relevant.slice(0,24);
  holder.innerHTML=rows.length?`<p>${esc(rows.length)} most recent ${c?.product==='swiss'?'SWISSIMAGE':c?.product==='world'?'World Imagery':'map'} tile URLs recorded.</p><ol class="imagery-tile-list">${rows.map(r=>`<li>${link(`${r.product==='swiss'?'SWISSIMAGE '+r.year:r.product==='wayback'?'Wayback release ID '+r.releaseNum:r.product==='world'?'World Imagery':'Other ArcGIS tile'} · z${r.level} · row ${r.row} · col ${r.col}`,r.url)}<time datetime="${esc(new Date(r.observedAt).toISOString())}">${esc(new Date(r.observedAt).toLocaleTimeString())}</time><code>${esc(r.url)}</code></li>`).join('')}</ol>`:'<p>No matching imagery tile URL has been recorded in this session. Navigate the scene to request imagery tiles.</p>';
 }
}
