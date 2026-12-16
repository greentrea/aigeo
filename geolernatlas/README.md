# Esri Worldwide School Materials · GeoLesson Atlas

## Named User requirements (16 December 2026)

All 716 resource blocks receive a `namedUser` annotation from the separate
`named-user-data.js` metadata script. The original catalogue data stays the source
for lesson content; `named-user-requirements.json` records the account assessment. The main filter offers
required, not required, optional/extension, teacher setup only, unclear, and an
aggregate option for activities without a student Named User. Labels appear on
list cards, globe shelves/popups, lesson details, comparisons and JSON/CSV exports
in German, English, French and Italian. Shared URLs preserve this filter.

A Named User means an ArcGIS organizational/school account. Public instructions
alone do not establish that the lesson workflow works without signing in.
MapMaker and public-survey notes distinguish anonymous participation from saving
interactive work and publishing an independent school survey. A free public
account can support some basic adult authoring workflows and is not treated as
equivalent to an organizational account.

Current assessment: 161 required, 304 not required for the core activity,
40 optional/extension, 7 teacher setup only, and 204 unclear. The unclear cases
remain explicitly filterable. Existing lesson evidence is retained; current Esri
documentation supports product capabilities, and per-resource records identify
editorial inferences and evidence dates. This is not a new sign-in or classroom
execution test of every resource. Access warnings remain separate.

After rebuilding the upstream catalogue, apply the annotations and validate:

```sh
python3 scripts/update-named-user.py
node scripts/check-named-user.js
node --check app.js
node --check ui.js
```

`named-user-requirements.json` is the portable annotation/evidence overlay.
The generator writes this overlay and `named-user-data.js`; it does not rewrite
the upstream lesson catalogue. Filtered JSON/CSV exports include the merged fields.
The local VM checks exercise actual filtering, rendering templates, all four
languages, comparisons, exports, URL state, reset and combined filters. Visual
browser testing was unavailable in the update environment.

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

