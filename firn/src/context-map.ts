import {ImageryNavigation} from './imagery-navigation';
import {waybackTileUrl,WAYBACK_INFO} from './wayback';
import {Glacier,Row} from './data';
import {SwissTimeMatcher,SwissImageMatch} from './swiss-time';
import {waitForFrame} from './history-playback';
import type {ProjectionFeature,ProjectionGeometryMeta} from './projections';
import {viewFrame,type ViewPadding} from './stable-layout';
import {hikingTileUrl,HIKING_MIN_ZOOM,HIKING_MAX_ZOOM} from './hiking-trails';
import {ImageryTileCache,fadeImagery,type TileAddress} from './imagery-frames';
/** Web Mercator tile display for devices without WebGL2. No terrain or 3D is implied. */
export function worldPixel(lon:number,lat:number,zoom:number){const size=256*2**zoom,p=Math.max(-85.05112878,Math.min(85.05112878,lat))*Math.PI/180;return{x:(lon+180)/360*size,y:(1-Math.log(Math.tan(p)+1/Math.cos(p))/Math.PI)/2*size};}
export function pixelLocation(x:number,y:number,zoom:number){const size=256*2**zoom;return{lon:((x/size*360)%360+360)%360-180,lat:Math.atan(Math.sinh(Math.PI*(1-2*y/size)))*180/Math.PI};}
export class ContextMap{
 element:HTMLElement;canvas:HTMLCanvasElement;tiles:HTMLElement;caption:HTMLElement;
 lon=8.4;lat=46.62;level=12;mode='glacier';metric='record';glacier:Glacier|null=null;catalogue:Glacier[]=[];
 playback=false;
 selectedYear=2025;match:SwissImageMatch|null=null;matching=false;error:string|null=null;imagery=true;outlines=true;points=true;hiking=false;
 epochs:any[]=[];outlineDate:string|null=null;observations:Row[]=[];recordYear=2025;private releasePin:number|null=null;private ticket=0;private frame=0;private markers:{x:number;y:number;g:Glacier}[]=[];
 private observationSource:Row[]|null=null;
 private prediction:{features:ProjectionFeature[];meta:ProjectionGeometryMeta}|null=null;
 private padding:ViewPadding={left:0,right:0,top:0,bottom:0};
 private tileIndex=new Map<string,HTMLImageElement>();
 private backdrop:HTMLElement;private tileFrame='';private tileFade:AbortController|null=null;private committedFrame='';
 onSelect:(id:number)=>void=()=>{};onChange:()=>void=()=>{};
 get tilesLoading(){return !!(this.imagery||this.hiking)&&!!this.tiles&&(!!this.tileFade||Array.from(this.tiles.children).some(n=>(n as HTMLElement).dataset.loading==='1'));}
 get hikingError(){return !!this.hiking&&Array.from(this.tiles.children).some(n=>(n as HTMLElement).dataset.kind==='hiking'&&(n as HTMLElement).dataset.error==='1');}
 constructor(host:HTMLElement,private matcher=new SwissTimeMatcher(),private navigation?:ImageryNavigation,private imageCache=new ImageryTileCache()){
  this.navigation??=new ImageryNavigation(matcher);
  this.element=document.createElement('div');this.element.className='context-map';this.element.setAttribute('aria-label','Interactive 2D glacier map');
  this.element.innerHTML='<div class="context-tiles"></div><canvas aria-label="Glacier locations and dated outlines"></canvas><div class="context-caption"></div><a class="context-credit" href="https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer" target="_blank" rel="noopener">Imagery © Esri, Maxar, Earthstar Geographics · source</a>';
  host.prepend(this.element);this.canvas=this.element.querySelector('canvas')!;this.tiles=this.element.querySelector('.context-tiles')!;this.caption=this.element.querySelector('.context-caption')!;
  this.backdrop=document.createElement('div');this.backdrop.className='context-previous-frame';this.backdrop.setAttribute('aria-hidden','true');this.tiles.before(this.backdrop);
  new ResizeObserver(()=>this.draw()).observe(host);let start:{x:number;y:number;lon:number;lat:number}|null=null,moved=false;
  this.canvas.addEventListener('pointerdown',e=>{start={x:e.clientX,y:e.clientY,lon:this.lon,lat:this.lat};moved=false;this.canvas.setPointerCapture(e.pointerId);});
  this.canvas.addEventListener('pointermove',e=>{if(!start)return;const dx=e.clientX-start.x,dy=e.clientY-start.y;if(Math.hypot(dx,dy)>4)moved=true;if(!moved)return;const p=worldPixel(start.lon,start.lat,this.level),l=pixelLocation(p.x-dx,p.y-dy,this.level);this.lon=l.lon;this.lat=l.lat;this.draw();});
  this.canvas.addEventListener('pointerup',e=>{if(!moved){const b=this.canvas.getBoundingClientRect(),x=e.clientX-b.left,y=e.clientY-b.top;const near=this.markers.filter(m=>Math.hypot(m.x-x,m.y-y)<15).sort((a,b)=>Math.hypot(a.x-x,a.y-y)-Math.hypot(b.x-x,b.y-y))[0];if(near)this.onSelect(near.g.id);}start=null;this.onChange();void this.setYear(this.selectedYear);});
  this.canvas.addEventListener('wheel',e=>{e.preventDefault();this.zoom(e.deltaY<0?.7:1.4);},{passive:false});this.canvas.addEventListener('dblclick',()=>this.zoom(.7));this.draw();
 }
 setCatalogue(rows:Glacier[]){this.catalogue=rows;this.draw();}
 focus(g:Glacier){++this.ticket;this.match=null;this.matching=false;this.error=null;this.glacier=g;this.mode='glacier';this.lon=g.lon;this.lat=g.lat;this.level=Math.max(6,Math.min(15,Math.round(Math.log2(40075016*Math.cos(g.lat*Math.PI/180)/(256*Math.sqrt(g.area||25e6)*3/650)))));this.draw();void this.setYear(this.selectedYear);}
 globe(){++this.ticket;this.mode='globe';this.match=null;this.matching=false;this.lon=15;this.lat=26;this.level=2;this.outlineDate=null;this.draw();this.onChange();void this.setYear(this.selectedYear);}
 zoom(factor:number){this.level=Math.max(1,Math.min(18,this.level+(factor<1?1:-1)));this.draw();this.onChange();void this.setYear(this.selectedYear);}
 async setYear(year:number,waybackPin:number|null=this.releasePin){this.releasePin=waybackPin;if(this.navigation){if(this.selectedYear===year&&this.navigation.isCurrent(this.lon,this.lat,this.level,year,waybackPin)&&(this.navigation.loading||this.match===this.navigation.state?.match))return;this.selectedYear=year;const pending=this.navigation.load(this.lon,this.lat,this.level,year,waybackPin);this.onChange();const state=await pending;if(state){this.match=state.match;this.matching=false;this.error=this.navigation.error;}this.draw();this.onChange();return;}if(this.mode==='glacier'&&this.glacier?.country==='CH'&&this.match?.targetYear===year&&!this.error&&!this.matching){this.selectedYear=year;this.draw();this.onChange();return;}const ticket=++this.ticket;this.selectedYear=year;if(this.mode!=='glacier'||this.glacier?.country!=='CH'){this.match=null;this.matching=false;this.draw();this.onChange();return;}
  const g=this.glacier;this.matching=true;this.error=null;this.draw();this.onChange();
  try{const match=await this.matcher.match(g.lon,g.lat,year);if(ticket!==this.ticket)return;this.match=match;this.error=match.metadataError??null;}
  catch(e){if(ticket===this.ticket){this.match=null;this.error=String(e);}}
  finally{if(ticket===this.ticket){this.matching=false;this.draw();this.onChange();}}
 }
 setOutline(epoch:any){this.epochs=epoch?.features||[];this.outlineDate=epoch?.date||null;this.draw();}
 setProjection(features:ProjectionFeature[]|null,meta?:ProjectionGeometryMeta){const firstNational=meta?.scope==='national'&&this.prediction?.meta.scope!=='national';this.prediction=features&&meta?{features,meta}:null;if(firstNational){this.lon=8.3;this.lat=46.8;this.level=7;void this.setYear(this.selectedYear);}this.draw();}
 setObservations(rows:Row[],year:number){if(this.observationSource===rows&&this.recordYear===year)return;this.observationSource=rows;this.recordYear=year;this.observations=rows.filter(r=>r.year===year&&typeof r.latitude==='number'&&typeof r.longitude==='number');this.draw();}
 async refresh(matcher=new SwissTimeMatcher()){this.matcher=matcher;this.navigation?.reset(matcher);this.match=null;this.tiles.replaceChildren();this.tileIndex.clear();await this.setYear(this.selectedYear);this.draw();}
 getContext(){const n=this.navigation?.state;if(n)return{product:this.imagery?n.product:'none',year:n.source?.year??n.match?.mosaicYear??n.release?.year??null,lon:this.lon,lat:this.lat,level:this.level,status:'2D map · imagery dates follow the map centre'+(n.warning?' · '+n.warning:''),temporalMatch:n.match,release:n.release,source:n.source,tilesLoading:this.tilesLoading,matchLoading:this.navigation!.loading,matchError:this.navigation!.error,targetYear:this.selectedYear};return{product:this.imagery?(this.match?'swiss':'world'):'none',year:this.match?.mosaicYear??null,lon:this.lon,lat:this.lat,level:this.level,status:'2D geographic map · no elevation surface loaded',temporalMatch:this.match,tilesLoading:this.tilesLoading,matchLoading:this.navigation?.loading??this.matching,matchError:this.navigation?.error??this.error,targetYear:this.selectedYear};}
 draw(){cancelAnimationFrame(this.frame);this.frame=requestAnimationFrame(()=>this.render());}
 imageryFootprint():TileAddress[]{return[...this.tileIndex.values()].filter(img=>img.dataset.kind==='imagery'&&img.dataset.tile).map(img=>{const[level,row,col]=img.dataset.tile!.split('/').map(Number);return{level,row,col};});}
 setPadding(padding:ViewPadding){this.padding={...padding};this.draw();}
 async waitUntilRendered(signal:AbortSignal){
  this.render();await waitForFrame(()=>!this.navigation?.loading&&!this.matching&&!this.tilesLoading,signal,45000,this.playback?16:80);
  if(this.navigation?.error)throw Error(this.navigation.error);
  const missing=Array.from(this.tiles.children).some(n=>(n as HTMLImageElement).dataset.error==='1');
  if(missing)throw Error('An imagery tile could not load. Retry after the imagery service is available.');
 }
 capture(width:number,height:number){
  this.render();const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;const ctx=canvas.getContext('2d')!;
  const b=this.element.getBoundingClientRect(),area=viewFrame(b.width,b.height,this.padding);ctx.scale(width/area.width,height/area.height);ctx.translate(-area.x,-area.y);ctx.fillStyle='#143446';ctx.fillRect(area.x,area.y,area.width,area.height);
  for(const img of [...this.tileIndex.values()].sort((a,b)=>Number(a.dataset.kind==='hiking')-Number(b.dataset.kind==='hiking'))){if(!img.complete||!img.naturalWidth)throw Error('A visible map tile is missing.');const m=new DOMMatrix(img.style.transform);ctx.drawImage(img,m.e,m.f,parseFloat(img.style.width)||256,parseFloat(img.style.height)||256);}
  ctx.drawImage(this.canvas,0,0,b.width,b.height);return canvas;
 }
 private render(){
  this.tileIndex??=new Map();
  const wasLoading=this.tilesLoading;
  const b=this.element.getBoundingClientRect(),w=b.width,h=b.height;if(!w||!h)return;const px=worldPixel(this.lon,this.lat,this.level),size=256*2**this.level;
  const area=viewFrame(w,h,this.padding),centreX=area.x+area.width/2,centreY=area.y+area.height/2,ox=px.x-centreX,oy=px.y-centreY;
  const nav=this.navigation?.state,wanted=new Set<string>();
  const frameKey=[nav?.product,nav?.source?.key,this.match?.mosaicYear,nav?.release?.releaseNum,this.lon,this.lat,this.level,w,h].join('/');
  if(this.tileFrame!==frameKey){this.tileFade?.abort();this.tileFade=null;this.tileFrame=frameKey;}
  this.backdrop.hidden=!this.imagery;
  const tiles=(kind:'imagery'|'hiking',level:number,urlFor:(x:number,y:number)=>string|null)=>{const tileSize=256*2**(this.level-level),count=2**level;for(let x=Math.floor(ox/tileSize);x<=Math.floor((ox+w)/tileSize);x++)for(let y=Math.floor(oy/tileSize);y<=Math.floor((oy+h)/tileSize);y++){
   if(y<0||y>=count)continue;const col=((x%count)+count)%count,url=urlFor(col,y);if(!url)continue;
   const key=`${kind}/${x}/${y}/${url}`;wanted.add(key);let img=this.tileIndex.get(key);
   if(!img||img.parentElement!==this.tiles){img=new Image();img.crossOrigin='anonymous';img.alt='';img.draggable=false;img.dataset.key=key;img.dataset.kind=kind;img.dataset.loading='1';if(kind==='imagery')img.style.opacity=this.committedFrame===frameKey?'1':'0';const tile=img;const settled=(failed:boolean)=>{const was=this.tilesLoading;tile.dataset.loading='0';tile.dataset.error=failed?'1':'0';if(tile.parentElement===this.tiles){this.draw();if(was!==this.tilesLoading||failed)this.onChange();}};img.onload=()=>settled(false);img.onerror=()=>{if(kind==='imagery'&&url.includes('swissimage-product/')&&tile.dataset.noDataHandled!=='1'){tile.dataset.noDataHandled='1';void this.imageCache.load(url).then(image=>{const canvas=document.createElement('canvas');canvas.width=canvas.height=256;canvas.getContext('2d')!.drawImage(image,0,0,256,256);tile.src=canvas.toDataURL();}).catch(()=>settled(true));}else settled(true);};this.tiles.append(img);this.tileIndex.set(key,img);img.dataset.tile=[level,y,col].join('/');const prepared=kind==='imagery'?this.imageCache.preparedUrl(url):null;if(prepared)void prepared.then(source=>{if(tile.parentElement===this.tiles)tile.src=source;}).catch(()=>settled(true));else img.src=url;}img.style.zIndex=kind==='hiking'?'2':'1';img.style.width=img.style.height=tileSize+'px';img.style.transform=`translate(${Math.round(x*tileSize-ox)}px,${Math.round(y*tileSize-oy)}px)`;
  }};
  if(this.imagery){const imageLevel=Math.min(this.level,nav?.source?.maxLevel??19);tiles('imagery',imageLevel,(col,y)=>nav?.source?nav.source.urlTemplate.replace('{level}',String(imageLevel)).replace('{col}',String(col)).replace('{row}',String(y)):nav?.product==='wayback'&&nav.release?waybackTileUrl(nav.release,this.level,y,col):this.match?`https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissimage-product/default/${this.match.mosaicYear}/3857/${this.level}/${col}/${y}.jpeg`:`https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${this.level}/${y}/${col}`);}
  if(this.hiking&&this.level>=HIKING_MIN_ZOOM){const level=Math.min(this.level,HIKING_MAX_ZOOM);tiles('hiking',level,(col,y)=>hikingTileUrl(level,col,y));}
  for(const [key,img] of this.tileIndex)if(!wanted.has(key)){img.remove();this.tileIndex.delete(key);}
  const incoming=[...this.tileIndex.values()].filter(img=>img.dataset.kind==='imagery');
  if(this.imagery&&incoming.length&&this.committedFrame!==frameKey&&!this.tileFade&&incoming.every(img=>img.dataset.loading==='0'&&img.dataset.error!=='1')){
   const controller=new AbortController();this.tileFade=controller;
   void fadeImagery(opacity=>incoming.forEach(img=>img.style.opacity=String(opacity)),controller.signal,this.backdrop.childElementCount?(this.playback?140:320):0).then(()=>{
    this.committedFrame=frameKey;this.backdrop.replaceChildren(...incoming.map(img=>{const clone=img.cloneNode() as HTMLImageElement;clone.style.opacity='1';return clone;}));
   }).catch((error:any)=>{if(error.name!=='AbortError')console.warn(error);}).finally(()=>{if(this.tileFade===controller){this.tileFade=null;this.onChange();}});
  }
  if(wasLoading!==this.tilesLoading)this.onChange();
  const ratio=Math.min(2,devicePixelRatio||1);this.canvas.width=w*ratio;this.canvas.height=h*ratio;const ctx=this.canvas.getContext('2d')!;ctx.scale(ratio,ratio);ctx.clearRect(0,0,w,h);
  const screen=(lon:number,lat:number)=>{const p=worldPixel(lon,lat,this.level);let x=p.x-px.x;if(x>size/2)x-=size;if(x< -size/2)x+=size;return{x:x+centreX,y:p.y-oy};};
  this.markers=[];const cells=new Set<string>();if(this.points)for(const g of this.catalogue){
   if(!Number.isFinite(g.lon)||!Number.isFinite(g.lat)||this.metric==='balance'&&g.latestMB==null)continue;const p=screen(g.lon,g.lat);if(p.x<0||p.x>w||p.y<0||p.y>h)continue;
   const key=`${Math.round(p.x/5)},${Math.round(p.y/5)}`;if(cells.has(key))continue;cells.add(key);this.markers.push({...p,g});
   const value=this.metric==='balance'?((g.latestMB??0)+3)/4:this.metric==='latest'?((g.last??1950)-1950)/75:((g.last??0)-(g.first??0))/150,t=Math.max(0,Math.min(1,value));
   const lo=this.metric==='balance'?[196,116,84]:[179,216,205],hi=this.metric==='balance'?[75,175,151]:[191,119,93];
   ctx.beginPath();ctx.arc(p.x,p.y,this.metric==='balance'?3.5:2+t,0,Math.PI*2);ctx.fillStyle=this.metric==='types'?(g.types.includes('mass_balance')?'#e3a080':'#7dbdc6'):`rgb(${lo.map((v,i)=>Math.round(v+(hi[i]-v)*t)).join(',')})`;ctx.strokeStyle='#234954';ctx.lineWidth=.5;ctx.fill();ctx.stroke();
  }
  if(this.prediction){const colors={SSP126:'#55a98b',SSP245:'#c0a250',SSP370:'#cc8762',SSP585:'#bd6972'};for(const f of this.prediction.features){ctx.beginPath();for(const ring of f.geometry.coordinates){ring.forEach(([lon,lat],i)=>{const p=screen(lon,lat);i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y);});ctx.closePath();}ctx.fillStyle=colors[this.prediction.meta.scenario]+'8c';ctx.strokeStyle='#edfaff';ctx.lineWidth=1;ctx.fill('evenodd');ctx.stroke();}}
  if(!this.prediction&&this.mode==='glacier'&&this.outlines)for(const f of this.epochs){const polygons=f.geometry.type==='MultiPolygon'?f.geometry.coordinates:[f.geometry.coordinates];for(const rings of polygons){ctx.beginPath();for(const ring of rings)ring.forEach(([lon,lat]:number[],i:number)=>{const p=screen(lon,lat);i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y);});ctx.closePath();ctx.strokeStyle='#d4f6e8';ctx.lineWidth=2;ctx.fillStyle='#bceadd13';ctx.fill('evenodd');ctx.stroke();}}
  if(this.mode==='glacier'&&this.points)for(const r of this.observations){const p=screen(r.longitude,r.latitude);ctx.beginPath();ctx.arc(p.x,p.y,3,0,Math.PI*2);ctx.fillStyle=typeof r.balance!=='number'?'#b3c4bf':r.balance>=0?'#b7e3d6':'#ecb291';ctx.strokeStyle='#fff';ctx.lineWidth=1;ctx.fill();ctx.stroke();}
  if(this.mode==='glacier'&&this.glacier){const p=screen(this.glacier.lon,this.glacier.lat);ctx.beginPath();ctx.arc(p.x,p.y,7,0,Math.PI*2);ctx.fillStyle='#d77a54';ctx.strokeStyle='#fff';ctx.lineWidth=2;ctx.fill();ctx.stroke();}
  const scale=document.querySelector('#scene-scale');if(scale)scale.textContent='Approx. 1 : '+Math.round(40075016*Math.cos(this.lat*Math.PI/180)/(256*2**this.level)*96/.0254).toLocaleString('en-GB');
  this.caption.textContent=`2D map · ${this.lat.toFixed(2)}°, ${this.lon.toFixed(2)}° · ${nav?.product==='sentinel'?`Sentinel-2 annual mosaic ${nav.source?.year}`:nav?.product==='wayback'&&nav.release?`Wayback release ${nav.release.date}`:this.match?`SWISSIMAGE flight ${this.match.flightYear??'unverified'} / mosaic ${this.match.mosaicYear}`:'World Imagery · multiple capture dates'}`;
  const credit=this.element.querySelector('a')!;credit.href=nav?.product==='wayback'?WAYBACK_INFO:this.match?'https://www.swisstopo.admin.ch/en/orthoimage-swissimage-10':'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer';credit.textContent=nav?.product==='wayback'?'Esri World Imagery Wayback · source':this.match?'© swisstopo · imagery source':'Imagery © Esri, Maxar, Earthstar Geographics · source';
 }
}
