export const TERRAIN_URL='https://elevation3d.arcgis.com/arcgis/rest/services/WorldElevation3D/Terrain3D/ImageServer';
export type TerrainMode='off'|'hillshade'|'slope'|'aspect';
export const slopeClasses=[{min:0,max:10,label:'0–10°',color:[211,231,231]},{min:10,max:20,label:'10–20°',color:[144,188,198]},{min:20,max:30,label:'20–30°',color:[76,133,159]},{min:30,max:45,label:'30–45°',color:[225,163,96]},{min:45,max:90.000001,label:'45–90°',color:[172,79,54]}];
export const aspectClasses=[{min:0,max:45,label:'N',color:[67,105,153]},{min:45,max:135,label:'E',color:[90,162,163]},{min:135,max:225,label:'S',color:[224,166,91]},{min:225,max:315,label:'W',color:[151,115,160]},{min:315,max:360.000001,label:'N',color:[67,105,153]}];
/** All calculations apply to visible source pixels in ImageryTileLayer, not an exportImage request. */
export function terrainFunction(u:any,mode:Exclude<TerrainMode,'off'>,azimuth=315){
 if(mode==='hillshade')return u.hillshade({azimuth,altitude:45,zFactor:1,hillshadeType:'traditional'});
 const classes=mode==='slope'?slopeClasses:aspectClasses,source=mode==='slope'?u.slope({slopeType:'degree',zFactor:1}):u.aspect({});
 return u.colormap({raster:u.remap({raster:source,rangeMaps:classes.map((c,i)=>({range:[c.min,c.max],output:i+1})),outputPixelType:'u8'}),colormap:classes.map((c,i)=>[i+1,...c.color])});
}
