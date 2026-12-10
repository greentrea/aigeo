import assert from 'node:assert/strict';
import test from 'node:test';
test('production page renders the Calcite shell and hydrological controls',async()=>{
 const {default:worker}=await import('../dist/server/index.js');
 const r=await worker.fetch(new Request('http://localhost/',{headers:{accept:'text/html'}}),{ASSETS:{fetch:async()=>new Response('Not found',{status:404})}},{waitUntil(){},passThroughOnException(){}});
 assert.equal(r.status,200);const html=await r.text();assert.match(html,/<calcite-shell/);assert.match(html,/Flussnetz erkunden/);assert.match(html,/calcite-slider/);assert.doesNotMatch(html,/codex-preview/);
});
