#!/usr/bin/env python3
"""Package the reusable collector and current baseline, without credentials."""
from pathlib import Path
import zipfile
root=Path(__file__).resolve().parents[1];dest=root/'public/downloads/hydro-atlas-update.zip';dest.parent.mkdir(parents=True,exist_ok=True)
files=[root/'scripts/refresh-atlas.py',root/'scripts/make-update-kit.py',root/'scripts/data/source-register.json',root/'lib/zh-parser.mjs',root/'lib/zh-station-locations.json',root/'public/downloads/AKTUALISIERUNG.md']
files+=list((root/'scripts/data/providers').glob('*.py'))
files += [root/'scripts/arcgis_online.py']
files+=list((root/'public/data').glob('*.json'))
files+=list((root/'public/data/series').glob('*.json'))
files+=list((root/'.data-cache/groups').glob('*.json'))
files+=list((root/'.data-cache').glob('*archive*index*.json'))
files+=list((root/'public/data').glob('*archive*index*.json'))
with zipfile.ZipFile(dest,'w',zipfile.ZIP_DEFLATED,compresslevel=6) as z:
 for p in sorted(set(files)):
  if p.exists():z.write(p,p.relative_to(root))
print(dest, dest.stat().st_size)
