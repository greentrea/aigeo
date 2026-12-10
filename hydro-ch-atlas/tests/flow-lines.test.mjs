import assert from 'node:assert/strict';
import test from 'node:test';
import {dischargeWidth,flowPixelsPerSecond} from '../lib/map-performance.ts';
import {discoverFields,serviceFeatureToRiver} from '../lib/river-service.ts';
test('Service schema never mistakes discharge for velocity or invents missing values',()=>{
 const fields=discoverFields([{name:'OBJECTID',type:'esriFieldTypeOID'},{name:'Q_M3S'},{name:'VELOCITY',alias:'Unknown units'}]);assert.equal(fields.discharge,'Q_M3S');assert.equal(fields.velocity,null);
 const m=discoverFields([{name:'HYRIV_ID'},{name:'NEXT_DOWN'},{name:'DIS_AV_CMS'},{name:'V_MS'}]);
 const r=serviceFeatureToRiver({attributes:{HYRIV_ID:3,NEXT_DOWN:4,DIS_AV_CMS:70,V_MS:1.3},geometry:{paths:[[[8,47],[8.1,47.1]]]}},m);
 assert.equal(r.properties.DIS_AV_CMS,70);assert.equal(r.properties.VELOCITY_MS,1.3);assert.equal(r.properties.UPLAND_SKM,null);
});

test('Width depends on Q and movement depends only on independent v or schematic tempo',()=>{
 assert.ok(dischargeWidth(1000)>dischargeWidth(1));
 assert.equal(flowPixelsPerSecond(null,'schematic',10,47),22);
 assert.equal(flowPixelsPerSecond(null,'data',10,47),0);
 assert.equal(flowPixelsPerSecond(2,'data',10,47)/flowPixelsPerSecond(1,'data',10,47),2);
});
