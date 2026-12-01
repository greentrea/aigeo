# Loading without data reduction

The source observations, imagery resolution and native 10 m ice-body vertices are preserved.

1. Start the ArcGIS component and source requests concurrently. Detailed glacier records no longer block scene initialization.
2. Package 568 monitored/curated/showcase glaciers individually, losslessly. Other glaciers retain the complete original source buckets. Both paths decode to the same source record. Reproduce with `python scripts/build_fast_data.py`.
3. Decompress and parse gzip responses in a module worker. Ice-body coordinate and index arrays transfer as full-precision typed arrays; the UI does not parse those large JSON payloads.
4. Keep bounded in-memory glacier and source caches. Concurrent selections of one glacier share the same request.
5. Load optional GlaThiDa survey metadata, WGI, GLAMOS and ice-body geometry only when requested. Load model geometry in two parallel chunk streams; retain all native triangles.
6. Reuse an existing Swiss imagery layer when its mosaic state is unchanged. Repeated observation clicks no longer destroy the tile cache.
7. Use original-host thumbnails in the catalogue and original-host full image URLs in the gallery. No image copies or quality substitutions are introduced.
8. Debounce temporal scene requests and reject stale model/source responses.

Rhone's complete source record is 66,521 gzip bytes rather than the 2,741,506-byte source bucket, a 41.2× transfer reduction. This is a payload measurement, not a claim of a 41× whole-app speedup. SDK, remote terrain, imagery and device GPU capability still affect startup.

The complete mesh payload changes losslessly from148,802,169 to47,816,121 gzip bytes. Full GlaThiDa point rows use equivalent column-packed arrays:46,492,799 to44,830,261 bytes; row order, identifiers, strings, units and nulls reconstruct exactly. Reproduce the latter with `python scripts/pack_thickness.py`. Original JSON sources remain in the checkout and only their equivalent packed representations are published. The former surface derivatives are excluded from the build because that interface was retired at the user's request.

Identical surface/bed x/y coordinates are stored once and restored into both vertex sets. Full Float64 values remain unchanged; this is structural deduplication, not spatial simplification.


## Learn calculation and rendering

One persistent worker per lesson visit retains the prepared50m grid. Opening prepares year0; changed inputs do not start decades of computation. Pause/Resume runs cooperatively, at most24 numerical steps per task, retaining the original solver and integration boundaries. No physics grid or native10m geometry is reduced.

Local text nodes update from snapshots. Global timeline/source panels are not rebuilt for each frame; Learn does not populate a hidden history slider. Surface connectivity and ArcGIS mesh buffers are reused while the occupied mask is identical. Retreat/advance rebuilds the full appropriate topology. The fallback reuses its image buffer and canvas dimensions. Unchanged imagery source contexts skip metadata and DOM work, and hidden inspector details render on opening. Repeated view matches do not announce unchanged layers twice.

Run `node scripts/benchmark-learning.mjs --save` for the reproducible mesh CPU benchmark. The checked result is3.181→0.100ms per unchanged-occupancy frame (31.9×). It does not measure whole-app loading, changed-margin frames, service response time or GPU performance. Numerical and full-mesh equivalence tests remain required.
