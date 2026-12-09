import {abortable, pause} from './history-playback';

export interface ImagerySource {key:string;urlTemplate:string;title:string;year:number;copyright:string;maxLevel?:number}
export interface TileAddress {level:number;row:number;col:number}
export const imageTileUrl=(template:string,tile:TileAddress)=>template.replace('{level}',String(tile.level)).replace('{row}',String(tile.row)).replace('{col}',String(tile.col));
export function webMercatorTiles(maxLevel:number){return{size:[256,256],dpi:96,origin:{x:-20037508.342789244,y:20037508.342789244},spatialReference:{wkid:3857},lods:Array.from({length:maxLevel+1},(_,level)=>({level,resolution:156543.03392804097/2**level,scale:591657527.591555/2**level}))};}
const SWISS_BOUNDS=[5.140242,45.398181,11.47757,48.230651];
export function swissImageExtent(){const x=(lon:number)=>lon*20037508.342789244/180,y=(lat:number)=>Math.log(Math.tan(Math.PI/4+lat*Math.PI/360))*6378137;return{xmin:x(SWISS_BOUNDS[0]),ymin:y(SWISS_BOUNDS[1]),xmax:x(SWISS_BOUNDS[2]),ymax:y(SWISS_BOUNDS[3]),spatialReference:{wkid:3857}};}
export function swissTileCovered(level:number,col:number,row:number){
 const n=2**level,x=(lon:number)=>(lon+180)/360*n,y=(lat:number)=>(1-Math.asinh(Math.tan(lat*Math.PI/180))/Math.PI)/2*n;
 return col+1>=x(SWISS_BOUNDS[0])&&col<=x(SWISS_BOUNDS[2])&&row+1>=y(SWISS_BOUNDS[3])&&row<=y(SWISS_BOUNDS[1]);
}

/** Keep the complete prepared AOI compressed; bound only decoded images/GPU memory. */
export class ImageryTileCache {
 private entries=new Map<string,Promise<HTMLImageElement>>();
 private prepared=new Map<string,Promise<Blob>>();
 private ready=new Set<string>();
 private objectUrls=new Map<string,string>();
 constructor(readonly limit=256,private loader:(url:string,blob?:Blob)=>Promise<HTMLImageElement>=loadImage,private blobLoader:(url:string,priority?:RequestPriority)=>Promise<Blob>=loadImageBlob){}
 get size(){return this.entries.size;}
 has(url:string){return this.entries.has(url);}
 clear(){this.entries.clear();this.prepared.clear();this.ready.clear();for(const source of this.objectUrls.values())URL.revokeObjectURL(source);this.objectUrls.clear();}
 isPrepared(url:string){return this.ready.has(url);}
 preparedBlob(url:string){return this.prepared.get(url);}
 sourceUrl(url:string){const pending=this.blob(url);return pending.then(blob=>{if(this.prepared.get(url)!==pending)return url;let source=this.objectUrls.get(url);if(!source){source=URL.createObjectURL(blob);this.objectUrls.set(url,source);}return source;});}
 private blob(url:string,priority:RequestPriority='high'){
  let pending=this.prepared.get(url);
  if(!pending){pending=this.blobLoader(url,priority);this.prepared.set(url,pending);const entry=pending;pending.then(()=>{if(this.prepared.get(url)===entry)this.ready.add(url);},()=>{if(this.prepared.get(url)===entry)this.prepared.delete(url);});}
  return pending;
 }
 async prepare(url:string,signal:AbortSignal){
  signal.throwIfAborted();return abortable(this.blob(url,'low'),signal,20000);
 }
 async load(url:string,signal?:AbortSignal):Promise<HTMLImageElement>{
  signal?.throwIfAborted();
  let pending=this.entries.get(url);
  if(pending){this.entries.delete(url);this.entries.set(url,pending);}
  else{
   const blob=this.prepared.get(url)??(this.loader===loadImage?this.blob(url):null);pending=blob?blob.then(value=>this.loader(url,value)):this.loader(url);this.entries.set(url,pending);
   pending.catch(()=>{if(this.entries.get(url)===pending)this.entries.delete(url);});
   while(this.entries.size>this.limit)this.entries.delete(this.entries.keys().next().value!);
  }
  return signal?abortable(pending,signal,20000):pending;
 }
}
let emptyTile:Promise<Blob>|null=null;
function transparentTile(){return emptyTile??=new Promise<Blob>(resolve=>{const canvas=document.createElement('canvas');canvas.width=canvas.height=256;canvas.toBlob(blob=>resolve(blob!),'image/png');});}
async function loadImageBlob(url:string,priority:RequestPriority='high'):Promise<Blob>{
 const swiss=url.match(/\/(?:ch\.swisstopo\.)?swissimage-product\/default\/\d+\/3857\/(\d+)\/(\d+)\/(\d+)\.jpeg/);
 if(swiss&&!swissTileCovered(Number(swiss[1]),Number(swiss[2]),Number(swiss[3])))return transparentTile();
 const response=await fetch(url,{signal:AbortSignal.timeout(15000),priority});
  // Missing mosaic coverage is expected; retain contextual imagery under transparent tiles.
 if(swiss&&(response.status===400||response.status===404||response.status===204))return transparentTile();
 if(!response.ok)throw Error('Imagery service returned '+response.status+'.');return response.blob();
}
async function loadImage(url:string,blob?:Blob):Promise<HTMLImageElement>{
 const objectUrl=URL.createObjectURL(blob??await loadImageBlob(url));
 try{return await decodeImage(objectUrl);}finally{URL.revokeObjectURL(objectUrl);}
}
function decodeImage(url:string){return new Promise<HTMLImageElement>((resolve,reject)=>{
 const image=new Image();image.crossOrigin='anonymous';
 const timer=setTimeout(()=>{image.onload=image.onerror=null;image.src='';reject(Error('Imagery image loading timed out.'));},15000);
 image.onload=()=>{clearTimeout(timer);image.onload=image.onerror=null;resolve(image);};
 image.onerror=()=>{clearTimeout(timer);image.onload=image.onerror=null;reject(Error('An imagery image could not load.'));};image.src=url;
});}

/** Visible map window, including one surrounding tile; never request a whole globe. */
export function imageryWindow(lon:number,lat:number,level:number,width:number,height:number):TileAddress[]{
 const z=Math.max(0,Math.min(19,Math.floor(level))),n=2**z;
 const x=(lon+180)/360*n,y=(1-Math.asinh(Math.tan(Math.max(-85,Math.min(85,lat))*Math.PI/180))/Math.PI)/2*n;
 const result:TileAddress[]=[];
 for(let row=Math.max(0,Math.floor(y-height/512)-1);row<=Math.min(n-1,Math.floor(y+height/512)+1);row++)
  for(let col=Math.floor(x-width/512)-1;col<=Math.floor(x+width/512)+1;col++)result.push({level:z,row,col:((col%n)+n)%n});
 return result.sort((a,b)=>Math.hypot(a.col-x,a.row-y)-Math.hypot(b.col-x,b.row-y));
}
/** Include every visible detail tile and its ancestors used by the 3D renderer. */
export function imageryCoverage(tiles:TileAddress[],parents=false){
 const result=new Map<string,TileAddress>();for(const tile of tiles){let current=tile;while(true){result.set([current.level,current.row,current.col].join('/'),current);if(!parents||!current.level)break;current={level:current.level-1,row:Math.floor(current.row/2),col:Math.floor(current.col/2)};}}
 return[...result.values()];
}
/** Limit the renderer's mixed-detail footprint to the current glacier window. */
export function imageryArea(footprint:TileAddress[],lon:number,lat:number,level:number,width:number,height:number,parents=false){
 const window=imageryWindow(lon,lat,level,width,height),z=window[0].level,n=2**z,cols=new Set(window.map(tile=>tile.col));
 const minRow=Math.min(...window.map(tile=>tile.row)),maxRow=Math.max(...window.map(tile=>tile.row))+1;
 const local=footprint.filter(tile=>{const factor=2**(z-tile.level),x=tile.col*factor,y=tile.row*factor;
  if(y+factor<=minRow||y>=maxRow)return false;
  return[...cols].some(col=>x<col+1&&x+factor>col||x-n<col+1&&x-n+factor>col||x+n<col+1&&x+n+factor>col);
 });
 return imageryCoverage([...window,...local],parents);
}
export function preloadPlan(sources:ImagerySource[],tiles:TileAddress[],year:number){
 const unique=[...new Map(sources.map(source=>[source.key,source])).values()];
 const next=unique.filter(s=>s.year>=year),earlier=unique.filter(s=>s.year<year);
 // At the last date, playback restarts at the beginning.
 const ordered=next.length<=1?[...earlier,...next]:[...next,...earlier];
 return {sources:ordered,tiles};
}
export async function warmImagery(cache:ImageryTileCache,sources:ImagerySource[],tiles:TileAddress[],signal:AbortSignal,onProgress:(done:number,total:number,failed:number)=>void=()=>{},foregroundBusy:()=>boolean=()=>false){
 let cursor=0,failed=0;
 const tasks=[...new Set(sources.flatMap(source=>tiles.map(tile=>{const level=Math.min(tile.level,source.maxLevel??23),factor=2**(tile.level-level);return imageTileUrl(source.urlTemplate,{level,row:Math.floor(tile.row/factor),col:Math.floor(tile.col/factor)});})))];
 const missing=tasks.filter(url=>!cache.isPrepared(url));let done=tasks.length-missing.length;
 onProgress(done,tasks.length,0);
  await Promise.all(Array.from({length:Math.min(4,missing.length)},async()=>{
  while(cursor<missing.length){signal.throwIfAborted();while(foregroundBusy()){await pause(80,signal);}if(cursor>=missing.length)return;const url=missing[cursor++];
   try{await cache.prepare(url,signal);}catch(error:any){if(error.name==='AbortError'||error.message?.includes('429'))throw error;failed++;}
   signal.throwIfAborted();onProgress(++done,tasks.length,failed);
   // Let navigation and playback use the main thread between dates.
   if(done%32===0)await pause(0,signal);
  }
 }));
 return{completed:done-failed,failed,total:tasks.length};
}

/** Fade only after the incoming image is ready; the old image stays opaque below. */
export async function fadeImagery(setOpacity:(opacity:number)=>void,signal:AbortSignal,duration=320){
 if(typeof matchMedia!=='undefined'&&matchMedia('(prefers-reduced-motion: reduce)').matches)duration=0;
 const start=performance.now();
 do{signal.throwIfAborted();const t=duration?Math.min(1,(performance.now()-start)/duration):1;setOpacity(t*t*(3-2*t));if(t===1)return;await pause(16,signal);}while(true);
}
