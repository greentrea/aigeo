import type {SceneController} from './scene';
import {fetchData} from './data';
import {HIKING_URL} from './hiking-trails';
import {geoLibreProject,qgisProject,graphicsGeoJSON,geographicPosition,serviceUrl,downloadBlob,type SceneSnapshot,type ExportLayer} from './project-export';

const WORLD='https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer';
const WORLD_TILES=WORLD+'/tile/{level}/{row}/{col}';
const WGMS='https://services1.arcgis.com/S1CsUOA0hPmVW39L/arcgis/rest/services/wgms-fog/FeatureServer/0';
const ELEVATION='https://elevation3d.arcgis.com/arcgis/rest/services/WorldElevation3D/Terrain3D/ImageServer';
const checked=(id:string)=>document.querySelector<HTMLInputElement>('#layer-'+id)?.checked!==false;
const stableId=(index:number)=>'firn_'+index;

export async function sceneSnapshot(scene:SceneController,name:string,year:number):Promise<SceneSnapshot>{
 const view=scene.view,fallback=scene.fallback,context=scene.getImageryContext();
 const center:[number,number]=[view?.center?.longitude??fallback?.lon??8.4,view?.center?.latitude??fallback?.lat??46.62];
 const zoom=view?.zoom??fallback?.level??12,span=360/2**zoom;
 let bounds:[number,number,number,number]=[center[0]-span,Math.max(-85,center[1]-span/2),center[0]+span,Math.min(85,center[1]+span/2)];
 if(view?.extent){const e=view.extent,a=geographicPosition([e.xmin,e.ymin],e.spatialReference?.wkid),b=geographicPosition([e.xmax,e.ymax],e.spatialReference?.wkid);bounds=[Math.max(-180,a[0]),Math.max(-85,a[1]),Math.min(180,b[0]),Math.min(85,b[1])];}
 const layers:ExportLayer[]=[],notes=['Services require an internet connection. Interactive FIRN models and mesh geometry remain in FIRN.'];
 for(const layer of scene.exportableLayers()){
  const common={id:stableId(layers.length),name:layer.title||'Glacier evidence',visible:layer.visible!==false,opacity:layer.opacity??1,credit:layer.copyright||'WGMS / GLIMS · see FIRN source register'};
  if(layer.urlTemplate)layers.push({...common,kind:'xyz',tiles:serviceUrl(layer.urlTemplate),url:serviceUrl(layer.urlTemplate),maxZoom:layer.tileInfo?.lods?.at?.(-1)?.level??19});
  else if(layer.type==='wmts'&&layer===scene.hikingLayer)layers.push({...common,kind:'xyz',tiles:HIKING_URL,url:HIKING_URL,maxZoom:18});
  else if(layer.url){const url=serviceUrl(layer.url)+(/FeatureServer\/?$/i.test(layer.url)?'/'+(layer.layerId??0):'');layers.push({...common,url,kind:layer.type==='feature'?'feature':layer.type==='tile'?'xyz':'image',...(layer.type==='tile'?{tiles:url+'/tile/{level}/{row}/{col}'}:{})});}
  else{const graphics=layer.graphics?.toArray?.()||layer.source?.toArray?.()||[],geojson=graphicsGeoJSON(graphics);if(geojson.features.length)layers.push({...common,kind:'geojson',geojson,renderer:layer.renderer?.toJSON?.()});}
 }
 if(!scene.ready){
  layers.push({id:stableId(layers.length),name:'Esri World Imagery',kind:'xyz',tiles:WORLD_TILES,url:WORLD,visible:checked('imagery'),opacity:1,credit:'Esri, Maxar, Earthstar Geographics'});
  const nav=scene.imageryNavigation.state,epoch=nav?.epochs.find(epoch=>nav.release?epoch.releaseNum===nav.release.releaseNum:epoch.year===(nav.match?.flightYear??nav.match?.mosaicYear??nav.source?.year));
  const source=(await scene.imageryNavigation.sources(epoch?[epoch]:[]))[0];
  if(source)layers.push({id:stableId(layers.length),name:source.title,kind:'xyz',tiles:source.urlTemplate,url:source.urlTemplate,visible:checked('imagery'),opacity:1,credit:source.copyright,maxZoom:source.maxLevel??19});
  layers.push({id:stableId(layers.length),name:'WGMS monitoring locations',kind:'feature',url:WGMS,visible:checked('points'),opacity:1,credit:'WGMS FoG'});
  if(fallback?.epochs.length)layers.push({id:stableId(layers.length),name:'GLIMS outline · '+fallback.outlineDate,kind:'geojson',geojson:{type:'FeatureCollection',features:fallback.epochs},visible:checked('outline'),opacity:1,credit:'GLIMS / NSIDC'});
  const points=fallback?.observations||[];
  if(points.length)layers.push({id:stableId(layers.length),name:'WGMS measured points · '+year,kind:'geojson',geojson:{type:'FeatureCollection',features:points.map(point=>({type:'Feature',properties:point,geometry:{type:'Point',coordinates:[point.longitude,point.latitude]}}))},visible:checked('points'),opacity:1,credit:'WGMS FoG'});
  if(fallback?.hiking)layers.push({id:stableId(layers.length),name:'Swiss hiking trails',kind:'xyz',tiles:HIKING_URL,url:HIKING_URL,maxZoom:18,visible:true,opacity:1,credit:'© swisstopo · current network'});
 }
 const elevation=scene.map?.ground?.layers?.getItemAt(0);
 layers.push({id:stableId(layers.length),name:'World Terrain 3D',kind:'elevation',url:elevation?.url||ELEVATION,visible:true,opacity:1,credit:elevation?.copyright||'Esri World Elevation · multiple dates'});
 if(layers.some(layer=>layer.kind==='image'))notes.push('Client-side terrain raster effects are recorded as service references; their custom shading is not reproduced in QGIS/GeoLibre.');
 return{name,url:location.href,year,center,zoom,bearing:view?.camera?.heading??0,pitch:view?.camera?.tilt??0,camera:view?.camera?.toJSON?.()||null,bounds,layers,notes};
}

/** Local features are exported separately as resources; cached imagery must not be persisted. */
export function serializeSceneServices(scene:SceneController,WebScene:any){
 const services=new Set(scene.exportableLayers().filter(layer=>layer.url||layer.urlTemplate).map(layer=>layer.id));
 const excluded=scene.map.layers.toArray().filter((layer:any)=>!services.has(layer.id)&&layer.persistenceEnabled===true).map((layer:any)=>[layer,layer.persistenceEnabled]);
 let json:any;
 try{for(const [layer] of excluded)layer.persistenceEnabled=false;json=scene.map.toJSON();}
 finally{for(const [layer,enabled] of excluded)layer.persistenceEnabled=enabled;}
 return WebScene.fromJSON({...json,operationalLayers:json.operationalLayers?.filter((layer:any)=>services.has(layer.id))});
}

/** Use the SDK's own scene serialization and resource upload APIs. No new services are published. */
export async function saveArcGISScene(scene:SceneController,snapshot:SceneSnapshot,modules:any,config:{arcgisClientId:string;portalUrl:string},onProgress:(message:string)=>void=()=>{}){
 const {WebScene,Portal,PortalItemResource,GeoJSONLayer,OAuthInfo,IdentityManager}=modules;
 IdentityManager.registerOAuthInfos([new OAuthInfo({appId:config.arcgisClientId,portalUrl:config.portalUrl,popup:true,flowType:'authorization-code',popupCallbackUrl:new URL('.',document.baseURI).href})]);
 onProgress('Sign in to your ArcGIS account…');
 await IdentityManager.getCredential(config.portalUrl+'/sharing');
 const portal=new Portal({url:config.portalUrl,authMode:'immediate'});await portal.load();
 const actualView=scene.element.view||scene.element;
 await scene.map.updateFrom(actualView);
 const webscene=serializeSceneServices(scene,WebScene);
 await webscene.load();
 onProgress('Saving the scene and service layers…');
 const item=await webscene.saveAs({title:snapshot.name,portal,tags:['FIRN','WGMS','glaciers'],description:`${snapshot.url}\nComparison year ${snapshot.year}.\n${snapshot.notes.join('\n')}`,licenseInfo:[...new Set(snapshot.layers.map(layer=>layer.credit))].join('\n')});
 try{
  const vectors=snapshot.layers.filter(layer=>layer.kind==='geojson');
  for(let i=0;i<vectors.length;i++){
   const layer=vectors[i];onProgress(`Saving dated vectors · ${i+1} / ${vectors.length}…`);
   const resource=new PortalItemResource({path:layer.id+'.geojson',portalItem:item});
   await item.addResource(resource,new Blob([JSON.stringify(layer.geojson)],{type:'application/geo+json'}));
   const saved=new GeoJSONLayer({url:resource.url,title:layer.name,visible:layer.visible,opacity:layer.opacity,copyright:layer.credit,elevationInfo:{mode:'on-the-ground'},...(layer.renderer?{renderer:layer.renderer}:{})});
   await saved.load();webscene.add(saved);
  }
  if(vectors.length)await webscene.save();
  return item;
 }catch(error:any){error.savedItem=item;throw error;}
}

async function scenePng(scene:SceneController,name:string){
 const canvas=await scene.capture(Math.min(1920,innerWidth),Math.min(1280,innerHeight));
 const credit=[...document.querySelectorAll('.map-source-footer a,.map-source-footer #map-data-credits')].map(element=>element.textContent||'').join(' · ');
 const output=document.createElement('canvas'),context=output.getContext('2d')!,lines:string[]=[];context.font='12px sans-serif';let line='';
 for(const word of credit.split(/\s+/)){const next=line?line+' '+word:word;if(context.measureText(next).width>canvas.width-20&&line){lines.push(line);line=word;}else line=next;}if(line)lines.push(line);
 output.width=canvas.width;output.height=canvas.height+lines.length*18+12;context.drawImage(canvas,0,0);context.fillStyle='#102936';context.fillRect(0,canvas.height,output.width,output.height);context.fillStyle='#e5eceb';context.font='12px sans-serif';lines.forEach((text,index)=>context.fillText(text,10,canvas.height+18+index*18));
 const blob=await new Promise<Blob>((resolve,reject)=>output.toBlob(blob=>blob?resolve(blob):reject(Error('The scene image could not be exported.')),'image/png'));
 downloadBlob(name+'.png',blob);
}

export function setupSceneSharing(scene:SceneController,options:{prepare:()=>Promise<void>;name:()=>string;year:()=>number;stop:()=>void}){
 const $=<T extends HTMLElement=HTMLElement>(id:string)=>document.querySelector<T>('#'+id)!;
 const dialog=$<HTMLDialogElement>('scene-save-dialog'),status=$('scene-save-status'),menu=$('scene-export-menu');let saving=false;
 let sharingSetup:Promise<{modules:any;config:any}>|null=null;
 const loadSharing=()=>sharingSetup??=(async()=>{
  const names=['WebScene','portal/Portal','portal/PortalItemResource','layers/GeoJSONLayer','identity/OAuthInfo','identity/IdentityManager'];
  const imported=await window.$arcgis.import(names.map(name=>'@arcgis/core/'+name+'.js')),modules=Object.fromEntries(names.map((name,index)=>[name.split('/').pop()!,imported[index]])),config=await fetchData('/data/sharing-config.json');
  modules.IdentityManager.registerOAuthInfos([new modules.OAuthInfo({appId:config.arcgisClientId,portalUrl:config.portalUrl,popup:true,flowType:'authorization-code',popupCallbackUrl:new URL('.',document.baseURI).href})]);
  return{modules,config};
 })().catch(error=>{sharingSetup=null;throw error;});
 for(const button of menu.querySelectorAll<HTMLButtonElement>('[data-scene-export]'))button.addEventListener('click',async()=>{
  const type=button.dataset.sceneExport!;options.stop();
  if(type==='arcgis'){
   (menu as any).hidePopover();$('scene-save-result').hidden=true;$<HTMLInputElement>('scene-save-name').value=options.name();status.textContent='Preparing ArcGIS sign-in…';dialog.showModal();$<HTMLButtonElement>('scene-save-start').disabled=true;
   try{if(!scene.ready)throw Error('Saving a 3D scene requires the 3D renderer. PNG and GIS project exports remain available.');await loadSharing();status.textContent='';$<HTMLButtonElement>('scene-save-start').disabled=false;}catch(error:any){status.textContent=error.message;}return;
  }
  const progress=$('scene-export-status');progress.hidden=false;progress.textContent='Preparing the current view…';button.disabled=true;
  try{await options.prepare();const filename=options.name().replace(/[^\p{L}\d._-]+/gu,'-');
   if(type==='png')await scenePng(scene,filename);
   else{const snapshot=await sceneSnapshot(scene,options.name(),options.year());if(type==='geolibre')downloadBlob(filename+'.geolibre',new Blob([JSON.stringify(geoLibreProject(snapshot),null,2)],{type:'application/json'}));else downloadBlob(filename+'-QGIS.zip',new Blob([qgisProject(snapshot).zip()],{type:'application/zip'}));}
   progress.textContent='Export ready.';
  }catch(error:any){progress.textContent=error.message;}finally{button.disabled=false;}
 });
 dialog.addEventListener('cancel',event=>{if(saving)event.preventDefault();});
 $('scene-save-start').addEventListener('click',async()=>{
  if(saving)return;saving=true;$<HTMLButtonElement>('scene-save-start').disabled=true;dialog.querySelector<HTMLButtonElement>('.save-close')!.disabled=true;
  try{
   if(!scene.ready)throw Error('Saving a 3D scene requires the 3D renderer. PNG and GIS project exports remain available.');
   const title=$<HTMLInputElement>('scene-save-name').value.trim();if(!title)throw Error('Enter a scene title.');
   const {modules,config}=await loadSharing();
   // Start the popup in the click's user-activation window, before waiting for tiles.
   await modules.IdentityManager.getCredential(config.portalUrl+'/sharing');
   status.textContent='Preparing the scene…';await options.prepare();
   const snapshot=await sceneSnapshot(scene,title,options.year());
   const item=await saveArcGISScene(scene,snapshot,modules,config,message=>status.textContent=message);
   const link=$<HTMLAnchorElement>('scene-save-result');link.href=config.portalUrl+'/home/webscene/viewer.html?webscene='+item.id;link.hidden=false;status.textContent='Scene saved privately to your account.';
  }catch(error:any){status.textContent=error.savedItem?'The scene was created, but saving its dated vectors failed. '+error.message:error.message;if(error.savedItem){const link=$<HTMLAnchorElement>('scene-save-result');link.href='https://www.arcgis.com/home/item.html?id='+error.savedItem.id;link.hidden=false;}}
  finally{saving=false;$<HTMLButtonElement>('scene-save-start').disabled=false;dialog.querySelector<HTMLButtonElement>('.save-close')!.disabled=false;}
 });
}
