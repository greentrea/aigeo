import type {SceneController} from './scene';
import type {DynamicsGrid,DynamicsFrame} from './ice-dynamics';
import {LearningModel,crackOrientation} from './learning-model';

/** Triangulate the evolving height field, including newly occupied valley cells. */
export function flowMesh(grid:DynamicsGrid,frame:DynamicsFrame){
 const n=grid.width*grid.height,w=grid.width,top:number[]=[],used=new Set<number>();
 const valid=(i:number)=>!!grid.mask[i]&&frame.thickness[i]>=.5;
 for(let r=0;r<grid.height-1;r++)for(let c=0;c<w-1;c++){
  const a=r*w+c,b=a+1,C=a+w,d=C+1,va=valid(a),vb=valid(b),vc=valid(C),vd=valid(d);
  const push=(ids:number[])=>{top.push(...ids);ids.forEach(i=>used.add(i));};
  if(va&&vb&&vc)push([a,C,b]);if(vb&&vc&&vd)push([b,C,d]);
  if(va&&vc&&vd&&!vb)push([a,C,d]);if(va&&vb&&vd&&!vc)push([a,d,b]);
 }
 const ids=[...used].sort((a,b)=>a-b),count=ids.length,remap=new Int32Array(n).fill(-1),positions=new Float64Array(count*6),color=new Uint8Array(count*8);
 ids.forEach((i,k)=>{remap[i]=k;positions.set([grid.mapX[i],grid.mapY[i],grid.bed[i]+frame.thickness[i]],k*3);positions.set([grid.mapX[i],grid.mapY[i],grid.bed[i]],(count+k)*3);const rgb=frame.balance[i]>=0?[179,220,234]:[232,214,197];color.set([...rgb,255],k*4);color.set([91,113,127,255],(count+k)*4);});
 const faces=Uint32Array.from(top,i=>remap[i]),bed:number[]=[],sides:number[]=[],edges=new Map<string,{a:number;b:number;count:number}>();
 for(let k=0;k<faces.length;k+=3){const a=faces[k],b=faces[k+1],c=faces[k+2];bed.push(a+count,c+count,b+count);for(const[x,y]of[[a,b],[b,c],[c,a]]){const key=Math.min(x,y)+':'+Math.max(x,y),edge=edges.get(key);if(edge)edge.count++;else edges.set(key,{a:x,b:y,count:1});}}
 for(const{a,b,count:degree}of edges.values())if(degree===1)sides.push(a,b+count,b,a,a+count,b+count);
 return{positions,color,faces,bed:Uint32Array.from(bed),sides:Uint32Array.from(sides),sourceIds:ids};
}
/** Reuse connectivity while occupied cells stay the same; retain native precision. */
export class FlowMeshBuilder {
 private occupied: Uint8Array;
 private mesh: ReturnType<typeof flowMesh> | null = null;
 constructor(private grid: DynamicsGrid) { this.occupied = new Uint8Array(grid.width * grid.height); }
 update(frame: DynamicsFrame) {
  let changed = !this.mesh;
  for (let i = 0; i < this.occupied.length; i++) {
   const value = this.grid.mask[i] && frame.thickness[i] >= .5 ? 1 : 0;
   if (this.occupied[i] !== value) { changed = true; this.occupied[i] = value; }
  }
  if (changed) return this.mesh = flowMesh(this.grid, frame);
  const m = this.mesh!;
  m.sourceIds.forEach((i, k) => {
   m.positions[k * 3 + 2] = this.grid.bed[i] + frame.thickness[i];
   const rgb = frame.balance[i] >= 0 ? [179, 220, 234] : [232, 214, 197];
   m.color.set(rgb, k * 4);
  });
  return m;
 }
}
/** Intersect only occupied surface triangles; never bridge holes in the ice. */
export function equilibriumContours(mesh: ReturnType<typeof flowMesh>, levels: number[], locate = (k: number) => Array.from(mesh.positions.subarray(k * 3, k * 3 + 3))) {
 const paths: number[][][] = [];
 for (const ela of levels) for (let k = 0; k < mesh.faces.length; k += 3) {
  const ids = [mesh.faces[k], mesh.faces[k + 1], mesh.faces[k + 2]], cross: number[][] = [];
  for (let e = 0; e < 3; e++) {
   const a = ids[e], b = ids[(e + 1) % 3], za = mesh.positions[a * 3 + 2], zb = mesh.positions[b * 3 + 2];
   if ((za < ela && zb >= ela) || (zb < ela && za >= ela)) {
    const f = (ela - za) / (zb - za), p = locate(a), q = locate(b);
    cross.push([p[0] + f * (q[0] - p[0]), p[1] + f * (q[1] - p[1]), ela + 2]);
   }
  }
  if (cross.length === 2) paths.push(cross);
 }
 return paths;
}
export class DynamicsScene {
 private layer:any=null;private iceGraphic:any=null;private overlays:any[]=[];
 private grid:DynamicsGrid|null=null;private frame:DynamicsFrame|null=null;private stage='budget';private generation=0;private active=false;private lastModel:LearningModel|null=null;
 private meshBuilder:FlowMeshBuilder|null=null;private lastMesh:ReturnType<typeof flowMesh>|null=null;

 constructor(private scene:SceneController){}
 async open(grid:DynamicsGrid){
  this.active=true;if(this.grid!==grid){this.meshBuilder=new FlowMeshBuilder(grid);this.lastMesh=null;}this.grid=grid;const ticket=++this.generation;
  if(!this.scene.ready)return;
  if(!this.scene.modules.Mesh)this.scene.modules.Mesh=await window.$arcgis.import('@arcgis/core/geometry/Mesh.js');
  if(!this.active||ticket!==this.generation)return;
  if(!this.layer){this.layer=new this.scene.modules.GraphicsLayer({title:'Gries ice dynamics · modelled surface and source bed',elevationInfo:{mode:'absolute-height'}});this.scene.map.add(this.layer);this.scene.teachingLayer=this.layer;}
  this.layer.visible=true;if(this.scene.iceLayer)this.scene.iceLayer.visible=false;
  this.scene.map.ground.opacity=.15;this.scene.map.ground.navigationConstraint={type:'none'};
  // The bed remains a solver input; no opaque valley grid is drawn over imagery.
  if(this.frame&&this.lastModel)this.update(this.frame,this.lastModel,this.stage);
 }
 update(frame:DynamicsFrame,model:LearningModel,stage:string){
  this.frame=frame;this.lastModel=model;this.stage=stage;if(!this.active||!this.grid)return;if(this.layer)this.layer.visible=true;
  this.scene.teachingMeta={year:model.year,years:frame.stats.year,dynamics:true,resolution:this.grid.dx};
  if(!this.scene.ready||!this.layer)return;
  const grid=this.grid,m=this.meshBuilder!.update(frame);for(const g of this.overlays)this.layer.remove(g);this.overlays=[];
  if(m===this.lastMesh&&this.iceGraphic){const mesh=this.iceGraphic.geometry;mesh.vertexAttributes.position.set(m.positions);mesh.vertexAttributes.color.set(m.color);mesh.vertexAttributesChanged();}
  else {if(this.iceGraphic)this.layer.remove(this.iceGraphic);this.iceGraphic=null;if(m.faces.length){const mesh=new this.scene.modules.Mesh({spatialReference:{wkid:3857},vertexSpace:{type:'georeferenced'},vertexAttributes:{position:m.positions,color:m.color},components:[m.faces,m.bed,m.sides].map(faces=>({faces,material:{color:[255,255,255,1],doubleSided:true}}))});this.iceGraphic=new this.scene.modules.Graphic({geometry:mesh,symbol:{type:'mesh-3d',symbolLayers:[{type:'fill'}]}});this.layer.add(this.iceGraphic);}}this.lastMesh=m;
  this.line(equilibriumContours(m,model.crossings),'#ffffff',2.5);if(stage==='flow')this.flowDiagnostics(grid,frame);
  // Frame updates stay local; the caller announces source changes at run boundaries.
 }
 private line(paths:number[][][],color:string,width:number){if(!paths.length)return;const g=new this.scene.modules.Graphic({geometry:{type:'polyline',paths,hasZ:true,spatialReference:{wkid:3857}},symbol:{type:'line-3d',symbolLayers:[{type:'line',material:{color},size:width}]}});this.layer.add(g);this.overlays.push(g);}
 private flowDiagnostics(g:DynamicsGrid,f:DynamicsFrame){
  const arrows:number[][][]=[],fractures:number[][][]=[],w=g.width;
  for(let r=2;r<g.height-2;r+=3)for(let c=2;c<w-2;c+=3){const i=r*w+c,speed=Math.hypot(f.u[i],f.v[i]);if(f.thickness[i]<10||speed<.5)continue;
   const x=g.mapX[i],y=g.mapY[i],z=g.bed[i]+f.thickness[i]+5,scale=1/Math.cos(46.44*Math.PI/180),L=Math.min(100,25+speed),ux=f.u[i]/speed,uy=f.v[i]/speed;
   arrows.push([[x,y,z],[x+ux*L*scale,y+uy*L*scale,z+1]]);arrows.push([[x+(ux*.7-uy*.15)*L*scale,y+(uy*.7+ux*.15)*L*scale,z+1],[x+ux*L*scale,y+uy*L*scale,z+1],[x+(ux*.7+uy*.15)*L*scale,y+(uy*.7-ux*.15)*L*scale,z+1]]);
   if([i-1,i+1,i-w,i+w].some(j=>f.thickness[j]<10))continue;
   const exx=(f.u[i+1]-f.u[i-1])/(2*g.dx),eyy=(f.v[i-w]-f.v[i+w])/(2*g.dx),shear=.5*((f.u[i-w]-f.u[i+w])/(2*g.dx)+(f.v[i+1]-f.v[i-1])/(2*g.dx)),strain=crackOrientation(exx,eyy,shear);
   if(strain.opens&&strain.extension>.002){const length=Math.min(60,15+strain.extension*500),dx=Math.cos(strain.angle)*length*scale,dy=Math.sin(strain.angle)*length*scale;fractures.push([[x-dx,y-dy,z+2],[x+dx,y+dy,z+2]]);}
  }
  this.line(arrows,'#2b6d8e',2);this.line(fractures,'#514662',2.5);
 }
 close(){this.active=false;this.frame=null;this.lastModel=null;++this.generation;if(this.layer)this.layer.visible=false;this.scene.teachingMeta=null;if(this.scene.ready){if(this.scene.iceBodyEnabled)this.scene.setGroundOpacity(this.scene.iceBodyContextOpacity);else this.scene.map.ground.opacity=1;this.scene.map.ground.navigationConstraint={type:this.scene.iceBodyEnabled?'none':'stay-above'};}

 }
}
