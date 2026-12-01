# Updating every connected source

About → **Data updates** explains each source’s update behaviour. **Check online sources** checks availability; it does not silently replace data. Cross-origin restrictions can prevent browser checks even when a source is working. **Refresh live map layers** clears the app’s session metadata, dated-outline and flight-matching caches and refreshes available service layers. **Reload published app & data** loads the latest published prepared snapshot.

## Reproducible maintainer workflow

From the source checkout (Node22+ and Python3):

```sh
npm run data:update -- --plan
npm run data:update -- --check
npm run data:update -- --apply --groups imagery,outlines,photos
```

To rebuild **all** registered source groups:

```sh
python -m pip install -r scripts/terrain-requirements.txt
npm run data:update -- --apply --groups all
```

This includes live basemap/service checks, FoG/AMCE, GlaThiDa/GlaMBIE, WGI, advertised Swiss imagery states, GLIMS outlines, photo URL/rights metadata and WGMS photo associations, GLAMOS scenarios, native reference bodies, and learning-model terrain/water/input preparation. `public/data/update-policy.json` contains every recipe and assigns every coverage-register product to a source group. Dependencies are included automatically; learning-model rebuilding includes paired bodies and WGMS inputs.

**This command stages the rebuild outside the current checkout.** It downloads the selected pinned source archives or reuses validated reference caches, runs source preparation, rebuilds fast complete records, verifies data, runs all tests and creates the production build. Only a successful staged result is copied back. Failed source downloads, schema/identity changes, photo rights checks, numerical checks, tests or the runtime-size guard stop promotion. Inspect the saved report and retained staging directory to resolve the problem. Preparation does not publish; publish the validated source/build with the normal Site workflow afterwards.

The full workflow can require substantial download/storage space and the raster prerequisites listed above. Fixed historical products (WGI, R2020 ice bodies,2019 valley edition) are rebuilt from their selected releases; “update” does not relabel them as contemporary observations. Reference epochs, licenses, hashes and uncertainties stay in their own provenance records. Live PostgreSQL/DbGate remain linked access methods, not a browser database connection.

## Updating WGMS versions

The check command reports FoG release dates found on the official database-version page. Set the desired verified versions explicitly:

```sh
npm run data:update -- --apply --groups wgms,additional --fog-version YYYY-MM-DD --amce-version YYYY-MM-DD
```

These are placeholders for actual published release dates. Downloads use official versioned archive paths. Separate versions use separate cache files and generated runtime DOI/version constants. The existing ingestion schemas remain strict: a provider schema or identifier change needs a reviewed parser/crosswalk change. Original-value regression tests intentionally stop a rebuild if previously verified values change. Review those changes against originals before updating the regression expectation. Merely finding a newer release or getting HTTP200 does not prove schema compatibility.

## Photo updates and additions

`refresh_photos.py` requests **metadata only** from Commons. It refreshes source-hosted original/preview URLs, credits and recognised open licences for reviewed glacier associations. It preserves reviewed capture dates/precision instead of replacing them with upload dates. NSIDC/institutional references retain their source-specific rights; the official WGMS association index is refreshed by its existing paginated workflow. Source failures and unrecognised rights stop the staged photo update rather than silently removing a photo.

Add a reviewed metadata list with:

```sh
npm run data:update -- --apply --groups photos --import-photo-metadata /absolute/path/to/reviewed-photo-links.json
```

Each entry uses the same format as `/aigeo/firn/photos/manifest.json`: `id`, verified `wgmsId`, `glacierName`, HTTPS `imagePath`, `sourcePage`, `captureDate` (YYYY,YYYY-MM orYYYY-MM-DD), corresponding `datePrecision`, numeric `year`, `credit`, `licence`, HTTPS `licenceUrl`, `provider`, and `identityMatch` explaining the evidence. Unknown dates remain null with precision unknown. Unknown camera locations/directions stay null. New names are never matched automatically by similarity or proximity. This workflow never downloads or hosts image binaries.

The global addition review is recorded in `research/photos/reviewed-global.json`; primary imageinfo responses are retained under `research/photos/global/`. It contains36 links across13 non-Swiss glaciers. Ambiguous Lewis/Wolverine search results were excluded from these additions. The familiar-name sort is editorial, not a measured popularity rank.

## Verification scope

Source probes, dependency resolution, product coverage, metadata import validation and representative staged updates are tested. Heavy full-archive/raster/model rebuilding uses the existing reproducible recipes; it is not run on every page load or asserted to have fetched every source afresh during a UI edit. Each execution reports what it actually completed or failed. Publishing is kept separate from preparation so a failed update cannot replace the live app.

## Wayback archive

The imagery group runs `scripts/refresh_wayback.py` alongside the Swiss capabilities refresh. It freezes every release, retains the original provider URLs and response SHA-256, and updates the coverage register during staged promotion. The browser caches the live release catalogue with that frozen file as fallback. Refresh live map layers resets both source caches. No image files are copied. Publication and capture dates remain separate.
