/** Isothermal, no-slip 2-D shallow-ice dynamics on a metric finite-volume grid. */
export interface DynamicsGrid {
 width:number;height:number;dx:number;west:number;north:number;axis:number[];
 bed:number[];initialThickness:number[];mask:number[];water:number[];mapX:number[];mapY:number[];provenanceUrl:string;
}
export interface FlowParameters {glenA:number;density:number;gravity:number;secondsPerYear:number;cfl:number;maxStepYears:number;marginThickness:number}
export const flowParameters:FlowParameters={glenA:2.4e-24,density:900,gravity:9.81,secondsPerYear:31556926,cfl:.18,maxStepYears:.1,marginThickness:5};
export interface DynamicsStats {
 year:number;volumeM3:number;initialVolumeM3:number;areaM2:number;initialAreaM2:number;reachChangeM:number;
 accumulatedM3:number;ablatedM3:number;budgetErrorM3:number;maxSurfaceSpeed:number;steps:number;boundary:string|null;
}
export interface DynamicsFrame {thickness:Float64Array;u:Float32Array;v:Float32Array;balance:Float32Array;stats:DynamicsStats}
export function extendedBalance(bands:{z:number;lower:number;upper:number;value:number}[],z:number):number {
 if(!bands.length)throw Error('Missing source elevation profile.');
 if(bands.length===1)return bands[0].value;
 for(let i=1;i<bands.length;i++)if(z>=bands[i-1].z&&z<=bands[i].z){if(bands[i-1].upper!==bands[i].lower)throw Error('The source balance profile has an unsupported elevation gap.');return bands[i-1].value+(bands[i].value-bands[i-1].value)*(z-bands[i-1].z)/(bands[i].z-bands[i-1].z);}
 const[a,b]=z<bands[0].z?bands.slice(0,2):bands.slice(-2);return a.value+(b.value-a.value)*(z-a.z)/(b.z-a.z);
}
export class IceFlowModel {
 readonly h:Float64Array;readonly bed:Float64Array;readonly mask:Uint8Array;readonly initial:Float64Array;
 year=0;steps=0;accumulated=0;ablated=0;boundary:string|null=null;
 private surface:Float64Array;private gx:Float64Array;private gy:Float64Array;private out:Float64Array;private next:Float64Array;private limiter:Float64Array;
 private left:Int32Array;private right:Int32Array;private direction:Uint8Array;private flux:Float64Array;private balance:Float64Array;
 private coefficient:number;private initialVolume:number;private initialArea:number;private initialReach:number;
 constructor(readonly grid:DynamicsGrid,private forcing:(z:number)=>number,readonly parameters:FlowParameters=flowParameters){
  const n=grid.width*grid.height;if(grid.bed.length!==n||grid.initialThickness.length!==n||grid.mask.length!==n||!(grid.dx>0))throw Error('Invalid metric flow grid.');
  this.h=Float64Array.from(grid.initialThickness);this.initial=this.h.slice();this.bed=Float64Array.from(grid.bed);this.mask=Uint8Array.from(grid.mask);
  for(let i=0;i<n;i++)if(!Number.isFinite(this.bed[i])||!Number.isFinite(this.h[i])||this.h[i]<0||(!this.mask[i]&&this.h[i]!==0))throw Error('Invalid initial bed or ice thickness.');
  this.surface=new Float64Array(n);this.gx=new Float64Array(n);this.gy=new Float64Array(n);this.out=new Float64Array(n);this.next=new Float64Array(n);this.limiter=new Float64Array(n);this.balance=new Float64Array(n);
  const left:number[]=[],right:number[]=[],direction:number[]=[];
  for(let r=0;r<grid.height;r++)for(let c=0;c<grid.width;c++){const i=r*grid.width+c;if(!this.mask[i])continue;for(const[j,d,valid]of[[i+1,0,c+1<grid.width],[i+grid.width,1,r+1<grid.height]]as const)if(valid&&this.mask[j]){left.push(i);right.push(j);direction.push(d);}}
  this.left=Int32Array.from(left);this.right=Int32Array.from(right);this.direction=Uint8Array.from(direction);this.flux=new Float64Array(left.length);
  const p=parameters;this.coefficient=2*p.glenA/5*Math.pow(p.density*p.gravity,3)*p.secondsPerYear;
  this.initialVolume=this.volume();this.initialArea=this.area();this.initialReach=this.reach();
 }
 private volume(){let sum=0;for(const h of this.h)sum+=h;return sum*this.grid.dx**2;}
 private area(){let cells=0;for(const h of this.h)if(h>=1)cells++;return cells*this.grid.dx**2;}
 private reach(){const w=this.grid.width,dx=this.grid.dx,axis=this.grid.axis;let far=-Infinity;for(let i=0;i<this.h.length;i++)if(this.h[i]>=2){const x=this.grid.west+(i%w+.5)*dx,y=this.grid.north-(Math.floor(i/w)+.5)*dx;far=Math.max(far,x*axis[0]+y*axis[1]);}return far;}
 /** Pairwise flux is shared by both cells; reconstructed face thickness prevents flow from bare cliffs. */
 private fluxes(){
  const w=this.grid.width,n=this.h.length,dx=this.grid.dx,s=this.surface,m=this.mask;let maximum=0;
  this.out.fill(0);
  for(let i=0;i<n;i++)s[i]=this.bed[i]+this.h[i];
  for(let i=0;i<n;i++)if(m[i]){const c=i%w,r=Math.floor(i/w),W=c&&m[i-1]?i-1:i,E=c+1<w&&m[i+1]?i+1:i,N=r&&m[i-w]?i-w:i,S=i+w<n&&m[i+w]?i+w:i;this.gx[i]=(s[E]-s[W])/(dx*(E!==i&&W!==i?2:1));this.gy[i]=(s[S]-s[N])/(dx*(S!==i&&N!==i?2:1));}
  for(let k=0;k<this.flux.length;k++){
   const i=this.left[k],j=this.right[k];if(this.h[i]===0&&this.h[j]===0){this.flux[k]=0;continue;}
   const along=(s[j]-s[i])/dx,donor=along>0?j:i;if(this.h[donor]<=0){this.flux[k]=0;continue;}
   const faceBed=Math.max(this.bed[i],this.bed[j]);
   const H=Math.min(.5*(this.h[i]+this.h[j]),Math.max(0,s[donor]-faceBed));
   const cross=this.direction[k]===0?.5*(this.gy[i]+this.gy[j]):.5*(this.gx[i]+this.gx[j]);
   const D=this.coefficient*Math.pow(H,5)*(along*along+cross*cross),q=-D*along;
   if(!Number.isFinite(q))throw Error('The flow solver encountered non-finite flux.');
   this.flux[k]=q;maximum=Math.max(maximum,D);this.out[donor]+=Math.abs(q)/dx;
  }
  return maximum;
 }
 step(until:number){
  if(this.boundary||this.year>=until)return;
  const D=this.fluxes(),dx=this.grid.dx,n=this.h.length;
  const dt=Math.min(until-this.year,this.parameters.maxStepYears,D>0?this.parameters.cfl*dx*dx/D:Infinity);
  if(!(dt>1e-9))throw Error('Flow stability requires a step below the supported time tolerance.');
  for(let i=0;i<n;i++){
   const b=this.mask[i]&&this.h[i]>0?this.forcing(this.surface[i]):0;if(!Number.isFinite(b))throw Error('Missing balance forcing for the evolving surface.');this.balance[i]=b;
   // A fractional margin suppresses immediate full-cell snowfall on vanishing diffusive tails.
   const coverage=Math.min(1,this.h[i]/this.parameters.marginThickness);
   const delta=Math.max(-this.h[i],dt*b*coverage*1000/this.parameters.density);this.next[i]=this.h[i]+delta;
   if(delta>=0)this.accumulated+=delta*dx*dx;else this.ablated-=delta*dx*dx;
   this.limiter[i]=this.out[i]*dt>this.next[i]?Math.max(0,this.next[i]/(this.out[i]*dt)):1;
  }
  for(let k=0;k<this.flux.length;k++){
   const q=this.flux[k],i=this.left[k],j=this.right[k],donor=q>=0?i:j;
   const moved=dt*q*this.limiter[donor]/dx;this.next[i]-=moved;this.next[j]+=moved;
  }
  for(let i=0;i<n;i++){if(this.next[i]<-1e-8)throw Error('Positivity check failed.');this.h[i]=Math.max(0,this.next[i]);}
  this.year+=dt;this.steps++;
 }
 advance(until:number,maxSteps=Infinity){let count=0;while(this.year<until-1e-10&&!this.boundary&&count++<maxSteps)this.step(until);return this.year;}
 private boundaryContact(){const w=this.grid.width,n=this.h.length;for(let i=0;i<n;i++)if(this.h[i]>=1&&this.initial[i]<.01){const c=i%w,r=Math.floor(i/w);if(!c||c===w-1||!r||i+w>=n)return 'The advancing ice reached the numerical domain edge.';for(const j of [i-1,i+1,i-w,i+w])if(!this.mask[j])return this.grid.water[j]?'The advancing ice reached mapped standing water. Lake-bed and calving physics are unavailable.':'The advancing ice reached the edge of verified terrain support.';}return null;}
 frame():DynamicsFrame {
  this.fluxes();const n=this.h.length,w=this.grid.width,u=new Float32Array(n),v=new Float32Array(n),countX=new Uint8Array(n),countY=new Uint8Array(n);let maxSpeed=0;
  for(let k=0;k<this.flux.length;k++){const i=this.left[k],j=this.right[k],values=this.direction[k]===0?u:v,counts=this.direction[k]===0?countX:countY,sign=this.direction[k]===0?1:-1;for(const cell of [i,j]){values[cell]+=this.flux[k]*sign;counts[cell]++;}}
  for(let i=0;i<n;i++){u[i]=this.h[i]>=1?1.25*u[i]/Math.max(1,countX[i])/this.h[i]:0;v[i]=this.h[i]>=1?1.25*v[i]/Math.max(1,countY[i])/this.h[i]:0;maxSpeed=Math.max(maxSpeed,Math.hypot(u[i],v[i]));this.balance[i]=this.mask[i]&&this.h[i]>0?this.forcing(this.bed[i]+this.h[i]):0;}
  this.boundary=this.boundaryContact();const volume=this.volume(),reach=this.reach();
  return{thickness:this.h.slice(),u,v,balance:Float32Array.from(this.balance),stats:{year:this.year,volumeM3:volume,initialVolumeM3:this.initialVolume,areaM2:this.area(),initialAreaM2:this.initialArea,reachChangeM:Number.isFinite(reach)?reach-this.initialReach:0,accumulatedM3:this.accumulated,ablatedM3:this.ablated,budgetErrorM3:volume-this.initialVolume-this.accumulated+this.ablated,maxSurfaceSpeed:maxSpeed,steps:this.steps,boundary:this.boundary}};
 }
}
