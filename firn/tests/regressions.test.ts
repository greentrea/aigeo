import test from 'node:test';
import assert from 'node:assert/strict';
import {ImageryTileCache,imageryWindow,preloadPlan,warmImagery,fadeImagery,swissTileCovered,swissImageExtent} from '../src/imagery-frames';
import {rangeHistory,remainingHistory,HistoryPlayer} from '../src/history-playback';
import {hikingLayerProperties,hikingTileUrl} from '../src/hiking-trails';
import {ImageryNavigation} from '../src/imagery-navigation';
import {WaybackCatalogue} from '../src/wayback';
import {SceneController} from '../src/scene';

test('imagery playback follows imagery dates while holding the previous real measurement',()=>{
 const frames=rangeHistory([1885,2016,2017,2019,2025],[{year:2016,date:'2016'},{year:2019,date:'2019'},{year:2023,date:'2023'}],[],'imagery');
 assert.deepEqual(frames.map(f=>f.year),[2016,2019,2023]);
 assert.deepEqual(frames.map(f=>f.recordYear),[2016,2019,2019]);
 assert.deepEqual(remainingHistory(frames,2023),frames);
 assert.deepEqual(rangeHistory([2016,2018],[{year:2016,date:'2016'}],[],'records').map(f=>f.year),[2016,2018]);
});
test('the decoded cache deduplicates loads, evicts old dates and retries failures',async()=>{
 let calls=0;const cache=new ImageryTileCache(2,async url=>{calls++;if(url==='bad')throw Error('offline');return {src:url} as HTMLImageElement;});
 await Promise.all([cache.load('a'),cache.load('a')]);assert.equal(calls,1);
 await cache.load('b');await cache.load('a');await cache.load('c');assert.equal(cache.size,2);assert.equal(cache.has('b'),false);
 await assert.rejects(cache.load('bad'));assert.equal(cache.has('bad'),false);await assert.rejects(cache.load('bad'));assert.equal(calls,5);
 cache.clear();assert.equal(cache.size,0);
});
test('preloading is bounded, deduplicates mosaics and handles the dateline',()=>{
 const tiles=imageryWindow(179.99,46,13,1400,900);assert.equal(tiles.length,24);assert(tiles.every(t=>t.col>=0&&t.col<2**13));
 const sources=Array.from({length:40},(_,i)=>({key:String(i),urlTemplate:'https://example.test/{level}/{col}/{row}',title:'image',year:1980+i,copyright:'test'}));
 const plan=preloadPlan([...sources,sources[0]],tiles,2010,128);assert.equal(plan.sources.length,5);assert.equal(plan.sources[0].year,2010);assert(plan.sources.length*tiles.length<=128);
});
test('preloading stops scheduling requests when selection changes',async()=>{
 let started=0,active=0,maxActive=0;const controller=new AbortController();
 const cache=new ImageryTileCache(32,async url=>{started++;maxActive=Math.max(maxActive,++active);await new Promise(r=>setTimeout(r,5));--active;return{src:url} as HTMLImageElement;});
 const sources=[{key:'one',urlTemplate:'/{level}/{col}/{row}',title:'one',year:2020,copyright:'test'}];
 await assert.rejects(warmImagery(cache,sources,imageryWindow(8,46,13,1200,900),controller.signal,done=>{if(done)controller.abort();}),{name:'AbortError'});
 assert(maxActive<=4);assert(started<=4);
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
  scene.map={layers:{add:(layer:any,index:number)=>layers.splice(index,0,layer)},remove:(layer:any)=>layers.splice(layers.indexOf(layer),1),reorder:(layer:any,index:number)=>{layers.splice(layers.indexOf(layer),1);layers.splice(index,0,layer);}};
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
