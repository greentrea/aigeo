import {observations as obs} from './observations.js';

export const root = new URL('../', import.meta.url).href;
export const media = name => root + 'field/media/' + name + '.webp';
export const globe = root + '?atlas=1#mode=globe&catalogue=all';
export const aletsch = root + '?atlas=1#glacier=360&year=2023&imagerySource=swiss';
export const $ = (selector, parent=document) => parent.querySelector(selector);
export const link = (href,label) => `<a href="${href}" target="_blank" rel="noopener">${label} ↗</a>`;

const paths = {
 mountain:'M1 20 10 4l4 7 3-5 6 14ZM6 11l4 4 4-4 3 5 3-3M10 4v11l-4 5m4-5 5 5',
 retreat:'M3 6h18M3 12h13M3 18h8m5-3-3 3 3 3',
 flow:'M2 6c6 0 6 4 12 4h7m-3-3 3 3-3 3M2 11c6 0 6 4 12 4M2 16c6 0 6 4 12 4h7',
 future:'M3 19h5c5 0 3-13 9-13h4m-4-4 4 4-4 4M9 18c3-2 5-3 12-3m-4-4 4 4-4 4',
 globe:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M2 12h20M12 2q-9 10 0 20 9-10 0-20Z',
 steps:'M5 14C4 11 3 5 7 5s4 5 3 9Zm1 3h4v1a2 2 0 1 1-4 0Zm8-6c-1-3-1-9 3-9s3 6 2 9Zm0 3h4v1a2 2 0 0 1-4 0Z',
 layers:'M2 7l10-5 10 5-10 5Zm0 5 10 5 10-5M2 17l10 5 10-5',
 cube:'M2 7 12 2 22 7v10l-10 5-10-5Zm0 0 10 5 10-5M12 12v10',
 info:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M12 11v6m0-10v.6',
 split:'M4 5h4M4 5v14h4m8 0h4V5h-4M12 2v20',
 drag:'M8 7l-5 5 5 5m8-10 5 5-5 5',
 play:'M6 4l13 8-13 8Z', pause:'M7 5h3v14H7zm7 0h3v14h-3z',
 arrow:'M3 12h18m-7-7 7 7-7 7', back:'M21 12H3m7-7-7 7 7 7',
 close:'M5 5l14 14M5 19 19 5', check:'M3 12l6 6L21 6',
 people:'M12 21v-3a5 5 0 0 0-10 0v3m20 0v-3a5 5 0 0 0-8-4M11 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0m3-3a4 4 0 1 1 0 6',
 undo:'M3 11l5-5m-5 5 5 5m-5-5h12a5 5 0 0 1 0 10H9',
 bus:'M4 17V6c0-4 16-4 16 0v11q0 2-2 2H6q-2 0-2-2Zm0-5h16M4 7h16M7 15h1m8 0h1M7 19v2m10-2v2',
 food:'M4 3v6c0 4 6 4 6 0V3M7 3v18m11 0V3q-5 5-4 11h4',
 heat:'M2 11 12 2l10 9M5 9v12h14V9m-9 8v-4m4 4v-4',
 photo:'M3 7h4l2-3h6l2 3h4v13H3zm13 6a4 4 0 1 1-8 0 4 4 0 0 1 8 0'
};
export const icon = name => `<svg aria-hidden="true" viewBox="0 0 24 24" fill="${['play','pause'].includes(name)?'currentColor':'none'}" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
export function header(tabs=''){
  return `<header class="mast">
    <a class="wordmark" href="${root}" aria-label="FIRN Glacier Viewer home">${icon('mountain')}<b>FIRN</b><span>WGMS<br>Glacier Viewer</span></a>
    ${tabs || `<a href="${root}footprints/" class="game-name">${icon('steps')} Footprints &amp; Ice</a>`}
    <nav class="links" aria-label="Explore FIRN">${tabs ? `<a href="${globe}">${icon('globe')} <span>Globe</span></a><a class="feature" href="${root}footprints/">${icon('steps')} Footprints &amp; Ice</a>` : `<a href="${root}">${icon('back')} Glacier<span> viewer</span></a>`}</nav>
  </header>`;
}
export function dialog(title,contents){
  const d=document.createElement('dialog');
  d.setAttribute('aria-labelledby','modal-title');
  d.innerHTML=`<div class="dialog-head"><h2 id="modal-title">${title}</h2><button aria-label="Close">${icon('close')}</button></div><div class="notes">${contents}</div>`;
  document.body.append(d);
  $('button',d).onclick=()=>d.close();
  d.onclick=e=>{if(e.target===d)d.close()};
  d.onclose=()=>d.remove();
  d.showModal();
  return d;
}

export function comparison({left=1950,right=2023,position=48}={}){
  return `<div class="compare" style="--split:${position}%">
    <div class="photo-box"><img src="${media(right)}" alt="Aletsch Glacier, SWISSIMAGE flight in ${right}"></div>
    <div class="photo-box older"><img src="${media(left)}" alt="Aletsch Glacier, SWISSIMAGE flight in ${left}"></div>
    <div class="rule"><div class="grip">${icon('drag')}</div></div>
    <div class="date-pair"><span>${icon('photo')}${left}</span><span>${icon('photo')}${right}</span></div>
    <input type="range" min="0" max="100" value="${position}" aria-label="Swipe between ${left} and ${right}" aria-valuetext="${position}% of the ${left} image">
  </div>`;
}
export function wireComparison(parent=document){
  const slider=$('.compare input',parent);
  const year=$('.date-pair span',parent).textContent;
  slider.oninput=()=>{
    slider.parentElement.style.setProperty('--split',slider.value+'%');
    const pair=$('.date-pair',slider.parentElement);
    pair.firstElementChild.style.visibility=slider.value<24?'hidden':'';
    pair.lastElementChild.style.visibility=slider.value>76?'hidden':'';
    slider.setAttribute('aria-valuetext',slider.value+'% of the '+year+' image');
  };
}

export const imageryNotes = `<h3>Aletsch Glacier · WGMS 360 · SGI B36-26</h3>
  <p>© swisstopo · ${link('https://www.swisstopo.admin.ch/en/timetravel-aerial-images','SWISSIMAGE time journey')}. Flight years were checked against ${link('https://api3.geo.admin.ch/rest/services/api/MapServer/identify?geometry=2646150,1139950&geometryType=esriGeometryPoint&sr=2056&layers=all:ch.swisstopo.swissimage-product.metadata&tolerance=0&mapExtent=2645150,1138950,2647150,1140950&imageDisplay=1000,1000,96&returnGeometry=false','flight metadata')} at 12 locations. Orthophotos use one fixed Swiss LV95 grid. Historical alignment, snow and shadows can vary.</p>
  <p>${link('https://doi.org/10.5904/wgms-fog-2026-02-10','WGMS Fluctuations of Glaciers, 2026-02-10')} · ${link('https://doi.org/10.18750/lengthchange.2025.r2025','GLAMOS length change, 2025')}. Net front retreat of about 2.28 km sums 72 survey intervals from 1950 through 10 August 2023, counting overlapping reports once. Survey years and flight years are independent. Early survey dates have year precision.</p>`;

export function showSources(){
  dialog('Data & sources',imageryNotes+`
    <h3>Glacier margins</h3><p>Swiss Glacier Inventories ${link('https://doi.glamos.ch/data/inventory/inventory_sgi1973_r1976.html','1973 (1976 release)')} and ${link('https://doi.glamos.ch/data/inventory/inventory_sgi2023_r2026.html','2023 (2026 release)')} · GLAMOS, CC BY 4.0. Edges simplified for display.</p>
    <h3>Summer to autumn · 2023</h3>
    <p>Contains modified Copernicus Sentinel data (2023). Eleven individual Sentinel-2 L2A true-colour scenes at 10 m, tile 32TMS, selected for visibility over the glacier. Cloud and snow remain in some scenes. Frames advance at equal time on screen. Calendar gaps vary.</p>
    <details><summary>Acquisition times in UTC &amp; source scenes</summary>
    ${obs.acquisitions.map(a=>`<p>${link('https://earth-search.aws.element84.com/v1/collections/sentinel-2-l2a/items/'+a.id,a.id)}<br>${a.time.slice(0,19).replace('T',' ')} UTC</p>`).join('')}</details>
    <p>${link('https://stac.itslive.cloud/collections/velocity-mosaics/items/RGI11A_ANNUAL_2023','NASA MEaSUREs ITS_LIVE v2.1')}, European Alps, 2023 annual 120 m grid. Selected cells inside the 2023 inventory with speed over 20 m/year and reported error below one third of speed. Arrows follow the measured velocity components. Labels give rounded surface speeds. These annual averages cannot resolve daily motion.</p>
    <h3>Projected ice</h3><p>${link('https://doi.glamos.ch/scenarios/','GLAMOS Beyond Ice')} · VAW, ETH Zurich, Matthias Huss and David Clara · ${link('https://doi.org/10.3389/feart.2015.00054','GloGEM model')}. Snapshot 25 November 2026, CC BY 4.0. Projected area values come directly from the model series. Map polygons are generalised. The two pathways illustrate emissions choices. The archive gives no uncertainty interval for these values. Relief © swisstopo, swissALTI3D.</p>`);
}
