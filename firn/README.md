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

## Aletsch in the atlas

The homepage opens WGMS glacier 360 in the existing ArcGIS scene. The two Play buttons start with oblique views of the terminus (ten SWISSIMAGE flight years from 1950 to 2023) and moving ice upstream (ten individual Sentinel-2 acquisitions from 2017 to 2026). The optional tracks simulate flow with the 2023 ITS_LIVE field held constant. Use the scene tools to zoom or tilt. Dragging pauses the sequence. Reset returns to its initial view. Close playback or press Escape to restore the previous camera and profile. The timeline menu also contains the original linked playback, with filters for dates through 2014 and from 2015 onward.

Open **Ice loss** to explore the selected glacier. The four views separate local measurements from estimates about global emissions. The original `footprints/` link still opens the same profile.

- [Glacier](https://greentrea.github.io/aigeo/firn/#glacier=360&tab=impact&year=2025) shows a real-scale drop or cube of solid ice. Switch years to compare the net mass at the same camera distance.
- [People](https://greentrea.github.io/aigeo/firn/#glacier=360&tab=impact&ice=people&group=top&people=1000) puts 1,000 people with a Swiss average footprint alongside 1,000 with the mean footprint of the world's highest-income 1%. Choose one person, equal groups, or whole populations.
- [Countries](https://greentrea.github.io/aigeo/firn/#glacier=360&tab=impact&ice=countries&country=CHE) separates one year's consumption CO₂ from cumulative territorial emissions. Historical shares refer to emissions alone.
- [Act](https://greentrea.github.io/aigeo/firn/#glacier=360&tab=impact&ice=action&target=CHE&people=all&cut=50) starts this example with a hypothetical 50% reduction in Switzerland's annual footprint. The slider changes the gold fraction by volume. Try a personal footprint, compare collective action, or open the one-tonne challenge.

Only the Glacier view shows local mass balance. The other volumes illustrate the eventual worldwide glacier response to a single year of emissions. No share of observed melting is assigned to individuals or countries. See [data sources, methods and limitations](imagery/README.md).

## Imagery and trails

Imagery playback follows the date range selected in Timeline options. The comparison slider and availability rows share a fixed calendar axis during playback. Measurement and outline dates remain labelled separately from imagery acquisition or publication dates.

The Imagery card opens a compact source menu: Automatic, SWISSIMAGE, Esri Wayback, or Sentinel-2 cloudless annual mosaics from EOX. Sentinel mosaics use the published WMTS zoom range (10 m imagery); they are composites, not single acquisitions. Available years come from the EOX capabilities document. Credits and the non-commercial licence are shown in the viewer and exports.

History advances once per year, selecting the last Wayback release of that year. The independent imagery selector retains all individual release dates. Play starts with the current imagery and buffers one upcoming image; it does not wait for the full archive or prepare every year in the 3D renderer. The preview targets 2.5 frames per second when its next image is ready and holds the previous image if more loading is needed. Clicking the Data & points or Outline card toggles the corresponding map layer. Unlinking a layer opens its existing independent date selector.

New scene imagery loads underneath the previous image. Once its layer view finishes updating, the previous image fades away. Downloaded image blobs stay cached for the selected glacier across pause, completion, replay and imagery-source changes. Only three yearly SDK layers are retained, with at most the current and upcoming imagery visible. A separate cache holds at most 128 decoded tiles on lower-memory devices, or 256 otherwise. The SDK chooses the device's 3D quality profile automatically.

Only pressing Play starts background loading and caching of yearly sources for the glacier window; opening the viewer, selecting a glacier, changing dates or changing imagery sources loads only the current view. After Play starts, yearly sources are cached using the visible map area after panel padding and local mixed-detail renderer tiles with their parent levels. Camera-flight requests and distant tiles are excluded. Four low-priority downloads run concurrently and yield to navigation, current imagery and the upcoming frame. Downloaded tiles are skipped; pause leaves this cache running, and changing glacier or explicitly refreshing sources clears it. The loading progress block appears only during playback or explicit animation preparation; normal map navigation never opens it. During playback it distinguishes current imagery from background caching and estimates remaining download time from completed tiles. Unavailable background tiles do not block Play. Preview waits for the incoming imagery, while scene/animation exports still wait for all visible layers. The viewer uses one native 3D scene. If WebGL2 or terrain is unavailable it shows a retry action. Status rows keep a fixed height; playback holds the camera and scene padding steady. Map interaction or resizing stops playback and releases the camera. Reduced-motion preferences disable the fade. Swiss imagery requests stay inside the product's geographic coverage; missing mosaic tiles remain transparent over the contextual basemap.

Swiss hiking trails use the official swisstopo RESTful WMTS capabilities and the scene's matching WGS84 or Web Mercator tile matrix. The network is current and independent of the selected historical date.

Map attribution stays in the footer below the comparison dock. It includes the SDK's data attribution, imagery credits, optional trail credits and the full source register.

## Scene and project exports

The top-bar Export menu offers a PNG, ArcGIS Online scene, GeoLibre project, or QGIS project ZIP. PNG export uses the Maps SDK's `takeScreenshot` through the existing scene capture method and appends the visible attribution.

ArcGIS saving uses OAuth authorization-code authentication, `WebScene.updateFrom`, `WebScene.toJSON` / `fromJSON`, `WebScene.saveAs`, `PortalItem.addResource`, and `WebScene.save`. It creates a new private scene with existing service references and stores dated vectors as GeoJSON item resources; it does not publish additional services. The public OAuth Client ID and portal URL are in `data/sharing-config.json`. The registered redirect is the viewer's directory URL. Its small callback handler forwards the SDK's authorization response to the opener. No client secret is used.

GeoLibre export follows its 0.2.0 project format, including native viewport-paged ArcGIS FeatureServer connections, XYZ imagery, the camera, credits and embedded dated vectors. QGIS export is a ZIP containing `FIRN.qgs`, relative GeoJSON snapshots, a source manifest and instructions. Extract the ZIP before opening the project. Its CRS and extent are EPSG:3857; the source manifest retains the original 3D camera and elevation service. Interactive simulations, meshes and custom client-side shading remain in FIRN.

A general loading overlay shows overall preparation progress, phase counts, elapsed time and estimated remaining time. Timing comes from measured progress; an unmeasured future 3D phase is labelled as estimating until enough observations are available. The overlay does not change scene padding and remains hidden for an immediate cached replay.
