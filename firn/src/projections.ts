import { esc, fmt, fetchData } from './data';

export type ProjectionScenario='SSP126'|'SSP245'|'SSP370'|'SSP585';
export type ProjectionMetric='remaining'|'volume'|'area';
export type ProjectionScope='glacier'|'national';
export interface ProjectionGlacierRef {id:number;name?:string;country?:string;lat?:number;lon?:number}
export interface ProjectionSeries {years:number[];volumeKm3:(number|null)[];areaKm2:(number|null)[];available?:boolean[];baseline?:{year:number;volumeKm3:number|null;areaKm2:number|null};footprints?:Record<string,{fragments:ProjectionFragment[]}>;uncertainty?:null}
export interface ProjectionFragment {tile:number[];extent:number;rings:number[][][]}
export interface ProjectionData {sgiId:string;name:string;mapboxId:number;baselineYear:number;uncertainty:null;scenarios:Partial<Record<ProjectionScenario,ProjectionSeries>>}
export interface ProjectionManifest {id:string;sourceUrl:string;baselineYear:number;years:number[];scenarios:{id:ProjectionScenario;label:string;color:string}[];statistic?:string;uncertainty?:string;provider?:string;licence?:string;model?:string;modelPublication?:string;contextPublication?:string;dataPolicy?:string;polygonPrecision?:string;[key:string]:unknown}
export interface ProjectionIndex {namespace:string;count:number;glaciers:{sgiId:string;name:string;bounds:number[];wgmsId?:number;projectionAvailable?:boolean;projectionScenarios?:string[]}[]}
export interface ProjectionCrosswalk {byWgms:Record<string,string>;bySgi?:Record<string,number>;warning:string;matches:{sgiId:string;wgmsId:number;method:string;status:string;[key:string]:unknown}[]}
export interface ProjectionFeature {type:'Feature';id:string;geometry:{type:'Polygon';coordinates:number[][][]};properties:{sgiId:string;year:number;scenario:ProjectionScenario;areaKm2:number|null;volumeKm3:number|null;representation:'projected-footprint';source:string;fragment:number;tile:number[];extent:number}}
export interface ProjectionGeometryMeta {requestedYear:number;sourceYear:number;year:number;scenario:ProjectionScenario;scope:ProjectionScope;sgiId:string|null;glacierCount:number;availableCount:number;featureCount:number;catalogueCount:number;dataAvailable:boolean;representation:'projected-footprint';sourceUrl:string;source:string;note:string;bounds?:number[];linkStatus?:string}
export interface ProjectionGeometryResult {features:ProjectionFeature[];meta:ProjectionGeometryMeta}
export interface ProjectionCallbacks {onChange?:()=>void;onYear?:(year:number)=>void;onGeometry?:(features:ProjectionFeature[],meta:ProjectionGeometryMeta)=>void|Promise<void>}
interface NationalBundle {year:number;scenario:ProjectionScenario;catalogueCount:number;availableCount:number;glaciers:{sgiId:string;fragments:ProjectionFragment[];areaKm2:number|null;volumeKm3:number|null}[];notes:string[]}
const scenarioOrder:ProjectionScenario[]=['SSP126','SSP245','SSP370','SSP585'];
const defaultScenarios=[{id:'SSP126',label:'SSP1-2.6',color:'#55a98b'},{id:'SSP245',label:'SSP2-4.5',color:'#c0a250'},{id:'SSP370',label:'SSP3-7.0',color:'#cc8762'},{id:'SSP585',label:'SSP5-8.5',color:'#bd6972'}] as const;
const supportedYears=Array.from({length:41},(_,i)=>2020+i*2);
const sourceUrl='https://doi.glamos.ch/scenarios/';

/** Nearest supported model year; ties resolve earlier. It does not search for non-null values. */
export function nearestProjectionYear(year:number,years:number[]=supportedYears):number {
 const target=Number.isFinite(year)?year:2020;
 return years.reduce((best,y)=>Math.abs(y-target)<Math.abs(best-target)||(Math.abs(y-target)===Math.abs(best-target)&&y<best)?y:best,years[0]??2020);
}
/** Values retain true zero and null. Remaining volume uses that SSP's own published 2020 baseline. */
export function projectionValue(series:ProjectionSeries|undefined,year:number,metric:ProjectionMetric):number|null {
 if(!series)return null;const i=series.years.indexOf(year);if(i<0)return null;
 const v=metric==='area'?series.areaKm2[i]:series.volumeKm3[i];
 if(typeof v!=='number'||!Number.isFinite(v)||v<0)return null;
 if(metric!=='remaining')return v;
 const b=series.baseline?.volumeKm3??series.volumeKm3[series.years.indexOf(2020)];
 return typeof b==='number'&&Number.isFinite(b)&&b>0?v/b*100:null;
}
export function projectionFragmentsToFeatures(glaciers:NationalBundle['glaciers'],year:number,scenario:ProjectionScenario):ProjectionFeature[] {
 return glaciers.flatMap(g=>g.fragments.filter(f=>Array.isArray(f.rings)&&f.rings.length>0).map((f,i)=>({type:'Feature' as const,id:`${scenario}-${year}-${g.sgiId}-${i}`,geometry:{type:'Polygon' as const,coordinates:f.rings},properties:{sgiId:g.sgiId,year,scenario,areaKm2:g.areaKm2??null,volumeKm3:g.volumeKm3??null,representation:'projected-footprint' as const,source:sourceUrl,fragment:i,tile:f.tile,extent:f.extent}})));
}

export class ProjectionView {
 scenario:ProjectionScenario='SSP245';
 metric:ProjectionMetric='remaining';
 scope:ProjectionScope='glacier';
 manifest:ProjectionManifest|null=null;
 index:ProjectionIndex|null=null;
 crosswalk:ProjectionCrosswalk|null=null;
 national:{scenarios:Record<ProjectionScenario,ProjectionSeries>}|null=null;
 data:ProjectionData|null=null;
 glacier:ProjectionGlacierRef|null=null;
 sgiId:string|null=null;
 loading=false;
 error:string|null=null;
 year=2025;
 onChange:()=>void=()=>{};
 onYear:(year:number)=>void=()=>{};
 onGeometry:(features:ProjectionFeature[],meta:ProjectionGeometryMeta)=>void|Promise<void>=()=>{};
 private loadingPromise:Promise<void>|null=null;
 private container:HTMLElement|null=null;
 private selectionRequest=0;
 private geometryRequest=0;
 private glacierCache=new Map<string,Promise<ProjectionData>>();
 private nationalCache=new Map<string,Promise<NationalBundle>>();
 constructor(callbacks:ProjectionCallbacks={}){Object.assign(this,callbacks);}
 async load():Promise<void> {
  if(this.manifest&&this.index&&this.crosswalk&&this.national)return;
  if(this.loadingPromise)return this.loadingPromise;
  this.loading=true;this.error=null;
  this.loadingPromise=Promise.all([fetchData<ProjectionManifest>('/projections/manifest.json'),fetchData<ProjectionIndex>('/projections/index.json'),fetchData<ProjectionCrosswalk>('/projections/crosswalk.json'),fetchData<{scenarios:Record<ProjectionScenario,ProjectionSeries>}>('/projections/national.json')]).then(([m,i,c,n])=>{this.manifest=m;this.index=i;this.crosswalk=c;this.national=n;this.loading=false;this.onChange();}).catch(e=>{this.loading=false;this.error=e instanceof Error?e.message:String(e);this.loadingPromise=null;this.onChange();throw e;});
  return this.loadingPromise;
 }
 async select(glacier:ProjectionGlacierRef|null):Promise<void> {
  const ticket=++this.selectionRequest;++this.geometryRequest;this.glacier=glacier;this.sgiId=null;this.data=null;this.error=null;
  await this.load();if(ticket!==this.selectionRequest)return;
  if(glacier&&(!glacier.country||glacier.country==='CH'))this.sgiId=this.crosswalk!.byWgms[String(glacier.id)]||null;
  if(!glacier)this.scope='national';
  if(!this.sgiId){this.onChange();return;}
  const entry=this.index!.glaciers.find(g=>g.sgiId===this.sgiId);
  if(entry?.projectionAvailable===false){this.onChange();return;}
  this.loading=true;const sgi=this.sgiId;
  if(!this.glacierCache.has(sgi)){
   if(this.glacierCache.size>=4)this.glacierCache.delete(this.glacierCache.keys().next().value!);
   this.glacierCache.set(sgi,fetchData<ProjectionData>(`/projections/glaciers/${encodeURIComponent(sgi)}.json.gz`).catch(e=>{this.glacierCache.delete(sgi);throw e;}));
  }
  try{const d=await this.glacierCache.get(sgi)!;if(ticket!==this.selectionRequest)return;this.data=d;this.loading=false;this.onChange();}
  catch(e){if(ticket!==this.selectionRequest)return;this.loading=false;this.error=e instanceof Error?e.message:String(e);this.onChange();}
 }
 async geometry(year:number):Promise<ProjectionGeometryResult> {
  const ticket=++this.geometryRequest;await this.load();const actual=nearestProjectionYear(year,this.manifest!.years||supportedYears),scenario=this.scenario,scope=this.scope,sgiId=this.sgiId;let records:NationalBundle['glaciers']=[],catalogueCount=scope==='national'?(this.index?.count||1400):1;
  if(scope==='national'){
   const key=`${scenario}-${actual}`;
   if(!this.nationalCache.has(key)){
    if(this.nationalCache.size>=3)this.nationalCache.delete(this.nationalCache.keys().next().value!);
    this.nationalCache.set(key,fetchData<NationalBundle>(`/projections/footprints/${key}.json.gz`).catch(e=>{this.nationalCache.delete(key);throw e;}));
   }
   const b=await this.nationalCache.get(key)!;records=b.glaciers;catalogueCount=b.catalogueCount;
  }else{
   const series=this.data?.scenarios[scenario],footprint=series?.footprints?.[String(actual)];
   if(sgiId&&series&&footprint){const i=series.years.indexOf(actual);records=[{sgiId,fragments:footprint.fragments,areaKm2:series.areaKm2[i]??null,volumeKm3:series.volumeKm3[i]??null}];}
  }
  const features=projectionFragmentsToFeatures(records,actual,scenario);const entry=this.index?.glaciers.find(g=>g.sgiId===sgiId);
  const meta:ProjectionGeometryMeta={requestedYear:year,sourceYear:actual,year:actual,scenario,scope,sgiId,glacierCount:records.length,availableCount:records.length,featureCount:features.length,catalogueCount,dataAvailable:features.length>0,representation:'projected-footprint',sourceUrl:this.manifest?.sourceUrl||sourceUrl,source:'GLAMOS / VAW ETH Zurich · GloGEM · BEYOND ICE',note:'Published projected planimetric extent; not a future ice thickness field or volumetric body. Missing features remain unavailable. Approximate 25 m vector-tile quantization; no local geometry is inferred from volume.',...(entry?{bounds:entry.bounds}:{}),...(sgiId?{linkStatus:'Conservative inferred SGI–WGMS metadata link; not a published identifier crosswalk'}:{})};
  if(ticket===this.geometryRequest)await this.onGeometry(features,meta);return{features,meta};
 }
 reading(year:number){
  const sourceYear=nearestProjectionYear(year,this.manifest?.years||supportedYears),value=projectionValue(this.sourceSeries(this.scenario),sourceYear,this.metric);
  return{year:sourceYear,scenario:this.scenario,scenarioLabel:this.scenarios().find(s=>s.id===this.scenario)?.label||this.scenario,scope:this.scope,name:this.scope==='national'?'All Swiss glaciers':this.data?.name||this.glacier?.name||'Selected glacier',metric:this.metric,value,unit:this.unit(),label:this.metric==='remaining'?'Ice remaining':this.metric==='volume'?'Ice volume':'Glacier area',valueText:value==null?'Unavailable':fmt(value,this.metric==='remaining'?1:this.metric==='volume'?3:2)};
 }
 private scenarios(){return this.manifest?.scenarios||defaultScenarios;}
 private sourceSeries(scenario:ProjectionScenario):ProjectionSeries|undefined{return this.scope==='national'?this.national?.scenarios[scenario]:this.data?.scenarios[scenario];}
 private unit(){return this.metric==='remaining'?'% of 2020 ice volume':this.metric==='volume'?'km³ of ice':'km²';}
 private rerender(){if(this.container)this.render(this.container,this.glacier,this.year);}
 private changed(updateGeometry=true){this.rerender();this.onChange();if(updateGeometry)void this.geometry(this.year).catch(e=>{this.error=e instanceof Error?e.message:String(e);this.rerender();});}
 private chooseYear(y:number){this.year=y;this.rerender();this.onYear(y);void this.geometry(y).catch(e=>{this.error=e instanceof Error?e.message:String(e);this.rerender();});}
 render(container:HTMLElement,glacier:ProjectionGlacierRef|null,year:number):void {
  this.container=container;this.year=year;if(glacier)this.glacier=glacier;
  const actual=nearestProjectionYear(year,this.manifest?.years||supportedYears),isNational=this.scope==='national',hasLink=!!this.sgiId,series=this.sourceSeries(this.scenario),value=projectionValue(series,actual,this.metric),entry=this.index?.glaciers.find(g=>g.sgiId===this.sgiId),title=isNational?'All Swiss glaciers':this.data?.name||entry?.name||this.glacier?.name||'Selected glacier';
  const decimals=this.metric==='remaining'?1:this.metric==='volume'?3:2;
  let content=`<style>${projectionStyles}</style><section class="projection-view" aria-label="Swiss glacier projections"><div class="projection-eyebrow">GloGEM <span>MODELLED SCENARIOS</span></div><h3>Future pathways</h3><p class="projection-intro">Explore how much Swiss glacier ice remains under four emissions pathways.</p><div class="projection-scope" role="group" aria-label="Projection coverage"><button data-projection-scope="glacier" class="${!isNational?'active':''}" ${hasLink?'':'disabled'}>Selected glacier</button><button data-projection-scope="national" class="${isNational?'active':''}">Swiss total</button></div>`;
  if(this.loading&&!this.data&&!isNational)content+='<div class="projection-empty" role="status">Loading published projection records…</div>';
  else if(!this.manifest)content+='<div class="projection-empty" role="status">Projection data have not loaded yet.</div>';
  else if(!isNational&&!hasLink)content+='<div class="projection-empty">No unambiguous SGI link is available for this WGMS glacier. Choose <b>Swiss total</b> to explore the national projections.</div>';
  else {
   content+=`<div class="projection-reading"><span>${esc(title)}</span><strong>${value==null?'Unavailable':fmt(value,decimals)}<small>${this.metric==='remaining'?'%':this.metric==='volume'?'km³':'km²'}</small></strong><p>${actual===year?`${actual} source projection`:`${year} selected · nearest supported model year ${actual}`}${this.metric==='remaining'?' · relative to the selected pathway’s 2020 volume':''}</p></div><div class="projection-metrics" role="group" aria-label="Projection quantity">${([['remaining','Ice remaining'],['volume','Volume'],['area','Area']] as const).map(([m,l])=>`<button data-projection-metric="${m}" class="${this.metric===m?'active':''}">${l}</button>`).join('')}</div><div class="projection-scenarios" role="group" aria-label="Emissions pathway">${this.scenarios().map(s=>`<button data-projection-scenario="${s.id}" class="${this.scenario===s.id?'active':''}" style="--scenario-color:${s.color}" aria-pressed="${this.scenario===s.id}"><i></i>${esc(s.label)}</button>`).join('')}</div>${this.chart(actual)}<label class="projection-year-label">Source model year <output id="projection-year-output">${actual}</output><input class="projection-year" aria-label="Projection model year" type="range" min="2020" max="2100" step="2" value="${actual}"></label><p class="projection-map-note">The map shows <b>${esc(this.scenarios().find(s=>s.id===this.scenario)?.label||this.scenario)}</b> footprints for <b>${actual}</b>. These describe projected extent; they do not reshape the reference ice body.</p>`;
   content+=`<div class="projection-values"><span>Pathway</span><span>${this.metric==='remaining'?'Ice remaining':this.metric==='volume'?'Ice volume':'Glacier area'}</span>${this.scenarios().map(s=>{const v=projectionValue(this.sourceSeries(s.id),actual,this.metric);return `<span><i style="background:${s.color}"></i>${esc(s.label)}</span><b>${v==null?'Unavailable':fmt(v,decimals)+(this.metric==='remaining'?'%':this.metric==='volume'?' km³':' km²')}</b>`;}).join('')}</div><button class="projection-export" type="button">Export scenario values</button>`;
  }
  if(this.error)content+=`<div class="projection-error" role="alert">${esc(this.error)}</div>`;
  const link=this.crosswalk?.matches.find(m=>m.sgiId===this.sgiId&&m.wgmsId===this.glacier?.id);
  content+=`<details class="projection-methods"><summary>Sources, baselines & uncertainty</summary><p><b>Data:</b> GLAMOS / VAW ETH Zurich, provided by Matthias Huss; BEYOND ICE by David Clara. GloGEM projections under SSP1-2.6, SSP2-4.5, SSP3-7.0 and SSP5-8.5.</p><p>Each pathway uses its own published 2020 baseline. The available endpoints do not document an ensemble mean/median or supply uncertainty bands. Pathway differences are not confidence intervals. Missing values remain unavailable.</p><p>Projected footprints are generalized source polygons, with approximately 25 m vector-tile quantization. A future local thickness field, top surface or bed surface is not supplied. The reference 3D ice body is an independent, dated model.</p>${link?`<p><b>Identity:</b> SGI ${esc(link.sgiId)} ↔ WGMS ${link.wgmsId}. This is a conservative inferred metadata link based on a unique official name/alias and the published point inside the SGI bounds; it is not a published identifier crosswalk. <a href="/projections/crosswalk.json" target="_blank" rel="noopener">Link evidence</a>.</p>`:''}<p><a href="${esc(this.manifest?.sourceUrl||sourceUrl)}" target="_blank" rel="noopener">Original GLAMOS application</a> · <a href="https://doi.org/10.3389/feart.2015.00054" target="_blank" rel="noopener">GloGEM methods</a> · <a href="https://doi.glamos.ch/GLAMOS_publication_and_data_policy.pdf" target="_blank" rel="noopener">Attribution policy</a> · <a href="/projections/manifest.json" target="_blank" rel="noopener">Data provenance</a></p></details></section>`;
  container.innerHTML=content;
  container.querySelectorAll<HTMLButtonElement>('[data-projection-scope]').forEach(b=>b.addEventListener('click',()=>{this.scope=b.dataset.projectionScope as ProjectionScope;this.changed();}));
  container.querySelectorAll<HTMLButtonElement>('[data-projection-metric]').forEach(b=>b.addEventListener('click',()=>{this.metric=b.dataset.projectionMetric as ProjectionMetric;this.changed(false);}));
  container.querySelectorAll<HTMLButtonElement>('[data-projection-scenario]').forEach(b=>b.addEventListener('click',()=>{this.scenario=b.dataset.projectionScenario as ProjectionScenario;this.changed();}));
  container.querySelectorAll<SVGElement>('[data-projection-year]').forEach(b=>{const choose=()=>this.chooseYear(Number(b.dataset.projectionYear));b.addEventListener('click',choose);b.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();choose();}});});
  const range=container.querySelector<HTMLInputElement>('.projection-year');range?.addEventListener('input',()=>{const output=container.querySelector('output');if(output)output.textContent=range.value;});range?.addEventListener('change',()=>this.chooseYear(Number(range.value)));
  container.querySelector('.projection-export')?.addEventListener('click',()=>this.exportCsv());
 }
 private chart(selected:number):string {
  const w=320,h=190,l=38,r=12,t=14,b=30,years=this.manifest?.years||supportedYears;const all=this.scenarios().flatMap(s=>years.map(y=>projectionValue(this.sourceSeries(s.id),y,this.metric)).filter((v):v is number=>v!=null));
  if(!all.length)return '<div class="projection-empty">No values are supplied for this quantity.</div>';
  const max=Math.max(this.metric==='remaining'?100:0,...all)||1,top=max*1.08,x=(y:number)=>l+(y-2020)/80*(w-l-r),yy=(v:number)=>t+(top-v)/top*(h-t-b);
  let svg=`<div class="projection-chart"><span>${esc(this.unit())}</span><svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Four Swiss glacier scenario trajectories, 2020 to 2100. Select a source year.">`;
  for(let i=0;i<=3;i++){const v=max*i/3;svg+=`<line x1="${l}" x2="${w-r}" y1="${yy(v)}" y2="${yy(v)}" class="projection-grid"/><text x="${l-7}" y="${yy(v)+4}" text-anchor="end">${fmt(v,this.metric==='remaining'||max>100?0:1)}</text>`;}
  for(const s of this.scenarios()){
   let path='',open=false;
   for(const y of years){const v=projectionValue(this.sourceSeries(s.id),y,this.metric);if(v==null){open=false;continue;}path+=`${open?'L':'M'}${x(y).toFixed(2)},${yy(v).toFixed(2)} `;open=true;}
   svg+=`<path d="${path}" fill="none" stroke="${s.color}" stroke-width="${this.scenario===s.id?2.6:1.4}" opacity="${this.scenario===s.id?1:.65}"/>`;
   const v=projectionValue(this.sourceSeries(s.id),selected,this.metric);if(v!=null)svg+=`<circle cx="${x(selected)}" cy="${yy(v)}" r="${this.scenario===s.id?4:2.5}" fill="${s.color}" stroke="#fff" stroke-width="1"/>`;
  }
  svg+=`<line x1="${x(selected)}" x2="${x(selected)}" y1="${t}" y2="${h-b}" stroke="#456a5c" stroke-width=".8" stroke-dasharray="3 3"/>`;
  for(const y of [2020,2040,2060,2080,2100])svg+=`<text x="${x(y)}" y="${h-8}" text-anchor="middle">${y}</text>`;
  const hit=(w-l-r)/40;
  for(const y of years){const values=this.scenarios().map(s=>{const v=projectionValue(this.sourceSeries(s.id),y,this.metric);return `${s.label}: ${v==null?'unavailable':fmt(v,2)}`;}).join('; ');svg+=`<rect data-projection-year="${y}" x="${Math.max(l,x(y)-hit/2)}" y="${t}" width="${hit}" height="${h-b-t}" fill="transparent" tabindex="0" role="button" aria-label="${y};${esc(values)}"><title>${y} · ${esc(values)}</title></rect>`;}
  return svg+'</svg></div>';
 }
 private exportCsv(){
  const quote=(v:unknown)=>'"'+String(v??'').replaceAll('"','""')+'"';const rows:unknown[][]=[['scenario','year','sgi_id','area_km2','volume_km3','volume_remaining_pct','baseline_year','representation']];
  for(const s of scenarioOrder){const d=this.sourceSeries(s);for(const y of this.manifest?.years||supportedYears){const i=d?.years.indexOf(y)??-1;rows.push([s,y,this.scope==='national'?'Swiss national':this.sgiId,i>=0?d!.areaKm2[i]:null,i>=0?d!.volumeKm3[i]:null,projectionValue(d,y,'remaining'),2020,'Published conditional scenario projection']);}}
  const blob=new Blob([rows.map(r=>r.map(quote).join(',')).join('\n')],{type:'text/csv;charset=utf-8'});const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`glamos-${this.scope==='national'?'switzerland':this.sgiId}-scenarios.csv`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 }
}

const projectionStyles=`
.projection-view{font:inherit;color:#244739}.projection-view *{box-sizing:border-box}.projection-eyebrow{font-size:12px;letter-spacing:.15em;font-weight:650;color:#6d8a7b;display:flex;justify-content:space-between;gap:8px}.projection-eyebrow span{letter-spacing:.06em;font-size:11px}.projection-view h3{font-family:Georgia,serif;font-size:28px;font-weight:400;margin:10px 0}.projection-intro{font-size:15px;line-height:1.55;color:#667a6d;margin:0 0 18px}.projection-scope,.projection-metrics{display:flex;border:1px solid #dce4db;border-radius:6px;overflow:hidden;margin:12px 0;background:#f7faf5}.projection-scope button,.projection-metrics button{border:0;border-right:1px solid #dce4db;flex:1;padding:10px 7px;background:none;color:#657c6c;font:inherit;font-size:14px;cursor:pointer}.projection-scope button:last-child,.projection-metrics button:last-child{border-right:0}.projection-scope button.active,.projection-metrics button.active{background:#284f40;color:white}.projection-scope button:disabled{opacity:.45;cursor:default}.projection-reading{padding:14px 0 10px}.projection-reading>span{font-size:14px;color:#647e6d}.projection-reading strong{display:block;font-size:42px;letter-spacing:-.05em;font-weight:400;line-height:1.25;margin:5px 0}.projection-reading strong small{font-size:19px;letter-spacing:0;margin-left:7px}.projection-reading p{font-size:13px;line-height:1.5;color:#7a8c7d;margin:5px 0}.projection-scenarios{display:grid;grid-template-columns:1fr 1fr;gap:7px;margin:14px 0}.projection-scenarios button{font:inherit;font-size:13px;text-align:left;cursor:pointer;border:1px solid #dce4db;border-radius:4px;padding:9px 8px;background:transparent;color:#4d6858}.projection-scenarios button.active{border-color:var(--scenario-color);box-shadow:inset 0 0 0 1px var(--scenario-color)}.projection-scenarios i,.projection-values i{display:inline-block;width:8px;height:8px;border-radius:50%;background:var(--scenario-color);margin-right:6px}.projection-chart>span{font-size:12px;color:#7c8a7e}.projection-chart svg{width:100%;height:auto;display:block;overflow:visible}.projection-chart text{font-size:12px;font-family:inherit;fill:#839082}.projection-grid{stroke:#dce5da;stroke-width:.7}.projection-chart rect:focus{outline:1px solid #4b7e67}.projection-year-label{display:block;font-size:14px;color:#677e6d;margin:12px 0}.projection-year-label output{float:right;font-weight:650;color:#2f5642}.projection-year{display:block;width:100%;accent-color:#426e55;margin:14px 0 8px}.projection-map-note{font-size:13px;line-height:1.6;background:#edf3e9;border-radius:5px;padding:12px;color:#67806c}.projection-map-note b{font-weight:600;color:#3c604a}.projection-values{display:grid;grid-template-columns:1fr 1fr;gap:10px;font-size:14px;border-top:1px solid #dee6da;padding-top:14px;margin-top:18px}.projection-values>span:nth-child(2),.projection-values>b{text-align:right}.projection-values>span:nth-child(-n+2){font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:#859080}.projection-values b{font-size:14px;font-weight:550}.projection-export{border:1px solid #cbd8c6;background:none;color:#496b50;border-radius:4px;padding:10px 12px;margin:18px 0 10px;font:inherit;font-size:14px;cursor:pointer}.projection-methods{border-top:1px solid #dce5d9;margin:16px 0 0;padding:14px 0}.projection-methods summary{font-size:14px;cursor:pointer;color:#58715e}.projection-methods p{font-size:13px;line-height:1.65;color:#758574}.projection-methods a{color:#3e7556;text-decoration:underline;text-underline-offset:3px}.projection-empty,.projection-error{font-size:14px;line-height:1.6;padding:18px 12px;margin:14px 0;background:#f1f5ee;color:#73836f;border-radius:4px}.projection-error{background:#f8ebe4;color:#9b5d4e}.projection-view button:focus-visible{outline:2px solid #527c5e;outline-offset:3px}@media(max-width:360px){.projection-scenarios button{font-size:12px}.projection-reading strong{font-size:36px}.projection-scope button{font-size:13px}}
`;
