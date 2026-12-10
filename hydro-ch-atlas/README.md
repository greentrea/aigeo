# River Flow Schweiz

[Git-Import und lokaler Start](README-GIT.md)

ArcGIS Maps SDK for JavaScript 5.1, React/Vinext and Calcite. Discharge Q controls cartographic width; independently supplied velocity v controls motion. When explicit v is absent, a clearly labelled uncalibrated velocity proxy uses current Q / historical station monthly mean; without sufficient data, a user-selected assumption defaults to 1 m/s. This is not an observed Swiss mean.

## Rendering and navigation

ArcGIS manages the basemap and native Zoom, Home, Compass and Scale Bar components. Rivers use a dedicated client-side Web Worker and Canvas2D pipeline, independent of the ArcGIS rendering context. The worker decompresses regional assets, projects/indexes geometry once, matches gauges, clips to the viewport, simplifies to a 0.6 CSS-pixel tolerance, and paints an OffscreenCanvas. Only the bitmap and a bounded movement subset reach the main thread.

During pan/zoom the existing image is transformed; animation pauses. After 140 ms without camera changes, the worker prepares a replacement. Stale camera responses are discarded. Static limits (16,000 paths / 100,000 vertices) are independent of animation limits (480 candidate paths / 12,000 vertices, at most 280 moving light streaks per frame, 30 fps). Straight transverse fronts with a fading upstream trail (or optional longitudinal streaks) interpolate positions along the original curves and retain downstream vertex order. Adjacent arcs merge only at shared original nodes on the same watercourse and style. Tempo, baseline-velocity and ripple-style changes do not rebuild geometry. Relative animation speed is zoom-normalized at 24 CSS pixels/s per 1 m/s at 1×, not a fixed physical time-lapse. Hidden tabs stop animation.

Zoom extends to 23 with fractional zoom enabled; this overzooms the basemap beyond its own resolution. The CPU mode uses public Esri raster basemap tiles and works without WebGL. It is automatically selected if WebGL2 is unavailable or ArcGIS reports a fatal graphics error. Native ArcGIS GPU behavior remains dependent on the device/driver; CPU interaction is independently testable.

## Geometry and reference data

`public/data/swiss-network/manifest.json` records source provenance and schema. Original **GWN25 / FLOZ geometry, 1:25,000, historical data status 2014**: 228,899 directed arcs / 3,951,174 vertices. It is not a current survey. Original FNODE_ → TNODE_ direction, watercourse IDs and curves are retained, transformed LV95 → WGS84 and rounded to six decimals. Lake axes and underground reaches are hidden.

An overview (order ≥5) loads initially; at closer scales the six nearest intersecting 50 km regional tiles are loaded, with concurrency two and at most six cached tiles. The spatial index and all original detail geometry remain in the worker. Gzip files are explicitly decompressed there; no external runtime geodata request is necessary.

**MQ-GWN-CH** adds exact-ID-joined annual and monthly natural modeled discharge means for **1981–2000**, not live measurements or observed seasonal percentile normals. Coverage is intentionally limited for very small and very large catchments. Nonpositive unverified source model values are left unknown. Where MQ is absent on a large river, a nearby HydroRIVERS long-term model can serve as an explicitly labelled spatially transferred reference. Original coarse HydroRIVERS data (3,880 reaches, reference 1971–2000) remain a loading/failure fallback.

Sources: https://www.bafu.admin.ch/de/wasser-geodaten and https://www.bafu.admin.ch/de/mq-gwn-ch-d . Data preparation scripts are in `scripts/`; source archive URLs, reference periods and all joins are documented in the manifest.

## Observations and seasonal comparison

`/api/stations` fetches BAFU and Kanton Zürich in parallel with independent timeouts and partial-source failure handling. The current catalogue has 207 BAFU and 39 additional verified-location ZH entries; stale and faulty readings remain visible as such. Units l/s are normalized to m³/s. Refresh is every five minutes. A saved timestamped snapshot is explicitly marked on upstream failure. Observations older than three hours, failed stations, lakes, or missing Q never affect river discharge.

Gauge-to-reach assignment uses a spatial grid, distance to the actual line, waterbody names and an ambiguity gate. A station's current Q is assigned only to its local matched reach. Station monthly-reference comparisons or official seasonal BAFU classes can optionally extend along the same connected, identified watercourse for at most 20 km, stopping at another station, ambiguous continuation or a major tributary. This transfers only the class, never an invented current discharge. Derived classes use dashed lines and disclose station, along-network distance and timestamp. The visitor can turn them off. Neutral means no reliable current comparison, not necessarily no modeled discharge.

`public/data/historical-references.json` contains **173 BAFU +39 ZH** published long-term monthly discharge references. BAFU values come only from each station's Kennzahlen Abfluss table, not temperature; ZH values come from the period monthly row of the latest official yearbook, not that year's annual mean. Source URLs, per-station periods and reported measurement years are retained. Some ZH records have only two or seven years: they are clearly marked as short records. Archive context/provisional notes are retained separately from live sensor failure flags. All39 ZH reference sets were crosschecked against published period means (maximum0.384% rounding difference), and latest-year daily values recomputed their monthly aggregates without failed checks.

The default **monthly comparison** calculates `(Q24h / corresponding historical monthly mean -1)*100`, falling back explicitly to instantaneous Q if Q24h is unavailable. Own relative colour bands: <50%,50–80%,80–120%,120–200%,>200% of the monthly mean. These are not official BAFU percentile classes or flood warnings. Missing/nonpositive reference means and stale/failed readings remain unclassified. A chart shows the12 reference monthly means and the current comparison point.

A separate selector retains the official BAFU current class, whose reference is historical daily means of the exact calendar day, normally1991–2020, minimum10measurement years. No official BAFU class is invented for cantonal gauges. No empirically computed daily ZH percentile dataset is claimed in this release; the full-record monthly means serve the stated percentage comparison.

**Velocity basis:** explicit valid v field takes priority. Otherwise the uncalibrated display proxy is `v = v0*(Qcurrent/MQ_month)^0.4`, bounded to0.1–3×v0; actual zeroQ yields zero velocity. This simple power-law assumption is not calibrated for Swiss reaches and omits cross section, gradient, roughness, backwater and power operations. Only fresh matched gauges with a positive historical station reference support a proxy. Where enabled, the same connected-watercourse association can supply a clearly identified reference station, without transferring current Q. Else v0 applies; default1m/s is a freely selected assumption, not an empirical mean. Options allow assumption-only or explicit-field-only modes.

BAFU time series remain proxied by `/api/series/:id`; ZH time series link to the original provider. The archived monthly chart is available for both. Annual low-flow thresholds, weekly drought indices and BAFU instantaneous classes are kept distinct.

Rebuild the combined compact reference file from the research source extracts:

```
node scripts/build-station-references.mjs BAFU-monthly-references.json ZH-monthly-normals.json
```

The data JSON retains all per-station original source links and methods, and is linked from the method dialogue. Source extraction/validation reports are retained in `scripts/reference-sources/`.


## Configured ArcGIS service

https://services3.arcgis.com/oPre3pOfRfefL8y0/arcgis/rest/services/Hydrology_Switzerland/FeatureServer currently requires an ArcGIS token (499). The public Swiss network is active until it can be accessed. The explicit connect action uses SDK IdentityManager; no credentials or tokens are persisted. Once connected, service geometry and recognized explicit-unit Q/v fields take priority. Unknown direction remains static. The service overview cap is disclosed by the provider adapter.

## Development and validation

```
npm ci
npm run dev
node --experimental-strip-types --test tests/hydrology.test.mjs tests/flow-lines.test.mjs tests/network-engine.test.mjs tests/reference-motion.test.mjs
npm run build
node --test tests/rendered-html.test.mjs
```

Tests cover real GWN25 workload limits, clipping without fake chords, continuous node joins, comparison stops and the non-cascading 20 km bound, stale/failed data rejection, unit and daylight-saving conversions, service schemas and Q/v independence. Browser QA exercises CPU zoom, pan, station selection, comparison mode and actual Canvas movement. A successful CPU test does not assert that every native GPU/driver issue is eliminated.
