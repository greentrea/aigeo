# Learn with Gries

This is an interactive teaching experiment, distinct from the published GLAMOS SSP projections in Futures. The flow experiment uses physical equations and real topography; its parameters have not been calibrated for a predictive Gries forecast.

## Original inputs and clocks

- WGMS glacier **359**, Griesgletscher. FoG **2026-02-10**, [version DOI](https://doi.org/10.5904/wgms-fog-2026-02-10). Original source rows remain in the downloadable glacier record.
- Default measured budget: **2013-09-29 to 2014-09-10**; annual **−0.610**, winter **1.620**, summer **−2.230 m water equivalent**; reported ELA **3000 m**, accumulation-area ratio **0.35**. Annual and winter elevation-band values and source areas supply the lesson profile. Other timeline years choose the nearest profile with both usable annual and winter values and show its actual year.
- The 3D reference is the native **10 m Gries body, reference year 2017**, from [Swiss Glacier Thickness R2020](https://doi.org/10.3929/ethz-b-000434697). The closed surface/bed mesh and original uncertainty remain described in [icebody.md](icebody.md). The 2014 measurement does not turn this into a 2014 surface.
- Gries identity is the explicitly reviewed WGMS/SGI reference-body match. No name or proximity join is performed by the lesson. Photographs keep independent dates and external URLs.

## Anchored mass budget

For each valid elevation band, let `b0` be observed annual net balance, `S0 = max(winter balance, 0)` a winter snow-storage proxy, and `z` the band midpoint. Winter net balance is not total snowfall; the proxy is explicit.

The synthetic positive degree days are:

```text
T0(z) = 800 / 150 − 0.0065 × (z − 2800)       [°C]
D0(z) = 150 × max(T0(z), 0)                   [K day]
D1(z) = 150 × max(T0(z) + ΔT, 0)
```

This is a deliberately simple, uniform 150-day exposure, not meteorological observations. We use illustrative snow/ice melt factors **fs = 0.0035** and **fi = 0.0055 m w.e. / K / day**, following example values discussed by [Vincent & Thibert (2023)](https://tc.copernicus.org/articles/17/1989/2023/). They are not fitted to Gries.

Snow melts first; remaining degree days act on exposed ice:

```text
M(S,D) = min(max(S,0), fs × max(D,0))
         + fi × max(D − max(S,0)/fs, 0)        [m w.e.]
```

For event precipitation `P` in metres water equivalent:

```text
Tevent(z) = 1 − 0.0065 × (z − 2800) + ΔT
solid_fraction = clip((2 − Tevent) / 2, 0, 1)
```

The event phase can alternatively be prescribed as all snow or all rain. The 0–2°C partition and 6.5 K/km lapse rate follow common [OGGM conventions](https://docs.oggm.org/en/stable/mass-balance-monthly.html); they do not use OGGM's complete mass-balance model. The daily melt threshold here is 0°C.

```text
S1 = snow_multiplier × S0 + P × solid_fraction
R = P × (1 − solid_fraction)
rain_heat = R × 4186 / 334000 × max(Tevent, 0) [m w.e.]
b1 = b0 + (S1 − S0) − [M(S1,D1) − M(S0,D0)] − rain_heat
```

The rain term assumes rain at the event temperature cools to 0°C; it excludes refreezing and storm radiation/turbulent fluxes. It does not imply that direct rain heat dominates rainfall-related melt. See [rain-on-snow energy limitations](https://tc.copernicus.org/articles/17/211/2023/).

Reset (`ΔT=0`, snow multiplier 1, no added precipitation, zero model years) reproduces every source band value exactly. Band areas weight the displayed teaching mean. The independently reported glacier-wide measurement remains visible even if rounding or coverage makes it differ from a band-weighted result. Source values are never overwritten.

## ELA and map colours

Net positive annual balance is blue; net negative balance is orange. Grey means missing model support or exposed bed. The reported measured ELA and AAR remain distinct from the teaching profile. Interpolation uses adjacent valid band midpoints only; missing altitude bands and areas beyond the observed profile are not filled.

All zero crossings are retained, including exact-zero endpoint bands. If every valid band is negative, the model does not invent an ELA above the observed range. In 2016 Gries has a reported ELA despite no crossing in the retained band means; these are separate source/derived quantities. White map lines are illustrative intersections of profile zero elevations with **surface triangles only**, not a mapped field ELA. The equilibrium line is an annual balance boundary, not the instantaneous snowline or freezing level.

## Coupled ice flow

The previous independent-column experiment has been removed. Learn now solves two-dimensional shallow-ice mass continuity over the real Gries bed and surrounding valley. Snow/temperature controls change the prescribed annual budget, and a dedicated worker evolves the glacier through transport, thickening, thinning, retreat and advance. The mesh follows bed plus transported thickness over a domain extending beyond the original outline. It does not extrude or scale that outline.

Full governing equations, Glen parameters, finite-volume fluxes, source registration, lake masks, numerical conservation, diagnostic velocities, limits and reproducibility are in [dynamics.md](dynamics.md). The solver explicitly extrapolates end-band gradients when the evolving surface leaves the measured elevation range; this is a model assumption, distinct from the gap-preserving observation display.

## Flow and glacier structures

Actual bed/surface gradients determine ice flux. Surface velocities and their spatial gradients supply flow arrows and principal-extension orientations. Positive extension can favour opening perpendicular to its principal direction; compression alone does not. The mapped strokes are strain diagnostics, not a crevasse inventory or a calibrated fracture model. Full stress, damage, icefall and sérac failure physics are unresolved. No artificial slope/valley-width slider changes the real topography.

## Rendering, export and verification

`learning-model.ts` supplies the observed and perturbed elevation profile. `ice-dynamics.ts` is the metric conservative solver, `dynamics-worker.ts` runs it off the main thread, `dynamics-scene.ts` renders the evolving body and flow, and `learning.ts` manages controls/state. Original source arrays remain unchanged. Experiment exports include the source and reference years, parameters, controls, computed thickness/velocity and budget diagnostics. Every terrain input, processing step and hash is available in `/aigeo/firn/dynamics/gries-provenance.json`.

Verification covers source integrity, exact budget reset, monotonic warming/snow response, snow-first melt, rain heat, gaps/ELA, analytic flow velocity, finite-volume mass closure and positivity, warm/cold transport, lake stopping and genuine geometry outside the original footprint. See [verification](verification.md) and [dynamics](dynamics.md). The available QA browser verifies the live solver and2D fallback but lacks WebGL2 for GPU visual checks.
