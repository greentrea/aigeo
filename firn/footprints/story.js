import { $, root, header, icon, comparison, wireComparison, dialog, imageryNotes, link } from '../field/common.js';
import { people, initial, change, estimate, countries, ice } from './model.js';

const sessions=people.map(p=>({state:initial(p),undo:[]}));
const chapters=['Meet','Week','Countries','Ice','Return'];
const params=new URLSearchParams(location.search);
let who=params.get('person')==='sam'?1:0;
let page=params.has('person')?1:0;
let country='Switzerland', unit='country', weekly='now', hint='';
let pair=[];
const fixed=n=>n.toFixed(1);
const names={bus:'Local bus',car:'Drive alone',share:'Shared car',cycle:'Cycle',chicken:'Chicken',tofu:'Tofu',beef:'Beef'};
const nextLabels=['','Start the week','Go home','Pack lunch','Compare countries','See the ice','Return to Aletsch'];
const current=()=>people[who];
const personState=()=>sessions[who].state;
const bag=()=>estimate(current(),personState());
const diff=x=>Math.abs(x)<.0001?'No change':fixed(Math.abs(x))+' kg '+(x<0?'less':'more');
const study=link('https://doi.org/10.1038/s41558-018-0093-1','Marzeion et al. (2018)');
const transportSource=link('https://www.gov.uk/government/publications/greenhouse-gas-reporting-conversion-factors-2025','UK DESNZ 2025 conversion factors');
const gcb=link('https://ourworldindata.org/grapher/consumption-co2-per-capita','Global Carbon Budget 2026 via Our World in Data');
const question='Which change would make the biggest difference for your character, and who could make it happen?';

function showMethod(){
 dialog('Sources & assumptions',`
   <h3>Two fictional weeks</h3>
   <p>Nora and Sam each work five shifts. Each total includes ten one-way journeys, seven days of allocated gas heating and the main ingredient in three lunches. The glacier trip, other meals, electricity, purchases and most supply chains are outside this exercise.</p>
   <p>CO₂e expresses several greenhouse gases as an equivalent amount of CO₂. These estimates combine direct fuel emissions and life-cycle food averages. Local energy systems, occupancy and food production vary.</p>
   <h3>Travel &amp; heat</h3><p>${transportSource}. These UK averages are illustrative for both characters. The figures below give kg CO₂e followed by the CO₂-only portion in kg.</p>
   <ul><li>Average petrol car per vehicle-km · 0.16272 / 0.16204. Two riders split this equally.</li>
   <li>Average local bus per passenger-km · 0.10385 / 0.10311. Adding a service changes availability. The model allocates average emissions to trips and omits the cost of operating the whole new route.</li>
   <li>Natural gas per gross kWh · 0.18296 / 0.18259. Gas use after changes is a fictional meter reading. Equipment and construction are excluded.</li>
   <li>Cycling has zero direct fuel emissions here.</li></ul>
   <h3>Lunch</h3><p>${link('https://ourworldindata.org/grapher/ghg-per-kg-poore','Poore & Nemecek (2018) via OWID')}. Three 100 g servings. Global life-cycle averages in kg CO₂e per kg of product are 99.48 for beef from beef herds, 9.87 for poultry and 3.16 for tofu. Portions have equal mass and can differ in nutrition.</p>
   <h3>Annual per-person averages</h3><p>${gcb}. The 2024 figures use the ${link('https://github.com/owid/co2-data','consumption_co2_per_capita series')} for fossil fuels and industry, excluding land-use change. One country average cannot predict an individual lifestyle.</p>
   <h3>Eventual global glacier loss</h3><p>${study}, Nature Climate Change, doi 10.1038/s41558-018-0093-1, Fig. 2. At the study’s 2006–2015 climate, an additional kg of CO₂ implies an estimated 14.8 kg of eventual glacier loss worldwide (range 5.5–19.8 kg). The factor decreases as the climate warms. It assumes about 1,700 Gt CO₂ per degree of warming and excludes ice sheets and peripheral glaciers in Greenland and Antarctica.</p>
   <p>This is a long-term equilibrium response. Some loss can take centuries. We use the published range as a scale illustration for CO₂ only, with no attribution to Aletsch. The range covers the study estimate, leaving out uncertainty in individual activities. Cube volume scales with ice mass within each view.</p>
   ${imageryNotes}`);
}

function portrait(i){
 return `<svg class="portrait" aria-hidden="true" viewBox="0 0 80 80">
   <defs><clipPath id="circle-${i}"><circle cx="40" cy="40" r="40"/></clipPath></defs>
   <g clip-path="url(#circle-${i})">
    <rect width="80" height="80" fill="${i?'#e6b688':'#b9e2df'}"/>
    ${i?'':'<path fill="#402f31" d="M15 62Q17 45 15 36Q12 9 40 10Q63 10 62 34Q66 48 70 60Z"/>'}
    <path fill="${i?'#225764':'#cd623b'}" d="M6 84Q7 62 30 56H50Q73 62 74 84"/>
    <path fill="${i?'#ab694e':'#de9c74'}" d="M32 44H48V60Q40 72 32 59Z"/>
    <path fill="${i?'#c48764':'#f6bb92'}" d="M22 29Q23 15 40 15T58 30V38Q58 53 40 56Q22 53 22 38Z"/>
    ${i?'<path fill="#272831" d="M21 35Q13 19 23 16Q29 6 42 11Q64 8 59 35L54 26Q47 21 33 25L25 24Z"/><path fill="#573934" d="M22 38Q29 49 36 47H44Q52 49 58 38Q58 56 40 56Q22 54 22 38"/>':'<path fill="#402f31" d="M19 37Q16 11 40 11Q65 10 61 38Q52 31 48 19Q38 32 19 37"/>'}
    <g fill="#382b2b"><circle cx="33" cy="35" r="1.9"/><circle cx="48" cy="35" r="1.9"/></g>
    <path d="M36 43q4 4 9 0" stroke="#693d39" stroke-width="1.8" fill="none" stroke-linecap="round"/>
    <path d="M23 60l17 12 17-12M40 72v8" stroke="#fff" opacity=".55" fill="none" stroke-width="2"/>
   </g></svg>`;
}

function invitation(){
 return `<section class="postcard"><div class="stamp">Aletsch Glacier · Valais</div>
    <blockquote>“Meet me above the glacier on Sunday. I’ll bring the 1950 aerial photo my grandfather kept.”</blockquote>
    <span>From Mika &nbsp; / &nbsp; Monday, 07:15</span>
    <small>SWISSIMAGE 2023 © swisstopo</small></section>
   <section class="story-text"><div class="eyebrow">A five-minute story</div>
   <h1>One invitation.<br>Two different weeks.</h1>
   <p>Old school friends Nora and Sam are joining Mika at Aletsch. Spend the week with one of them before the trip.</p>
   <div class="characters">${people.map((p,i)=>`<button class="choice character" data-person="${i}">${portrait(i)}<span><b>${p.name} <small>${p.job}</small></b>${p.intro}</span>${icon('arrow')}</button>`).join('')}</div>
   <small>Fictional people · Real emissions data</small></section>`;
}

function tally(){
 const p=current(),s=personState(),now=bag(),base=estimate(p,initial(p));
 const entries=[['bus',names[s.travel],now.travel],['heat',s.gas+' kWh of gas',now.heat],['food',names[s.meal]+' × 3',now.meals]];
 return `<aside class="tally">
    <div class="identity">${portrait(who)}<div><h2>${p.name}’s week</h2><span>${p.job} · ${p.hours}</span></div></div>
    <div class="week-result"><div class="eyebrow">Selected activities · 7 days</div>
    <div class="big-number">${fixed(now.total)} <small>kg CO₂e</small></div>
    <div class="change">${Math.abs(now.total-base.total)<.0001?'Original weekly estimate':diff(now.total-base.total)+' than the original '+fixed(base.total)+' kg'}</div></div>
    <ul class="breakdown">${entries.map(([symbol,text,val],i)=>`<li class="${page===i+2?'active':''}">${icon(symbol)} <span>${text}</span> <b>${fixed(val)} kg</b></li>`).join('')}</ul>
    <small>Estimates cover these activities only. CO₂e includes other greenhouse gases.</small>
    </aside>`;
}
function week(){
 const p=current();
 return `<div class="eyebrow">Monday · 07:30</div>
   <h1>Before the trip</h1>
   <p>${who?'Sam checks the rota. Five late shifts in a row. His car is due for a service, so he wants to find another way home.':'Nora has five days at the library and five school pickups. Sunday’s hike will be her first day off in a while.'}</p>
   <div class="week-list">
    <p>${icon('bus')}<span><b>Five return journeys</b>${p.km} km each way. ${p.intro}</span></p>
    <p>${icon('heat')}<span><b>Seven days at home</b>${who?'A broken heating timer keeps the flat warm through every shift.':'She can change her heating schedule, but the flat needs to be warm after school.'}</span></p>
    <p>${icon('food')}<span><b>Three packed lunches</b>${who?'Sam has pencilled in beef wraps.':'Nora has chicken wraps on her shopping list.'} Count just the filling, 100 g per lunch.</span></p>
   </div>`;
}

function choices(){
 const p=current(),s=personState(),category=['travel','gas','meal'][page-2];
 const hasBus=!who||s.late;
 let intro,rows,extra='';
 if(page===2){
   intro=who?['Tuesday · 22:30','How does Sam get home?',hasBus?'A new bus leaves at 22:45. Sam can use the bus both ways on all five shifts.':'The last bus left 50 minutes ago. A colleague on the same shift can share a ride, but Sam would have to wait for handover.']:
    ['Tuesday · 17:00','Will Nora make pickup?','The bus takes 23 minutes and runs every ten. Cycling takes 30 minutes. On a rainy day the car is tempting. She has one hour.'];
   rows=[['car','Drive alone','Petrol car · '+p.km*10+' km'],['bus','Take the bus',hasBus?'Five return trips':'Last service · 21:40'],who?['share','Share a ride','Split the drive with a colleague']:['cycle','Cycle','Leave a raincoat at work']];
   if(who)extra=`<button class="circumstance" data-action="late" aria-pressed="${s.late}">${icon('bus')} <span>${s.late?'Remove':'Add'} the 22:45 bus<small>Change the local timetable</small></span><i></i></button>`;
 }else if(page===3){
   intro=who?['Wednesday · 23:00','The flat is empty all evening.','Sam rents his flat. The timer has been stuck on for months, and only the building manager can replace it.']:
     ['Wednesday · 07:45','When should the heat come on?','Nora checks the gas meter. She can delay the afternoon heating until just before she and her son return.'];
   rows=who?[[100,'Keep the current schedule','100 kWh of gas'],[70,'Heat around the shift',s.repair?'70 kWh of gas':'Needs a working timer']]:
      [[70,'Keep the current schedule','70 kWh of gas'],[55,'Delay afternoon heating','55 kWh of gas']];
   if(who)extra=`<button class="circumstance" data-action="repair" aria-pressed="${s.repair}">${icon('heat')} <span>${s.repair?'Undo the repair':'Replace the timer'}<small>Ask the building manager</small></span><i></i></button>`;
 }else{
   intro=['Thursday · Shopping list','What goes in the wraps?',who?'Sam has ten minutes before the shift. All three fillings are ready at the canteen. He can take three portions home.':'Nora is making three lunches at once. She has time to cook one filling. Her son suggests trying something new.'];
   rows=[['beef','Beef','From beef herds'],['chicken','Chicken','Poultry average'],['tofu','Tofu','Soya beans']];
 }
 const index=['travel','heat','meals'][page-2];
 const buttons=rows.map(([value,label,sub])=>{
    const next=change(p,s,category,value);
    const locked=next===s, checked=s[category]===value;
    const amount=estimate(p,next)[index];
    return `<button class="choice ${locked?'locked':''}" data-pick="${value}" aria-pressed="${checked}">
      <i>${checked?icon('check'):''}</i><span><b>${label}</b><small>${sub}</small></span>
      <strong>${locked?'Try it':fixed(amount)+' kg'}</strong></button>`;
 }).join('');
 return `<div class="eyebrow">${intro[0]}</div><h1>${intro[1]}</h1><p>${intro[2]}</p>
   ${extra}<div class="options">${buttons}</div>
   <div class="feedback" role="status">${hint || (page===4?'Three 100 g portions · kg CO₂e from the filling only.':'Choose an option to see the weekly difference in kg CO₂e.')}</div>`;
}

function countryView(){
 const amount=countries[country],ratio=amount/countries.World;
 return `<section class="story-text"><div class="eyebrow">Saturday · A message from Mika</div>
    <h1>What does a whole year look like?</h1>
    <p>“We’ve been counting just a few activities. How do countries compare when we include the things people buy?”</p>
    <p>Consumption-based CO₂ adds emissions from imports and subtracts emissions from exports.</p>
    <div class="callout" aria-live="polite"><b>${country} · ${amount.toFixed(2)} t</b>
      ${country==='World'?'The world average is our reference. Pick a country to compare.':'The per-person average is '+ratio.toFixed(2)+' times the world average.'}</div>
    <small>These are population averages for fossil and industrial CO₂. The characters’ weekly CO₂e totals cover different activities and gases.</small>
    </section>
    <section class="chart"><h2>Annual CO₂ per person</h2><p>2024 · tonnes · consumption-based</p>
      <div class="bars">${Object.entries(countries).map(([name,value])=>`<button data-place="${name}" aria-pressed="${name===country}" class="${name==='World'?'world':''}">
        <span>${name}</span><i style="--value:${value/16*100}%"></i><b>${value.toFixed(2)}</b></button>`).join('')}</div>
      <small>${gcb}</small></section>`;
}

// Orthographic projection. Side length is the cube root of mass on each scale.
function cube(mass,max){
 const k=Math.cbrt(mass/max);
 return `<svg class="ice-block" viewBox="0 0 300 246" role="img" aria-label="Illustrative ice block. Volume scales with estimated eventual ice loss.">
  <defs>
    <linearGradient id="face" x2=".2" y2="1"><stop stop-color="#b1f6fa"/><stop offset="1" stop-color="#278ab0"/></linearGradient>
    <linearGradient id="edge" x2=".25" y2="1"><stop stop-color="#58cbdc"/><stop offset="1" stop-color="#135579"/></linearGradient>
    <linearGradient id="top" x2="1" y2=".5"><stop stop-color="#fff"/><stop offset="1" stop-color="#8ce1ee"/></linearGradient>
    <pattern id="grid" width="32" height="16" patternUnits="userSpaceOnUse"><path d="M0 8 16 0 32 8 16 16Z" fill="none" stroke="#91c4cf" stroke-opacity=".26" /></pattern>
  </defs>
  <path fill="url(#grid)" d="M0 174 150 102 300 174 150 246Z"/>
  <g transform="translate(150 176) scale(${k})" stroke-linejoin="round" stroke="#c6f8fa" stroke-width="1.35">
    <path d="M0 60-105 0v-120L0-60Z" fill="url(#face)"/>
    <path d="M0 60 105 0v-120L0-60Z" fill="url(#edge)"/>
    <path d="M-105-120 0-180 105-120 0-60Z" fill="url(#top)"/>
    <path d="M-105-120-45-18-105 0M-45-18 0 60 0-60ZM0-60 34-2 105-120M34-2 105 0M-105-120-16-129 0-180M-16-129 0-60 105-120Z" fill="#fff" opacity=".16"/>
    <path d="M-105-120-40-51-45-18M105-120 39-31 0 60M-46-86-28-98-43-103-28-110-34-124" fill="none" opacity=".45"/>
  </g></svg>`;
}
function iceView(){
 const yearly=unit==='country',p=current(),s=personState();
 const co2=yearly?countries[country]:estimate(p,weekly==='now'?s:initial(p)).directCO2;
 const mass=ice(co2),u=yearly?'t':'kg';
 const options=yearly?Object.keys(countries).map(k=>[k,k]):[['now',p.name+' · your choices'],['original',p.name+' · original week']];
 return `<section class="ice-side"><div class="eyebrow">Global estimate · eventual loss</div>
   <h1>How much ice?</h1>
   <div class="unit-pick"><button data-unit="country" aria-pressed="${yearly}">Annual averages</button>
     <button data-unit="week" aria-pressed="${!yearly}">${p.name}’s week</button></div>
   <select aria-label="CO₂ example">${options.map(([v,n])=>`<option value="${v}" ${v===(yearly?country:weekly)?'selected':''}>${n}</option>`).join('')}</select>
   <div class="ice-content">${cube(mass.central,yearly?260:600)}
   <div aria-live="polite"><small>${co2.toFixed(2)} ${u} CO₂</small>
    <b>≈ ${fixed(mass.central)} ${u}</b> of glacier ice<br><span>Range ${fixed(mass.low)}–${fixed(mass.high)} ${u}</span></div></div>
   <p>${yearly?'One person’s share of a year at the selected 2024 average.':'Only direct CO₂ from commuting and gas heating. Food and non-CO₂ gases are excluded.'} The block uses a separate scale for each tab.</p>
   <small>${study} estimated 14.8 kg of eventual global glacier loss per kg CO₂ (5.5–19.8) at the 2006–2015 climate. The response changes with warming and can take centuries.</small></section>
   <section class="real-ice"><div><div class="eyebrow">Local observation · Aletsch</div>
     <h2>2.28 km of measured retreat</h2></div>
     <div class="inset">${comparison()}</div>
     <p>Swipe the two SWISSIMAGE flights. The surveys record a change at Aletsch from 1950 to 2023. No part of this retreat can be assigned to one person.</p></section>`;
}

function ending(){
 return `<section class="real-ice"><div class="inset">${comparison()}</div>
   <small>SWISSIMAGE © swisstopo · Flight years 1950 and 2023</small></section>
   <section class="story-text"><div class="eyebrow">Sunday · Above Aletsch</div>
   <h1>Where the ice once was</h1>
   <p>Mika holds up the old print. The ridge still lines up. Below it, bare rock fills the place where the ice used to be.</p>
   <div class="callout"><b>${current().name}’s week · ${fixed(bag().total)} kg CO₂e</b>${diff(bag().total-estimate(current(),initial(current())).total)} across the three activities.</div>
   <h2 class="question">${question}</h2>
   <div class="row"><a class="primary" href="${root}">Explore Aletsch ${icon('arrow')}</a>
   <button class="tool" data-action="switch">Try ${people[1-who].name}</button></div></section>`;
}

function render(focus){
 const chapter=page===0?0:page<5?1:page-3;
 const weekPage=page>0&&page<5;
 const body=page===0?invitation():weekPage?tally()+`<section class="story-text">${page===1?week():choices()}</section>`:page===5?countryView():page===6?iceView():ending();
 document.body.innerHTML=header()+`<main>
   <div class="step-nav">
    <div class="progress">${chapters.map((label,i)=>`<span class="${i<chapter?'past':i===chapter?'current':''}">${i+1} · ${label}</span>`).join('')}</div>
    <button class="pair" data-action="pair">${icon('people')} Pair mode</button>
   </div>
   <div class="spread page-${page}">${body}</div>
   <footer>
    <button class="sources" data-action="method">${icon('info')} Data &amp; sources</button>
    ${page?`<div class="actions"><button class="back" data-action="back">${icon('back')} Back</button>
    ${weekPage?`<button data-action="switch">Try ${people[1-who].name}</button>
    <button data-action="undo" ${sessions[who].undo.length?'':'disabled'}>${icon('undo')} Undo</button>`:''}
    ${page<7?`<button class="primary" data-action="next">${nextLabels[page]} ${icon('arrow')}</button>`:
     `<button data-action="reset">${icon('undo')} Start over</button>`}
    </div>`:''}
   </footer></main>`;
 if($('.compare'))wireComparison();
 if($('select'))$('select').onchange=e=>{
    if(unit==='country')country=e.target.value;else weekly=e.target.value;
    render('select');
 };
 if(focus)$(focus)?.focus({preventScroll:true});
 else {window.scrollTo(0,0); const h=$('h1'); h.tabIndex=-1;h.focus({preventScroll:true})}
}
function snapshot(){
 const s=personState(),p=current();
 return `<b>${p.name} · ${fixed(bag().total)} kg CO₂e</b><br>${names[s.travel]}, ${s.gas} kWh gas, ${names[s.meal].toLowerCase()}<br>${who?(s.late?'Late bus available':'No late bus')+' · '+(s.repair?'Timer fixed':'Broken timer'):'Frequent buses · Working timer'}`;
}
function pairMode(){
 const d=dialog('Pair mode',`<h3>Two rounds · two minutes</h3>
   <p>One partner plays Sam with the original timetable. Save that week as A. The other adds the evening bus and decides how to travel. Keep the other activities the same and save B.</p>
   <p>Compare which choices changed, what made them possible and who controls the timetable. Then swap roles and try the heating repair.</p>
   ${[0,1].map(i=>`<div class="pair-row"><h3>Round ${i?'B':'A'}</h3><p>${pair[i]||'No week saved yet.'}</p>
   <button class="tool" data-save="${i}" ${page===0?'disabled':''}>Save current week as ${i?'B':'A'}</button></div>`).join('')}
   <button class="primary" id="sam">Go to Sam’s commute</button>`);
 $('#sam',d).onclick=()=>{d.close();who=1;go(2)};
 for(const b of d.querySelectorAll('[data-save]'))b.onclick=()=>{pair[+b.dataset.save]=snapshot();d.close();pairMode()};
}
function go(n){
 page=n;hint='';render();
}
function commit(key,value,focus){
 const p=current(),s=personState(),next=change(p,s,key,value);
 if(next===s){
   hint=key==='gas'?'The broken timer won’t respond. Try a repair first.':'Sam would be stranded after work. Add the 22:45 bus, then try again.';
 }else if(value===s[key]){
    hint='That’s the current choice. Try another to compare.';
 }else{
   sessions[who].undo.push({s,page});
   const delta=estimate(p,next).total-bag().total;
   sessions[who].state=next;
   hint=key==='late'&&value?'The bus is available. Now choose how to travel.':
     key==='repair'&&value?'The timer works. Now choose a heating schedule.':
     diff(delta)+' in the weekly estimate.'+(key==='late'&&s.travel==='bus'?' Sam returns to driving.':'');
 }
 render(focus);
}
document.addEventListener('click',e=>{
 const button=e.target.closest('button');
 if(!button||button.closest('dialog'))return;
 const {action,pick,person,place,unit:scale}=button.dataset;
 if(person!==undefined){who=+person;go(1)}
 else if(pick!==undefined)commit(['travel','gas','meal'][page-2],page===3?+pick:pick,`[data-pick="${pick}"]`);
 else if(place){country=place;render(`[data-place="${place}"]`)}
 else if(scale){unit=scale;render(`[data-unit="${scale}"]`)}
 else if(action==='method')showMethod();
 else if(action==='pair')pairMode();
 else if(action==='late'||action==='repair')commit(action,!personState()[action],`[data-action="${action}"]`);
 else if(action==='switch'){who=1-who;go(page>=5?1:page)}
 else if(action==='undo'){
   const prev=sessions[who].undo.pop();
   if(prev){sessions[who].state=prev.s;go(prev.page)}
 }else if(action==='back')go(page-1);
 else if(action==='next')go(page+1);
 else if(action==='reset'){
   sessions.forEach((item,i)=>{item.state=initial(people[i]);item.undo=[]});
   pair=[];country='Switzerland';unit='country';weekly='now';go(0);
 }
});
render();
