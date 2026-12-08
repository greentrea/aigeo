import {SwissTimeMatcher,SwissImageMatch} from './swiss-time';
import {WaybackCatalogue,WaybackRelease,WAYBACK_INFO,selectWayback} from './wayback';
import type {ImagerySource} from './imagery-frames';
export interface ImageryEpoch {date:string;year:number;releaseNum?:number}
export interface ViewImagery {product:'swiss'|'wayback';epochs:ImageryEpoch[];basis:'flight'|'mosaic'|'release';sourceUrl:string;match:SwissImageMatch|null;release:WaybackRelease|null;warning:string|null;lon:number;lat:number;level:number;targetYear:number}
/** Only a cheap Swiss coverage prefilter. Actual returned source footprints decide availability. */
export function possibleSwissCoverage(lon:number,lat:number,level:number){return level>=6&&lon>=5.8&&lon<=10.7&&lat>=45.7&&lat<=47.9;}
export class ImageryNavigation{
 state:ViewImagery|null=null;loading=false;error:string|null=null;
 private ticket=0;private key='';private pending:Promise<ViewImagery|null>|null=null;
 constructor(private swiss=new SwissTimeMatcher(),private wayback=new WaybackCatalogue()){}
 private requestKey(lon:number,lat:number,level:number,year:number,pinned:number|null){return[lon.toFixed(5),lat.toFixed(5),Math.floor(level),year,pinned].join('/');}
 isCurrent(lon:number,lat:number,level:number,year:number,pinned:number|null=null){return !!this.pending&&this.key===this.requestKey(lon,lat,level,year,pinned);}
 async load(lon:number,lat:number,level:number,year:number,pinned:number|null=null):Promise<ViewImagery|null>{
  const key=this.requestKey(lon,lat,level,year,pinned);
  if(key===this.key&&this.pending)return this.pending;
  const ticket=++this.ticket;this.key=key;this.loading=true;this.error=null;
  this.pending=(async()=>{
   let result:ViewImagery|null=null;
   if(possibleSwissCoverage(lon,lat,level)){
    const history=await this.swiss.history(lon,lat).catch(()=>null);
    if(history&&(history.basis==='flight'||history.warning)){
     const match=await this.swiss.match(lon,lat,year);
     result={product:'swiss',epochs:history.years.map(y=>({date:String(y),year:y})),basis:history.basis,sourceUrl:history.sourceUrl,match,release:null,warning:history.warning||(history.limited?'Source result limit reached; availability may be partial.':null),lon,lat,level,targetYear:year};
    }
   }
   if(!result){const releases=await this.wayback.releases(),release=selectWayback(releases,year,pinned);result={product:'wayback',epochs:releases.map(r=>({date:r.date,year:r.year,releaseNum:r.releaseNum})),basis:'release',sourceUrl:WAYBACK_INFO,match:null,release,warning:this.wayback.fallback?`Bundled release catalogue (${this.wayback.retrievedAt?.slice(0,10)}); live catalogue lookup unavailable.`:null,lon,lat,level,targetYear:year};}
   if(ticket===this.ticket)this.state=result;return ticket===this.ticket?result:null;
  })().catch(e=>{if(ticket===this.ticket){this.error=e.message||String(e);this.key='';this.pending=null;}return null;}).finally(()=>{if(ticket===this.ticket)this.loading=false;});
  return this.pending;
 }
 reset(swiss=new SwissTimeMatcher()){++this.ticket;this.swiss=swiss;this.wayback.reset();this.key='';this.pending=null;this.state=null;this.loading=false;}
 /** Resolve dates without changing the displayed date or the navigation ticket. */
 async sources(epochs:ImageryEpoch[]=this.state?.epochs||[]):Promise<ImagerySource[]>{
  const state=this.state;if(!state)return [];
  if(state.product==='swiss')return Promise.all(epochs.map(async epoch=>{
   const match=await this.swiss.match(state.lon,state.lat,epoch.year),year=match.mosaicYear;
   return{key:'swiss/'+year,urlTemplate:`https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissimage-product/default/${year}/3857/{level}/{col}/{row}.jpeg`,title:`SWISSIMAGE · mosaic ${year}`,year:epoch.year,copyright:'© swisstopo'};
  }));
  const releases=await this.wayback.releases();
  return epochs.flatMap(epoch=>{const release=selectWayback(releases,epoch.year,epoch.releaseNum??null);return release?[{key:'wayback/'+release.releaseNum,urlTemplate:release.itemURL,title:`World Imagery Wayback · release ${release.date}`,year:epoch.year,copyright:'Esri, Maxar, Earthstar Geographics and the GIS User Community'}]:[];});
 }
}
