import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {observations as obs} from '../field/observations.js';
import {scenarios} from '../field/scenarios.js';
import {initial,people,change,estimate,ice,countries} from '../footprints/model.js';

const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,`${a} ≠ ${b}`);
const file=path=>new URL('../'+path,import.meta.url);
const source=path=>JSON.parse(gunzipSync(readFileSync(file(path))));
test('Each real acquisition has a frame and retains the calendar gap',()=>{
 const times=obs.acquisitions.map(x=>Date.parse(x.time));
 assert.deepEqual(times.slice(1).map((t,i)=>Math.round((t-times[i])/86400000)),[20,8,30,2,13,5,15,5,7,3]);
 for(const {id,time} of obs.acquisitions){
   const date=time.slice(0,10).replaceAll('-','');
   assert.ok(id.includes(date));
   assert.ok(existsSync(file('field/media/s2-'+date.slice(4)+'.webp')));
 }
 for(const y of obs.flights)assert.ok(existsSync(file('field/media/'+y+'.webp')));
});
test('The retreat readout agrees with non-overlapping WGMS observations',()=>{
 const rows=source('data/glaciers/360.json.gz').front_variation.filter(x=>x.begin_date>='1950'&&x.end_date<'2024'&&!['1989-07-02','1990-07-02'].includes(x.end_date));
 assert.equal(rows.length,72);
 for(let i=1;i<rows.length;i++)assert.equal(rows[i].begin_date.slice(0,4),rows[i-1].end_date.slice(0,4));
 obs.flights.forEach((year,i)=>near(obs.change[i],rows.filter(r=>+r.end_date.slice(0,4)<=year).reduce((sum,r)=>sum+r.length_change,0)));
});
test('Both map labels match the GLAMOS source for all three years',()=>{
 const model=source('projections/glaciers/B36-26.json.gz').scenarios;
 for(const y of [2050,2080,2100]){
  ['SSP126','SSP585'].forEach((key,i)=>{
   const s=model[key];
   assert.equal(scenarios[y][i].area,s.areaKm2[s.years.indexOf(y)]);
   assert.ok(scenarios[y][i].shape.startsWith('M'));
  });
 }
});
test('A late bus enables a trip and has no effect until Sam takes it',()=>{
 const p=people[1],s=initial(p);
 assert.equal(change(p,s,'travel','bus'),s);
 const late=change(p,s,'late',true);
 assert.deepEqual(estimate(p,s),estimate(p,late));
 const riding=change(p,late,'travel','bus');
 near(estimate(p,s).total-estimate(p,riding).total,120*(.16272-.10385));
 assert.deepEqual(change(p,riding,'late',false),s);
 assert.equal(change(p,s,'gas',70),s);
 const repaired=change(p,change(p,s,'repair',true),'gas',70);
 near(estimate(p,s).heat-estimate(p,repaired).heat,30*.18296);
});
test('Switching lunch changes CO₂e only, and cycling removes direct commuting emissions',()=>{
 const p=people[0],s=initial(p);
 const first=estimate(p,s),tofu=estimate(p,change(p,s,'meal','tofu'));
 near(first.total,60*.10385+70*.18296+.3*9.87);
 near(first.total-tofu.total,.3*(9.87-3.16));
 near(first.directCO2,tofu.directCO2);
 near(estimate(p,change(p,s,'travel','cycle')).directCO2,70*.18259);
});
test('Annual averages and the published mass interval keep consistent units',()=>{
 near(countries.Switzerland,13.071);
 near(countries.World,4.735);
 const ch=ice(countries.Switzerland);
 near(ch.low,71.8905);near(ch.central,193.4508);near(ch.high,258.8058);
 for(const value of Object.values(countries)){
   const r=ice(value);
   assert.ok(r.low<r.central && r.central<r.high);
   near(ice(value*1000).central,r.central*1000);
 }
 assert.throws(()=>ice(NaN));
});
