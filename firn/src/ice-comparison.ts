import {IceScene,type Volume} from "./ice-scene";
import type {Shape} from "./ice-volume";
import type {SceneController} from "./scene";
import emissions from "./emissions-2023.json";
// Annual consumption CO2, tonnes per person in 2023. See imagery/README.md.
// GCB (national means) and SEI (world income shares) are independent estimates.
const seiGlobal=37641.1398153604e6/8061876001;
export const density=.90; // tonnes per cubic metre of solid ice, for scale
export function globalIce(co2:number){
 if(!Number.isFinite(co2)||co2<0)throw RangeError('Expected tonnes of CO₂');
 return {low:co2*5.5,tonnes:co2*14.8,high:co2*19.8,edge:Math.cbrt(co2*14.8/density)};
}
type Observation={year:number,area?:number,annual_balance?:number,annual_balance_unc?:number,begin_date?:string,end_date?:string};
export function balanceFor(rows:Observation[],year:number){
 // Use the same observation for both quantities. The mapped inventory area
 // and surveys from another year are not substitutes for a missing WGMS area.
 const row=rows.filter(r=>r.year<=year&&Number.isFinite(r.area)&&r.area!>0&&Number.isFinite(r.annual_balance))
  .sort((a,b)=>b.year-a.year)[0];
 if(!row)return null;
 const change=row.annual_balance!*row.area!;
 const volume=Math.abs(change)/density;
 return {row,change,volume,edge:Math.cbrt(volume),
  uncertainty:Number.isFinite(row.annual_balance_unc)&&row.annual_balance_unc!>0?row.annual_balance_unc!*row.area!:null};
}
type Balance=ReturnType<typeof balanceFor>;
export function relativeSize(loss:Balance,co2:number){
 return loss&&loss.change<0?100*globalIce(co2).tonnes/-loss.change:null;
}
const fmt=(value:number,digits=1)=>value.toLocaleString('en-GB',{maximumFractionDigits:digits});
const count=(n:number)=>n>=1e6?fmt(n/1e6,2)+' million':fmt(n,0);
const resource=(href:string,label:string)=>`<a href="${href}" target="_blank" rel="noopener">${label} ↗</a>`;
const ledger='https://doi.org/10.5904/wgms-fog-2026-02-10';
const study='https://doi.org/10.1038/s41558-018-0093-1';
type Country=typeof emissions.CHE;
const places:Record<string,Omit<Country,'totalMt'|'perPerson'> & {totalMt:number|null,perPerson:number|null}>=emissions;
const countries=Object.keys(places).filter(key=>key!=='WORLD');
const annual=countries.filter(key=>places[key].totalMt!=null);
const world=emissions.WORLD;
const sig=(n:number,digits=3)=>n.toLocaleString('en-GB',{maximumSignificantDigits:digits});
const mass=(n:number)=>n>=1e9?sig(n/1e9)+' billion t':n>=1e6?sig(n/1e6)+' million t':sig(n)+' t';
const size=(n:number)=>n>=1000?sig(n/1000)+' km':sig(n)+' m';
const icon='<svg viewBox="0 0 42 54" aria-hidden="true"><path fill="#20839f" d="M21 0C18 14 2 22 2 34a19 19 0 0 0 38 0C40 22 24 14 21 0Z"/><path fill="#9be3eb" d="M21 5C20 20 9 23 10 39Q-1 32 21 5Z"/></svg>';
const option=(id:string,label:string,active:string)=>`<option value="${id}"${active===id?' selected':''}>${label}</option>`;
const tabs={local:'Glacier',people:'People',countries:'Countries',action:'Act'};
type Step=keyof typeof tabs;
const incomes:Record<string,{name:string,part:number,share:number}>={
 top:{name:'Global top 1%',part:.01,share:.16549954271160727},
 ten:{name:'Global top 10%',part:.1,share:.4707544857094307},
 half:{name:'Global lower 50%',part:.5,share:.08419959966084065}
};
const population=8061876001;
const keys=['CHE','top','ten','half','WORLD','custom',...annual.filter(k=>k!=='CHE')];
const label=(key:string)=>incomes[key]?.name||places[key]?.name||'My footprint';
// The fixed reference list is also used by the numerical regression tests.
export const profiles=['CHE','WORLD','half','ten','top','DEU','USA','CHN','IND'].map(key=>{
 const value=footprint(key,'1');
 return [value.name,value.each] as const;
});
const groupOptions=(value:string,comparison=false)=>keys.filter(k=>!comparison||k!=='CHE').map(k=>option(k,label(k),value)).join('');
export function footprint(key:string,scale:string,custom=10){
 if(!keys.includes(key)||!['1','1000','all'].includes(scale))throw RangeError('Unknown population');
 const income=incomes[key],place=places[key];
 const each=income?seiGlobal*income.share/income.part:key==='custom'?custom:place?.perPerson;
 if(each==null||!Number.isFinite(each)||each<0)throw RangeError('Missing CO₂ footprint');
 const all=scale==='all'&&key!=='custom';
 const people=all?(income?population*income.part:place.people):Number(scale)||1;
 const co2=all&&!income?place.totalMt!*1e6:people*each;
 return {name:label(key),people,each,co2,ice:globalIce(co2)};
}
export function reduction(co2:number,cut:number){
 if(!Number.isFinite(cut)||cut<0||cut>100)throw RangeError('Invalid reduction');
 const avoided=co2*cut/100;
 return {avoided,remaining:co2-avoided,ice:globalIce(avoided)};
}
export function countryShare(code:string,history:boolean){
 if(!Object.hasOwn(places,code))return null;
 const row=places[code];
 if(!row||(!history&&row.totalMt===null))return null;
 return 100*(history?row.historicalMt/world.historicalMt:row.totalMt!/world.totalMt);
}
const countryList=(historical:boolean)=>historical?countries:annual;
const bars=(code:string,historical:boolean)=>{
 const ranked=[...countryList(historical)].sort((a,b)=>countryShare(b,historical)!-countryShare(a,historical)!);
 const max=countryShare(ranked[0],historical)!;
 const list=[...new Set([...ranked.slice(0,4),'CHE',code])].sort((a,b)=>ranked.indexOf(a)-ranked.indexOf(b));
 return list.map(k=>{
  const share=countryShare(k,historical)!;
  return `<button data-place="${k}" aria-pressed="${code===k}"><span>${places[k].name}</span><i style="--amount:${100*share/max}%"></i><b>${sig(share)}%</b></button>`;
 }).join('');
};
const scopeText=(g:any,b:Balance)=>b?`<p>${resource(ledger,'WGMS FoG 2026-02-10')} · glacier ${g.id}, ${b.row.year}. Annual balance of ${fmt(b.row.annual_balance!,3)} m water equivalent × ${fmt(b.row.area!/1e6,4)} km². One metre of water over one m² weighs one tonne.${b.uncertainty?' The reported balance uncertainty gives ±'+mass(b.uncertainty)+' at fixed area.':''}</p>`:'';
const notes=(g:any,b:Balance)=>`<details class="ice-sources"><summary>Numbers, uncertainty &amp; sources</summary>
 ${scopeText(g,b)}
 <p>Each solid represents ice at 900 kg/m³. Its position above the terrain is illustrative. A drop shows the volume of solid ice before melting.</p>
 <p>${resource('https://ourworldindata.org/grapher/consumption-co2-per-capita','Global Carbon Budget 2026 via OWID')} · 2023 consumption CO₂ from fossil fuels and industry, including imports and excluding exports. Country totals use the reported values before per-person rounding.</p>
 <p>${resource('https://ourworldindata.org/grapher/cumulative-co-emissions','Historical CO₂')} uses territorial emissions from the first available record through 2023, excluding land-use change. International bunkers are in the global total only. Coverage varies by country.</p>
 <p>${resource('https://emissions-inequality.org/about/','SEI Emissions Inequality Dashboard')} · Ghosh et al., CC BY. Income groups are global, based on modelled 2023 consumption. We multiply each share by SEI’s global total and divide by the group population. SEI and OWID use different global estimates. Groups and countries overlap.</p>
 <p>${resource(study,'Marzeion et al. (2018), Fig. 2')} · At the 2006–2015 reference climate, each additional tonne of CO₂ implies an estimated 14.8 t of eventual glacier loss worldwide (5.5–19.8 t). We use this sensitivity for illustration. It falls with warming. The response can take centuries. Ice sheets and peripheral glaciers of Greenland and Antarctica are excluded. Ranges cover model sensitivity only. We do not apply this factor to historical totals.</p></details>`;
const next=(step:Step,title:string)=>`<button class="ice-next" data-step="${step}">${title}<span aria-hidden="true">→</span></button>`;
const warning='<p class="ice-warning">These volumes represent long-term loss across glaciers worldwide. The glacier here gives a sense of scale.</p>';
const range=(co2:number)=>{
 const ice=globalIce(co2);
 return `<span class="ice-range">Model range · ${mass(ice.low)} to ${mass(ice.high)}</span>`;
};
const item=(t:number,label:string,highlight=0)=>({m3:t/density,label,highlight});
const select=(id:string,title:string,options:string)=>`<label class="ice-choose">${title}<select id="${id}">${options}</select></label>`;

export class IceComparison {
 private map:IceScene;
 private step:Step='local';
 private group='top';
 private country='CHE';
 private history=false;
 private target='CHE';
 private scale='1000';
 private custom=10;
 private cut=50;
 private shape:Shape='drop';
 private show=true;
 private keepView=false;
 constructor(private scene:SceneController,params=new URLSearchParams(),private changed=()=>{},private changeYear=(year:number)=>{}){
  this.map=new IceScene(scene);
  const step=params.get('ice') as Step;
  if(Object.hasOwn(tabs,step))this.step=step;
  const group=params.get('group')||'',country=params.get('country')||'',target=params.get('target')||'';
  if(keys.includes(group)&&group!=='CHE')this.group=group;
  if(keys.includes(target))this.target=target;
  this.history=params.get('period')==='history';
  if(countryList(this.history).includes(country))this.country=country;
  const scale=params.get('people')||'';
  if(['1','1000','all'].includes(scale))this.scale=scale;
  if(this.scale==='all'&&((this.step==='action'&&this.target==='custom')||(this.step==='people'&&this.group==='custom')))this.scale='1';
  const cut=Number(params.get('cut'));
  if(params.has('cut')&&Number.isInteger(cut)&&cut>=0&&cut<=100)this.cut=cut;
  const custom=Number(params.get('budget'));
  if(Number.isFinite(custom)&&custom>=.1&&custom<=3000)this.custom=custom;
  if(params.get('shape')==='cube')this.shape='cube';
  this.keepView=params.has('camera')&&params.get('tab')==='impact';
 }
 hash(p:URLSearchParams){
  if((this.step==='people'&&this.group==='custom')||(this.step==='action'&&this.target==='custom'))p.set('budget',String(this.custom));
  p.set('ice',this.step);p.set('shape',this.shape);
  if(this.step==='people')p.set('group',this.group);
  if(this.step==='action'){p.set('target',this.target);p.set('cut',String(this.cut))}
  if(this.step==='people'||this.step==='action')p.set('people',this.scale);
  if(this.step==='countries'){p.set('country',this.country);if(this.history)p.set('period','history')}
 }
 setPlaying(playing:boolean){this.map.setPlaying(playing)}
 clear(){this.map.clear()}
 summary(rows:Observation[],year:number){
  const b=balanceFor(rows,year);
  return `<button id="compare-loss" class="compare-loss">${icon}<span><b>${b?mass(Math.abs(b.change))+' '+(b.change>0?'gained':b.change<0?'lost':'net change')+' · '+b.row.year:'CO₂ and glacier ice'}</b><small>See the ice in 3D and compare footprints</small></span><span aria-hidden="true">›</span></button>`;
 }
 private peopleControl(key:string){
  const choices=[['1','1 person'],['1000','1,000 people'],['all','Whole groups']];
  return `<div class="ice-switch" role="group" aria-label="Population">${choices.filter(([id])=>id!=='all'||key!=='custom').map(([id,name])=>`<button data-size="${id}" aria-pressed="${this.scale===id}">${name}</button>`).join('')}</div>
  ${key==='custom'?`<label class="ice-custom">Annual tonnes of CO₂ per person <input type="number" id="ice-custom" min="0.1" max="3000" step="0.1" value="${this.custom}"></label>`:''}`;
 }
 render(el:HTMLElement,g:any,rows:Observation[],year:number){
  const b=balanceFor(rows,year),step=this.step;
  const pick=<T extends HTMLElement=HTMLElement>(s:string)=>el.querySelector<T>(s)!;
  const refresh=(scroll=false)=>{
   const top=scroll?0:el.scrollTop;
   const active=document.activeElement as HTMLElement;
   const focusId=active?.id;
   const attr=['size','shape','hist'].find(k=>active?.hasAttribute('data-'+k));
   const selector=attr?`[data-${attr}="${active.getAttribute('data-'+attr)}"]`:'';
   this.render(el,g,rows,year);el.scrollTop=top;
   const focus=scroll?pick('.ice-tabs [aria-pressed=true]'):selector?pick(selector):focusId?document.getElementById(focusId):null;
   if(focus&&el.contains(focus))focus.focus({preventScroll:true});
   this.changed();
  };
  const volumes:Volume[]=[];
  const match=(co2:number,source:string)=>{
   const pct=relativeSize(b,co2);
   if(pct===null||!b||!pct)return '';
   const value=pct>=100?sig(pct/100)+' times':sig(pct,2)+'% of';
   return `<p>For scale, the worldwide estimate for ${source} is <b>${value}</b> the mass this glacier lost in ${b.row.year}. This comparison of sizes cannot assign responsibility for local melting.</p>`;
  };
  let body='',frame=step as string;
  if(step==='local'){
   const diff=b?.change||0;
   const years=[...new Set(rows.filter(r=>Number.isFinite(r.annual_balance)&&Number.isFinite(r.area)&&r.area!>0).map(r=>r.year))].sort((a,b)=>b-a);
   const options=years.map(v=>option(String(v),String(v),String(b?.row.year))).join('');
   const yearsMenu=years.length?`<select id="ice-year" aria-label="Annual balance year">${!b?'<option disabled selected>Year</option>':''}${options}</select>`:'';
   // Keep one camera across years. Use the largest valid balance for framing.
   const largest=rows.reduce((max,r)=>Number.isFinite(r.annual_balance)&&Number.isFinite(r.area)&&r.area!>0?
    Math.max(max,Math.abs(r.annual_balance!*r.area!)/density):max,0);
   const verb=diff<0?'lost':diff>0?'gained':'unchanged';
   if(b&&diff)volumes.push({...item(Math.abs(diff),b.row.year+' · '+mass(Math.abs(diff))),frameVolume:largest});
   body=`<div class="ice-kicker ice-date">Local observation · WGMS ${yearsMenu}</div>
    ${b?`<h3>${diff?'How much ice did this glacier '+(diff<0?'lose':'gain')+'?':'No net change'}</h3>
     <div class="ice-result"><strong>${mass(Math.abs(diff))}</strong><span>Net mass ${verb} in ${b.row.year}</span></div>
     ${b.row.year!==year?`<p>Last complete record through ${year}.</p>`:''}
     ${diff?`<p>The ${this.shape} holds <b>${count(b.volume)} m³</b> of ice. ${this.shape==="drop"?"Imagine a cube":"That’s a cube"} <b>${size(b.edge)}</b> on each side.</p>`:''}
`:
     `<h3>How much ice changed?</h3><p>There is no complete balance and area record for this glacier through ${year}. You can still compare global footprints.</p>`}
    ${next('people','Compare two groups of 1,000')}
    <p>Imagine two schools of 1,000 people. How different would their footprints be if one matched the Swiss average and the other the world’s highest-income 1%?</p>
    <p>The annual balance includes both accumulation and loss. Change the year above to see the difference at the same scale.</p>`;
  }else if(step==='people'){
   const a=footprint('CHE',this.scale),d=footprint(this.group,this.scale,this.custom);
   const ratio=d.co2/a.co2;
   const difference=ratio>1?d.name:'The Swiss group';
   const other=ratio>1?'the Swiss group':d.name;
   volumes.push(item(a.ice.tonnes,this.scale==='all'?'Switzerland':'Swiss average'),item(d.ice.tonnes,d.name,1));
   frame+='-'+this.scale+'-'+this.group+'-'+this.custom;
   const row=(v:typeof a,color:string,title:string)=>`<div class="ice-pair"><b><i class="ice-key ${color}"></i>${title}</b><strong>${mass(v.ice.tonnes)}</strong>
    <small>${this.scale==='all'?sig(v.people)+' people · ':''}${sig(v.each)} t CO₂ per person</small></div>`;
   body=`<div class="ice-kicker">2023 footprints · one year</div>
    <h3>${this.scale==='all'?'What if everyone is counted?':'Equal groups. How much ice?'}</h3>
    ${this.peopleControl(this.group)}
    ${select('ice-other','Compare Switzerland with',groupOptions(this.group,true))}
    <div class="ice-output"><div class="ice-kicker">Long-term global ice loss · estimate</div>
    ${row(a,'blue',this.scale==='all'?'Switzerland':'Swiss average')}${row(d,'gold',d.name)}</div>
    <p>${ratio===1?'The estimates match.':`<b>${difference}</b> has <b>${sig(ratio>1?ratio:1/ratio,2)}×</b> the footprint of ${other}.`}
    ${incomes[this.group]?`Across all countries, the ${d.name.toLowerCase().replace('global ','')} by income accounts for ${sig(incomes[this.group].share*100)}% of global consumption CO₂.`:''}</p>
    ${next('action','What if we cut emissions?')}${warning}${match(d.co2,d.name)}
    <p>Swiss range · ${mass(a.ice.low)} to ${mass(a.ice.high)}<br>${d.name} · ${mass(d.ice.low)} to ${mass(d.ice.high)}</p>`;
  }else if(step==='countries'){
   const hist=this.history,row=places[this.country],co2=(hist?row.historicalMt:row.totalMt!)*1e6;
   const share=countryShare(this.country,hist)!;
   if(!hist)volumes.push(item(globalIce(co2).tonnes,row.name+' · 2023 CO₂'));
   frame+='-'+this.country;
   body=`<div class="ice-kicker">Countries and territories</div><h3>Who emitted how much?</h3>
    <div class="ice-switch"><button data-hist="0" aria-pressed="${!hist}">2023 consumption</button><button data-hist="1" aria-pressed="${hist}">1750–2023</button></div>
    ${select('ice-country','Choose a place',countryList(hist).map(k=>option(k,places[k].name,this.country)).join(''))}
    <div class="ice-result"><strong>${sig(share)}% of global CO₂</strong><span>${mass(co2)} CO₂ · ${hist?'territorial, cumulative':'consumption in 2023'}</span></div>
    ${hist?'<p>Historical totals count emissions where they occurred. They cannot tell us what fraction of this glacier’s loss a country caused.</p>':
    `<p>At this annual footprint, the estimated long-term global ice loss is <b>${mass(globalIce(co2).tonnes)}</b>. ${range(co2)}</p>${next('action','Try a national reduction')}${match(co2,row.name)}`}
    <div class="ice-kicker">Global share · select a row</div><div class="people-bars">${bars(this.country,hist)}</div>
    <p>${hist?'From the first available national record.':'Consumption includes imports and excludes exports.'} ${countryList(hist).length} places have data. Fossil fuels and industry only.</p>`;
  }else{
   frame+='-'+this.target+'-'+this.scale+'-'+this.custom;
   body=`<div class="ice-kicker">One year of emissions · scenario</div><h3>How much ice could we keep?</h3>
    ${this.peopleControl(this.target)}${select('ice-target','Starting footprint',groupOptions(this.target))}
    <label class="ice-slider" for="ice-cut">Cut CO₂ by <output id="ice-percent"></output></label>
    <input id="ice-cut" type="range" min="0" max="100" step="1" value="${this.cut}">
    <div id="ice-feedback" aria-live="polite"></div>
    <p class="ice-warning">Gold shows the global ice loss we could avoid. Blue shows the loss still expected from this year of emissions.</p>
    <button class="ice-next" id="ice-collective">${this.scale==='1'?'What if 1,000 of us joined in?':'Show what one person could do'} <span aria-hidden="true">→</span></button>
    <details class="ice-ideas"><summary>Try a one-tonne challenge</summary>
     <p>What could your class or team change together? Try avoiding one tonne of CO₂ per person in a year.</p>
     <button id="ice-tonne" class="ice-next">Compare 1,000 people saving 1 t each <span aria-hidden="true">→</span></button>
     <p>Pick a journey you make often. Could you replace one car trip a week with a train or bike ride? Ask your class or team to try it for a month.</p>
     <p>Compare the CO₂ from both routes. Multiply the difference by the trips you’d change in a year. Enter that reduction as a share of your annual footprint above.</p>
     <p>For collective action, ask your school or employer to make rail the first choice for trips and report the change each year.</p>
    </details>`;
  }
  el.innerHTML=`<section class="ice-reading">
    <div class="ice-tabs" role="group" aria-label="Ice loss story">${Object.entries(tabs).map(([k,v])=>`<button data-step="${k}" aria-pressed="${step===k}">${v}</button>`).join('')}</div>
    ${body}
    <div class="ice-switch shapes" ${(!this.scene.ready||(!volumes.length&&step!=='action'))?'hidden':''}>
     <button data-shape="drop" aria-pressed="${this.show&&this.shape==='drop'}">Drop</button><button data-shape="cube" aria-pressed="${this.show&&this.shape==='cube'}">Cube</button>
     <button id="ice-focus">Refocus</button><button id="ice-hide">${this.show?'Hide':'Show'}</button>
    </div><span class="ice-status" role="status"></span>${notes(g,b)}</section>`;
  const draw=(items:Volume[])=>void this.map.draw(g,this.show?items:[],this.shape,frame+'-'+this.shape,pick('.ice-status'),this.keepView);
  if(step==='action'){
   const a=footprint(this.target,this.scale,this.custom);
   const update=()=>{
    const r=reduction(a.co2,this.cut);
    pick('#ice-percent').textContent=this.cut+'%';
    pick('#ice-feedback').innerHTML=`<div class="ice-result"><strong>${mass(r.ice.tonnes)}</strong>
      <span>Estimated global ice loss avoided over time</span>${range(r.avoided)}</div>
      <p>${mass(a.co2)} → <b>${mass(r.remaining)} CO₂</b> for ${sig(a.people)} ${a.people===1?'person':'people'} in one year. That leaves a budget of <b>${sig(a.each*(1-this.cut/100))} t CO₂ per person</b>.</p>
      ${r.avoided?`<p>Picture the ice kept as a cube <b>${size(r.ice.edge)}</b> on each side.</p>`:'<p>Move the slider to try a smaller footprint.</p>'}`;
    draw([item(a.ice.tonnes,this.cut+'% avoided',this.cut/100)]);
   };
   pick<HTMLInputElement>('#ice-cut').oninput=e=>{this.cut=Number((e.target as HTMLInputElement).value);update();this.changed()};
   pick('#ice-tonne').onclick=()=>{this.target='custom';this.custom=10;this.cut=10;this.scale='1000';refresh(true)};
   pick('#ice-collective').onclick=()=>{this.scale=this.scale==='1'?'1000':'1';refresh(true)};
   update();
  }else draw(volumes);
  if(this.scene.ready)this.keepView=false;
  el.querySelectorAll<HTMLButtonElement>('[data-step]').forEach(btn=>btn.onclick=()=>{
   const dest=btn.dataset.step as Step;
   if(dest===step)return;
   if(dest==='action'&&step==='countries'){this.target=annual.includes(this.country)?this.country:'CHE';this.scale='all'}
   else if(dest==='action'&&step==='people')this.target=this.group;
   else if(dest==='action'&&step==='local'){this.target='CHE';this.scale='1'}
   if(dest==='people'&&step==='local'){this.scale='1000';this.group='top'}
   if(dest==='people'&&this.group==='custom'&&this.scale==='all')this.scale='1000';
   this.step=dest;refresh(true);
  });
  el.querySelectorAll<HTMLButtonElement>('[data-size]').forEach(btn=>btn.onclick=()=>{this.scale=btn.dataset.size!;refresh()});
  el.querySelectorAll<HTMLButtonElement>('[data-shape]').forEach(btn=>btn.onclick=()=>{this.shape=btn.dataset.shape as Shape;this.show=true;refresh()});
  pick('#ice-focus').onclick=()=>{if(!this.show){this.show=true;refresh()}else this.map.focus()};
  pick('#ice-hide').onclick=()=>{this.show=!this.show;refresh()};
  if(pick('#ice-custom'))pick<HTMLInputElement>('#ice-custom').onchange=e=>{
   const field=e.target as HTMLInputElement;
   this.custom=Math.min(3000,Math.max(.1,field.valueAsNumber||this.custom));refresh();
  };
  const input=el.querySelector('select');
  if(input)input.onchange=()=>{
   if(step==='local'){this.changeYear(Number(input.value));return}
   if(step==='countries')this.country=input.value;
   else if(step==='action')this.target=input.value;
   else this.group=input.value;
   if(input.value==='custom'&&this.scale==='all')this.scale='1';
   refresh();
  };
  el.querySelectorAll<HTMLButtonElement>('[data-hist]').forEach(btn=>btn.onclick=()=>{
   this.history=btn.dataset.hist==='1';
   if(!this.history&&!annual.includes(this.country))this.country='CHE';
   refresh();
  });
  el.querySelectorAll<HTMLButtonElement>('[data-place]').forEach(btn=>btn.onclick=()=>{this.country=btn.dataset.place!;refresh(true)});
 }
}
