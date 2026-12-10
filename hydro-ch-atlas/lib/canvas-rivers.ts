import type {MapFrame,DrawPath} from './network-engine';
import {mercator} from './map-performance';
import {effectiveVelocity,wavePixelsPerSecond,cumulativeDistances,sampleLine,ripplePoints,trailingSections} from './flow-motion';
import {stationComparison} from './hydro-reference';
import {STATUS,fresh,type Station} from './hydrology';
export class CanvasRivers{
 mask:HTMLCanvasElement|null=null;
 frame:MapFrame|null=null;paths:Array<{data:DrawPath;path:Path2D;dist:Float32Array}>=[];raf=0;lastTick=0;time=0;speed=1;velocityMode='auto';assumedVelocity=1;waveStyle='ripple';moving=true;hidden=false;dpr=1;motions=0;stations:Station[]=[];showStations=true;labels=true;
 constructor(public staticCanvas:HTMLCanvasElement,public motionCanvas:HTMLCanvasElement){}
 setFrame(frame:MapFrame){
  this.pause();this.frame=frame;this.dpr=Math.min(window.devicePixelRatio||1,1.5);
  for(const c of [this.staticCanvas,this.motionCanvas]){c.width=Math.ceil(frame.camera.width*this.dpr);c.height=Math.ceil(frame.camera.height*this.dpr);c.style.width=frame.camera.width+'px';c.style.height=frame.camera.height+'px';}
  this.paths=frame.paths.map(data=>{const path=new Path2D(),dist=new Float32Array(data.xy.length/2);for(let i=0;i<data.xy.length;i+=2){if(i===0)path.moveTo(data.xy[i],data.xy[i+1]);else{path.lineTo(data.xy[i],data.xy[i+1]);dist[i/2]=dist[i/2-1]+Math.hypot(data.xy[i]-data.xy[i-2],data.xy[i+1]-data.xy[i-1]);}}return {data,path,dist};});
  this.mask=document.createElement('canvas');this.mask.width=this.motionCanvas.width;this.mask.height=this.motionCanvas.height;const mask=this.mask.getContext('2d')!;mask.setTransform(this.dpr,0,0,this.dpr,0,0);mask.lineCap='butt';mask.lineJoin='round';mask.strokeStyle='white';for(const {data,path}of this.paths){if(!data.animate)continue;mask.lineWidth=data.width;mask.stroke(path);}
  if(frame.bitmap){const ctx=this.staticCanvas.getContext('2d')!;ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,this.staticCanvas.width,this.staticCanvas.height);ctx.drawImage(frame.bitmap,0,0);frame.bitmap.close();frame.bitmap=undefined;}else this.paintStatic();this.moving=false;this.start();
 }
 paintStatic(){
  if(!this.frame)return;const ctx=this.staticCanvas.getContext('2d',{alpha:true})!;ctx.setTransform(this.dpr,0,0,this.dpr,0,0);ctx.clearRect(0,0,this.frame.camera.width,this.frame.camera.height);ctx.lineCap='round';ctx.lineJoin='round';
  for(let i=this.paths.length-1;i>=0;i--){const {data,path}=this.paths[i];ctx.strokeStyle=data.color;ctx.globalAlpha=data.alpha;ctx.lineWidth=data.width;ctx.setLineDash(data.derived?[6,3]:[]);ctx.stroke(path);}ctx.setLineDash([]);ctx.globalAlpha=1;
  const v=this.frame.camera;
  if(this.showStations)for(const s of this.stations){const [mx,my]=mercator([s.longitude,s.latitude]),x=v.width/2+(mx-v.cx)/v.resolution,y=v.height/2-(my-v.cy)/v.resolution;if(x<0||y<0||x>v.width||y>v.height)continue;ctx.beginPath();ctx.arc(x,y,3.5,0,Math.PI*2);const comparison=stationComparison(s,this.frame.camera.comparisonBasis??'official');ctx.fillStyle=fresh(s)?STATUS[comparison?.status??s.status].color:'#6e7e8c';ctx.fill();ctx.strokeStyle='#122332';ctx.lineWidth=1.4;ctx.stroke();}
 }
 transform(camera:{cx:number;cy:number;resolution:number;width:number;height:number}){
  if(!this.frame)return;const old=this.frame.camera,scale=old.resolution/camera.resolution,tx=camera.width/2-scale*old.width/2+(old.cx-camera.cx)/camera.resolution,ty=camera.height/2-scale*old.height/2+(camera.cy-old.cy)/camera.resolution;
  const matrix=`matrix(${scale},0,0,${scale},${tx},${ty})`;this.staticCanvas.style.transform=matrix;this.motionCanvas.style.transform=matrix;
 }
 update(speed:number,velocityMode:string,assumedVelocity:number,waveStyle:string,stations:Station[],showStations:boolean){this.speed=speed;this.velocityMode=velocityMode;this.assumedVelocity=assumedVelocity;this.waveStyle=waveStyle;this.stations=stations;this.showStations=showStations;if(!this.moving)this.start();}
 pause(){this.moving=true;cancelAnimationFrame(this.raf);this.raf=0;this.motionCanvas.style.visibility='hidden';}
 start(){cancelAnimationFrame(this.raf);this.raf=0;this.lastTick=performance.now();if(this.speed>0&&!this.moving&&!document.hidden){this.motionCanvas.style.visibility='visible';this.raf=requestAnimationFrame(this.tick);}else this.motionCanvas.style.visibility='hidden';}
 tick=(now:number)=>{
  if(this.moving||!this.frame||this.speed<=0||document.hidden){this.raf=0;return;}
  const dt=now-this.lastTick;if(dt<33){this.raf=requestAnimationFrame(this.tick);return;}this.time+=Math.min(dt,100)/1000*this.speed;this.lastTick=now;
  const ctx=this.motionCanvas.getContext('2d',{alpha:true})!;ctx.setTransform(this.dpr,0,0,this.dpr,0,0);ctx.clearRect(0,0,this.frame.camera.width,this.frame.camera.height);ctx.lineCap='round';ctx.lineJoin='round';let strokes=0;
  for(const {data,dist}of this.paths){
   if(!data.animate||data.length<5||strokes>=280)continue;
   const estimate={value:data.velocity??1,source:data.velocitySource??'assumed',ratio:data.velocityRatio??null};
   const velocity=effectiveVelocity(estimate,this.velocityMode,this.assumedVelocity),pace=wavePixelsPerSecond(velocity);if(pace<=0)continue;
   const cycle=this.waveStyle==='ripple'?72:120,phase=((this.time*pace+data.phase)%cycle+cycle)%cycle;
   const alpha=this.frame.camera.mode==='condition'?(data.alpha>.3?.95:.2):.96;
   for(let at=phase;at<data.length&&strokes<280;at+=cycle){
    ctx.beginPath();
    if(this.waveStyle==='ripple'){
     const point=sampleLine(data.xy,dist,at);if(!point)continue;
     const sections=trailingSections(data.xy,dist,at,data.width);
     for(let i=1;i<sections.length;i++){const a=sections[i-1],b=sections[i];ctx.beginPath();ctx.moveTo(a.points[0][0],a.points[0][1]);ctx.lineTo(a.points[1][0],a.points[1][1]);ctx.lineTo(b.points[1][0],b.points[1][1]);ctx.lineTo(b.points[0][0],b.points[0][1]);ctx.closePath();ctx.fillStyle='#e3faff';ctx.globalAlpha=alpha*b.alpha*.5;ctx.fill();}
     const points=ripplePoints(point,data.width);ctx.beginPath();ctx.moveTo(points[0][0],points[0][1]);ctx.lineTo(points[1][0],points[1][1]);ctx.lineWidth=1;ctx.lineCap='butt';
    }else{
     const from=Math.max(0,at-24);if(at-from<1)continue;
     const first=sampleLine(data.xy,dist,from);if(!first)continue;ctx.moveTo(first.x,first.y);
     // Follow the curve rather than a tangent segment floating beside a bend.
     for(let d=from+2;d<at;d+=2){const p=sampleLine(data.xy,dist,d);if(p)ctx.lineTo(p.x,p.y);}
     const last=sampleLine(data.xy,dist,at);if(last)ctx.lineTo(last.x,last.y);ctx.lineWidth=Math.max(1.1,data.width*.7);
    }
    ctx.strokeStyle='#e3faff';ctx.globalAlpha=alpha;ctx.stroke();strokes++;
   }
  }
  if(this.mask){ctx.save();ctx.setTransform(1,0,0,1,0,0);ctx.globalAlpha=1;ctx.globalCompositeOperation='destination-in';ctx.drawImage(this.mask,0,0);ctx.restore();}
  this.motions=strokes;if((import.meta as any).env?.DEV)this.motionCanvas.dataset.activeWaves=String(strokes);this.raf=requestAnimationFrame(this.tick);
 };
 destroy(){this.pause();this.paths=[];this.frame=null;this.mask=null;}
}
