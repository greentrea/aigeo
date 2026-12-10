import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {stationComparison,referenceMean,observationMonth} from '../lib/hydro-reference.ts';
import {estimateVelocity,effectiveVelocity,wavePixelsPerSecond,cumulativeDistances,sampleLine,ripplePoints,trailingSections} from '../lib/flow-motion.ts';
import {NetworkEngine} from '../lib/network-engine.ts';
import {mercator} from '../lib/map-performance.ts';
const reference={key:'ZH522',source:'ZH',periodStart:1965,periodEnd:2025,monthlyMeans:Array(12).fill(2),sourceUrl:'https://example.org/original',method:'published_monthly'};
const station=(overrides={})=>({id:1,key:'ZH522',name:'Test',waterbody:'Test',kind:'river',longitude:8.005,latitude:47,status:'no_data',value:5,mean24h:4,unit:'m³/s',measuredAt:new Date().toISOString(),failure:null,reference,...overrides});
test('Monthly deviation compares 24h mean with matching historical month and remains distinct from official classes',()=>{
 const s=station(),c=stationComparison(s,'monthly');assert.equal(c.value,4);assert.equal(c.mean,2);assert.equal(c.deviation,100);assert.equal(c.valueKind,'24h');assert.equal(stationComparison(s,'official'),null);
 const instant=stationComparison(station({mean24h:null}),'monthly');assert.equal(instant.value,5);assert.equal(instant.valueKind,'instant');
 assert.equal(stationComparison(station({value:0,mean24h:0}),'monthly').deviation,-100);
 for(const s of [station({measuredAt:'2020-01-01T00:00:00Z'}),station({failure:'gestört'}),station({reference:{...reference,monthlyMeans:Array(12).fill(0)}})])assert.equal(stationComparison(s,'monthly'),null);
});
test('Reference month follows Swiss observation date at a UTC month boundary',()=>{
 const s=station({measuredAt:'2026-10-31T23:30:00Z',reference:{...reference,monthlyMeans:Array.from({length:12},(_,i)=>i+1)}});assert.equal(observationMonth(s),10);assert.equal(referenceMean(s),11);
});
test('Velocity prioritises explicit v, labels the Q/reference proxy, and uses an assumption when data are missing',()=>{
 assert.deepEqual(estimateVelocity(2,999,2),{value:2,source:'field',ratio:null});
 const p=estimateVelocity(null,8,2);assert.equal(p.source,'proxy');assert.equal(p.value,4**.4);assert.equal(estimateVelocity(null,0,2).value,0);
 assert.equal(estimateVelocity(null,1,0).source,'assumed');assert.equal(estimateVelocity(null,null,null).value,1);
 assert.equal(effectiveVelocity(p,'auto',2),p.value*2);assert.equal(effectiveVelocity(estimateVelocity(2,1,1),'auto',3),2);assert.equal(effectiveVelocity(p,'data',1),0);
 assert.equal(wavePixelsPerSecond(2)/wavePixelsPerSecond(1),2);
});
test('Straight fronts span exactly the river width, turn perpendicular to its tangent, and fade upstream',()=>{
 const xy=new Float32Array([0,0,10,0,10,10]),d=cumulativeDistances(xy),p=sampleLine(xy,d,15);
 for(const width of [.6,2,6,12]){const [a,b]=ripplePoints(p,width);assert.ok(Math.abs(Math.hypot(b[0]-a[0],b[1]-a[1])-width)<1e-10);assert.equal((a[0]+b[0])/2,p.x);assert.equal((a[1]+b[1])/2,p.y);assert.equal((b[0]-a[0])*p.tx+(b[1]-a[1])*p.ty,0);}
 const tail=trailingSections(xy,d,18,6,10);assert.equal(tail[0].alpha,0);assert.equal(tail.at(-1).alpha,1);assert.ok(tail.every((s,i)=>!i||s.alpha>=tail[i-1].alpha));
});
test('Cantonal monthly reference can colour connected reaches and drive a proxy without propagating Q',()=>{
 const raw=Array.from({length:4},(_,i)=>({id:i+1,fromNode:i,toNode:i+1,watercourseId:'test',name:'Test',lengthM:1000,order:5,annualMQ:2,coordinates:[[8+i*.01,47],[8+(i+1)*.01,47]]}));
 const e=new NetworkEngine([],raw,[station()]),[cx,cy]=mercator([8.02,47]);
 const f=e.frame({id:1,cx,cy,resolution:10,width:900,height:600,area:30,minQ:0,mode:'condition',infer:true,velocityMode:'auto',comparisonBasis:'monthly'});
 assert.equal(f.stats.direct,1);assert.equal(f.stats.derived,3);assert.equal(f.stats.velocityProxies,4);assert.equal(e.byId.get(4).direct,undefined);assert.equal(e.byId.get(4).q,2);
 assert.ok(f.paths.every(p=>p.velocitySource==='proxy'));
});
test('Bundled reference coverage, source periods and unit conversion are retained',()=>{
 const d=JSON.parse(fs.readFileSync(new URL('../public/data/historical-references.json',import.meta.url)));
 assert.ok(Object.keys(d.stations).length>=212);
 assert.equal(d.stations.ZH522.monthlyMeans[9],.564);assert.equal(d.stations.ZH589.monthlyMeans[0],.392);
 assert.equal(d.stations.ZH511.sampleYears,57);assert.equal(d.stations.ZH511.spanYears,58);assert.equal(d.stations.ZH506.sampleYears,2);assert.match(d.stations.ZH589.archiveNotes,/Provisorische/);
 for(const r of Object.values(d.stations)){assert.equal(r.monthlyMeans.length,12);assert.ok(r.sourceUrl.startsWith('https://'));}
});
