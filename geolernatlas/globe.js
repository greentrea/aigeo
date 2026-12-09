import {createMarkers} from './markers.js';
export async function createGlobe(container,onSelect,onStatus){
 const canvas=document.createElement('canvas');let context;try{context=canvas.getContext('webgl2')}catch{}
 if(context){context.getExtension('WEBGL_lose_context')?.loseContext();try{return await createArcGlobe(container,onSelect,onStatus)}catch(error){console.warn('3D unavailable; using orthographic alternative',error);container.replaceChildren()}}
 const {createFallback}=await import('./globe-fallback.js');return createFallback(container,onSelect,onStatus);
}
async function createArcGlobe(container,onSelect,onStatus){
 if(!document.querySelector('[data-arcgis-theme]')){const css=document.createElement('link');css.rel='stylesheet';css.href='https://js.arcgis.com/5.2.10/esri/themes/dark/main.css';css.dataset.arcgisTheme='true';document.head.append(css)}
 await import('https://js.arcgis.com/5.2.10/');await customElements.whenDefined('arcgis-scene');
 const el=document.createElement('arcgis-scene');el.id='atlas-scene';for(const[k,v]of Object.entries({basemap:'satellite',ground:'world-elevation','viewing-mode':'global','camera-position':'12,22,23000000','camera-tilt':'0','quality-profile':'medium','popup-disabled':'','attribution-mode':'dark'}))el.setAttribute(k,v);
 el.innerHTML='<div slot="bottom-end" class="scene-controls"><arcgis-zoom reference-element="atlas-scene"></arcgis-zoom><arcgis-compass reference-element="atlas-scene"></arcgis-compass></div>';container.append(el);await Promise.race([el.viewOnReady(),new Promise((_,reject)=>setTimeout(()=>reject(new Error('Scene startup timed out')),20000))]);
 const [Point,reactiveUtils]=await $arcgis.import(['@arcgis/core/geometry/Point.js','@arcgis/core/core/reactiveUtils.js']);
 el.environment={background:{type:'color',color:[9,24,39,1]},starsEnabled:false,atmosphereEnabled:true,lighting:{type:'virtual',directShadowsEnabled:false}};
 const markers=createMarkers(container,onSelect),rad=Math.PI/180;
 markers.setProject(loc=>{const c=el.camera.position,lon=c.longitude,lat=c.latitude,h=c.z;if(!Number.isFinite(lon)||!Number.isFinite(lat))return null;const dot=Math.sin(lat*rad)*Math.sin(loc.lat*rad)+Math.cos(lat*rad)*Math.cos(loc.lat*rad)*Math.cos((loc.lon-lon)*rad);if(dot<6371000/(6371000+Math.max(0,h))+.003)return null;return el.toScreen(new Point({longitude:loc.lon,latitude:loc.lat,z:0}));});
 reactiveUtils.watch(()=>[el.camera.position.longitude,el.camera.position.latitude,el.camera.position.z,el.camera.heading,el.camera.tilt,el.width,el.height],()=>markers.refresh());
 async function home(){markers.collapse();try{await el.goTo({position:{longitude:12,latitude:22,z:23000000},heading:0,tilt:0},{duration:1000})}catch(e){if(e.name!=='AbortError')console.warn(e)}}
 async function focus(loc){markers.collapse();try{await el.goTo({position:{longitude:loc.lon,latitude:loc.lat,z:{site:85000,city:200000,country:4200000,region:6000000}[loc.precision]||3000000},tilt:0,heading:0},{duration:1100})}catch(e){if(e.name!=='AbortError')console.warn(e)}}
 onStatus('ready');return{mode:'3d',update:(rows,ctx)=>markers.update(rows,ctx),home,focus,element:el};
}
