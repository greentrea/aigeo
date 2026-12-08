import {zipSync,strToU8} from 'fflate';
export interface ExportLayer {id:string;name:string;kind:'xyz'|'feature'|'geojson'|'elevation'|'image';url?:string;tiles?:string;visible:boolean;opacity:number;credit:string;maxZoom?:number;geojson?:any;renderer?:any}
export interface SceneSnapshot {name:string;url:string;year:number;camera:any;center:[number,number];zoom:number;bearing:number;pitch:number;bounds:[number,number,number,number];layers:ExportLayer[];notes:string[]}
export function serviceUrl(input:string){const url=new URL(input);if(!['http:','https:'].includes(url.protocol))throw Error('The layer has no portable service URL.');url.username='';url.password='';for(const key of [...url.searchParams.keys()])if(/token|api.?key|secret|signature|^sig$|credential/i.test(key))url.searchParams.delete(key);return url.href.replace(/%7B/gi,'{').replace(/%7D/gi,'}');}
const xyz=(url:string)=>url.replaceAll('{level}','{z}').replaceAll('{col}','{x}').replaceAll('{row}','{y}');
const xml=(value:unknown)=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]!));
const empty=()=>({type:'FeatureCollection',features:[]});
export function geographicPosition(position:number[],wkid=4326){if(wkid===3857||wkid===102100||wkid===102113)return[position[0]/20037508.342789244*180,Math.atan(Math.sinh(position[1]/6378137))*180/Math.PI,...position.slice(2)];return position;}
export function graphicsGeoJSON(graphics:any[]){return{type:'FeatureCollection',features:graphics.flatMap((graphic,index)=>{
 const g=graphic.geometry;if(!g||g.type==='mesh')return[];const point=(p:number[])=>geographicPosition(p,g.spatialReference?.wkid??4326);
 const geometry=g.type==='point'?{type:'Point',coordinates:point([g.x,g.y])}:g.type==='polygon'?{type:'Polygon',coordinates:g.rings.map((ring:number[][])=>ring.map(point))}:g.type==='polyline'?{type:'MultiLineString',coordinates:g.paths.map((line:number[][])=>line.map(point))}:g.type==='multipoint'?{type:'MultiPoint',coordinates:g.points.map(point)}:null;
 return geometry?[{type:'Feature',id:index,properties:{...graphic.attributes},geometry}]:[];
})};}
export function geoLibreProject(snapshot:SceneSnapshot){
 const style={fillColor:'#66a18e',fillOpacity:.15,strokeColor:'#aad7c4',strokeWidth:1.5,strokeOpacity:1,circleColor:'#c16d4b',circleRadius:4,minZoom:0,maxZoom:24};
 const layers=snapshot.layers.filter(layer=>!['elevation','image'].includes(layer.kind)).map(layer=>({id:layer.id,name:layer.name,visible:layer.visible,opacity:layer.opacity,style:{...style},
  type:layer.kind==='xyz'?'xyz':'geojson',
  source:layer.kind==='xyz'?{type:'raster',tiles:[xyz(layer.tiles!)],url:xyz(layer.tiles!),tileSize:256,maxzoom:layer.maxZoom??19,attribution:layer.credit}:layer.kind==='feature'?{type:'geojson',arcgisQueryUrl:layer.url!.replace(/\/$/,'')+'/query',attribution:layer.credit}:{type:'geojson'},
  ...(layer.kind==='xyz'?{}:{geojson:layer.geojson||empty()}),
  metadata:{sourceUrl:layer.url,attribution:layer.credit,...(layer.kind==='feature'?{sourceKind:'arcgis-feature-query',viewportLoading:true}:{})}})).reverse();
 return{version:'0.2.0',name:snapshot.name,mapView:{center:snapshot.center,zoom:snapshot.zoom,bearing:snapshot.bearing,pitch:Math.min(85,snapshot.pitch),bbox:snapshot.bounds},basemapStyleUrl:'',basemapVisible:false,basemapOpacity:1,primaryRenderer:'maplibre',layers,styles:Object.fromEntries(layers.map(layer=>[layer.id,layer.style])),preferences:{map:{terrainEnabled:true}},metadata:{source:snapshot.url,comparisonYear:snapshot.year,camera:snapshot.camera,services:snapshot.layers.map(({geojson,renderer,...layer})=>layer),notes:snapshot.notes}};
}
const mercator=(lon:number,lat:number)=>[lon*20037508.342789244/180,Math.log(Math.tan(Math.PI/4+Math.max(-85,Math.min(85,lat))*Math.PI/360))*6378137];
const crs='<spatialrefsys><proj4>+proj=merc +a=6378137 +b=6378137 +lat_ts=0 +lon_0=0 +x_0=0 +y_0=0 +k=1 +units=m +nadgrids=@null +wktext +no_defs</proj4><srsid>3857</srsid><srid>3857</srid><authid>EPSG:3857</authid><description>WGS 84 / Pseudo-Mercator</description><projectionacronym>merc</projectionacronym><ellipsoidacronym>EPSG:7030</ellipsoidacronym><geographicflag>false</geographicflag></spatialrefsys>';
export function qgisProject(snapshot:SceneSnapshot){
 const files:Record<string,Uint8Array>={},layers=snapshot.layers.filter(layer=>!['elevation','image'].includes(layer.kind));
 const tree=layers.slice().reverse().map(layer=>`<layer-tree-layer id="${xml(layer.id)}" name="${xml(layer.name)}" checked="${layer.visible?'Qt::Checked':'Qt::Unchecked'}"/>`).join('');
 const mapLayers=layers.map(layer=>{
  let provider='ogr',source='',raster=layer.kind==='xyz';
  if(raster){provider='wms';source=new URLSearchParams({type:'xyz',url:xyz(layer.tiles!),zmin:'0',zmax:String(layer.maxZoom??19),crs:'EPSG:3857'}).toString();}
  else if(layer.kind==='feature'){provider='arcgisfeatureserver';source=`url='${layer.url}' crs='EPSG:4326'`;}
  else{source=`./${layer.id}.geojson`;files[layer.id+'.geojson']=strToU8(JSON.stringify(layer.geojson));}
  const geometry=layer.geojson?.features?.[0]?.geometry?.type||'Point',polygon=geometry.includes('Polygon'),line=geometry.includes('Line');
  const renderer=raster?`<pipe><rasterrenderer type="singlebandcolordata" band="1" opacity="${layer.opacity}" alphaBand="-1"/></pipe>`:`<renderer-v2 type="singleSymbol"><symbols><symbol name="0" alpha="${layer.opacity}" type="${polygon?'fill':line?'line':'marker'}"><layer class="${polygon?'SimpleFill':line?'SimpleLine':'SimpleMarker'}" enabled="1"><Option type="Map"><Option name="color" type="QString" value="${polygon?'102,161,142,38':line?'170,215,196,255':'193,109,75,255'}"/><Option name="outline_color" type="QString" value="170,215,196,255"/><Option name="name" type="QString" value="circle"/><Option name="size" type="QString" value="2"/></Option></layer></symbol></symbols></renderer-v2>`;
  return`<maplayer type="${raster?'raster':'vector'}" hasScaleBasedVisibilityFlag="0"><id>${xml(layer.id)}</id><layername>${xml(layer.name)}</layername><datasource>${xml(source)}</datasource><provider>${provider}</provider><layerOpacity>${layer.opacity}</layerOpacity><attribution href="${xml(layer.url||snapshot.url)}">${xml(layer.credit)}</attribution>${renderer}</maplayer>`;
 }).join('');
 const [xmin,ymin]=mercator(snapshot.bounds[0],snapshot.bounds[1]),[xmax,ymax]=mercator(snapshot.bounds[2],snapshot.bounds[3]);
 const qgs=`<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE qgis PUBLIC 'http://mrcc.com/qgis.dtd' 'SYSTEM'><qgis version="3.40.0" projectname="${xml(snapshot.name)}"><title>${xml(snapshot.name)}</title><projectCrs>${crs}</projectCrs><layer-tree-group name="" checked="Qt::Checked">${tree}</layer-tree-group><mapcanvas><units>meters</units><extent><xmin>${xmin}</xmin><ymin>${ymin}</ymin><xmax>${xmax}</xmax><ymax>${ymax}</ymax></extent><rotation>0</rotation><destinationsrs>${crs}</destinationsrs></mapcanvas><projectlayers>${mapLayers}</projectlayers><layerorder>${layers.slice().reverse().map(layer=>`<layer id="${xml(layer.id)}"/>`).join('')}</layerorder><properties><SpatialRefSys><ProjectionsEnabled type="int">1</ProjectionsEnabled></SpatialRefSys><Paths><Absolute type="bool">false</Absolute></Paths></properties><ProjectViewSettings UseProjectScales="0" rotation="0"><Scales/><DefaultViewExtent xmin="${xmin}" ymin="${ymin}" xmax="${xmax}" ymax="${ymax}">${crs}</DefaultViewExtent></ProjectViewSettings></qgis>`;
 files['FIRN.qgs']=strToU8(qgs);files['sources.json']=strToU8(JSON.stringify(snapshot,null,2));
 files['README.txt']=strToU8(`Extract this ZIP, then open FIRN.qgs in QGIS.\n\n${snapshot.name}\n${snapshot.url}\n\nThe project contains live imagery/monitoring services and dated vector snapshots. Its 2D extent matches the scene. The original 3D camera and elevation service are recorded in sources.json.\n${snapshot.notes.join('\n')}\n\n${snapshot.layers.map(layer=>layer.name+': '+layer.credit).join('\n')}`);
 return{qgs,files,zip:()=>zipSync(files,{level:6})};
}
export function downloadBlob(name:string,blob:Blob){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);}
