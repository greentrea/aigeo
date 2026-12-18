import type {ImageryEpoch} from './imagery-navigation';
import type {OutlineEpoch} from './outline-time';

export interface HistoryFrame {
  year:number;recordYear:number|null;imagery:ImageryEpoch|null;outline:OutlineEpoch|null;
  imageryBeforeArchive:boolean;
}
/** Yearly playback uses the last available release; date pickers retain every release. */
export function yearlyImagery(epochs:ImageryEpoch[]):ImageryEpoch[]{
 const years=new Map<number,ImageryEpoch>();for(const epoch of epochs)if(!years.has(epoch.year)||years.get(epoch.year)!.date<epoch.date)years.set(epoch.year,epoch);
 return[...years.values()].sort((a,b)=>a.year-b.year);
}
/** Hold real, dated evidence; never interpolate observations or advance to a future image. */
export function historyFrames(records:number[],imagery:ImageryEpoch[],outlines:OutlineEpoch[],from?:number,to?:number):HistoryFrame[]{
  const years=[...new Set([...records,...imagery.map(e=>e.year),...outlines.map(e=>e.year)])].filter(y=>Number.isInteger(y)&&y>=1000&&y<=2100).sort((a,b)=>a-b);
  const images=[...imagery].sort((a,b)=>a.date.localeCompare(b.date));
  const surveys=[...outlines].sort((a,b)=>a.date.localeCompare(b.date));
  const result:HistoryFrame[]=[];
  for(const year of years){
    if(year<(from??-Infinity)||year>(to??Infinity))continue;
    const dates=images.filter(e=>e.year===year);
    const held=images.filter(e=>e.year<=year).at(-1)??images[0]??null;
    for(const image of dates.length?dates:[held])result.push({year,recordYear:records.filter(y=>y<=year).sort((a,b)=>a-b).at(-1)??null,imagery:image,outline:surveys.filter(e=>e.year<=year).at(-1)??null,imageryBeforeArchive:!!image&&image.year>year});
  }
  return result;
}
export function remainingHistory(frames:HistoryFrame[],year:number){
  const index=frames.findIndex(frame=>frame.year>=year);
  return frames.slice(index<0||year>=frames.at(-1)!.year?0:index);
}
export function rangeHistory(records:number[],imagery:ImageryEpoch[],outlines:OutlineEpoch[],range:string,from?:number,to?:number){
 if(range==='early'||range==='recent'){
   imagery=imagery.filter(item=>range==='early'?item.year<=2014:item.year>=2015);
   range='imagery';
 }
 const allowed=new Set(range==='imagery'?imagery.map(epoch=>epoch.year):range==='records'?records:range==='outlines'?outlines.map(epoch=>epoch.year):[]);
 return historyFrames(records,imagery,outlines,from,to).filter(frame=>range==='all'||allowed.has(frame.year));
}
export function abortError(){return new DOMException('Cancelled','AbortError');}
export function abortable<T>(promise:Promise<T>,signal:AbortSignal,timeout:number|null=45000):Promise<T>{return new Promise((resolve,reject)=>{
  if(signal.aborted){reject(abortError());return;}
  const end=()=>{clearTimeout(timer);signal.removeEventListener('abort',stop);};
  const stop=()=>{end();reject(abortError());};
  const timer=timeout===null?undefined:setTimeout(()=>{end();reject(Error('Loading timed out. Check the source service and retry.'));},timeout);
  signal.addEventListener('abort',stop,{once:true});promise.then(v=>{end();resolve(v);},e=>{end();reject(e);});
});}
export function pause(ms:number,signal?:AbortSignal){return new Promise<void>((resolve,reject)=>{
  if(signal?.aborted){reject(abortError());return;}
  const stop=()=>{clearTimeout(timer);signal?.removeEventListener('abort',stop);reject(abortError());};
  const timer=setTimeout(()=>{signal?.removeEventListener('abort',stop);resolve();},ms);signal?.addEventListener('abort',stop,{once:true});
});}
/** Poll a rendering condition with a deadline and cancellation, without busy-waiting. */
export async function waitForFrame(ready:()=>boolean,signal:AbortSignal,timeout=45000,step=80){
  const start=Date.now();let settled=0;
  while(true){signal.throwIfAborted();if(ready()){if(++settled===2)return;}else settled=0;
    if(Date.now()-start>timeout)throw Error('The view did not finish loading. Try a smaller view or check the data services.');
    await pause(step,signal);
  }
}
export class HistoryPlayer {
  private controller:AbortController|null=null;
  get playing(){return !!this.controller;}
  stop(){this.controller?.abort();this.controller=null;}
  async play(frames:HistoryFrame[],apply:(frame:HistoryFrame,signal:AbortSignal)=>Promise<void>,interval:number,onState:(playing:boolean)=>void){
    this.stop();const controller=new AbortController();this.controller=controller;onState(true);
    try{for(let i=0;i<frames.length;i++){controller.signal.throwIfAborted();const start=performance.now();await apply(frames[i],controller.signal);
      if(typeof requestAnimationFrame==='function')await abortable(new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))),controller.signal,null);
      if(i<frames.length-1)await pause(Math.max(0,interval-(performance.now()-start)),controller.signal);}}
    finally{if(this.controller===controller){this.controller=null;onState(false);}}
  }
}
