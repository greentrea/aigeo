import {LoadingProgress,remainingTime} from '../src/loading-progress';
import test from 'node:test';
import assert from 'node:assert/strict';
import {ImageryTileCache,imageryWindow,imageryCoverage,imageryArea,preloadPlan,warmImagery,fadeImagery,swissTileCovered,swissImageExtent} from '../src/imagery-frames';
import {rangeHistory,remainingHistory,HistoryPlayer,yearlyImagery} from '../src/history-playback';
import {hikingLayerProperties,hikingTileUrl} from '../src/hiking-trails';
import {ImageryNavigation} from '../src/imagery-navigation';
import {WaybackCatalogue} from '../src/wayback';
import {SceneController} from '../src/scene';
import {SentinelCatalogue} from '../src/sentinel';
import {geoLibreProject,qgisProject,graphicsGeoJSON,serviceUrl,type SceneSnapshot} from '../src/project-export';
import {saveArcGISScene} from '../src/scene-sharing';
import {unzipSync,strFromU8} from 'fflate';

test('imagery playback follows imagery dates while holding the previous real measurement',()=>{
 const frames=rangeHistory([1885,2016,2017,2019,2025],[{year:2016,date:'2016'},{year:2019,date:'2019'},{year:2023,date:'2023'}],[],'imagery');
 assert.deepEqual(frames.map(f=>f.year),[2016,2019,2023]);
 assert.deepEqual(frames.map(f=>f.recordYear),[2016,2019,2019]);
 assert.deepEqual(remainingHistory(frames,2023),frames);
 assert.deepEqual(rangeHistory([2016,2018],[{year:2016,date:'2016'}],[],'records').map(f=>f.year),[2016,2018]);
});
test('yearly history does not stall on dozens of Wayback releases from the same year',()=>{
 const images=yearlyImagery([{year:2020,date:'2020-12-01',releaseNum:3},{year:2020,date:'2020-01-01',releaseNum:1},{year:2021,date:'2021-08-01',releaseNum:4}]);
 assert.deepEqual(images.map(image=>image.releaseNum),[3,4]);assert.deepEqual(rangeHistory([],images,[],'imagery').map(frame=>frame.year),[2020,2021]);
});
test('the decoded cache deduplicates loads, evicts old dates and retries failures',async()=>{
 let calls=0;const cache=new ImageryTileCache(2,async url=>{calls++;if(url==='bad')throw Error('offline');return {src:url} as HTMLImageElement;});
 await Promise.all([cache.load('a'),cache.load('a')]);assert.equal(calls,1);
 await cache.load('b');await cache.load('a');await cache.load('c');assert.equal(cache.size,2);assert.equal(cache.has('b'),false);
 await assert.rejects(cache.load('bad'));assert.equal(cache.has('bad'),false);await assert.rejects(cache.load('bad'));assert.equal(calls,5);
 cache.clear();assert.equal(cache.size,0);
});
test('preloading covers the complete view and every year, deduplicating mosaics across the dateline',()=>{
 const tiles=imageryWindow(179.99,46,13,1400,900);assert(tiles.length>24);assert(tiles.every(t=>t.col>=0&&t.col<2**13));
 const sources=Array.from({length:40},(_,i)=>({key:String(i),urlTemplate:'https://example.test/{level}/{col}/{row}',title:'image',year:1980+i,copyright:'test'}));
 const plan=preloadPlan([...sources,sources[0]],tiles,2010);assert.equal(plan.sources.length,40);assert.equal(plan.sources[0].year,2010);const coverage=imageryCoverage(tiles,true);assert(coverage.length>=tiles.length);assert(coverage.some(tile=>tile.level===0));
});
test('all prepared years survive decoded-cache eviction without another download',async()=>{
 let downloads=0,decoded=0;
 const cache=new ImageryTileCache(2,async(url,blob)=>{assert(blob instanceof Blob);decoded++;return{src:url} as HTMLImageElement;},async url=>{downloads++;return new Blob([url]);});
 const sources=Array.from({length:12},(_,i)=>({key:String(i),urlTemplate:`https://example.test/${2000+i}/{level}/{col}/{row}`,title:'image',year:2000+i,copyright:'test'}));
 const tiles=imageryWindow(8,46,13,1400,900),result=await warmImagery(cache,sources,tiles,new AbortController().signal);
 assert.equal(result.failed,0);assert.equal(result.total,sources.length*tiles.length);assert(result.total>256);assert.equal(downloads,result.total);assert.equal(cache.size,0);
 const urls=sources.slice(0,3).map(source=>source.urlTemplate.replace('{level}','13').replace('{col}',String(tiles[0].col)).replace('{row}',String(tiles[0].row)));
 for(const url of [...urls,urls[0]])await cache.load(url);
 assert.equal(decoded,4);assert.equal(cache.size,2);assert.equal(downloads,result.total);assert(cache.preparedBlob(urls[0]));
 await warmImagery(cache,sources,tiles,new AbortController().signal);assert.equal(downloads,result.total);await warmImagery(cache,[{...sources[0],key:'other',urlTemplate:'https://example.test/other/{level}/{col}/{row}'}],[tiles[0]],new AbortController().signal);assert(cache.preparedBlob(urls[1]));cache.clear();assert.equal(cache.preparedBlob(urls[0]),undefined);
});
test('background caching covers all years and reports missing tiles without blocking playback',async()=>{
 const originalDocument=globalThis.document;globalThis.document={querySelector:()=>({checked:true})} as any;
 try{
  const scene:any=new SceneController(),years=Array.from({length:9},(_,i)=>({year:2016+i,date:String(2016+i)})),seen=new Set<string>();let release!:()=>void;
  const gate=new Promise<void>(resolve=>release=resolve);
  scene.ready=true;scene.glacier={id:473};scene.view={center:{longitude:8.4,latitude:46.62},zoom:13,stationary:true};scene.element={clientWidth:1400,clientHeight:900};
  scene.imageryNavigation.state={product:'sentinel',epochs:years};scene.imageryNavigation.sources=async()=>years.map(epoch=>({key:String(epoch.year),urlTemplate:`https://example.test/${epoch.year}/{level}/{col}/{row}`,year:epoch.year}));
  scene.imageCache=new ImageryTileCache(2,undefined,async(url:string)=>{seen.add(url.split('/')[3]);if(url.includes('/2024/'))await gate;return new Blob([url]);});
  let finished=false;const preparing=scene.preloadImagery().then(()=>finished=true);await new Promise(r=>setTimeout(r,80));assert.equal(finished,false);release();await preparing;
  assert.equal(seen.size,9);assert.equal(scene.imageryPreload.progress,100);assert(scene.imageryPreload.total>256);
  scene.clearGlacierHistory();scene.imageCache=new ImageryTileCache(2,undefined,async()=>{throw Error('offline');});
  await scene.preloadImagery();assert(scene.imageryPreload.failed>0);assert.equal(scene.isHistoryPrepared(),false);
 }finally{globalThis.document=originalDocument;}
});
test('preloading stops scheduling requests when selection changes',async()=>{
 let started=0,active=0,maxActive=0;const controller=new AbortController();
 const cache=new ImageryTileCache(32,undefined,async url=>{started++;maxActive=Math.max(maxActive,++active);await new Promise(r=>setTimeout(r,5));--active;return new Blob([url]);});
 const sources=[{key:'one',urlTemplate:'/{level}/{col}/{row}',title:'one',year:2020,copyright:'test'}];
 await assert.rejects(warmImagery(cache,sources,imageryWindow(8,46,13,1200,900),controller.signal,done=>{if(done)controller.abort();}),{name:'AbortError'});
 assert(maxActive<=4);assert(started<=4);
});
test('background caching yields to current imagery before scheduling more requests',async()=>{
 let busy=true,downloads=0;const controller=new AbortController();
 const cache=new ImageryTileCache(2,undefined,async url=>{downloads++;return new Blob([url]);});
 const pending=warmImagery(cache,[{key:'one',urlTemplate:'/{level}/{col}/{row}',title:'one',year:2020,copyright:'test'}],[{level:13,col:4287,row:2894}],controller.signal,()=>{},()=>busy);
 await new Promise(resolve=>setTimeout(resolve,30));assert.equal(downloads,0);busy=false;await pending;assert.equal(downloads,1);
});
test('a busy imagery service stops the background queue instead of flooding it',async()=>{
 let downloads=0;const cache=new ImageryTileCache(2,undefined,async()=>{downloads++;throw Error('Imagery service returned 429.');});
 await assert.rejects(warmImagery(cache,[{key:'one',urlTemplate:'/{level}/{col}/{row}',title:'one',year:2020,copyright:'test'}],imageryWindow(8,46,13,1400,900),new AbortController().signal),/429/);
 assert(downloads<=4);
});
test('glacier preloading excludes distant camera-flight tiles but retains local detail',()=>{
 const window=imageryWindow(8.4,46.6,13,800,600),tile=window[0],local={level:15,row:tile.row*4,col:tile.col*4},distant={level:15,row:tile.row*4+100,col:tile.col*4+100};
 const area=imageryArea([local,distant],8.4,46.6,13,800,600,true);
 assert(area.some(t=>t.level===local.level&&t.row===local.row&&t.col===local.col));
 assert(!area.some(t=>t.level===distant.level&&t.row===distant.row&&t.col===distant.col));
 assert(area.some(t=>t.level===0));
});
test('WMTS hiking trails select the published grid for either supported scene projection',()=>{
 assert.equal(hikingLayerProperties(4326).activeLayer.tileMatrixSetId,'4326_17');
 assert.equal(hikingLayerProperties(102100).activeLayer.tileMatrixSetId,'3857_18');
 assert.equal(hikingLayerProperties().serviceMode,'RESTful');
 assert(hikingTileUrl(13,4287,2894)?.endsWith('/13/4287/2894.png'));assert.equal(hikingTileUrl(13,0,0),null);
});
test('Swiss imagery is limited to Swiss coverage in the layer coordinate system',()=>{
 assert.equal(swissTileCovered(6,33,21),false);assert.equal(swissTileCovered(13,4279,2899),true);
 const extent=swissImageExtent();assert.equal(extent.spatialReference.wkid,3857);assert(extent.xmin>500000&&extent.ymin>5000000);
});
test('preparing dates does not mutate the displayed imagery navigation state',async()=>{
 const swiss:any={history:async()=>({years:[2016,2023],basis:'flight',sourceUrl:'source'}),match:async(_lon:number,_lat:number,year:number)=>({mosaicYear:year,targetYear:year})};
 const nav=new ImageryNavigation(swiss);await nav.load(8.4,46.6,13,2023);const displayed=nav.state;
 const sources=await nav.sources();assert.equal(nav.state,displayed);assert.equal(nav.state?.targetYear,2023);assert.deepEqual(sources.map(s=>s.key),['swiss/2016','swiss/2023']);
});
test('Wayback preparation preserves a specific release and never invokes Swiss matching overseas',async()=>{
 const config=Object.fromEntries([[1,'2016-05-01'],[2,'2016-09-01'],[3,'2023-06-01']].map(([id,date])=>[id,{itemTitle:`World Imagery (${date})`,itemURL:`https://wayback.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/${id}/{level}/{row}/{col}`,metadataLayerUrl:'https://metadata.maptiles.arcgis.com/arcgis/rest/services/World_Imagery_Metadata/MapServer',itemID:'test',layerIdentifier:String(id)}]));
 const nav=new ImageryNavigation({history:()=>{throw Error('Swiss lookup should not run');}} as any,new WaybackCatalogue(async()=>config));
 await nav.load(-125,50,13,2016,1);const displayed=nav.state;
 const sources=await nav.sources([{year:2016,date:'2016-05-01',releaseNum:1},{year:2016,date:'2016-09-01',releaseNum:2}]);
 assert.deepEqual(sources.map(source=>source.key),['wayback/1','wayback/2']);assert.equal(nav.state,displayed);assert.equal(nav.state?.release?.releaseNum,1);
});
test('stopping a history player cancels its pending frame and prevents further dates',async()=>{
 const player=new HistoryPlayer(),frames=rangeHistory([2016,2019,2023],[],[],'records'),applied:number[]=[];
 await assert.rejects(player.play(frames,async(frame,signal)=>{applied.push(frame.year);player.stop();signal.throwIfAborted();},0,()=>{}),{name:'AbortError'});
 assert.deepEqual(applied,[2016]);assert.equal(player.playing,false);
});
test('a cancelled crossfade never commits full opacity',async()=>{
 const controller=new AbortController(),values:number[]=[];controller.abort();
 await assert.rejects(fadeImagery(value=>values.push(value),controller.signal,0),{name:'AbortError'});assert.deepEqual(values,[]);
});
test('scene transitions retain the old image, share duplicate requests and bound GPU layers',async()=>{
 const originalDocument=globalThis.document,originalMatchMedia=globalThis.matchMedia;
 globalThis.document={querySelector:()=>({checked:true})} as any;
 globalThis.matchMedia=(()=>({matches:true})) as any;
 try{
  const scene:any=new SceneController(),layers:any[]=[],views=new Map<any,any>();
  class Layer{visible=false;opacity=1;constructor(options:any){Object.assign(this,options);}destroy(){}}
  scene.ready=true;scene.modules={WebTileLayer:Layer,reactiveUtils:{watch:()=>({remove(){}})}};
  scene.map={layers:{add:(layer:any,index:number)=>layers.splice(index,0,layer),indexOf:(layer:any)=>layers.indexOf(layer)},remove:(layer:any)=>layers.splice(layers.indexOf(layer),1),reorder:(layer:any,index:number)=>{layers.splice(layers.indexOf(layer),1);layers.splice(index,0,layer);}};
  scene.view={whenLayerView:async(layer:any)=>{if(!views.has(layer))views.set(layer,{updating:false,suspended:false});return views.get(layer);}};
  await scene.applySwissMosaic(2016);const old=scene.swiss;
  const source={key:'swiss/2023',urlTemplate:'https://example.test/{level}/{col}/{row}',title:'SWISSIMAGE 2023',year:2023,copyright:'test'};
  const next=scene.imageLayer(source);views.set(next,{updating:true,suspended:false});
  const pending=scene.showImage(next);assert.equal(scene.showImage(next),pending);assert.equal(old.visible,true);assert.equal(old.opacity,1);assert.equal(next.opacity,1);assert(layers.indexOf(next)<layers.indexOf(old));
  views.get(next).updating=false;await pending;assert.equal(old.visible,false);assert.equal(next.visible,true);assert.equal(next.opacity,1);
  for(let year=2017;year<2022;year++)await scene.applySwissMosaic(year);
  assert(scene.imageLayers.size<=4);assert.equal(layers.filter(layer=>layer.visible).length,1);assert.equal(scene.displayedImage.title,'SWISSIMAGE · mosaic 2021');
 }finally{globalThis.document=originalDocument;globalThis.matchMedia=originalMatchMedia;}
});
test('a completed image can display while other draped services keep the renderer updating',async()=>{
 const originalDocument=globalThis.document,originalMatchMedia=globalThis.matchMedia;globalThis.document={querySelector:()=>({checked:true})} as any;globalThis.matchMedia=(()=>({matches:true})) as any;
 try{
  const scene:any=new SceneController(),layers:any[]=[],view={updating:true,suspended:false};let release!:(image:any)=>void;
  class Layer{visible=false;opacity=1;constructor(options:any){Object.assign(this,options);}destroy(){}}
  scene.ready=true;scene.modules={WebTileLayer:Layer,reactiveUtils:{watch:()=>({remove(){}})}};
  scene.map={layers:{add:(layer:any,index:number)=>layers.splice(index,0,layer)},reorder:(layer:any,index:number)=>{layers.splice(layers.indexOf(layer),1);layers.splice(index,0,layer);}};
  scene.view={whenLayerView:async()=>view};scene.displayedImage={visible:true,opacity:1};const previous=scene.displayedImage;
  scene.imageCache=new ImageryTileCache(2,()=>new Promise(resolve=>release=resolve));
  const layer=scene.imageLayer({key:'test',urlTemplate:'https://example.test/{level}/{col}/{row}',title:'test'});
  const cancelled=new AbortController(),reason={name:'abort',message:'SDK cancelled a tile'};cancelled.abort(reason);
  await assert.rejects(layer.fetchTile(13,2894,4288,{signal:cancelled.signal}),error=>error===reason);assert.equal(scene.imageLoads.get(layer).errors.size,0);
  const tile=layer.fetchTile(13,2894,4287),display=scene.showImage(layer);assert.equal(scene.imageReady(layer,view),false);assert.equal(previous.visible,true);
  release({src:'tile'});await tile;await display;assert.equal(scene.displayedImage,layer);assert.equal(previous.opacity,0);assert.equal(view.updating,true);assert.equal(scene.imageryTilesLoading,false);
 }finally{globalThis.document=originalDocument;globalThis.matchMedia=originalMatchMedia;}
});
test('17-year 3D playback and replay keep at most three GPU layers and retain tile downloads',async()=>{
 const originalDocument=globalThis.document,originalMatchMedia=globalThis.matchMedia;globalThis.document={querySelector:()=>({checked:true})} as any;globalThis.matchMedia=(()=>({matches:true})) as any;
 try{
  const scene:any=new SceneController(),layers:any[]=[],years=Array.from({length:17},(_,i)=>({year:2009+i,date:String(2009+i)}));let destroyed=0,downloads=0;
  class Layer{visible=false;opacity=1;constructor(options:any){Object.assign(this,options);}destroy(){destroyed++;}}
  scene.ready=true;scene.modules={WebTileLayer:Layer,reactiveUtils:{watch:()=>({remove(){}})}};
  scene.map={layers:{add:(layer:any,index:number)=>layers.splice(index,0,layer),indexOf:(layer:any)=>layers.indexOf(layer)},remove:(layer:any)=>layers.splice(layers.indexOf(layer),1),reorder:(layer:any,index:number)=>{layers.splice(layers.indexOf(layer),1);layers.splice(index,0,layer);}};
  scene.glacier={id:473};scene.element={clientWidth:900,clientHeight:700};scene.view={center:{longitude:8.4,latitude:46.6},zoom:13,stationary:true,whenLayerView:async()=>({updating:false,suspended:false})};
  scene.imageCache=new ImageryTileCache(2,async(url:string,blob:Blob)=>{assert(blob);return{src:url};},async(url:string)=>{downloads++;return new Blob([url]);});
  scene.imageryNavigation.state={product:'swiss',epochs:years};scene.imageryNavigation.sources=async(epochs=years)=>epochs.map((epoch:any)=>({key:'swiss/'+epoch.year,urlTemplate:'https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissimage-product/default/'+epoch.year+'/3857/{level}/{col}/{row}.jpeg',year:epoch.year,title:'SWISSIMAGE · mosaic '+epoch.year}));
  await scene.preloadImagery();const originalDownloads=downloads;assert(scene.isHistoryPrepared());assert.equal(scene.imageLayers.size,0);
  for(let replay=0;replay<2;replay++){
   scene.cameraLock={remove(){}};
   for(let i=0;i<years.length;i++){
    await scene.applySwissMosaic(years[i].year);await scene.displayedImage.fetchTile(13,2894,4287);
    if(years[i+1])await scene.preloadNextImage(years[i+1],new AbortController().signal);
    assert(scene.imageLayers.size<=3);assert(layers.filter(layer=>layer.visible).length<=2);assert.equal(scene.displayedImage.opacity,1);
   }
   scene.unlockHistoryView();assert.equal(layers.filter(layer=>layer.visible).length,1);assert(scene.isHistoryPrepared());
  }
  assert.equal(downloads,originalDownloads);assert(destroyed>0);
  scene.ready=false;await scene.showGlacier({id:360} as any);assert.equal(scene.preparedTiles.size,0);assert.equal(scene.imageLayers.size,0);assert.equal(scene.imageCache.size,0);
 }finally{globalThis.document=originalDocument;globalThis.matchMedia=originalMatchMedia;}
});
test('explicit imagery choices override automatic Swiss selection and retain dated Sentinel mosaics',async()=>{
 let swissCalls=0;const swiss:any={history:async()=>{swissCalls++;return{years:[2019,2023],basis:'flight'};},match:async(_lon:number,_lat:number,year:number)=>({mosaicYear:year,targetYear:year})};
 const wayback:any={releases:async()=>[{releaseNum:1,year:2020,date:'2020-06-01',itemURL:'https://wayback.maptiles.arcgis.com/{level}/{row}/{col}'}]};
 const sentinel=new SentinelCatalogue(async()=>'<Identifier>s2cloudless-2019_3857</Identifier><Identifier>s2cloudless-2023_3857</Identifier>');
 const nav=new ImageryNavigation(swiss,wayback,sentinel);
 nav.choose('wayback');await nav.load(8.4,46.6,13,2020);assert.equal(nav.state?.product,'wayback');assert.equal(swissCalls,0);
 nav.choose('sentinel');await nav.load(8.4,46.6,18,2022);assert.equal(nav.state?.product,'sentinel');assert.equal(nav.state?.source?.year,2019);assert.equal(nav.state?.source?.maxLevel,14);
 assert.deepEqual((await nav.sources()).map(source=>source.key),['sentinel/2019','sentinel/2023']);assert.equal(swissCalls,0);
 nav.choose('swiss');await nav.load(-125,50,13,2020);assert.equal(nav.state,null);assert.match(nav.error!,/Switzerland/);
});
test('Sentinel preparation never requests nonexistent detail levels and reports failed images',async()=>{
 const urls:string[]=[],cache=new ImageryTileCache(16,undefined,async url=>{urls.push(url);if(url.includes('/1/'))throw Error('offline');return new Blob([url]);});
 const source={key:'s',urlTemplate:'https://example.test/{level}/{col}/{row}',title:'s',year:2020,copyright:'test',maxLevel:2};
 const result=await warmImagery(cache,[source],[{level:4,row:0,col:0},{level:4,row:1,col:1},{level:4,row:0,col:4}],new AbortController().signal);
 assert.deepEqual(urls,['https://example.test/2/0/0','https://example.test/2/1/0']);assert.equal(result.completed,1);assert.equal(result.failed,1);
});
const exportFixture:SceneSnapshot={name:'FIRN <Aletsch> & 2023',url:'https://example.test/firn/#year=2023',year:2023,center:[8,46],zoom:12,bearing:25,pitch:62,camera:{heading:25,tilt:62},bounds:[7.9,45.9,8.1,46.1],notes:[],layers:[
 {id:'image',name:'SWISSIMAGE 2023',kind:'xyz',url:'https://example.test/tiles',tiles:'https://example.test/{level}/{col}/{row}.jpg',maxZoom:19,visible:true,opacity:1,credit:'swisstopo'},
 {id:'service',name:'WGMS monitoring',kind:'feature',url:'https://example.test/FeatureServer/0',visible:false,opacity:1,credit:'WGMS'},
 {id:'points',name:'Measured points',kind:'geojson',visible:true,opacity:1,credit:'WGMS',geojson:{type:'FeatureCollection',features:[{type:'Feature',properties:{year:2023,balance:-1.5},geometry:{type:'Point',coordinates:[8,46]}}]}},
 {id:'terrain',name:'Terrain',kind:'elevation',url:'https://example.test/ImageServer',visible:true,opacity:1,credit:'Esri'}]};
test('GeoLibre projects use native paged ArcGIS sources, portable XYZ tiles and embedded dated vectors',()=>{
 const project=geoLibreProject(exportFixture),service=project.layers.find(layer=>layer.id==='service')!,image=project.layers.find(layer=>layer.id==='image')!;
 assert.equal(service.visible,false);assert.equal((service.source as any).arcgisQueryUrl,'https://example.test/FeatureServer/0/query');assert.equal(service.metadata.sourceKind,'arcgis-feature-query');assert.equal(service.metadata.viewportLoading,true);
 assert.equal((image.source as any).tiles[0],'https://example.test/{z}/{x}/{y}.jpg');assert.deepEqual(project.mapView.center,[8,46]);assert.equal(project.layers.find(layer=>layer.id==='points')!.geojson.features[0].properties.year,2023);assert.equal(project.metadata.services.length,4);
});
test('QGIS packages contain a real project, relative GeoJSON files and all service references',()=>{
 const result=qgisProject(exportFixture),files=unzipSync(result.zip()),xml=strFromU8(files['FIRN.qgs']);
 assert.match(xml,/<qgis version="3.40.0"/);assert.match(xml,/FIRN &lt;Aletsch&gt; &amp; 2023/);assert.match(xml,/<provider>arcgisfeatureserver/);assert.match(xml,/<datasource>\.\/points.geojson/);assert.match(xml,/checked="Qt::Unchecked"/);assert.match(xml,/<ProjectionsEnabled type="int">1/);assert.match(xml,/<DefaultViewExtent xmin=/);
 assert.equal(JSON.parse(strFromU8(files['points.geojson'])).features.length,1);assert.equal(JSON.parse(strFromU8(files['sources.json'])).layers.length,4);
});
test('portable service URLs strip credentials without breaking tile templates',()=>{
 const url=serviceUrl('https://user:password@example.test/{level}/{col}/{row}?token=private&api_key=private&format=png');
 assert.equal(url,'https://example.test/{level}/{col}/{row}?format=png');assert.throws(()=>serviceUrl('blob:private'));
 const data=graphicsGeoJSON([{geometry:{type:'point',x:890555.9263461886,y:5780349.220256354,spatialReference:{wkid:3857}},attributes:{year:2023}}]);
 assert(Math.abs(data.features[0].geometry.coordinates[0]-8)<1e-8);assert(Math.abs(data.features[0].geometry.coordinates[1]-46)<1e-8);
});
test('ArcGIS saving uses the SDK, keeps camera/service layers and stores snapshots as item resources',async()=>{
 const previousDocument=globalThis.document;globalThis.document={baseURI:'https://example.test/firn/index.html'} as any;
 try{
  const calls:string[]=[],added:any[]=[],resources:any[]=[];let savedOptions:any,serialized:any;
  const item={id:'new-scene',addResource:async(resource:any,blob:Blob)=>{calls.push('resource');resources.push(JSON.parse(await blob.text()));}};
  const modules:any={OAuthInfo:class{constructor(options:any){assert.equal(options.popupCallbackUrl,'https://example.test/firn/');}},IdentityManager:{registerOAuthInfos(){},getCredential:async()=>calls.push('sign-in')},Portal:class{async load(){}},WebScene:class{static fromJSON(json:any){serialized=json;return new this();}async load(){calls.push('load');}add(layer:any){added.push(layer);}async saveAs(options:any){calls.push('saveAs');savedOptions=options;return item;}async save(){calls.push('save');}},PortalItemResource:class{url:string;constructor(options:any){this.url='https://example.test/resources/'+options.path;}},GeoJSONLayer:class{constructor(options:any){Object.assign(this,options);}async load(){}}};
  const service:any={id:'service',url:'https://example.test/FeatureServer/0'},local={id:'local-features',persistenceEnabled:true},map:any={layers:{toArray:()=>[service,local]},updateFrom:async()=>calls.push('view'),toJSON:()=>{assert.equal(local.persistenceEnabled,false);return{initialState:{camera:'current'},operationalLayers:[{id:service.id,url:service.url},{id:'cached-image',templateUrl:'https://example.test/old-date'}]};}};
  const result=await saveArcGISScene({map,element:{view:{}},exportableLayers:()=>[service]} as any,exportFixture,modules,{arcgisClientId:'public-id',portalUrl:'https://www.arcgis.com'});
  assert.equal(result,item);assert.equal(local.persistenceEnabled,true);assert.deepEqual(calls,['sign-in','view','load','saveAs','resource','save']);assert.deepEqual(serialized.initialState,{camera:'current'});assert.deepEqual(serialized.operationalLayers,[{id:service.id,url:service.url}]);assert.match(added[0].url,/resources\/points.geojson/);assert.equal(resources[0].features[0].properties.year,2023);assert.equal(savedOptions.title,exportFixture.name);
 }finally{globalThis.document=previousDocument;}
});

test('overall progress stays monotonic and estimates remaining time from measured work',()=>{
 const progress=new LoadingProgress();assert.equal(progress.sample('view',0,0,0).percent,null);
 progress.sample('tiles',0,100,1000);const measured=progress.sample('tiles',20,100,3000);
 assert.equal(measured.percent,20);assert.equal(measured.remaining,8);assert.equal(remainingTime(measured.remaining),'About 8 s remaining');
 assert.equal(progress.sample('tiles',10,100,3500).percent,20);assert.equal(progress.sample('tiles',100,100,4000).remaining,0);
});
test('background progress reaches 100% without a second 3D preparation phase',()=>{
 const progress=new LoadingProgress();progress.sample('tiles',0,100,0);const download=progress.sample('tiles',50,100,2000);
 assert.equal(download.percent,50);assert.equal(download.remaining,2);const complete=progress.sample('tiles',100,100,4000);
 assert.equal(complete.percent,100);assert.equal(complete.remaining,0);
});
