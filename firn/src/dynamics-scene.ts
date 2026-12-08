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
 private layer:any=null;private iceGraphic:any=null;private overlays:any[]=[];private canvas:HTMLCanvasElement|null=null;private fallback:HTMLElement|null=null;private resize:ResizeObserver|null=null;
 private grid:DynamicsGrid|null=null;private frame:DynamicsFrame|null=null;private stage='budget';private generation=0;private active=false;private lastModel:LearningModel|null=null;
 private meshBuilder:FlowMeshBuilder|null=null;private lastMesh:ReturnType<typeof flowMesh>|null=null;
 private tile:HTMLCanvasElement|null=null;private image:ImageData|null=null;
 constructor(private scene:SceneController){}
 async open(grid:DynamicsGrid){
  this.active=true;if(this.grid!==grid){this.meshBuilder=new FlowMeshBuilder(grid);this.lastMesh=null;}this.grid=grid;const ticket=++this.generation;
  if(!this.scene.ready){this.openFallback();return;}
  if(!this.scene.modules.Mesh)this.scene.modules.Mesh=await window.$arcgis.import('@arcgis/core/geometry/Mesh.js');
  if(!this.active||ticket!==this.generation)return;
  if(!this.layer){this.layer=new this.scene.modules.GraphicsLayer({title:'Gries ice dynamics · modelled surface and source bed',elevationInfo:{mode:'absolute-height'}});this.scene.map.add(this.layer);this.scene.teachingLayer=this.layer;}
  this.layer.visible=true;if(this.scene.iceLayer)this.scene.iceLayer.visible=false;
  this.scene.map.ground.opacity=.15;this.scene.map.ground.navigationConstraint={type:'none'};
  // The bed remains a solver input; no opaque valley grid is drawn over imagery.
  if(this.frame&&this.lastModel)this.update(this.frame,this.lastModel,this.stage);
 }
 update(frame:DynamicsFrame,model:LearningModel,stage:string){
  this.frame=frame;this.lastModel=model;this.stage=stage;if(!this.active||!this.grid)return;if(this.canvas)this.canvas.style.opacity='1';if(this.layer)this.layer.visible=true;
  this.scene.teachingMeta={year:model.year,years:frame.stats.year,dynamics:true,resolution:this.grid.dx};
  if(!this.scene.ready){this.drawFallback();return;}if(!this.layer)return;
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
 private openFallback(){
  if(this.fallback)return;const host=document.querySelector('#scene-wrap');if(!host)return;
  const box=document.createElement('div');box.className='flow-map-fallback';box.innerHTML='<canvas aria-label="Computed glacier flow over real valley topography"></canvas><div class="flow-map-caption"><strong>Gries · ice in motion</strong><span id="flow-map-time"></span><small>2D model view · WebGL2 required for 3D</small><a href="/dynamics/gries-provenance.json" target="_blank" rel="noopener">Bed, valley terrain & source dates</a><small>© swisstopo · Copernicus DEM · © OpenStreetMap contributors · Grab et al.</small></div>';host.append(box);this.fallback=box;this.canvas=box.querySelector('canvas');const error=document.querySelector<HTMLElement>('#scene-error');if(error)error.hidden=true;
  this.resize=new ResizeObserver(()=>this.drawFallback());this.resize.observe(box);this.drawFallback();
 }
 private drawFallback(){
  const canvas=this.canvas,g=this.grid,f=this.frame;if(!canvas||!g||!f)return;const host=canvas.parentElement!,W=Math.max(1,host.clientWidth),H=Math.max(1,host.clientHeight);if(canvas.width!==Math.round(W*devicePixelRatio)||canvas.height!==Math.round(H*devicePixelRatio)){canvas.width=Math.round(W*devicePixelRatio);canvas.height=Math.round(H*devicePixelRatio);canvas.style.width=W+'px';canvas.style.height=H+'px';}const ctx=canvas.getContext('2d')!;ctx.setTransform(devicePixelRatio,0,0,devicePixelRatio,0,0);ctx.clearRect(0,0,W,H);
  if(!this.tile){this.tile=document.createElement('canvas');this.tile.width=g.width;this.tile.height=g.height;}const tile=this.tile,t=tile.getContext('2d')!,image=this.image||(this.image=t.createImageData(g.width,g.height));
  for(let i=0;i<g.bed.length;i++){const c=i%g.width,r=Math.floor(i/g.width),left=c?i-1:i,right=c+1<g.width?i+1:i,up=r?i-g.width:i,down=i+g.width<g.bed.length?i+g.width:i,z=(j:number)=>g.bed[j]+f.thickness[j];const dx=(z(right)-z(left))/(2*g.dx),dy=(z(down)-z(up))/(2*g.dx),shade=Math.max(.4,Math.min(1.25,(.65-dx*.35+dy*.35)/Math.hypot(dx,dy,1)+.35));
   const rgb=f.balance[i]>=0?[181,223,237]:[226,219,203],p=i*4;image.data[p]=rgb[0]*shade;image.data[p+1]=rgb[1]*shade;image.data[p+2]=rgb[2]*shade;image.data[p+3]=g.mask[i]&&f.thickness[i]>=.5?255:0;
  }
  t.putImageData(image,0,0);const scale=Math.min(W/g.width,H/g.height),x=(W-g.width*scale)/2,y=(H-g.height*scale)/2;ctx.imageSmoothingEnabled=true;ctx.drawImage(tile,x,y,g.width*scale,g.height*scale);
  ctx.strokeStyle='#f7f6edaa';ctx.setLineDash([3,3]);ctx.lineWidth=1;for(let r=1;r<g.height-1;r++)for(let c=1;c<g.width-1;c++){const i=r*g.width+c;if(g.initialThickness[i]>=1&&[i-1,i+1,i-g.width,i+g.width].some(j=>g.initialThickness[j]<1)){ctx.strokeRect(x+c*scale,y+r*scale,scale,scale);}}ctx.setLineDash([]);
  const mesh=this.meshBuilder!.update(f);
  const paths=equilibriumContours(mesh,this.lastModel?.crossings||[],k=>{const i=mesh.sourceIds[k];return[(i%g.width+.5)*scale+x,(Math.floor(i/g.width)+.5)*scale+y,mesh.positions[k*3+2]];});
  ctx.strokeStyle='#fff';ctx.lineWidth=2;ctx.beginPath();for(const [a,b] of paths){ctx.moveTo(a[0],a[1]);ctx.lineTo(b[0],b[1]);}ctx.stroke();
  const mapScale=document.querySelector('#scene-scale');if(mapScale)mapScale.textContent='Approx. 1 : '+Math.round(g.dx/scale*96/.0254).toLocaleString('en-GB');
  if(this.stage==='flow'){ctx.strokeStyle='#276582';ctx.lineWidth=1.4;for(let r=2;r<g.height-2;r+=4)for(let c=2;c<g.width-2;c+=4){const i=r*g.width+c,s=Math.hypot(f.u[i],f.v[i]);if(f.thickness[i]<10||s<.5)continue;const L=Math.min(24,7+s*.5),ux=f.u[i]/s,uy=-f.v[i]/s,X=x+c*scale,Y=y+r*scale;ctx.beginPath();ctx.moveTo(X,Y);ctx.lineTo(X+ux*L,Y+uy*L);ctx.lineTo(X+(ux*.65-uy*.2)*L,Y+(uy*.65+ux*.2)*L);ctx.moveTo(X+ux*L,Y+uy*L);ctx.lineTo(X+(ux*.65+uy*.2)*L,Y+(uy*.65-ux*.2)*L);ctx.stroke();}}
  ctx.fillStyle='#203d4b';ctx.font='12px sans-serif';ctx.fillText('N ↑',W-43,27);const label=this.fallback!.querySelector('#flow-map-time');if(label)label.textContent=f.stats.year.toFixed(1)+' model years · budget '+this.lastModel?.year+' · dashed: 2017 extent';
 }
 close(){this.active=false;this.frame=null;this.lastModel=null;++this.generation;if(this.layer)this.layer.visible=false;this.scene.teachingMeta=null;if(this.scene.ready){if(this.scene.iceBodyEnabled)this.scene.setGroundOpacity(this.scene.iceBodyContextOpacity);else this.scene.map.ground.opacity=1;this.scene.map.ground.navigationConstraint={type:this.scene.iceBodyEnabled?'none':'stay-above'};}
  this.resize?.disconnect();this.resize=null;this.fallback?.remove();this.fallback=null;this.canvas=null;const error=document.querySelector<HTMLElement>('#scene-error');if(error&&!this.scene.ready)error.hidden=false;
 }
}
