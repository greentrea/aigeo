import {SwissTimeMatcher,SwissImageMatch} from './swiss-time';
import {WaybackCatalogue,WaybackRelease,WAYBACK_INFO,selectWayback} from './wayback';
import type {ImagerySource} from './imagery-frames';
import {SentinelCatalogue,sentinelSource,SENTINEL_INFO} from './sentinel';
export type ImageryProvider='auto'|'swiss'|'wayback'|'sentinel';
export interface ImageryEpoch {date:string;year:number;releaseNum?:number}
export interface ViewImagery {product:'swiss'|'wayback'|'sentinel';epochs:ImageryEpoch[];basis:'flight'|'mosaic'|'release';sourceUrl:string;match:SwissImageMatch|null;release:WaybackRelease|null;source?:ImagerySource;warning:string|null;lon:number;lat:number;level:number;targetYear:number}
/** Only a cheap Swiss coverage prefilter. Actual returned source footprints decide availability. */
export function possibleSwissCoverage(lon:number,lat:number,level:number){return level>=6&&lon>=5.8&&lon<=10.7&&lat>=45.7&&lat<=47.9;}
export class ImageryNavigation{
 state:ViewImagery|null=null;loading=false;error:string|null=null;
 provider:ImageryProvider='auto';
 private ticket=0;private key='';private pending:Promise<ViewImagery|null>|null=null;
 constructor(private swiss=new SwissTimeMatcher(),private wayback=new WaybackCatalogue(),private sentinel=new SentinelCatalogue()){}
 private requestKey(lon:number,lat:number,level:number,year:number,pinned:number|null){return[this.provider,lon.toFixed(5),lat.toFixed(5),Math.floor(level),year,pinned].join('/');}
 choose(provider:ImageryProvider){if(this.provider===provider)return;this.provider=provider;++this.ticket;this.key='';this.pending=null;this.state=null;this.loading=false;this.error=null;}
 isCurrent(lon:number,lat:number,level:number,year:number,pinned:number|null=null){return !!this.pending&&this.key===this.requestKey(lon,lat,level,year,pinned);}
 async load(lon:number,lat:number,level:number,year:number,pinned:number|null=null):Promise<ViewImagery|null>{
  const key=this.requestKey(lon,lat,level,year,pinned);
  if(key===this.key&&this.pending)return this.pending;
  const ticket=++this.ticket;this.key=key;this.loading=true;this.error=null;
  this.pending=(async()=>{
   let result:ViewImagery|null=null;
   if(this.provider==='sentinel'){
    const years=await this.sentinel.years(),selected=years.filter(y=>y<=year).at(-1)??years[0];
    result={product:'sentinel',epochs:years.map(y=>({date:String(y),year:y})),basis:'mosaic',sourceUrl:SENTINEL_INFO,match:null,release:null,source:sentinelSource(selected),warning:`Annual cloudless composites · 10 m · CC BY-NC-SA 4.0${year<years[0]?' · showing earliest available mosaic':''}${this.sentinel.fallback?' · bundled catalogue':''}`,lon,lat,level,targetYear:year};
   }
   if(this.provider==='swiss'&&!possibleSwissCoverage(lon,lat,Math.max(6,level)))throw Error('SWISSIMAGE covers Switzerland. Move to a Swiss glacier or choose another source.');
   if((this.provider==='auto'&&possibleSwissCoverage(lon,lat,level))||this.provider==='swiss'){
    const history=await this.swiss.history(lon,lat).catch(()=>null);
    if(history&&(history.basis==='flight'||history.warning)){
     const match=await this.swiss.match(lon,lat,year);
     result={product:'swiss',epochs:history.years.map(y=>({date:String(y),year:y})),basis:history.basis,sourceUrl:history.sourceUrl,match,release:null,warning:history.warning||(history.limited?'Source result limit reached; availability may be partial.':null),lon,lat,level,targetYear:year};
    }
   }
   if(!result&&this.provider==='swiss')throw Error('SWISSIMAGE dates could not be verified here. Choose another source or retry.');
   if(!result){const releases=await this.wayback.releases(),release=selectWayback(releases,year,pinned);result={product:'wayback',epochs:releases.map(r=>({date:r.date,year:r.year,releaseNum:r.releaseNum})),basis:'release',sourceUrl:WAYBACK_INFO,match:null,release,warning:this.wayback.fallback?`Bundled release catalogue (${this.wayback.retrievedAt?.slice(0,10)}); live catalogue lookup unavailable.`:null,lon,lat,level,targetYear:year};}
   if(ticket===this.ticket)this.state=result;return ticket===this.ticket?result:null;
  })().catch(e=>{if(ticket===this.ticket){this.error=e.message||String(e);this.key='';this.pending=null;}return null;}).finally(()=>{if(ticket===this.ticket)this.loading=false;});
  return this.pending;
 }
 reset(swiss=new SwissTimeMatcher()){++this.ticket;this.swiss=swiss;this.wayback.reset();this.sentinel.reset();this.key='';this.pending=null;this.state=null;this.loading=false;}
 /** Resolve dates without changing the displayed date or the navigation ticket. */
 async sources(epochs:ImageryEpoch[]=this.state?.epochs||[]):Promise<ImagerySource[]>{
  const state=this.state;if(!state)return [];
  if(state.product==='sentinel')return epochs.map(epoch=>sentinelSource(epoch.year));
  if(state.product==='swiss')return Promise.all(epochs.map(async epoch=>{
   const match=await this.swiss.match(state.lon,state.lat,epoch.year),year=match.mosaicYear;
   return{key:'swiss/'+year,urlTemplate:`https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissimage-product/default/${year}/3857/{level}/{col}/{row}.jpeg`,title:`SWISSIMAGE · mosaic ${year}`,year:epoch.year,copyright:'© swisstopo'};
  }));
  const releases=await this.wayback.releases();
  return epochs.flatMap(epoch=>{const release=selectWayback(releases,epoch.year,epoch.releaseNum??null);return release?[{key:'wayback/'+release.releaseNum,urlTemplate:release.itemURL,title:`World Imagery Wayback · release ${release.date}`,year:epoch.year,copyright:'Esri, Maxar, Earthstar Geographics and the GIS User Community'}]:[];});
 }
}
