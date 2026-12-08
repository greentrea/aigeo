import {HistoryFrame,pause} from './history-playback';
import {GifFrames,encodeVideo,videoMime} from './animation-encoder';
export interface ExportAdapter {
 frames:(from:number,to:number)=>HistoryFrame[];
 save:()=>unknown;restore:(value:any)=>Promise<void>;
 apply:(frame:HistoryFrame,signal:AbortSignal)=>Promise<void>;
 capture:(width:number,height:number)=>Promise<HTMLCanvasElement>;
 caption:(frame:HistoryFrame)=>{name:string;data:string;imagery:string;outline:string;credit:string};
 viewport:()=>string;
}
export interface AnimationExportOptions{kind?:'history'|'prediction';fps?:number;prefix?:string}
const png=(canvas:HTMLCanvasElement)=>new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('Could not encode frame.')),'image/png'));
export function sampleFrames(frames:HistoryFrame[],step:number){if(step<=1)return frames;let last=-Infinity;return frames.filter((frame,i)=>{if(frame.year>=last+step||i===frames.length-1){last=frame.year;return true;}return false;});}
export class AnimationExport {
 private controller:AbortController|null=null;private url:string|null=null;private options:AnimationExportOptions={};
 constructor(private dialog:HTMLDialogElement,private adapter:ExportAdapter){
  dialog.querySelector('#export-start')!.addEventListener('click',()=>void this.run());
  dialog.querySelector('#export-cancel')!.addEventListener('click',()=>{if(this.controller)this.controller.abort();else dialog.close();});
  dialog.addEventListener('cancel',event=>{if(this.controller){event.preventDefault();this.controller.abort();}});
  dialog.querySelectorAll('input,select').forEach(e=>e.addEventListener('change',()=>this.describe()));
 }
 open(from:number,to:number,options:AnimationExportOptions={}){
  this.options=options;
  this.dialog.querySelector('#export-title')!.textContent=options.kind==='prediction'?'Export a prediction animation':'Export a glacier animation';
  this.dialog.querySelector('#export-description')!.textContent=options.kind==='prediction'?'Animate the selected scenario using its published footprints and values. The current imagery and camera stay fixed. Source years, scenario and credits are included.':'Render the current view with its measurements, dated imagery and outlines. Older imagery stays until a newer dated image is available. Source dates and credits are included.';
  (this.dialog.querySelector('#export-fps') as HTMLSelectElement).value=String(options.fps??4);
  (this.dialog.querySelector('#export-from') as HTMLInputElement).value=String(from);(this.dialog.querySelector('#export-to') as HTMLInputElement).value=String(to);
  const video=this.dialog.querySelector<HTMLOptionElement>('option[value="video"]')!;video.disabled=!videoMime();this.describe();this.dialog.showModal();
 }
 private settings(){const value=(id:string)=>Number((this.dialog.querySelector('#'+id) as HTMLInputElement).value);return{from:value('export-from'),to:value('export-to'),step:value('export-step'),width:value('export-width'),fps:value('export-fps'),format:(this.dialog.querySelector('#export-format') as HTMLSelectElement).value};}
 private describe(){const s=this.settings();const count=sampleFrames(this.adapter.frames(s.from,s.to),s.step).length;this.status(`${count} ${this.options.kind==='prediction'?'scenario':'dated'} frames · ${(count/s.fps).toFixed(1)} seconds at ${s.fps} frames/second. Each frame waits for visible layers. ${this.options.kind==='prediction'?'Imagery stays fixed.':'Actual source dates are included.'}`);}
 private status(text:string){this.dialog.querySelector('#export-status')!.textContent=text;}
 private async run(){
  if(this.controller)return;const s=this.settings();let gif:GifFrames|null=null,snapshot:unknown;const frames=sampleFrames(this.adapter.frames(s.from,s.to),s.step);
  if(!frames.length||!Number.isInteger(s.from)||!Number.isInteger(s.to)||s.from>s.to){this.status('Choose a valid date range with available evidence.');return;}
  const limit=s.format==='gif'?500:180;if(frames.length>limit){this.status(`${frames.length} frames exceeds the ${limit}-frame limit. Shorten the date range or increase the year step.`);return;}
  const controller=new AbortController();this.controller=controller;const signal=controller.signal;
  const progress=this.dialog.querySelector<HTMLProgressElement>('#export-progress')!;progress.max=frames.length;progress.value=0;progress.hidden=false;
  this.dialog.querySelectorAll<HTMLInputElement>('input,select,#export-start').forEach(e=>e.disabled=true);
  const link=this.dialog.querySelector<HTMLAnchorElement>('#export-download')!;link.hidden=true;if(this.url){URL.revokeObjectURL(this.url);this.url=null;}
  const viewport=this.adapter.viewport(),width=s.width,height=Math.round(width*9/16),footer=92;
  const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height+footer;const ctx=canvas.getContext('2d')!;
  const files:Blob[]=[];let bytes=0;
  try{
    snapshot=this.adapter.save();if(s.format==='gif')gif=new GifFrames();
    for(let i=0;i<frames.length;i++){
      signal.throwIfAborted();if(this.adapter.viewport()!==viewport)throw Error('The view was resized. Start the export again for a fixed view.');
      this.status(`Loading frame ${i+1}/${frames.length} · ${frames[i].year}…`);
      await this.adapter.apply(frames[i],signal);signal.throwIfAborted();
      const picture=await this.adapter.capture(width,height);ctx.drawImage(picture,0,0,width,height);picture.width=picture.height=1;
      const c=this.adapter.caption(frames[i]);ctx.fillStyle='#102c3e';ctx.fillRect(0,height,width,footer);ctx.fillStyle='#f0f4ee';ctx.font='600 17px sans-serif';ctx.fillText(`FIRN · WGMS | ${c.name} | ${frames[i].year}`,12,height+23,width-24);ctx.font='12px sans-serif';ctx.fillText(c.data+' · '+c.imagery,12,height+43,width-24);ctx.fillText(c.outline+' · Terrain: multi-date context',12,height+62,width-24);ctx.fillText(c.credit,12,height+81,width-24);
      if(gif)await gif.add(canvas,s.fps,signal);
      else{const file=await png(canvas);bytes+=file.size;if(bytes>80*1024*1024)throw Error('Animation frames exceed 80 MB. Choose a smaller resolution or date range.');files.push(file);}
      progress.value=i+1;await pause(0,signal);
    }
    this.status('Encoding animation…');
    const blob=gif?await gif.finish(signal):await encodeVideo(files,canvas.width,canvas.height,s.fps,signal,i=>{progress.value=i;this.status(`Encoding video ${i}/${frames.length}…`);});
    signal.throwIfAborted();this.url=URL.createObjectURL(blob);link.href=this.url;link.download=`${this.options.prefix??'FIRN-WGMS'}-${s.from}-${s.to}.${blob.type.startsWith('image/')?'gif':blob.type.includes('mp4')?'mp4':'webm'}`;link.hidden=false;link.textContent='Download '+(s.format==='gif'?'GIF':'video');this.status(`${frames.length} complete frames ready. Download the animation below.`);
  }catch(e:any){this.status(e.name==='AbortError'?'Export cancelled.':e.name==='SecurityError'?'This imagery provider prevents image export. Use a provider that permits cross-origin tile export.':e.message||String(e));}
  finally{gif?.close();canvas.width=canvas.height=1;files.length=0;
    try{if(snapshot!==undefined)await this.adapter.restore(snapshot);}catch{this.status('The initial view could not be restored. Reload the viewer.');}
    this.controller=null;this.dialog.querySelectorAll<HTMLInputElement>('input,select,#export-start').forEach(e=>e.disabled=false);
  }
 }
}
