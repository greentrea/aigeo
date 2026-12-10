import type {Station} from '../lib/hydrology';
import {STATUS} from '../lib/hydrology';
import {stationComparison,referenceMean,observationMonth,percentLabel} from '../lib/hydro-reference';
import {effectiveVelocity,type VelocityEstimate} from '../lib/flow-motion';

const number=new Intl.NumberFormat('de-CH',{maximumFractionDigits:3});
const velocityNumber=new Intl.NumberFormat('de-CH',{maximumFractionDigits:1});
const months=['Jan','Feb','Mär','Apr','Mai','Jun','Jul','Aug','Sep','Okt','Nov','Dez'];
export function ReferenceCard({station}:{station:Station}){
  if(station.kind!=='river'||station.unit!=='m³/s')return null;
  const reference=station.reference;
  if(!reference)return <div className="reference-card reference-empty">Für diese Station liegt noch keine geprüfte historische Monatsreferenz vor. Der Vergleich bleibt offen.</div>;
  const comparison=stationComparison(station,'monthly'),month=observationMonth(station),mean=referenceMean(station);
  const short=(reference.sampleYears??reference.spanYears??reference.periodEnd-reference.periodStart+1)<10;
  const peak=Math.max(...reference.monthlyMeans.map(q=>q??0),comparison?.value??0,.001),barW=17,dx=23;
  return <section className="reference-card" aria-label="Vergleich mit historischen Monatsmitteln">
    <p className="eyebrow">SAISONALER MITTELWERTVERGLEICH</p>
    <div className="reference-head"><strong style={{color:comparison?STATUS[comparison.status].color:undefined}}>{percentLabel(comparison?.deviation??null)}</strong><span>{comparison?.label??'Kein aktueller Vergleich'}</span></div>
    <div className="reference-values"><div><span>{comparison?.valueKind==='instant'?'Momentanwert':'Mittel letzte 24 h'}</span><b>{comparison?number.format(comparison.value):'–'} m³/s</b></div><div><span>Historisches Mittel · {months[month]}</span><b>{mean===null?'–':number.format(mean)} m³/s</b></div></div>
    <svg viewBox="0 0 300 130" role="img" aria-label="Historische Monatsmittel als Balken; aktueller Abfluss als heller Punkt">
      {reference.monthlyMeans.map((q,i)=>{const h=(q??0)/peak*84;return <g key={i}><rect x={10+i*dx} y={99-h} width={barW} height={h} rx="2" fill={i===month?'#65c6df':'#31596e'}/><text x={18.5+i*dx} y={116} textAnchor="middle">{months[i]}</text><title>{months[i]}: {q===null?'keine Angabe':number.format(q)+' m³/s'}</title></g>;})}
      {comparison&&<g><circle cx={18.5+month*dx} cy={99-comparison.value/peak*84} r="4" fill="#fff" stroke="#142a37" strokeWidth="1.5"/><title>Aktuell: {number.format(comparison.value)} m³/s</title></g>}
    </svg>
    <p>Referenzperiode {reference.periodStart}–{reference.periodEnd}{reference.sampleYears?` · ${reference.sampleYears} verfügbare Messjahre`:''}. Monatsbalken: langjährige Mittel; heller Punkt: aktueller Vergleichswert.</p>
    {short&&<p className="reference-warning">Kurze Messreihe: Der Mittelwertvergleich ist weniger robust und keine 30-jährige Norm.</p>}
    <p className="reference-note">Abweichung = (Q / Monatsmittel − 1) × 100. Eigene relative Intervalle; keine offizielle BAFU-Perzentilklasse.{comparison?.valueKind==='instant'?' Kein 24h-Mittel verfügbar; Momentanwert verwendet.':''}</p>
    {reference.archiveNotes&&<p className="reference-note">Hinweis der Originalquelle: {reference.archiveNotes.replace(/\\n/g,' ')}</p>}
    <a href={reference.sourceUrl} target="_blank" rel="noreferrer">Historische Originalquelle · {reference.source} ↗</a>
  </section>;
}

export function VelocityCard({estimate,station,mode,assumed}:{estimate?:VelocityEstimate;station?:Station|null;mode:string;assumed:number}){
  const base=estimate??{value:1,source:'assumed',ratio:null},value=effectiveVelocity(base,mode,assumed);
  const constant=mode==='constant'||mode==='schematic',missing=mode==='data'&&base.source!=='field';
  const source=constant?'Angenommener Durchschnitt':base.source==='field'?'Geschwindigkeit aus v-Feld':base.source==='proxy'?'Nicht kalibrierter Q/MQ-Proxy':'Angenommener Durchschnitt';
  return <section className="reference-card velocity-card" aria-label="Grundlage der Fliessgeschwindigkeit">
    <p className="eyebrow">FLIESSGESCHWINDIGKEIT · ANIMATION</p>
    <div className="reference-head"><strong>{missing?'–':base.source==='field'&&!constant?number.format(value):'≈ '+velocityNumber.format(value)} <small>m/s</small></strong><span>{source}</span></div>
    <p>{missing?'Kein v-Feld vorhanden. Im Modus «Nur v-Feld» bleibt der Abschnitt statisch.':base.source==='field'&&!constant?'Die Bewegung folgt dem expliziten v-Attribut des Quelldienstes. Dessen Mess- oder Modellbezug gilt.':base.source==='proxy'&&!constant?`Aus Q / historischem Monatsmittel${station?' der Station '+station.name:''} abgeleitet. Basisannahme ${number.format(assumed)} m/s bei normalem Abfluss; keine Geschwindigkeitsmessung.`:`Mangels belastbarer v-Daten gilt die frei gewählte Annahme ${number.format(assumed)} m/s. Das ist kein gemessener Schweizer Durchschnitt.`}</p>
    <small>Relatives Darstellungstempo, für die Zoomstufe normalisiert. Die kartografische Linienbreite wird separat durch Q bestimmt.</small>
  </section>;
}
