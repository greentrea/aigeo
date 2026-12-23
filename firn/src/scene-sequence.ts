import {acquisitions,traces} from './sequence-data';
import {abortable,waitForFrame} from './history-playback';
import type {SceneController} from './scene';

export const flights=['1950','1970','1977','1986','1999','2008','2014','2017','2020','2023'];
export const captures=acquisitions.map(id=>id.split('_')[2]);
const bounds={
 retreat:[891682.1518,5843374.1924,898788.2483,5847833.6305],
 flow:[892444.1402,5847745.1429,904644.1402,5859945.1429]
};
type Kind=keyof typeof bounds;
// The optical axis points up the valley. Keep the dated frame registered
// on the terrain and allow users to steer the same 3D camera at any time.
export function sequenceCamera(kind:Kind,width:number,height:number){
 const w=Math.max(width,120),h=Math.max(height,120),diagonal=Math.hypot(w,h);
 const [lon,lat,elevation,heading,tilt,fov,distance]=kind==='retreat'
   ?[8.039,46.4034,1640,w<h?37:7,50,34,Math.min(5100*diagonal/w,2350*diagonal/h,5100)]
   :[8.0745,46.452,2290,358,56,37,Math.min(6600*diagonal/w,4800*diagonal/h,7000)];
 const deg=Math.PI/180,ground=distance*Math.sin(tilt*deg);
 return {heading,tilt,fov,position:{
  longitude:lon-ground*Math.sin(heading*deg)/(111320*Math.cos(lat*deg)),
  latitude:lat-ground*Math.cos(heading*deg)/111150,z:elevation+distance*Math.cos(tilt*deg),spatialReference:{wkid:4326}
 }};
}
export function captureDate(id:string){
 return id.length===4?id:id.slice(0,4)+'-'+id.slice(4,6)+'-'+id.slice(6);
}
export function caption(dates:string[],i:number){
 const date=captureDate(dates[i]);
 const text=date.length===4?date:new Date(date).toLocaleDateString('en-GB',{timeZone:'UTC',day:'numeric',month:'short',year:'numeric'});
 if(i===0)return {text,gap:'First image'};
 const prev=captureDate(dates[i-1]);
 return {text,gap:date.length===4?'+'+(Number(date)-Number(prev))+' years':'+'+Math.round((Date.parse(date)-Date.parse(prev))/86400000)+' days'};
}

const get=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T;
const tick=()=>new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()));
const url=(stamp:string)=>new URL('./imagery/'+stamp+'.webp',document.baseURI).href;

// The two reels use the existing 3D view, with one ground image and a
// second, upcoming image. No imagery requests are made in the constructor.
export class SceneSequence {
 private kind:Kind='retreat';
 private dates=flights;
 private index=-1;
 private running=false;
 private version=0;
 private timer=0;
 private steps=new Map<number,{layer:any,ready:Promise<void>}>();
 private controller:AbortController|null=null;
 private trail:any;
 private before:any;
 private sdk:any;
 get active(){return !!this.controller}
 constructor(private scene:SceneController,private layout:()=>void,private playingChanged:(active:boolean)=>void){
  get('seq-toggle').onclick=()=>this.toggle();
  get('seq-close').onclick=()=>this.close();
  get('seq-prev').onclick=()=>this.seek(this.index-1);
  get('seq-next').onclick=()=>this.seek(this.index+1);
  get<HTMLInputElement>('seq-slider').oninput=e=>this.seek(+(e.target as HTMLInputElement).value);
  get('seq-rate').onchange=()=>{if(this.running&&this.index>=0)this.schedule()};
  get('seq-motion').onchange=()=>this.drawFlow();
  document.addEventListener('keydown',e=>{if(this.active&&e.key==='Escape')this.close()});
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&this.active&&this.running)this.toggle()});
  window.addEventListener('pagehide',()=>this.close());
 }
 async start(kind:Kind){
  if(this.active||!this.scene.ready)return;
  const {view}=this.scene;
  view.animation?.stop();
  this.scene.sequenceActive=true;
  const layers=[this.scene.points,this.scene.stakes,this.scene.selected,this.scene.outline].filter(Boolean);
  this.before={camera:view.camera.clone(),padding:{...view.padding},visibility:layers.map(layer=>[layer,layer.visible])};
  for(const layer of layers)layer.visible=false;
  this.kind=kind;this.dates=kind==='retreat'?flights:captures;
  const controller=this.controller=new AbortController(),signal=controller.signal;
  this.playingChanged(true);
  document.body.classList.add('sequence-on');
  get('scene-sequence').hidden=false;
  get('seq-close').focus({preventScroll:true});
  get('seq-title').textContent=kind==='retreat'?'Aletsch · Retreat':'Aletsch · Ice flow';
  get('seq-legend').hidden=kind!=='flow';
  get('seq-credit').textContent=kind==='retreat'?'SWISSIMAGE flights © swisstopo':'Sentinel-2 · Copernicus';
  const link=get<HTMLAnchorElement>('seq-credit');
  link.href=kind==='retreat'?'https://www.swisstopo.admin.ch/en/timetravel-aerial-images':'https://earth-search.aws.element84.com/v1/collections/sentinel-2-l2a/items/'+acquisitions[0];
  const axis=get<HTMLInputElement>('seq-slider');
  axis.max=String(this.dates.length-1);axis.value='0';
  get('seq-start').textContent=this.dates[0].slice(0,4);
  get('seq-end').textContent=this.dates.at(-1)!.slice(0,4);
  get('seq-date').textContent='Preparing…';get('seq-gap').textContent='';
  this.index=-1;this.running=true;this.controls();
  this.layout();
  try{
   const [MediaLayer,ImageElement,ExtentAndRotationGeoreference,Extent]=await abortable(window.$arcgis.import([
      '@arcgis/core/layers/MediaLayer.js','@arcgis/core/layers/support/ImageElement.js',
      '@arcgis/core/layers/support/ExtentAndRotationGeoreference.js','@arcgis/core/geometry/Extent.js'
   ]) as Promise<any[]>,signal);
   this.sdk={MediaLayer,ImageElement,ExtentAndRotationGeoreference,Extent};
   await tick();await tick();signal.throwIfAborted();
   this.frameCamera();
   const handle=this.scene.modules.reactiveUtils.watch(()=>view.interacting,(active:boolean)=>{
    if(active&&this.running&&this.index>=0)this.toggle();
   });
   signal.addEventListener('abort',()=>handle.remove(),{once:true});
   await this.paint(0);
  }catch(e:any){if(!signal.aborted)this.error(e)}
 }
 frameCamera(){
  const {view,modules}=this.scene,pad=view.padding;
  const w=view.width-pad.left-pad.right,h=view.height-pad.top-pad.bottom;
  view.animation?.stop();
  view.camera=new modules.Camera(sequenceCamera(this.kind,w,h));
 }
 private controls(){
  const ready=this.index>=0;
  get<HTMLButtonElement>('seq-toggle').disabled=!ready;
  get('seq-toggle').textContent=this.running?'Pause':this.index===this.dates.length-1?'Replay':'Play';
  get<HTMLButtonElement>('seq-prev').disabled=!ready||this.index===0;
  get<HTMLButtonElement>('seq-next').disabled=!ready||this.index===this.dates.length-1;
  get<HTMLInputElement>('seq-slider').disabled=!ready;
 }
 private toggle(){
  if(this.index<0)return;
  clearTimeout(this.timer);
  this.running=!this.running;
  if(this.running)void this.paint((this.index+1)%this.dates.length);
  else {++this.version;get<HTMLInputElement>('seq-slider').value=String(this.index)}
  this.controls();
 }
 private schedule(){
  clearTimeout(this.timer);
  if(this.index===this.dates.length-1){this.running=false;this.controls();return}
  const ms=Number(get<HTMLSelectElement>('seq-rate').value);
  this.timer=window.setTimeout(()=>this.paint(this.index+1),ms);
 }
 private seek(i:number){
  clearTimeout(this.timer);this.running=false;this.controls();
  if(i>=0&&i<this.dates.length)void this.paint(i);
 }
 private drop(i:number){
  const entry=this.steps.get(i);
  if(entry){this.scene.map.remove(entry.layer);entry.layer.destroy();this.steps.delete(i)}
 }
 private prepare(i:number){
  const existing=this.steps.get(i);
  if(existing)return existing.ready;
  const signal=this.controller!.signal;
  const {MediaLayer,ImageElement,ExtentAndRotationGeoreference,Extent}=this.sdk;
  const [xmin,ymin,xmax,ymax]=bounds[this.kind];
  const element=new ImageElement({image:url(this.dates[i]),georeference:new ExtentAndRotationGeoreference({
    extent:new Extent({xmin,ymin,xmax,ymax,spatialReference:{wkid:3857}})
  })});
  const layer=new MediaLayer({source:[element],opacity:.001,listMode:'hide',title:'Aletsch · '+captureDate(this.dates[i]),copyright:get('seq-credit').textContent});
  this.scene.map.add(layer);
  const ready=(async()=>{
    await abortable(element.load(),signal,25000);
    const lv:any=await abortable(this.scene.view.whenLayerView(layer),signal,25000);
    await tick();await tick();
    await waitForFrame(()=>!lv.updating&&!lv.suspended,signal,18000,50);
  })();
  this.steps.set(i,{layer,ready});
  return ready;
 }
 private async paint(i:number){
  const version=++this.version;
  for(const old of this.steps.keys())if(old!==i&&old!==this.index)this.drop(old);
  try{
   await this.prepare(i);
   if(!this.active||version!==this.version)return;
   const previous=this.index;
   const layer=this.steps.get(i)!.layer;
   layer.opacity=1;
   if(previous!==i&&previous>=0)this.drop(previous);
   this.index=i;
   const label=caption(this.dates,i);
   get('seq-date').textContent=label.text;
   get('seq-gap').textContent=label.gap+' · '+(i+1)+' / '+this.dates.length;
   if(this.kind==='flow')get<HTMLAnchorElement>('seq-credit').href='https://earth-search.aws.element84.com/v1/collections/sentinel-2-l2a/items/'+acquisitions[i];
   const slider=get<HTMLInputElement>('seq-slider');
   slider.value=String(i);slider.setAttribute('aria-valuetext',label.text);
   this.drawFlow();this.controls();
   if(this.running){
    if(i+1<this.dates.length)void this.prepare(i+1).catch(()=>{});
    this.schedule();
   }
  }catch(e:any){if(this.active&&version===this.version)this.error(e)}
 }
 private drawFlow(){
  if(this.kind!=='flow'||this.index<0)return;
  const {GraphicsLayer,Graphic,Point}=this.scene.modules;
  if(!this.trail){
   this.trail=new GraphicsLayer({title:'Illustrative paths · 2023 ITS_LIVE',elevationInfo:{mode:'on-the-ground'}});
   this.scene.map.add(this.trail);
  }
  this.trail.removeAll();
  if(!get<HTMLInputElement>('seq-motion').checked)return;
  this.scene.map.reorder(this.trail,this.scene.map.layers.length-1);
  const spatialReference={wkid:4326};
  for(const trace of traces){
   const pts=trace.path.slice(0,this.index+1);
   if(this.index>0){
    const geometry={type:'polyline',paths:[pts],spatialReference};
    for(const [width,color] of [[3.5,'#163448'],[1.5,'#5ef5eb']]){
     this.trail.add(new Graphic({geometry,symbol:{type:'simple-line',color,width}}));
    }
   }
   const [longitude,latitude]=pts.at(-1)!;
   this.trail.add(new Graphic({geometry:new Point({longitude,latitude,spatialReference}),symbol:{type:'simple-marker',size:8,color:'#54fcf0',outline:{color:'#10344b',width:1.5}}}));
  }
 }
 private error(e:Error){
  console.warn('Aletsch imagery',e);
  this.running=false;this.controls();
  for(const i of this.steps.keys())if(i!==this.index)this.drop(i);
  get('seq-gap').textContent='Image unavailable. Close and retry.';
  if(this.index<0)get('seq-date').textContent='No image';
 }
 close(){
  if(!this.controller)return;
  clearTimeout(this.timer);++this.version;
  this.controller.abort();this.controller=null;
  for(const i of this.steps.keys())this.drop(i);
  if(this.trail){this.scene.map.remove(this.trail);this.trail.destroy();this.trail=null}
  this.scene.view.animation?.stop();
  this.scene.sequenceActive=false;
  get('scene-sequence').hidden=true;
  document.body.classList.remove('sequence-on');
  for(const [layer,visible] of this.before.visibility)layer.visible=visible;
  this.scene.view.padding=this.before.padding;
  this.scene.view.camera=this.before.camera;
  void this.scene.updateViewImagery().catch(console.warn);
  this.playingChanged(false);
  if(document.activeElement===document.body||get('scene-sequence').contains(document.activeElement))get('play-'+this.kind).focus({preventScroll:true});
  this.before=null;this.layout();
 }
}
