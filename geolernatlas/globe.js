export async function createGlobe(container,onSelect,onStatus){
 const canvas=document.createElement('canvas');let context;try{context=canvas.getContext('webgl2')}catch{}
 if(context){context.getExtension('WEBGL_lose_context')?.loseContext();try{return await createArcGlobe(container,onSelect,onStatus)}catch(error){console.warn('3D unavailable; using orthographic alternative',error);container.replaceChildren()}}
 const {createFallback}=await import('./globe-fallback.js');return createFallback(container,onSelect,onStatus);
}
// ArcGIS scene component 5.2, with public World Imagery and terrain. No geocoding or analysis requests.
async function createArcGlobe(container,onSelect,onStatus){
 await import('https://js.arcgis.com/5.2.10/');
 await customElements.whenDefined('arcgis-scene');
 const el=document.createElement('arcgis-scene');el.setAttribute('basemap','satellite');el.setAttribute('ground','world-elevation');el.setAttribute('viewing-mode','global');el.setAttribute('camera-position','12,22,23000000');el.setAttribute('camera-tilt','0');el.setAttribute('quality-profile','medium');el.setAttribute('popup-disabled','');el.setAttribute('attribution-mode','dark');
 el.innerHTML='<arcgis-zoom slot="top-right"></arcgis-zoom><arcgis-compass slot="top-right"></arcgis-compass>';
 container.append(el);await Promise.race([el.viewOnReady(),new Promise((_,reject)=>setTimeout(()=>reject(new Error("Scene startup timed out")),20000))]);
 const [GraphicsLayer,Graphic]=await $arcgis.import(['@arcgis/core/layers/GraphicsLayer.js','@arcgis/core/Graphic.js']);
 const layer=new GraphicsLayer({title:'Teaching resources by content location',elevationInfo:{mode:'on-the-ground'}});el.map.add(layer);
 el.environment={background:{type:'color',color:[10,28,46,1]},starsEnabled:false,atmosphereEnabled:true,lighting:{type:'virtual',directShadowsEnabled:false}};
 let groups=new Map(),signature="";
 el.view.on('click',async event=>{try{const hit=await el.hitTest(event,{include:layer});const g=hit.results.find(r=>r.graphic?.attributes?.groupId)?.graphic;if(g)onSelect(groups.get(g.attributes.groupId));}catch(e){console.warn('Map selection unavailable',e)}});
 function update(resources){const next=resources.map(x=>x.id).join(",");if(next===signature)return;signature=next;groups=new Map();for(const x of resources){if(x.geography?.scope!=='place')continue;for(const loc of x.geography.locations){const key=loc.lon.toFixed(4)+','+loc.lat.toFixed(4);if(!groups.has(key))groups.set(key,{id:key,location:loc,items:[]});const group=groups.get(key);if(!group.items.some(r=>r.id===x.id))group.items.push(x);}}
 layer.removeAll();const graphics=[];for(const g of groups.values()){const capture=g.items.some(x=>x.actions.includes('Erfassen')),analyse=g.items.some(x=>x.actions.includes('Analysieren'));const color=capture?'#7bd4a7':analyse?'#f4b36b':'#6cc5ef';graphics.push(new Graphic({geometry:{type:'point',longitude:g.location.lon,latitude:g.location.lat},attributes:{groupId:g.id},symbol:{type:'point-3d',symbolLayers:[{type:'icon',resource:{primitive:'circle'},size:g.items.length>9?15:g.items.length>1?12:9,material:{color},outline:{color:[255,255,255,.95],size:1.2}}]},popupTemplate:null}));if(g.items.length>1)graphics.push(new Graphic({geometry:{type:'point',longitude:g.location.lon,latitude:g.location.lat},attributes:{groupId:g.id},symbol:{type:'text',text:String(g.items.length),color:'#142d45',font:{size:8,weight:'bold'},yoffset:-3,haloColor:[255,255,255,0],haloSize:0}}));}layer.addMany(graphics);}
 async function home(){try{await el.goTo({position:{longitude:12,latitude:22,z:23000000},heading:0,tilt:0},{duration:1100})}catch(e){if(e.name!=='AbortError')console.warn(e)}}
 async function focus(loc){const z={site:70000,city:180000,country:4500000,region:6500000}[loc.precision]||3000000;try{await el.goTo({position:{longitude:loc.lon,latitude:loc.lat,z},tilt:0,heading:0},{duration:1300})}catch(e){if(e.name!=='AbortError')console.warn(e)}}
 onStatus('ready');return{mode:"3d",update,home,focus,element:el};
}
