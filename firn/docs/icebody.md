# Closed glacier ice bodies at native resolution

The ice-body assets combine the published ice surface, a spatially varying modelled glacier bed, and margin faces that close the masked domain. They depict an ice volume rather than a mean-thickness extrusion or a raster drape.

## Sources and identity

**Swiss Glacier Thickness – Release 2020**, ETH Zurich / Grab et al. Dataset DOI: [10.3929/ethz-b-000434697](https://doi.org/10.3929/ethz-b-000434697). Publication: Grab et al. (2021), *Ice thickness distribution of all Swiss glaciers based on extended ground-penetrating radar data and glaciological modeling*, DOI: [10.1017/jog.2021.55](https://doi.org/10.1017/jog.2021.55). The dataset licence is **CC BY 4.0**. Surface elevations are based on **© swisstopo**.

The paired source rasters are `IceThickness`, `GlacierBed`, `SwissALTI3D_r2019`, three-band `ReferenceYear`, and signed asymmetric thickness uncertainty. The model combines GPR observations with the GlaTE and ITVEO glaciological inversions. The continuous bed and thickness distributions are model outputs; each mesh vertex is not a direct radar observation.

| WGMS ID | Published inventory name | SGI identity |
|---|---|---|
| 473 | Rhonegletscher | B43-03 |
| 360 | Grosser Aletschgletscher | B36-26 |
| 359 | Griesgletscher | B45-04 |
| 389 | Findelgletscher | B56-03 |
| 391 | Gornergletscher | B56-07 |
| 1673 | Vadret da Morteratsch | E22-03 |

These are explicitly reviewed matches of published WGMS identities and Swiss Glacier Inventory names, supported by geographic consistency. The manifest retains identity evidence and the manual review status. No automatic proximity join or source-provided crosswalk is claimed.

## Geometry and source quality

All inputs must have the same dimensions, geotransform and native EPSG:2056 coordinate reference system. The source resolution is **10 m**, with **LN02 heights (EPSG:5728)**. The builder rejects unaligned or coarser inputs. It preserves source samples and numerical values without resampling, decimation, smoothing or mean-thickness extrusion.

Each valid positive-thickness native pixel centre can contribute a top and corresponding bed vertex. Squares with four valid corners are triangulated into two upward-facing triangles; squares with three valid corners retain their supported triangle. Bed faces use the same horizontal vertices and reversed winding. Outward-facing margin walls connect the paired surface and bed along every boundary. Disconnected triangle fans touching at one point receive separate topological vertices so each component remains manifold.

The computational boundary follows supported pixel centres and can lie up to one native grid cell inside the raster footprint. Isolated source samples without enough valid neighbours are counted but receive no invented geometry. Retained source-sample fraction, mesh area, native grid volume and mesh-to-grid volume ratio are recorded for every glacier. Side walls close the source model; they do not assert that each margin is a surveyed vertical cliff.

Positions are transformed horizontally from LV95 to EPSG:3857 for the globe. Source LN02 heights remain unchanged. No vertical shift to Esri World Terrain is invented. Context terrain may differ in epoch, resolution or datum, so underground inspection and context controls are needed to inspect the bed and sides.

## Dates and uncertainty

The geometry refers to the **per-pixel inventory epochs**, represented by mode, oldest and youngest acquisition-year bands. The 2019 surface-model edition and 2020 dataset publication are not acquisition dates. Missing year values remain null. Selecting a different monitoring year does not invent a different local glacier body.

Uncertainty is retained as published signed offsets in metres. Lower thickness is `H + uncertaintyMinus`, where the lower deviation is negative; upper thickness is `H + uncertaintyPlus`, where the upper deviation is positive. No confidence level is inferred and source offsets are not silently clipped or converted into a symmetric interval.

The manifest's lightweight cross-section is an exact east-west source raster row through the maximum model-thickness cell. Distances are native 10 m steps; surface, bed and thickness are raw values. Gaps remain null rather than becoming fitted curves. The preview can therefore show the real source model without WebGL.

## Loading and chunk schema

`public/icebody/manifest.json` supplies the available bodies, source attribution, bounds, dates, uncertainty statistics, quality information, source hashes, a small cross-section and selected-body chunk URLs. Full geometry loads only on glacier selection. Every gzip chunk is below 8 MiB. Original triangles are partitioned between chunks; shared canonical vertices retain identical positions. Internal seams receive no artificial walls and no level-of-detail reduction.

Each chunk contains:

- `spatialReference: {wkid: 3857}`.
- `positions`: flat numeric x/y/z values, top vertices followed by matching bed vertices.
- `components`: `top`, `bed` and `sides`, each containing flat triangle face indices.
- `vertexData`: source thickness, actual surface-minus-bed thickness, inventory mode/oldest/youngest year and signed uncertainty offsets. Arrays describe the top vertices and their paired bed vertices.
- `metadata`: native 10 m resolution, LN02 datum, top-vertex count and global canonical vertex IDs for welding seams.

The union of each glacier's chunks forms the closed body. A rendering chunk remains open at its internal seams.

## Verification and reproduction

Construction verifies matching grids, native spacing, positive physical thickness, upward-facing top triangles, simple boundary loops, and exactly two incident faces at every full-body edge. Signed volume is calculated in **native metric LV95**, avoiding Mercator area distortion, and checked against the triangle-area integral of top-minus-bed thickness. Differences between source thickness and source surface-minus-bed are reported separately.

The independent verifier checks the actual published files: gzip SHA-256, finite positions, valid indices, coincident canonical seam coordinates, all welded edge incidences, positive top/bed thickness, source thickness residuals, cross-section steps and gaps, triangle counts and physical volume after inverse projection to LV95. Results are written to `public/icebody/audit.json`.

```bash
python -m pip install numpy rasterio pyproj
python scripts/fetch_icebody_sources.py --cache /tmp/glacier-observatory-sources
python scripts/build_icebody.py --inputs /tmp/glacier-observatory-sources/inputs.json
python scripts/verify_icebody.py
```

The source fetcher uses official ETH HTTP byte ranges to read ZIP central directories and exact selected member bytes. Every extracted member is checked against its ZIP CRC32; source TIFF bytes remain unchanged. It avoids downloading the complete multi-gigabyte Swiss-wide archives. Whole-archive MD5 values are source metadata; selective extraction does not independently rehash the complete archives.

## Regenerated model checks

| Glacier | Native samples | Mesh triangles | Volume (km³) | Mode-year range | Retained samples |
|---|---:|---:|---:|---|---:|
| Rhonegletscher | 146,405 | 585,648 | 1.4545 | 2016–2016 | 99.9918% |
| Grosser Aletschgletscher | 785,000 | 3,140,016 | 11.5439 | 2008–2017 | 99.9892% |
| Griesgletscher | 45,966 | 183,804 | 0.2524 | 2017–2017 | 99.9695% |
| Findelgletscher | 138,689 | 554,748 | 1.0168 | 2015–2015 | 99.9986% |
| Gornergletscher | 412,374 | 1,649,316 | 3.7302 | 2010–2015 | 99.9724% |
| Vadret da Morteratsch | 149,339 | 597,176 | 0.9144 | 2009–2015 | 99.9571% |

All six delivered bodies passed the independent encoded-file edge-closure, signed-volume, thickness, cross-section and hash checks. Volumes describe the source inventory epochs, not a present-day estimate.

## Lossless delivery encoding

Original JSON chunks remain in the source checkout. Run `python scripts/pack_icebody.py` after mesh preparation. Published chunks use IEEE754 Float64 coordinates/attributes and UInt32 indices, lossless byte shuffling and gzip. NaN is reserved for restoring original nulls; source JSON contains no NaN values. The module worker reconstructs exactly the original arrays and transfers full-precision render buffers. Every decoded field is compared with the original JSON in the test suite; no vertex, triangle or precision is removed.

`python scripts/verify_icebody.py` audits either the original or packed format. The manifest records both original-source and delivered hashes. The static build excludes superseded JSON copies from delivery. Reproduction order: fetch rasters → build meshes → pack arrays → verify geometry → build application.

## Reveal beneath terrain

Reveal glacier beneath terrain opens the dated source reconstruction, fades the terrain, imagery and map overlays to 20% of their original opacity, and keeps the reconstruction fully opaque. The Background transparency slider ranges from 50% to 100%; using it also activates the reconstruction. The camera targets the actual glacier centre and source elevation range. Restore map layers returns original opacities and ground navigation constraints. Source geometry and scientific values are unchanged. Loading failures also restore the previous appearance; loading can be cancelled.
