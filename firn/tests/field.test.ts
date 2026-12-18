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
