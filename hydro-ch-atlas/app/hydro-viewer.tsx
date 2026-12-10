"use client";
import {useCallback,useEffect,useMemo,useRef,useState} from "react";
import HydroMap,{loadSdk,type FlowOptions,type RiverSelection} from "./hydro-map";
import {STATUS,fresh,type Station,type HydroStatus,type River} from "../lib/hydrology";
import {loadRiverService,RIVER_SERVICE_URL,ServiceAccessError,type ServiceState} from "../lib/river-service";
import DataPanel from './data-panel';
import {arcgisStationLayer, fetchArcgisStations, mergeArcgisStations} from '../lib/arcgis-stations';
import {ReferenceCard,VelocityCard} from './hydro-details';
import {stationComparison,referenceMean,percentLabel} from '../lib/hydro-reference';
import {estimateVelocity} from '../lib/flow-motion';
type SeriesTrace={name:string;unit:string;color:string;points:Array<{time:string;value:number}>};
type SeriesResponse={title:string;traces:SeriesTrace[];updatedAt:string|null};
const numberFormatter=new Intl.NumberFormat("de-CH",{maximumFractionDigits:2});
const compactFormatter=new Intl.NumberFormat("de-CH",{maximumFractionDigits:1});
const timeFormatter=new Intl.DateTimeFormat("de-CH",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit",timeZone:"Europe/Zurich"});
function formatValue(value:number|null,unit=""){return value===null||!Number.isFinite(value)?"–":`${numberFormatter.format(value)} ${unit}`.trim();}
function formatTime(value:string|null){return !value?"Zeit unbekannt":timeFormatter.format(new Date(value)).replace(","," ·");}
function Control({tag="calcite-switch",event="calciteSwitchChange",onChange,...props}:any){const ref=useRef<any>(null),fn=useRef(onChange);fn.current=onChange;useEffect(()=>{const el=ref.current;const cb=(e:any)=>fn.current(e.target);el.addEventListener(event,cb);return()=>el.removeEventListener(event,cb);},[event]);return tag==="calcite-slider"?<calcite-slider ref={ref} {...props}/>:tag==="calcite-input"?<calcite-input ref={ref} {...props}/>:tag==="calcite-select"?<calcite-select ref={ref} {...props}/>:<calcite-switch ref={ref} {...props}/>;}
function SeriesChart({ trace }: { trace: SeriesTrace | null }) {
  if (!trace || trace.points.length < 2) return <div className="chart-empty">Für diese Messstation ist keine Zeitreihe verfügbar.</div>;
  const width = 900;
  const height = 245;
  const pad = { left: 52, right: 22, top: 18, bottom: 35 };
  const values = trace.points.map((point) => point.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const spread = Math.max(max - min, Math.max(Math.abs(max), 1) * 0.08);
  const yMin = ['Abfluss','Geschwindigkeit'].includes(trace.name)?Math.max(0,min-spread*.16):min-spread*.16;
  const yMax = max + spread * 0.16;
  const times = trace.points.map((point) => new Date(point.time).getTime());
  const tMin = Math.min(...times);
  const tMax = Math.max(...times);
  const x = (time: number) => pad.left + ((time - tMin) / Math.max(tMax - tMin, 1)) * (width - pad.left - pad.right);
  const y = (value: number) => pad.top + (1 - (value - yMin) / Math.max(yMax - yMin, 1)) * (height - pad.top - pad.bottom);
  const path = trace.points.map((point, index) => `${index ? "L" : "M"}${x(times[index]).toFixed(1)},${y(point.value).toFixed(1)}`).join(" ");
  const area = `${path} L${x(tMax)},${height - pad.bottom} L${x(tMin)},${height - pad.bottom} Z`;
  const ticks = [0, 1, 2, 3].map((index) => yMin + ((yMax - yMin) * index) / 3);
  const dateTicks = [0, 1, 2, 3].map((index) => tMin + ((tMax - tMin) * index) / 3);
  const chartDate = new Intl.DateTimeFormat("de-CH", { day: "2-digit", month: "2-digit" });

  return (
    <div className="chart-wrap">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${trace.name} als Zeitreihe`}>
        <defs><linearGradient id="hydroArea" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={trace.color} stopOpacity="0.3" /><stop offset="100%" stopColor={trace.color} stopOpacity="0.015" /></linearGradient></defs>
        {ticks.map((tick) => <g key={tick}><line x1={pad.left} x2={width - pad.right} y1={y(tick)} y2={y(tick)} className="chart-grid" /><text x={pad.left - 10} y={y(tick) + 4} textAnchor="end" className="chart-label">{compactFormatter.format(tick)}</text></g>)}
        {dateTicks.map((tick) => <text key={tick} x={x(tick)} y={height - 9} textAnchor="middle" className="chart-label">{chartDate.format(new Date(tick))}</text>)}
        <path d={area} fill="url(#hydroArea)" />
        <path d={path} fill="none" stroke={trace.color} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx={x(tMax)} cy={y(values.at(-1) ?? 0)} r="5" fill="#fff" stroke={trace.color} strokeWidth="3" />
        <text x={pad.left} y={13} className="chart-unit">{trace.unit}</text>
      </svg>
    </div>
  );
}

function ObservationReadings({station}:{station:Station}){
 const ref=station.temperatureReference,temperature=station.temperature,month=temperature?.measuredAt?Number(new Intl.DateTimeFormat('en',{timeZone:'Europe/Zurich',month:'numeric'}).format(new Date(temperature.measuredAt)))-1:0,mean=ref?.monthlyMeans[month];
 const rows=[['Wassertemperatur',station.temperature],['Pegel / Wasserstand',station.level],['Publiziertes v-Feld',station.velocity]] as const;
 return <div className="observation-grid">{rows.map(([label,o])=>o&&<section key={label}><span>{label}</span><strong>{formatValue(o.value,o.unit)}</strong><small>{formatTime(o.measuredAt)}{!fresh({...station,measuredAt:o.measuredAt})?' · veraltet':''}</small>{o.depthM!==undefined&&<small>Tiefe: {o.depthM} m</small>}{o.quality&&<small>{o.quality}</small>}{o.method&&<small>{o.method}</small>}{o.note&&<small>{o.note}</small>}{label==='Wassertemperatur'&&ref&&mean!==null&&mean!==undefined&&<small>Monatsmittel {formatValue(mean,'°C')} ({ref.periodStart}–{ref.periodEnd}) · Differenz {formatValue(o.value-mean,'°C')}<br/><a href={ref.sourceUrl} target="_blank" rel="noreferrer">Archivquelle ↗</a></small>}</section>)}</div>;
}
function StationDetail({ station,flow }: { station: Station | null;flow:FlowOptions }) {
  const [range, setRange] = useState<"7d" | "40d">("7d");
  const [series, setSeries] = useState<SeriesResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [activeTrace, setActiveTrace] = useState("Abfluss");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!station) return;
    let cancelled = false;
    setLoading(true); setSeries(null);
    (async()=>{const local=await fetch(`/data/series/${encodeURIComponent(station.key)}.json`);if(local.ok)return local;return fetch(`/api/series/${station.key}?range=${range}`);})()
      .then((response) => { if (!response.ok) throw new Error("Zeitreihe nicht verfügbar"); return response.json(); })
      .then((data: SeriesResponse) => {
        if (cancelled) return;
        const cutoff=Date.now()-(range==='7d'?7:40)*86400000;
        data={...data,traces:(data.traces??[]).map(t=>({...t,points:t.points.filter(p=>Date.parse(p.time)>=cutoff)}))};setSeries(data);
        const preferred = data.traces.find((trace) => trace.name === (station.kind === "river" ? "Abfluss" : "Wasserstand"));
        setActiveTrace(preferred?.name ?? data.traces[0]?.name ?? "");
      })
      .catch(() => !cancelled && setSeries(null))
      .finally(() => !cancelled && setLoading(false));
    return () => { cancelled = true; };
  }, [station, range]);

  if (!station) return <aside className="detail-panel detail-empty"><span className="detail-empty-icon">⌁</span><h2>Messstation auswählen</h2><p>Wähle eine Station auf der Karte oder in der Liste, um Messwerte und Verlauf zu sehen.</p></aside>;

  const comparison=stationComparison(station,flow.comparisonBasis);
  const status = STATUS[comparison?.status??station.status]??STATUS.no_data;
  const trace = series?.traces.find((item) => item.name === activeTrace) ?? series?.traces[0] ?? null;
  const warningThreshold = station.thresholds.find((threshold): threshold is number => threshold !== null);
  const thresholdRatio = warningThreshold && station.value !== null ? Math.min(station.value / warningThreshold, 1.25) : null;

  const copyLink = async () => {
    const url = new URL(window.location.href);
    url.searchParams.set("station", station.key);
    await navigator.clipboard.writeText(url.toString());
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  return (
    <aside className="detail-panel" aria-label={`Details zur Station ${station.name}`}>
      <div className="detail-topline"><span className="status-badge" style={{ color: status.color, background: status.tint }}><i style={{ background: status.color }} />{comparison?.label??status.label}</span><button type="button" className="icon-button" onClick={copyLink} aria-label="Link zur Station kopieren" title="Link kopieren">{copied ? "✓" : "↗"}</button></div>
      <p className="eyebrow">{station.kind === "river" ? "Fliessgewässer" : "See"} · {station.source??'BAFU'} {station.key}</p>
      <h2>{station.name}</h2>
      {!fresh(station)&&<calcite-notice open kind="warning"><div slot="message">Kein aktueller Abflusswert für die Netzdarstellung. Andere Messgrössen haben eigene Messzeiten.</div></calcite-notice>}<p className="measurement-time">Letzte Messung {formatTime(station.measuredAt)}</p>
      <div className="primary-reading"><span className="reading-number">{formatValue(station.value)}</span><span className="reading-unit">{station.unit}</span><span className="reading-label">{station.kind === "river" ? "aktueller Abfluss" : "aktueller Wasserstand"}</span></div>
      <div className="metrics-grid"><div><span>Minimum 24 h</span><strong>{formatValue(station.min24h, station.unit)}</strong></div><div><span>Mittel 24 h</span><strong>{formatValue(station.mean24h, station.unit)}</strong></div><div><span>Maximum 24 h</span><strong>{formatValue(station.max24h, station.unit)}</strong></div></div>
      <ObservationReadings station={station}/>{station.sourceNotes&&<p className="control-hint">{station.sourceNotes}</p>}<ReferenceCard station={station}/><VelocityCard estimate={estimateVelocity(station.velocity?.unit==='m/s'&&fresh({...station,measuredAt:station.velocity.measuredAt})?station.velocity.value:null,fresh(station)?station.value:null,referenceMean(station))} station={station} mode={flow.velocityMode} assumed={flow.assumedVelocity}/>
      {thresholdRatio !== null && warningThreshold && <div className="threshold-card"><div><span>Erste Hochwasser-Gefahrenstufe</span><strong>{formatValue(warningThreshold, station.unit)}</strong></div><div className="threshold-track"><span style={{ width: `${Math.min(thresholdRatio * 100, 100)}%` }} /></div><small>Aktueller Wert bei {Math.round(thresholdRatio * 100)} % der Schwelle</small></div>}
      <div className="chart-header"><div><p className="eyebrow">Zeitreihe</p><h3>{trace?.name ?? (station.kind === "river" ? "Abfluss" : "Wasserstand")}</h3></div><div className="range-tabs" aria-label="Zeitraum auswählen"><button className={range === "7d" ? "active" : ""} onClick={() => setRange("7d")} type="button">7 Tage</button><button className={range === "40d" ? "active" : ""} onClick={() => setRange("40d")} type="button">40 Tage</button></div></div>
      {series && series.traces.length > 1 && <div className="trace-tabs">{series.traces.map((item) => <button type="button" key={item.name} className={activeTrace === item.name ? "active" : ""} onClick={() => setActiveTrace(item.name)}>{item.name}</button>)}</div>}
      {loading ? <div className="chart-skeleton" aria-label="Zeitreihe wird geladen" /> : <SeriesChart trace={trace} />}
      <div className="detail-footer"><span>{station.quality??'Messwerte gemäss Originalquelle · Messzeiten beachten'}</span><a href={station.sourceUrl??`https://www.hydrodaten.admin.ch/de/seen-und-fluesse/stationen-und-daten/${station.key}`} target="_blank" rel="noreferrer">Originaldaten {station.source??'BAFU'} ↗</a></div>
    </aside>
  );
}

export default function HydroViewer(){
 const serviceConnected=useRef(false);const [provider,setProvider]=useState<ServiceState>({status:'checking',message:'Dein ArcGIS-Flussdienst wird geprüft …'});
 const dialogRef=useRef<any>(null);const [snapshot,setSnapshot]=useState(false);
 const [stations,setStations]=useState<Station[]>([]),[rivers,setRivers]=useState<River[]>([]),[updated,setUpdated]=useState<string|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState(''),[riverError,setRiverError]=useState('');
 const [selectedId,setSelectedId]=useState<string|null>(null),[river,setRiver]=useState<RiverSelection|null>(null),[query,setQuery]=useState(''),[favorites,setFavorites]=useState<string[]>([]),[onlyFavorites,setOnlyFavorites]=useState(false),[listOpen,setListOpen]=useState(false),[info,setInfo]=useState(false),[count,setCount]=useState(0);
 const [metric,setMetric]=useState('all'),[listLimit,setListLimit]=useState(80);useEffect(()=>setListLimit(80),[metric,query,onlyFavorites]);
 const [coverage,setCoverage]=useState<any>(null);
 const [options,setOptions]=useState<FlowOptions>({speed:1,area:100,minQ:0,mode:'discharge',stations:true,labels:true,basemap:'dark',velocityMode:'auto',assumedVelocity:1,waveStyle:'ripple',comparisonBasis:'monthly',inferComparison:true});
 useEffect(()=>{const d=dialogRef.current;const close=()=>setInfo(false);d?.addEventListener('calciteDialogClose',close);return()=>d?.removeEventListener('calciteDialogClose',close);},[]);
 const patch=(p:Partial<FlowOptions>)=>setOptions(v=>({...v,...p}));
 const connectService=useCallback(async(authenticate=false)=>{
  setProvider({status:'checking',message:'Hydrology_Switzerland wird geladen …'});
  try{await loadSdk();const result=await loadRiverService((window as any).$arcgis,authenticate);serviceConnected.current=true;setRivers(result.rivers);setRiver(null);setProvider(result.state);setOptions(v=>({...v,velocityMode:'auto'}));}
  catch(e){setProvider({status:e instanceof ServiceAccessError?'protected':'error',message:e instanceof ServiceAccessError?'Der angegebene ArcGIS-Dienst verlangt eine Anmeldung. Das öffentliche Schweizer GWN25 ist aktiv.':`ArcGIS-Dienst nicht erreichbar: ${e instanceof Error?e.message:'Unbekannter Fehler'}. Das öffentliche Schweizer Netz bleibt aktiv.`});}
 },[]);
 const lastArcgisStations=useRef<Station[]>([]);
 const loadStations=useCallback(async()=>{
  setLoading(true);
  setError('');
  const layer=arcgisStationLayer(new URLSearchParams(window.location.search).get('arcgisStations'));
  const arcgis=layer?fetchArcgisStations(layer).then(stations=>{
   lastArcgisStations.current=stations;
   return '';
  }).catch(()=> 'ArcGIS-Online-Messlayer momentan nicht erreichbar. Letzter verfügbarer Stand wird verwendet.'):Promise.resolve('');
  try{
   const initial=await fetch('/data/stations-snapshot.json');
   if(initial.ok){
    const data=await initial.json();
    setStations(mergeArcgisStations(data.stations,lastArcgisStations.current));
    setUpdated(data.updatedAt);
    setSnapshot(true);
   }
   let response=await fetch('/api/stations',{cache:'no-store'}).catch(()=>initial.ok?null:Promise.reject());
   const cached=!response?.ok;
   if(cached)response=await fetch('/data/stations-snapshot.json');
   if(!response?.ok)throw Error();
   const data=await response.json();
   const arcgisWarning=await arcgis;
   const stations=mergeArcgisStations(data.stations,lastArcgisStations.current);
   const updatedAt=stations.flatMap(s=>[s.measuredAt,s.temperature?.measuredAt,s.level?.measuredAt,s.velocity?.measuredAt])
     .filter((time):time is string=>!!time&&Number.isFinite(Date.parse(time))).sort((a,b)=>Date.parse(b)-Date.parse(a))[0]??data.updatedAt;
   setStations(stations);
   setUpdated(updatedAt);
   setSnapshot(cached&&!lastArcgisStations.current.length);
   const warnings=cached?['Livequellen momentan nicht erreichbar. Gespeicherter Datenstand wird verwendet.']:data.warnings??[];
   setError([...warnings,arcgisWarning].filter(Boolean).join(' · '));
  }catch{
   await arcgis;
   if(lastArcgisStations.current.length)setStations(previous=>mergeArcgisStations(previous,lastArcgisStations.current));
   setError('Atlas-Livequellen momentan nicht erreichbar. Das modellierte Flussnetz bleibt verfügbar.');
  }finally{
   setLoading(false);
  }
 },[]);
 useEffect(()=>{loadSdk().catch(()=>{});loadStations();connectService();fetch('/data/rivers.geojson').then(r=>{if(!r.ok)throw Error();return r.json();}).then(d=>{if(!serviceConnected.current)setRivers(d.features);}).catch(()=>setRiverError('Das Flussnetz konnte nicht geladen werden. Bitte die Seite neu laden.'));try{setFavorites(JSON.parse(localStorage.getItem('hydro-ch-favorites')??'[]'));}catch{}const requested=new URL(window.location.href).searchParams.get('station');if(requested)setSelectedId(requested);if(window.matchMedia('(prefers-reduced-motion: reduce)').matches)patch({speed:0});const timer=setInterval(loadStations,5*60000);return()=>clearInterval(timer);},[loadStations,connectService]);
 const filtered=useMemo(()=>stations.filter(s=>(metric==='all'||metric==='Q'&&s.kind==='river'&&s.unit==='m³/s'&&s.value!==null||metric==='T'&&!!s.temperature||metric==='H'&&!!s.level||metric==='v'&&!!s.velocity)&&(!query||`${s.name} ${s.waterbody} ${s.key}`.toLocaleLowerCase('de-CH').includes(query.toLocaleLowerCase('de-CH')))&&(!onlyFavorites||favorites.includes(s.key))),[stations,query,favorites,onlyFavorites,metric]);
 const links=useMemo(()=>new Map<number,any>(),[]);
 const visibleCount=useMemo(()=>rivers.length,[rivers,links,options.area,options.minQ]);
 const selected=stations.find(s=>s.key===selectedId)??null;
 const select=useCallback((key:string)=>{setSelectedId(key);setRiver(null);const url=new URL(window.location.href);url.searchParams.set('station',key);history.replaceState({},'',url);},[]);
 const selectRiver=useCallback((r:RiverSelection)=>{setRiver(r);setSelectedId(null);const u=new URL(location.href);u.searchParams.delete('station');history.replaceState({},'',u);},[]);
 const close=()=>{setSelectedId(null);setRiver(null);const u=new URL(location.href);u.searchParams.delete('station');history.replaceState({},'',u);};
 const toggleFavorite=(key:string)=>setFavorites(v=>{const n=v.includes(key)?v.filter(x=>x!==key):[...v,key];try{localStorage.setItem('hydro-ch-favorites',JSON.stringify(n));}catch{}return n;});
 return <main className="hydro-app calcite-mode-dark">
  <calcite-shell content-behind>
   <header slot="header" className="hydro-header"><div className="brand"><calcite-icon icon="analysis" scale="l"/><div><h1>River Flow <span>Schweiz</span></h1><p>Abfluss, Temperatur, Pegel und Archive.</p></div></div><div className="header-metrics"><span><i className="live-dot"/>{stations.filter(s=>fresh(s)||[s.temperature,s.level,s.velocity].some(o=>o&&fresh({...s,measuredAt:o.measuredAt}))).length} aktuelle Stationen</span><span>{(count||visibleCount).toLocaleString('de-CH')} Abschnitte im Ausschnitt</span></div><div className="header-actions"><DataPanel/><span className="update-time">Messwerte {snapshot?'Snapshot ·':'·'} {formatTime(updated)}</span><calcite-button appearance="transparent" icon-start="refresh" loading={loading||undefined} onClick={loadStations} aria-label="Messdaten aktualisieren"/><calcite-button appearance="transparent" icon-start="information" onClick={()=>setInfo(true)} aria-label="Daten und Methode"/></div></header>
   <div className={`flow-layout ${selected||river?'has-detail':''}`}>
    <aside className={`explore-panel ${listOpen?'mobile-open':''}`} aria-label="Kartensteuerung">
     <calcite-panel heading="Flussnetz erkunden" description="Schweiz & benachbarte Einzugsgebiete">
      <div className="control-section source-control"><div className="section-label">FLUSSDATEN</div><strong>{provider.status==='connected'?'Hydrology_Switzerland':'Hydrology_Switzerland · Verbindung offen'}</strong><p className="control-hint">{provider.message}</p>{provider.status==='protected'&&<calcite-button width="full" icon-start="sign-in" onClick={()=>connectService(true)}>Mit ArcGIS verbinden</calcite-button>}{provider.status!=='checking'&&<calcite-button width="full" scale="s" appearance="transparent" icon-start="refresh" onClick={()=>connectService()}>Dienst erneut prüfen</calcite-button>}<p className="source-label">Aktives Netz: {provider.status==='connected'?provider.layerName:'Schweizer GWN25 · kachelweise geladen'}</p>{provider.status==='connected'&&<p className="control-hint">Q: {provider.fields?.discharge??'kein Abflussfeld gefunden'}<br/>v: {provider.fields?.velocity??'keine Geschwindigkeit in m/s vorhanden'}{!provider.directionKnown&&<><br/>Richtung unbestätigt · Animation für diese Linien aus.</>}</p>}</div>
      <div className="control-section"><div className="section-label">DARSTELLUNG</div><calcite-segmented-control width="full" value={options.mode} ><calcite-segmented-control-item onClick={()=>patch({mode:'discharge'})} value="discharge" checked={options.mode==='discharge'||undefined}>Abfluss</calcite-segmented-control-item><calcite-segmented-control-item onClick={()=>patch({mode:'condition'})} value="condition" checked={options.mode==='condition'||undefined}>Im Vergleich</calcite-segmented-control-item></calcite-segmented-control>{options.mode==='condition'&&<div className="comparison-note"><calcite-label>Vergleichsbasis<Control tag="calcite-select" event="calciteSelectChange" value={options.comparisonBasis} label="Vergleichsbasis" onChange={(el:any)=>patch({comparisonBasis:el.value})}><calcite-option value="monthly">Abweichung vom Monatsmittel</calcite-option><calcite-option value="official">Offizielle BAFU-Tagesklasse</calcite-option></Control></calcite-label><b>{coverage?.direct??0} stationsbezogen · {coverage?.derived??0} abgeleitet</b><p>{options.comparisonBasis==='monthly'?'Aktuelles 24h-Mittel im Verhältnis zum historischen Mittel desselben Monats. Eigene Prozentintervalle; Referenzperiode je Station.':'Offizielle BAFU-Klasse gegen historische Tageswerte. Für kantonale Stationen wird keine offizielle Klasse vorgetäuscht.'}</p><div className="switch-row">Ableitungen am selben Gewässer<Control checked={options.inferComparison||undefined} label="Hydrologische Ableitungen anzeigen" onChange={(el:any)=>patch({inferComparison:el.checked})}/></div><small>Gestrichelt: Vergleichsproxy entlang desselben verbundenen Gewässers, höchstens 20 km. Stopp bei grossen Zuflüssen und weiteren Messstationen.</small></div>}<p className="control-hint">{options.mode==='discharge'?'Linienbreite zeigt Abfluss Q (m³/s). Die Bewegung bleibt davon unabhängig.':'Stationsklasse: durchgezogen. Vorsichtige Übertragung am selben Gewässer: gestrichelt. Ohne tragfähige Zuordnung: neutral.'}</p>
      <calcite-label>Animationstempo <span className="control-value">{options.speed===0?'Pausiert':`${options.speed.toFixed(1)}×`}</span><Control tag="calcite-slider" event="calciteSliderInput" min={0} max={3} step={.25} value={options.speed} label="Animationsgeschwindigkeit" onChange={(el:any)=>patch({speed:el.value})}/></calcite-label><calcite-label>Fliessgeschwindigkeit v<Control tag="calcite-select" event="calciteSelectChange" value={options.velocityMode} label="Darstellung der Fliessgeschwindigkeit" onChange={(el:any)=>patch({velocityMode:el.value})}><calcite-option value="auto">v-Feld → Proxy → Annahme</calcite-option><calcite-option value="constant">Einheitliche Annahme</calcite-option><calcite-option value="data" >Nur v-Feld des Dienstes</calcite-option></Control></calcite-label><p className="control-hint">{options.velocityMode==='auto'?'Ohne v-Feld: nicht kalibrierter Proxy aus aktuellem Q / historischem Monatsmittel. Fehlt die Referenz, gilt die Annahme unten.':'Relative Bewegung gemäss ausgewählter Grundlage. Angaben aus einem v-Feld haben im Automatikmodus Vorrang.'}</p>
      <calcite-label>Annahme bei Normalabfluss <span className="control-value">{options.assumedVelocity.toFixed(1)} m/s</span><Control tag="calcite-slider" event="calciteSliderInput" min={.1} max={3} step={.1} value={options.assumedVelocity} label="Angenommene Basisgeschwindigkeit in m/s" onChange={(el:any)=>patch({assumedVelocity:Number(el.value)})}/></calcite-label><small className="control-hint">Frei gewählte Annahme, kein gemessener Schweizer Durchschnitt. v-Felder bleiben davon unabhängig.</small>
      <calcite-label>Bewegungsmuster<Control tag="calcite-select" event="calciteSelectChange" value={options.waveStyle} label="Bewegungsmuster" onChange={(el:any)=>patch({waveStyle:el.value})}><calcite-option value="ripple">Querlinie mit auslaufender Spur</calcite-option><calcite-option value="streak">Lichtspuren entlang der Linie</calcite-option></Control></calcite-label><calcite-button width="full" appearance="outline" icon-start={options.speed?'pause':'play'} onClick={()=>patch({speed:options.speed?0:1})}>{options.speed?'Animation pausieren':'Animation starten'}</calcite-button>
      </div>
      <div className="control-section"><div className="section-label">NETZ FILTER</div><calcite-label>Netzdichte<Control tag="calcite-select" event="calciteSelectChange" value={String(options.area)}  label="Netzdichte" onChange={(el:any)=>patch({area:Number(el.value)})}><calcite-option value="30">Sehr fein · auch kleine Bäche</calcite-option><calcite-option value="100">Fein · mehr Nebengewässer</calcite-option><calcite-option value="500">Ausgewogen</calcite-option><calcite-option value="2000">Hauptgewässer</calcite-option></Control></calcite-label>
      <calcite-label>Abfluss ab<Control tag="calcite-select" event="calciteSelectChange" value={String(options.minQ)} label="Minimaler Abfluss" onChange={(el:any)=>patch({minQ:Number(el.value)})}>{[0,1,5,25,100,500].map(q=><calcite-option key={q} value={String(q)}>{q===0?'Alle Abflüsse':`${q} m³/s`}</calcite-option>)}</Control></calcite-label>
      <div className="switch-row">Messstationen<Control checked={options.stations||undefined} label="Messstationen anzeigen" onChange={(el:any)=>patch({stations:el.checked})}/></div><div className="switch-row">Gewässernamen<Control checked={options.labels||undefined} label="Gewässernamen anzeigen" onChange={(el:any)=>patch({labels:el.checked})}/></div>
      <calcite-label>Grundkarte<Control tag="calcite-select" event="calciteSelectChange" value={options.basemap} label="Grundkarte" onChange={(el:any)=>patch({basemap:el.value})}><calcite-option value="dark">Dunkel · Flowlines</calcite-option><calcite-option value="topo">Topografie</calcite-option><calcite-option value="imagery">Luftbild</calcite-option></Control></calcite-label></div>
      <div className="control-section station-controls"><div className="section-label">MESSSTATION FINDEN <calcite-button appearance="transparent" scale="s" icon-start={onlyFavorites?'star-f':'star'} onClick={()=>setOnlyFavorites(v=>!v)} aria-label="Nur Favoriten"/></div><Control tag="calcite-input" event="calciteInputInput" type="search" icon="search" clearable value={query} placeholder="Fluss, Ort oder Nummer" label="Messstation suchen" onChange={(el:any)=>setQuery(el.value)}/><Control tag="calcite-select" event="calciteSelectChange" value={metric} label="Verfügbare Messgrösse" onChange={(el:any)=>setMetric(el.value)}><calcite-option value="all">Alle Messgrössen</calcite-option><calcite-option value="Q">Abfluss Q</calcite-option><calcite-option value="T">Temperatur T</calcite-option><calcite-option value="H">Pegel H</calcite-option><calcite-option value="v">Publiziertes v-Feld</calcite-option></Control><span className="results-count">{filtered.length} Stationen · Suche filtert Messpunkte</span>
       {error&&<calcite-notice open kind="warning"><div slot="message">{error}</div></calcite-notice>}
       <calcite-list label="Messstationen">{filtered.slice(0,listLimit).map(s=><calcite-list-item key={s.key} label={s.name} description={`${metric==='T'&&s.temperature?formatValue(s.temperature.value,s.temperature.unit):metric==='H'&&s.level?formatValue(s.level.value,s.level.unit):metric==='v'&&s.velocity?formatValue(s.velocity.value,s.velocity.unit):s.value!==null?formatValue(s.value,s.unit):s.temperature?formatValue(s.temperature.value,s.temperature.unit):s.level?formatValue(s.level.value,s.level.unit):'–'} · ${s.source??'BAFU'}`} value={s.key} selected={selectedId===s.key||undefined} onClick={()=>select(s.key)}><span slot="content-start" className="station-dot" style={{background:(STATUS[stationComparison(s,options.comparisonBasis)?.status??s.status]??STATUS.no_data).color}}/><calcite-action slot="actions-end" text="Favorit umschalten" icon={favorites.includes(s.key)?'star-f':'star'} onClick={(e:any)=>{e.stopPropagation();toggleFavorite(s.key);}}/></calcite-list-item>)}</calcite-list>{filtered.length>listLimit&&<calcite-button width="full" appearance="transparent" onClick={()=>setListLimit(v=>v+80)}>Weitere Stationen anzeigen</calcite-button>}
      </div>
     </calcite-panel>
    </aside>
    <HydroMap rivers={rivers} stations={stations} visibleStations={filtered} selectedId={selectedId} options={options} onSelect={select} onRiver={selectRiver} onReady={setCount} links={links} sourceLabel={serviceConnected.current?'Hydrology_Switzerland':'GWN25'} onCoverage={setCoverage}/>
    {(selected||river)&&<div className="detail-drawer"><div className="drawer-bar"><span>{river?'FLUSSABSCHNITT':'MESSSTATION'}</span><calcite-button appearance="transparent" icon-start="x" onClick={close} aria-label="Details schliessen"/></div>{selected?<StationDetail station={selected} flow={options}/>:river?<><div className="river-detail"><p className="eyebrow">{river.river.properties.SOURCE==='gwn25'?'GWN25':river.river.properties.SOURCE==='service'?'Hydrology_Switzerland':'HydroRIVERS'} · {river.river.properties.HYRIV_ID}</p><h2>{river.river.properties.NAME||river.station?.waterbody||'Flussabschnitt'}</h2><calcite-chip icon={river.station?'pin':'information'}>{river.station?`${river.station.source??'BAFU'} räumlich zugeordnet`:river.river.properties.SOURCE==='service'?'Abfluss aus ArcGIS-Dienst':river.modelSource??'Modelliertes Langzeitmittel'}</calcite-chip><div className="primary-reading"><span className="reading-number">{formatValue(river.station?.value??river.river.properties.DIS_AV_CMS)}</span><span className="reading-unit">m³/s</span></div><p>{river.station?'Messwert der räumlich nächsten, plausibel zugeordneten Station. Keine flächendeckende Abflussmessung.':river.river.properties.SOURCE==='service'?'Abflussattribut aus Hydrology_Switzerland. Mess- oder Modellbezug gemäss Quelldienst.':'Modelliertes langfristiges Mittel; Quelle und Referenzperiode stehen oben. Kein aktueller Abflussmesswert für diesen Abschnitt.'}</p>{river.comparison?.metric&&<div className="comparison-note"><b>{river.comparison.derived?'Vergleich abgeleitet':'Stationsvergleich zugeordnet'}</b><p>{river.comparison.station.name} · {river.comparison.metric.label}{river.comparison.metric.deviation!==null?` · ${percentLabel(river.comparison.metric.deviation)}`:''}{river.comparison.derived?` · ${(river.comparison.distance/1000).toFixed(1)} km entlang desselben Gewässers`:''}</p><small>Aktualität: {formatTime(river.comparison.station.measuredAt)}. Eine abgeleitete Klasse ist keine Messung des Abschnitts.</small><calcite-button width="full" appearance="outline" onClick={()=>select(river.comparison!.station.key)}>Bezugsstation ansehen</calcite-button></div>}<VelocityCard estimate={river.velocity} station={river.velocityStation} mode={options.velocityMode} assumed={options.assumedVelocity}/>{river.comparison?.station&&<ReferenceCard station={river.comparison.station}/>}<dl><div><dt>Monats-MQ (Modell)</dt><dd>{formatValue(river.river.properties.MONTHLY_MQ?.[new Date().getMonth()]??null,'m³/s')}</dd></div><div><dt>v-Feld des Quelldienstes</dt><dd>{formatValue(river.river.properties.VELOCITY_MS??null,'m/s')}</dd></div><div><dt>Einzugsgebiet</dt><dd>{formatValue(river.river.properties.UPLAND_SKM,'km²')}</dd></div><div><dt>Abschnittslänge</dt><dd>{formatValue(river.river.properties.LENGTH_KM,'km')}</dd></div><div><dt>Strahler-Ordnung</dt><dd>{river.river.properties.ORD_STRA??'unbekannt'}</dd></div><div><dt>Nächster Abschnitt flussabwärts</dt><dd>{river.river.properties.NEXT_DOWN??'unbekannt'}</dd></div></dl>{river.station&&<calcite-button width="full" icon-start="graph-time-series" onClick={()=>select(river.station!.key)}>Messstation & Zeitreihe</calcite-button>}</div></>:null}</div>}
   </div>
   <footer slot="footer" className="hydro-footer"><span>© swisstopo · BAFU · Kantone · Esri</span><span>Breite = Q · Bewegung = {options.velocityMode==='auto'?'v-Feld / Proxy / Annahme':options.velocityMode==='data'?'v-Feld':'Annahme'}</span><calcite-button appearance="transparent" scale="s" icon-start="information" onClick={()=>setInfo(true)}>Daten & Methode</calcite-button></footer>
  </calcite-shell>
  <calcite-button className="mobile-controls" icon-start="sliders" onClick={()=>setListOpen(v=>!v)}>{listOpen?'Karte zeigen':'Erkunden & suchen'}</calcite-button>
  {riverError&&<div className="fatal-notice"><calcite-notice open kind="danger" icon><div slot="message">{riverError}</div></calcite-notice></div>}
  <calcite-dialog ref={dialogRef} open={info||undefined} heading="Daten & Methode" modal onCalciteDialogClose={()=>setInfo(false)}><div className="method-copy"><h3>Clientseitige Darstellung</h3><p>Die Flüsse werden kachelweise in einem Web Worker eingelesen, projiziert, räumlich gefiltert und auf einem OffscreenCanvas gezeichnet. Auf dem Hauptthread bleiben ein zwischengespeichertes Bild und eine begrenzte Canvas-Animation. Beim Navigieren wird das Bild nur transformiert; die Aufbereitung startet nach dem Stillstand. Keine CIM-Animationen oder Fluss-FeatureLayer werden dabei durch ArcGIS neu aufgebaut.</p><p>ArcGIS stellt die Basiskarte und Kartenwerkzeuge. Die Kartenansicht passt sich automatisch an die verfügbaren Grafikfunktionen an. Beide Ansichten erlauben Zoom bis Stufe 23; über der Auflösung der Grundkarte wird diese vergrössert.</p><h3>Feineres Schweizer Gewässernetz</h3><p>Öffentliche Grundlage: GWN25 (1:25’000), swisstopo/BAFU, historischer Datenstand 2014. Originale Kurven, Gewässerkennungen und gerichtete Netzknoten werden beibehalten. Übersicht und regionale Detailkacheln enthalten insgesamt 228’899 gerichtete Abschnitte. Seeachsen und unterirdische Linien werden ausgeblendet. Dies ist feiner als das bisherige globale HydroRIVERS-Netz, aber keine aktuelle Vermessung.</p><p>MQ-GWN-CH ergänzt natürliche modellierte Jahres- und Monatsmittel 1981–2000 für passende Abschnitte. Bei grossen Gewässern fehlt MQ dort absichtlich. Ein räumlich übertragener HydroRIVERS-Modellwert ist gesondert bezeichnet. Modell-MQ ist weder ein heutiger Messwert noch eine saisonale Perzentilklasse.</p><h3>Historische Mittelwerte und Abweichung</h3><p>Die Referenzen stammen aus publizierten Monatsstatistiken und numerischen Archiven der eingebundenen Anbieter. Verfügbarkeit und Prüflücken stehen unter «Daten & Aktualisierung». l/s wird in m³/s umgerechnet. Jede Station nennt die tatsächliche Referenzperiode und verlinkt die Originalquelle. Kurze Reihen sind markiert. Ein zweijähriges Mittel ist keine 30-jährige Norm.</p><p>Der eigene Mittelwertvergleich berechnet (aktuelles 24h-Mittel / historisches Mittel des passenden Kalendermonats − 1) × 100. Falls kein 24h-Mittel vorliegt, wird ein Momentanwert ausdrücklich bezeichnet. Eigene Farbintervalle: unter 50 %, 50–80 %, 80–120 %, 120–200 %, über 200 % des Monatsmittels. Das sind keine Perzentile oder Hochwasserwarnungen. Bei fehlendem oder nicht positivem Referenzmittel bleibt der Vergleich offen.</p><p>Die separat wählbare offizielle BAFU-Tagesklasse beruht auf historischen Tagesmitteln desselben Kalendertags, normalerweise 1991–2020, mit mindestens zehn Messjahren. Sie wird unverändert aus der Quelle übernommen. Für kantonale Stationen wird keine offizielle BAFU-Klasse erzeugt. Jahres-Niedrigwasserschwellen und wöchentliche Trockenheitsindizes werden nicht als solche ausgegeben.</p><p>Vergleiche können entlang desselben eindeutig verbundenen Gewässers bis höchstens 20 km übertragen werden. An weiteren Stationen, Verzweigungen und grossen Zuflüssen endet die Übertragung. Diese Proxies sind gestrichelt und nennen Bezugsstation, Distanz und Messzeit. Es wird dabei kein aktueller Abflusswert auf ungemessene Abschnitte übertragen.</p><h3>Fliessgeschwindigkeit und Querwellen</h3><p>Das ArcGIS-Routenbeispiel animiert Markersymbole entlang einer Linie. Eine gerade Querlinie steht senkrecht zur lokalen Flussrichtung. Ihre Länge entspricht genau der kartografisch gezeichneten Flussbreite; die Spur folgt der Kurve flussaufwärts und wird nach hinten transparent. Eine zwischengespeicherte Flussmaske begrenzt die Animation auf das gezeichnete Flussbett. Das begrenzte Canvas-Verfahren bleibt vom ArcGIS-Grafikkontext getrennt.</p><p>Automatik: Ein explizites v-Feld hat Vorrang. Sonst verwendet ein Abschnitt mit zugeordneter Station und historischer Monatsreferenz den nicht kalibrierten Proxy v = v₀ × (Q / MQ_Monat)^0.4, begrenzt auf 0.1–3 × v₀; bei Q = 0 ist v = 0. Das ist eine vereinfachte Darstellungsannahme, keine hydraulisch kalibrierte Geschwindigkeit. Gewässerquerschnitt, Rauheit, Gefälle, Rückstau und Kraftwerksbetrieb fehlen. Eine entlang des Gewässers zugeordnete Bezugsstation ist in den Details genannt.</p><p>Ohne ausreichende Daten gilt v₀, standardmässig frei angenommene 1.0 m/s. Dies ist kein gemessener schweizweiter Durchschnitt. Die Annahme kann verändert werden. Die Bewegung zeigt relative Geschwindigkeiten und wird für die Zoomstufe normalisiert; sie hat keinen festen physikalischen Zeitrafferfaktor. Q steuert weiterhin separat die kartografische Breite.</p><h3>Quellen</h3><p><a href="https://developers.arcgis.com/javascript/latest/sample-code/route/" target="_blank" rel="noreferrer">ArcGIS: animierte Linien</a> · <a href="/data/historical-references.json" target="_blank" rel="noreferrer">Referenzwerte als JSON</a> · <a href="https://www.bafu.admin.ch/de/wasser-geodaten" target="_blank" rel="noreferrer">BAFU Gewässernetz / Flussordnungen</a> · <a href="https://www.bafu.admin.ch/de/mq-gwn-ch-d" target="_blank" rel="noreferrer">MQ-GWN-CH</a> · <a href="https://www.hydrodaten.admin.ch" target="_blank" rel="noreferrer">BAFU aktuelle Daten</a> · <a href="https://www.zh.ch/de/umwelt-tiere/wasser-gewaesser/messdaten/abfluss-wasserstand.html" target="_blank" rel="noreferrer">Kanton Zürich</a> · <a href="https://www.trockenheit.admin.ch/de/weitere-informationen/daten-beziehen" target="_blank" rel="noreferrer">Weitere kantonale Daten und Wochenvergleiche</a></p><p>Der zusätzlich konfigurierte Dienst Hydrology_Switzerland verlangt derzeit einen ArcGIS-Token. Ein Zugriff ist über die Verbindungsschaltfläche möglich; Zugangsdaten werden nicht gespeichert.</p></div><calcite-button slot="footer-end" onClick={()=>setInfo(false)}>Schliessen</calcite-button></calcite-dialog>
 </main>;
}
