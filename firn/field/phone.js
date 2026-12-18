import {comparison,wireComparison,root} from './common.js';

const loader=document.getElementById('scene-loading');
if(loader && !loader.hidden){
  const host=document.createElement('aside');
  host.style.cssText='position:fixed;inset:0;z-index:9999;background:#102532;color:white';
  const shadow=host.attachShadow({mode:'open'});
  shadow.innerHTML=`<link rel="stylesheet" href="${root}field/field.css">
    <div class="phone-preview">${comparison()}
    <div class="wait">Aletsch · Opening 3D… <button class="tool">Show atlas now</button></div>
    <small>SWISSIMAGE © swisstopo</small></div>`;
  wireComparison(shadow);
  document.body.append(host);
  function done(){watch.disconnect();host.remove();clearTimeout(timeout)}
  const watch=new MutationObserver(()=>{if(loader.hidden)done()});
  watch.observe(loader,{attributes:true,attributeFilter:['hidden']});
  const timeout=setTimeout(done,14000);
  shadow.querySelector('button').onclick=done;
}
