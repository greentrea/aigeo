import {IceComparison} from './ice-comparison';
import {SceneSequence} from './scene-sequence';
import {LoadingProgress,remainingTime,type LoadingPhase} from './loading-progress';
import {HIKING_SOURCE,HIKING_LEGEND} from './hiking-trails';
import {SENTINEL_INFO} from './sentinel';
import type {ImageryProvider} from './imagery-navigation';
import {setupSceneSharing} from './scene-sharing';
import {LayerLinks,restoreLinks,matchReference,tickPosition} from './linked-time';
import {ImageryEpoch} from './imagery-navigation';
import {WAYBACK_INFO} from './wayback';
import {HistoryFrame,HistoryPlayer,rangeHistory,abortable,remainingHistory,yearlyImagery} from './history-playback';
import {dockLayout,setMarkup} from './stable-layout';
import {AnimationExport} from './animation-export';
import {predictionFrames} from './prediction-animation';
import {updates} from './updates';
import {measurementGuides} from './explain';
import {filterCatalogue,orderCatalogue,familiarIds} from './catalogue';
import {ContextMap} from './context-map';
import {resolveOutlineDate,outlineForYear,outlineDate} from './outline-time';
import {EvidenceTime,evidenceReferenceYear,nearestEvidenceYear,selectEvidenceTime} from './evidence-time';
import {LearningView} from './learning';
import {observationSelection} from './swiss-time';
import {slopeClasses,aspectClasses,TerrainMode} from './terrain-raster';
import { Glacier, GlacierData, Photo, Row, displayName, esc, fmt, countryName, regionName, yearOf, fetchData, unpackCatalogue, getGlacierData, featuredIds, nearestByYear, seriesFor, observationYears, makeCsv, download, FOG_DOI, AMCE_DOI, FOG_VERSION, AMCE_VERSION } from './data';
import { ProjectionView, nearestProjectionYear } from './projections';
import { IceBodyView } from './icebody';
import { ImageryInspector } from './imagery';
import { chart } from './chart';
import { SceneController } from './scene';
import { openMethods, setupMethods, updateMethodsPhotos } from './methods';
const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!;
const icons: Record<string, string> = { search: '<circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/>', filter: '<path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="2.5" fill="currentColor"/><circle cx="15" cy="17" r="2.5" fill="currentColor"/>', share: '<path d="M12 16V3m-5 5 5-5 5 5M5 13v7h14v-7"/>', globe: '<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>', reset: '<path d="M5 8a8 8 0 1 1-1 9M5 3v5h5"/>', layers: '<path d="m2 8 10-5 10 5-10 5Zm0 5 10 5 10-5M2 18l10 5 10-5"/>', play: '<path d="m8 4 12 8-12 8Z" fill="currentColor" stroke="none"/>', pause: '<path d="M7 4h3v16H7zM14 4h3v16h-3z" fill="currentColor" stroke="none"/>', mountain: '<path d="m2 20 8-15 6 10 3-4 4 9ZM7 10l3 3 3-3"/>' };
const icon = (name: string) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name] || icons.mountain}</svg>`;
$('#search-icon').innerHTML = icon('search');
$('#filters').innerHTML = icon('filter');
$('#share').innerHTML = icon('share');
$('#home').innerHTML = icon('globe');
$('#reset-view').innerHTML = icon('reset');
$('#layers-toggle').innerHTML = icon('layers');
$('#play').innerHTML = icon('play');
const params = new URLSearchParams(location.hash.slice(1));
const state = { catalogue: [] as Glacier[], index: new Map<number, Glacier>(), featured: [] as Glacier[], selected: null as Glacier | null, data: null as GlacierData | null, photos: [] as Photo[], allPhotos: [] as Photo[], year: Number(params.get('year')) || 2025, tab: 'measurements', metric: params.get('metric') || 'annual', mode: params.get('mode') || 'glacier', limit: 30, frontSeries: 0, recordChoice: 0, amceIndex: 0, edition: 2024, analysisType: 'hillshade', loading: false, loaded: false, request: 0, counts: {} as any, thickness: null as any, global: null as any, glambie: null as any, globalType: 'amce' };
const scene = new SceneController();
const iceComparison=new IceComparison(scene);
const sequence=new SceneSequence(scene,syncDockLayout,playing=>iceComparison.setPlaying(playing));
scene.imageryNavigation.choose(['swiss','wayback','sentinel'].includes(params.get('imagerySource')||'')?params.get('imagerySource') as ImageryProvider:'auto');
let timer: number | undefined;
let searchTimer: number | undefined;
const projections = new ProjectionView();
const body = new IceBodyView(scene);
const learning = new LearningView(scene,body);
const imageryInspector = new ImageryInspector();
const historyPlayer=new HistoryPlayer();
let historyPreparation:AbortController|null=null;
const loadingProgress=new LoadingProgress();let loadingTick:number|undefined,loadingStarted=0,loadingScope='';
let animationExport:AnimationExport;
let exportKind:'history'|'prediction'='history';
let historyFrame:HistoryFrame|null=null;
let layoutFrame=0,lastClearance=0,lastPadding='',temporalFrame=0;let paddingTarget:any=null;
let opening = false;
let explicitPoints=params.has('points');
function defaultPoints(show:boolean){
 if(explicitPoints)return;
 $<HTMLInputElement>('#layer-points').checked=show;
 if(scene.ready||scene.fallback)scene.setVisibility('points',show);
}
let backdropPhoto:Photo|null=null;
const validYear=(key:string)=>{const n=Number(params.get(key));return Number.isInteger(n)&&n>=1000&&n<=2100?n:null;};
const initialOutline=outlineDate(params.get('outlineDate'));
let times:EvidenceTime={active:params.get('clock')==='imagery'?'imagery':params.get('clock')==='outlines'?'outlines':'records',linked:params.get('linkDates')==='1',records:state.year,imagery:validYear('imageryYear')??(params.get('clock')==='outlines'&&initialOutline?Number(initialOutline.slice(0,4)):state.year),outlineYear:validYear('outlineYear')??(initialOutline?Number(initialOutline.slice(0,4)):state.year),outlineDate:initialOutline};
let referenceYear=validYear('refYear')??state.year;
let links:LayerLinks=restoreLinks(params.get('links'),params.has('linkDates')?params.get('linkDates')==='1':true);
times.linked=false;
let waybackReleasePick=Number(params.get('wayback'))||null;
let timePanel:EvidenceTime['active']|null=null;
let referenceBounds={key:'',min:1900,max:2026};
const chainIcon=(linked:boolean)=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${linked?'<path d="m10 13 4-4m-6 7-1 1a4 4 0 0 1-6-6l4-4a4 4 0 0 1 6 0m2 1 1-1a4 4 0 0 1 6 6l-4 4a4 4 0 0 1-6 0"/>':'<path d="m8 16-1 1a4 4 0 0 1-6-6l3-3m12 0 1-1a4 4 0 0 1 6 6l-3 3M9 3v3m6 12v3M3 9h3m12 6h3M5 5l14 14"/>'}</svg>`;
let renderedListCount=0,hasMoreGlaciers=false,listPagePending=false;
let observedYear = params.get('tab')==='future'?2025:state.year;
let futureYear = Number(params.get('futureYear')) || 2050;
let projectionSelection = 0;
let thicknessPromise: Promise<any> | null = null;
let globalPromise: Promise<any> | null = null;
let catalogueReady=false;let browseAll=true;const orderedCatalogue=new Map<string,Glacier[]>();
function toast(text: string) { $('#toast').textContent = text; $('#toast').classList.add('visible'); setTimeout(() => $('#toast').classList.remove('visible'), 3500); }
const catalogueDrawer=matchMedia('(max-width:1180px)');
function setCatalogueOpen(open:boolean,focus=false){
 const drawer=open&&catalogueDrawer.matches,panel=$('.explorer'),toggle=$('#mobile-explore');
 panel.classList.toggle('mobile-visible',drawer);$('#catalogue-scrim').hidden=!drawer;toggle.setAttribute('aria-expanded',String(drawer));toggle.setAttribute('aria-label',drawer?'Close glacier catalogue':'Open glacier catalogue');
 if(drawer){panel.setAttribute('role','dialog');panel.setAttribute('aria-modal','true');}else{panel.removeAttribute('role');panel.removeAttribute('aria-modal');}
 if(open&&focus)$('#search').focus();else if(!open&&focus)toggle.focus();
}
function setProfileCollapsed(collapsed:boolean){
 $('.detail-panel').classList.toggle('collapsed',collapsed);const button=$('#collapse-detail');button.setAttribute('aria-expanded',String(!collapsed));button.setAttribute('aria-label',collapsed?'Expand glacier profile':'Collapse glacier profile');button.textContent=collapsed?'+':'−';syncDockLayout();
}
function setNav() { $('.detail-panel').classList.toggle('impact-panel',state.mode==='glacier'&&state.tab==='impact'); $('.detail-panel').classList.toggle('learning-panel',state.mode==='glacier'&&state.tab==='learn'); if (state.mode === 'glacier')
    $('.detail-panel').classList.remove('global-summary'); document.body.classList.toggle('globe-mode', state.mode === 'globe'); $('#nav-glacier').classList.toggle('active', state.mode==='glacier'&&!['learn','future'].includes(state.tab)); $('#nav-globe').classList.toggle('active', state.mode === 'globe'); $('#nav-learn').classList.toggle('active',state.mode==='glacier'&&state.tab==='learn');$('#nav-future').classList.toggle('active',state.mode==='glacier'&&state.tab==='future'); }
function updateHash(includeCamera = false) { const p = new URLSearchParams();learning.hash(p); if (state.selected)
    p.set('glacier', String(state.selected.id)); p.set('year', String(state.year));p.set('clock',times.active);p.set('linkDates','0');p.set('refYear',String(referenceYear));p.set('links',Object.entries(links).filter(([,v])=>v).map(([k])=>k).join(',')||'none');if(waybackReleasePick)p.set('wayback',String(waybackReleasePick));p.set('imageryYear',String(times.imagery));p.set('outlineYear',String(times.outlineYear));if(times.outlineDate)p.set('outlineDate',times.outlineDate); p.set('imagerySource',scene.imageryNavigation.provider); p.set('mode', state.mode);p.set('catalogue',browseAll?'all':'highlights'); p.set('metric', state.metric); p.set('tab', state.tab); p.set('dem', String(state.edition)); p.set('scenario', projections.scenario); p.set('scope',projections.scope); p.set('futureYear', String(futureYear));p.set('terrain',scene.terrainMode);p.set('terrainOpacity',String(scene.terrainOpacity));p.set('sun',String(scene.terrainAzimuth)); for (const key of ['points', 'outline', 'imagery', 'thickness', 'wgi', 'hiking'])
    p.set(key, $<HTMLInputElement>('#layer-' + key).checked ? '1' : '0'); p.set('body', scene.iceBodyEnabled ? '1' : '0'); if (includeCamera && scene.ready)
    p.set('camera', scene.cameraHash()); history.replaceState(null, '', '#' + p); }
function getPhotos(id: number) { const all = state.allPhotos.filter(p => p.wgmsId === id); const seen = new Set<string>(); return all.filter(p => { const k = String(p.imagePath).split('/').pop() || p.id; if (seen.has(k))
    return false; seen.add(k); return true; }).sort((a, b) => (a.year || 0) - (b.year || 0)); }
function thumb(id: number) { const p=state.allPhotos.find(p=>p.wgmsId===id); return p ? String(p.thumbnailUrl||p.imagePath) : undefined; }
function renderList(append=false) {
    const q = $<HTMLInputElement>('#search').value.trim().toLowerCase();
    const reg = $<HTMLSelectElement>('#region-filter').value;
    const country = $<HTMLSelectElement>('#country-filter').value;
    const type = $<HTMLSelectElement>('#type-filter').value;
    const cy = Number($<HTMLInputElement>('#coverage-year').value) || null;
    const filtered = !!(q || reg || country || type || cy);
    const order=$<HTMLSelectElement>('#catalogue-sort').value||'familiar';
    const all=true;
    let source=all?(catalogueReady?state.catalogue:state.featured):state.featured;
    if(all&&catalogueReady){if(!orderedCatalogue.has(order))orderedCatalogue.set(order,orderCatalogue(state.catalogue,order));source=orderedCatalogue.get(order)!;}else source=orderCatalogue(source,order);
    const rows=filtered?filterCatalogue(source,{query:q,region:reg,country,type,year:cy}):source;
    $('#catalogue-heading').textContent=state.mode==='globe'?'World glaciers':'Glaciers';
    $('#catalogue-description').textContent=state.mode==='globe'?'Choose any glacier to visit it on the map.':'Find a glacier, then explore its changes.';
    $('#list-label').textContent=all&&!catalogueReady?'LOADING GLOBAL CATALOGUE':filtered?'MATCHING GLACIERS':all?'GLOBAL CATALOGUE':'FAMILIAR GLACIERS';
    $('#result-count').textContent=all&&!catalogueReady?'…':fmt(rows.length);
    const html=rows.slice(append?renderedListCount:0,state.limit).map(g => { const img = thumb(g.id); return `<button class="glacier-card ${state.mode==='glacier'&&state.selected?.id===g.id?'selected' : ''}" data-glacier="${g.id}" aria-label="Explore ${esc(displayName(g))}, ${esc(countryName(g.country))}">${img ? `<img class="glacier-thumb" src="${esc(img)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">` : `<span class="glacier-thumb glacier-placeholder">${icon('mountain')}</span>`}<span class="glacier-card-copy"><strong>${esc(displayName(g))}</strong><small>${esc(countryName(g.country))}</small><span class="card-record">${g.first && g.last ? `${g.first}–${g.last}` : 'Dates unavailable'} · ${g.types?.includes('mass_balance') ? 'mass balance' : g.types?.includes('amce') ? 'mass-change estimate' : 'monitoring'}</span></span><span class="card-dot"></span></button>`; }).join('') || '<div class="empty-state">No matching glaciers. Try another name or remove a filter.</div>';
    const list=$('#glacier-list');list.querySelector('.list-tail')?.remove();if(append)list.insertAdjacentHTML('beforeend',html);else list.innerHTML=html;
    renderedListCount=Math.min(state.limit,rows.length);hasMoreGlaciers=rows.length>renderedListCount;
    if(hasMoreGlaciers||!catalogueReady)list.insertAdjacentHTML('beforeend','<div class="list-tail" role="status" aria-label="Loading more glaciers">…</div>');
    list.setAttribute('aria-busy',String(!catalogueReady||listPagePending));
}
function populateFilters() { const regions = [...new Set(state.catalogue.map(g => g.region).filter(Boolean))].sort(); $<HTMLSelectElement>('#region-filter').innerHTML = '<option value="">All regions</option>' + regions.map(r => `<option value="${esc(r)}">${esc(regionName(r))}</option>`).join(''); const countries = [...new Set(state.catalogue.map(g => g.country).filter(Boolean))].sort((a, b) => countryName(a).localeCompare(countryName(b))); $<HTMLSelectElement>('#country-filter').innerHTML = '<option value="">All countries</option>' + countries.map(c => `<option value="${esc(c)}">${esc(countryName(c))}</option>`).join(''); }
async function selectGlacier(id: number, opts: {
    fly?: boolean;
    keepYear?: boolean;
    preserveClock?: boolean;
} = {}) {
    id = Number(id);
    const g = state.index.get(id) || state.featured.find(g => g.id === id);
    if (!g) {
        toast('Glacier not found in the versioned catalogue.');
        return;
    }
    if(!opts.preserveClock){times.active='records';times.outlineDate=null;}
    if(!opts.preserveClock&&(state.tab==='future'||(state.mode==='globe'&&state.tab==='learn')))state.tab='measurements';
    setProfileCollapsed(false);
    learning.close();
    if(state.loaded||opts.fly!==false)closeOpening();
    stopPlayback();
    if(scene.iceBodyEnabled) void scene.setIceBody(null,false);
    scene.clearProjection();
    iceComparison.clear();
    const ticket = ++state.request;
    state.selected = g;
    defaultPoints(g.id!==360);
    timePanel=null;
    state.mode = 'glacier';
    state.data = null;
    state.photos = getPhotos(id);
    if (!scene.ready && $('#scene-error').hidden === false)
        showSceneFallback();
    state.loading = true;
    state.frontSeries = 0;
    state.amceIndex = 0;
    setNav();
    $('#map-title').textContent = displayName(g);
    $('#map-region').textContent = regionName(g.region).toUpperCase();
    $('#map-subtitle').textContent = `${countryName(g.country)} · ${Math.abs(g.lat).toFixed(2)}° ${g.lat >= 0 ? 'N' : 'S'}, ${Math.abs(g.lon).toFixed(2)}° ${g.lon >= 0 ? 'E' : 'W'}`;
    $('#glacier-name').textContent = displayName(g);
    $('#glacier-country').textContent = `${countryName(g.country)} · ${regionName(g.region)}`;
    $('#profile-id').textContent = `WGMS ${g.id}`;
    $('.observation-badge').textContent = g.types.includes('mass_balance') ? 'MONITORED' : 'ARCHIVE';
    $('#profile-stats').innerHTML = '';
    renderList();
    $('#detail-content').innerHTML = '<div class="detail-loading"><span class="inline-spinner"></span>Loading original monitoring records</div>';
    $('#detail-content').scrollTop=0;
    setCatalogueOpen(false);
    scene.showGlacier(g, undefined, opts.fly !== false).catch(e => console.warn(e));
    try {
        const d = await getGlacierData(id);
        if (ticket !== state.request)
            return;
        state.data = d;
        state.loading = false;
        if (!opts.keepYear) {
            const latestObs = Math.max(...(d.mass_balance || []).filter(r => typeof r.annual_balance === 'number').map(r => r.year));
            state.year = Number.isFinite(latestObs) ? latestObs : g.last || 2025;
        }
        if (!seriesFor(d, state.metric).length)
            state.metric = (d.mass_balance || []).some(r => typeof r.annual_balance === 'number') ? 'annual' : d.amce?.length ? 'amce' : (d.change || []).some(r => r.elevation_change != null) ? 'elevation' : d.front_variation?.length ? 'front' : 'area';
        if (d.front_variation?.length) {
            const ids = [...new Set(d.front_variation.map(r => r.series_id ?? 0))];
            state.frontSeries = ids.includes(0) ? 0 : Number(ids[0]);
        }
        if(state.tab==='future'){if(!opts.keepYear)observedYear=state.year;state.year=futureYear;}
        if(!opts.preserveClock){times={...times,records:state.tab==='future'?observedYear:state.year,outlineDate:null};times=matchReference(times,links,referenceYear,observationYears(d),scene.outlineEpochs);if(state.tab!=='future')state.year=times.records;}
        configureTimeline();
        renderStats();
        setTab(state.tab);
        scene.showGlacier(g, d, false).catch(e => console.warn(e));
        setYear(state.year, false, false);
        updateHash();
    }
    catch (e: any) {
        if (ticket !== state.request)
            return;
        state.loading = false;
        $('#detail-content').innerHTML = `<div class="empty-state">The original records could not be loaded.<br>${esc(e.message)}<button class="primary-action" id="retry-data">Retry glacier data</button></div>`;
        $('#retry-data').addEventListener('click', () => selectGlacier(id, { keepYear: true }));
    }
}
function renderStats() { const d = state.data!, g = state.selected!; const areas = (d.state || []).filter(r => typeof r.area === 'number').sort((a, b) => String(b.date).localeCompare(a.date)); const mbAreas = (d.mass_balance || []).filter(r => typeof r.area === 'number').sort((a, b) => b.year - a.year); const area = areas[0] || mbAreas[0]; const ay = yearOf(area?.date) || area?.year; const count = (d.mass_balance || []).filter(r => typeof r.annual_balance === 'number').length; $('#profile-stats').innerHTML = `<div class="profile-stat"><b>${g.first && g.last ? g.last - g.first : '—'} <small>yrs</small></b><span>archive span${g.first ? ' · ' + g.first : ''}</span></div><div class="profile-stat"><b>${area ? fmt(area.area / 1e6, 2) : '—'} <small>km²</small></b><span>${ay ? 'area · ' + ay : 'area unavailable'}</span></div><div class="profile-stat"><b>${fmt(count || ((d.change || []).length))}</b><span>${count ? 'annual balance records' : 'change records'}</span></div>`; }
function historicalControlsVisible(){return state.mode==='globe'||!['learn','future'].includes(state.tab);}
function sceneYear(){return historicalControlsVisible()?(timePanel?evidenceReferenceYear({...times,records:state.year}):referenceYear):state.tab==='future'?observedYear:state.year;}
function currentRecordYears(){if(state.mode==='globe')return(state.globalType==='glambie'?state.glambie?.global||[]:state.global?.global||[]).map((r:Row)=>Number(r.year??Math.floor(r.end_dates))).filter(Number.isFinite);return state.data?observationYears(state.data):[];}
function imageryEpochs():ImageryEpoch[]{return scene.imageryNavigation.state?.epochs||[];}
function applyReferenceYear(year:number,render=true){
 historyFrame=null;
 if(!Number.isInteger(year)||year<1000||year>2100)return;
 referenceYear=year;times=matchReference({...times,records:state.year},links,year,currentRecordYears(),state.mode==='glacier'?scene.outlineEpochs:[]);
 if(links.imagery)waybackReleasePick=null;
 state.year=times.records;observedYear=state.year;state.recordChoice=0;
 if(render){if(state.mode==='globe')renderGlobal();else if(state.data)renderDetail();}
 scene.updateOutline(times.outlineYear,times.outlineDate);updateTemporal();updateHash();clearTimeout(timer);timer=window.setTimeout(()=>void syncSceneYear(),160);
}
function renderTicks(id:string,epochs:{date:string;year:number}[],min:number,max:number,discrete=false){
 const groups=new Map<number,string[]>();epochs.forEach((e,i)=>{const x=discrete?100*i/Math.max(1,epochs.length-1):tickPosition(e.year,min,max);if(x<0||x>100)return;const labels=groups.get(x)||[];labels.push(e.date);groups.set(x,labels);});
 setMarkup($('#'+id),[...groups].map(([x,labels])=>`<i style="left:${x}%" title="${esc(labels.join(', '))}"></i>`).join(''));
}
function configureTimeline(){
 const r=$<HTMLInputElement>('#timeline');
 if(state.tab==='future'&&state.mode==='glacier'){r.min='2020';r.max='2100';r.step='2';$('#timeline-start').textContent='2020';$('#timeline-end').textContent='2100';$('#timeline-ticks').innerHTML='';return;}
 r.step='1';if(!state.data)return;
 const years=observationYears(state.data);if(state.tab==='photos')state.photos.forEach(p=>{if(p.year)years.push(p.year);});
 const ys=[...new Set(years)].sort((a,b)=>a-b),min=ys[0]??state.year,max=ys.at(-1)??state.year;
 r.min=String(min);r.max=String(max);state.year=Math.max(min,Math.min(max,state.year));observedYear=state.year;
 $('#timeline-start').textContent=String(min);$('#timeline-end').textContent=String(max);$('#timeline-ticks').innerHTML=ys.map(y=>`<i style="left:${100*(y-min)/Math.max(1,max-min)}%" title="${y}"></i>`).join('');
}
function syncDockLayout(){
 if(layoutFrame)return;layoutFrame=requestAnimationFrame(()=>{
  layoutFrame=0;const dock=$('.time-dock'),workspace=$('#workspace'),mobile=getComputedStyle(workspace).getPropertyValue('--sheet-layout').trim()==='1',detail=$('.detail-panel'),detailHeight=opening?0:detail.getBoundingClientRect().height;
  const dockRect=dock.getBoundingClientRect(),axisRect=$('#reference-timeline').getBoundingClientRect();
  if(axisRect.width){dock.style.setProperty('--axis-left',Math.max(0,axisRect.left-dockRect.left-dock.clientLeft-parseFloat(getComputedStyle(dock).paddingLeft))+'px');dock.style.setProperty('--axis-right',Math.max(0,dockRect.right-axisRect.right-dock.clientLeft-parseFloat(getComputedStyle(dock).paddingRight))+'px');}
  const compactTools=mobile||workspace.clientHeight<600;workspace.classList.toggle('compact-scene-tools',compactTools);
  const toolSlot=compactTools?'bottom-right':'top-right';document.querySelectorAll<HTMLElement>('.native-analysis').forEach(tool=>{if(tool.slot!==toolSlot)tool.slot=toolSlot;});
  const dockBounds=!opening&&!dock.hidden&&dock.getClientRects().length?dock.getBoundingClientRect():null,dockInset=dockBounds?Math.round(workspace.getBoundingClientRect().bottom-dockBounds.bottom)+8:8;
  const next=dockLayout(lastClearance,dockBounds?.height||0,workspace.clientHeight,mobile,opening||catalogueDrawer.matches?0:$('.explorer').getBoundingClientRect().width,opening?0:detail.getBoundingClientRect().width,detailHeight,dockInset);
  const profileClearance=mobile&&!opening?Math.round(detailHeight)+'px':'0px';if(workspace.style.getPropertyValue('--profile-clearance')!==profileClearance)workspace.style.setProperty('--profile-clearance',profileClearance);
  if(lastClearance!==next.clearance){lastClearance=next.clearance;document.documentElement.style.setProperty('--time-clearance',next.clearance+'px');}
  const key=JSON.stringify(next.padding),target=scene.ready?scene.view:scene.fallback;if(scene.historyLocked)return;if(key===lastPadding&&target===paddingTarget)return;lastPadding=key;paddingTarget=target;
  if(scene.ready&&scene.view)scene.view.padding=next.padding;scene.fallback?.setPadding(next.padding);
 });
}
function renderTimeControls(){
 const inLesson=state.mode==='glacier'&&state.tab==='learn';$('.time-dock').hidden=inLesson;if(inLesson){syncDockLayout();return;}
 const visible=historicalControlsVisible(),epochs=state.mode==='glacier'?scene.outlineEpochs:[],future=state.mode==='glacier'&&state.tab==='future';
 const nav=scene.imageryNavigation.state,images=imageryEpochs(),recordYears=currentRecordYears(),context=scene.getImageryContext();renderPlayButton();
 const clips=visible&&state.mode==='glacier'&&state.selected?.id===360&&!scene.fallback;
 $('#aletsch-clips').hidden=!clips;$('#play-linked').hidden=!clips;
 for(const id of ['play-flow','play-retreat'])$<HTMLButtonElement>('#'+id).disabled=!scene.ready||state.loading;
 $('.time-dock').classList.toggle('has-clips',clips);
 $('.time-dock').classList.toggle('expanded-dates',!$('#time-options').hidden||timePanel!==null);
 $('#reference-controls').hidden=!visible;$('#prediction-controls').hidden=!future;$('#availability').hidden=!visible;$('#time-range-setting').hidden=future;$('.time-bar').hidden=future;
 $<HTMLInputElement>('#prediction-year').value=String(state.year);$<HTMLInputElement>('#prediction-timeline').value=String(state.year);
 $('#imagery-chip').hidden=!visible;$('#outline-chip').hidden=!visible;$<HTMLButtonElement>('#play').disabled=!(visible||future)||state.loading||(!scene.ready&&!scene.fallback)||(future&&!predictionReady());$<HTMLButtonElement>('#frame-export').disabled=!(visible||future)||state.mode!=='glacier'||state.loading||(future&&!predictionReady());
 $('#pin-header').hidden=!visible||timePanel===null;
 $('#pin-description').textContent=timePanel==='imagery'?'Choose an imagery date to hold independently.':timePanel==='outlines'?'Choose a real survey date to hold independently.':'Choose a measurement year to hold independently.';
 for(const key of ['records','imagery','outlines'] as const){const id=key==='records'?'record':key==='outlines'?'outline':'imagery',button=$<HTMLButtonElement>('#link-'+key);button.hidden=!visible;setMarkup(button,chainIcon(links[key]));button.setAttribute('aria-pressed',String(links[key]));button.title=links[key]?'Linked to comparison year. Click to hold this layer’s date.':'Date held independently. Click to follow the comparison year.';button.setAttribute('aria-label',`${links[key]?'Unlink':'Link'} ${key==='records'?'data and points':key==='outlines'?'outline':'imagery'} ${links[key]?'from':'to'} comparison year`);$('#'+id+'-clock').setAttribute('aria-pressed',String(visible&&timePanel===key));$('#'+id+'-track').hidden=future|| (visible?timePanel!==key:key!=='records');}
 const epoch=outlineForYear(epochs,times.outlineYear,times.outlineDate),index=epoch?epochs.indexOf(epoch):Math.max(0,epochs.length-1);
 const outlineSlider=$<HTMLInputElement>('#outline-timeline');outlineSlider.max=String(Math.max(0,epochs.length-1));outlineSlider.value=String(index);outlineSlider.disabled=!epochs.length;outlineSlider.setAttribute('aria-valuetext',epoch?.date||'No outline displayed; choose a mapped date');
 $<HTMLButtonElement>('#outline-latest').disabled=!epochs.length;
 $('#outline-year').textContent=!$<HTMLInputElement>('#layer-outline').checked?'Off':epoch?String(epoch.year):'—';$('#outline-start').textContent=epochs[0]?String(epochs[0].year):scene.outlineLoading?'Loading…':'No dates';$('#outline-end').textContent=epochs.at(-1)?String(epochs.at(-1)!.year):'';
 let imageIndex=context.release?images.findIndex(e=>e.releaseNum===context.release!.releaseNum):images.findIndex(e=>e.year===context.temporalMatch?.flightYear);if(imageIndex<0)imageIndex=images.findIndex(e=>e.year===nearestEvidenceYear(images.map(e=>e.year),times.imagery));
 const imageSlider=$<HTMLInputElement>('#imagery-timeline');imageSlider.max=String(Math.max(0,images.length-1));imageSlider.value=String(Math.max(0,imageIndex));imageSlider.disabled=!images.length;imageSlider.setAttribute('aria-valuetext',images[imageIndex]?.date||'No imagery dates verified');
 const actual=context.temporalMatch?.flightYear,release=context.release;
 $('#imagery-date-kind').textContent=context.product==='sentinel'?'Sentinel-2 mosaic':context.product==='wayback'?'Wayback release':nav?.basis==='mosaic'?'Imagery state':'Imagery flight';
 $('#imagery-year').textContent=!$<HTMLInputElement>('#layer-imagery').checked?'Off':context.matchLoading?'…':context.product==='wayback'&&release?release.date:actual?String(actual):context.year?String(context.year):'…';
 $('#imagery-clock').title=context.product==='wayback'?`Wayback release ${release?.date}; capture date varies by location and zoom. Open Layers.`:`Imagery target ${times.imagery}; actual flight ${actual??'unverified'}, mosaic ${context.year??'unavailable'}.`;
 const imageLoading=$<HTMLInputElement>('#layer-imagery').checked&&(context.matchLoading||context.tilesLoading)&&!(learning.isExperimentVisible&&!scene.ready);
 for(const id of ['imagery-chip','imagery-track','imagery-availability'])$('#'+id).classList.toggle('is-loading',!!imageLoading);
 $('#imagery-clock').setAttribute('aria-busy',String(!!imageLoading));
 const loadingStatus=$('#imagery-loading-status');loadingStatus.hidden=!imageLoading&&!context.matchError;
 loadingStatus.textContent=context.matchError?'Source unavailable':imageLoading?`Loading ${times.imagery}…`:'';
 $('#imagery-clock').title=context.matchError||$('#imagery-clock').title;
 $<HTMLSelectElement>('#imagery-source').value=scene.imageryNavigation.provider;$<HTMLInputElement>('#imagery-visible').checked=$<HTMLInputElement>('#layer-imagery').checked;
 $('#imagery-start').textContent=images[0]?.date||'Loading…';$('#imagery-end').textContent=images.at(-1)?.date||'';$<HTMLButtonElement>('#imagery-latest').disabled=!images.length;
 $('#imagery-track-note').textContent=nav?.product==='wayback'?`${nav.release&&nav.release.year>times.imagery?'The archive starts in '+nav.epochs[0].year+'; showing its oldest release. ':''}Publication dates, not capture dates; local imagery can repeat. Acquisition dates and sources are in Layers.`:nav?.warning||'Verified Swiss aerial flight years at the map centre. Coverage can differ elsewhere in the view.';
 $('#imagery-source-note').textContent=context.matchError|| (nav?.product==='sentinel'?'10 m annual cloudless mosaics · EOX / Copernicus · non-commercial licence':nav?.product==='wayback'?'Dates are basemap releases. Capture dates vary by location.':'Aerial imagery for Switzerland. Dates show local flight years.');
 $('#imagery-availability-label').textContent=nav?.product==='sentinel'?'Sentinel-2':nav?.product==='swiss'?'Swissimage':'Wayback';
 $('#year-period').textContent=future?'Scenarios':state.mode==='globe'?'Estimates':$<HTMLInputElement>('#layer-points').checked?'Data & points':'Data';$('#selected-year').textContent=String(state.year);$<HTMLInputElement>('#timeline').value=String(state.year);
 const range=$<HTMLSelectElement>('#time-range').value;let years=['imagery','early','recent'].includes(range)?images.filter(e=>range==='early'?e.year<=2014:range==='recent'?e.year>=2015:true).map(e=>e.year):range==='outlines'?epochs.map(e=>e.year):range==='records'?recordYears:[...recordYears,...images.map(e=>e.year),...epochs.map(e=>e.year)];
 if(!years.length)years=[referenceYear];const min=Math.min(...years),max=Math.max(...years),key=[range,min,max].join('/');
 const boundKey=[state.selected?.id??'global',key].join('/');
 if(!historyPlayer.playing&&!historyPreparation)referenceBounds={key:boundKey,min:Math.min(min,referenceYear),max:Math.max(max,referenceYear)};
 const axis=$<HTMLInputElement>('#reference-timeline');axis.min=String(referenceBounds.min);axis.max=String(referenceBounds.max);axis.value=String(referenceYear);if(document.activeElement!==$('#reference-year'))$<HTMLInputElement>('#reference-year').value=String(referenceYear);$('#reference-start').textContent=axis.min;$('#reference-end').textContent=axis.max;
 renderTicks('record-availability',recordYears.map((y:number)=>({year:y,date:String(y)})),referenceBounds.min,referenceBounds.max);renderTicks('imagery-availability',images,referenceBounds.min,referenceBounds.max);renderTicks('outline-availability',epochs,referenceBounds.min,referenceBounds.max);
 renderTicks('imagery-ticks',images,0,1,true);renderTicks('outline-ticks',epochs,0,1,true);
 const linked=Object.entries(links).filter(([,v])=>v).map(([k])=>k==='records'?'data':k==='outlines'?'outline':'imagery');
 $('#time-note').textContent=!visible?future?`Scenario ${state.year} · contextual imagery target ${observedYear}`:`Source year ${state.year}`:context.matchLoading?'Loading dated imagery at the map centre…':linked.length===3?`All layers follow ${referenceYear}; actual available dates are shown below.`:linked.length?`Following ${referenceYear}: ${linked.join(', ')}. Other dates held.`:'All dates held independently.';
 $('#outline-note').hidden=!visible||state.mode==='globe';$('#outline-note').textContent=epoch?`Outline surveyed ${epoch.date}${scene.outlineTruncated?' · list may be partial':''}`:scene.outlineLoading?'Loading outline dates…':scene.outlineError?'Outline source unavailable.':!epochs.length?'No mapped outline dates for this glacier.':`No outline for ${times.outlineYear}.`;
 if(historyFrame)$('#time-note').textContent='Playback '+historyFrame.year+' · source dates are held until newer evidence is available.';
 const preload=$('#imagery-preload-status');const cached=scene.isHistoryPrepared();preload.hidden=!scene.imageryPreload.loading&&!scene.imageryPreload.failed&&!cached;preload.textContent=scene.imageryPreload.loading?`Caching in background · ${scene.imageryPreload.progress}% · ${scene.imageryPreload.done}/${scene.imageryPreload.total} tiles`:scene.imageryPreload.failed?'Some background tiles are unavailable; they will retry when shown.':cached?'History tiles cached for this glacier':'';
 for(const [clock,layer] of [['record','points'],['outline','outline']] as const){const on=$<HTMLInputElement>('#layer-'+layer).checked;$('#'+clock+'-clock').setAttribute('aria-pressed',String(on));$('#'+clock+'-clock').setAttribute('aria-label',(on?'Hide ':'Show ')+(layer==='points'?'monitoring points':'glacier outline'));$('#'+clock+'-clock').classList.toggle('layer-off',!on);}
 syncDockLayout();
 const source=$<HTMLAnchorElement>('#time-source');source.hidden=!visible;source.href=timePanel==='outlines'?'https://doi.org/10.7265/N5V98602':timePanel==='records'?FOG_DOI:nav?.sourceUrl||WAYBACK_INFO;

}
function applyEvidenceClock(clock:EvidenceTime['active'],year:number,date:string|null=null){
 historyFrame=null;
 stopPlayback();links[clock]=false;times=selectEvidenceTime({...times,records:state.year,linked:false},clock,year,scene.outlineEpochs,currentRecordYears(),date);times.active=clock;state.year=times.records;observedYear=state.year;state.recordChoice=0;
 if(state.mode==='globe')renderGlobal();else if(state.data)renderDetail();scene.updateOutline(times.outlineYear,times.outlineDate);void syncSceneYear();updateTemporal();updateHash();
}
function chooseOutline(date:string){const epoch=scene.outlineEpochs.find(e=>e.date===date);if(epoch&&historicalControlsVisible())applyEvidenceClock('outlines',epoch.year,date);}
function chooseImagery(index:number){const epoch=imageryEpochs()[index];if(!epoch)return;waybackReleasePick=epoch.releaseNum??null;applyEvidenceClock('imagery',epoch.year);}
function toggleEvidence(layer:'points'|'outline'|'imagery',on?:boolean){stopPlayback();const checkbox=$<HTMLInputElement>('#layer-'+layer);checkbox.checked=on??!checkbox.checked;checkbox.dispatchEvent(new Event('change'));updateTemporal();}

function activateImagery(){stopPlayback();times.active='imagery';timePanel=timePanel==='imagery'?null:'imagery';updateTemporal();}
function setYear(year:number,render=true,activate=true){
 historyFrame=null;
 if(activate&&historicalControlsVisible()&&links.records){applyReferenceYear(year,render);return;}
 state.recordChoice=0;state.year=state.tab==='future'&&state.mode==='glacier'?nearestProjectionYear(year):year;
 if(state.tab==='future'&&state.mode==='glacier')futureYear=state.year;else{observedYear=state.year;times.records=state.year;}
 if(render){if(state.mode==='globe')renderGlobal();else renderDetail();}
 if(!scene.ready&&!$('#scene-error').hidden)showSceneFallback();scene.updateOutline(times.outlineYear,times.outlineDate);updateTemporal();clearTimeout(timer);timer=window.setTimeout(()=>{if(state.tab==='future'&&state.mode==='glacier')void projections.geometry(state.year).catch(reportScene);else void syncSceneYear();},160);updateHash();
}
function imageryReferenceYear(){return historicalControlsVisible()?times.imagery:state.tab==='future'?observedYear:state.year;}
async function syncSceneYear(){await scene.setYear(state.tab==='future'?observedYear:state.year,state.data||undefined,imageryReferenceYear(),times.outlineDate,historicalControlsVisible()?times.outlineYear:state.tab==='future'?observedYear:state.year,waybackReleasePick);}
function updateTemporal(){
 if(scene.fallback)scene.fallback.element.hidden=learning.isExperimentVisible;
 renderTimeControls();const target=sceneYear();
 const near=nearestByYear(state.photos,target,p=>p.year),outline=$<HTMLInputElement>('#layer-outline').checked?scene.outlineDate:null;
 const future=state.tab==='future'&&state.mode==='glacier';
 const context=scene.getImageryContext();
 const fallback=!scene.ready&&!$('#scene-error').hidden;
 const match=scene.fallback?.match||scene.swissMatch;
 const image=learning.isExperimentVisible&&!scene.ready?'not shown · learning model':fallback&&!scene.fallback?'linked photograph':context.product==='swiss'?((scene.fallback?.matching||scene.swissMatchLoading)?'Matching flight year…':match?.flightYear?`Flight ${match.flightYear} · ${match.deltaYears!>0?'+':''}${match.deltaYears}y`:`Mosaic ${context.year} · capture unverified`):context.product==='wayback'?`Wayback release ${context.release?.date??'unknown'} · capture in Layers`:context.product==='sentinel'?`Sentinel-2 annual mosaic ${context.year}`:context.product==='world'?'World Imagery · multi-date':'unavailable';
 const bi=scene.iceBodyInfo?.statistics;const flow=learning.active?learning.frame?.stats:null;
 setMarkup($('#temporal-status'),`<span>Imagery <b>${esc(image)}</b></span><span>${future?'Projection':'Outline'} <b>${future?`${projections.scenario} · ${nearestProjectionYear(state.year)}`:outline?esc(outline.slice(0,10)):'not shown'}</b></span><span>Photo <b>${near.year?`${near.year}${near.exact?' · same year':` · ${near.delta!>0?'+':''}${near.delta}y`}`:'unavailable'}</b></span><span>Terrain <b>${flow?`2017 reference + ${flow.year.toFixed(1)} model years`:fallback?'not loaded':scene.iceBodyEnabled?`reference body · ${bi?.surfaceYear?.min||'multi-date'}`:'multi-date context'}</b></span>`);
 if(state.mode==='globe')setMarkup($('#temporal-status'),`<span>Imagery <b>${esc(image)}</b></span><span>Terrain <b>${scene.ready?'multi-date context':'not loaded in 2D'}</b></span><span>Individual outlines and photos appear after selecting a glacier.</span>`);
 renderLayerRegister();
 const credit=$<HTMLAnchorElement>('#map-imagery-credit');
 credit.textContent=context.product==='sentinel'?context.source?.copyright||'Sentinel-2 · EOX / Copernicus':context.product==='swiss'?'Imagery © swisstopo':context.product==='wayback'?'Imagery © Esri, Maxar, Earthstar Geographics':'Imagery © Esri, Maxar, Earthstar Geographics';
 credit.href=context.product==='sentinel'?SENTINEL_INFO:context.product==='swiss'?'https://www.swisstopo.admin.ch/en/orthoimage-swissimage-10':context.product==='wayback'?WAYBACK_INFO:'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer';
 $('#map-hiking-credit').hidden=!$<HTMLInputElement>('#layer-hiking').checked;
 const sourceCredits=scene.ready?Array.from(scene.view.attributionItems||[]).flatMap((item:any)=>item.text||''):[];
 $('#map-data-credits').textContent=new DOMParser().parseFromString(sourceCredits.join(' · '),'text/html').body.textContent;
}
let layerListMarkup='';
function renderLayerRegister(){
 const hikingOn=$<HTMLInputElement>('#layer-hiking').checked,hikingError=scene.hikingError||scene.fallback?.hikingError;
 setMarkup($('#hiking-layer-state'),`${hikingOn?(hikingError?'Trail source unavailable. ':scene.hikingLoading?'Loading trails… ':scene.ready&&scene.view.scale>3000000?'Zoom in to see trails. ':''):''}Current network · independent of selected year. <a href="${HIKING_LEGEND}" target="_blank" rel="noopener">Legend</a>`);
 const outlineOn=$<HTMLInputElement>('#layer-outline').checked,latest=scene.outlineEpochs.at(-1)?.date;
 $('#outline-layer-state').textContent=state.mode==='globe'?'Select a glacier to see its dated outlines.':scene.outlineLoading?'Loading inventory dates…':scene.outlineError?'Source unavailable':scene.predictionLayer?.visible?'Historical outlines hidden during projections':!outlineOn?'Layer switched off':scene.outlineDate?`${scene.outlineDate}${scene.ready||scene.fallback?' · displayed':' · 3D unavailable'}`:`No outline for ${times.outlineYear}${latest?' · latest '+latest:''}`;
 const pointYear=state.tab==='future'?observedYear:state.year,pointCount=(state.data?.mass_balance_point||[]).filter(r=>r.year===pointYear&&typeof r.latitude==='number'&&typeof r.longitude==='number').length;
 $('#point-layer-state').textContent=!$<HTMLInputElement>('#layer-points').checked?'Locations and point measurements switched off.':state.mode==='globe'?'Catalogue locations span all source years; they are not annual measurements.':`${fmt(pointCount)} geolocated point measurements in ${pointYear}. Catalogue location markers span all source years.`;
 const entries=scene.getLayerEntries().filter((e:any)=>!['Esri World Imagery','SWISSIMAGE','GLIMS boundary','WGMS monitoring locations','Selected glacier location','GlaThiDa surveys','World Glacier Inventory'].includes(e.title)&&!e.title.startsWith('Terrain '));
 if(scene.fallback?.hiking&&!learning.isExperimentVisible)entries.push({title:'Swiss hiking trails',source:HIKING_SOURCE,detail:'Current swisstopo network · independent of selected year',status:scene.fallback.hikingError?'Error':scene.fallback.tilesLoading?'Loading':'Ready'});
 if(scene.fallback&&!learning.isExperimentVisible)entries.push({title:'2D glacier map · FoG catalogue locations',source:FOG_DOI,detail:'Geographic navigation without WebGL2. Full catalogue; nearby overview markers share screen cells. No elevation or 3D surface.',status:'Ready'});
 if(!scene.ready&&!scene.fallback&&!$('#scene-error').hidden){const p=backdropPhoto;if(p)entries.push({title:'Photograph backdrop',source:p.sourcePage,detail:`${p.credit} · ${p.captureDateText||p.captureDate||'undated'} · ${p.licence}`,status:'Ready'});}
 if(!scene.ready&&learning.isExperimentVisible&&learning.frame){void imageryInspector.update({...scene.getImageryContext(),product:'none',status:'Modelled ice and terrain; no imagery tiles loaded.'});entries.push({title:'Gries ice dynamics · 2D flow view',source:'/dynamics/gries-provenance.json',detail:'2017 bed/thickness · valley edition2019 + Copernicus gaps · 50m flow grid · computed state',status:'Ready'});}
 const layerMarkup=entries.map((e:any)=>`<div class="active-layer"><span class="layer-light ${e.status==='Ready'?'ready':''}"></span><div><a href="${esc(e.source)}" target="_blank" rel="noopener">${esc(e.title)}</a><span>${esc(e.detail)} · ${esc(e.status)}</span></div></div>`).join('');
 if(layerMarkup!==layerListMarkup){$('#active-layer-list').innerHTML=layerMarkup;layerListMarkup=layerMarkup;}
 $('#layers-state').textContent=scene.ready?'':scene.fallback?'2D map; elevation and 3D models are unavailable on this device.':'3D layers are unavailable in this browser.';renderTerrainControls();
}
function setLayersOpen(open:boolean){$('#layer-panel').hidden=!open;$('#layers-toggle').setAttribute('aria-expanded',String(open));if(open)renderLayerRegister();}
function renderTerrainControls(){const mode=scene.terrainMode;$<HTMLSelectElement>('#terrain-mode').value=mode;$<HTMLSelectElement>('#terrain-mode').disabled=!scene.ready;$('#terrain-options').hidden=mode==='off';$('#terrain-sun').hidden=mode!=='hillshade';$('#terrain-opacity-label').textContent=Math.round(scene.terrainOpacity*100)+'%';$('#terrain-sun-label').textContent=scene.terrainAzimuth+'°';const classes=mode==='slope'?slopeClasses:mode==='aspect'?aspectClasses.filter((_,i)=>i<4):[];$('#terrain-legend').innerHTML=classes.map(c=>`<span><i style="background:rgb(${c.color.join(',')})"></i>${esc(c.label)}</span>`).join('');}
async function changeTerrain(mode:TerrainMode){$('#terrain-error').hidden=true;try{await scene.setTerrainMode(mode);renderTerrainControls();updateHash();}catch(e:any){$('#terrain-error').textContent=e.message;$('#terrain-error').hidden=false;renderTerrainControls();}}
function setTab(tab:string){
 iceComparison.clear();
 if(tab==='surface'||tab==='body')tab='learn';
 if(tab!=='learn'){learning.close();if(scene.iceBodyEnabled)void scene.setIceBody(null,false);}
 stopPlayback();
 setProfileCollapsed(false);
 const wasFuture=state.tab==='future';
 if(wasFuture&&tab!=='future'){state.year=observedYear;scene.clearProjection();void syncSceneYear();}
 if(!wasFuture&&tab==='future'){observedYear=state.year;state.year=futureYear;}
 state.tab=tab;if(!historicalControlsVisible())times.active='records';setNav();$('#detail-content').scrollTop=0;
 document.querySelectorAll('[data-tab]').forEach(b=>{const on=(b as HTMLElement).dataset.tab===tab;b.classList.toggle('active',on);b.setAttribute('aria-selected',String(on));});
 configureTimeline();$<HTMLInputElement>('#timeline').value=String(state.year);$('#selected-year').textContent=String(state.year);
 renderDetail();void syncSceneYear();if(tab==='future')void selectProjection();updateTemporal();updateHash();
}
async function selectProjection(){const ticket=++projectionSelection;await projections.select(state.selected);if(ticket!==projectionSelection||state.tab!=='future')return;projections.render($('#detail-content'),state.selected,state.year);await projections.geometry(state.year);}
function closeOpening(){opening=false;document.body.classList.remove('opening');$('#opening').hidden=true;setCatalogueOpen(false);}
async function ensureThickness(){if(!thicknessPromise)thicknessPromise=fetchData('/data/glathida-surveys.json').then(t=>{state.thickness=t;if(scene.ready)scene.setThicknessSurveys(t.surveys);return t;}).catch(e=>{thicknessPromise=null;throw e;});return thicknessPromise;}
async function ensureGlobal(){if(!globalPromise)globalPromise=Promise.all([fetchData('/data/amce-aggregates.json'),fetchData('/data/glambie-summary.json')]).then(([g,b])=>{state.global=g;state.glambie=b;if(state.mode==='globe'){renderGlobal();updateTemporal();}}).catch(e=>{globalPromise=null;throw e;});return globalPromise;}
const metricInfo: Record<string, {
    label: string;
    unit: string;
    desc: string;
    kind?: string;
}> = { annual: { label: 'Annual mass balance', unit: 'm w.e.', desc: 'Glacier-wide net mass balance' }, winter: { label: 'Winter mass balance', unit: 'm w.e.', desc: 'Seasonal accumulation-period balance' }, summer: { label: 'Summer mass balance', unit: 'm w.e.', desc: 'Seasonal ablation-period balance' }, cumulative: { label: 'Cumulative annual balance', unit: 'm w.e.', desc: 'Zero immediately before each continuous segment', kind: 'line' }, front: { label: 'Terminus position change', unit: 'm', desc: 'Total change over the reported interval' }, elevation: { label: 'Surface elevation change', unit: 'm', desc: 'Glacier-wide interval total · geodetic' }, volume: { label: 'Glacier volume change', unit: 'm³', desc: 'Volume change over the original interval' }, area: { label: 'Glacier area', unit: 'km²', desc: 'Dated inventory state', kind: 'line' }, amce: { label: 'Modelled annual mass change', unit: 'm w.e.', desc: 'WGMS AMCE estimate · not a direct measurement' } };
function selectedRows() { if (!state.data)
    return []; let rows = seriesFor(state.data, state.metric, state.amceIndex); if (state.metric === 'front')
    rows = rows.filter(r => (r.series_id ?? 0) === state.frontSeries); return rows.sort((a, b) => (a.year || 0) - (b.year || 0)); }
function renderDetail() { if (!state.data || state.loading)
    return; if (state.mode === 'globe') {
    renderGlobal();
    return;
} const content = $('#detail-content'); const oldScroll = content.scrollTop; if(state.tab==='impact')
    iceComparison.render(content,state.selected,state.data.mass_balance||[],state.year);
else if (state.tab === 'photos')
    renderPhotos();
else if (state.tab === 'learn')
    learning.render(content,state.selected!,state.data!,state.year);
else if (state.tab === 'future')
    projections.render(content,state.selected,state.year);
else
    renderMeasurements(); content.scrollTop = oldScroll; }
function renderMeasurements() {
    const d = state.data!, g = state.selected!, info = metricInfo[state.metric] || metricInfo.annual;
    const rows = selectedRows();
    const {near,candidates,row:r}=observationSelection(rows,state.year,state.recordChoice);
    const unit = info.unit;
    const digits = state.metric === 'volume' ? 0 : state.metric === 'front' ? 1 : state.metric === 'area' ? 2 : 3;
    const num = r ? fmt(r.value, digits) : '—';
    const sign = r && r.value > 0 ? '+' : '';
    const sourceLink = state.metric === 'amce' ? AMCE_DOI : FOG_DOI;
    const dated=rows.filter(row=>Number.isFinite(row.year));
    const range=dated.length?`${dated[0].year}–${dated.at(-1)!.year}`:'No dated values';
    const unitLabel=unit==='m w.e.'?'m w.e. (metres water equivalent)':unit;
    let s = `<section class="measurement-overview" aria-label="${esc(info.label)} over time"><div class="metric-heading"><h3>${esc(info.label)}</h3><span>${range}</span></div><div class="chart-wrap">${chart(rows,state.year,{unit,kind:info.kind})}</div><p class="chart-unit">${esc(unitLabel)}</p><div class="chart-legend"><span><i></i>Loss / negative</span><span><i class="positive"></i>Gain / positive</span></div><div class="measurement-reading"><div><span>${near.exact?'Selected year':'Record year'}</span><strong>${near.year??'—'}</strong></div><div class="measurement-reading-value ${r&&r.value<0?'negative':''}"><strong>${sign}${num}</strong><span>${esc(unit)}${typeof r?.unc==='number'?` · ± ${fmt(r.unc,3)}`:''}</span></div></div><p class="metric-caption">${r?`${near.exact?'':`Requested ${state.year}; nearest record ${near.year} (${near.delta!>0?'+':''}${near.delta}y). `}${esc(info.desc)}`:'No values for this measure'}</p></section>`;
    s += '<div class="metric-switch">' + [['annual', 'Annual'], ['cumulative', 'Cumulative'], ['front', 'Terminus']].map(([m, t]) => `<button data-metric="${m}" class="${state.metric === m ? 'active' : ''}">${t}</button>`).join('') + `<select id="metric-select" aria-label="Choose monitoring series">${Object.entries(metricInfo).map(([m, i]) => `<option value="${m}" ${m === state.metric ? 'selected' : ''}>${i.label}</option>`).join('')}</select></div>`;
    if (state.metric === 'front') {
        const ids = [...new Set((d.front_variation || []).map(r => r.series_id ?? 0))];
        s += `<select id="front-series" aria-label="Select distinct terminus-change series">${ids.map(id => `<option value="${id}" ${Number(id) === state.frontSeries ? 'selected' : ''}>${id === 0 ? 'Observed series (0)' : 'Series ' + esc(id) + ' · check original method'}</option>`).join('')}</select>`;
    }
    if (state.metric === 'amce' && (d.amce || []).length > 1)
        s += `<select id="amce-outline" aria-label="Select AMCE outline">${d.amce!.map((a, i) => `<option value="${i}" ${i === state.amceIndex ? 'selected' : ''}>${esc(a.outline_id)}</option>`).join('')}</select>`;
    s += `<details class="reading-help"><summary>What does ${info.label.toLowerCase()} mean?</summary><p>${esc(measurementGuides[state.metric]||measurementGuides.annual)}</p></details>`;
    if (state.metric === 'cumulative')
        s += '<div class="data-note">Each consecutive annual segment begins from zero immediately before its first year. Gaps restart the total. No cumulative uncertainty is inferred.</div>';
    if (candidates.length > 1)
        s += `<select id="record-choice" aria-label="Choose an individual observation interval">${candidates.map((v, i) => `<option value="${i}" ${state.recordChoice === i ? 'selected' : ''}>${esc(v.begin_date || v.date || v.year)} – ${esc(v.end_date || '')} · ${fmt(v.value, 3)} ${unit} · ${esc(v.end_method || v.method || 'source ' + (i + 1))}</option>`).join('')}</select>`;
    if (r?.begin_date)
        s += `<div class="data-note"><b>Actual observation interval</b><br>${esc(r.periodBeginDate || r.begin_date)}${(r.periodBeginUnc ?? r.begin_date_unc) != null ? ` (±${fmt(r.periodBeginUnc ?? r.begin_date_unc)} days)` : ''} to ${esc(r.periodEndDate || r.end_date)}${(r.periodEndUnc ?? r.end_date_unc) != null ? ` (±${fmt(r.periodEndUnc ?? r.end_date_unc)} days)` : ''}${r.time_system ? `<br>Time system: ${esc(r.time_system)}` : ''}</div>`;
    if (state.metric === 'amce')
        s += `<div class="data-note">Modelled annual estimate for ${esc(d.amce?.[state.amceIndex]?.outline_id || '')}. ${g.region?.includes('low_latitudes') ? 'Tropical calendar-year' : g.lat < 0 ? 'Southern hydrological year (April–March)' : 'Northern hydrological year (October–September)'}; labelled by ending year. Regional conventions remain in the source.</div>`;
    s += `<div class="source-inline">Source: <a href="${sourceLink}" target="_blank" rel="noopener">WGMS ${state.metric === 'amce' ? 'AMCE' : 'FoG'} · ${state.metric==='amce'?AMCE_VERSION:FOG_VERSION}</a>${r?.references ? `<br>${esc(r.references)}` : ''}<br><button id="inspect-selected">Inspect this source record</button> · <button id="export-series">Download series CSV</button></div><div id="selected-record" hidden class="raw-inspector">${esc(JSON.stringify(r || {}, null, 2))}</div>`;
    const names: Record<string, string> = { mass_balance: 'Glacier-wide balances', mass_balance_band: 'Elevation-band balances', mass_balance_point: 'Point measurements', front_variation: 'Front variation', state: 'Dated inventory states', state_band: 'State elevation bands', change: 'Elevation / volume changes', change_band: 'Change elevation bands', event: 'Glacier events', amce: 'AMCE outline estimates' };
    s += '<h3 class="small-heading">Available evidence</h3><div class="asset-chips">' + Object.entries(names).filter(([k]) => d[k]?.length).map(([k, v]) => `<span>${v} · ${fmt(d[k].length)}</span>`).join('') + '</div>';
    s += renderBands(d) + renderEvents(d) + renderRawFamilies(d, names);
    if (state.thickness)
        s += renderThickness(g.id);
    s += '<p class="subtle">Net mass balance combines accumulation and loss. Values in m w.e. (metres water equivalent) do not directly describe local ice-thickness change.</p>';
    $('#detail-content').innerHTML = iceComparison.summary(d.mass_balance||[],state.year)+s;
    $('#compare-loss').addEventListener('click',()=>setTab('impact'));
    wireCharts();
    $('#detail-content').querySelectorAll('[data-metric]').forEach(b => b.addEventListener('click', () => changeMetric((b as HTMLElement).dataset.metric!)));
    $('#metric-select').addEventListener('change', e => changeMetric((e.target as HTMLSelectElement).value));
    $('#front-series')?.addEventListener('change', e => { state.frontSeries = Number((e.target as HTMLSelectElement).value); renderMeasurements();void syncSceneYear(); });
    $('#amce-outline')?.addEventListener('change', e => { state.amceIndex = Number((e.target as HTMLSelectElement).value); renderMeasurements();void syncSceneYear(); });
    $('#record-choice')?.addEventListener('change', e => { state.recordChoice = Number((e.target as HTMLSelectElement).value); renderMeasurements();void syncSceneYear(); });
    $('#inspect-selected').addEventListener('click', () => $('#selected-record').hidden = !$('#selected-record').hidden);
    $('#export-series').addEventListener('click', () => download(`wgms-${g.id}-${state.metric}.csv`, makeCsv(rows), 'text/csv'));
    wireRawDownloads();
    wireThickness();
}
function changeMetric(metric: string) { state.recordChoice = 0; state.metric = metric; renderDetail();void syncSceneYear();updateHash(); }
function wireCharts() { $('#detail-content').querySelectorAll('[data-year]').forEach(el => { const select = () => setYear(Number((el as HTMLElement).dataset.year)); el.addEventListener('click', select); el.addEventListener('keydown', e => { if ((e as KeyboardEvent).key === 'Enter' || (e as KeyboardEvent).key === ' ') {
    e.preventDefault();
    select();
} }); }); }
function renderBands(d: GlacierData) {
    const bands = (d.mass_balance_band || []).filter(r => r.year === state.year);
    const points = (d.mass_balance_point || []).filter(r => r.year === state.year);
    let s = '';
    if (bands.length)
        s += `<h3 class="small-heading">Balance by elevation · ${state.year}</h3><div class="table-wrap"><table class="data-table"><thead><tr><th>Elevation m</th><th>Annual m w.e.</th><th>Winter</th><th>Summer</th></tr></thead><tbody>${bands.map(r => `<tr><td>${r.lower_elevation}–${r.upper_elevation}</td><td>${fmt(r.annual_balance, 2)}</td><td>${fmt(r.winter_balance, 2)}</td><td>${fmt(r.summer_balance, 2)}</td></tr>`).join('')}</tbody></table></div>`;
    if (points.length)
        s += `<p class="data-note"><b>${fmt(points.length)} point records in ${state.year}</b><br>${fmt(points.filter(r => r.latitude != null && r.longitude != null).length)} have published coordinates${scene.ready?' and appear as coloured stakes in the scene.':scene.fallback?' and appear as coloured points on the map.':'; map display unavailable.'} Values and dates are available below.</p>`;
    return s;
}
function renderEvents(d: GlacierData) { const rows = (d.event || []).filter(r => yearOf(r.date) === state.year); if (!rows.length)
    return ''; return '<h3 class="small-heading">Recorded events · ' + state.year + '</h3>' + rows.map(r => `<div class="event-record"><b>${esc(r.date)}${r.date_unc ? ` · ±${r.date_unc} days` : ''}</b><br>${esc(r.description || 'Event description unavailable')}<br><span class="subtle">${esc(r.references || '')}</span></div>`).join(''); }
function renderRawFamilies(d: GlacierData, names: Record<string, string>) { let s = ''; for (const [k, label] of Object.entries(names)) {
    const rows = d[k];
    if (!Array.isArray(rows) || !rows.length)
        continue;
    const exact = rows.filter(r => r.year === state.year || yearOf(r.end_date) === state.year || yearOf(r.date) === state.year);
    const show = exact.length ? exact : rows.slice(-2);
    s += `<details class="data-family"><summary>${label} · source records (${fmt(rows.length)})</summary><p class="subtle">${exact.length ? `Records associated with ${state.year}` : 'No exact-year record. Showing the final two source records.'} · original fields and units retained.</p><button class="photo-select" data-export-family="${k}">Export all ${label.toLowerCase()}</button><pre class="raw-inspector">${esc(JSON.stringify(show.slice(0, 25), null, 2))}${show.length > 25 ? '\n… More records are included in the download.' : ''}</pre></details>`;
} s += `<details class="data-family"><summary>Glacier identity & inventory crosswalks</summary><pre class="raw-inspector">${esc(JSON.stringify(d.glacier, null, 2))}</pre></details>`; return s; }
function wireRawDownloads() { $('#detail-content').querySelectorAll('[data-export-family]').forEach(b => b.addEventListener('click', () => { const k = (b as HTMLElement).dataset.exportFamily!; download(`wgms-${state.selected!.id}-${k}.csv`, makeCsv(state.data![k]), 'text/csv'); })); }
function wireImageErrors() { document.querySelectorAll<HTMLImageElement>('.photo-main,.comparison-grid img').forEach(img => { img.addEventListener('error', () => { img.style.display = 'none'; const note = document.createElement('p'); note.className = 'data-note'; note.textContent = 'Archive image unavailable. Open the original source to view the photograph.'; img.after(note); }, { once: true }); }); }
function renderPhotos() {
    const target=sceneYear(),near=nearestByYear(state.photos,target,p=>p.year);
    let s = `<div class="metric-heading"><h3>A photographic record</h3><span>${state.photos.length} IMAGES</span></div><p class="subtle">Real capture dates, independently matched to the active scene timeline.</p>`;
    if (state.photos.length > 1) {
        const first = state.photos[0], last = state.photos[state.photos.length - 1];
        s += `<div class="comparison-grid"><div><img src="${esc(first.imagePath)}" alt="${esc(displayName(state.selected!))} in ${first.year}" loading="lazy"><span>${first.year || 'Date unknown'}</span></div><div><img src="${esc(last.imagePath)}" alt="${esc(displayName(state.selected!))} in ${last.year}" loading="lazy"><span>${last.year || 'Date unknown'}</span></div></div><p class="subtle">Historical comparison · viewpoints and seasonal cover may differ. Images are not registered for measurement.</p>`;
    }
    const sorted = [...state.photos].sort((a, b) => Math.abs((a.year || 0) - target) - Math.abs((b.year || 0) - target));
    s += sorted.map(p => `<article class="photo-card"><a href="${esc(p.sourcePage)}" target="_blank" rel="noopener"><img class="photo-main" src="${esc(p.imagePath)}" alt="${esc(p.title || p.glacierName)} · ${esc(p.captureDateText || p.captureDate || 'Date unknown')}" loading="lazy"></a><div class="photo-date">${esc(p.captureDateText || p.captureDate || p.year || 'Date unresolved')}</div><div class="photo-credit">${p === near.row ? `Nearest image to selected year${near.exact ? ' · same year' : ` · ${near.delta! > 0 ? '+' : ''}${near.delta} years`}.<br>` : ''}Photo: ${esc(p.credit)}<br><a href="${esc(p.sourcePage)}" target="_blank" rel="noopener">${esc(p.provider)} · original source</a><br><a href="${esc(p.licenceUrl)}" target="_blank" rel="noopener">${esc(p.licence)}</a><br>Date precision: ${esc(p.datePrecision)} · camera pose ${p.cameraLocation ? 'documented in source' : 'unrecorded'}.</div>${p.year ? `<button class="photo-select" data-photo-year="${p.year}">Explore measurements around ${p.year}</button>` : ''}</article>`).join('');
    if (!state.photos.length)
        s += '<div class="empty-state">No photograph has a verified identity match for this glacier in the integrated archives. The measurement record is still available.</div>';
    $('#detail-content').innerHTML = s;
    wireImageErrors();
    $('#detail-content').querySelectorAll('[data-photo-year]').forEach(b => b.addEventListener('click', () => { setYear(Number((b as HTMLElement).dataset.photoYear)); toast('Measurement year selected; each spatial asset keeps its own date.'); }));
}
function renderThickness(id: number) { const t = state.thickness; const ids = t?.byWgms?.[String(id)] || []; const surveys = t?.surveys?.filter((s: Row) => s.wgms_id === id) || []; if (!surveys.length)
    return '<p class="subtle">No unambiguous GlaThiDa survey identifier matches this glacier.</p>'; return `<details class="data-family"><summary>Measured ice thickness · ${surveys.length} GlaThiDa surveys</summary><p class="subtle">Actual survey dates and methods. Survey IDs are separate from WGMS glacier IDs; only exact published identifier matches are included.</p>${surveys.map((s: Row) => `<div class="event-record"><b>${esc(s.SURVEY_DATE ? String(s.SURVEY_DATE).replace(/99/g, '??') : 'Date unresolved')} · survey ${s.GlaThiDa_ID}</b><br>Mean ${fmt(s.MEAN_THICKNESS)} m · maximum ${fmt(s.MAXIMUM_THICKNESS)} m<br>Method: ${esc(s.SURVEY_METHOD || 'not recorded')}<br><span class="subtle">${esc(s.REFERENCES || '')}</span><br><button data-thickness="${s.GlaThiDa_ID}" class="photo-select">Inspect measured points</button></div>`).join('')}<div id="thickness-records"></div><a class="graph-link" href="${esc(t.doi)}" target="_blank" rel="noopener">GlaThiDa ${esc(t.version)} · source</a></details>`; }
async function wireThickness() { $('#detail-content').querySelectorAll('[data-thickness]').forEach(b => b.addEventListener('click', async () => { const id = Number((b as HTMLElement).dataset.thickness); const target = $('#thickness-records'); target.innerHTML = '<div class="detail-loading">Loading measured thickness points…</div>'; try {
    const bucket = await fetchData(`/data/thickness-packed/${Math.floor(id / 100)}.bin.gz`);
    const idCol = bucket.fields.indexOf('GlaThiDa_ID');
    const data = bucket.rows.filter((row: any[]) => row[idCol] === id).map((row: any[]) => Object.fromEntries(bucket.fields.map((key: string, i: number) => [key, row[i]])));
    scene.showThicknessPoints(data);
    target.innerHTML = `<p class="data-note">${fmt(data.length)} original measured points. ${scene.ready ? 'Published coordinates are displayed in the scene.' : '3D point display requires WebGL2.'}</p><pre class="raw-inspector">${esc(JSON.stringify(data, null, 2).slice(0, 15000))}</pre><button id="download-thickness" class="photo-select">Download full survey data</button>`;
    $('#download-thickness').addEventListener('click', () => download(`glathida-survey-${id}.json`, JSON.stringify(data), 'application/json'));
}
catch (e: any) {
    target.innerHTML = `<div class="empty-state">${esc(e.message)}</div>`;
} })); }
async function goGlobal() { iceComparison.clear();stopPlayback(); ++state.request;state.loading=false;times.active='records';browseAll=true;state.limit=30;learning.close();closeOpening();scene.clearProjection();if(scene.iceBodyEnabled)void scene.setIceBody(null,false);void ensureGlobal();state.year=observedYear;state.mode = 'globe'; defaultPoints(true); $<HTMLInputElement>('#timeline').min = '1976'; $<HTMLInputElement>('#timeline').max = '2025'; $('#timeline-start').textContent = '1976'; $('#timeline-end').textContent = '2025'; $('#timeline-ticks').innerHTML = ''; setNav();renderList();setProfileCollapsed(false);$('#map-region').textContent='THE GLOBAL CRYOSPHERE'; $('#map-title').textContent = 'Glaciers / Earth'; $('#map-subtitle').textContent = `${fmt(state.counts.glaciers)} catalogue glaciers · ${fmt(state.counts.countries)} countries`; renderGlobal();updateTemporal();updateHash();await scene.globe(); }
function renderGlobal() { if (state.mode !== 'globe')
    return; if(links.records){state.year=nearestEvidenceYear(currentRecordYears(),referenceYear);times.records=state.year;} $('.detail-panel').classList.add('global-summary'); $('#profile-id').textContent = 'GLOBAL'; $('#glacier-name').textContent = 'The changing cryosphere'; $('#glacier-country').textContent = 'Global mass-change estimates'; $('.observation-badge').textContent = 'MODELLED'; $('#profile-stats').innerHTML = `<div class="profile-stat"><b>${fmt(state.counts.glaciers)}</b><span>catalogue glaciers</span></div><div class="profile-stat"><b>${fmt(state.counts.types?.mass_balance)}</b><span>mass-balance glaciers</span></div><div class="profile-stat"><b>${fmt(state.counts.countries)}</b><span>countries</span></div>`; const rows = state.globalType === 'glambie' ? (state.glambie?.global || []).map((r: Row) => ({ ...r, year: Math.floor(r.end_dates), value: r.combined_gt, unc: r.combined_gt_errors })) : (state.global?.global || []).map((r: Row) => ({ ...r, value: r.gt, unc: r.gt_sigma })); if(rows.length){const years=rows.map((r:Row)=>r.year).filter(Number.isFinite),min=Math.min(...years),max=Math.max(...years);$<HTMLInputElement>('#timeline').min=String(min);$<HTMLInputElement>('#timeline').max=String(max);state.year=Math.max(min,Math.min(max,state.year));observedYear=state.year;$<HTMLInputElement>('#timeline').value=String(state.year);$('#selected-year').textContent=String(state.year);$('#timeline-start').textContent=String(min);$('#timeline-end').textContent=String(max);}
 const near = nearestByYear<Row>(rows, state.year, r => r.year); const r = near.row; $('#detail-content').innerHTML = `<div class="metric-heading"><h3>Global annual mass change</h3><span>${state.globalType === 'glambie' ? 'GlaMBIE' : 'WGMS AMCE'}</span></div><div class="metric-value negative">${r ? fmt(r.value, 1) : '—'}<small>Gt</small></div><div class="metric-caption">${near.exact ? state.year : `Nearest estimate: ${near.year || 'unavailable'}`} · ${r?.unc != null ? '± ' + fmt(r.unc, 1) + ' Gt' : ''}</div><div class="metric-switch"><button id="global-amce" class="${state.globalType === 'amce' ? 'active' : ''}">WGMS AMCE</button><button id="global-glambie" class="${state.globalType === 'glambie' ? 'active' : ''}">GlaMBIE</button></div><p class="global-reading">The world’s glacier ice budget. One gigatonne (Gt) is one billion tonnes. Negative values mean a net loss, after snow accumulation and all losses.</p><div class="chart-wrap">${chart(rows, state.year, { unit: 'Gt' })}</div><div class="data-note">${state.globalType === 'glambie' ? 'GlaMBIE combines and compares observations at global and regional scales. Calendar-year results shown; end year labels the interval.' : 'Annual mass-change estimates aggregate glacier estimates to the global scale. Hydrological ending years; modelled estimates, not an average of only directly monitored glaciers.'}</div><div class="source-inline"><a href="${state.globalType === 'glambie' ? 'https://doi.org/10.5904/wgms-glambie-2024-07' : AMCE_DOI}" target="_blank" rel="noopener">Original dataset & methods</a> · <button id="export-global">Export series</button></div><h3 class="small-heading">Explore the full archive</h3><p class="subtle">Search any of the ${fmt(state.counts.glaciers)} versioned catalogue glaciers. The globe streams live WGMS monitoring-series locations; overlapping points can represent multiple series for one glacier.</p><button id="global-coverage" class="photo-select">Dataset coverage & regional products</button>`; $('#global-amce').addEventListener('click', () => { state.globalType = 'amce';renderGlobal();updateTemporal();updateHash(); }); $('#global-glambie').addEventListener('click', () => { state.globalType='glambie';renderGlobal();updateTemporal();updateHash(); }); $('#export-global').addEventListener('click', () => download(`global-${state.globalType}.csv`, makeCsv(rows), 'text/csv')); $('#global-coverage').addEventListener('click', () => openMethods('coverage')); wireCharts(); }
function renderLoadingProgress(){
 const panel=$('#atlas-loading'),p=scene.imageryPreload,boot=!$('#scene-loading').hidden;
 const foreground=state.loading||boot||scene.imageryNavigation.loading||scene.imageryTilesLoading;
 const active=(historyPlayer.playing||!!historyPreparation)&&(foreground||p.loading||!!historyPreparation);
 const now=performance.now();
 if(!active){if(loadingTick!==undefined)clearInterval(loadingTick);loadingTick=undefined;if(loadingStarted&&p.total)loadingProgress.sample('tiles',p.done,p.total,now);loadingProgress.reset(now);loadingStarted=0;panel.hidden=true;return;}
 const scope=[state.selected?.id,scene.imageryNavigation.provider,innerWidth,innerHeight].join('/');
 if(!loadingStarted||scope!==loadingScope){loadingProgress.reset(now);loadingStarted=now;loadingScope=scope;}
 if(loadingTick===undefined)loadingTick=window.setInterval(renderLoadingProgress,250);
 const phase:LoadingPhase=foreground?'view':p.loading?'tiles':'view';
 const result=loadingProgress.sample(phase,phase==='view'?0:p.done,phase==='view'?0:p.total,now),bar=$<HTMLProgressElement>('#load-progress');
 if(result.percent===null)bar.removeAttribute('value');else bar.value=result.percent;
 $('#load-percent').textContent=result.percent===null?'':result.percent+'%';
 $('#load-title').textContent=state.loading?'Loading glacier data':boot?'Loading the map':phase==='view'?'Loading current imagery':'Caching history in background';
 $('#load-detail').textContent=phase==='tiles'?`${p.done} / ${p.total} tiles · you can use the scene`:state.loading?'Reading glacier measurements…':'The previous image stays visible while this date loads.';
 $('#load-eta').textContent=remainingTime(result.remaining)+` · ${Math.floor((now-loadingStarted)/1000)} s elapsed`;
 panel.hidden=now-loadingStarted<250;
}
function renderPlayButton(){
 const playing=historyPlayer.playing||!!historyPreparation;
 setMarkup($('#play'),icon(playing?'pause':'play')+'<span>'+(playing?'Pause':'Play history')+'</span>');
 $('.time-dock').classList.toggle('linked-playing',playing);
 $('#play-linked').textContent=playing?'Pause linked dates':'Play linked dates';
 $('#play').setAttribute('aria-label',playing?'Pause animation preview':predictionMode()?'Play prediction scenario':'Play measurements and imagery');
 renderLoadingProgress();
 $('#play').title='Play history, buffering the next image as you watch. Downloaded tiles stay cached until you change glacier. Click again to pause.';
}
function stopPlayback(){sequence.close();historyPreparation?.abort();historyPreparation=null;historyPlayer.stop();scene.unlockHistoryView();renderPlayButton();}
function availableHistory(from?:number,to?:number){return rangeHistory(currentRecordYears(),yearlyImagery(imageryEpochs()),state.mode==='glacier'?scene.outlineEpochs:[],$<HTMLSelectElement>('#time-range').value,from,to);}
function predictionMode(){return state.mode==='glacier'&&state.tab==='future';}
function predictionReady(){return !projections.loading&&!!(projections.scope==='national'?projections.national?.scenarios[projections.scenario]:projections.data?.scenarios[projections.scenario]);}
function availablePredictions(from?:number,to?:number){return predictionFrames(projections.manifest?.years||[],from,to);}
async function applyPredictionFrame(frame:HistoryFrame,signal:AbortSignal){
 signal.throwIfAborted();clearTimeout(timer);historyFrame=null;state.year=frame.year;futureYear=frame.year;
 projections.render($('#detail-content'),state.selected,state.year);updateTemporal();updateHash();
 $('#history-status').textContent=`${projections.scenario} · ${frame.year} · imagery fixed`;
 await abortable(projections.geometry(frame.year),signal);await scene.waitUntilRendered(signal);signal.throwIfAborted();
}
function animationCaption(frame:HistoryFrame){
 const context=scene.getImageryContext(),image=context.product==='swiss'?`Image flight ${context.temporalMatch?.flightYear??context.year}`:context.product==='wayback'?`Wayback release ${context.release?.date??'unavailable'} (not capture date)`:context.product==='sentinel'?`Sentinel-2 annual mosaic ${context.year}`:'World Imagery (mixed dates)';
 const credit=($<HTMLInputElement>('#layer-hiking').checked?'Current hiking trails © swisstopo · ':'')+(context.product==='sentinel'?context.source?.copyright||'EOX / Copernicus':context.product==='swiss'?'Imagery © swisstopo':'Imagery © Esri, Maxar, Earthstar Geographics');
 if(exportKind==='prediction'){const r=projections.reading(frame.year);return{name:r.name,data:`${r.scenarioLabel} · ${r.label}: ${r.valueText} ${r.value===null?'':r.unit}`,imagery:'Fixed '+image.toLowerCase(),outline:`${scene.predictionMeta?.dataAvailable?'Projected footprint':'No footprint supplied'} · not future ice thickness`,credit:credit+' · GLAMOS / VAW ETH Zurich · GloGEM'};}
 const row=selectedRows().filter(r=>r.year<=frame.year).at(-1);
 return{name:state.selected?displayName(state.selected):'Glaciers',data:row?`${metricInfo[state.metric]?.label??state.metric} ${row.year}: ${fmt(row.value,3)} ${metricInfo[state.metric]?.unit??''}`:'No earlier measurement',imagery:image,outline:frame.outline?`Outline ${frame.outline.date}`:'No earlier outline',credit:credit+' · WGMS / GLIMS'};
}
async function applyHistoryFrame(frame:HistoryFrame,signal:AbortSignal){
 signal.throwIfAborted();clearTimeout(timer);historyFrame=frame;referenceYear=frame.year;
 links={records:true,imagery:true,outlines:true};timePanel=null;
 const dated=state.mode==='glacier'?selectedRows().map(r=>r.year as number).filter(y=>y<=frame.year).sort((a,b)=>a-b).at(-1)??null:frame.recordYear;historyFrame={...frame,recordYear:dated};
 const previous=state.year;state.year=dated??frame.year;observedYear=state.year;state.recordChoice=0;
 times={...times,active:'records',records:state.year,imagery:frame.imagery?.year??frame.year,outlineYear:frame.outline?.year??frame.year,outlineDate:frame.outline?.date??null};waybackReleasePick=frame.imagery?.releaseNum??null;
 if(state.mode==='globe')renderGlobal();else if(dated===null)$('#detail-content').textContent='No measurement is available at or before '+frame.year+'.';else if(previous!==state.year||state.tab!=='measurements')renderDetail();
 $('#history-status').textContent='Comparison '+frame.year+(frame.imageryBeforeArchive?' · showing earliest available imagery':'');
 updateTemporal();updateHash();
 await abortable(syncSceneYear(),signal);await scene.waitUntilRendered(signal);signal.throwIfAborted();updateTemporal();
}
async function startHistory(){
 if(historyPlayer.playing||historyPreparation){stopPlayback();return;}
 const prediction=predictionMode();if((!historicalControlsVisible()&&!prediction)||state.loading)return;
 stopPlayback();if(!prediction&&state.mode==='glacier'&&state.tab!=='measurements')setTab('measurements');const controller=new AbortController();historyPreparation=controller;renderPlayButton();$('#history-status').textContent='Loading the current view…';
 try{
  if(!prediction)scene.lockHistoryView();
  await abortable(syncSceneYear(),controller.signal);if(prediction)await abortable(projections.geometry(state.year),controller.signal);await scene.waitUntilRendered(controller.signal);
  const frames=remainingHistory(prediction?availablePredictions():availableHistory(),prediction?state.year:referenceYear);if(!frames.length)throw Error('No dated evidence is available.');
  historyPreparation=null;
  await historyPlayer.play(frames,async(frame,signal)=>{
   if(prediction){await applyPredictionFrame(frame,signal);return;}
   await applyHistoryFrame(frame,signal);
   const next=frames.slice(frames.indexOf(frame)+1).find(f=>f.imagery?.date!==frame.imagery?.date)?.imagery;
   if(next)void scene.preloadNextImage(next,signal).catch(e=>{if(e.name!=='AbortError')console.warn('Upcoming imagery',e);});
   void scene.preloadImagery([...new Map(frames.flatMap(f=>f.imagery?[[f.imagery.date,f.imagery] as const]:[])).values()]).catch(()=>{});
  },prediction?900:400,()=>renderPlayButton());
  $('#history-status').textContent='Playback complete.';
 }catch(e:any){if(e.name!=='AbortError'){$('#history-status').textContent=e.message;toast(e.message);}}
 finally{if(historyPreparation===controller)historyPreparation=null;scene.unlockHistoryView();renderPlayButton();syncDockLayout();}
}
async function openAnimationExport(){
 stopPlayback();if(state.mode!=='glacier'||!state.selected||!state.data||state.loading){toast('Select a glacier with loaded records first.');return;}
 exportKind=predictionMode()?'prediction':'history';
 const controller=new AbortController();historyPreparation=controller;renderPlayButton();$('#history-status').textContent='Preparing animation dates…';
 try{await abortable(syncSceneYear(),controller.signal);if(exportKind==='prediction')await abortable(projections.geometry(state.year),controller.signal);await scene.waitUntilRendered(controller.signal);}catch(e:any){if(e.name!=='AbortError')toast(e.message);return;}finally{if(historyPreparation===controller)historyPreparation=null;renderPlayButton();}
 if(controller.signal.aborted)return;$('#history-status').textContent='';
 const frames=exportKind==='prediction'?availablePredictions():availableHistory();if(!frames.length){toast('No dated evidence is available.');return;}
 animationExport.open(frames[0].year,frames.at(-1)!.year,{kind:exportKind,fps:Number($<HTMLSelectElement>('#export-speed').value),prefix:exportKind==='prediction'?`FIRN-WGMS-${projections.scenario}-${projections.scope}`:'FIRN-WGMS'});
}
function showSceneFallback(message='3D is unavailable on this device.'){
 if(scene.ready)return;
 $('#scene').style.visibility='hidden';$('#scene-wrap').style.backgroundImage='none';
 if($('#scene').contains($('.map-tools')))$('#workspace').append($('.map-tools'));
 if(!scene.fallback){scene.fallback=new ContextMap($('#scene-wrap'),scene.imageryMatcher,scene.imageryNavigation,scene.imageCache);scene.fallback.hiking=$<HTMLInputElement>('#layer-hiking').checked;scene.fallback.onSelect=id=>{closeOpening();void selectGlacier(id);};scene.fallback.onChange=()=>scene.announce();scene.fallback.setCatalogue(state.catalogue.length?state.catalogue:state.featured);scene.fallback.metric=$<HTMLSelectElement>('#map-metric').value;for(const key of ['points','outline','imagery'])scene.setVisibility(key,$<HTMLInputElement>('#layer-'+key).checked);}
 if(state.mode==='globe'||opening||!state.selected){if(scene.fallback.mode!=='globe')scene.fallback.globe();}else if(state.selected&&(scene.fallback.glacier?.id!==state.selected.id||scene.fallback.mode!=='glacier'))scene.fallback.focus(state.selected);
 if($('#scene-error').parentElement!==$('#layer-panel'))$('#layer-panel').insertBefore($('#scene-error'),$('#layers-state'));$('#scene-error').className='map-fallback-notice';$('#scene-error').title=message;$('#scene-error').innerHTML='<span>2D map · 3D unavailable on this device</span><button id="retry-scene">Retry 3D</button>';
 $('#retry-scene').addEventListener('click',()=>location.reload());for(const id of ['zoom-in','zoom-out','reset-view'])$<HTMLButtonElement>('#'+id).disabled=false;
 updateTemporal();scene.onImagery(scene.getImageryContext());
}
function reportScene(e: any) { console.warn(e); toast('Scene operation unavailable: ' + (e.message || String(e)).slice(0, 100)); }
function wireEvents() { document.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => { if (state.mode === 'globe') {
    if ((b as HTMLElement).dataset.tab === 'photos')
        state.globalType = 'glambie';
    else
        state.globalType = 'amce';
    renderGlobal();
}
else
    setTab((b as HTMLElement).dataset.tab!); })); $('#search').addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = window.setTimeout(() => { state.limit = 30; renderList(); }, 180); }); ['#region-filter', '#country-filter', '#type-filter', '#coverage-year'].forEach(s => $(s).addEventListener('change', () => { state.limit = 30; renderList(); })); $('#glacier-list').addEventListener('click',e=>{const target=(e.target as HTMLElement).closest<HTMLElement>('[data-glacier]');if(target)void selectGlacier(Number(target.dataset.glacier));});$('#glacier-list').addEventListener('scroll',()=>{const list=$('#glacier-list');if(list.scrollTop+list.clientHeight<list.scrollHeight-180||!hasMoreGlaciers||listPagePending)return;listPagePending=true;requestAnimationFrame(()=>{state.limit+=50;listPagePending=false;renderList(true);});}); $('#filters').addEventListener('click', () => $('#extra-filters').hidden = !$('#extra-filters').hidden); $('#timeline').addEventListener('input', e => {links.records=false;setYear(Number((e.target as HTMLInputElement).value));}); $('#latest').addEventListener('click',()=>setYear(Number($<HTMLInputElement>('#timeline').max))); $('#play').addEventListener('click',()=>void startHistory()); $('#nav-glacier').addEventListener('click', () => { closeOpening();setTab('measurements');if (state.selected)
    void selectGlacier(state.selected.id, { keepYear: true,preserveClock:true }); }); $('#nav-globe').addEventListener('click', goGlobal); $('#home').addEventListener('click', goGlobal); $('#nav-about').addEventListener('click', () => {setCatalogueOpen(false);openMethods();}); $('#coverage-button').addEventListener('click', () => {setCatalogueOpen(false);openMethods('coverage');}); $('#source-details').addEventListener('click', () => openMethods()); $('#close-about').addEventListener('click', () => $<HTMLDialogElement>('#about').close()); $('#about').addEventListener('click', e => { if (e.target === $('#about')) {
    const r = $('#about').getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
        $<HTMLDialogElement>('#about').close();
} }); $('#share').addEventListener('click', async () => { updateHash(true); try {
    await navigator.clipboard.writeText(location.href);
    toast('Link copied with glacier, year, layers and camera.');
}
catch {
    toast('This view is saved in the address bar. Copy its URL to share.');
} }); $('#zoom-in').addEventListener('click', () => scene.zoom(.7)); $('#zoom-out').addEventListener('click', () => scene.zoom(1.4)); $('#reset-view').addEventListener('click', () => state.mode === 'globe' ? scene.globe() : state.selected && scene.flyTo(state.selected)); $('#layers-toggle').addEventListener('click', () => setLayersOpen($('#layer-panel').hidden));$('#layers-close').addEventListener('click',()=>setLayersOpen(false)); ['points', 'outline', 'imagery'].forEach(k => $('#layer-' + k).addEventListener('change', e => { scene.setVisibility(k, (e.target as HTMLInputElement).checked); updateHash(); })); $('#layer-hiking').addEventListener('change',async e=>{try{await scene.toggleHiking((e.target as HTMLInputElement).checked);updateTemporal();updateHash();}catch(err){reportScene(err);}});$('#layer-wgi').addEventListener('change',async e=>{await scene.toggleWgi((e.target as HTMLInputElement).checked);updateTemporal();updateHash();});
 $('#layer-thickness').addEventListener('change',async e=>{try{await ensureThickness();if(scene.thicknessLayer)scene.thicknessLayer.visible=(e.target as HTMLInputElement).checked;updateTemporal();updateHash();}catch(err){reportScene(err);}});
 $('#map-metric').addEventListener('change', e => { const m = (e.target as HTMLSelectElement).value; scene.setMetric(m); $('#legend-label').textContent = m === 'balance' ? 'OBSERVED MASS BALANCE · m w.e.' : m === 'latest' ? 'LATEST SURVEY YEAR' : m === 'types' ? 'MONITORING TYPE' : 'MONITORING RECORD SPAN'; $('#legend-scale').innerHTML = m === 'balance' ? '<i style="background:linear-gradient(90deg,#c47454,#e3e4d1,#4baf97)"></i><small>−3 m w.e.</small><small>+1 m w.e.</small>' : m === 'types' ? '<small>Warm: mass balance · cool: other types</small>' : `<i></i><small>${m === 'latest' ? '1950' : '0 years'}</small><small>${m === 'latest' ? '2025' : '150+ years'}</small>`; }); $('#mobile-explore').addEventListener('click',()=>setCatalogueOpen(!$('.explorer').classList.contains('mobile-visible'),true)); $('#collapse-detail').addEventListener('click',()=>setProfileCollapsed(!$('.detail-panel').classList.contains('collapsed'))); $('#retry-scene').addEventListener('click', () => location.reload()); document.addEventListener('keydown', e => { if (e.key === '/' && !document.querySelector('dialog[open]') && !['INPUT', 'SELECT', 'TEXTAREA'].includes((e.target as HTMLElement).tagName)) {
    e.preventDefault();
    setCatalogueOpen(true,true);
} }); }
async function visitFutures(){closeOpening();await selectGlacier(state.selected?.country==='CH'?state.selected.id:473,{keepYear:true});setTab('future');}
async function visitLearning(forceGries=false){const useGries=forceGries||opening||state.selected?.id!==359;closeOpening();if(useGries){state.year=2014;observedYear=2014;await selectGlacier(359,{keepYear:true,preserveClock:true});}setTab('learn');}
async function init(){
 setupSceneSharing(scene,{stop:stopPlayback,name:()=>`FIRN – ${state.selected?displayName(state.selected):'Global records'} – ${referenceYear}`,year:()=>referenceYear,prepare:async()=>{stopPlayback();await syncSceneYear();await scene.waitUntilRendered(new AbortController().signal);}});
 const startupIntent=state.request;for(const id of ['open-alps','open-learn','open-future','nav-learn','nav-future'])$<HTMLButtonElement>('#'+id).disabled=true;
 animationExport=new AnimationExport($<HTMLDialogElement>('#animation-export'),{
  frames:(from,to)=>exportKind==='prediction'?availablePredictions(from,to):availableHistory(from,to),
  save:()=>{stopPlayback();const snapshot={times:{...times},links:{...links},year:state.year,observedYear,futureYear,referenceYear,waybackReleasePick,tab:state.tab,status:$('#history-status').textContent};if(exportKind==='history'&&state.tab!=='measurements')setTab('measurements');return snapshot;},
  restore:async snapshot=>{historyFrame=null;times=snapshot.times;links=snapshot.links;state.year=snapshot.year;observedYear=snapshot.observedYear;futureYear=snapshot.futureYear;referenceYear=snapshot.referenceYear;waybackReleasePick=snapshot.waybackReleasePick;state.tab=snapshot.tab;setNav();renderDetail();await abortable(syncSceneYear(),new AbortController().signal);if(snapshot.tab==='future')await abortable(projections.geometry(snapshot.year),new AbortController().signal);$('#history-status').textContent=snapshot.status;updateTemporal();updateHash();},
  apply:(frame,signal)=>exportKind==='prediction'?applyPredictionFrame(frame,signal):applyHistoryFrame(frame,signal),capture:(w,h)=>scene.capture(w,h),caption:animationCaption,
  viewport:()=>window.innerWidth+'/'+window.innerHeight
 });
 $('#layer-points').addEventListener('change',()=>{explicitPoints=true});
 $('#frame-export').addEventListener('click',openAnimationExport);
 $('#play-linked').addEventListener('click',()=>void startHistory());
 for(const kind of ['retreat','flow'] as const)$('#play-'+kind).addEventListener('click',()=>{
  if(state.selected?.id!==360||!scene.ready)return;
  stopPlayback();setLayersOpen(false);setCatalogueOpen(false);
  void sequence.start(kind);
 });
 $('#export-fps').addEventListener('change',()=>{$<HTMLSelectElement>('#export-speed').value=$<HTMLSelectElement>('#export-fps').value;});
 for(const id of ['prediction-year','prediction-timeline'])$('#'+id).addEventListener('input',e=>{const year=Number((e.target as HTMLInputElement).value);if(Number.isInteger(year)&&year>=2020&&year<=2100){stopPlayback();setYear(year);}});
 $('#prediction-latest').addEventListener('click',()=>{stopPlayback();setYear(2100);});
 $('#time-options-toggle').addEventListener('click',()=>{const options=$('#time-options');options.hidden=!options.hidden;$('#time-options-toggle').setAttribute('aria-expanded',String(!options.hidden));updateTemporal();syncDockLayout();});
 $('#detail-content').addEventListener('pointerdown',stopPlayback);
 $<HTMLInputElement>('#layer-hiking').checked=params.get('hiking')==='1';wireEvents();$('#catalogue-close').addEventListener('click',()=>setCatalogueOpen(false,true));$('#catalogue-scrim').addEventListener('click',()=>setCatalogueOpen(false,true));catalogueDrawer.addEventListener('change',()=>{setCatalogueOpen(false);syncDockLayout();});
 document.addEventListener('keydown',e=>{if(!$('.explorer').classList.contains('mobile-visible'))return;if(e.key==='Escape'){e.preventDefault();setCatalogueOpen(false,true);}else if(e.key==='Tab'){const targets=Array.from($('.explorer').querySelectorAll<HTMLElement>('button,input,select,a[href]')).filter(el=>!el.matches(':disabled')&&el.getClientRects().length);const first=targets[0],last=targets.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}}});
 for(const key of ['points','outline','imagery'])$<HTMLInputElement>('#layer-'+key).checked=params.get(key)!=='0';updates.onReloadLive=async()=>{await scene.refreshLiveSources();if(state.selected&&state.data)await scene.loadOutlines(state.selected,state.data);};$('#catalogue-sort').addEventListener('change',()=>{state.limit=30;renderList();});learning.restore(params);learning.onVisit=()=>void visitLearning(true);learning.onYear=year=>setYear(year,true,false);learning.onChange=()=>{updateHash();updateTemporal();};
 $('#record-clock').addEventListener('click',()=>toggleEvidence('points'));$('#outline-clock').addEventListener('click',()=>toggleEvidence('outline'));
 $('#imagery-source').addEventListener('change',async e=>{stopPlayback();waybackReleasePick=null;const pending=scene.chooseImagery((e.target as HTMLSelectElement).value as ImageryProvider);updateTemporal();try{await pending;await syncSceneYear();}catch(error:any){toast(error.message);}updateTemporal();updateHash();});
 $('#imagery-visible').addEventListener('change',()=>toggleEvidence('imagery',$<HTMLInputElement>('#imagery-visible').checked));
 $('#imagery-date-select').addEventListener('click',()=>{($('#imagery-source-menu') as any).hidePopover();activateImagery();});
 for(const [menuId,buttonId,up] of [['imagery-source-menu','imagery-clock',true],['scene-export-menu','scene-export-open',false]] as const)$('#'+menuId).addEventListener('toggle',(event:any)=>{if(event.newState!=='open')return;const menu=$('#'+menuId),b=$('#'+buttonId).getBoundingClientRect();menu.style.left=Math.max(8,Math.min(b.left,innerWidth-menu.offsetWidth-8))+'px';menu.style.top=Math.max(8,Math.min(up?b.top-menu.offsetHeight-8:b.bottom+8,innerHeight-menu.offsetHeight-8))+'px';});
 $('#imagery-timeline').addEventListener('input',e=>chooseImagery(Number((e.target as HTMLInputElement).value)));$('#imagery-latest').addEventListener('click',()=>chooseImagery(imageryEpochs().length-1));
 $('#outline-timeline').addEventListener('input',e=>{const epoch=scene.outlineEpochs[Number((e.target as HTMLInputElement).value)];if(epoch)chooseOutline(epoch.date);});$('#outline-latest').addEventListener('click',()=>{const epoch=scene.outlineEpochs.at(-1);if(epoch)chooseOutline(epoch.date);});
 for(const key of ['records','imagery','outlines'] as const)$('#link-'+key).addEventListener('click',()=>{links[key]=!links[key];if(links[key]){timePanel=null;applyReferenceYear(referenceYear);}else{stopPlayback();timePanel=key;times.active=key;updateTemporal();updateHash();}});
 $('#reference-timeline').addEventListener('input',e=>{stopPlayback();timePanel=null;applyReferenceYear(Number((e.target as HTMLInputElement).value));});$('#reference-year').addEventListener('input',e=>{const y=Number((e.target as HTMLInputElement).value);if(Number.isInteger(y)&&y>=1000&&y<=2100){stopPlayback();timePanel=null;applyReferenceYear(y);}});$('#reference-year').addEventListener('change',e=>applyReferenceYear(Number((e.target as HTMLInputElement).value)));$('#reference-year').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();applyReferenceYear(Number((e.target as HTMLInputElement).value));}});$('#reference-latest').addEventListener('click',()=>{stopPlayback();applyReferenceYear(Number($<HTMLInputElement>('#reference-timeline').max));});$('#time-range').addEventListener('change',()=>{stopPlayback();renderTimeControls();});$('#pin-close').addEventListener('click',()=>{timePanel=null;renderTimeControls();});
 const layoutObserver=new ResizeObserver(syncDockLayout);layoutObserver.observe($('.time-dock'));layoutObserver.observe($('.detail-panel'));layoutObserver.observe($('#workspace'));window.addEventListener('resize',()=>{if(historyPlayer.playing||historyPreparation)stopPlayback();syncDockLayout();});for(const event of ['pointerdown','wheel','keydown'])$('#scene-wrap').addEventListener(event,()=>{if(historyPlayer.playing||historyPreparation)stopPlayback();},{capture:true});$('#time-help').addEventListener('click',()=>{const open=$('#time-explanation').hidden;$('#time-explanation').hidden=!open;$('#time-help').setAttribute('aria-expanded',String(open));});
 $('#open-learn').addEventListener('click',()=>void visitLearning());$('#nav-learn').addEventListener('click',()=>void visitLearning());
 $('#terrain-mode').addEventListener('change',e=>void changeTerrain((e.target as HTMLSelectElement).value as TerrainMode));
 $('#terrain-opacity').addEventListener('input',e=>{scene.setTerrainOpacity(Number((e.target as HTMLInputElement).value));renderTerrainControls();updateHash();});
 $('#terrain-azimuth').addEventListener('input',e=>{scene.terrainAzimuth=Number((e.target as HTMLInputElement).value);$('#terrain-sun-label').textContent=scene.terrainAzimuth+'°';if(scene.terrainMode==='hillshade')void changeTerrain('hillshade');});
 $('#terrain-methods').addEventListener('click',()=>openMethods());
 document.addEventListener('pointerdown',e=>{const t=e.target as Node;if(!$('#layer-panel').contains(t)&&!$('#layers-toggle').contains(t))setLayersOpen(false);});
 document.addEventListener('keydown',e=>{if(e.key==='Escape')setLayersOpen(false);});
 state.tab=params.get('tab')||(new URLSearchParams(location.search).get('view')==='future'?'future':'measurements');if(state.tab==='surface'||state.tab==='body')state.tab='learn';
 if(['SSP126','SSP245','SSP370','SSP585'].includes(params.get('scenario')||''))projections.scenario=params.get('scenario') as any;
 if(params.get('scope')==='national')projections.scope='national';
 document.body.classList.toggle('opening',opening);$('#opening').hidden=!opening;
 $('#open-alps').addEventListener('click',()=>{closeOpening();void selectGlacier(473);});
 $('#open-future').addEventListener('click',()=>void visitFutures());$('#nav-future').addEventListener('click',()=>void visitFutures());
 $('#open-global').addEventListener('click',goGlobal);
 scene.onNavigationError=message=>toast('Could not move the map: '+message);scene.onSelect=id=>{closeOpening();void selectGlacier(id);};scene.onStatus=()=>{if(!temporalFrame)temporalFrame=requestAnimationFrame(()=>{temporalFrame=0;updateTemporal();});};scene.onOutlines=()=>{if(links.outlines){times.outlineYear=referenceYear;times.outlineDate=outlineForYear(scene.outlineEpochs,referenceYear)?.date??null;}if(times.outlineDate&&!scene.outlineEpochs.some(e=>e.date===times.outlineDate))times.outlineDate=null;void syncSceneYear();if(state.tab==='photos')renderPhotos();if(!scene.ready&&!$('#scene-error').hidden)showSceneFallback();updateHash();};
 scene.onImagery=context=>{if(learning.isExperimentVisible&&!scene.ready){void imageryInspector.update({...context,product:'none',status:'Learning model; geographic imagery hidden.'});return;}if(!scene.ready&&!scene.fallback&&!$('#scene-error').hidden){const p=backdropPhoto;void imageryInspector.update({...context,product:p?'photo':'none',photo:p});}else void imageryInspector.update(context);};
 body.onReveal=()=>learning.showReference();
 body.onChange=()=>{learning.updateReference();if(!scene.iceBodyLoading){updateTemporal();updateHash();}};
 body.onSelect=async id=>{await selectGlacier(id);if(state.tab!=='learn')setTab('learn');};
 projections.onChange=()=>{if(state.tab==='future'&&state.selected)projections.render($('#detail-content'),state.selected,state.year);updateTemporal();updateHash();};
 projections.onYear=y=>setYear(y,false);
 projections.onGeometry=async(features,meta)=>{if(state.tab!=='future'||state.mode!=='glacier')return;await scene.setProjection(features,meta);updateTemporal();updateHash();};
 const sp=scene.init().then(async()=>{
  const initialSelection=state.request;
  if(initialSelection===state.request){if(opening||state.mode==='globe')await scene.globe();else if(params.get('camera'))scene.restoreCamera(params.get('camera')!);else if(state.selected)await scene.flyTo(state.selected);}
  if(state.selected&&!opening&&state.mode!=='globe')void scene.showGlacier(state.selected,state.data||undefined,false).catch(reportScene);
  void syncSceneYear().catch(reportScene);
  for(const key of ['points','outline','imagery']){const enabled=key==='points'&&!params.has(key)?$<HTMLInputElement>('#layer-points').checked:params.get(key)!=='0';$<HTMLInputElement>('#layer-'+key).checked=enabled;scene.setVisibility(key,enabled);}
  if(state.catalogue.length)scene.setSnapshotMetrics(state.catalogue);
  if($<HTMLInputElement>('#layer-hiking').checked)void scene.toggleHiking(true).catch(reportScene);
  if(params.get('wgi')==='1'){void scene.toggleWgi(true).catch(reportScene);$<HTMLInputElement>('#layer-wgi').checked=true;}
  if(params.get('thickness')==='1')void ensureThickness().then(()=>{scene.thicknessLayer.visible=true;$<HTMLInputElement>('#layer-thickness').checked=true;}).catch(reportScene);
  if(['hillshade','slope','aspect'].includes(params.get('terrain')||'')){scene.terrainOpacity=Math.max(0,Math.min(1,Number(params.get('terrainOpacity')||.65)));scene.terrainAzimuth=Number(params.get('sun'))||315;void changeTerrain(params.get('terrain') as TerrainMode).catch(reportScene);}
  if(state.tab==='future')void selectProjection().catch(reportScene);
  if(params.get('body')==='1'&&state.selected&&state.tab==='learn')void body.toggle(state.selected,true);
  updateTemporal();if(state.tab==='learn'||state.tab==='impact')renderDetail();
 },e=>{$('#scene-loading').hidden=true;$('#scene-error').hidden=false;showSceneFallback(e.message);console.warn(e);}).catch(reportScene);
 const catalogueTask=fetchData('/data/catalogue.json.gz').then(cat=>{state.catalogue=unpackCatalogue(cat);state.counts=cat.counts;state.catalogue.forEach(g=>state.index.set(g.id,g));catalogueReady=true;orderedCatalogue.clear();state.featured=familiarIds.map(id=>state.index.get(id)).filter((g):g is Glacier=>!!g);scene.fallback?.setCatalogue(state.catalogue);$('#catalogue-count').textContent=fmt(state.catalogue.length);$('#catalogue-version').textContent='WGMS · FoG '+FOG_VERSION;populateFilters();renderList();if(scene.ready)scene.setSnapshotMetrics(state.catalogue);return setupMethods(cat.counts);});
 const [featured,photos,wgms]=await Promise.all([fetchData('/data/featured.json'),fetchData<Photo[]>('/photos/manifest.json'),fetchData('/photos/wgms-index.json')]);
 state.allPhotos=[...photos,...wgms.photos];updateMethodsPhotos(photos.length,wgms.photos.length);state.featured=catalogueReady?familiarIds.map(id=>state.index.get(id)).filter((g):g is Glacier=>!!g):featured.glaciers;state.featured.forEach(g=>state.index.set(g.id,g));renderList();for(const id of ['open-alps','open-learn','open-future','nav-learn','nav-future'])$<HTMLButtonElement>('#'+id).disabled=false;
 const requested=Number(params.get('glacier'))||(state.tab==='learn'?359:360);
 let startupRequest:number|null=null;
 if(state.request===startupIntent){
  if(!state.index.has(requested)){$('#map-title').textContent='Finding this glacier…';await catalogueTask;}
  if(state.request===startupIntent){startupRequest=state.request+1;await selectGlacier(state.index.has(requested)?requested:473,{fly:scene.ready&&!opening&&!params.has('camera'),keepYear:params.has('year'),preserveClock:true});}
 }
 await catalogueTask;
 if(startupRequest!==null&&state.request===startupRequest&&requested!==state.selected?.id&&state.index.has(requested)){startupRequest=state.request+1;await selectGlacier(requested,{fly:scene.ready&&!opening&&!params.has('camera'),keepYear:params.has('year'),preserveClock:true});}
 state.loaded=true;if(startupRequest!==null&&state.request===startupRequest&&params.get('mode')==='globe')void goGlobal();
 if(opening){$('#map-title').textContent='Glaciers / Earth';$('#map-region').textContent='A SPATIAL RECORD OF ICE';$('#map-subtitle').textContent='Global observations · Alpine anatomy · Swiss futures';}
 await sp;updateTemporal();
}
init().catch(e=>{console.error(e);$('#detail-content').innerHTML=`<div class="empty-state">Could not load the observation archive: ${esc(e.message)}<button class="primary-action" onclick="location.reload()">Reload observatory</button></div>`;$('#scene-loading').hidden=true;toast('Some source data could not load. Reload to retry.');});
