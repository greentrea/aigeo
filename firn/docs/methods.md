# Methods and sources

The integrated diagram and matrix trace actual displayed products to original inputs. The coverage register records products that are partial, external or unavailable, alongside the integrated datasets.

## Observations, identifiers and units

FoG and AMCE use the versioned 2026-02-10 release. FoG glacier_id refers to glacier.id. AMCE uses its published glacier_id crosswalk; multiple inventory-outline series stay separate. GlaThiDa survey identifiers are a distinct namespace. Published identifiers support exact joins; ambiguous and unmatched surveys remain explicit. WGI2012 is a separate historical inventory with repeated epochs and independent PHOTO_YEAR/TOPO_YEAR fields. GlaMBIE remains regional/global intercomparison, never assigned as an individual glacier measurement.

Annual, winter and summer balances use source metres of water equivalent. Annual net mass balance includes accumulation and losses. Cumulative sums restart after gaps and use zero immediately before each consecutive segment; no cumulative uncertainty is inferred. Terminus, elevation and volume changes retain actual multi-year intervals and distinct source series. No annual rates are fabricated.

## Comparison year and independent layer links

The comparison year sits at the front of the main slider. Three chain buttons control **Data & points**, **Imagery**, and **Outline** independently. Closed chains follow that year; broken chains hold a separate selection. Every combination of zero, one, two or three linked layers is supported. New views initially link all three; previous shared URLs retain their all-or-none setting, and new links persist each flag separately.

Linked records select the nearest actually available record year (earlier wins ties); linked imagery targets the year and chooses the nearest verified Swiss flight or the last Wayback basemap release published by that calendar year’s end. Before the Wayback archive begins, the oldest release is explicitly labelled. Linked outlines require an exact survey year and otherwise stay hidden. Choosing an independent source date unlinks only that layer. Exact GLIMS survey dates within the same year and exact Wayback release dates remain separately selectable. Unlinked dates are never moved by the main slider.

Three fine availability rows use the same calendar-year axis. The range can focus on imagery, monitoring, outlines or all evidence. Monitoring and outline marks describe the selected glacier (global mode uses the selected global estimate product). Imagery marks describe the map centre and switch between verified Swissimage flight years / mosaic states and Wayback publication years. They are archive availability marks, not claims of a new capture at each release. Actual point measurements use the chosen record year in 3D and the 2D fallback. Catalogue markers span all source years and are not annual observations.

The Rhone inventory retains 18 components at 13 dates through **2016-09-01**. Its metadata fixture retains 16 flight years from **1959 to 2023**; neither constrains the other. Some historical GLIMS source dates can be nominal inventory dates. Terrain and reference bodies retain their own epochs; comparing an old image with a later outline never reconstructs an old glacier surface.

Shared URLs retain `refYear`, `links`, `year`, `imageryYear`, `outlineYear`, `outlineDate`, and an optional `wayback` release ID. Original observation intervals, hydrological conventions, capture precision and uncertainties remain intact. Learn and Futures keep their separate model/source-year controls.

## Imagery and terrain

The scene uses World Terrain3D as contextual elevation and World Imagery as global imagery. Swiss glacier views can use historical SWISSIMAGE mosaic states. Centre-point metadata reports source acquisition and resolution independently of mosaic/cache dates. Observed requests retain exact tile URLs and their row/column/level. These records describe a centre-point source query and a request ledger, not a claim that every visible pixel has the same acquisition date. See [imagery methods](imagery.md).

Client-side `ImageryTileLayer` functions expose traditional hillshade (sun altitude 45°, adjustable azimuth, z-factor 1), slope in degrees and cardinal aspect. Slope classes are 0–10, 10–20, 20–30, 30–45 and 45–90 degrees. Aspect has N/E/S/W classes; undefined flat cells are unclassified. The source is raw World Terrain elevation, with renderer cleared; source RGB imagery is not treated as elevation. These display layers use multi-date context and zoom-dependent resolution. All controls and source details live in one Layers menu. See [Esri’s supported 3D example](https://developers.arcgis.com/javascript/latest/sample-code/elevation-analysis/) and [function API](https://developers.arcgis.com/javascript/latest/references/core/layers/support/rasterFunctionUtils/).

## Gries ice dynamics

The lesson links generic temperature-index anomalies to real Gries elevation-band balances and solves conservative two-dimensional shallow-ice transport on a50m metric bed/valley grid. The2017 source bed/thickness remain independent of the2014 observed budget. A worker moves ice downhill, evolves the free surface and permits advance beyond the original footprint. Real swissALTI3D valley terrain, aligned Copernicus cross-border gaps and an OSM lake mask support the extended domain. Computed velocities/extension orientations are diagnostics. Source arrays remain unchanged; original native10m geometry and sections are integrated into Learn. One explicit Run/Pause/Resume/Reset experiment replaces separate climate, balance and flow lesson stages; climate changes update the proposed budget without automatically advancing the model. Full equations, sources, numerical checks, assumptions and reuse terms: [dynamics.md](dynamics.md).

## Closed reference ice bodies

Swiss Glacier Thickness R2020 supplies compatible native 10m surface, thickness, modelled bed, inventory-year and signed uncertainty rasters for six explicitly reviewed SGI/WGMS matches. Native supported samples form surface triangles; reversed bed faces and margin walls close the volume. All published chunks undergo independent decoded topology, thickness and physical-volume auditing. Source LN02 heights remain unchanged when horizontal coordinates convert to EPSG:3857. Context terrain may differ in epoch and vertical datum. See [full geometry workflow](icebody.md).

This supersedes the former Rhone surface-derivative experiment in the interface. No crevasse extraction is part of the active experience. Computed flow/extension diagnostics in the Gries lesson illustrate mechanics; they are not mapped cracks.

## Swiss futures

GLAMOS/GloGEM published national CSVs and glacier vector exports provide four SSP pathways. The source SGI catalogue contains1,400 entries;1,385 have exported model data.266 conservative inferred WGMS links are individually disclosed; they are not a published crosswalk. Remaining volume uses each pathway's own2020 baseline. Missing scalars and footprint geometry remain independently unavailable. Future footprints are planimetric extents over contextual terrain; future local elevation/thickness surfaces are unavailable. No total-volume ratio morphs the reference body. See [projection workflow and source limitations](projections.md).

## Photographs

Seventy-three curated images and536 official WGMS associations use original external image URLs. Image-specific credits, rights, original pages, capture dates and precision remain attached. Original-host thumbnails serve the catalogue; full original URLs serve the gallery. No photograph bytes are copied or hosted. Unrecorded camera poses remain unknown, and ordinary oblique photos are not draped. See [photo provenance](photos.md).

## Reproducibility and performance

Original field definitions, investigators, references, methods and uncertainty are preserved. Complete source-count reconciliation remains in ingestion-report.json. Lossless individual files for560 detailed glaciers, background gzip decoding, bounded caches and lazy optional layers reduce transfer and main-thread work without filtering records or decimating geometry. See [performance details](performance.md) and [verification limits](verification.md).

The complete raw-source comparison requires the original archive produced by ingestion: `python scripts/verify_data.py --require-source`. Without that ignored archive, the verifier explicitly skips raw CSV comparison while checking all bundled counts, joins and thickness records.

## Geographic navigation and catalogue ordering

Navigation uses the supported `arcgis-scene` component API directly, explicit SDK Point and Camera targets, and the `arcgisViewClick` event detail for hit testing. It does not rely on a legacy `.view` handle or pass a plain point object as a navigation target. Camera destinations use catalogue coordinates and scale from source area. Optional data requests never delay the flight.

When WebGL2 is unavailable, a clearly labelled2D Web Mercator map uses original World Imagery/SWISSIMAGE tile URLs. It can pan, zoom, select catalogue markers, draw dated outlines and match verified Swiss flight years. It loads no elevation surface and implies no3D reconstruction. All214,649 catalogue coordinates feed the world overview; points sharing a5px display cell are represented by one marker until zooming separates them. List search always retains every catalogue row. The geographic inverse is tested across hemispheres and the antimeridian. The gallery keeps ordinary photographs separate from the map.

Global records changes the map to the world and the sidebar to the full catalogue. Familiar-name ordering is a disclosed editorial teaching selection; subsequent rows use WGMS ID. Alphabetical, longest-record and latest-record ordering are available. Region, country, measurement and coverage-year filters apply to the complete catalogue. Two independent time selections are kept, with only the active slider visible; actual asset dates remain in Layers. Plain-language help defines glacier terms without replacing their scientific meaning.

## Updating sources

Every coverage-register product is assigned to an executable or live source group in `/aigeo/firn/data/update-policy.json`. The integrated update centre distinguishes session refreshes, availability checks, and staged snapshot preparation. Source failures remain explicit. [Update workflow](updates.md) documents all recipes, release changes, URL-only photo import, verification, failed-stage retention and publication.
