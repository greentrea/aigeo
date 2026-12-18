# FIRN field views

The GitHub Pages entry at `/aigeo/firn/` loads the photograph comparison. The seasonal and scenario views use `?view=flow` and `?view=future`. Existing hash links such as `#glacier=360&year=2023` still start the ArcGIS app. The separate story lives at `/aigeo/firn/footprints/`. All comparison frames, fonts and game data are served locally. A static HTTP server at the directory containing `aigeo` is sufficient. Run `npm ci` and `npm test` in `firn` for regression tests. The existing build only bundles the ArcGIS entry.

## Image registration

All three maps use Swiss LV95 (EPSG 2056), north up. Bounds below are west, south, east, north in metres. Relative paths refer to this folder.

| Data | Bounds | Pixels |
| --- | --- | --- |
| SWISSIMAGE | 2643850, 1137950, 2648950, 1141150 | 1632 × 1024 |
| Sentinel-2 | 2642700, 1136900, 2651100, 1146900 | 840 × 1000 |
| swissALTI3D relief | 2632000, 1136500, 2658000, 1159900 | 1600 × 1440 |

- © swisstopo, [SWISSIMAGE time journey](https://www.swisstopo.admin.ch/en/timetravel-aerial-images). The seven `media/YYYY.webp` flights use `ch.swisstopo.swissimage-product` WMTS year mosaics in EPSG 3857 at z15 (endpoints) and z14 (intermediate dates), warped once to the common extent. Flight years matched the selected mosaic year in the [flight metadata](https://api3.geo.admin.ch/rest/services/api/MapServer/identify?geometry=2646150,1139950&geometryType=esriGeometryPoint&sr=2056&layers=all:ch.swisstopo.swissimage-product.metadata&tolerance=0&mapExtent=2645150,1138950,2647150,1140950&imageDisplay=1000,1000,96&returnGeometry=false) at all combinations of eastings 2644000, 2645500, 2647000, 2648800 and northings 1138050, 1139450, 1141050. The flight year alone is used. The 2023 survey ended on 10 August, independently of the flight.
- [WGMS FoG 2026-02-10](https://doi.org/10.5904/wgms-fog-2026-02-10), glacier 360. The cumulative changes in `observations.js` come from 72 continuous survey intervals in `../data/glaciers/360.json.gz` since 1950. In the overlapping 1989 and 1990 records the [GLAMOS](https://doi.org/10.18750/lengthchange.2025.r2025) series is retained. See `../tests/field.test.mjs` for the selection and sums.
- GLAMOS Swiss Glacier Inventories [1973](https://doi.glamos.ch/data/inventory/inventory_sgi1973_r1976.html) and [2023](https://doi.glamos.ch/data/inventory/inventory_sgi2023_r2026.html), B36-26. Clip the inventory boundaries to the aerial extent, simplify by 6 m, then plot at 5 m per SVG unit with the origin at the top left. Both overlays stay fixed across flights.
- Contains modified Copernicus Sentinel data (2023). The `observations.js` acquisition IDs resolve at `https://earth-search.aws.element84.com/v1/collections/sentinel-2-l2a/items/{id}`. Each `media/s2-MMDD.webp` frame uses that item's `visual` asset, resampled bilinearly to the common 10 m grid. No blending or interpolation across dates. Selection favours visibility over the main ice. Comparisons include weather, lighting and snow cover changes.
- [NASA MEaSUREs ITS_LIVE v2.1](https://stac.itslive.cloud/collections/velocity-mosaics/items/RGI11A_ANNUAL_2023), 2023 annual mosaic. For each sample transform the centre of the 120 m UTM zone 32N cell and its endpoint displaced by the velocity components to LV95. Store the centre pixel, clockwise screen angle and rounded speed in metres per year. Filter to cells at least 120 m inside SGI 2023 with speed above 20 m/year and reported error under a third of speed. Subsample for readable spacing. Arrow length is constant.
- [GLAMOS Beyond Ice](https://doi.glamos.ch/scenarios/) · Matthias Huss and David Clara, VAW ETH Zurich · [GloGEM](https://doi.org/10.3389/feart.2015.00054) · CC BY 4.0. Snapshot 2026-11-25, `../projections/glaciers/B36-26.json.gz`. For both pathways and each displayed year, reproject WGS84 rings to LV95. Apply the even-odd rule within each tile, union the resulting polygons across tiles to remove overlapping tile buffers, then simplify the boundary by 15 m. Plot at 20 m per SVG unit over © swisstopo swissALTI3D relief. SGI 2023 uses 35 m simplification here. Display area directly from the source time series. Geometry is for visual comparison.

## Emissions and ice

The independent units and model parameters are in `../footprints/model.js`. Country values use `consumption_co2_per_capita` for 2024 from [Our World in Data](https://github.com/owid/co2-data) based on the Global Carbon Budget 2026. CSV SHA-256 is `300fb68fe6b0d514ed7f5cf773df77d7e24a495438d84b76e2f39eba1584a0f7`.

The fictional activity quantities use [DESNZ 2025](https://www.gov.uk/government/publications/greenhouse-gas-reporting-conversion-factors-2025) direct emissions factors and [Poore & Nemecek](https://ourworldindata.org/grapher/ghg-per-kg-poore) food averages. Each annual figure is a population average. Each weekly figure is a partial illustration. Comparisons use separate scales.

[Marzeion et al. 2018](https://doi.org/10.1038/s41558-018-0093-1), Figure 2 and associated text, gives the long-term marginal mass response at the study's 2006–2015 climate. Only annual CO₂ and the CO₂ components of travel and gas use feed the ice calculation. Food CO₂e is excluded. The illustration is global, excluding ice sheets and peripheral glaciers in Greenland and Antarctica. It is independent of the observed retreat at Aletsch.
