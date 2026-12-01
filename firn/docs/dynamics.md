# Gries: physically based ice-flow experiment

The Learn page evolves a glacier by **ice-mass continuity and two-dimensional shallow-ice flow**, using real bed and valley topography. It replaces the former independent-column experiment. The numerical surface is `bed + evolving thickness`; the model transfers ice between cells and can occupy terrain outside the original glacier outline. No polygon is scaled or uniformly extruded.

This is a reduced, isothermal, no-slip sensitivity model. It has not been calibrated to Gries velocity observations or validated as a historical hindcast. Published GLAMOS/GloGEM scenarios remain a separate product in Futures.

## Real inputs and independent clocks

| Input | Implemented use | Epoch / coordinates / access |
|---|---|---|
| Swiss Glacier Thickness R2020, [Grab et al.](https://doi.org/10.3929/ethz-b-000434697) | Distributed bed and thickness; Gries WGMS359 / SGI B45-04 | Reference geometry **2017**, source native10m; EPSG:2056 / LN02; CC BY4.0 |
| swisstopo [swissALTI3D](https://www.swisstopo.admin.ch/en/height-model-swissalti3d) | Real valley terrain beyond the source footprint | **Edition2019**, 45 versioned 2m COG tiles; LV95 / LN02; edition is not an established acquisition date |
| [Copernicus GLO-30 Public](https://registry.opendata.aws/copernicus-dem/) | Only cross-border terrain gaps, where the Swiss source has no coverage | AWS **2021 release**, multi-date DSM, WGS84 / EGM2008; exact N46/E008 COG URL and SHA256 retained |
| [OpenStreetMap](https://www.openstreetmap.org/copyright) standing water | Exclude Griessee and other mapped water surfaces from the model domain | Snapshot retrieved2026-11-27; original way IDs and query URL retained; ODbL1.0 |
| [WGMS FoG2026-02-10](https://doi.org/10.5904/wgms-fog-2026-02-10), original GLAMOS measurements | Elevation-dependent annual/winter mass budget, independently reported ELA and AAR | Default budget **2013-09-29 to2014-09-10**; annual−0.610m w.e., reportedELA3000m, AAR0.35 |

The 2014 measured budget does not establish a 2014 glacier surface. The simulation starts from the 2017 reference geometry and repeats a prescribed hypothetical climate. Model years are elapsed experiment time, not dates or predictions for actual future calendar years.

The [full provenance](../dynamics/gries-provenance.json) lists every valley tile URL, STAC properties, file hash, water source, registration diagnostic, source raster hash and delivery hash. Source raster pixels outside the current glacier do not provide subglacial bathymetry. A lake surface is never used as a lake bed. The exact water geometry snapshot is published in `/aigeo/firn/dynamics/water-snapshot.json`; preparation reuses it by default and verifies the pinned terrain hashes. Intentional updates require `--refresh-input-snapshot`.

## Reproducible preparation

```sh
python scripts/fetch_icebody_sources.py --cache /path/to/body-research
GLACIER_TERRAIN_PYTHON_DEPS=/path/to/installed/python/dependencies \
python scripts/prepare_gries_dynamics.py \
  --inputs /path/to/body-research/inputs.json \
  --cache /path/to/source-tile-cache
node scripts/check_dynamics.mjs 50
```

`numpy`, `rasterio` and `pyproj` are required; source fetch is ordinary HTTPS. No credentials or ArcGIS publishing service are required. The executable preparation:

1. Selects Gries from the explicitly reviewed WGMS/SGI source match and records original hashes.
2. Queries the official STAC API for swissALTI3D edition2019 and retains actual 2m EPSG2056/LN02 tile assets intersecting the 7km by7km domain.
3. Area-averages valley tiles to aligned10m cells. The paired release2019 source surface has precedence where valid; source ice cells are overwritten with the actual distributed bed and thickness.
4. Reprojects Copernicus horizontally, then fills Swiss data gaps only after a robust local vertical registration on ice-free overlap above2200m, slope<0.5. The median offset is **−0.078m**, residual NMAD **1.616m**, using **80,464** overlap samples. This is a local offset alignment, not a formal EGM2008→LN02 transformation or date correction. DSM vegetation/snow, steep-slope and geolocation errors remain limitations.
5. Rasterizes closed, verified OSM standing-water polygons with all-touched exclusion. Griessee way27183051 is explicitly required. Water and unsupported boundaries are not assigned invented bed heights.
6. Conservatively block-averages thickness, including margin zeros, to a **50m** metric grid. Bed averages use valid source samples. Domain bounds: **2665500,1140500,2672500,1147500** in EPSG2056. There are **19,600** cells; **18,868** active and732 water cells.
7. Verifies that all original ice volume is retained: **253,048,913.28125m³**. This is the source raster integral, distinct from the native sample-centre mesh volume, whose boundary convention is separately documented.
8. Publishes a small compressed numerical grid and metadata. Model/display horizontal coordinates are transformed to EPSG3857; native metric spacing and source heights remain the basis of physics.

## Flow equations

Let `H` be ice thickness, `B` bed elevation and `S=B+H` surface elevation. The solver applies:

```text
∂H/∂t = b_ice(S) − ∇·q
q = −D ∇S
D = [2 A / (n+2)] (ρg)^n H^(n+2) |∇S|^(n−1)
```

Parameters are **n=3**, **A=2.4×10⁻²⁴Pa⁻³s⁻¹**, **ρ=900kg/m³**, **g=9.81m/s²**, and **31,556,926s/year**. A is a standard temperate-ice example; it is not a fitted Gries parameter. Basal sliding is zero. The equations and limitations follow [OGGM's ice-dynamics documentation](https://docs.oggm.org/en/stable/ice-dynamics.html), its [parameter guidance](https://docs.oggm.org/en/latest/faq.html), and the steep-terrain mass-conservation problem discussed by [Jarosch, Schoof & Anslow2013](https://doi.org/10.5194/tc-7-229-2013). This implementation is an original first-order finite-volume solver, not a port of their second-order MUSCL scheme or of OGGM.

### Staggered finite-volume fluxes

For each adjacent pair of valid cells:

- Surface gradients are computed on a staggered grid, including a transverse-gradient estimate.
- The face bed is `max(B_left,B_right)`. Face thickness averages neighbouring ice thickness, capped by the donor surface height above the face bed. This preserves the analytic uniform inclined-slab flux while preventing transport through an obstructing bare-bed step. A bare higher bed cannot act as an ice donor.
- The same signed flux is subtracted from the donor and added to the receiver. Domain boundaries are no-flux.
- Adaptive explicit steps use `dt ≤0.18 dx² / max(D)` and at most0.1year.
- Surface balance is applied first. The donor's total outgoing flux is limited by its available ice. This guarantees positivity without silently losing overdrawn mass. Only floating-point roundoff is clipped; non-finite flux or significant negativity raises an error.

The code continuously records accumulation, ablation and volume. Mass closure is:

```text
error = V(t) − V(0) − accumulated_ice_volume + ablated_ice_volume
```

Internal flux must cancel from this global budget. A current positive surface budget does not force an immediate terminus advance: the finite transport time and initial geometry matter.

### Margins and advancing ice

Ice can flow into initially empty valid valley cells. Surface balance acts only on existing ice: the model does not spontaneously nucleate distant glaciers on empty high ground. For thin margin cells, an effective covered fraction `min(1,H/5m)` weights surface mass balance. This explicit subgrid regularization avoids instant full-cell snowfall on infinitesimal diffusive tails. The5m scale is a numerical/model assumption requiring sensitivity testing, not an observed physical threshold.

A surface mesh displays cells with H≥0.5m. Area diagnostics use H≥1m; down-valley reach uses H≥2m along a fixed, topography-derived high-to-low reference axis. These are **50m grid diagnostics**, distinct from WGMS measured area and front variation. Thin disconnected remnants can affect the reach diagnostic; it is not a surveyed terminus line.

When newly occupied ice reaches a mapped lake, unsupported terrain or the numerical boundary, the experiment stops and displays the reason. No lake-bed extrapolation, calving law or unobserved advance over water is substituted.

## Climate and ELA

The original [anchored surface-budget calculation](learning.md) retains the real source annual/winter profile and adds explicit temperature/snow/rain anomalies. Within the observed range, adjacent band means are linearly interpolated. As ice changes height or advances below the measured range, the first/last two band gradients are **explicitly extrapolated**. A missing internal band causes an unsupported-forcing error. This extrapolation differs from the observation charts, which never interpolate missing observations.

Surface mass balance in m water equivalent is converted to ice-equivalent volume with1000/900. Accumulation is stored as ice equivalent immediately; snow/firn compaction is not resolved. Positive/negative colour denotes annual net gain/loss, independently of the sign of local surface-height change, which also depends on flux divergence.

Reported ELA/AAR remain measured quantities. The white model zero line is the intersection of the prescribed budget zero elevation with the computed surface. It is not an observed snowline or the0°C air level. Multiple/no profile crossings remain explicit.

## Velocity and structures

Cell velocities are derived from surrounding fluxes divided by local thickness. For no-slip Glen n=3 deformation, surface velocity is **1.25× depth-averaged velocity**. Map arrows show direction; their display lengths are scaled for legibility rather than drawing a literal one-year displacement.

Velocity gradients give a 2D symmetric strain-rate tensor. Positive largest principal extension above a **0.002/year display filter**, on cells with at least10m ice, draws a stroke perpendicular to extension. These are computed extension/orientation diagnostics. They are not validated crevasses, cracks of a measured depth, or sérac failure predictions. The model does not solve fracture propagation, longitudinal stresses, lateral drag or calving. See [structural glaciology](https://doi.org/10.1029/2021RG000743).

## Rendering, interaction and performance

The solver runs in a dedicated Web Worker, while the ArcGIS scene remains interactive. The worker publishes yearly state snapshots; map rendering is throttled. Changing climate terminates the previous worker and reruns the same reference initial condition under the new forcing. Run, stop, reset, elapsed model time and source/derived quantities are visible. The URL retains source year, controls and horizon; exported JSON includes the computed thickness/velocity state and all parameters.

The ArcGIS mesh is rebuilt from the evolving height field over the entire supported domain, with computational closing bed/side faces. It has no fixed original-outline constraint. A separate source bed/valley mesh makes the local geometry align exactly. A two-dimensional relief-and-flow fallback uses the **same model states** when WebGL2 is unavailable. The original full native10m reference mesh, native cross-section, uncertainty and terrain transparency are integrated into Learn. The former Ice body tab and three lesson stages have been removed. The 10m reference and 50m experiment are views of the same source glacier, with their resolution and independent dates labelled.

## Verification and practical limits

`tests/dynamics.test.mjs` checks analytic inclined-slab velocity, conservative transport on steep irregular terrain, positivity, density conversion, bare-bed barriers, no unrelated nucleation, fractional margins, lake stopping, explicit profile extrapolation, real-source volume, warm/cold responses and geometry outside the initial footprint. `scripts/check_dynamics.mjs` records three executable50-year runs in [validation-scenarios.json](../dynamics/validation-scenarios.json).

In the strong prescribed **−2°C /150% winter-storage** example, model volume grows and the down-valley reach advances about285m by year47; 5 newly occupied ≥1m ice cells lie below the model ELA. This strong example stops at the numerical domain edge before its requested50-year horizon. Warm forcing reduces volume. These are diagnostic experiments, **not observations or calibrated forecasts**. Reported mass residuals are below0.002m³ relative to hundreds of millions of cubic metres of ice. This verifies numerical closure, not geophysical prediction skill.

Known omissions: basal sliding, higher-order and full-Stokes stresses, lateral drag, ice temperature evolution, firn densification, avalanche redistribution, debris/radiation effects, bed evolution, calving, neighbouring glacier coupling, and climate/parameter uncertainty ensembles. Bed inversion and terrain-registration uncertainty are documented but not propagated. At50m, individual crevasses and icefall blocks are unresolved. A predictive Gries model would require independent velocity calibration, historical surface/terminus hindcasts and resolution/parameter sensitivity analysis. GPU rendering could not be visually checked in the available WebGL2-limited QA browser; the running solver and2D fallback were verified interactively.

## Attribution and reuse

The combined numerical grid preserves separate source terms: Grab etal./ETH/GLAMOS CC BY4.0; © swisstopo free geodata with attribution; Copernicus DEM licence; © OpenStreetMap contributors ODbL1.0. The provenance includes original URLs and hashes. Do not relabel the combined product as an unrestricted single-source measurement.

Produced using Copernicus WorldDEM-30 © DLR e.V.2010–2014 and © Airbus Defence and Space GmbH2014–2018 provided under COPERNICUS by the European Union and ESA; all rights reserved. The organisations in charge of the Copernicus programme by law or by delegation do not incur any liability for any use of the Copernicus WorldDEM-30. [Copernicus licence](https://documentation.dataspace.copernicus.eu/APIs/SentinelHub/Data/DEM/resources/license/License-COPDEM-30.pdf).


## Unified Learn interaction (30 November 2026)

Learn now combines the dated reference anatomy and one Gries experiment. Six prepared Swiss glaciers retain their full native 10m geometry; other glaciers state the missing geometry inputs. Only Gries has the prepared extended-domain flow grid. Selecting another glacier keeps Learn open and navigates to its location.

The causal sequence is climate → surface mass balance → mass continuity and gravitational ice transport. Temperature and winter snow storage are the main controls. Winter balance is a storage proxy, not an observed snowfall amount. Optional additional annual precipitation and phase feed the same surface-budget calculation under Sources & assumptions. These are not separate simulations. Published GLAMOS SSP scenarios remain in Futures.

A small source-year selector chooses a measured annual elevation-band profile and shows the actual interval. Geometry stays explicitly dated2017; the valley edition remains2019. Opening Learn prepares only model year0. Changing controls updates the inexpensive imposed profile and ELA, pauses any calculation, and keeps the previous computed map with a pending-input label. Only Run applies changed climate, resetting to the reference; unchanged inputs can Resume. Reset restores the original inputs and year0. Model years are elapsed hypothetical time, never calendar forecast years. Export keeps applied inputs and pending controls separately.

The worker receives the grid once per lesson visit and retains the solver for Pause/Resume. Integration is split into at most24 numerical steps per event-loop task, preserving the original annual integration boundaries and Float64 thickness. The tested pause/resume result is exactly equal to the previous solver. Frames update local text nodes; they no longer rebuild the global timeline or source register. Connectivity and ArcGIS mesh buffers are reused while occupied cells are unchanged, with full topology rebuilt when margins change. Source-level Float64 positions, colours and every surface, bed and wall triangle are unchanged. The fallback reuses its raster buffer and resizes only when dimensions change.

Unchanged imagery metadata announcements now skip queries and DOM work. Status-only changes retain existing metadata without a loading flash; closed inspector details are rendered when opened. Cached viewport matches avoid duplicate source announcements. These optimisations do not remove source records, mesh vertices, raster resolution or solver accuracy. Benchmark: `node scripts/benchmark-learning.mjs --save`; output in [learning-benchmark.json](learning-benchmark.json). It measures CPU mesh preparation only, not network latency or GPU frame rate.
