# FIRN atlas data

The two Aletsch image sequences are ground layers in the same ArcGIS WebScene. The imagery is draped on the viewer’s contemporary elevation surface. Historical ice thickness cannot be read from the apparent terrain. The camera stays fixed between frames unless the user navigates. Playback advances by image, displaying the real time interval between frames. Each file is loaded on demand after a play action. The application holds at most the current and upcoming media layers.

## Aerial photographs

© swisstopo · [SWISSIMAGE time journey](https://www.swisstopo.admin.ch/en/timetravel-aerial-images). Source WMTS layer `ch.swisstopo.swissimage-product`, years 1950, 1970, 1977, 1986, 1999, 2008, 2014, 2017, 2020 and 2023. These are flight years. The [official metadata](https://api3.geo.admin.ch/rest/services/api/MapServer/identify?geometry=2646150,1139950&geometryType=esriGeometryPoint&sr=2056&layers=all:ch.swisstopo.swissimage-product.metadata&tolerance=0&mapExtent=2645150,1138950,2647150,1140950&imageDisplay=1000,1000,96&returnGeometry=false) show each flight year for that mosaic year on a 4 × 3 grid of LV95 eastings 2644000, 2645500, 2647000, 2648800 and northings 1138050, 1139450, 1141050.

The WMTS images at z15 for the first and last dates and z14 for intermediate dates were registered on a fixed LV95 grid (2643850, 1137950, 2648950, 1141150). Reprojected to EPSG 3857 with common edge trimming to remove rotated corners. Use the `retreat` bounds in `src/scene-sequence.ts`. Apparent changes can reflect shadow, snow and residual georeferencing differences.

## Satellite acquisitions and movement

Contains modified Copernicus Sentinel data (2017–2026). Each image uses an individual Sentinel-2 L2A scene in tile 32TMS. The [Earth Search catalog](https://earth-search.aws.element84.com/v1/collections/sentinel-2-l2a) STAC records can be retrieved at `/items/{id}` with the acquisition IDs listed in `src/sequence-data.ts`. Red, green and blue 10 m reflectance bands were bilinearly sampled to the same 840 × 840 EPSG 3857 grid, centred at LV95 2648640, 1145240. For each channel the same display transform was used for all years, `clamp((reflectance - 0.02) / 0.74, 0, 1)^0.68`. Dates were selected for ice visibility. Clouds and seasonal snow can remain.

The optional dots are **simulated paths** using the [2023 NASA MEaSUREs ITS_LIVE v2.1 annual velocity field](https://stac.itslive.cloud/collections/velocity-mosaics/items/RGI11A_ANNUAL_2023). The model holds that one annual field constant through the entire satellite sequence. These are illustrative particles, not individually tracked ice features. The speed label is the range of rounded speeds at the starting positions. Initial pixels are (380,310), (434,310), (474,310), (420,460), (466,460), (500,460), (420,600) and (460,600). Reproject to EPSG 32632. Integrate vx and vy in metres per year from the containing 120 m cell over 12 equal steps per real acquisition interval (365.25 days per year). Cells along each path had speed over 15 m/year and reported error below one third of speed. Convert resulting locations to longitude and latitude for the scene.

## Mass and volume

Use the selected glacier’s [WGMS FoG 2026-02-10](https://doi.org/10.5904/wgms-fog-2026-02-10) annual balance and area from the same observation, taking the latest complete row at or before the measurement year. Aletsch is WGMS 360, SGI B36-26. Its 2025 observation is from [GLAMOS 2025](https://doi.org/10.18750/massbalance.2025.r2025).

One metre of water equivalent over one square metre has mass one tonne. The volume represents this net mass change as solid ice at an assumed 900 kg/m³. This is an equivalent volume, not a reconstruction of a surveyed ice surface. The 3D object uses real metre dimensions and an illustrative placement. A positive balance is a gain. A local percentage is omitted for a gain, zero change or missing measurements.

## People and emissions

Equal-size comparisons use annual CO₂ averages per person for 2023. Whole populations use aggregate totals for that year. See `src/ice-comparison.ts`.

- National and world consumption-based fossil and industrial CO₂ from [Our World in Data](https://github.com/owid/co2-data), Global Carbon Budget 2026, `consumption_co2_per_capita`. The source CSV has SHA-256 `300fb68fe6b0d514ed7f5cf773df77d7e24a495438d84b76e2f39eba1584a0f7`.
- Income groups from Emily Ghosh, Anisha Nazareth, Guozhong Wang, Sivan Kartha and Eric Kemp-Benedict (2021). [Emissions Inequality Dashboard](https://emissions-inequality.org/about/), Stockholm Environment Institute, CC BY. The [2023 total](https://www.sei-eqtrans-dev.net/api/globalDataByYear/search.php?startyear=2023&endyear=2023) is 37,641.1398 Mt CO₂ and the population is 8,061,876,001. Sum [emissions shares](https://www.sei-eqtrans-dev.net/api/globalHistoricalDataByYear/search.php?startyear=2023&endyear=2023) in the bottom half, top decile and top percentile of global income, then divide the corresponding CO₂ totals by each group’s population. These are modelled income group means. The two providers use independent estimates.
- [Marzeion et al. (2018)](https://doi.org/10.1038/s41558-018-0093-1), Figure 2 and associated text. The additional long-term glacier mass loss for 1 t CO₂ at the model's 2006–2015 climate is 14.8 t (5.5–19.8 t). The sensitivity decreases with warming. The response is global, excluding ice sheets and peripheral glaciers in Greenland and Antarctica. The ratio to the observed net loss is a mass comparison across different scales and time periods. It provides no local causal attribution.


## Country coverage and reduction scenarios

The country selector contains the 120 countries and territories with consumption estimates for 2023. The separate historical comparison covers 220 with cumulative data. Run `python3 scripts/emissions.py /path/to/owid-co2-data.csv` from the FIRN directory to regenerate `src/emissions-2023.json` from the pinned CSV. The table keeps ISO-coded rows and the world denominator. [OWID](https://github.com/owid/co2-data) processes the Global Carbon Budget data (CC BY). The fields used are `population`, `consumption_co2` in Mt, `consumption_co2_per_capita` in tonnes and `cumulative_co2` in Mt.

Annual country share = 2023 consumption CO₂ divided by the corresponding world total. Historical share = cumulative fossil and industrial CO₂ produced within the territory through 2023 divided by the global cumulative total. The global series starts in 1750. Country records may start later. Land-use change is excluded. International aviation and shipping are included in global territorial totals only. Incomplete consumption coverage and differences in accounting prevent the displayed countries from summing to 100%. The historical tab displays emissions only. Applying a constant present-day glacier sensitivity to centuries of emissions would be misleading.

The SEI global income estimates use 2023 population shares and emission shares of 16.550% for the top 1%, 47.075% for the top 10% and 8.420% for the lower half. Income groups overlap national populations. National totals use OWID's published Mt values before per-person rounding. A user-entered footprint represents an illustrative amount of CO₂, excluding other greenhouse gases. Shared links include the selected scenario and any custom footprint.

For one hypothetical year the avoided CO₂ is the starting footprint times the cut fraction. Apply the same 2018 sensitivity and model range to this difference to estimate the long-term global response. The remaining annual budget is the per-person starting footprint times the remaining fraction. The one-tonne challenge uses a hypothetical 10 t footprint cut by 10%. No part of the calculation partitions the local observation or forecasts this glacier's next annual change.

## 3D geometry

ArcGIS Mesh local coordinates are metres in an east-north-up plane above the terrain. The Aletsch illustration is centred at 8.0742° E, 46.4508° N. Other sites use their WGMS location. A drop represents solid-ice volume. Its tessellated frusta are integrated and scaled before a horizontal plane splits the exact highlighted volume. For cubes the highlighted corner edge scales with the cube root of the fraction. Paired volumes share a baseline and camera distance. Changing annual observations keeps the camera fixed. Tests integrate the meshes independently using signed tetrahedra. Visual comparisons are excluded from exported observation layers.
