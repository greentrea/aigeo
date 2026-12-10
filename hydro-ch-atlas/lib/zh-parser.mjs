/** Public AWEL sources; fetch these server-side (no cross-origin browser permission). */
export const ZH_TABLE_URL = 'https://hydroproweb.zh.ch/Listen/AktuelleWerte/aktuelle_werte.html';
export const ZH_MAP_URL = 'https://hydroproweb.zh.ch/Karten/A1%20Pegel%20und%20Abfl%C3%BCsse/PegelAbfl.html';
const entities = {nbsp:' ',amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",auml:'ä',ouml:'ö',uuml:'ü',Auml:'Ä',Ouml:'Ö',Uuml:'Ü',szlig:'ß',sup3:'³'};
const decode = s => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (all, code) => code[0] === '#' ? String.fromCodePoint(parseInt(code.slice(code[1].toLowerCase() === 'x' ? 2 : 1), code[1].toLowerCase() === 'x' ? 16 : 10)) : (entities[code] ?? all));
const text = s => decode(s.replace(/<[^>]*>/g,' ')).replace(/\s+/g,' ').trim();
const normalize = s => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]/g,'');
const numeric = s => { const v=s.replace(/[’'\s]/g,'').replace(',','.'); return /^-?\d+(?:\.\d+)?$/.test(v) ? Number(v) : null; };
const q = (s, factor) => { const n=numeric(s); return n === null ? null : Math.round(n*factor*1e6)/1e6; };

/** Switzerland uses Europe/Zurich; the current table explicitly switches CET/CEST.
 * Produces +01:00 or +02:00 according to the observation date, never the server TZ.
 * A repeated autumn 02:xx hour has no disambiguator in the source; choose the later occurrence.
 */
export function zurichISO(stamp) {
  const m=stamp.match(/^(\d{2}):(\d{2})(?::(\d{2}))?\s+(\d{2})\.(\d{2})\.(\d{4})$/);
  if (!m) return null;
  const [,hh,mm,ss='00',dd,month,year]=m;
  const wall=Date.UTC(+year,+month-1,+dd,+hh,+mm,+ss);
  const fmt=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Zurich',timeZoneName:'shortOffset'});
  const offsetAt = utc => {
    const name=fmt.formatToParts(new Date(utc)).find(p=>p.type==='timeZoneName')?.value ?? '';
    const z=name.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/);
    return z ? (z[1]==='-'?-1:1)*(+z[2]*60 + +(z[3]??0)) : 0;
  };
  let offset=offsetAt(wall);
  for(let i=0;i<3;i++) offset=offsetAt(wall-offset*60000);
  const suffix=`${offset<0?'-':'+'}${String(Math.floor(Math.abs(offset)/60)).padStart(2,'0')}:${String(Math.abs(offset)%60).padStart(2,'0')}`;
  return `${year}-${month}-${dd}T${hh}:${mm}:${ss}${suffix}`;
}

function lv95(e,n) {
  const y=(e-2600000)/1e6,x=(n-1200000)/1e6;
  return {longitude:(2.6779094+4.728982*y+0.791484*y*x+0.1306*y*x*x-0.0436*y*y*y)*100/36,
    latitude:(16.9023892+3.238272*x-0.270978*y*y-0.002528*x*x-0.0447*y*y*x-0.014*x*x*x)*100/36};
}

/** Pure metadata parser for the official current map. Map X = LV95 northing, Y = easting.
 * The bundled JSON contains only the 39 verified table joins; refreshing this metadata is optional.
 */
export function parseZhLocations(mapHtml) {
  const locations={};
  const parts=mapHtml.split(/<div\b[^>]*\bid="PopUp-[^"]+"[^>]*>/i).slice(1);
  for(const block of parts) {
    const m=block.match(/<td>\s*<div[^>]*>([\s\S]*?)<a href="https:\/\/map\.geo\.admin\.ch\/\?X=(\d+)&Y=(\d+)/i);
    if(!m) continue;
    const title=text(m[1].split(/<br\s*\/?>/i)[0]);
    const id=title.match(/^(\d{3})\s+(.+)$/);
    if(!id) continue; // Excludes BAFU (LH prefix), SG, and TG stations.
    const key=`ZH${id[1]}`,notes=text(m[1]).slice(title.length).trim();
    const day=[...block.matchAll(/<a href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)].find(a=>text(a[2])==='letzter Tag');
    locations[key]={key,name:id[2],waterbody:id[2].split(/[- ]/)[0],...lv95(+m[3],+m[2]),easting:+m[3],northing:+m[2],aliases:[id[2]],
      sourceUrl:day?new URL(decode(day[1]),ZH_MAP_URL).href.split('?')[0]:ZH_MAP_URL,
      sourceNotes:notes,failure:/ungenau|eingestellt|ausser Betrieb/i.test(notes)?notes:null};
  }
  return locations;
}

/** Pure HTML -> Station[] parser, structurally compatible with lib/hydrology.ts.
 * locations is zh-station-locations.json. No frozen measurement values are used.
 * Every station keeps status=no_data: the source has no official seasonal norm class.
 * Keep original measuredAt and failure: the application's freshness gate rejects stale/bad data.
 */
export function parseZhCurrent(tableHtml, locations) {
  const lookup=new Map();
  for(const loc of Object.values(locations)) for(const alias of [loc.name,...(loc.aliases??[])]) lookup.set(normalize(alias),loc);
  const stations=[];
  for(const row of tableHtml.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells=[...row[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(m=>text(m[1]));
    if(cells.length!==9) continue;
    const [name,unit,stamp,value,,,mean,max,min]=cells;
    if(!['l/s','m3/s','m³/s'].includes(unit)) continue;
    const loc=lookup.get(normalize(name));
    if(!loc) continue;
    const factor=unit==='l/s'?.001:1, measuredAt=zurichISO(stamp), discharge=q(value,factor);
    if(!measuredAt) continue; // Never label a malformed date as current.
    stations.push({id:10000+Number(loc.key.slice(2)),key:loc.key,name:loc.name,waterbody:loc.waterbody,kind:'river',
      longitude:loc.longitude,latitude:loc.latitude,status:'no_data',value:discharge,unit:'m³/s',measuredAt,
      min24h:q(min,factor),mean24h:q(mean,factor),max24h:q(max,factor),waterLevel:null,
      discharge:discharge===null?null:String(discharge),thresholds:[null,null,null,null],failure:loc.failure??null,
      source:'ZH',sourceUrl:loc.sourceUrl,sourceNotes:loc.sourceNotes??null});
  }
  return stations.sort((a,b)=>a.name.localeCompare(b.name,'de-CH'));
}
