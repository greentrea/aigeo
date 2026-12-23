import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {balanceFor,profiles,globalIce,relativeSize} from '../src/ice-comparison';
import {flights,captures,caption} from '../src/scene-sequence';
import {traces} from '../src/sequence-data';
import {rangeHistory} from '../src/history-playback';

const aletsch=JSON.parse(gunzipSync(readFileSync('data/glaciers/360.json.gz')).toString());
test('Annual mass uses the survey area and the net water equivalent in the same row',()=>{
 const b=balanceFor(aletsch.mass_balance,2025)!;
 assert.equal(b.row.year,2025);
 assert.equal(b.change,-111823437.5);
 assert.equal(b.uncertainty,15162500);
 assert.equal(Math.round(b.edge),499);
 assert.ok(Math.abs(b.volume*.9+b.change)<.001);
 assert.equal(balanceFor(aletsch.mass_balance,2023)!.row.year,2023);
});
test('A missing area, future survey or net gain cannot be presented as loss',()=>{
 const rows=[{year:2023,area:1000,annual_balance:1},{year:2024,annual_balance:-5},{year:2025,annual_balance:-2,area:300}];
 assert.equal(balanceFor(rows,2022),null);
 const b=balanceFor(rows,2024);
 assert.equal(b!.row.year,2023);
 assert.equal(relativeSize(b,13.259),null);
 assert.equal(relativeSize(null,13.259),null);
});
test('CO₂-only conversion preserves the range and compares the masses in tonnes',()=>{
 const r=globalIce(13.259);
 assert.equal(r.tonnes.toFixed(1),'196.2');
 assert.equal(r.low.toFixed(1),'72.9');
 assert.equal(r.high.toFixed(1),'262.5');
 const b=balanceFor(aletsch.mass_balance,2025)!;
 assert.ok(Math.abs(relativeSize(b,13.259)!-.00017548)<.000001);
 assert.throws(()=>globalIce(-1));
 assert.equal(profiles[3][1].toFixed(2),'21.98');
 assert.equal(profiles[4][1].toFixed(2),'77.27');
});
test('The two registered series have complete, ordered local frames with real gaps',()=>{
 for(const series of [flights,captures]){
  assert.deepEqual(series,[...new Set(series)].sort());
  assert.equal(series.length,10);
  for(const date of series)assert.equal(readFileSync('imagery/'+date+'.webp').subarray(8,12).toString(),'WEBP');
 }
 assert.equal(caption(flights,1).gap,'+20 years');
 assert.equal(caption(captures,1).gap,'+450 days');
 assert.equal(caption(captures,0).text,'4 Jul 2017');
});
test('Each simulated trajectory has one point per capture and valid velocity samples',()=>{
 for(const trace of traces){
  assert.equal(trace.path.length,captures.length);
  assert.ok(trace.speed>=56&&trace.speed<=91);
  for(const [x,y] of trace.path)assert.ok(x>8.01&&x<8.13&&y>46.40&&y<46.51);
 }
});
test('Sparse and recent archive filters split at 2014 and never fill missing years',()=>{
 const dates=[1950,1980,2014,2017,2025].map(year=>({year,date:String(year)}));
 const frames=(range:string)=>rangeHistory([1951,2011,2023],dates,[],range).map(f=>f.year);
 assert.deepEqual(frames('early'),[1950,1980,2014]);
 assert.deepEqual(frames('recent'),[2017,2025]);
 assert.deepEqual(frames('imagery'),[1950,1980,2014,2017,2025]);
});

import {iceMesh} from '../src/ice-volume';
import {countryShare,footprint,reduction} from '../src/ice-comparison';
import {zoomPosition} from '../src/scene';
import {sequenceCamera} from '../src/scene-sequence';

test('Group sizes, whole populations and income percentiles preserve the CO₂ denominators',()=>{
 const swiss=footprint('CHE','1000'),top=footprint('top','1000');
 assert.equal(swiss.co2,13259);
 assert.ok(Math.abs(swiss.ice.tonnes-196233.2)<1e-6);
 assert.equal((top.co2/swiss.co2).toFixed(2),'5.83');
 assert.equal(footprint('CHE','all').people,8870564);
 assert.equal(footprint('CHE','all').co2,117616000);
 assert.ok(Math.abs(footprint('top','all').co2/37641139815.3604-.16549954271160727)<1e-12);
 assert.ok(Math.abs(footprint('half','all').co2/37641139815.3604-.08419959966084065)<1e-12);
 assert.equal(footprint('custom','1000',3.7).co2,3700);
 assert.throws(()=>footprint('unknown','1'));
});
test('Historical and trade-adjusted annual emissions have different denominators',()=>{
 assert.equal(countryShare('CHE',true)!.toFixed(3),'0.171');
 assert.equal(countryShare('CHE',false)!.toFixed(3),'0.308');
 assert.equal(countryShare('USA',true)!.toFixed(3),'23.734');
 assert.equal(countryShare('AFG',false),null);
 assert.ok(countryShare('AFG',true)!>0);
});
test('Cuts change only the modelled commitment for a single year',()=>{
 const f=footprint('CHE','all');
 assert.equal(reduction(f.co2,0).ice.tonnes,0);
 assert.equal(reduction(f.co2,50).ice.tonnes,870358400);
 assert.equal(reduction(f.co2,100).remaining,0);
 assert.throws(()=>reduction(f.co2,-1));
 assert.throws(()=>reduction(f.co2,101));
});

// Integrate the triangulated solid with tetrahedra. Choosing the cut plane
// for the origin closes the gold cap at no additional signed volume.
function solid(mesh:ReturnType<typeof iceMesh>,indices:Uint32Array,origin=[0,0,0]){
 const pt=(i:number)=>[0,1,2].map(k=>mesh.position[3*indices[i]+k]-origin[k]);
 let sum=0;
 for(let i=0;i<indices.length;i+=3){
  const [x,y,z]=pt(i),[a,b,c]=pt(i+1),[u,v,w]=pt(i+2);
  sum+=(x*(b*w-c*v)+y*(c*u-a*w)+z*(a*v-b*u))/6;
 }
 return sum;
}
test('Closed drop and cube have the requested m³ and accurate highlighted fractions',()=>{
 for(const shape of ['drop','cube'] as const)for(const f of [0,.001,.25,.5,.75,1]){
  const m=iceMesh(3000,f,shape);
  assert.ok(Math.abs(solid(m,m.faces)+solid(m,m.gold)-3000)<1e-6);
  if(!f){assert.equal(m.gold.length,0);continue}
  const part=m.height*Math.cbrt(f);
  const plane=shape==='drop'?[0,0,Math.min(...Array.from(m.gold,i=>m.position[3*i+2]))]
     :[part-m.height/2,part-m.height/2,m.height-part];
  assert.ok(Math.abs(solid(m,m.gold,plane)-3000*f)<1e-6);
 }
 assert.throws(()=>iceMesh(0,0,'drop'));
});
test('Oblique playback and terrain-centred zoom retain their 3D targets',()=>{
 for(const kind of ['retreat','flow'] as const)for(const [w,h] of [[390,600],[1440,820]]){
  const c=sequenceCamera(kind,w,h);
  assert.ok(c.tilt>35&&c.tilt<80&&c.position.z>2000);
 }
 const a={longitude:8.05,latitude:46.4,z:4500},b={longitude:8.065,latitude:46.45,z:2200};
 const closer=zoomPosition(a,b,.7)!;
 const back=zoomPosition(closer,b,1/.7)!;
 assert.ok(Math.abs(back.latitude-a.latitude)<1e-9&&Math.abs(back.z-a.z)<1e-6);
 assert.equal(zoomPosition(a,b,-1),null);
});
