// Annual consumption CO2, tonnes per person in 2023. See imagery/README.md.
// GCB (national means) and SEI (world income shares) are independent estimates.
const seiGlobal=37641.1398153604e6/8061876001;
export const profiles=[
 ['Swiss average',13.259],['World average',4.713],
 ['Global lower 50%',seiGlobal*(1-.91580040031906)/.5],
 ['Global top 10%',seiGlobal*.4707544857094307/.1],
 ['Global top 1%',seiGlobal*.16549954271160727/.01],
 ['Germany',9.044],['United States',15.821],['China',7.667],['India',1.762]
] as const;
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
const cubeIcon=`<svg viewBox="0 0 50 53" aria-hidden="true"><path fill="#c1eff5" d="M25 1 49 13 25 25 1 13Z"/><path fill="#78c7d8" d="M1 13 25 25V52L1 39Z"/><path fill="#257995" d="M49 13 25 25V52L49 39Z"/><path fill="#fff4" d="M1 13 25 50 25 25 49 13Z"/></svg>`;

export class IceComparison {
 private layer:any;
 private index=0;
 private show=true;
 constructor(private scene:any){}
 setPlaying(playing:boolean){if(this.layer)this.layer.visible=!playing}
 clear(){
  if(this.layer){this.scene.map.remove(this.layer);this.layer.destroy();this.layer=null}
 }
 private place(g:any,b:Balance){
  this.clear();
  if(!this.scene.ready||!b||!b.edge||!this.show)return;
  const {GraphicsLayer,Graphic,Point}=this.scene.modules;
  const side=b.edge;
  // A scale object on the modern terrain. Keep layer out of observations.
  this.layer=new GraphicsLayer({title:'Illustrative ice volume · '+b.row.year,elevationInfo:{mode:'relative-to-ground'},listMode:'hide'});
  const [longitude,latitude]=g.id===360?[8.0617,46.4383]:[g.lon,g.lat];
  const geometry=new Point({longitude,latitude,z:0,spatialReference:{wkid:4326}});
  const symbol={type:'point-3d',symbolLayers:[{type:'object',resource:{primitive:'cube'},anchor:'bottom',
    width:side,depth:side,height:side,heading:28,material:{color:[101,212,242,.9]}}]};
  const caption={type:'point-3d',symbolLayers:[{type:'text',text:fmt(side,1)+' m cube · '+b.row.year,material:{color:'white'},size:11,halo:{color:'#0b324d',size:1.5}}]};
  this.layer.addMany([new Graphic({geometry,symbol}),new Graphic({geometry:new Point({longitude,latitude,z:side+Math.max(20,side*.16),spatialReference:{wkid:4326}}),symbol:caption})]);
  this.scene.map.add(this.layer);
 }
 summary(rows:Observation[],year:number){
  const b=balanceFor(rows,year);
  return `<button id="compare-loss" class="compare-loss">${cubeIcon}<span><b>${b?count(Math.abs(b.change))+' t '+(b.change>0?'gained':b.change<0?'lost':'net change')+' · '+b.row.year:'CO₂ and glacier ice'}</b><small>Compare with one person’s footprint</small></span><span aria-hidden="true">›</span></button>`;
 }
 render(el:HTMLElement,g:any,rows:Observation[],year:number){
  const b=balanceFor(rows,year),lost=b&&b.change<0;
  this.place(g,b);
  el.innerHTML=`<div class="ice-reading">
    ${b?`<div class="ice-head">${cubeIcon}<div><small>${b.row.year} · net mass ${lost?'loss':b.change>0?'gain':'change'}</small>
    <strong>${count(Math.abs(b.change))} t</strong>
    <span>${count(b.volume)} m³ of ice</span></div></div>
    <div class="ice-local">A cube <b>${fmt(b.edge,1)} m</b> on each side.${b.row.year!==year?' Last complete record through '+year+'.':''}</div>
    ${b.edge&&this.scene.ready?`<label class="cube-check"><input type="checkbox" ${this.show?'checked':''}> Show actual-size cube in 3D</label>`:''}`:
    '<p>No complete annual balance and area for this glacier up to '+year+'. The global comparison is still available.</p>'}
    <div class="ice-heading">One person, one year</div>
    <select aria-label="Footprint to compare">${profiles.map(([name,x],i)=>`<option value="${i}">${name} · ${fmt(x,2)} t CO₂</option>`).join('')}</select>
    <div class="ice-result" role="status"></div>
    <p>2023 consumption CO₂, tonnes per person. Income groups are global averages.</p>
    <div class="people-bars">${profiles.slice(0,5).map(([name,co2],i)=>`<button data-group="${i}"><span>${name}</span><i style="--amount:${co2/profiles[4][1]*100}%"></i><b>${fmt(co2)}</b></button>`).join('')}</div>
    <p class="ice-note">The estimate covers glaciers worldwide over time. A percentage here compares sizes only. It cannot tell us how much one person melted at this glacier.</p>
    <details><summary>Calculation &amp; sources</summary>
    ${b?`<p>${resource(ledger,'WGMS FoG 2026-02-10')} · glacier ${g.id}, ${b.row.year}. Annual balance of ${fmt(b.row.annual_balance!,3)} m water equivalent × ${fmt(b.row.area!/1e6,4)} km². One metre of water over one m² weighs one tonne.${b.uncertainty?' Reported balance uncertainty corresponds to ±'+count(b.uncertainty)+' t at fixed area.':''} The cube uses 900 kg/m³ for solid ice. Its location is illustrative.</p>`:''}
    <p>${resource('https://ourworldindata.org/grapher/consumption-co2-per-capita','Global Carbon Budget 2026 via OWID')} · country and world averages, fossil fuels and industry. Consumption adds imports and subtracts exports.</p>
    <p>${resource('https://emissions-inequality.org/api/','SEI Emissions Inequality Dashboard')} · Ghosh et al., CC BY. Income groups use the 2023 global CO₂ total × group emissions share ÷ group population. These modelled averages come from a separate dataset. The top 10% includes the top 1%.</p>
    <p>${resource(study,'Marzeion et al. (2018)')} · 1 t of additional CO₂ corresponds to 14.8 t of eventual glacier loss (5.5–19.8 t) at the study’s 2006–2015 climate. The response changes with warming and can take centuries. Ice sheets and peripheral glaciers in Greenland and Antarctica are excluded. The range reflects the model, excluding uncertainty in footprints and local observations.</p></details>
   </div>`;
  const select=el.querySelector('select')!;
  const choose=(i:number)=>{
   this.index=i;select.selectedIndex=i;
   el.querySelectorAll('[data-group]').forEach((button,j)=>button.setAttribute('aria-pressed',String(i===j)));
   const [name,x]=profiles[i],ice=globalIce(x),pct=relativeSize(b,x);
   el.querySelector('.ice-result')!.innerHTML=`<div class="ice-head"><div class="person-cube" style="--edge:${ice.edge/globalIce(profiles[4][1]).edge}">${cubeIcon}</div>
    <div><small>Eventual global loss</small><strong>≈ ${fmt(ice.tonnes)} t of ice</strong><span>Range ${fmt(ice.low)}–${fmt(ice.high)} t</span></div></div>
    <p>${name} · ${fmt(x,2)} t CO₂. That much ice forms a <b>${fmt(ice.edge,1)} m</b> cube.</p>
    ${pct!==null&&b?`<p>Equivalent in size to <b>${pct.toLocaleString('en-GB',{maximumSignificantDigits:2})}%</b> of the ${b.row.year} net loss here.${pct<1?' It would take about '+count(100/pct)+' such footprints to match that mass.':''}</p>`:''}`;
  };
  // Keep feedback visible in the profile without scrolling the scene.
  const compare=(i:number)=>{
   choose(i);
   const result=el.querySelector('.ice-result')!.getBoundingClientRect(),pane=el.getBoundingClientRect();
   if(result.top<pane.top||result.bottom>pane.bottom){
    const room=el.clientHeight-result.height;
    el.scrollTop+=result.top-pane.top-Math.min(52,Math.max(room,0));
   }
  };
  select.onchange=()=>compare(select.selectedIndex);
  el.querySelectorAll<HTMLButtonElement>('[data-group]').forEach(btn=>btn.onclick=()=>compare(Number(btn.dataset.group)));
  const input=el.querySelector('input');
  if(input)input.onchange=()=>{this.show=input.checked;this.place(g,b)};
  choose(this.index);
 }
}
