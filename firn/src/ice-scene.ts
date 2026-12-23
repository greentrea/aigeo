import {iceMesh,type Shape} from './ice-volume';
import type {SceneController} from './scene';

export type Volume={m3:number,frameVolume?:number,highlight:number,label:string};
const radians=Math.PI/180;
const offset=(lon:number,lat:number,east:number,north:number)=>({
 longitude:lon+east/(111320*Math.cos(lat*radians)), latitude:lat+north/111150
});

// All volumes live on one tangent plane. Offsets and dimensions are metres.
// A common baseline and equal camera depth allow side-by-side comparisons.
export class IceScene {
 private layer:any;
 private ticket=0;
 private playing=false;
 private base?:{id:number,value:Promise<number>};
 private camera:any;
 private before:any;
 private lastFrame='';
 constructor(private scene:SceneController){}
 setPlaying(value:boolean){
  this.playing=value;
  if(this.layer)this.layer.visible=!value;
 }
 clear(restore=true){
  ++this.ticket;
  if(this.layer){this.scene.map.remove(this.layer);this.layer.destroy();this.layer=null}
  if(restore&&this.before&&!this.playing&&this.scene.ready){
   this.scene.view.animation?.stop();
   this.scene.view.camera=this.before;
  }
  this.camera=this.before=null;this.lastFrame='';
 }
 focus(){
  if(!this.camera||this.playing)return;
  this.scene.view.animation?.stop();
  this.scene.view.camera=this.camera.clone();
 }
 private elevation(g:any,point:any){
  if(this.base?.id!==g.id){
   const value=this.scene.map.ground.queryElevation(point,{demResolution:'auto'}).then((result:any)=>{
    const z=result.geometry.z;
    if(!Number.isFinite(z))throw Error('Missing ground height');
    return z;
   });
   this.base={id:g.id,value};
  }
  return this.base.value;
 }
 async draw(g:any,items:Volume[],shape:Shape,frame:string,status:HTMLElement,keepView=false){
  if(!this.scene.ready||!items.length){this.clear();return}
  const ticket=++this.ticket;
  const needsFrame=frame!==this.lastFrame;
  // Coalesce slider changes before building GPU geometry.
  if(!needsFrame)await new Promise(resolve=>requestAnimationFrame(resolve));
  if(ticket!==this.ticket)return;
  const {modules:m,map,view}=this.scene;
  const [lon,lat]=g.id===360?[8.0742,46.4508]:[g.lon,g.lat];
  const sr={wkid:4326},point=new m.Point({longitude:lon,latitude:lat,spatialReference:sr});
  try{
   const [Mesh,z]=await Promise.all([m.Mesh||window.$arcgis.import('@arcgis/core/geometry/Mesh.js'),this.elevation(g,point)]);
   if(ticket!==this.ticket)return;
   m.Mesh=Mesh;
   const shapes=items.map(it=>iceMesh(it.m3,it.highlight,shape));
   const tallest=Math.max(...shapes.map((it,i)=>it.height*Math.cbrt((items[i].frameVolume||items[i].m3)/items[i].m3)));
   const heading=351,theta=heading*radians;
   const spacing=(shape==='drop'?.82:1.49)*tallest;
   const base=z+(shape==='cube'?.19:.075)*tallest+Math.min(16,tallest*.16);
   const graphics:any[]=[];
   shapes.forEach(({height,position,color,faces,gold},i)=>{
    const x=(i-(items.length-1)/2)*spacing;
    for(let k=0;k<position.length;k+=3){
     position[k]+=x*Math.cos(theta);
     position[k+1]-=x*Math.sin(theta);
    }
    const geometry=new Mesh({spatialReference:sr,vertexSpace:{type:'local',origin:[lon,lat,base]},
     vertexAttributes:{position,color},components:[faces,gold].filter(f=>f.length).map(f=>({
      faces:f,shading:shape==='drop'?'smooth':'flat',material:{doubleSided:true}
     }))});
    graphics.push(new m.Graphic({geometry,symbol:{type:'mesh-3d',symbolLayers:[{type:'fill'}]}}));
    const labelPoint=new m.Point({...offset(lon,lat,x*Math.cos(theta),-x*Math.sin(theta)),
     z:base+height+.093*tallest,spatialReference:sr});
    graphics.push(new m.Graphic({geometry:labelPoint,symbol:{type:'point-3d',symbolLayers:[
     {type:'text',text:items[i].label,material:{color:'white'},size:view.width<550?10:12,
      halo:{color:'#112d40',size:1.6},font:{family:'sans-serif',weight:'bold'}}
    ]}}));
   });
   if(!this.layer){
    this.layer=new m.GraphicsLayer({id:'firn-ice-comparison',title:'Illustrative ice volumes · scale only',
      elevationInfo:{mode:'absolute-height'},listMode:'hide',visible:!this.playing});
    map.add(this.layer);
   }
   this.layer.removeAll();this.layer.addMany(graphics);
   if(!needsFrame&&this.camera){status.textContent='';return}
   // Wait for the drawer and SceneView insets to settle before framing once.
   await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
   if(ticket!==this.ticket||this.playing)return;
   const p=view.padding,w=Math.max(130,view.width-p.left-p.right),h=Math.max(110,view.height-p.top-p.bottom);
   const diagonal=Math.hypot(w,h),fov=43,tilt=shape==='cube'?65:73;
   const width=spacing*(items.length-1)+(shape==='cube'?1.35:.72)*tallest;
   const distance=Math.max(14,Math.max(width*1.52/w,tallest*(shape==='cube'?2.23:2.03)/h)*diagonal/(2*Math.tan(fov*radians/2)));
   const ground=distance*Math.sin(tilt*radians);
   this.camera=new m.Camera({heading,tilt,fov,position:{
    ...offset(lon,lat,-ground*Math.sin(theta),-ground*Math.cos(theta)),
    z:base+.50*tallest+distance*Math.cos(tilt*radians),spatialReference:sr
   }});
   if(!this.before)this.before=view.camera.clone();
   if(!keepView)this.focus();
   this.lastFrame=frame;
   status.textContent='';
  }catch(e){
   if(ticket!==this.ticket)return;
   this.base=undefined;
   this.clear();console.warn('Ice scale',e);
   status.textContent='The 3D volume could not load. Select a shape to retry.';
  }
 }
}
