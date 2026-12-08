import {fetchData} from './data';
export const WAYBACK_CONFIG='https://s3-us-west-2.amazonaws.com/config.maptiles.arcgis.com/waybackconfig.json';
export const WAYBACK_INFO='https://livingatlas.arcgis.com/wayback/';
export interface WaybackRelease {releaseNum:number;date:string;year:number;itemID:string;itemURL:string;metadataLayerUrl:string;layerIdentifier:string}
export function normaliseWayback(config:any):WaybackRelease[]{
 const out:WaybackRelease[]=[];
 for(const [id,r] of Object.entries(config||{}) as [string,any][]){
  const date=String(r.itemTitle||'').match(/\b(\d{4}-\d{2}-\d{2})\b/)?.[1],n=Number(id);
  if(!date||!Number.isSafeInteger(n)||n<=0)continue;const stamp=new Date(date+'T00:00:00Z');if(!Number.isFinite(stamp.getTime())||stamp.toISOString().slice(0,10)!==date)continue;
  try{const tile=new URL(r.itemURL),meta=new URL(r.metadataLayerUrl);if(tile.protocol!=='https:'||!/^wayback(?:-[ab])?\.maptiles\.arcgis\.com$/.test(tile.hostname)||meta.protocol!=='https:'||meta.hostname!=='metadata.maptiles.arcgis.com')continue;}catch{continue;}
  out.push({releaseNum:n,date,year:Number(date.slice(0,4)),itemID:r.itemID,itemURL:r.itemURL,metadataLayerUrl:r.metadataLayerUrl,layerIdentifier:r.layerIdentifier});
 }
 return out.sort((a,b)=>a.date.localeCompare(b.date)||a.releaseNum-b.releaseNum);
}
/** A year means the basemap at that calendar year's end. Before the archive, label the oldest explicitly. */
export function selectWayback(releases:WaybackRelease[],year:number,releaseNum:number|null=null):WaybackRelease|null{
 const pinned=releases.find(r=>r.releaseNum===releaseNum);if(pinned)return pinned;
 const before=releases.filter(r=>r.year<=year);return before.at(-1)||releases[0]||null;
}
export function waybackMetadataUrl(release:WaybackRelease,lon:number,lat:number,level:number){
 const sublayer=23-Math.max(10,Math.min(23,Math.floor(level)));
 const p=new URLSearchParams({f:'json',where:'1=1',geometry:JSON.stringify({x:lon,y:lat,spatialReference:{wkid:4326}}),geometryType:'esriGeometryPoint',inSR:'4326',spatialRel:'esriSpatialRelIntersects',outFields:'*',returnGeometry:'false'});
 return `${release.metadataLayerUrl}/${sublayer}/query?${p}`;
}
export function waybackTileUrl(release:WaybackRelease,level:number,row:number,col:number){return release.itemURL.replace('{level}',String(level)).replace('{row}',String(row)).replace('{col}',String(col));}
export class WaybackCatalogue{
 private pending:Promise<WaybackRelease[]>|null=null;fallback=false;retrievedAt:string|null=null;
 constructor(private loader:(url:string)=>Promise<any>=fetchData){}
 async releases(){if(!this.pending)this.pending=this.loader(WAYBACK_CONFIG).then(d=>{const r=normaliseWayback(d);if(!r.length)throw Error('Empty Wayback release catalogue');this.retrievedAt=new Date().toISOString();return r;}).catch(async()=>{const d=await this.loader('/data/wayback-releases.json');this.fallback=true;this.retrievedAt=d.retrievedAt;const r=normaliseWayback(d.config);if(!r.length)throw Error('Wayback catalogue unavailable');return r;}).catch(e=>{this.pending=null;throw e;});return this.pending;}
 reset(){this.pending=null;this.fallback=false;}
}
