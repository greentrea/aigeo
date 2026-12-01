# Imagery source inspector

`src/imagery.ts` provides `ImageryInspector` and `ImageryContext`. It binds `#imagery-summary`, `#imagery-toggle`, `#imagery-panel`, `#imagery-close` and `#imagery-details`. Call `update({product, year, lon, lat, level, status, photo?})` after product changes and when navigation becomes stationary. The product is `swiss`, `world`, `photo` or `none`. `update` resolves without throwing a provider error; errors appear in the inspector. `destroy()` disconnects listeners and the resource observer.

## Nearest acquisition for Swiss measurements

`src/swiss-time.ts` issues one official metadata identify at the glacier catalogue point **without** `timeInstant`, so it can compare all returned historical source records. For up to 200 records, it retains valid `flightyear` and advertised numeric mosaic states from the capabilities snapshot. Sort by absolute flight-year distance to the active timeline year, earlier flight on ties, absolute mosaic-state distance to that target, then earlier mosaic state. Requests with a flight after their mosaic state are rejected. The current metadata may expose a state absent from the verified WMTS snapshot; that state is not selected. Empty/error results retain explicit unverified acquisition labels.

Imagery availability follows the **current map centre**, independently of the selected glacier or monitoring year. At zoom 6 and closer, a broad Swiss extent prefilter avoids unnecessary Swiss metadata requests. The returned source footprints determine whether Swissimage coverage is verified; a rectangle or glacier country alone never establishes it. A failed metadata query can expose explicitly unverified mosaic states in the Swiss prefilter. Without returned Swiss source coverage the app uses World Imagery Wayback.

Swiss flight years come from the same cached all-history source query used for matching. The Rhone fixture yields 16 flight years from 1959 through 2023. Neither monitoring intervals nor mapped outlines restrict that imagery range. Independent source selection unlinks only imagery; a linked imagery chain follows the comparison year. Fine marks show flight years or, when acquisition metadata is unavailable, explicitly labelled advertised mosaic states. Original full query URLs, pending/error states and partial-result warnings remain visible.

The glacier history cache retains 30 points and shares concurrent requests. It avoids repeated per-year network lookups. Stale match responses cannot overwrite a newer glacier or imagery-date selection. Layer instances are reused for unchanged mosaic states. While matching, a previous frame can remain visible with a pending label; the app never calls it an exact match.

## Worldwide World Imagery Wayback

`src/wayback.ts` reads the official [Esri release configuration](https://s3-us-west-2.amazonaws.com/config.maptiles.arcgis.com/waybackconfig.json). `scripts/refresh_wayback.py` freezes the complete response, retrieval time and SHA-256 in `public/data/wayback-releases.json`. On 30 November 2026 this contains **199 releases, 2014-02-20 through 2026-11-18**. A session shares one catalogue request and uses the versioned snapshot if live access fails. No key is required for the verified public tile and metadata endpoints.

The scene and 2D map render each release’s actual official `itemURL`, with archive ID, zoom, row and column preserved in the tile ledger. Year selection uses the latest release published by that year’s end; a pinned release overrides that year target. Requests before the archive begins use the explicitly labelled oldest release. The independent imagery slider also selects individual releases within one year. Availability marks include every archive release; identical local imagery can occur in several releases. The app does not claim pixel-level change detection or substitute release date for acquisition date.

Capture metadata comes from the selected release’s `metadataLayerUrl` at the view centre. The sublayer is `23 - zoom`, clamped to 0–13, verified against the official [Esri wayback-core 2.0.0 implementation](https://github.com/Esri/wayback-core). Keep original `SRC_DATE2` / validated `SRC_DATE`, `SRC_RES`, `SAMP_RES`, `NICE_DESC`, `SRC_DESC` and `SRC_ACC`. Source resolution and tile sampling are separate. At world scales, the coarsest metadata tier is contextual; zoom in for useful glacier-scale footprints. All overlapping point-query results remain separate, and empty results never invent a capture date.

Real Athabasca fixtures demonstrate release/capture separation: release **2014-02-20** reports capture **2010-07-31**; release **2026-11-18** reports capture **2023-08-26**. Both metadata endpoints returned public CORS `*` with an application Origin header. Snapshot catalogue access and browser tile/source queries were also verified. The exact archive item, publication date, source query, provider credits and observed tile URLs are linked inside Layers. Imagery stays at Esri, under its imagery terms; no image binaries are copied into this app.

Viewport queries are shared, bounded and reject stale responses when panning or selecting another source. Swissimage availability can therefore appear while the selected glacier or global-record panel still refers to a different part of the world. The catalogue and basemap are independent views of evidence.

## Actual acquisition metadata

For SWISSIMAGE the inspector queries the official [geo.admin identify endpoint](https://api3.geo.admin.ch/rest/services/api/MapServer/identify) with a zero-tolerance EPSG:4326 point, the metadata layer `ch.swisstopo.swissimage-product.metadata`, and the selected `timeInstant` mosaic state. The query exposes `flightyear`, `gsd`, `kbnum`, `colormode` and `bgdi_flugjahr` independently. A selected mosaic time state is never presented as the aerial capture year.

For World Imagery it queries the official [source footprint layer](https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/4) at the centre point, filtering `MinMapLevel <= level AND MaxMapLevel >= level`. Acquisition dates use `SRC_DATE2`, or a validated `SRC_DATE` YYYYMMDD value. The source resolution, reported accuracy, description, provider credits, source block and cache release are displayed separately. A release name is not an acquisition date. Overlapping footprint matches are listed separately instead of claiming a single unambiguous source.

Both metadata queries refer to the view centre at the queried scale, not every pixel across the viewport. URLs are available in the inspector so the original response can be reviewed. Provider failures and empty source footprints produce explicit states; they do not invent capture dates or prevent the imagery layer itself from displaying.

A verified Rhône example at 8.4°E, 46.62°N illustrates the distinction: SWISSIMAGE requested mosaic 2025 reports source flight year 2023 and 25 cm ground sample distance. World Imagery at metadata level 14 reports capture date 2023-08-20, source resolution 0.1 m and a separate 2024 cache release.

## Verified year availability

`public/data/imagery-products.json` records the official [WMTS capabilities](https://wmts.geo.admin.ch/1.0.0/WMTSCapabilities.xml) inspected on 25 November 2026. The SWISSIMAGE Journey Through Time layer advertises 99 numeric mosaic states from 1926 through 2025, with 1928 absent, plus a `current` alias. A 2026 numeric time state was not advertised and is not fabricated. The `current` alias also does not establish a 2026 aerial capture date. The metadata layer defaults to state 2025.

## Tile request ledger

A passive `PerformanceObserver` reads resource timing entry URLs. It records Swiss WMTS paths and ArcGIS tile paths that this page has already requested; it does not intercept SDK calls, monkeypatch networking, download additional imagery, or issue tile probes. Swiss paths use `level/col/row`; Esri paths use `level/row/col`. The original URL is retained alongside the parsed coordinate fields and request timestamp. Memory is bounded to 80 distinct resource URLs, and the panel lists the 24 most recent matching entries.

The ledger is a session observation, not a packet trace or proof that every recorded tile remains visible. Requests served from some browser caches may not produce a new resource timing entry. View-centre metadata supplies capture dates; the tile URL supplies the requested product/time state and actual tile coordinates.

Metadata responses are cached by their complete query URL, including exact point, selected mosaic state or metadata scale. A request ticket rejects responses that arrive after the user has changed products, dates or centres. Failed requests are removed from the cache so they can be retried. `tests/imagery.test.mjs` and `tests/firn.test.mjs` cover date separation, invalid date handling, scale filters, tile coordinate order, stale responses and cache reuse without fetching any image bytes.

Client-side terrain functions and Gries lesson are documented in [methods](methods.md) and [learning model](learning.md). They do not alter or date the imagery source.
