import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {associate,bucket,distanceToRiver,fresh,paths} from '../lib/hydrology.ts';
const river=(id,coords,next=0)=>({type:'Feature',geometry:{type:'LineString',coordinates:coords},properties:{HYRIV_ID:id,NEXT_DOWN:next,DIS_AV_CMS:5,UPLAND_SKM:100,ORD_STRA:2,LENGTH_KM:1,MAIN_RIV:1}});
const now=Date.now();
const station={key:'1234',kind:'river',longitude:8,latitude:47,unit:'m³/s',value:10,measuredAt:new Date(now).toISOString(),failure:null};
test('Only recent, unambiguous river-discharge observations may influence a reach',()=>{
 const r=river(1,[[7.99,47],[8.01,47]]);
 assert.equal(distanceToRiver(station,r),0);
 assert.equal(associate([r],[station],now).get(1).station.key,'1234');
 for(const bad of [{...station,kind:'lake'},{...station,unit:'m ü.M.'},{...station,value:null},{...station,measuredAt:new Date(now-4*3600000).toISOString()},{...station,failure:'Sensor gestört'},{...station,latitude:48}])assert.equal(associate([r],[bad],now).size,0);
 assert.equal(associate([r,river(2,[[7.99,47.0001],[8.01,47.0001]])],[station],now).size,0);
});
test('No propagation to an adjacent unmeasured reach, even in a chain',()=>{
 const a=river(1,[[7.99,47],[8.001,47]],2),b=river(2,[[8.001,47],[8.01,47]]);
 const result=associate([a,b],[station],now);assert.equal(result.size,1);assert.equal(result.get(1).station.value,10);assert.equal(result.has(2),false);
});
test('Discharge classification includes true zero and rejects missing data',()=>{assert.equal(bucket(0),0);assert.equal(bucket(1),1);assert.equal(bucket(500),5);assert.equal(bucket(null),-1);assert.equal(bucket(-1),-1);assert.equal(bucket(NaN),-1);});
test('Bundled source has unique reaches and downstream connectivity, including a dense Swiss network',()=>{
 const rs=JSON.parse(readFileSync(new URL('../public/data/rivers.geojson',import.meta.url))).features;const index=new Map(rs.map(r=>[r.properties.HYRIV_ID,r]));assert.equal(index.size,rs.length);assert.ok(rs.length>3000);
 let n=0;
 for(const r of rs){const next=index.get(r.properties.NEXT_DOWN);assert.ok(r.properties.UPLAND_SKM>=30);assert.ok(Number.isFinite(r.properties.DIS_AV_CMS));for(const p of paths(r)){assert.ok(p.length>=2);assert.ok(p.every(c=>c.length===2&&c.every(Number.isFinite)));}if(next){const a=paths(r)[0].at(-1),b=paths(next)[0][0];assert.ok(Math.hypot(a[0]-b[0],a[1]-b[1])<.015,`Downstream join ${r.properties.HYRIV_ID}`);n++;}}
 assert.ok(n>3000);
});
