# FIRN – WGMS Glacier Viewer

The static application is published from `main` at `/aigeo/firn/` on GitHub Pages.

## Development

`src/` contains the editable TypeScript, recovered from the previously published source map. The existing data files and worker bundles remain beside the application.

```sh
npm ci
npm test
npm run build
```

The build produces `app.js`, its source map, and a content-addressed application bundle. It updates the script and stylesheet versions in `index.html`. Commit the source and build output together. Serve the repository's parent directory locally so that `/aigeo/firn/` resolves correctly.

## Imagery and trails

Imagery playback follows the date range selected in Timeline options. The comparison slider and availability rows share a fixed calendar axis during playback. Measurement and outline dates remain labelled separately from imagery acquisition or publication dates.

New scene imagery loads at full rendering priority underneath the previous image. Once its layer view finishes updating, the previous image fades away. A cache holds at most 128 decoded tiles on lower-memory devices, or 256 otherwise, and at most four imagery layers. After visible imagery settles, selection prepares nearby dated imagery for the current view with four concurrent requests; long histories continue loading during playback. Selection changes cancel the remaining preparation queue. Reduced-motion preferences disable the fade. Swiss imagery requests stay inside the product's geographic coverage; missing mosaic tiles remain transparent over the contextual basemap.

Swiss hiking trails use the official swisstopo RESTful WMTS capabilities and the scene's matching WGS84 or Web Mercator tile matrix. The 2D fallback uses the published Web Mercator tile endpoint. The network is current and independent of the selected historical date.

Map attribution stays in the footer below the comparison dock. It includes the SDK's data attribution, imagery credits, optional trail credits and the full source register.
