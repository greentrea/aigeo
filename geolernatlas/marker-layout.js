// Screen-space clusters; fan-out positions are visual only. Geographic coordinates stay unchanged.
export function clusterPoints(points, radius=42){
 const clusters=[];
 for(const point of [...points].sort((a,b)=>a.key.localeCompare(b.key))){
  let best=null,dist=Infinity;
  for(const c of clusters){const d=Math.hypot(point.x-c.x,point.y-c.y);if(d<radius&&d<dist){const nx=(c.x*c.points.length+point.x)/(c.points.length+1),ny=(c.y*c.points.length+point.y)/(c.points.length+1);if(c.points.every(p=>Math.hypot(p.x-nx,p.y-ny)<=radius)){best=c;dist=d;}}}
  if(best){best.x=(best.x*best.points.length+point.x)/(best.points.length+1);best.y=(best.y*best.points.length+point.y)/(best.points.length+1);best.points.push(point);}else clusters.push({x:point.x,y:point.y,points:[point]});
 }
 for(const c of clusters){const seen=new Set();c.entries=c.points.filter(p=>!seen.has(p.resource.id)&&seen.add(p.resource.id));c.id=c.points.map(p=>p.key).sort().join('|');}
 return clusters;
}
export function fanPositions(count,cx,cy,width,height){
 const r=count<=1?0:count<=5?66:count<=9?88:109,pad=r+28;
 const x=Math.min(Math.max(cx,pad),Math.max(pad,width-pad)),y=Math.min(Math.max(cy,r+(width<600?190:95)),Math.max(r+(width<600?190:95),height-r-200));
 return Array.from({length:count},(_,i)=>{const angle=-Math.PI/2+i*Math.PI*2/count;return{x:x+Math.cos(angle)*r,y:y+Math.sin(angle)*r}});
}
