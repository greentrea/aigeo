# Responsive viewer layout

The app uses the visible dynamic viewport without a fixed minimum page height. Safe-area insets protect controls near display cutouts. Navigation retains Explore, Global records, Learn, Swiss futures and About at every width; narrow screens use a second navigation row that can scroll horizontally when needed.

- Above 1180 px: catalogue, scene and profile share the desktop workspace.
- Up to 1180 px: the catalogue becomes a closable drawer with a backdrop, Escape support, focus containment and focus restoration. Selecting a glacier closes the drawer. Opening it does not move the scene camera.
- Up to 900 px: the profile becomes a collapsible sheet above the timeline. Its body scrolls independently; the graph still leads the Measurements tab.
- Landscape windows up to 540 px high and at least 601 px wide use a side profile to preserve map height. Short catalogue drawers scroll as a whole, keeping results reachable when space is limited.
- Timeline options, layers, lessons, source tables and export dialogs remain scrollable. The smallest export dialog uses one form column and keeps action buttons within reach. Phone controls use larger touch targets and form text.

The measured dock inset controls profile clearance. CSS defines whether a sheet is active, and the camera padding follows that same layout state. Resize writes retain the existing jitter threshold and avoid writing unchanged dimensions.

Native ArcGIS analysis tools remain in the scene UI. Their Expand components use the SDK's [automatic responsive mode](https://developers.arcgis.com/javascript/latest/references/map-components/components/arcgis-expand/#mode), preserving SDK styling and interaction.

The scene's SDK layout overlay-space variables reserve the same catalogue/profile edges as the surrounding app. Camera padding alone does not move slotted SDK controls. On narrow or short views, navigation becomes a horizontal row and native analysis launchers use the SDK's horizontal bottom-right slot above the profile/timeline. Desktop launchers remain vertically stacked to the left of the profile. See [SDK layout overlay space](https://developers.arcgis.com/javascript/latest/building-your-ui/#map-component-layout-css-variables).

Swiss hiking trails are an optional, initially disabled current-network layer. It uses swisstopo's `ch.swisstopo.swisstlm3d-wanderwege` transparent PNG service, with the published EPSG:3857_18 tile grid, source bounds and attribution. It is independent of historical imagery, measurement and prediction years. The 2D fallback overzooms the last published level instead of requesting unsupported tiles; exported frames await visible trail tiles and retain their attribution. Source metadata and the official legend are linked from Layers.

Browser checks use actual iframe viewports at 320×568, 375×667, 390×844, 600×960, 768×1024, 844×390, 1024×768, 1440×900 and 1920×1080. These verify page bounds and navigation/panel/timeline placement. Interaction checks cover searching Steingletscher, selecting a glacier, closing the drawer with Escape, restoring focus, collapsing/expanding the profile, lessons, global records, layer controls and the animation export dialog. The temporary viewport harness is excluded from publication. The available Chrome QA browser lacks WebGL2; native 3D analysis rendering and physical-device browser behavior remain unverified.
