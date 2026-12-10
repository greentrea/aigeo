#!/usr/bin/env python3
"""Validate the published hydrological data contract before building."""
import datetime as dt,json,math,zipfile
from pathlib import Path
root=Path(__file__).resolve().parents[1];base=root/'public/data';d=json.loads((base/'stations-snapshot.json').read_text());rows=d['stations'];bykey={s['key']:s for s in rows}
assert len(bykey)==len(rows),'Duplicate canonical station IDs'
for s in rows:
 assert 5.7<s['longitude']<10.8 and 45.6<s['latitude']<48,(s['key'],'coordinates')
 assert s['status'] in ('very_low','low','normal','high','very_high','no_data')
 assert s['value'] is None or math.isfinite(s['value'])
 assert s['kind']!='river' or s['value'] is None or s['unit']=='m³/s',(s['key'],s['unit'])
 for obs in [s]+[s[p] for p in ('temperature','level','velocity') if s.get(p)]:
  if obs.get('measuredAt'):assert dt.datetime.fromisoformat(obs['measuredAt'].replace('Z','+00:00')).tzinfo is not None
# Station identity and parameter boundaries stay stable as numerical values change.
for key in ['NE-192','6603','SOHBSOa-3516','AGFG_0345']:assert bykey[key]['unit']=='m³/s'
assert bykey['SOHBSOa-1509']['value'] is None
assert bykey['LULUPQ5005']['value'] is None
assert bykey['2289']['waterbody']=='Rhein'
assert abs(bykey['BS_WIESE_T']['latitude']-47.581638577259945)<1e-8
# Regression fixtures: native units must be normalised at the shared boundary.
import importlib.util
spec=importlib.util.spec_from_file_location('atlas',root/'scripts/refresh-atlas.py');a=importlib.util.module_from_spec(spec);spec.loader.exec_module(a)
for raw,unit,expected in [(16,'l/s',.016),(64,'l/min',64/60000),(2,'cumec',2)]:
 st=a.station('test','Test','Test',8,47,'test');a.assign(st,'Q',raw,'2026-10-28T08:00:00Z',unit);assert st['unit']=='m³/s' and abs(st['value']-expected)<1e-10
for name in ('historical-references.json','temperature-references.json'):
 for ref in json.loads((base/name).read_text())['stations'].values():
  assert len(ref['monthlyMeans'])==12 and ref['periodStart']<=ref['periodEnd'] and ref['sourceUrl'].startswith('https://')
  assert all(v is None or math.isfinite(v) for v in ref['monthlyMeans'])
for p in (base/'series').glob('*.json'):
 for tr in json.loads(p.read_text()).get('traces',[]):assert len(tr['points'])<=902,(p,len(tr['points']))
with zipfile.ZipFile(root/'public/downloads/hydro-atlas-update.zip') as z:
 assert z.testzip() is None
 assert all(not x.endswith('.pyc') and '/requests/' not in x for x in z.namelist())
print('Data validation passed:',d['meta']['counts'])
