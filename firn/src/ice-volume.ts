// Ice-volume illustrations in local east, north, up metres.
// Keep the orange fraction volumetric, even when it is too small to see.
export type Shape='drop'|'cube';
export function iceMesh(volume:number,share:number,shape:Shape){
 if(!(volume>0&&Number.isFinite(volume)&&Number.isFinite(share)))throw RangeError('Invalid ice volume');
 const fraction=Math.min(1,Math.max(0,share));
 const position:number[]=[],color:number[]=[],faces:number[]=[],gold:number[]=[];
 const add=(x:number,y:number,z:number,shade:number,hot:boolean)=>{
  position.push(x,y,z);
  const c=hot?[255,141+72*shade,41+35*shade]:[28+140*shade,148+99*shade,201+54*shade];
  color.push(...c.map(Math.round),255);
 };
 let height=Math.cbrt(volume);
 if(shape==='cube'){
  // The cut-out touches the upper south-west corner on all three faces.
  const part=Math.cbrt(fraction);
  for(let axis=0;axis<3;axis++)for(const side of [0,1]){
   const u=(axis+1)%3,v=(axis+2)%3;
   const cuts=(a:number)=>[0,a===2?1-part:part,1];
   const x=cuts(u),y=cuts(v);
   for(let i=0;i<2;i++)for(let j=0;j<2;j++){
    if(x[i]===x[i+1]||y[j]===y[j+1])continue;
    const c=[0,0,0];c[axis]=side;c[u]=(x[i]+x[i+1])/2;c[v]=(y[j]+y[j+1])/2;
    const hot=fraction===1||(c[0]<part&&c[1]<part&&c[2]>1-part);
    const start=position.length/3;
    for(const [a,b] of [[0,0],[1,0],[1,1],[0,1]]){
     c[u]=x[i+a];c[v]=y[j+b];
     add((c[0]-.5)*height,(c[1]-.5)*height,c[2]*height,.35+c[2]*.55,hot);
    }
    const idx=side?[0,1,2,0,2,3]:[0,2,1,0,3,2];
    (hot?gold:faces).push(...idx.map(n=>start+n));
   }
  }
 }else{
  // Closed surface of revolution. Each strip is a polygonal frustum.
  const n=64,levels=96,area=n*Math.sin(2*Math.PI/n)/2;
  const ring=Array.from({length:levels+1},(_,i)=>{
   const z=.5-.5*Math.cos(Math.PI*i/levels);
   return {z,r:1.04*Math.sqrt(z)*Math.pow(1-z,1.24)};
  });
  type Ring=typeof ring[number];
  const size=(a:Ring,b:Ring)=>area*(b.z-a.z)*(a.r*a.r+a.r*b.r+b.r*b.r)/3;
  const full=ring.slice(1).reduce((total,b,i)=>total+size(ring[i],b),0);
  height=Math.cbrt(volume/full);
  // Cut the exact cap volume using the linear radius on each strip.
  let remaining=full*fraction;
  const strip=(a:Ring,b:Ring,hot:boolean)=>{
   const start=position.length/3;
   for(const {z,r} of [a,b])for(let i=0;i<n;i++){
    const t=i*2*Math.PI/n;
    const shine=.42*Math.exp(-21*(1-Math.cos(t+1.92))-32*(z-.42)**2);
    add(r*Math.cos(t)*height,r*Math.sin(t)*height,z*height,Math.min(1,.08+.75*z+shine),hot);
   }
   for(let i=0;i<n;i++){
    const j=start+i,k=start+(i+1)%n,f=hot?gold:faces;
    if(a.r>0)f.push(j,k,k+n);
    if(b.r>0)f.push(j,k+n,j+n);
   }
  };
  for(let i=levels;i>0;i--){
   const a=ring[i-1],b=ring[i],dv=size(a,b);
   if(remaining>=dv||fraction===1){strip(a,b,true);remaining-=dv;continue}
   if(remaining>0){
    let lo=0,hi=1;
    const point=(f:number)=>({r:a.r+(b.r-a.r)*f,z:a.z+(b.z-a.z)*f});
    for(let j=0;j<42;j++){const mid=(lo+hi)/2;if(size(point(mid),b)>remaining)lo=mid;else hi=mid}
    const cut=point((lo+hi)/2);
    strip(cut,b,true);strip(a,cut,false);remaining=0;
   }else strip(a,b,false);
  }
 }
 return {height,position:new Float64Array(position),color:new Uint8Array(color),faces:new Uint32Array(faces),gold:new Uint32Array(gold)};
}
