# GLAMOS Swiss glacier projections

The projection extension integrates the data published by [GLAMOS BEYOND ICE](https://doi.glamos.ch/scenarios/). Glacier projections were provided by Matthias Huss, VAW ETH Zurich and GLAMOS. David Clara created the source application at ETH Zurich. The model is GloGEM, described by [Huss and Hock (2015)](https://doi.org/10.3389/feart.2015.00054). The source also cites the [Huss, Linsbauer and Naegeli (2025) factsheet](https://doi.org/10.5281/zenodo.14866776); that DOI is contextual literature, not a dataset identifier invented for the extraction. The [GLAMOS data policy](https://doi.glamos.ch/GLAMOS_publication_and_data_policy.pdf) specifies CC BY4.0 and attribution to GLAMOS and original authors.

## Data and availability

| Asset | Content |
|---|---|
| `/aigeo/firn/projections/manifest.json` | Model, source, licence, source years, units, uncertainty and geometry limitations |
| `/aigeo/firn/projections/national.json` | Four authoritative national CSV series,46 points each for 2010–2100 at two-year steps; independent2020 baselines and source hashes |
| `/aigeo/firn/projections/index.json` | All 1,400 original SGI entries, names, bounds and availability |
| `/aigeo/firn/projections/crosswalk.json` |266 conservative inferred SGI↔WGMS links, individual evidence and unmatched records |
| `/aigeo/firn/projections/glaciers/{sgiId}.json.gz` |1,385 SGI glaciers with published features; four scenario arrays plus source footprint fragments |
| `/aigeo/firn/projections/footprints/{SSP}-{year}.json.gz` |164 national display bundles, one for each scenario/year combination |
| `/aigeo/firn/projections/footprints-manifest.json` | Bundle counts, catalogue/source counts and display-coverage notes |
| `/aigeo/firn/projections/ingestion-report.json` | All128 requested source tile coordinates,124 non-empty tile hashes, missing-source semantics and scalar consistency checks |

National and per-glacier arrays are `years`, `volumeKm3`, `areaKm2`; the four scenario IDs are `SSP126`, `SSP245`, `SSP370`, `SSP585`. Glacier arrays have41 aligned positions for 2020,2022,…,2100. Missing values remain null. National source files include 2010–2100; even their earlier years are part of the model product and must not be styled as measured observations.

Each national bundle is `{year,scenario,glaciers:[{sgiId,fragments,areaKm2,volumeKm3}],catalogueCount,availableCount,sourceGlacierCount,notes}`. A source fragment is `{tile:[10,x,y],extent:1024,rings}` with longitude/latitude coordinates in EPSG:4326. Fragments can contain multiple exterior rings and holes. Their original order and precision are preserved. A renderer may identify exterior versus hole orientation from signed ring area and reverse rings for its convention; it must preserve topology. The SGI-wide scalar value is copied once per glacier, never summed across fragments.

The source vector tiles are simplified and quantized. Zoom10/extent1024 corresponds to approximately 25–26 m horizontal quantization in the Swiss Alps, plus upstream simplification. These polygons are published display approximations, not original numerical-model grids. The national bundles preserve the exact extracted coordinate precision. Their availableCount describes source footprint records, not the total number of living or extinct glaciers.

## Scientific interpretation

| Quantity | Interpretation |
|---|---|
| SSP1-2.6 / SSP126 | Published low-emission pathway projection |
| SSP2-4.5 / SSP245 | Published intermediate pathway projection |
| SSP3-7.0 / SSP370 | Published higher-emission pathway projection |
| SSP5-8.5 / SSP585 | Published high-emission pathway projection |
| Volume | km³ of glacier ice, not metres water equivalent |
| Area | Planimetric km² |
| Ice remaining |100×volume(year)/volume(2020), using that same SSP's published baseline |
| Ensemble statistic | The published CSV/vector endpoints do not document mean versus median |
| Uncertainty | No model-member range, standard deviation or confidence interval supplied; no band is invented |
| Scenario spread | Differences between conditional emissions pathways, not a probability/confidence interval |

The four national 2020 volumes differ: SSP126 **54.7283**, SSP245 **55.2692**, SSP370 **56.0536**, SSP585 **55.9405km³**. Their 2100 values are **8.6328**, **2.5006**, **0.4349**, **0.1294km³**. Preserve each source value and its own baseline. Do not normalize all curves to a fabricated common absolute starting volume.

The source national totals are copied from the original CSVs. They are not recomputed from visible or generalized polygons, whose coverage can differ. Upstream source processing converts negative per-glacier volume placeholders to missing values. A footprint can therefore exist while its volume remains unknown, as in Aletsch SSP370 in 2100. Missing footprints may reflect source display generalization or projected disappearance; they are never replaced by zero or used alone to infer an extinction year. Rhone SSP585 has no published footprint/value for 2100 in the extracted source.

A requested odd year snaps to the nearest supported model year, ties earlier. Matching chooses a supported year independently of value availability: selecting 2099 uses 2098, even if 2098 is missing. It never substitutes an earlier non-null value or interpolates a local ice surface.

## Identity and geometry

No published SGI–WGMS identifier crosswalk was found. The 266 delivered links require a unique exact official name/alias match after case/diacritic/punctuation normalization, the published FoG point inside the published SGI bounds, and uniqueness in both directions. They are explicitly labelled **inferred metadata links**, not official identifier equivalences. Numeric-ID equality, fuzzy names and proximity-only matching are not used. Other source glaciers retain their native SGI namespace.

The links include Rhone WGMS473→SGI B43-03, Aletsch360→B36-26, Gries359→B45-04, Findelen389→B56-03, Gorner391→B56-07 and Morteratsch1673→E22-03. The link evidence records both source names, coordinates, bounds and the rule used.

The public BEYOND ICE assets expose projected planimetric polygons, area and glacier-wide volume. They do not expose future local thickness fields, future top surfaces, bed surfaces or closed volumetric meshes. Projected footprints may be draped over contextual terrain with a visible model-year label. A separately sourced reference ice body constructed from co-registered surface/bed/thickness rasters retains its own acquisition dates and uncertainty. **Do not deform that body using the future volume ratio**: aggregate volume does not determine a spatial ice-thickness distribution.

## Controller API

`src/projections.ts` exports `ProjectionView` and pure helpers `nearestProjectionYear`, `projectionValue`, `projectionFragmentsToFeatures`.

```ts
const projections=new ProjectionView({
  onChange:()=>{/* notify/rerender surrounding app if needed */},
  onYear:year=>{/* synchronize the app's year control */},
  onGeometry:(features,meta)=>{/* render GeoJSON projected footprints */}
});
await projections.load();
await projections.select(glacier); // WGMS identity, or null for national view
projections.render(container,glacier,year);
await projections.geometry(year);
```

Construction performs no network requests. Defer `load/select` until this feature is needed. Public state includes `scenario='SSP245'`, `metric='remaining'|'volume'|'area'`, `scope='glacier'|'national'`, `manifest`, `index`, `crosswalk`, `national`, `data`, `sgiId`, `loading`, `error`. Callback properties may also be assigned after construction.

`geometry(year)` returns `{features,meta}` and emits `onGeometry(features,meta)` only for the latest geometry request. An asynchronous geometry callback is awaited so frame capture follows completed rendering. Every feature is GeoJSON Polygon for one native fragment. Metadata contains requestedYear/sourceYear/year, scenario/scope/sgiId, availableCount/catalogueCount/featureCount, source information and representation=`projected-footprint`. No Esri conversion or local 3D geometry is performed here. Selected glacier data and national year bundles are cached with small bounded caches.

`reading(year)` exposes the same selected quantity, SSP-specific baseline, formatting and missing-value semantics used by the viewer for animation captions. Prediction playback/export uses only published model years, keeps imagery at its observed reference date, and restores the selected year when export ends. Both glacier and Swiss-total scopes support GIF and browser-supported video export.

Component controls rerender themselves. Pathway/scope/year changes request geometry; `onChange` is an app notification, so do not request the same geometry a second time there. External timeline changes should call `render` and `geometry` once. Metric changes affect chart quantities, not the footprint. The component displays all four curves, actual source-year availability, explicit baselines, source and identity disclosures, and CSV export with nulls left empty.

## Reproduction and verification

Run `python scripts/ingest_projections.py`. It downloads the public source index/national CSVs and application bundle, extracts its published vector datasets using the included standard-library protobuf decoder, builds conservative metadata links, then streams national bundles. Source bytes and tile caches remain under ignored `research/glamos`; no browser-published source token is persisted in generated assets or application code. The deployed app serves static data and never uses the source application's account token.

The [upstream repository](https://github.com/dav1dclara/beyond-ice) identifies the raw future-shapefile share as `https://polybox.ethz.ch/index.php/s/4D6DiFPF3XzCnHZ`. It returned HTTP404 during retrieval, so the published vector tiles were used as a documented fallback. Four empty eastern source tiles returned404; missing records remain unavailable. Snapshot retrieval: 25 November 2026.

Run `node --test tests/projections.test.mjs`. Eight tests validate nearest-year/null semantics, SSP-specific CSV baselines, actual Rhone 2050 values, all 164 national bundles, exact fragment preservation, no invented 3D geometry, lazy loading, disclosed identifier links, stale-response suppression and rendered chart/source markup.
