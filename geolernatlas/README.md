# GeoLesson Atlas

676 individual GIS teaching resources for Swiss Gymnasium geography and suitable Sek I classes.
27 material providers; 51 programmes/institutions researched, 8–9 December 2026.
DE/EN/FR/IT interface, titles and concise summaries. Exercises retain their original languages.

## Editing and rebuilding

- `research/catalogue-source.json`: complete authoritative research snapshot.
- `research/material-dates.json`: year evidence, proxy types and documented unknowns.
- `research/locales/translations-*.json`: titles and summaries in four languages.
- `research/curated-goals.json`: concrete task-derived goals, no generic goal domains.
- `research/content-locations.json`: subject locations, precision and evidence.
- `research/stock-photos.json`: photo URLs, authors, sources, licences and alt text.
- `research/ui-localised.json`, `dist/ui.js`: interface and category translations.
- `research/new-*.json`, `research/*-coverage.json`: expansion evidence and source gaps.

```sh
python scripts/prepare-atlas.py
python scripts/build-flags.py
python scripts/validate-catalogue.py
node scripts/test-marker-layout.mjs
node --check dist/app.js
node --input-type=module --check < dist/globe.js
```

Serve `dist/` statically. No build, application API key, paid geocoder or server-side
translation service is required. ArcGIS Maps SDK 5.2.10 loads only for WebGL2-capable 3D.
Other browsers receive an interactive orthographic Natural Earth SVG globe.

## Navigation

The globe fills the initial screen. Search is visible; filters and material shelves open
on demand. A top tab switches to the classic list. 345 materials have subject locations
(379 reference points), 251 are global, 80 have no fixed location. Global and unlocated
materials use separate shelves without fabricated coordinates. Country/region pins are
representative study-area references. Flags identify the publisher's origin.

One shared screen-space clustering implementation serves both globes. Click a cluster to
fan out numbered resources; hover/focus previews and clicking opens details. Large groups
show 12 materials per page. Geographic coordinates remain unchanged. The material shelf
is a keyboard-accessible alternative to picking markers.

## Dates and availability

639 resources have year evidence: 183 publisher/publication/test dates,
410 technical ArcGIS item dates, 46 document/application metadata dates.
37 remain unknown after research. Item updates, app builds, republication and last-tested
dates do not prove a content or teaching revision. Each detail links the evidence and
shows the audit note. Copyright, retrieval and dataset years never replace resource years.
Year filters, sorting, comparison and exports preserve the evidence type.

6657 unique endpoints checked: original materials on 8 December, additions on 9 December 2026.
Main resources: 651 reachable, 10 broken, 15 uncertain. 264 have linked-dependency issues.
Every main/source/document URL set of the 41 additions has explicit checks. HTTP/JSON/PDF
checks are not complete classroom execution. Legacy Insights, Classic StoryMaps and
FundaLula software dependencies are marked separately from document reachability.

## Limits and rights

Broad documented international snapshot, not an exhaustive worldwide inventory. New
resources remain unrated until editorial assessment. No unsupported scores, goals or
lesson durations were invented. Swiss stages and GIS difficulty are editorial estimates.
Only specific task-derived goals are shown. Original materials stay with their publishers.

Stock photos are bundled JPEG files under `dist/images/`, with verified remote image URLs,
photographer credits and source/licence links retained. They are illustrative, not lesson
screenshots or location evidence; Pexels/CC0
licences are linked. The flag SVGs are original simple national-design renderings. Natural
Earth land data is public domain. Saved resources remain in browser local storage. Heavy
audit logs load on demand. Full metadata and CSV/JSON exports are available.

Only `geolernatlas/` is updated in `greentrea/aigeo`; neighbouring projects are preserved.
The Sites identity and owner-private audience are preserved. The cloud QA browser lacks
WebGL2: fallback globe, cluster expansion/paging, popup dates, locales, filters and list
flows were tested, including a 390px mobile viewport. GPU 3D rendering is not verified there.
