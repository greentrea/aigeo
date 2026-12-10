"use client";
import {useEffect,useMemo,useRef,useState} from 'react';
import type {Station,River} from '../lib/hydrology';
import {mercator} from '../lib/map-performance';
import {CanvasRivers} from '../lib/canvas-rivers';
import type {MapFrame,ViewRequest} from '../lib/network-engine';
import {STATUS,Q_COLORS} from '../lib/hydrology';
import {MONTHLY_LABELS,type ComparisonBasis,type StationComparison} from '../lib/hydro-reference';
import type {VelocityEstimate} from '../lib/flow-motion';
export type FlowOptions={speed:number;area:number;minQ:number;mode:'discharge'|'condition';stations:boolean;labels:boolean;basemap:'dark'|'topo'|'imagery';velocityMode:'auto'|'constant'|'schematic'|'data';assumedVelocity:number;waveStyle:'ripple'|'streak';comparisonBasis:ComparisonBasis;inferComparison?:boolean};
export type RiverSelection={river:River;station:Station|null;distance:number|null;comparison?:{station:Station;derived:boolean;distance:number;metric?:StationComparison|null}|null;velocity?:VelocityEstimate;velocityStation?:Station|null;modelSource?:string};
let sdkPromise:Promise<void>|null=null;
export function loadSdk(){return sdkPromise??=new Promise<void>((resolve,reject)=>{if((window as any).$arcgis){resolve();return;}const s=document.createElement('script');s.type='module';s.src='https://js.arcgis.com/5.1/';s.onload=()=>resolve();s.onerror=()=>{sdkPromise=null;reject(Error('ArcGIS konnte nicht geladen werden'));};document.head.append(s);});}
export default function HydroMap({rivers,stations,visibleStations,selectedId,options,onSelect,onRiver,onReady,sourceLabel,onCoverage}:any){
 const root=useRef<HTMLDivElement>(null),mapElement=useRef<any>(null),staticCanvas=useRef<HTMLCanvasElement>(null),motionCanvas=useRef<HTMLCanvasElement>(null),background=useRef<HTMLDivElement>(null),workerRef=useRef<Worker|null>(null),controller=useRef<any>(null),savedCamera=useRef<any>(null),renderer=useRef<CanvasRivers|null>(null);
 const latest=useRef<any>(null);latest.current={rivers,stations,visibleStations,selectedId,options,onSelect,onRiver,onReady,onCoverage};
 const [cpu,setCPU]=useState<boolean|null>(null),[ready,setReady]=useState(false),[source,setSource]=useState('Netz wird geladen …'),[notice,setNotice]=useState(''),[hover,setHover]=useState(''),[stats,setStats]=useState<any>(null);
 const selected=useMemo(()=>stations.find((s:Station)=>s.key===selectedId),[stations,selectedId]);
 useEffect(()=>{const canvas=document.createElement('canvas'),gl=canvas.getContext('webgl2');setCPU(!gl);gl?.getExtension('WEBGL_lose_context')?.loseContext();},[]);
 useEffect(()=>{
  if(cpu===null||!root.current||!staticCanvas.current||!motionCanvas.current)return;
  const container=root.current;
  let disposed=false,view:any,map:any,raf=0,idle:ReturnType<typeof setTimeout>|undefined,hoverTimer:ReturnType<typeof setTimeout>|undefined,requestId=0,hitId=0,drag:any=null;
  const cleanups:Array<()=>void>=[],tiles=new Map<string,HTMLImageElement>();
  const [x0,y0]=mercator([8.2,46.82]);const fallback={cx:x0,cy:y0,resolution:156543.033928/2**7.5,...savedCamera.current};
  const canvas=new CanvasRivers(staticCanvas.current,motionCanvas.current);renderer.current=canvas;
  const worker=new Worker(new URL('../workers/hydro.worker.ts',import.meta.url),{type:'module'});workerRef.current=worker;
  const camera=()=>({cx:view?.center?.x??fallback.cx,cy:view?.center?.y??fallback.cy,resolution:view?.resolution??fallback.resolution,width:view?.width??container.clientWidth,height:view?.height??container.clientHeight});
  const paintTiles=()=>{
   if(!cpu||!background.current)return;const c=camera(),z=Math.max(0,Math.min(16,Math.floor(Math.log2(156543.033928/c.resolution)))),res=156543.033928/2**z,span=256*res,world=20037508.342789244,scale=res/c.resolution;
   const xmin=c.cx-c.width*c.resolution/2,ymax=c.cy+c.height*c.resolution/2,left=Math.floor((xmin+world)/span),top=Math.floor((world-ymax)/span),cols=Math.ceil(c.width/(256*scale))+2,rows=Math.ceil(c.height/(256*scale))+2,used=new Set<string>();
   const service=latest.current.options.basemap==='imagery'?'World_Imagery':latest.current.options.basemap==='topo'?'World_Topo_Map':'Canvas/World_Dark_Gray_Base';
   for(let dx=0;dx<cols;dx++)for(let dy=0;dy<rows;dy++){const tx=left+dx,ty=top+dy;if(tx<0||ty<0||tx>=2**z||ty>=2**z)continue;const key=service+'/'+z+'/'+tx+'/'+ty;used.add(key);let img=tiles.get(key);if(!img){img=document.createElement('img');img.alt='';img.draggable=false;img.src=`https://server.arcgisonline.com/ArcGIS/rest/services/${service}/MapServer/tile/${z}/${ty}/${tx}`;img.style.position='absolute';img.style.maxWidth='none';background.current.append(img);tiles.set(key,img);}img.style.width=img.style.height=(256*scale+.5)+'px';img.style.transform=`translate(${((tx*span-world)-xmin)/c.resolution}px,${(ymax-(world-ty*span))/c.resolution}px)`;}
   for(const [key,img]of tiles)if(!used.has(key)){img.remove();tiles.delete(key);}
  };
  const request=()=>{
   if(disposed)return;const c=camera(),o=latest.current.options;if(!c.width||!c.height)return;
   const viewRequest:ViewRequest={id:++requestId,...c,width:c.width+240,height:c.height+240,area:o.area,minQ:o.minQ,mode:o.mode,infer:o.inferComparison!==false,velocityMode:o.velocityMode,comparisonBasis:o.comparisonBasis,stationKeys:latest.current.visibleStations.map((s:Station)=>s.key),showStations:o.stations,showLabels:o.labels,dpr:Math.min(window.devicePixelRatio||1,1.5)};
   worker.postMessage({type:'viewport',view:viewRequest});
  };
  const moving=()=>{if(disposed)return;canvas.pause();clearTimeout(idle);clearTimeout(hoverTimer);hoverTimer=undefined;
   if(!raf)raf=requestAnimationFrame(()=>{raf=0;if(!disposed){canvas.transform(camera());paintTiles();}});
   idle=setTimeout(request,140);
  };
  const stationAt=(mx:number,my:number)=>{const res=camera().resolution;let best=8*res,hit:Station|null=null;for(const s of latest.current.visibleStations){if(!latest.current.options.stations)break;const p=mercator([s.longitude,s.latitude]),d=Math.hypot(p[0]-mx,p[1]-my);if(d<best){best=d;hit=s;}}return hit;};
  const pick=(x:number,y:number,click:boolean)=>{if(disposed)return;const s=stationAt(x,y);if(s){if(click)latest.current.onSelect(s.key);else setHover(`${s.name} · ${s.value??'–'} ${s.unit}`);return;}worker.postMessage({type:'hit',id:++hitId,x,y,tolerance:camera().resolution*7,click});};
  worker.onmessage=(event)=>{
   if(disposed)return;const m=event.data;
   if(m.type==='ready'){setSource(m.source);request();}
   if(m.type==='notice')setNotice(m.message);
   if(m.type==='frame'){
    const frame=m.frame as MapFrame;if(frame.id!==requestId){frame.bitmap?.close();return;}
    const c=camera();if(Math.abs(frame.camera.cx-c.cx)>1||Math.abs(frame.camera.cy-c.cy)>1||Math.abs(frame.camera.resolution-c.resolution)>1e-5){frame.bitmap?.close();return;}
    canvas.speed=latest.current.options.speed;canvas.velocityMode=latest.current.options.velocityMode;canvas.assumedVelocity=latest.current.options.assumedVelocity;canvas.waveStyle=latest.current.options.waveStyle;canvas.stations=latest.current.visibleStations;canvas.showStations=latest.current.options.stations;
    canvas.setFrame(frame);canvas.transform(c);setStats({...frame.stats,zoom:Math.log2(156543.033928/frame.camera.resolution)});setSource(frame.source);latest.current.onReady(frame.stats.total);latest.current.onCoverage?.({...frame.stats,source:frame.source});
   }
   if(m.type==='hit'&&(m.click||m.id===hitId)){if(m.click&&m.result)latest.current.onRiver(m.result);else if(!m.click){const hit=m.result;setHover(hit?`${hit.river.properties.NAME||'Flussabschnitt'} · ${hit.comparison?.metric?(hit.comparison.derived?'Vergleich abgeleitet':hit.comparison.metric.label):'Kein saisonaler Vergleich'}`:'');}}
  };
  worker.onerror=()=>setNotice('Der Hintergrundprozess konnte nicht starten. Bitte die Seite neu laden.');
  worker.postMessage({type:'data',rivers:latest.current.rivers,stations:latest.current.stations});
  controller.current={request,moving,camera,home(){if(view)view.goTo({center:[8.2,46.82],zoom:7.5},{animate:false});else{Object.assign(fallback,{cx:x0,cy:y0,resolution:156543.033928/2**7.5});moving();}},zoom(delta:number){if(view)view.goTo({zoom:view.zoom+delta},{animate:false});else{fallback.resolution=Math.max(156543.033928/2**23,Math.min(156543.033928/2**3,fallback.resolution/2**delta));moving();}},select(s:Station){const p=mercator([s.longitude,s.latitude]);if(view)view.goTo({center:[s.longitude,s.latitude],zoom:Math.max(11,view.zoom)},{animate:false});else{fallback.cx=p[0];fallback.cy=p[1];fallback.resolution=Math.min(fallback.resolution,156543.033928/2**11);moving();}},basemap(kind:string){if(view&&map)map.basemap=kind==='dark'?'dark-gray-vector':kind==='imagery'?'satellite':'topo-vector';else paintTiles();}};
  const visibility=()=>{if(document.hidden)canvas.pause();else request();};document.addEventListener('visibilitychange',visibility);cleanups.push(()=>document.removeEventListener('visibilitychange',visibility));
  const resize=new ResizeObserver(()=>moving());resize.observe(root.current);cleanups.push(()=>resize.disconnect());
  if(cpu){
   const surface=background.current!;surface.style.touchAction='none';
   const down=(e:PointerEvent)=>{drag={x:e.clientX,y:e.clientY,cx:fallback.cx,cy:fallback.cy,moved:false};surface.setPointerCapture(e.pointerId);canvas.pause();};
   const move=(e:PointerEvent)=>{const rect=surface.getBoundingClientRect();if(drag){const dx=e.clientX-drag.x,dy=e.clientY-drag.y;drag.moved||=Math.abs(dx)+Math.abs(dy)>3;fallback.cx=drag.cx-dx*fallback.resolution;fallback.cy=drag.cy+dy*fallback.resolution;moving();}else if(!hoverTimer)hoverTimer=setTimeout(()=>{hoverTimer=undefined;const c=camera();pick(c.cx+(e.clientX-rect.left-c.width/2)*c.resolution,c.cy-(e.clientY-rect.top-c.height/2)*c.resolution,false);},150);};
   const up=(e:PointerEvent)=>{const d=drag;drag=null;moving();if(d&&!d.moved){const r=surface.getBoundingClientRect(),c=camera();pick(c.cx+(e.clientX-r.left-c.width/2)*c.resolution,c.cy-(e.clientY-r.top-c.height/2)*c.resolution,true);}};
   const wheel=(e:WheelEvent)=>{e.preventDefault();const r=surface.getBoundingClientRect(),c=camera(),px=e.clientX-r.left-c.width/2,py=e.clientY-r.top-c.height/2,mx=c.cx+px*c.resolution,my=c.cy-py*c.resolution;fallback.resolution=Math.max(156543.033928/2**23,Math.min(156543.033928/2**3,c.resolution*Math.exp(Math.max(-250,Math.min(250,e.deltaY))*.003)));fallback.cx=mx-px*fallback.resolution;fallback.cy=my+py*fallback.resolution;moving();};
   for(const [name,fn]of [['pointerdown',down],['pointermove',move],['pointerup',up],['pointercancel',up],['wheel',wheel]] as any){surface.addEventListener(name,fn,{passive:false});cleanups.push(()=>surface.removeEventListener(name,fn));}
   paintTiles();setReady(true);request();
  }else void (async()=>{try{
   await loadSdk();await customElements.whenDefined('arcgis-map');if(disposed)return;
   const [Map,TileInfo,reactiveUtils]=await (window as any).$arcgis.import(['@arcgis/core/Map.js','@arcgis/core/layers/support/TileInfo.js','@arcgis/core/core/reactiveUtils.js']);
   map=new Map({basemap:'dark-gray-vector'});mapElement.current.map=map;await mapElement.current.viewOnReady();if(disposed)return;view=mapElement.current.view;
   view.constraints={rotationEnabled:false,snapToZoom:false,minZoom:3,maxZoom:23,maxScale:0,lods:TileInfo.create({numLODs:24}).lods};view.popupEnabled=false;
   if(savedCamera.current){const c=savedCamera.current;await view.goTo({center:{x:c.cx,y:c.cy,spatialReference:{wkid:3857}},zoom:Math.log2(156543.033928/c.resolution)},{animate:false});}
   const h=reactiveUtils.watch(()=>[view.center.x,view.center.y,view.resolution,view.width,view.height],moving);cleanups.push(()=>h.remove());
   const click=view.on('click',(e:any)=>pick(e.mapPoint.x,e.mapPoint.y,true)),pointer=view.on('pointer-move',(e:any)=>{if(hoverTimer)return;hoverTimer=setTimeout(()=>{hoverTimer=undefined;if(!view||view.interacting)return;const point=view.toMap({x:e.x,y:e.y});if(point)pick(point.x,point.y,false);},150);});cleanups.push(()=>click.remove(),()=>pointer.remove());
   const fatal=reactiveUtils.watch(()=>view.fatalError,(e:any)=>{if(e&&!disposed){setNotice('Kartenansicht automatisch angepasst.');setCPU(true);}});cleanups.push(()=>fatal.remove());
   setReady(true);request();
  }catch{if(!disposed){setCPU(true);setNotice('Kartenansicht automatisch angepasst.');}}})();
  return()=>{savedCamera.current=camera();disposed=true;clearTimeout(idle);clearTimeout(hoverTimer);cancelAnimationFrame(raf);cleanups.forEach(fn=>fn());worker.terminate();workerRef.current=null;canvas.destroy();renderer.current=null;view?.destroy();map?.destroy();tiles.forEach(t=>t.remove());controller.current=null;setReady(false);};
 },[cpu]);
 useEffect(()=>{workerRef.current?.postMessage({type:'data',rivers,stations});},[rivers]);
 useEffect(()=>{workerRef.current?.postMessage({type:'stations',stations});},[stations]);
 useEffect(()=>{renderer.current?.update(options.speed,options.velocityMode,options.assumedVelocity,options.waveStyle,visibleStations,options.stations);},[options.speed,options.velocityMode,options.assumedVelocity,options.waveStyle,visibleStations,options.stations]);
 useEffect(()=>{controller.current?.request();},[options.comparisonBasis,options.mode,options.area,options.minQ,options.inferComparison,options.stations,options.labels,visibleStations]);
 useEffect(()=>{controller.current?.basemap(options.basemap);},[options.basemap,ready]);
 useEffect(()=>{if(selected&&ready)controller.current?.select(selected);},[ready,selectedId,selected?.longitude,selected?.latitude]);
 return <section ref={root} className="flow-map" aria-label="Schweizer Flussnetz – clientseitig gerendert">
  {cpu===false&&<arcgis-map ref={mapElement} center="8.2,46.82" zoom="7.5" class="calcite-mode-dark"><arcgis-zoom slot="top-left"/><arcgis-home slot="top-left"/><arcgis-compass slot="top-left"/><arcgis-scale-bar slot="bottom-left" unit="metric"/></arcgis-map>}
  <div ref={background} className="cpu-basemap" style={{display:cpu?'block':'none'}}/>
  <div className="river-canvases"><canvas ref={staticCanvas} aria-label="Feines Schweizer Gewässernetz"/><canvas ref={motionCanvas} aria-hidden="true"/></div>
  {cpu&&<div className="cpu-map-tools"><calcite-button icon-start="plus" appearance="solid" onClick={()=>controller.current?.zoom(1)} aria-label="Vergrössern"/><calcite-button icon-start="minus" onClick={()=>controller.current?.zoom(-1)} aria-label="Verkleinern"/><calcite-button icon-start="home" onClick={()=>controller.current?.home()} aria-label="Schweiz anzeigen"/></div>}
  {!ready&&<div className="map-loading"><calcite-loader label="Karte wird geladen"/></div>}
  <div className="map-caption"><span className="live-dot"/>SCHWEIZER FLUSSNETZ <span>{source}</span></div>
  <div className="map-guide">Fluss anklicken · Details entdecken <span>{stats?`${stats.drawn.toLocaleString('de-CH')} Abschnitte · Zoom ${stats.zoom.toFixed(1)} / 23 · Details werden regional nachgeladen`:'Detailnetz wird vorbereitet …'}</span></div>
  {(hover||notice)&&<div className="flow-hover" role="status">{hover||notice}</div>}
  <div className="flow-legend" aria-label="Flusslegende"><div className="legend-title">{options.mode==='condition'?(options.comparisonBasis==='monthly'?'24h-Abfluss / historisches Monatsmittel':'Offizielle BAFU-Tagesklasse'):'Abfluss · m³/s'}</div><div className="legend-ramp">{(options.mode==='condition'?Object.values(STATUS).map(s=>s.color):Q_COLORS).map((color:string,i:number)=><span key={color}><i style={{background:color}}/>{options.mode==='condition'?(options.comparisonBasis==='monthly'?['< 50 %','50–80 %','80–120 %','120–200 %','> 200 %','Ohne Referenz'][i]:Object.values(STATUS)[i].short):['< 1','1–5','5–25','25–100','100–500','≥ 500'][i]}</span>)}</div>
   {options.mode==='condition'?<p><b>{stats?.direct??0} stationsbezogen</b> · {stats?.derived??0} entlang desselben Gewässers abgeleitet (gestrichelt) · {stats?.missing??0} ohne belastbaren Vergleich</p>:<p>Breite = Abfluss Q; ohne Q Breite nach Flussordnung. Messwerte und Modell-MQ sind in den Details getrennt ausgewiesen.</p>}
   <small>Bewegung {options.velocityMode==='auto'?'aus v-Feld, Q/MQ-Proxy oder Annahme':options.velocityMode==='data'?'nur aus v-Feld':'mit angenommener Durchschnittsgeschwindigkeit'} · Querwellen folgen der Flussrichtung · Pause während Navigation</small>
  </div>
  <span className="map-attribution">© swisstopo · BAFU · Kanton Zürich · Esri {cpu?'(Basiskarte)':''}</span>
 </section>;
}
