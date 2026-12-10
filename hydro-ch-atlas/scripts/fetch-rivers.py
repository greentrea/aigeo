"""Build the bundled Swiss-region HydroRIVERS network from the original source.
Requires pyshp (pip install pyshp). Source direction is checked against NEXT_DOWN.
Usage: python scripts/fetch-rivers.py /path/to/HydroRIVERS_v10_eu_shp.zip
"""
import json, pathlib, datetime, sys, zipfile, shapefile, math, tempfile
archive=zipfile.ZipFile(sys.argv[1]);stem=next(n[:-4] for n in archive.namelist() if n.endswith('.shp'))
tmp=tempfile.TemporaryDirectory(prefix='hydrorivers-')
for ext in ['.shp','.shx','.dbf']:archive.extract(stem+ext,tmp.name)
r=shapefile.Reader(str(pathlib.Path(tmp.name)/(stem+'.shp')))
features=[];bounds=[5.9,45.75,10.6,47.9];fields=['HYRIV_ID','NEXT_DOWN','MAIN_RIV','UPLAND_SKM','DIS_AV_CMS','ORD_STRA','LENGTH_KM']
for item in r.iterShapeRecords(bbox=bounds):
 d=item.record.as_dict()
 if d['UPLAND_SKM']<30:continue
 g=item.shape.__geo_interface__;g['coordinates']=[[[round(x,6),round(y,6)] for x,y,*_ in p] for p in g['coordinates']] if g['type']=='MultiLineString' else [[round(x,6),round(y,6)] for x,y,*_ in g['coordinates']]
 features.append({'type':'Feature','geometry':g,'properties':{k:d[k] for k in fields}})
assert len(features)>500
byid={f['properties']['HYRIV_ID']:f for f in features}
def paths(f):return [f['geometry']['coordinates']] if f['geometry']['type']=='LineString' else f['geometry']['coordinates']
checks=0;reversed_count=0
for f in features:
 nxt=byid.get(f['properties']['NEXT_DOWN'])
 if not nxt:continue
 a=paths(f)[0];b=paths(nxt)[0]
 # Original HydroRIVERS digitization is downstream. Detect and correct reversed
 # paths only if their upstream end is closer to the downstream reach's start.
 dist=lambda p,q: math.hypot(p[0]-q[0],p[1]-q[1])
 if dist(a[0],b[0])+1e-6<dist(a[-1],b[0]):
  raise RuntimeError('Unexpected upstream digitization; inspect source geometry')
 checks+=1
out=pathlib.Path('public/data');out.mkdir(exist_ok=True)
(out/'rivers.geojson').write_text(json.dumps({'type':'FeatureCollection','features':features},separators=(',',':')))
(out/'rivers-meta.json').write_text(json.dumps({'source':'HydroRIVERS v1.0 — HydroSHEDS','sourceUrl':'https://data.hydrosheds.org/file/HydroRIVERS/HydroRIVERS_v10_eu_shp.zip','citation':'Lehner, B. & Grill, G. (2013), doi:10.1002/hyp.9740','retrieved':datetime.datetime.now(datetime.timezone.utc).isoformat(),'bounds':bounds,'minimumUpstreamAreaKm2':30,'count':len(features),'directionChecks':checks,'note':'Switzerland and neighboring catchments. DIS_AV_CMS is modeled long-term mean discharge (1971–2000), never a live observation.'},indent=2))
print(len(features),'reaches;',checks,'downstream topology checks;', (out/'rivers.geojson').stat().st_size,'bytes')
