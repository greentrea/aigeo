import type {River} from './hydrology';
export const RIVER_SERVICE_URL='https://services3.arcgis.com/oPre3pOfRfefL8y0/arcgis/rest/services/Hydrology_Switzerland/FeatureServer';
export type ServiceFields={id:string;next:string|null;area:string|null;discharge:string|null;velocity:string|null;name:string|null;length:string|null;order:string|null;network:string|null};
export type ServiceState={status:'checking'|'protected'|'connected'|'error';message:string;layerUrl?:string;layerName?:string;fields?:ServiceFields;velocityCount?:number;directionKnown?:boolean;limited?:boolean};
export class ServiceAccessError extends Error {protectedService=true;}
const canonical=(v:string)=>v.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
export function discoverFields(fields:Array<{name:string;alias?:string;type?:string}>):ServiceFields{
 const find=(names:string[])=>fields.find(f=>names.map(canonical).includes(canonical(f.name)))?.name??null;
 // Only explicit units/known schema are accepted for dimensional quantities.
 // Discharge and velocity are never interchangeable and v is never inferred from Q.
 const velocity=find(['velocity_ms','velocity_m_s','flow_velocity_ms','flow_velocity_m_s','v_ms','v_m_s','fliessgeschwindigkeit_ms'])??fields.find(f=>/m\s*\/\s*s(?:\W|$)/i.test(f.alias??'')&&/velocity|geschwindigkeit|speed/i.test(f.alias??''))?.name??null;
 return {id:find(['HYRIV_ID'])??fields.find(f=>f.type==='esriFieldTypeOID')?.name??'OBJECTID',next:find(['NEXT_DOWN']),area:find(['UPLAND_SKM','upstream_area_km2','catchment_area_km2','EZG_KM2']),discharge:find(['DIS_AV_CMS','Q_M3S','Q_M3_S','ABFLUSS_M3S','DISCHARGE_M3S','MQ_M3S']),velocity,name:find(['NAME','GEWAESSERNAME','FLUSSNAME','RIVER_NAME']),length:find(['LENGTH_KM']),order:find(['ORD_STRA','STRAHLER']),network:find(['MAIN_RIV'])};
}
const numeric=(v:unknown)=>v!==null&&v!==''&&Number.isFinite(Number(v))?Number(v):null;
export function serviceFeatureToRiver(f:any,m:ServiceFields):River{
 const a=f.attributes,read=(key:string|null)=>key?numeric(a[key]):null;
 const p=f.geometry.paths.map((path:number[][])=>path.map(p=>[p[0],p[1]]));
 return {type:'Feature',geometry:{type:p.length===1?'LineString':'MultiLineString',coordinates:p.length===1?p[0]:p},properties:{HYRIV_ID:read(m.id)!,NEXT_DOWN:read(m.next),MAIN_RIV:read(m.network),UPLAND_SKM:read(m.area),DIS_AV_CMS:read(m.discharge),ORD_STRA:read(m.order),LENGTH_KM:read(m.length),VELOCITY_MS:read(m.velocity),NAME:m.name?String(a[m.name]??''):'',DIRECTION_KNOWN:!!m.next&&canonical(m.id)==='hyrivid',SOURCE:'service'}};
}
export async function loadRiverService(arcgis:any,authenticate=false):Promise<{rivers:River[];state:ServiceState}>{
 const [esriRequest,FeatureLayer,IdentityManager]=await arcgis.import(['@arcgis/core/request.js','@arcgis/core/layers/FeatureLayer.js','@arcgis/core/identity/IdentityManager.js']);
 if(authenticate)await IdentityManager.getCredential(RIVER_SERVICE_URL);
 // Check anonymously before constructing a layer: protected data never causes an
 // unsolicited sign-in dialog. The visitor explicitly clicks Connect to sign in.
 const anonymous=async(url:string)=>{const r=await fetch(url+'?f=json',{credentials:'omit',signal:AbortSignal.timeout(12000)});const j=await r.json();if(j.error){if([498,499,403].includes(j.error.code))throw new ServiceAccessError(j.error.message);throw Error(j.error.message);}return j;};
 const request=async(url:string)=>authenticate?(await esriRequest(url,{query:{f:'json'},responseType:'json'})).data:anonymous(url);
 const root=await request(RIVER_SERVICE_URL);
 let metadata:any,url='';
 for(const item of root.layers??[]){const candidate=await request(`${RIVER_SERVICE_URL}/${item.id}`);if(candidate.geometryType==='esriGeometryPolyline'){metadata=candidate;url=`${RIVER_SERVICE_URL}/${item.id}`;break;}}
 if(!metadata)throw Error('Der Dienst enthält keinen zugänglichen Linienlayer.');
 const fields=discoverFields(metadata.fields),layer=new FeatureLayer({url});
 try{
  await layer.load();const q=layer.createQuery();q.where=fields.area?`${fields.area} >= 30`:'1=1';q.geometry={type:'extent',xmin:5.9,ymin:45.75,xmax:10.6,ymax:47.9,spatialReference:{wkid:4326}};q.spatialRelationship='intersects';
  const ids=await layer.queryObjectIds(q);if(!ids?.length)throw Error('Keine Flussabschnitte im Schweizer Kartenausschnitt.');
  const limit=5000,selected=ids.slice(0,limit),features:any[]=[];
  for(let start=0;start<selected.length;start+=250){const query=layer.createQuery();query.objectIds=selected.slice(start,start+250);query.outFields=[...new Set(Object.values(fields).filter((v):v is string=>!!v))];query.returnGeometry=true;query.outSpatialReference={wkid:4326};query.maxAllowableOffset=.00005;query.returnZ=false;query.returnM=false;const result=await layer.queryFeatures(query);features.push(...result.features);}
  const rivers=features.filter(f=>f.geometry?.paths?.length).map(f=>serviceFeatureToRiver(f,fields));
  if(!rivers.length)throw Error('Keine nutzbaren Liniengeometrien aus dem Dienst erhalten.');
  return {rivers,state:{status:'connected',message:ids.length>limit?`${rivers.length.toLocaleString('de-CH')} von ${ids.length.toLocaleString('de-CH')} Abschnitten geladen. Übersicht auf 5’000 Abschnitte begrenzt.`:`${rivers.length.toLocaleString('de-CH')} Flussabschnitte direkt aus deinem ArcGIS-Dienst.`,layerUrl:url,layerName:metadata.name,fields,velocityCount:rivers.filter(r=>typeof r.properties.VELOCITY_MS==='number'&&r.properties.VELOCITY_MS>=0).length,directionKnown:!!fields.next&&canonical(fields.id)==='hyrivid',limited:ids.length>limit}};
 }finally{layer.destroy();}
}
