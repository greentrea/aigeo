/** swisstopo WMTS capabilities, EPSG:3857_18; current network, not dated history. */
export const HIKING_SOURCE='https://www.geocat.ch/geonetwork/srv/ger/catalog.search#/metadata/4a064664-a346-4c1a-b424-4e8a0f0b56cb';
export const HIKING_LEGEND='https://api3.geo.admin.ch/static/images/legends/ch.swisstopo.swisstlm3d-wanderwege_de.png';
export const HIKING_URL='https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.swisstlm3d-wanderwege/default/current/3857/{level}/{col}/{row}.png';
export const HIKING_BOUNDS=[5.140242,45.398181,11.47757,48.230651] as const;
export const HIKING_MAX_ZOOM=18,HIKING_MIN_ZOOM=8;
export function hikingTileUrl(level:number,col:number,row:number):string|null{
 if(![level,col,row].every(Number.isInteger)||level<HIKING_MIN_ZOOM||level>HIKING_MAX_ZOOM||col<0||row<0||col>=2**level||row>=2**level)return null;
 const n=2**level,toX=(lon:number)=>(lon+180)/360*n,toY=(lat:number)=>(1-Math.asinh(Math.tan(lat*Math.PI/180))/Math.PI)/2*n;
 if(col+1<toX(HIKING_BOUNDS[0])||col>toX(HIKING_BOUNDS[2])||row+1<toY(HIKING_BOUNDS[3])||row>toY(HIKING_BOUNDS[1]))return null;
 return HIKING_URL.replace('{level}',String(level)).replace('{col}',String(col)).replace('{row}',String(row));
}
export function hikingLayerProperties(wkid=3857){
 const epsg=wkid===4326?4326:3857;
 return{title:'Swiss hiking trails · swisstopo',url:`https://wmts.geo.admin.ch/EPSG/${epsg}/1.0.0/WMTSCapabilities.xml`,serviceMode:'RESTful',activeLayer:{id:'ch.swisstopo.swisstlm3d-wanderwege',tileMatrixSetId:epsg===4326?'4326_17':'3857_18'},copyright:'© swisstopo · Swiss hiking trails',minScale:3000000,visible:true};
}
