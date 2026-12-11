# Esri Worldwide School Materials · GeoLesson Atlas

716 GIS teaching resource blocks for Swiss Gymnasium geography and suitable Sek I classes.
27 active material providers; 51 programmes/institutions researched.
Initial research: 8–9 December 2026. Targeted UK/RGS/language follow-up: 11 December 2026.
DE/EN/FR/IT interface, titles and concise summaries; exercises retain their published languages.

## Rebuilding

```sh
python scripts/prepare-atlas.py
python scripts/update-release-notes.py
python scripts/validate-catalogue.py
node --check dist/app.js
node --input-type=module --check < dist/globe.js
```

Authoritative metadata: `research/catalogue-source.json`; date evidence: `material-dates.json`;
translations: `research/locales/`; task-derived goals: `curated-goals.json`; study locations:
`content-locations.json`. The UK follow-up evidence and editorial decisions are under
`research/uk-20261211/`. Photo provenance is in `stock-photos.json` and `photo-asset-audit.json`.
Serve `dist/` statically; no application key, paid geocoder or translation service is needed.

## Scope and navigation

The globe is the start view. Filters and material shelves open on demand; a top tab restores
the classic list. 362 resources have subject locations (396 reference points),
263 concern global coverage, and 91 need a locally selected study area.
Pins represent the content, not publisher headquarters. Flags identify publisher origin.
Global and local-choice material gets a shelf without fabricated coordinates.

One shared clustering implementation serves ArcGIS SceneView and the interactive Natural Earth
SVG fallback. Clusters fan out; larger groups page twelve resources at a time. The shelf offers
an accessible alternative. The cloud QA browser lacks WebGL2; GPU rendering cannot be verified
there. ArcGIS Maps SDK is pinned to 5.2.10.

## Latest additions and corrections

38 UK resource blocks and two RGS blocks added: seven ready-made Survey123 field activities,
introductory learning paths, Sentinel-2 investigations, climate, coastal and river resources,
virtual fieldwork, urban sustainability and bike crime. Related path steps, worksheets and
format variants are links within a block and are not counted again.

The Swiss interactive wind lesson supports DE/EN/FR. It is linked to the separate German PDF
edition. Its original teacher notes specify two lessons and 20 credits; the credit figure is
shown as a material estimate, with actual use dependent on the executed analyses. Lesson counts
are preserved as counts; conversion to minutes for filtering is explicitly editorial.

## Evidence and limits

683 resources have year evidence: 184 publisher/publication dates,
454 technical ArcGIS item dates, 45 document/application dates.
33 remain unknown. Item updates and app builds do not prove a teaching revision;
event, dataset, copyright and retrieval years do not replace resource years.

7097 unique endpoints in the cumulative ledger. Main resources:
692 reachable, 10 broken, 14 uncertain;
265 have linked-access uncertainties. Checks preserve their actual dates;
the complete old inventory was not retested on 11 December. HTTP/JSON/document checks do not
establish complete classroom operation. No survey responses or paid analysis jobs were submitted.

7 fieldwork templates have documented editorial ratings. Other new blocks remain
unrated where a full assessment is not established. Swiss grade/GIS levels and planning ranges
are marked as editorial estimates. Only observable, task-derived goals are shown; affective
and psychomotor goals are not filled with generic claims.

Original lessons remain on publisher websites. The 26 illustrative JPEGs are bundled with the
site, with photographer, source, remote-image and licence URLs. They are not site photographs
or evidence of study locations. Natural Earth land data is public domain. Saved resources stay
in this browser. Heavy audit evidence loads on demand. Full JSON and CSV exports are available.

Only `geolernatlas/` in `greentrea/aigeo` is updated; other projects are preserved. The existing
Sites identity and owner-private audience are retained.
