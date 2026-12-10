import test from 'node:test';
import assert from 'node:assert/strict';
import {gunzipSync} from 'node:zlib';
import {readFileSync} from 'node:fs';
import {NetworkEngine,clipPath,simplify,mergeDrawPaths} from '../lib/network-engine.ts';
import {mercator} from '../lib/map-performance.ts';
import {normalizeStations} from '../lib/stations.ts';
import {parseZhCurrent,zurichISO} from '../lib/zh-parser.mjs';
const arc=(id,from,to,lon,overrides={})=>({id,fromNode:from,toNode:to,nextDown:id+1,watercourseId:'test',name:'Test',lengthM:1000,order:5,annualMQ:2,coordinates:[[lon,47],[lon+.01,47]],...overrides});
const gauge=(lon,overrides={})=>({id:1,key:'1',name:'Teststation',waterbody:'Test',kind:'river',longitude:lon,latitude:47,status:'low',value:10,unit:'m³/s',measuredAt:new Date().toISOString(),failure:null,...overrides});
const view=(overrides={})=>({id:1,cx:mercator([8.02,47])[0],cy:mercator([8.02,47])[1],resolution:10,width:900,height:600,area:30,minQ:0,mode:'condition',infer:true,velocityMode:'schematic',...overrides});
test('Clipping preserves separate visible pieces and simplification preserves true bends',()=>{
 const pieces=clipPath([[-2,0],[0,0],[2,2],[0,.8],[-2,.8]],[-1,-1,1,1]);
 assert.equal(pieces.length,2);assert.deepEqual(pieces[0][0],[-1,0]);
 const p=[[0,0],[1,.01],[2,0],[3,2],[4,2]];assert.deepEqual(simplify(p,.1),[[0,0],[2,0],[3,2],[4,2]]);
});
test('A class follows connected watercourse nodes; current Q is never propagated',()=>{
 const e=new NetworkEngine([],Array.from({length:5},(_,i)=>arc(i+1,i,i+1,8+i*.01)),[gauge(8.005)]);
 assert.equal(e.byId.get(1).comparison.derived,false);
 assert.equal(e.byId.get(3).comparison.derived,true);
 assert.equal(e.byId.get(3).direct,undefined);assert.equal(e.byId.get(3).q,2);
 const f=e.frame(view({infer:false}));assert.equal(f.stats.derived,0);assert.equal(f.stats.direct,1);assert.ok(f.stats.missing>0);
});
test('Comparison propagation stops at a major tributary, another gauge, and 20 km without cascading',()=>{
 const chain=Array.from({length:30},(_,i)=>arc(i+1,i,i+1,8+i*.01));
 const e=new NetworkEngine([],chain,[gauge(8.005)]);
 assert.ok(e.byId.get(21).comparison);assert.equal(e.byId.get(22).comparison,undefined);
 const junction=new NetworkEngine([],[...chain,arc(100,99,2,7.9,{watercourseId:'side',order:4})],[gauge(8.005)]);
 assert.ok(junction.byId.get(2).comparison);assert.equal(junction.byId.get(3).comparison,undefined);
 const two=new NetworkEngine([],chain,[gauge(8.005),gauge(8.045,{key:'2',status:'high'})]);
 assert.equal(two.byId.get(5).comparison.station.key,'2');assert.equal(two.byId.get(5).comparison.derived,false);
});
test('Stale observations, lakes and unknown classes cannot create a comparison',()=>{
 for(const s of [gauge(8.005,{measuredAt:'2020-01-01T00:00:00Z'}),gauge(8.005,{failure:'gestört'}),gauge(8.005,{kind:'lake'}),gauge(8.005,{status:'no_data'})]){
  const e=new NetworkEngine([],[arc(1,0,1,8),arc(2,1,2,8.01)],[s]);assert.ok(e.segments.every(s=>!s.comparison));
 }
});
test('Movement joins only contiguous nodes on the same course and style',()=>{
 const p=(id,from,to,xy,course='a')=>({id,from,to,course,xy:new Float32Array(xy),color:'#fff',width:2,derived:false,velocity:null,length:10});
 const merged=mergeDrawPaths([p(1,'0','1',[0,0,10,0]),p(2,'1','2',[10,0,20,0]),p(3,'2','3',[20,0,30,0],'b')]);
 assert.equal(merged.length,2);assert.deepEqual([...merged[0].xy],[0,0,10,0,20,0]);assert.equal(merged[0].length,20);
});
test('Real GWN25 overview is indexed once; viewport preparation stays within geometry budgets',()=>{
 const data=JSON.parse(gunzipSync(readFileSync(new URL('../public/data/swiss-network/overview.json.gz',import.meta.url))));
 const e=new NetworkEngine([],data.rivers,[]);assert.equal(e.segments.length,16640);
 const f=e.frame(view({resolution:900,width:1300,height:1000}));assert.ok(f.stats.drawn>5000);assert.ok(f.stats.drawn<=16000);assert.ok(f.stats.vertices<=100000);
 for(const p of f.paths){assert.ok([...p.xy].every(Number.isFinite));assert.ok(p.xy.length>=4);}
});
test('BAFU l/s observations normalize to m³/s without changing lake units; Zurich timestamps respect DST',()=>{
 const p={kind:'river',unit_short:'l/s',last_value:250,mean_24h:200,name:'Test',last_measured_at:'2026-10-26T09:20:00+01:00'};
 const a=normalizeStations([{id:1,geometry:{coordinates:[2600000,1200000]},properties:p}]).stations[0];assert.equal(a.value,.25);assert.equal(a.mean24h,.2);assert.equal(a.unit,'m³/s');
 assert.equal(zurichISO('09:20 26.10.2026'),'2026-10-26T09:20:00+01:00');assert.equal(zurichISO('09:20 23.10.2026'),'2026-10-23T09:20:00+02:00');
 const row='<tr><td>Test</td><td>l/s</td><td>09:20 26.10.2026</td><td>250</td><td></td><td></td><td>200</td><td>300</td><td>100</td></tr>';
 const z=parseZhCurrent(row,{ZH500:{key:'ZH500',name:'Test',waterbody:'Test',longitude:8,latitude:47}})[0];assert.equal(z.value,.25);assert.equal(z.status,'no_data');
});
