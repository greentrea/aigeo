import {viewFrame} from './stable-layout';
import {hikingLayerProperties,HIKING_SOURCE} from './hiking-trails';
import {ImageryNavigation,ImageryProvider} from './imagery-navigation';
import {WaybackRelease,WAYBACK_INFO} from './wayback';
import {SwissTimeMatcher,SwissImageMatch} from './swiss-time';
import {terrainFunction,TERRAIN_URL,TerrainMode} from './terrain-raster';
import {OutlineEpoch,outlineEpochs,outlineForYear} from './outline-time';
import {waitForFrame,abortable,yearlyImagery} from './history-playback';
import {ImageryTileCache,ImagerySource,TileAddress,imageTileUrl,imageryArea,preloadPlan,warmImagery,fadeImagery,swissImageExtent,webMercatorTiles} from './imagery-frames';
import {SENTINEL_INFO} from './sentinel';
import type {ImageryEpoch} from './imagery-navigation';
import { Glacier, GlacierData, fetchData, nearestByYear, yearOf, esc, FOG_DOI, FOG_VERSION } from './data';
declare global {
    interface Window {
        $arcgis: any;
    }
}
const SERVICE = 'https://services1.arcgis.com/S1CsUOA0hPmVW39L/arcgis/rest/services/wgms-fog/FeatureServer/0';
export const aletschView=()=>({position:{longitude:8.046,latitude:46.392,z:4490,spatialReference:{wkid:4326}},heading:16,tilt:67});
type Location3D={longitude:number,latitude:number,z:number};
export function zoomPosition(eye:Location3D,target:Location3D,factor:number){
    if(![eye.longitude,eye.latitude,eye.z,target.longitude,target.latitude,target.z,factor].every(Number.isFinite)||factor<=0)return null;
    // At glacier distances follow the camera sightline to the terrain.
    // Let SceneView handle the globe, high altitudes and the antimeridian.
    const dx=eye.longitude-target.longitude,dy=eye.latitude-target.latitude,dz=eye.z-target.z;
    if(Math.abs(dx)>.15||Math.abs(dy)>.15||Math.abs(dz)>18000||Math.abs(eye.latitude)>80)return null;
    return {longitude:target.longitude+dx*factor,latitude:target.latitude+dy*factor,z:target.z+dz*factor,spatialReference:{wkid:4326}};
}
export class SceneController {
    element: any;
    view: any;
    map: any;
    modules: any = {};
    points: any;
    outline: any;
    selected: any;
    stakes: any;
    imagery: any;
    swiss: any;
    analysisLayer: any;
    meshLayer: any;
    thicknessLayer: any;
    ready = false;
    mode = 'glacier';
    glacier: Glacier | null = null;
    outlineData: any = null;
    outlineDate: string | null = null;
    outlineEpochs:OutlineEpoch[]=[];outlineLoading=false;outlineError:string|null=null;outlineTruncated=false;
    private outlinePick:string|null=null;private outlineYear=2025;
    onOutlines:()=>void=()=>{};
    analysis: any;
    analysisEnabled = false;
    analysisType = 'slope';
    analysisEdition = 2024;
    meshEnabled = false;
    massLayer: any;
    thicknessPoints: any;
    wgiLayer: any;
    hikingLayer:any=null;
    hikingLoading=false;hikingError:string|null=null;
    readonly imageCache=new ImageryTileCache(typeof navigator!=='undefined'&&(navigator as any).deviceMemory<=4?128:256);
    private imageLayers=new Map<string,any>();private displayedImage:any=null;
    private imageTransition:AbortController|null=null;private imageTransitioning=false;
    private pendingImage:any=null;private pendingImagePromise:Promise<void>|null=null;
    private imageFootprints=new Map<any,Map<string,TileAddress>>();
    private imageLoads=new Map<any,{pending:number;received:number;changed:number;errors:Set<string>}>();
    private preloadController:AbortController|null=null;private preloadKey='';private preloadPromise:Promise<void>|null=null;
    imageryPreload={loading:false,done:0,total:0,progress:0,failed:0,phase:'tiles'};sentinelLayer:any=null;
    private nextImage:any=null;private nextImageController:AbortController|null=null;
    private preparedTiles=new Set<string>();
    private historyKey(epochs=yearlyImagery(this.imageryNavigation.state?.epochs||[])){
        const view=this.ready?this.view:null;if(!view)return '';
        const lon=Number(view.center?.longitude),lat=Number(view.center?.latitude),level=Math.floor(view.zoom??14);
        if(!Number.isFinite(lon)||!Number.isFinite(lat))return '';
        return[this.glacier?.id,this.mode,this.imageryNavigation.state?.product,lon.toFixed(4),lat.toFixed(4),level,Math.round(view.camera?.heading||0),Math.round(view.camera?.tilt||0),this.element?.clientWidth||globalThis.innerWidth||0,this.element?.clientHeight||globalThis.innerHeight||0,epochs.map(epoch=>epoch.date).join(',')].join('/');
    }
    isHistoryPrepared(){return this.preparedTiles.has(this.historyKey());}
    private clearGlacierHistory(){
        this.cancelImageryPreload();this.unlockHistoryView();this.preparedTiles.clear();this.imageCache.clear();
        this.preloadKey='';this.preloadPromise=null;this.imageryPreload={loading:false,done:0,total:0,progress:0,failed:0,phase:'tiles'};
        for(const layer of this.imageLayers.values()){layer.visible=false;this.imageryViews.get(layer)?.handle?.remove();this.imageryViews.delete(layer);this.imageFootprints.delete(layer);this.imageLoads.delete(layer);this.map.remove(layer);layer.destroy();}
        this.imageLayers.clear();this.displayedImage=null;
    }
    sequenceActive=false;
    private cameraLock:{remove:()=>void}|null=null;
    get historyLocked(){return !!this.cameraLock;}
    lockHistoryView(){
        this.unlockHistoryView();
        if(!this.ready){this.cameraLock={remove:()=>{}};return;}
        const camera=this.view.camera.clone(),values=(c:any)=>[c.position.x,c.position.y,c.position.z,c.heading,c.tilt,c.fov],fixed=values(camera),geographic=camera.position.spatialReference?.wkid===4326;
        this.cameraLock=this.modules.reactiveUtils.watch(()=>values(this.view.camera),(value:number[])=>{if(value.some((n,i)=>Math.abs(n-fixed[i])>(i<2&&geographic?1e-9:i<3?1e-3:1e-6)))this.view.camera=camera.clone();});
    }
    unlockHistoryView(){
        if(!this.cameraLock)return;
        this.cameraLock.remove();this.cameraLock=null;this.imageTransition?.abort();this.imageTransition=null;this.imageTransitioning=false;
        this.nextImageController?.abort();this.nextImageController=null;this.nextImage=null;
        const on=(document.querySelector('#layer-imagery') as HTMLInputElement)?.checked!==false;
        for(const layer of this.imageLayers.values()){layer.visible=on&&layer===this.displayedImage;layer.opacity=1;}this.trimImageLayers();
    }
    private selectedYear = 2025;
    private stakeSource:GlacierData|null=null;private stakeYear:number|null=null;
    private drawnOutline:OutlineEpoch|null=null;private drawnOutlineLayer:any=null;
    private imageryTargetYear=2025;private swissTicket=0;private swissMatchGlacierId:number|null=null;
    private swissMatcher=new SwissTimeMatcher();swissMatch:SwissImageMatch|null=null;swissMatchLoading=false;swissMatchError:string|null=null;
    get imageryMatcher(){return this.swissMatcher;}
    readonly imageryNavigation=new ImageryNavigation(this.swissMatcher);private waybackLayer:any=null;private waybackReleaseNum:number|null=null;private waybackPin:number|null=null;
    teachingLayer:any=null;teachingMeta:any=null;
    private imageryViews=new Map<any,{pending:boolean;view?:any;handle?:any}>();
    private imageReady(layer:any,view:any){
        if(view.suspended)return false;
        const work=this.imageLoads.get(layer);
        if(work?.pending)return false;
        if(!view.updating)return !work?.errors.size||!!work.received;
        // Draped layer views can stay updating for other ground/feature services.
        return !!work&&work.received>0&&!work.pending&&!work.errors.size&&performance.now()-work.changed>=80;
    }
    get imageryTilesLoading(){
        if(!this.ready)return false;
        if(this.imageTransitioning)return true;
        return [this.pendingImage||this.displayedImage||this.imagery].some(layer=>{
            if(!layer||layer.visible===false||layer.opacity===0)return false;
            const record=this.imageryViews.get(layer);
            return !!record&&(record.pending||!!record.view&&!this.imageReady(layer,record.view));
        });
    }
    private trackImagery(layer:any){
        if(!this.view?.whenLayerView||this.imageryViews.has(layer))return;
        const record:{pending:boolean;view?:any;handle?:any}={pending:true};this.imageryViews.set(layer,record);
        void this.view.whenLayerView(layer).then((view:any)=>{
            if(this.imageryViews.get(layer)!==record)return;
            record.pending=false;record.view=view;
            record.handle=this.modules.reactiveUtils.watch(()=>[layer.visible,view.updating,view.suspended],()=>this.announce(),{initial:true});
            this.announce();
        }).catch(()=>{record.pending=false;this.announce();});
    }
    terrainLayer:any=null;terrainMode:TerrainMode='off';terrainOpacity=.65;terrainAzimuth=315;
    private terrainTicket=0;private terrainModules:Promise<any[]>|null=null;
    private requestId = 0;
    private selectionTicket = 0;
    private hitTicket = 0;
    private outlineCache = new Map<string, any>();
    onSelect: (id: number) => void = () => { };
    onStatus: () => void = () => { };
    onSceneFailure:(message:string)=>void=()=>{};
    onNavigationError:(message:string)=>void=()=>{};
    async init() {
        this.element = document.querySelector('#scene');
        const probe = document.createElement('canvas');
        const gl = probe.getContext('webgl2');
        if (!gl)
            throw Error('This browser does not provide WebGL2. Open the observatory in a WebGL2-capable browser for the 3D globe and terrain.');
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        const start = Date.now();
        while (!window.$arcgis) {
            if (Date.now() - start > 55000)
                throw Error('ArcGIS Maps SDK could not be downloaded. Check the network connection and retry.');
            await new Promise(r => setTimeout(r, 100));
        }
        await customElements.whenDefined('arcgis-scene');
        const names = ['WebScene','layers/FeatureLayer','layers/GraphicsLayer','Graphic','layers/TileLayer','layers/WebTileLayer','layers/WMTSLayer','layers/ElevationLayer','core/reactiveUtils','geometry/Point','Camera'];
        const mods = await window.$arcgis.import(names.map(n => `@arcgis/core/${n}.js`));
        names.forEach((n, i) => this.modules[n.split('/').pop()!] = mods[i]);
        const m = this.modules;
        this.imagery = new m.TileLayer({ url: 'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer', title: 'Esri World Imagery · acquisition dates vary', copyright: 'Esri, Maxar, Earthstar Geographics and the GIS User Community' });
        this.points = new m.FeatureLayer({ url: SERVICE, title: 'WGMS live monitoring-series locations · retrieved independently of snapshot', outFields: ['WGMS_ID', 'NAME', 'source', 'firstRY', 'lastSY', 'Country'], popupEnabled: false, elevationInfo: { mode: 'on-the-ground' }, renderer: this.renderer('record'), opacity: .85, minScale: 0 });
        this.outline = new m.GraphicsLayer({ title: 'Verified dated glacier outlines · GLIMS', elevationInfo: { mode: 'on-the-ground' } });
        this.selected = new m.GraphicsLayer({ title: 'Selected glacier', elevationInfo: { mode: 'on-the-ground' } });
        this.stakes = new m.GraphicsLayer({ title: 'Geolocated point mass balance · WGMS', elevationInfo: { mode: 'on-the-ground' } });
        this.thicknessPoints = new m.GraphicsLayer({ title: 'Measured thickness points · GlaThiDa', elevationInfo: { mode: 'on-the-ground' } });
        this.meshLayer = new m.GraphicsLayer({ title: 'swissALTI3D surface mesh · LN02 datum retained', elevationInfo: { mode: 'absolute-height' } });
        this.map = new m.WebScene({ basemap: { baseLayers: [this.imagery], title: 'Esri World Imagery' }, ground: { layers: [new m.ElevationLayer({ url: 'https://elevation3d.arcgis.com/arcgis/rest/services/WorldElevation3D/Terrain3D/ImageServer', title: 'World Terrain · multi-date contextual surface' })] }, layers: [this.points, this.outline, this.selected, this.stakes, this.thicknessPoints, this.meshLayer] });
        this.element.popupComponentEnabled = true;
        this.element.map = this.map;
        this.element.environment = { background: { type: 'color', color: [13, 30, 40, 1] }, starsEnabled: false, atmosphereEnabled: true, lighting: { type: 'virtual' } };
        this.element.camera=new m.Camera(aletschView());
        await this.element.viewOnReady();
        // Keep navigation, picking, graphics and screenshots on one SceneView.
        this.view = this.element.view;
        if(this.view?.type!=='3d'||this.view.map!==this.map)throw Error('ArcGIS could not start the 3D scene.');
        await this.map.ground.layers.getItemAt(0).load();
        this.view.on('click',(event:any)=>void this.selectAt(event));
        m.reactiveUtils.watch(()=>this.view.camera?.tilt,(tilt:number)=>{
            if(Number.isFinite(tilt))document.querySelector('#scene-scale')!.textContent='3D · '+Math.round(tilt)+'° tilt';
        },{initial:true});
        m.reactiveUtils.watch(()=>this.view.fatalError,(error:any)=>{
            if(!error)return;
            this.view.tryFatalErrorRecovery();
            setTimeout(()=>{if(this.view.fatalError)this.onSceneFailure('WebGL stopped rendering the scene. Retry to restore 3D.');},4500);
        });
        // Native SDK panels own analysis input, settings, results and reset buttons.
        this.element.addEventListener('arcgisPropertyChange',(event:any)=>{
            const expand=event.target;
            if(expand.matches?.('arcgis-expand.native-analysis')&&event.detail.name==='expanded'){
                const tool=expand.querySelector('[data-scene-analysis]');
                if(tool)tool.interactionDisabled=!expand.expanded;
            }
        });
        this.ready = true;
        this.trackImagery(this.imagery);
        document.querySelector('#scene-loading')?.setAttribute('hidden', '');
        this.modules.reactiveUtils.watch(()=>this.view.stationary,(stationary:boolean)=>{if(stationary){this.announce();void this.updateViewImagery().catch(console.warn);}else this.cancelImageryPreload();});
        return this;
    }
    renderer(metric: string) { const e = metric === 'latest' ? '$feature.lastSY' : metric === 'types' ? '1' : '$feature.lastSY - $feature.firstRY'; const min = metric === 'latest' ? 1950 : 0, max = metric === 'latest' ? 2025 : metric === 'types' ? 1 : 150; return { type: 'simple', symbol: { type: 'simple-marker', style: 'circle', size: 4, color: '#c5dcd0', outline: { color: [25, 55, 56, .3], width: .4 } }, visualVariables: [{ type: 'color', valueExpression: e, stops: [{ value: min, color: '#b3d8cd' }, { value: (min + max) / 2, color: '#e2bb9d' }, { value: max, color: '#bf775d' }] }, { type: 'size', valueExpression: e, stops: [{ value: min, size: 3 }, { value: max, size: 6 }] }] }; }
    setMetric(metric:string){if(!this.ready){return;} if (this.massLayer)
        this.massLayer.visible = metric === 'balance'; this.points.opacity = metric === 'balance' ? .22 : .85; if (metric === 'balance')
        return; if (metric === 'types') {
        this.points.renderer = { type: 'unique-value', field: 'source', defaultSymbol: { type: 'simple-marker', size: 4, color: '#b5d7cd', outline: { width: .3, color: '#fff' } }, uniqueValueInfos: [{ value: 'MB', symbol: { type: 'simple-marker', size: 6, color: '#e3a080', outline: { width: .4, color: '#f4d5b3' } } }, { value: 'FVobs', symbol: { type: 'simple-marker', size: 5, color: '#7dbdc6', outline: { width: .4, color: '#fff' } } }] };
    }
    else
        this.points.renderer = this.renderer(metric); }
    setSnapshotMetrics(catalogue: Glacier[]) { if (!this.ready)
        return; const m = this.modules; const source = catalogue.filter(g => g.latestMB != null).map((g, i) => new m.Graphic({ geometry: { type: 'point', longitude: g.lon, latitude: g.lat }, attributes: { ObjectId: i + 1, WGMS_ID: g.id, NAME: g.name, balance: g.latestMB, year: g.latestMBYear } })); this.massLayer = new m.FeatureLayer({ title:'Latest published observed annual balance · FoG'+FOG_VERSION, source, objectIdField: 'ObjectId', fields: [{ name: 'ObjectId', type: 'oid' }, { name: 'WGMS_ID', type: 'integer' }, { name: 'NAME', type: 'string' }, { name: 'balance', type: 'double' }, { name: 'year', type: 'integer' }], geometryType: 'point', spatialReference: { wkid: 4326 }, elevationInfo: { mode: 'on-the-ground' }, visible: false, renderer: { type: 'simple', symbol: { type: 'simple-marker', size: 7, outline: { color: '#ffffff', width: .5 } }, visualVariables: [{ type: 'color', field: 'balance', stops: [{ value: -3, color: '#c47454' }, { value: 0, color: '#e3e4d1' }, { value: 1, color: '#4baf97' }] }] }, popupTemplate: { title: '{NAME} · {year}', content:'Observed annual mass balance: {balance} m w.e.<br>WGMS FoG'+FOG_VERSION+'. Latest year differs by glacier.' } }); this.map.add(this.massLayer); }
    setThicknessSurveys(surveys: any[]) { if (!this.ready)
        return; const m = this.modules; this.thicknessLayer = new m.GraphicsLayer({ title: 'GlaThiDa thickness survey locations · separate survey IDs', visible: false, elevationInfo: { mode: 'on-the-ground' } }); for (const s of surveys.filter(s => Number.isFinite(s.LAT) && Number.isFinite(s.LON)))
        this.thicknessLayer.add(new m.Graphic({ geometry: { type: 'point', longitude: s.LON, latitude: s.LAT }, attributes: s, symbol: { type: 'simple-marker', style: 'diamond', size: 5, color: '#d4bc79', outline: { width: .4, color: '#fff4d4' } }, popupTemplate: { title: 'GlaThiDa survey {GlaThiDa_ID} · {GLACIER_NAME}', content: 'Mean thickness: {MEAN_THICKNESS} m<br>Survey date code: {SURVEY_DATE}<br>Method: {SURVEY_METHOD}<br>Original source: {REFERENCES}' } })); this.map.add(this.thicknessLayer); }
    showThicknessPoints(rows: any[]) { if (!this.ready)
        return; this.thicknessPoints.removeAll(); for (const r of rows.filter(r => Number.isFinite(r.POINT_LAT) && Number.isFinite(r.POINT_LON)))
        this.thicknessPoints.add(new this.modules.Graphic({ geometry: { type: 'point', longitude: r.POINT_LON, latitude: r.POINT_LAT }, attributes: r, symbol: { type: 'simple-marker', size: 4, color: r.THICKNESS > 200 ? '#d8a563' : r.THICKNESS > 100 ? '#b5cba0' : '#92d3cf', outline: { color: '#fff', width: .3 } }, popupTemplate: { title: 'Measured ice thickness · {THICKNESS} m', content: 'Survey {GlaThiDa_ID}, point {POINT_ID}<br>Uncertainty: {THICKNESS_UNCERTAINTY} m<br>Survey date code: {SURVEY_DATE}' } })); }
    async selectAt(event: any) {
        const ticket = ++this.hitTicket;
        try {
            const hit = await this.view.hitTest(event, { include: [this.points, this.massLayer].filter(Boolean) });
            if (ticket !== this.hitTicket) return;
            const id = Number(hit.results?.find((r: any) => r.graphic?.attributes?.WGMS_ID != null)?.graphic.attributes.WGMS_ID);
            if (Number.isSafeInteger(id) && id > 0) this.onSelect(id);
        } catch (e: any) { if (e.name !== 'AbortError') console.warn('Glacier selection', e.message); }
    }
    async showGlacier(g: Glacier, d?: GlacierData, fly = true) {
        const ticket = ++this.selectionTicket;
        ++this.hitTicket;
        const changed = this.glacier?.id !== g.id||this.mode!=='glacier';
        if(this.glacier?.id!==g.id)this.clearGlacierHistory();
        if(changed)for(const footprint of this.imageFootprints.values())footprint.clear();
        if(changed){this.cancelImageryPreload();this.imageTransition?.abort();++this.swissTicket;this.swissMatch=null;++this.requestId;this.outlineData=null;this.outlineDate=null;this.outlineEpochs=[];this.outlinePick=null;this.outlineLoading=false;this.outlineError=null;this.outlineTruncated=false;this.outline?.removeAll();this.announce();}
        this.glacier = g;
        this.mode = 'glacier';
        if(!this.ready){if(d)await this.loadOutlines(g,d);return;}
        if(changed){this.stakeSource=null;this.outlineData=null;this.outlineDate=null;this.outline?.removeAll();this.stakes?.removeAll();}
        this.thicknessPoints?.removeAll();
        this.selected.removeAll();
        this.selected.add(new this.modules.Graphic({ geometry: { type: 'point', longitude: g.lon, latitude: g.lat }, symbol: { type: 'point-3d', symbolLayers: [{ type: 'icon', size: 10, resource: { primitive: 'circle' }, material: { color: '#d9e9dd' }, outline: { color: '#1d5c4e', size: 2 } }], verticalOffset: null } }));
        this.points.opacity = .55;
        // Start navigation before optional outline requests can delay selection.
        const flight = fly ? this.flyTo(g) : Promise.resolve();

        if (g.id !== 473) {
            if (this.analysisLayer)
                this.analysisLayer.visible = false;
            this.meshLayer.visible = false;
        }
        this.announce();
        if (d) this.updateStakes(d, this.selectedYear);
        await Promise.all([flight, d ? this.loadOutlines(g, d) : Promise.resolve()]);
        if(ticket!==this.selectionTicket||this.mode!=='glacier')return;
        void this.updateViewImagery().catch(console.warn);this.announce();
    }
    async flyTo(g: Glacier) { if(!this.ready){return;}
        if(g.id===360){
            await this.safeGoTo(aletschView(),{animate:false});
            return;
        }
        const area = Number.isFinite(g.area) && g.area! > 0 ? g.area! : 25e6;
        await this.safeGoTo({ target: new this.modules.Point({longitude:g.lon,latitude:g.lat,spatialReference:{wkid:4326}}), scale: Math.max(45000, Math.min(8e6, Math.sqrt(area) * 18)), heading: 0, tilt: 62 });
    }
    async globe() { this.cancelImageryPreload();++this.selectionTicket;++this.hitTicket;++this.requestId;++this.swissTicket;this.swissMatchLoading=false;this.outlineLoading=false;this.outlineDate=null;this.outline?.removeAll();this.selected?.removeAll();this.stakes?.removeAll();this.stakeSource=null;this.mode='globe';if(!this.ready){this.announce();return;} this.points.opacity = .95; if (this.swiss)
        this.swiss.visible = false; this.meshLayer.visible = false; await this.safeGoTo({ position: { longitude: 25, latitude: 38, z: 19000000 }, heading: 0, tilt: 0 });void this.updateViewImagery().catch(console.warn); }
    async safeGoTo(target: any, opts: any = {}) { try {
        const Camera=this.modules.Camera;
        const destination=Camera&&target?.position&&!(target instanceof Camera)?new Camera(target):target;
        if(!this.view?.goTo)throw Error('The scene navigation API is unavailable.');
        await this.view.goTo(destination, { duration: 1200, ...opts });
    }
    catch (e: any) {
        if (e.name !== 'AbortError')
            {console.warn('Navigation',e.message);this.onNavigationError(e.message||String(e));}
    } }
    async zoom(factor:number){
        if(!this.ready||!this.view.center||this.historyLocked)return;
        const {camera,center,scale}=this.view;
        const position=zoomPosition(camera.position,center,factor);
        if(position){
            const next=camera.clone();
            next.position=new this.modules.Point(position);
            await this.safeGoTo(next,{duration:320});
        }else await this.safeGoTo({target:center.clone(),heading:camera.heading,tilt:camera.tilt,scale:scale*factor},{duration:320});
    }
    async tilt(){
        if(!this.ready||!this.view.center||this.historyLocked)return;
        const {camera,center,scale}=this.view;
        await this.safeGoTo({target:center.clone(),heading:camera.heading,tilt:camera.tilt>55?38:68,scale},{duration:620});
    }
    async loadOutlines(g:Glacier,d:GlacierData){
        const ticket=++this.requestId;this.outlineLoading=true;this.outlineError=null;this.outlineData=null;this.outlineDate=null;this.outlineEpochs=[];this.outline?.removeAll();this.announce();
        let data:any=null,error:string|null=null;
        try{
            const glims=String(d.glacier.glims_id||'').match(/G\d{6}E\d{5}N/)?.[0];
            if(g.id===473||glims){
                const key=g.id===473?'bundled-rhone':glims!;
                if(!this.outlineCache.has(key)){
                    let url='/analysis/rhone-outlines.geojson';
                    if(g.id!==473){const u=new URL('https://www.glims.org/geoserver/GLIMS/wfs');Object.entries({service:'WFS',version:'1.0.0',request:'GetFeature',typeName:'GLIMS:GLIMS_Glacier_Outlines',outputFormat:'application/json',srsName:'EPSG:4326',CQL_FILTER:`glac_id='${glims}' AND line_type='glac_bound' AND rec_status='okay'`,maxFeatures:'300'}).forEach(([k,v])=>u.searchParams.set(k,v));url=u.toString();}
                    this.outlineCache.set(key,fetchData(url).catch(e=>{this.outlineCache.delete(key);throw e;}));
                }
                data=await this.outlineCache.get(key);
            }
        }catch(e:any){error=e.message||String(e);console.warn('GLIMS outlines unavailable',e);}
        if(ticket!==this.requestId||this.glacier?.id!==g.id||this.mode!=='glacier')return;
        this.outlineData=data;this.outlineEpochs=outlineEpochs(data);this.outlineLoading=false;this.outlineError=error;this.outlineTruncated=Number(data?.totalFeatures)>Number(data?.features?.length);
        this.onOutlines();this.updateOutline(this.outlineYear);this.announce();
    }
    updateOutline(year:number,requested=this.outlinePick){
        this.outlineYear=year;this.outlinePick=requested;
        const epoch=this.mode==='globe'?null:outlineForYear(this.outlineEpochs,year,requested);
        if(epoch===this.drawnOutline&&this.outlineDate===(epoch?.date??null)&&this.drawnOutlineLayer===this.outline)return;
        this.drawnOutline=epoch;this.drawnOutlineLayer=this.outline;
        this.outline?.removeAll();this.outlineDate=null;
        if(this.mode==='globe'){return;}
        if(!epoch)return;
        this.outlineDate=epoch.date;
        if(!this.ready||!this.outline)return;
        for(const f of epoch.features){const polys=f.geometry.type==='MultiPolygon'?f.geometry.coordinates:[f.geometry.coordinates];for(const rings of polys)this.outline.add(new this.modules.Graphic({geometry:{type:'polygon',rings,spatialReference:{wkid:4326}},attributes:{date:epoch.date,source:'GLIMS / NSIDC'},symbol:{type:'simple-fill',color:[185,223,203,.025],outline:{color:[204,240,224,.95],width:1.3,style:'solid'}}}));}
    }
    updateStakes(d: GlacierData, year: number) { if(!this.stakes||this.stakeSource===d&&this.stakeYear===year)return;this.stakeSource=d;this.stakeYear=year;
        this.stakes.removeAll(); const rows = (d.mass_balance_point || []).filter(r => r.year === year && typeof r.latitude === 'number' && typeof r.longitude === 'number'); for (const r of rows)
        this.stakes.add(new this.modules.Graphic({ geometry: { type: 'point', longitude: r.longitude, latitude: r.latitude }, attributes: r, symbol: { type: 'simple-marker', size: 5, color: typeof r.balance !== 'number' ? '#b3c4bf' : r.balance >= 0 ? '#b7e3d6' : '#ecb291', outline: { color: '#ffffff', width: .65 } }, popupTemplate: { title: 'Point mass balance · {year}', content: '{balance} m w.e. · {balance_code}<br>Observation: {begin_date} – {end_date}' } })); }
    async setYear(year:number,d?:GlacierData,imageryYear=year,outlinePick:string|null=null,outlineYear=year,waybackPin:number|null=null){
        this.waybackPin=waybackPin;
        this.selectedYear=year;this.imageryTargetYear=imageryYear;this.outlinePick=outlinePick;this.updateOutline(outlineYear);if(!this.ready){this.announce();return;}
        if(d&&this.mode==='glacier')this.updateStakes(d,year);else if(this.mode==='globe')this.stakes?.removeAll();
        if(!this.view?.center&&this.glacier?.country==='CH'&&this.mode==='glacier')await this.setSwissImagery(imageryYear);else await this.updateViewImagery();this.announce();
    }
    async waitUntilRendered(signal:AbortSignal){
        if(!this.ready)throw Error('The 3D scene is unavailable.');
        // Preview waits for its incoming image in showImage, not unrelated live services.
        // Exports keep the complete-view check below.
        if(this.historyLocked){signal.throwIfAborted();return;}
        await abortable(this.element.viewOnReady(),signal);signal.throwIfAborted();
        const layers=(this.map.allLayers?.toArray?.()??[this.imagery,this.swiss,this.waybackLayer,this.points,this.outline,this.stakes,this.iceLayer,this.predictionLayer]).filter((l:any)=>l&&l.visible!==false&&l.type!=='elevation');
        const views=await abortable(Promise.all(layers.map(async(layer:any)=>{if(layer.loadStatus==='failed')throw Error('Layer unavailable: '+layer.title);return this.view.whenLayerView(layer);})),signal);
        await waitForFrame(()=>!this.imageryNavigation.loading&&!this.swissMatchLoading&&!this.outlineLoading&&!this.iceBodyLoading&&!this.view.updating&&this.view.stationary!==false&&!this.view.suspended&&views.every((v:any)=>v.suspended||!v.updating),signal,45000,this.historyLocked?16:80);
        if(this.imageryNavigation.error)throw Error('Imagery unavailable: '+this.imageryNavigation.error);
        for(const layer of layers)if(layer.loadStatus==='failed')throw Error('Layer unavailable: '+layer.title);
    }
    async capture(width:number,height:number):Promise<HTMLCanvasElement>{
        if(!this.ready)throw Error('The 3D scene is unavailable.');
        const p=this.view.padding,w=this.element.clientWidth,h=this.element.clientHeight;
        const area=viewFrame(w,h,{left:p?.left||0,right:p?.right||0,top:p?.top||0,bottom:p?.bottom||0});
        const shot=await this.view.takeScreenshot({format:'png',width,height,area});
        const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
        const bitmap=await createImageBitmap(shot.data);canvas.getContext('2d')!.drawImage(bitmap,0,0,width,height);bitmap.close();return canvas;
    }
    async refreshLiveSources(){
        this.clearGlacierHistory();this.imageTransition?.abort();
        for(const layer of this.imageLayers.values())layer.refresh?.();
        ++this.swissTicket;this.swissMatch=null;this.swissMatchLoading=false;this.swissMatcher=new SwissTimeMatcher();this.imageryNavigation.reset(this.swissMatcher);this.outlineCache.clear();
        for(const layer of [this.imagery,this.swiss,this.points,this.wgiLayer,this.hikingLayer,this.terrainLayer,this.map?.ground?.layers?.getItemAt(0)])layer?.refresh?.();

        if(this.ready)await this.updateViewImagery();
        this.announce();
    }
    private async applySwissMosaic(year:number){
        this.swissYear=year;
        const source={key:'swiss/'+year,urlTemplate:`https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissimage-product/default/${year}/3857/{level}/{col}/{row}.jpeg`,title:`SWISSIMAGE · mosaic ${year}`,year,copyright:'© swisstopo'};
        this.swiss=this.imageLayer(source);await this.showImage(this.swiss);
    }
    async setSwissImagery(year:number){
        this.imageryTargetYear=year;if(!this.ready||!this.glacier||this.glacier.country!=='CH'||this.mode!=='glacier')return;
        const ticket=++this.swissTicket,g=this.glacier;
        if(this.swissMatch?.targetYear===year&&this.swissMatchGlacierId===g.id){await this.applySwissMosaic(this.swissMatch.mosaicYear);this.swissMatchLoading=false;this.announce();return;}
        this.swissMatch=null;this.swissMatchLoading=true;this.swissMatchError=null;
        this.announce();
        try{const match=await this.swissMatcher.match(g.lon,g.lat,year);if(ticket!==this.swissTicket||this.glacier?.id!==g.id||this.mode!=='glacier')return;this.swissMatch=match;this.swissMatchError=match.metadataError??null;this.swissMatchGlacierId=g.id;await this.applySwissMosaic(match.mosaicYear);}
        catch(e){if(ticket===this.swissTicket)this.swissMatchError=String(e);}
        finally{if(ticket===this.swissTicket){this.swissMatchLoading=false;this.announce();}}
    }
    async updateViewImagery(){
        if(!this.ready||this.sequenceActive||!this.view?.center||this.view.stationary===false)return;
        const c=this.view.center,lon=Number(c.longitude),lat=Number(c.latitude),level=Math.max(0,Math.min(23,Math.floor(this.view.zoom??14)));
        if(!Number.isFinite(lon)||!Number.isFinite(lat))return;
        const pending=this.imageryNavigation.load(lon,lat,level,this.imageryTargetYear,this.waybackPin);this.announce();
        const state=await pending;if(this.sequenceActive)return;if(!state){this.announce();return;}
        if(state.product==='swiss'&&state.match){this.swissMatch=state.match;this.swissMatchLoading=false;this.swissMatchError=state.match.metadataError??null;await this.applySwissMosaic(state.match.mosaicYear);}
        else if(state.release)await this.applyWayback(state.release);
        else if(state.source){this.sentinelLayer=this.imageLayer(state.source);await this.showImage(this.sentinelLayer);}
        this.announce();
    }
    async chooseImagery(provider:ImageryProvider){
        this.cancelImageryPreload();this.imageTransition?.abort();this.imageryNavigation.choose(provider);this.waybackPin=null;
        if(this.ready)await this.updateViewImagery();
        this.announce();
    }
    private async applyWayback(release:WaybackRelease){
        this.waybackReleaseNum=release.releaseNum;
        this.waybackLayer=this.imageLayer({key:'wayback/'+release.releaseNum,urlTemplate:release.itemURL,title:`World Imagery Wayback · release ${release.date}`,year:release.year,copyright:'Esri, Maxar, Earthstar Geographics and the GIS User Community'});
        await this.showImage(this.waybackLayer);
    }
    private imageLayer(source:ImagerySource){
        let layer=this.imageLayers.get(source.key);
        if(!layer){
            const cache=this.imageCache,footprint=new Map<string,TileAddress>();
            const work={pending:0,received:0,changed:performance.now(),errors:new Set<string>()};
            layer=new this.modules.WebTileLayer({urlTemplate:source.urlTemplate,title:source.title,copyright:source.copyright,visible:false,...(source.maxLevel!==undefined?{tileInfo:webMercatorTiles(source.maxLevel)}:{}),...(source.key.startsWith('swiss/')?{fullExtent:swissImageExtent()}:{} )});
            const nativeTile=layer.fetchTile?.bind(layer);
            layer.fetchTile=async(level:number,row:number,col:number,options?:{signal?:AbortSignal})=>{
                // Flight-path tiles must not become part of every year's preload.
                if(this.view.stationary!==false){const tile={level,row,col},key=[level,row,col].join('/');footprint.delete(key);footprint.set(key,tile);while(footprint.size>512)footprint.delete(footprint.keys().next().value!);}
                const url=imageTileUrl(source.urlTemplate,{level,row,col});work.pending++;work.changed=performance.now();
                try{
                    // Ordinary navigation uses ArcGIS cancellation and LOD management.
                    // Only retain historical tiles in FIRN memory after playback.
                    const image=nativeTile&&!this.historyLocked&&!cache.isPrepared(url)
                        ?await nativeTile(level,row,col,options):await cache.load(url,options?.signal);
                    work.received++;work.errors.delete(url);return image;}
                catch(error:any){if(!options?.signal?.aborted&&error?.name!=='AbortError')work.errors.add(url);throw error;}
                finally{work.pending--;work.changed=performance.now();this.onStatus();}
            };
            this.imageLayers.set(source.key,layer);this.imageFootprints.set(layer,footprint);this.imageLoads.set(layer,work);this.map.layers.add(layer,0);this.trackImagery(layer);
        }
        // Keep only a few GPU layers; decoded tiles for other dates stay in the bounded cache.
        this.imageLayers.delete(source.key);this.imageLayers.set(source.key,layer);
        this.trimImageLayers(layer);return layer;
    }
    private trimImageLayers(keep?:any){
        for(const [key,old] of this.imageLayers){if(this.imageLayers.size<=3)break;if(old===this.displayedImage||old===keep||old===this.pendingImage||old===this.nextImage)continue;
            this.imageryViews.get(old)?.handle?.remove();this.imageryViews.delete(old);this.imageFootprints.delete(old);this.imageLoads.delete(old);this.imageLayers.delete(key);this.map.remove(old);old.destroy();}
    }
    private showImage(layer:any):Promise<void>{
        if(this.pendingImage===layer&&this.pendingImagePromise&&!this.imageTransition?.signal.aborted)return this.pendingImagePromise;
        const promise=this.transitionImage(layer);this.pendingImage=layer;this.pendingImagePromise=promise;
        void promise.finally(()=>{if(this.pendingImagePromise===promise){this.pendingImage=null;this.pendingImagePromise=null;}}).catch(()=>{});
        return promise;
    }
    private async transitionImage(layer:any){
        this.imageTransition?.abort();
        this.nextImageController?.abort();this.nextImageController=null;this.nextImage=null;
        const controller=new AbortController();this.imageTransition=controller;
        const visible=(document.querySelector('#layer-imagery') as HTMLInputElement)?.checked!==false;
        for(const other of this.imageLayers.values())if(other!==this.displayedImage&&other!==layer)other.visible=false;
        if(!visible){for(const other of this.imageLayers.values())other.visible=false;this.imageTransitioning=false;return;}
        if(this.displayedImage===layer){layer.visible=true;layer.opacity=1;this.imageTransitioning=false;return;}
        this.imageTransitioning=true;this.announce();
        // Load at full opacity underneath the old image, so the renderer gives it normal priority.
        const previous=this.displayedImage;
        this.map.reorder(layer,0);layer.opacity=1;layer.visible=true;
        if(previous){previous.visible=true;previous.opacity=1;this.map.reorder(previous,1);}else this.displayedImage=layer;
        try{
            const view=await abortable(this.view.whenLayerView(layer),controller.signal);
            await waitForFrame(()=>this.imageReady(layer,view),controller.signal,45000,this.historyLocked?16:80);
            if(previous)await fadeImagery(opacity=>{previous.opacity=1-opacity;},controller.signal,this.historyLocked?140:320);
            for(const other of this.imageLayers.values())if(other!==layer){other.visible=false;other.opacity=1;}
            this.displayedImage=layer;layer.opacity=1;
        }catch(error:any){if(this.imageTransition===controller){if(previous){previous.visible=true;previous.opacity=1;}if(layer!==this.displayedImage){layer.visible=false;layer.opacity=1;}}if(error.name!=='AbortError')throw error;}
        finally{if(this.imageTransition===controller){this.imageTransition=null;this.imageTransitioning=false;this.announce();}}
    }
    cancelImageryPreload(){this.preloadController?.abort();this.preloadController=null;if(!this.preparedTiles.has(this.preloadKey)){this.preloadKey='';this.preloadPromise=null;}this.imageryPreload.loading=false;}
    /** Warm one upcoming image on the GPU; the full history stays compressed in imageCache. */
    async preloadNextImage(epoch:ImageryEpoch,signal:AbortSignal){
        if(!this.ready||!this.historyLocked||(document.querySelector('#layer-imagery') as HTMLInputElement)?.checked===false)return;
        const sources=await abortable(this.imageryNavigation.sources([epoch]),signal);signal.throwIfAborted();
        if(!sources.length)return;
        const layer=this.imageLayer(sources[0]);if(layer===this.displayedImage||layer===this.pendingImage)return;
        this.nextImageController?.abort();const controller=new AbortController();this.nextImageController=controller;this.nextImage=layer;
        const cancel=()=>controller.abort();signal.addEventListener('abort',cancel,{once:true});
        this.map.reorder(layer,0);layer.opacity=1;layer.visible=true;
        try{const view=await abortable(this.view.whenLayerView(layer),controller.signal);await waitForFrame(()=>this.imageReady(layer,view),controller.signal,45000,16);}
        catch(error:any){if(layer!==this.displayedImage&&layer!==this.pendingImage)layer.visible=false;if(error.name!=='AbortError')throw error;}
        finally{signal.removeEventListener('abort',cancel);if(this.nextImageController===controller)this.nextImageController=null;}
    }
    async preloadImagery(epochs:ImageryEpoch[]=yearlyImagery(this.imageryNavigation.state?.epochs||[]),year=this.imageryTargetYear,signal?:AbortSignal){
        const nav=this.imageryNavigation.state,view=this.ready?this.view:null;
        if(!nav||!epochs.length||this.mode!=='glacier'||!view||(this.ready&&this.view.stationary===false)||(document.querySelector('#layer-imagery') as HTMLInputElement)?.checked===false)return;
        // Visible imagery always takes priority over background dates.
        if(this.imageryTilesLoading)return;
        const lon=Number(view.center?.longitude),lat=Number(view.center?.latitude),level=Math.floor(view.zoom??14);
        if(!Number.isFinite(lon)||!Number.isFinite(lat))return;
        const key=this.historyKey(epochs);if(this.preparedTiles.has(key))return;
        if(this.preloadKey===key&&this.preloadPromise){if(signal)await abortable(this.preloadPromise,signal,null);return;}
        this.cancelImageryPreload();const controller=new AbortController();this.preloadController=controller;this.preloadKey=key;
        const cancel=()=>controller.abort();signal?.addEventListener('abort',cancel,{once:true});
        this.preloadPromise=(async()=>{
            const sources=await abortable(this.imageryNavigation.sources(epochs),controller.signal);
            const footprint=[...(this.imageFootprints.get(this.displayedImage)?.values()||[])];
            const padding=this.ready?this.view?.padding:null;
            const area=viewFrame(this.element?.clientWidth||innerWidth,this.element?.clientHeight||innerHeight,{left:padding?.left||0,right:padding?.right||0,top:padding?.top||0,bottom:padding?.bottom||0});
            const tiles=imageryArea(footprint,lon,lat,level,area.width,area.height,this.ready);
            const plan=preloadPlan(sources,tiles,year);
            this.imageryPreload={loading:true,done:0,total:0,progress:0,failed:0,phase:'tiles'};this.onStatus();
            const progress=(done:number,total:number,failed:number)=>{
                if(this.preloadController!==controller)return;
                this.imageryPreload={loading:true,done,total,failed,progress:Math.floor(100*done/Math.max(1,total)),phase:'tiles'};this.onStatus();
            };
            const result=await warmImagery(this.imageCache,plan.sources,plan.tiles,controller.signal,progress,()=>this.imageryTilesLoading||!!this.nextImageController||this.ready&&this.view.stationary===false);
            if(!result.failed)this.preparedTiles.add(key);
        })().catch(error=>{controller.abort();if(this.preloadController===controller&&error.name!=='AbortError')this.imageryPreload.failed++;throw error;}).finally(()=>{
            signal?.removeEventListener('abort',cancel);if(this.preloadController===controller){this.imageryPreload.loading=false;this.onStatus();}
        });
        await this.preloadPromise;
    }
    async setTerrainMode(mode:TerrainMode){
        const ticket=++this.terrainTicket;this.terrainMode=mode;
        if(mode==='off'){if(this.terrainLayer)this.terrainLayer.visible=false;this.announce();return;}
        if(!this.ready){this.terrainMode='off';throw Error('Client-side terrain display requires WebGL2');}
        try{
            if(!this.terrainModules)this.terrainModules=window.$arcgis.import(['@arcgis/core/layers/ImageryTileLayer.js','@arcgis/core/layers/support/rasterFunctionUtils.js']).catch((e:any)=>{this.terrainModules=null;throw e;});
            const [ImageryTileLayer,utils]=await this.terrainModules!;if(ticket!==this.terrainTicket)return;
            const fn=terrainFunction(utils,mode,this.terrainAzimuth);
            if(!this.terrainLayer){this.terrainLayer=new ImageryTileLayer({url:TERRAIN_URL,title:'Client-side terrain reading',rasterFunction:fn,renderer:null,opacity:this.terrainOpacity});this.map.add(this.terrainLayer);}
            else{this.terrainLayer.renderer=null;this.terrainLayer.rasterFunction=fn;this.terrainLayer.visible=true;}
            this.terrainLayer.title=`Terrain ${mode} · client-side · multi-date elevation`;await this.terrainLayer.load();
        }catch(e){if(ticket===this.terrainTicket){this.terrainMode='off';if(this.terrainLayer)this.terrainLayer.visible=false;this.announce();}throw e;}
        if(ticket===this.terrainTicket)this.announce();
    }
    setTerrainOpacity(value:number){this.terrainOpacity=Math.max(0,Math.min(1,value));if(this.terrainLayer)this.terrainLayer.opacity=this.terrainOpacity;}
    iceBodyEnabled=false;iceBodyLoading=false;iceBodyProgress=0;iceBodyId:number|null=null;iceBodyInfo:any=null;iceLayer:any=null;predictionLayer:any=null;predictionMeta:any=null;graticule:any=null;private bodyTicket=0;private swissYear:number|null=null;
    onImagery:(context:any)=>void=()=>{};
    exportableLayers(){
        const cached=new Set(this.imageLayers.values());
        return[...(this.map?.basemap?.baseLayers?.toArray?.()||[]),...(this.map?.layers?.toArray?.()||[])].filter(layer=>layer.id!=='firn-ice-comparison'&&(!cached.has(layer)||layer===this.displayedImage));
    }
    getImageryContext(){

        const n=this.imageryNavigation.state,c=this.view?.center,on=(document.querySelector('#layer-imagery') as HTMLInputElement)?.checked!==false;
        return{product:!on?'none':n?.product||(this.imagery?.visible?'world':'none'),year:n?.source?.year??n?.match?.mosaicYear??n?.release?.year??null,lon:c?.longitude??n?.lon??this.glacier?.lon??8.4,lat:c?.latitude??n?.lat??this.glacier?.lat??46.62,level:Math.floor(this.view?.zoom??n?.level??14),status:this.imageryNavigation.loading?'Matching imagery dates':this.imageryTilesLoading?'Loading imagery; keeping the previous image visible':'Imagery ready'+(n?.warning?' · '+n.warning:''),temporalMatch:n?.match,release:n?.release,source:n?.source,tilesLoading:this.imageryTilesLoading,matchLoading:this.imageryNavigation.loading,matchError:this.imageryNavigation.error,targetYear:this.imageryTargetYear};
    }

    announce(){if(this.iceBodyEnabled)this.applyIceBodyContext();this.onStatus();this.onImagery(this.getImageryContext());}
    getLayerEntries(){if(!this.ready)return[];const rows:any[]=[];const add=(layer:any,title:string,source:string,detail:string)=>{if(layer&&layer.visible!==false&&layer.opacity!==0)rows.push({title,source,detail,status:this.ready?(layer?.loadStatus==='failed'?'Error':layer?.loadStatus==='loaded'?'Ready':'Loading'):'Configured'});};
      if(this.waybackLayer?.visible&&this.imageryNavigation.state?.release)add(this.waybackLayer,'World Imagery Wayback',WAYBACK_INFO,`Release ${this.imageryNavigation.state.release.date}; capture dates from source metadata`);
      add(this.imagery,'Esri World Imagery','https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer','Composite imagery · inspect acquisition footprints');
      if(this.sentinelLayer?.visible)add(this.sentinelLayer,'Sentinel-2 annual mosaic',SENTINEL_INFO,this.imageryNavigation.state?.warning||'EOX cloudless composite · 10 m');
      if(this.swiss?.visible)add(this.swiss,'SWISSIMAGE','https://www.swisstopo.admin.ch/en/orthoimage-swissimage-10',this.swissMatch?.flightYear?`Flight ${this.swissMatch.flightYear} · ${this.swissMatch.deltaYears!>0?'+':''}${this.swissMatch.deltaYears}y from ${this.swissMatch.targetYear} · mosaic ${this.swissYear}`:`Mosaic ${this.swissYear} · ${this.swissMatchLoading?'matching flight year…':'capture date unverified'}`);
      add(this.map?.ground?.layers?.getItemAt(0),'World Terrain 3D','https://elevation3d.arcgis.com/arcgis/rest/services/WorldElevation3D/Terrain3D/ImageServer','Contextual elevation · multiple dates');
      add(this.points,'WGMS monitoring locations','https://wgms.ch/data-exploration/','Live service · observations use FoG'+FOG_VERSION);
      if(this.selected?.visible&&this.selected.graphics.length)add(this.selected,'Selected glacier location',FOG_DOI,`FoG catalogue coordinates · WGMS ${this.glacier?.id}`);
      if(this.terrainLayer?.visible)add(this.terrainLayer,`Terrain ${this.terrainMode} · client-side`,TERRAIN_URL,'Multi-date DEM · visible tile resolution · not historical ice');
      if(this.teachingLayer?.visible&&this.teachingMeta)rows.push({title:'Gries ice dynamics',source:'/dynamics/gries-provenance.json',detail:`${this.teachingMeta.year} source balance · 2017 bed/thickness · valley edition2019 + Copernicus gaps · ${this.teachingMeta.years.toFixed(1)} model years · ${this.teachingMeta.resolution}m flow grid`,status:'Ready'});
      if(this.massLayer?.visible)add(this.massLayer,'Observed annual balance',FOG_DOI,'Latest published year differs by glacier · m w.e.');
      if(this.stakes?.visible&&this.stakes.graphics.length)add(this.stakes,'WGMS point balances',FOG_DOI,`Geolocated source points · ${this.selectedYear}`);
      if(this.thicknessPoints?.visible&&this.thicknessPoints.graphics.length)add(this.thicknessPoints,'GlaThiDa measured points','https://doi.org/10.5904/wgms-glathida-2020-10','Individual survey measurements · metres');
      if(this.outline?.visible&&this.outline.graphics.length)add(this.outline,'GLIMS boundary','https://doi.org/10.7265/N5V98602',this.outlineDate||'Source date unavailable');
      if(this.iceBodyEnabled&&this.iceBodyInfo&&this.iceLayer?.visible)rows.push({title:'Glacier reference geometry',source:'https://doi.org/10.3929/ethz-b-000434697',detail:`Native10m · ${this.iceBodyInfo.name} · surface / bed / closed walls`,status:this.iceBodyLoading?'Loading':'Ready'});
      if(this.predictionLayer?.visible&&this.predictionMeta)rows.push({title:'GLAMOS future footprint',source:'https://doi.glamos.ch/scenarios/',detail:`${this.predictionMeta.scenario} · ${this.predictionMeta.sourceYear||this.predictionMeta.year} · modelled planimetric extent`,status:'Ready'});
      if(this.thicknessLayer?.visible)add(this.thicknessLayer,'GlaThiDa surveys','https://doi.org/10.5904/wgms-glathida-2020-10','Measured survey locations · independent survey IDs');
      if(this.hikingLayer?.visible)add(this.hikingLayer,'Swiss hiking trails',HIKING_SOURCE,'Current network · swisstopo · independent of selected year');
      if(this.wgiLayer?.visible)add(this.wgiLayer,'World Glacier Inventory','https://nsidc.org/data/g01130/versions/1','Historical inventory · separate epochs');return rows;
    }
    async toggleWgi(on:boolean){if(!this.ready)return;if(on&&!this.wgiLayer){const WMS=await window.$arcgis.import('@arcgis/core/layers/WMSLayer.js');this.wgiLayer=new WMS({url:'https://www.glims.org/geoserver/GLIMS/wms',title:'Historical WGI inventory',sublayers:[{name:'WGI_points'}],visible:true,opacity:.8});this.map.add(this.wgiLayer);}if(this.wgiLayer)this.wgiLayer.visible=on;this.announce();}
    async toggleHiking(on:boolean){
        this.hikingError=null;

        if(!this.ready){this.announce();return;}
        if(on&&!this.hikingLayer){this.hikingLayer=new this.modules.WMTSLayer(hikingLayerProperties(this.view.spatialReference?.wkid));this.map.add(this.hikingLayer);}
        if(!this.hikingLayer)return;
        this.hikingLayer.visible=on;
        if(on){this.hikingLoading=true;this.announce();try{await this.hikingLayer.load();await this.view.whenLayerView(this.hikingLayer);this.map.reorder(this.hikingLayer,this.map.layers.length-1);}catch(error:any){this.hikingError=error.message||String(error);throw error;}finally{this.hikingLoading=false;this.announce();}}
        this.announce();
    }
    iceBodyContextOpacity=.2;
    private bodyBackground=new Map<any,number>();
    private bodyGround:{opacity:number;constraint:{type:string}}|null=null;
    private applyIceBodyContext(){
      if(!this.ready||!this.iceBodyEnabled)return;
      const ground=this.map.ground;
      this.bodyGround??={opacity:ground.opacity??1,constraint:{type:ground.navigationConstraint?.type??'stay-above'}};
      if(ground.opacity!==this.iceBodyContextOpacity)ground.opacity=this.iceBodyContextOpacity;
      if(ground.navigationConstraint?.type!=='none')ground.navigationConstraint={type:'none'};
      const operational=this.map.allLayers?.toArray?.()??this.map.layers?.toArray?.()??[this.points,this.outline,this.selected,this.stakes,this.meshLayer,this.terrainLayer,this.teachingLayer,this.predictionLayer,this.wgiLayer,this.thicknessLayer];
      const layers=new Set([...operational,...(this.map.basemap?.baseLayers?.toArray?.()??[]),this.imagery,this.swiss,this.waybackLayer]);
      for(const layer of layers){
        if(!layer||layer===this.iceLayer||layer.type==='elevation'||layer.destroyed)continue;
        if(!this.bodyBackground.has(layer))this.bodyBackground.set(layer,layer.opacity??1);
        const opacity=this.bodyBackground.get(layer)!*this.iceBodyContextOpacity;if(layer.opacity!==opacity)layer.opacity=opacity;
      }
      if(this.iceLayer&&this.iceLayer.opacity!==1)this.iceLayer.opacity=1;
    }
    private restoreIceBodyContext(){
      for(const [layer,opacity]of this.bodyBackground)if(!layer.destroyed)layer.opacity=opacity;
      this.bodyBackground.clear();
      if(this.bodyGround&&this.map?.ground){this.map.ground.opacity=this.bodyGround.opacity;this.map.ground.navigationConstraint=this.bodyGround.constraint;}
      this.bodyGround=null;
    }
    setGroundOpacity(value:number){this.iceBodyContextOpacity=Math.max(0,Math.min(1,value));if(this.iceBodyEnabled)this.applyIceBodyContext();else if(this.ready)this.map.ground.opacity=this.iceBodyContextOpacity;}
    async setIceBody(info:any,enabled:boolean,opacity=.2,progress:()=>void=()=>{}){
      const ticket=++this.bodyTicket;this.iceBodyEnabled=enabled;this.iceBodyInfo=info;if(!this.ready)return;
      if(this.iceLayer)this.iceLayer.visible=enabled;
      if(!enabled){this.restoreIceBodyContext();this.iceBodyLoading=false;this.announce();return;}
      this.iceBodyContextOpacity=Math.max(0,Math.min(1,opacity));this.applyIceBodyContext();
      if(this.iceBodyId===info.wgmsId&&this.iceBodyProgress===100&&this.iceLayer?.graphics.length){await this.focusIceBody(info);this.announce();return;}
      if(!this.modules.Mesh)this.modules.Mesh=await window.$arcgis.import('@arcgis/core/geometry/Mesh.js');
      if(ticket!==this.bodyTicket)return;
      if(!this.iceLayer){this.iceLayer=new this.modules.GraphicsLayer({title:'Reference glacier ice body · surface, bed and closed sides',elevationInfo:{mode:'absolute-height'}});this.map.add(this.iceLayer);}
      this.iceLayer.removeAll();this.iceBodyId=info.wgmsId;this.iceBodyLoading=true;this.iceBodyProgress=0;progress();this.announce();
      await this.focusIceBody(info);if(ticket!==this.bodyTicket)return;let completed=0;const queue=[...info.chunks];const colors:any={top:[220,239,244,1],bed:[78,89,105,1],sides:[88,160,190,1]};
      const consume=async()=>{while(queue.length&&ticket===this.bodyTicket){const chunk=queue.shift()!;const data=await fetchData(chunk.url);if(ticket!==this.bodyTicket)return;const mesh=new this.modules.Mesh({spatialReference:data.spatialReference,vertexSpace:{type:'georeferenced'},vertexAttributes:{position:data.positions instanceof Float64Array?data.positions:new Float64Array(data.positions)},components:data.components.map((part:any)=>({faces:part.faces instanceof Uint32Array?part.faces:new Uint32Array(part.faces),material:{color:colors[part.kind]||colors.sides,doubleSided:true}}))});this.iceLayer.add(new this.modules.Graphic({geometry:mesh,symbol:{type:'mesh-3d',symbolLayers:[{type:'fill'}]}}));completed++;this.iceBodyProgress=Math.round(completed/info.chunks.length*100);progress();}};
      try{await Promise.all([consume(),consume()]);}catch(e){if(ticket===this.bodyTicket){++this.bodyTicket;this.iceLayer.removeAll();this.iceBodyEnabled=false;this.iceBodyLoading=false;this.iceBodyId=null;this.restoreIceBodyContext();this.announce();progress();}throw e;}finally{if(ticket===this.bodyTicket){this.iceBodyLoading=false;this.announce();progress();}}
    }
    async focusIceBody(info:any){if(!this.ready)return;const bounds=info.boundsWgs84;const centre=info.focus||[(bounds[0]+bounds[2])/2,(bounds[1]+bounds[3])/2];const span=Math.max((bounds[3]-bounds[1])*111000,(bounds[2]-bounds[0])*76000);const target=new this.modules.Point({longitude:centre[0],latitude:centre[1],z:(Math.min(...info.elevationRange)+Math.max(...info.elevationRange))/2,spatialReference:{wkid:4326}});await this.safeGoTo({target,scale:Math.max(12000,span*7),heading:25,tilt:72});}
    async setProjection(features:any[],meta:any){if(!this.ready){this.predictionMeta=meta;this.announce();return;}if(!this.predictionLayer){this.predictionLayer=new this.modules.GraphicsLayer({title:'GLAMOS projected glacier footprints',elevationInfo:{mode:'on-the-ground'}});this.map.add(this.predictionLayer);}const previousScope=this.predictionMeta?.scope;this.predictionLayer.removeAll();this.predictionMeta=meta;if(meta.scope==='national'&&previousScope!=='national')void this.safeGoTo({position:{longitude:8.3,latitude:45.9,z:255000},heading:0,tilt:25});this.predictionLayer.visible=true;this.outline.visible=false;if(this.iceLayer)this.iceLayer.visible=false;this.map.ground.opacity=1;
      for(const f of features){const geom=f.geometry||f;const polygons=geom.type==='MultiPolygon'?geom.coordinates:[geom.coordinates];for(const rings of polygons){if(!rings?.length)continue;const area=(ring:any[])=>ring.reduce((sum,p,i)=>{const q=ring[(i+1)%ring.length];return sum+p[0]*q[1]-q[0]*p[1]},0);const outerSign=Math.sign(area(rings.reduce((a:any[],b:any[])=>Math.abs(area(a))>Math.abs(area(b))?a:b)));const oriented=rings.map((r:any[])=>{const outer=Math.sign(area(r))===outerSign;return (outer?area(r)>0:area(r)<0)?[...r].reverse():r;});this.predictionLayer.add(new this.modules.Graphic({geometry:{type:'polygon',rings:oriented,spatialReference:{wkid:4326}},attributes:f.properties,symbol:{type:'simple-fill',color:({SSP126:[85,169,139,.55],SSP245:[192,162,80,.55],SSP370:[204,135,98,.55],SSP585:[189,105,114,.55]} as any)[meta.scenario]||[98,189,213,.55],outline:{color:'#edfaff',width:.65}}}));}}
      this.announce();
    }
    clearProjection(){if(this.predictionLayer)this.predictionLayer.visible=false;if(this.outline)this.outline.visible=(document.querySelector('#layer-outline') as HTMLInputElement)?.checked!==false;if(this.iceLayer)this.iceLayer.visible=this.iceBodyEnabled;if(this.map?.ground){if(this.iceBodyEnabled)this.setGroundOpacity(this.iceBodyContextOpacity);else this.map.ground.opacity=1;}this.announce();}
    setVisibility(name:string,on:boolean){
        if(!this.ready){this.announce();return;}
        const target=name==='points'?this.points:name==='outline'?this.outline:this.imagery;if(target)target.visible=on;
        if(name==='points'&&this.stakes)this.stakes.visible=on;
        if(name==='imagery'){
            this.imageTransition?.abort();if(!on)this.cancelImageryPreload();
            for(const layer of this.imageLayers.values())layer.visible=on&&layer===this.displayedImage;
            if(on)void this.updateViewImagery().catch(console.warn);
        }
        this.announce();
    }
    cameraHash() { if (!this.ready)
        return ''; const c = this.view.camera; return [c.position.longitude, c.position.latitude, c.position.z, c.heading, c.tilt,c.fov].map((n: number, i: number) => n.toFixed(i < 2 ? 7 : 2)).join(','); }
    restoreCamera(s: string) { const a = s.split(',').map(Number); if ((a.length === 5||a.length === 6) && a.every(Number.isFinite))
        this.safeGoTo({ position: { longitude: a[0], latitude: a[1], z: a[2] }, heading: a[3], tilt: a[4],...(a[5]>1&&a[5]<170?{fov:a[5]}:{}) }, { animate:false }); }
}
