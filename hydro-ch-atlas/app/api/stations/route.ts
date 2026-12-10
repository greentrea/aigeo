import {normalizeStations} from '../../../lib/stations';
import {parseZhCurrent,ZH_TABLE_URL} from '../../../lib/zh-parser.mjs';
import locations from '../../../lib/zh-station-locations.json';
import snapshot from '../../../public/data/stations-snapshot.json';
import references from '../../../public/data/historical-references.json';
export const dynamic='force-dynamic';
export async function GET(){
 const results=await Promise.allSettled([
  (async()=>{const r=await fetch('https://www.hydrodaten.admin.ch/web-hydro-maps/hydro_sensor_pq.geojson',{signal:AbortSignal.timeout(12000)});if(!r.ok)throw Error('BAFU');const data=await r.json() as {features:any[]};return normalizeStations(data.features).stations.map(s=>({...s,source:'BAFU'}));})(),
  (async()=>{const r=await fetch(ZH_TABLE_URL,{signal:AbortSignal.timeout(12000)});if(!r.ok)throw Error('ZH');return parseZhCurrent(await r.text(),locations);})(),
  (async()=>{const since=new Date(Date.now()-35*60000).toISOString();const query=`{water{observations{data_live(limit:10000,where:{timestamp:{_gte:"${since}"}}){stationNo parameterName timestamp value}}}}`;const r=await fetch('https://data.bafu.admin.ch/api',{method:'POST',body:JSON.stringify({query}),headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(12000)});if(!r.ok)throw Error('BAFU T');const d=await r.json() as any;return d.data.water.observations.data_live as any[];})()
 ]);
 const byKey=new Map<string,any>((snapshot.stations as any[]).map(s=>[s.key,{...s}]));
 for(const r of results.slice(0,2))if(r.status==='fulfilled')for(const s of r.value){const old=byKey.get(s.key);byKey.set(s.key,{...old,...s,temperature:old?.temperature,level:s.level??old?.level,velocity:old?.velocity,temperatureReference:old?.temperatureReference});}
 const live=results[2];if(live.status==='fulfilled')for(const row of live.value.sort((a:any,b:any)=>a.timestamp.localeCompare(b.timestamp))){const s=byKey.get(row.stationNo);if(!s)continue;const param=row.parameterName==='WT'?'temperature':row.parameterName==='W'?'level':null;if(param&&(!s[param]?.measuredAt||row.timestamp>s[param].measuredAt))s[param]={value:row.value,unit:param==='temperature'?'°C':'m ü. M.',measuredAt:row.timestamp};}
 const stations=[...byKey.values()].map(s=>({...s,reference:(references.stations as Record<string,any>)[s.key]??null})).sort((a,b)=>a.name.localeCompare(b.name,'de-CH'));
 return Response.json({stations,updatedAt:stations.map(s=>s.measuredAt).filter(Boolean).sort().at(-1)??null,importedAt:(snapshot as any).meta?.retrievedAt,source:'live+import',warnings:results.slice(0,2).flatMap((r,i)=>r.status==='rejected'?[`${i===0?'BAFU':'Zürich'}: letzter Importstand wird verwendet`]:[])},{headers:{'Cache-Control':'public, max-age=60, s-maxage=180'}});
}
