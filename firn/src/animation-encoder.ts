import {assetUrl} from './asset-url';
import {abortable,pause} from './history-playback';
export function videoMime(){
 if(typeof MediaRecorder==='undefined')return null;
 return ['video/webm;codecs=vp8','video/webm;codecs=vp9','video/webm','video/mp4'].find(t=>MediaRecorder.isTypeSupported(t))??null;
}
export class GifFrames {
 private worker=new Worker(assetUrl('/export-worker.js'),{type:'module'});private sequence=0;
 private pending=new Map<number,{resolve:(v:any)=>void;reject:(e:any)=>void}>();
 constructor(){this.worker.onmessage=({data})=>{const job=this.pending.get(data.id);if(!job)return;this.pending.delete(data.id);data.error?job.reject(Error(data.error)):job.resolve(data);};this.worker.onerror=e=>{for(const job of this.pending.values())job.reject(Error(e.message||'GIF encoder failed.'));this.pending.clear();};}
 private request(data:any,transfer:Transferable[],signal:AbortSignal){const id=++this.sequence;return abortable(new Promise<any>((resolve,reject)=>{this.pending.set(id,{resolve,reject});this.worker.postMessage({...data,id},transfer);}),signal);}
 async add(canvas:HTMLCanvasElement,fps:number,signal:AbortSignal){const pixels=canvas.getContext('2d')!.getImageData(0,0,canvas.width,canvas.height);await this.request({type:'frame',pixels:pixels.data.buffer,width:canvas.width,height:canvas.height,delay:1000/fps},[pixels.data.buffer as ArrayBuffer],signal);}
 async finish(signal:AbortSignal){const result=await this.request({type:'finish'},[],signal);return new Blob([result.bytes],{type:'image/gif'});}
 close(){this.worker.terminate();this.pending.clear();}
}
export async function encodeVideo(frames:Blob[],width:number,height:number,fps:number,signal:AbortSignal,progress:(count:number)=>void){
 const mime=videoMime();if(!mime)throw Error('Video recording is unavailable in this browser. Choose GIF.');
 const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;const ctx=canvas.getContext('2d')!;
 const first=await createImageBitmap(frames[0]);ctx.drawImage(first,0,0);first.close();
 const stream=canvas.captureStream(fps),chunks:Blob[]=[];const recorder=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:4000000});
 const finished=new Promise<Blob>((resolve,reject)=>{recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};recorder.onerror=()=>reject(Error('Video encoding failed. Choose GIF.'));recorder.onstop=()=>resolve(new Blob(chunks,{type:mime}));});
 // Keep a rejection handler installed even if capture is cancelled before stop.
 void finished.catch(()=>{});
 try{
  recorder.start();
  for(let i=0;i<frames.length;i++){signal.throwIfAborted();const bitmap=await createImageBitmap(frames[i]);ctx.drawImage(bitmap,0,0);bitmap.close();progress(i+1);await pause(1000/fps,signal);}
  recorder.stop();return await abortable(finished,signal,20000);
 }finally{if(recorder.state!=='inactive')recorder.stop();stream.getTracks().forEach(track=>track.stop());canvas.width=canvas.height=1;}
}
