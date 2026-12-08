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

The Imagery card opens a compact source menu: Automatic, SWISSIMAGE, Esri Wayback, or Sentinel-2 cloudless annual mosaics from EOX. Sentinel mosaics use the published WMTS zoom range (10 m imagery); they are composites, not single acquisitions. Available years come from the EOX capabilities document. Credits and the non-commercial licence are shown in the viewer and exports.

History advances once per year, selecting the last Wayback release of that year. The independent imagery selector retains all individual release dates. The next few dates are prepared in a rolling window, with a visible loading/preloading status. Clicking the Data & points or Outline card toggles the corresponding map layer. Unlinking a layer opens its existing independent date selector.

New scene imagery loads at full rendering priority underneath the previous image. Once its layer view finishes updating, the previous image fades away. A cache holds at most 128 decoded tiles on lower-memory devices, or 256 otherwise, and at most four imagery layers. After visible imagery settles, selection prepares nearby dated imagery for the current view with four concurrent requests; long histories continue loading during playback. Selection changes cancel the remaining preparation queue. Reduced-motion preferences disable the fade. Swiss imagery requests stay inside the product's geographic coverage; missing mosaic tiles remain transparent over the contextual basemap.

Swiss hiking trails use the official swisstopo RESTful WMTS capabilities and the scene's matching WGS84 or Web Mercator tile matrix. The 2D fallback uses the published Web Mercator tile endpoint. The network is current and independent of the selected historical date.

Map attribution stays in the footer below the comparison dock. It includes the SDK's data attribution, imagery credits, optional trail credits and the full source register.

## Scene and project exports

The top-bar Export menu offers a PNG, ArcGIS Online scene, GeoLibre project, or QGIS project ZIP. PNG export uses the Maps SDK's `takeScreenshot` through the existing scene capture method and appends the visible attribution.

ArcGIS saving uses OAuth authorization-code authentication, `WebScene.updateFrom`, `WebScene.toJSON` / `fromJSON`, `WebScene.saveAs`, `PortalItem.addResource`, and `WebScene.save`. It creates a new private scene with existing service references and stores dated vectors as GeoJSON item resources; it does not publish additional services. The public OAuth Client ID and portal URL are in `data/sharing-config.json`. The registered redirect is the viewer's directory URL. Its small callback handler forwards the SDK's authorization response to the opener. No client secret is used.

GeoLibre export follows its 0.2.0 project format, including native viewport-paged ArcGIS FeatureServer connections, XYZ imagery, the camera, credits and embedded dated vectors. QGIS export is a ZIP containing `FIRN.qgs`, relative GeoJSON snapshots, a source manifest and instructions. Extract the ZIP before opening the project. Its CRS and extent are EPSG:3857; the source manifest retains the original 3D camera and elevation service. Interactive simulations, meshes and custom client-side shading remain in FIRN.
