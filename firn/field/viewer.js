import { $, aletsch, header, icon, media, comparison, wireComparison, dialog, showSources } from './common.js';
import { observations as obs } from './observations.js';

const views = {retreat:'Retreat',flow:'Seasonal flow',future:'Future ice'};
const requested = new URLSearchParams(location.search).get('view');
const view = Object.hasOwn(views,requested) ? requested : 'retreat';
const seasonal = view==='flow';
const tabs = `<nav class="views" aria-label="Glacier views">${Object.entries(views).map(([id,label])=>
  `<a href="?view=${id}" ${id===view?'aria-current="page"':''}>${icon(id)}${label}</a>`).join('')}</nav>`;
document.body.className='viewer '+view;
document.body.innerHTML=header(tabs)+`<main class="display"><div class="field"></div><div class="dock"></div></main>`;
const field=$('.field'), dock=$('.dock');
const sourceButton=`<button class="sources">${icon('info')} Data &amp; sources</button>`;
const locationLabel='<div class="eyebrow"><i class="swiss"></i> Valais, Switzerland</div>';
const open3d=`<a class="tool" href="${aletsch}">${icon('cube')} 3D view</a>`;

if(view==='future') await futureView();
else observedView();
$('.sources').onclick=showSources;

function observedView(){
  const urls=seasonal ? obs.acquisitions.map(({time})=>media('s2-'+time.slice(5,10).replace('-',''))) : obs.flights.map(media);
  const dates=seasonal ? obs.acquisitions.map(({time})=>new Date(time).toLocaleDateString('en-GB',{timeZone:'UTC',day:'numeric',month:'short'}).replace('Sept','Sep')) : obs.flights;
  const last=dates.length-1;
  let left=0,right=last,index=0,split=!seasonal,playing=false,timer,revision=0,flow=false;
  const lines=[false,false];
  const cache=new Map();
  field.innerHTML=`<div class="stage"></div><div class="shade"></div>
    <section class="heading">${locationLabel}<h1>Aletsch Glacier</h1><div id="readout" aria-live="polite"></div></section>
    <div class="tools"><button class="tool" id="layers">${icon(seasonal?'flow':'layers')} ${seasonal?'Ice flow':'Layers'}</button>${open3d}</div>
    <div class="extra"></div>
    <div class="credits"><span>${seasonal?'Copernicus Sentinel-2 · 2023':'SWISSIMAGE flights © swisstopo'}</span>${sourceButton}</div>`;
  const stage=$('.stage');
  dock.innerHTML=`<button class="primary play">${icon('play')} Play</button>
    <div class="track" role="group" aria-label="${seasonal?'Sentinel-2 dates in 2023':'SWISSIMAGE flight years'}">
    ${dates.map((label,i)=>`<button data-frame="${i}" aria-label="Show ${label}${seasonal?' 2023':''}"><i></i><span>${label}</span></button>`).join('')}</div>
    ${seasonal?'<span class="counter"></span>':`<button class="tool swipe">${icon('split')} Swipe</button>`}`;
  function paint(){
    $('.play').innerHTML=icon(playing?'pause':'play')+(playing?'Pause':seasonal?'Play season':'Play retreat');
    for(const b of dock.querySelectorAll('[data-frame]')){
      const i=Number(b.dataset.frame);
      b.setAttribute('aria-pressed',split ? i===left||i===right : i===index);
    }
    $('.track').style.setProperty('--progress',split?'0%':index/last*100+'%');
    if(seasonal){
      const gap=index ? Math.round((Date.parse(obs.acquisitions[index].time)-Date.parse(obs.acquisitions[index-1].time))/86400000) : null;
      $('#readout').innerHTML=`<b>${dates[index]} 2023</b><span>${gap?'+'+gap+' days since last image':'First image of the season'}</span>`;
      $('.counter').textContent=(index+1)+' / '+dates.length;
      $('#layers').setAttribute('aria-pressed',flow);
    }else{
      const distance=Math.abs(obs.change[split?right:index]-obs.change[split?left:0]);
      $('#readout').innerHTML=distance ? `<b>${(distance/1000).toFixed(2)} km</b> of measured retreat <span>${dates[split?left:0]}–${dates[split?right:index]}</span>` : 'Baseline survey · 1950';
      $('.swipe').setAttribute('aria-pressed',split);
    }
  }
  function layerContent(){
    if (seasonal){
      const arrows=obs.flow.map(([x,y,angle,speed])=>`<g transform="translate(${x} ${y})">
        <path transform="rotate(${angle})" d="M-27 0H26M9-15 26 0 9 15" stroke="#062b39" stroke-width="14"/>
        <path transform="rotate(${angle})" d="M-27 0H26M9-15 26 0 9 15" stroke="#5ff2e2" stroke-width="7"/>
        <text x="${x>640?44:-44}" text-anchor="${x>640?'start':'end'}" y="9">${speed}</text></g>`).join('');
      $('.vectors').innerHTML=flow?`<svg viewBox="0 0 840 1000" role="img" aria-label="Annual surface velocity samples in metres per year">${arrows}</svg>`:'';
      $('.extra').innerHTML=`<div class="season-note"><strong>${flow?'2023 mean · m/year':'Follow the ice'}</strong>
        <span>${flow?'ITS_LIVE · 2023 annual mean. Arrows point downhill along the flow.':'Watch snow recede from the rocky slopes. The dark stripes are debris carried by the moving ice.'}</span></div>`;
    } else {
      const on=lines.some(Boolean);
      $('#layers').setAttribute('aria-pressed',on);
      $('.extra').innerHTML=on?`<div class="outline-key">Measured edges ${lines.map((visible,i)=>visible?`<span class="line${i}">${i?2023:1973}</span>`:'').join('')}</div>`:'';
      $('.edges').innerHTML=lines.map((visible,i)=>visible?`<path d="${obs.inventory[i]}" class="line${i}"/>`:'').join('');
    }
  }
  function layerDialog(){
    const selects=['Earlier flight','Later flight'].map((text,n)=>
      `<label>${text}<select>${dates.map((year,i)=>`<option value="${i}" ${i===(n?right:left)?'selected':''}>${year}</option>`).join('')}</select></label>`);
    const d=dialog('Compare layers',`<h3>SWISSIMAGE flight years</h3><div class="row">${selects.join('')}</div>
      <h3>Measured glacier edges</h3><p>Each outline stays at its survey date when you change the photo. The 1973 line shows the glacier 23 years after the first flight.</p>
      ${[1973,2023].map((year,i)=>`<label class="option"><input type="checkbox" ${lines[i]?'checked':''}><span class="line${i}">${year} · Swiss Glacier Inventory</span></label>`).join('')}
      <button class="primary">Show comparison</button>`);
    const [a,b]=d.querySelectorAll('select');
    function check(){
      for(const opt of a.options)opt.disabled=+opt.value>=+b.value;
      for(const opt of b.options)opt.disabled=+opt.value<=+a.value;
    }
    a.onchange=b.onchange=check;
    check();
    $('button.primary',d).onclick=()=>{
      left=+a.value;right=+b.value;
      d.querySelectorAll('input').forEach((input,i)=>lines[i]=input.checked);
      d.close(); showSplit();
    };
  }
  function showSplit(){
    stop();split=true;
    stage.innerHTML=comparison({left:dates[left],right:dates[right]})+`<div class="geo-box"><svg class="edges" viewBox="0 0 1020 640"></svg></div>`;
    wireComparison(stage);paint();layerContent();
  }
  function load(i){
    if (!cache.has(i)){
      const img=new Image();
      img.src=urls[i];
      const ready=img.decode().then(()=>img).catch(()=>{cache.delete(i);return null});
      cache.set(i,ready);
    }
    return cache.get(i);
  }
  function stop(){
    revision++;
    playing=false;
    clearTimeout(timer);
    paint();
  }
  async function frame(i){
    const token=++revision;
    const image=await load(i);
    if(token!==revision)return;
    if(!image){
      stop();
      $('#readout').textContent='Image unavailable. Choose another date or retry.';
      return;
    }
    if(split || !$('.still')){
      stage.innerHTML=seasonal?`<div class="season-image"><div class="still"></div><div class="vectors"></div></div>`:
        `<div class="geo-box"><div class="still"></div><svg class="edges" viewBox="0 0 1020 640"></svg></div><div class="date-single"></div>`;
    }
    split=false;index=i;
    image.alt='Aletsch Glacier · '+dates[i]+(seasonal?' 2023':'');
    $('.still').replaceChildren(image);
    if(!seasonal) $('.date-single').textContent='Flight · '+dates[i];
    paint();layerContent();
    if(playing){
      timer=setTimeout(()=>i===last?stop():frame(i+1),seasonal?1400:1550);
    }
  }
  function choose(i){stop();frame(i)}
  $('.play').onclick=()=>{
    if(playing){stop();return}
    playing=true;paint();
    // Explicit play is the only trigger for fetching frames beyond the visible date.
    const first=split||index===last||!$('.still')?0:index+1;
    frame(first);
    for(let i=first+1;i<=last;i++) load(i);
  };
  dock.querySelectorAll('[data-frame]').forEach(b=>b.onclick=()=>choose(+b.dataset.frame));
  $('#layers').onclick=()=>{
    if(seasonal){flow=!flow;paint();if($('.vectors'))layerContent()}
    else {stop();layerDialog()}
  };
  if(!seasonal){
    $('.swipe').onclick=()=>{
      if(split&&!playing)choose(right);
      else showSplit();
    };
    showSplit();
  }
  else {paint();frame(0)}
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&playing)stop()});
  window.addEventListener('pagehide',stop);
}

async function futureView(){
  const {scenarios}=await import('./scenarios.js');
  field.innerHTML=`<div class="future-title"><div><div class="eyebrow">Aletsch Glacier · GLAMOS / GloGEM</div><h1>Two futures for the ice</h1></div>
    <button class="tool science">${icon('info')} Why ice shrinks</button></div>
    <div class="maps"></div><div class="credits"><span class="legend">2023 measured edge<span>Projected ice</span></span>${sourceButton}</div>`;
  dock.innerHTML=`<b>Projection year</b><div class="years">${[2050,2080,2100].map(y=>`<button class="tool">${y}</button>`).join('')}</div><span class="model">GLAMOS · GloGEM</span>`;
  function paint(year){
    $('.maps').innerHTML=scenarios[year].map(({area,shape},i)=>`
      <figure class="map model-${i}">
        <figcaption>${i?'High':'Low'} emissions · SSP${i?'5-8.5':'1-2.6'}<b>${area<1?area.toFixed(3):area.toFixed(1)} km² <small>in ${year}</small></b></figcaption>
        <div class="terrain"><img src="${media('relief')}" alt="Swiss topographic relief © swisstopo">
        <svg viewBox="0 0 1300 1170" aria-label="Projected ice extent in ${year}" role="img">
          <path class="projected" d="${shape}" fill-rule="evenodd"/>
          <path class="observed" d="${scenarios.observed}"/></svg></div>
      </figure>`).join('');
    for(const b of dock.querySelectorAll('button'))b.setAttribute('aria-pressed',+b.textContent===year);
  }
  dock.querySelectorAll('button').forEach(b=>b.onclick=()=>paint(+b.textContent));
  $('.science').onclick=()=>dialog('Why does the glacier shrink?',`<h3>What comes in</h3><p>Snow that survives the summer builds up and compacts into ice. Warming shifts some snowfall to rain, especially low on the glacier.</p><h3>What goes out</h3><p>Warmer summers melt more snow and ice. When losses exceed the snow that lasts, the glacier thins. Ice can still flow downhill while its front retreats uphill.</p><h3>Reading the maps</h3><p>Both maps show the same valley at the same scale. The dashed line follows the 2023 survey. Colour shows where the model projects ice under two greenhouse gas pathways. Even with lower emissions the glacier takes time to adjust. The difference between pathways is not a confidence interval.</p>`);
  paint(2080);
}
