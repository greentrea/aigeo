# Photographs: external originals and dated provenance

The curated manifest at `public/photos/manifest.json` contains real photographs linked directly to their original source-hosted image URLs. The former local JPEG copies were removed. `imagePath === originalImageUrl` for every curated record. Main gallery images and “open original” links retain the full-quality source URL; `thumbnailUrl` is a separate, verified source-hosted preview for catalogue cards. No image bytes were downloaded during this revision.

Counts are derived from the manifest in the application. At the 25 November 2026 metadata snapshot, it contains 109 curated references: 13 retained original-source references and 60 additional Swiss photographs across 18 Swiss glaciers. The separate WGMS source index supplies 536 official glacier–photo associations. Do not hardcode these counts into the interface.

## Source and identity checks

The 60 additions were selected from original Wikimedia Commons imageinfo metadata, including file descriptions, capture dates, original URLs, photographer credits, dimensions, file sizes and individual licences. Their exact WGMS identifiers were checked against the FoG 2026-02-10 catalogue with country CH. Identity uses curated source descriptions and canonical glacier categories rather than proximity or guessed identifier matches.

The additions cover Rhone, Grosser Aletsch, Gries, Findelen, Gorner, Morteratsch, Trift/Gadmen, Trient, Tsanfleuron, Plaine Morte, Allalin, Fiescher, Zinal, Rosenlaui, Claridenfirn, Damma, Hufi and Stein. Plaine Morte's complete glacier is WGMS 4630, separate from its Raetzli tongue (434). Trift is explicitly the Gadmen glacier (446), not another similarly named glacier.

Every record retains `sourcePage`, `credit`, `licence`, `licenceUrl`, `provider` and `dateSource`. Commons originals and previews remain on Wikimedia's servers. The three retained NSIDC photographs use their verified archive image URL as a preview fallback because no smaller source-hosted preview was verified; their originals remain unchanged. NSIDC-specific rights are retained rather than being replaced by a blanket CC licence.

## Temporal treatment

Capture dates come from the original file-description capture-date metadata, not the upload timestamp or a filename. The Swiss additions span 1855–2026; four provide a year only, five a month and year, and 51 an exact day. Partial dates remain partial: `1974` with precision `year`, or `1991-08` with precision `month`. No day or month is fabricated to fill gaps.

Photographs provide dated visual context, not measured glacier geometry. Different images are not assumed to share a camera pose or form a registered repeat-photography pair. A photograph of a crevasse is not a georeferenced or hazard-validated crevasse feature. A meltwater photo is not a glacier-wide mass-balance measurement.

## Previews and original quality

Preview URLs were obtained directly from Commons `imageinfo` using `iiurlwidth=160`; they were not reconstructed or downloaded. The provider may return a thumbnail URL from its own size bucket (for example a path containing 250px while reporting 160px display metadata). Use the returned URL unchanged. A preview is for a catalogue card only. The gallery continues to load `originalImageUrl` from its original source at full published quality.

Use lazy loading, show the capture-date precision and preserve the source/rights controls. Remote hosts may fail or limit requests; the application should present an image-loading error with a link to the original archive page instead of substituting unrelated imagery.

## Checks

`tests/photos.test.mjs` verifies external-original invariants, source/rights fields, separate thumbnail URLs, uniqueness, date precision and absence of copied photo binaries in `public/photos`.

## Global URL expansion and refresh

The curated manifest now holds109 URL-only entries, with36 additional links for13 non-Swiss glaciers. Explicit reviewed associations and capture dates are in `research/photos/reviewed-global.json`; original Commons imageinfo responses are in `research/photos/global/`. Selected examples include Athabasca, Franz Josef/Kā Roimata o Hine Hukatere, Fox/Te Moeka o Tuawe, Tasman/Haupapa, Khumbu, Gangotri, Vatnajökull, Skaftafellsjökull, Grey, Upsala, Mendenhall, Exit and Storglaciären. Ambiguous Lewis and Wolverine search results were excluded; no identity was assigned from a similar name alone.

`refresh_photos.py` refreshes metadata and external URLs without requesting image bytes. New capture dates and identities require reviewed metadata; upload timestamps never replace capture dates. Full procedure: [updates](updates.md).
