import {NetworkEngine,type ViewRequest} from '../lib/network-engine';
import {mercator} from '../lib/map-performance';
import {STATUS,fresh} from '../lib/hydrology';
import {stationComparison} from '../lib/hydro-reference';
import type {River,Station} from '../lib/hydrology';
const scope=globalThis as any;
let coarse:River[]=[],stations:Station[]=[],overview:any[]=[],manifest:any=null,engine:NetworkEngine|null=null,last:ViewRequest|null=null;
const tiles=new Map<string,any[]>();let overviewPromise:Promise<void>|null=null,loading=false,revision=0,service=false;
async function jsonAsset(url:string){
 const response=await fetch(url+'.gz');
 if(!response.ok){const fallback=await fetch(url);if(!fallback.ok)throw Error('Netzdatei nicht verfügbar');return fallback.json();}
 const bytes=await response.arrayBuffer(),head=new Uint8Array(bytes,0,Math.min(2,bytes.byteLength));
 if(head[0]===31&&head[1]===139){const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));return JSON.parse(await new Response(stream).text());}
 return JSON.parse(new TextDecoder().decode(bytes));
}
function rebuild(){const all=new Map<number,any>();for(const r of overview)all.set(r.id,r);for(const rows of tiles.values())for(const r of rows)all.set(r.id,r);engine=new NetworkEngine(coarse,service?[]:[...all.values()],stations);scope.postMessage({type:'ready',fine:!service&&!!overview.length,total:engine.segments.length,source:service?'Hydrology_Switzerland':overview.length?'GWN25 · 1:25’000':'HydroRIVERS · Reserve',meta:manifest?.meta});if(last)sendFrame(last);}
function sendFrame(v:ViewRequest){if(!engine)return;const frame=engine.frame(v);const transfers:Transferable[]=[];
 if(typeof OffscreenCanvas!=='undefined'){const dpr=v.dpr??1,canvas=new OffscreenCanvas(Math.ceil(v.width*dpr),Math.ceil(v.height*dpr)),ctx=canvas.getContext('2d')!;ctx.scale(dpr,dpr);ctx.lineCap='round';ctx.lineJoin='round';
  for(let i=frame.paths.length-1;i>=0;i--){const p=frame.paths[i];ctx.beginPath();for(let j=0;j<p.xy.length;j+=2){if(j)ctx.lineTo(p.xy[j],p.xy[j+1]);else ctx.moveTo(p.xy[j],p.xy[j+1]);}ctx.strokeStyle=p.color;ctx.globalAlpha=p.alpha;ctx.lineWidth=p.width;ctx.setLineDash(p.derived?[6,3]:[]);ctx.stroke();}ctx.globalAlpha=1;ctx.setLineDash([]);
  if(v.showStations){const keys=new Set(v.stationKeys??stations.map(s=>s.key));for(const s of stations){if(!keys.has(s.key))continue;const [mx,my]=mercator([s.longitude,s.latitude]),x=v.width/2+(mx-v.cx)/v.resolution,y=v.height/2-(my-v.cy)/v.resolution;if(x<0||y<0||x>v.width||y>v.height)continue;ctx.beginPath();ctx.arc(x,y,3.5,0,Math.PI*2);const comparison=stationComparison(s,v.comparisonBasis??'official');ctx.fillStyle=fresh(s)?STATUS[comparison?.status??s.status].color:'#6e7e8c';ctx.fill();ctx.lineWidth=1.4;ctx.strokeStyle='#122332';ctx.stroke();}}
  if(v.showLabels&&v.resolution<180){const names=new Set<string>(),cells=new Set<string>();ctx.font='11px sans-serif';ctx.textAlign='center';ctx.lineWidth=3;ctx.strokeStyle='#14252e';ctx.fillStyle='#bde8ee';for(const p of [...frame.paths].sort((a,b)=>b.length-a.length)){const name=engine.byId.get(p.id)?.river.properties.NAME;if(!name||names.has(name)||p.length<45||names.size>=22)continue;const i=Math.floor(p.xy.length/4)*2,x=p.xy[i],y=p.xy[i+1]-7,cell=Math.floor(x/110)+','+Math.floor(y/35);if(cells.has(cell))continue;ctx.strokeText(name,x,y);ctx.fillText(name,x,y);names.add(name);cells.add(cell);}}
  frame.bitmap=canvas.transferToImageBitmap();transfers.push(frame.bitmap);
  // Main thread receives only a small movement subset; the full static network
  // remains in the worker-rendered bitmap, without gaps from animation budgets.
  let vertices=0;frame.paths=frame.paths.filter(p=>p.animate&&p.length>=7).sort((a,b)=>b.order-a.order||b.length-a.length).filter(p=>{if(vertices+p.xy.length/2>12000)return false;vertices+=p.xy.length/2;return true;}).slice(0,480);
 }transfers.push(...frame.paths.map(p=>p.xy.buffer));scope.postMessage({type:'frame',frame},transfers);}
function loadOverview(){if(service)return Promise.resolve();return overviewPromise??=(async()=>{try{manifest=await (await fetch('/data/swiss-network/manifest.json')).json();const d=await jsonAsset('/data/swiss-network/'+manifest.overviewUrl);overview=d.rivers;rebuild();}catch{scope.postMessage({type:'notice',message:'Schweizer Detailnetz derzeit nicht erreichbar; Reserve bleibt aktiv.'});}})();}
async function detail(v:ViewRequest){
 if(service||!manifest||v.resolution>180||loading)return;
 const box=[v.cx-v.width*v.resolution/2,v.cy-v.height*v.resolution/2,v.cx+v.width*v.resolution/2,v.cy+v.height*v.resolution/2];
 const needed=manifest.tiles.filter((t:any)=>t.bounds[0]<=box[2]&&t.bounds[2]>=box[0]&&t.bounds[1]<=box[3]&&t.bounds[3]>=box[1]).sort((a:any,b:any)=>Math.hypot((a.bounds[0]+a.bounds[2])/2-v.cx,(a.bounds[1]+a.bounds[3])/2-v.cy)-Math.hypot((b.bounds[0]+b.bounds[2])/2-v.cx,(b.bounds[1]+b.bounds[3])/2-v.cy)).slice(0,6);
 const missing=needed.filter((t:any)=>!tiles.has(t.id));if(!missing.length)return;loading=true;const generation=revision;
 try{
  let changed=false;
  // Bounded concurrency and six cached regional tiles protect memory/network.
  for(let i=0;i<missing.length;i+=2){const results=await Promise.allSettled(missing.slice(i,i+2).map(async(t:any)=>({t,data:await jsonAsset('/data/swiss-network/'+t.file)})));if(generation!==revision)break;for(const r of results)if(r.status==='fulfilled'){tiles.set(r.value.t.id,r.value.data.rivers);changed=true;}}
  const keep=new Set(needed.map((t:any)=>t.id));for(const key of [...tiles.keys()])if(tiles.size>6&&!keep.has(key))tiles.delete(key);
  if(changed)rebuild();
 }finally{loading=false;if(last&&last.id!==v.id)void detail(last);}
}
scope.onmessage=(event:MessageEvent)=>{
 const m=event.data;
 if(m.type==='data'){revision++;coarse=m.rivers;service=coarse.some(r=>r.properties.SOURCE==='service');stations=m.stations;rebuild();void loadOverview();}
 if(m.type==='stations'){stations=m.stations;engine?.updateStations(stations);if(last)sendFrame(last);}
 if(m.type==='viewport'){last=m.view;sendFrame(m.view);void loadOverview().then(()=>detail(last??m.view));}
 if(m.type==='hit'){const hit=engine?.hit(m.x,m.y,m.tolerance)??null;scope.postMessage({type:'hit',id:m.id,click:m.click,result:hit});}
};
