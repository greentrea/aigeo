# GeoLernatlas

GIS teaching resources for Swiss geography education. Interface and concise catalogue descriptions: DE, EN, FR, IT.

Open https://greentrea.github.io/aigeo/geolernatlas/ . The globe uses content locations; flags show publisher origin. Global topics and resources without a clear location have separate trays. The classic list is available in the top tabs.

635 resources: 320 place-based resources (351 reference points), 240 worldwide topics, 75 without an established study location. Country/region pins are approximate reference points. Source snapshot and link checks: 8 December 2026. Scope is broad, not exhaustive worldwide.

No build or API key is needed. Serve this directory with any static web server. ArcGIS Maps SDK 5.2.10 is loaded on demand. Browsers without WebGL2 receive an interactive orthographic SVG globe using public-domain Natural Earth land data. The GPU-rendered 3D scene could not be visually tested in the cloud QA browser; SVG navigation, popups, list, search, filters, translations and comparison were verified.

Files: index.html, styles.css, app.js, globe.js, globe-fallback.js; data.js is the concise runtime snapshot; locales/*.json contains translated titles, summaries and concrete goals. catalogue.json preserves research metadata and geography evidence. resource-checks.json and link-checks.json preserve link evidence. Photos are fixed Pexels URLs with photographer/source/licence metadata in photos.json. Original teaching materials remain with publishers; stock photos are illustrative.

Only concrete task-derived learning goals are shown; generic affective and psychomotor claims are omitted. Ratings and Swiss year mappings are editorial guidance, not official endorsement.

Natural Earth source: https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_110m_land.geojson ; public-domain terms: https://www.naturalearthdata.com/about/terms-of-use/ . Pexels terms: https://www.pexels.com/license/ .
