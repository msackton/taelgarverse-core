# Maps and distance measurement

Maps use Leaflet's flat image coordinate system. The distance tool measures
straight segments drawn on the image and sums them for a route. There is no
Earth-radius calculation, spherical distance, latitude correction, or geographic
projection. Zoom, viewport size, source resolution, and tile resolution do not
change a route's measured distance.

The shared website and Obsidian viewer hides Leaflet's default attribution badge.

Website and Obsidian note maps share a header with **Pan**, **Sketch**,
**Select**, **Eraser** and **Measure**. Delete selected, Clear, Undo and Redo sit
beside those tools. The group at the right contains zoom, Fit map, Layers,
Fullscreen and the external-link icon for the original image. Sketch Options
open over the map. The character manager uses the same controls in its room
header.

The split **Measure: Line ▾** button toggles measuring on or off. Its chevron
opens just **Straight line** and **Trace**, with the current choice checked.
Choosing a mode enters Measure immediately. The browser remembers the last
choice across maps and reloads; the first-use default is Straight line. On
narrow screens the button keeps the mode name visible alongside the ruler icon.
The mode menu supports arrow keys, Enter, Escape and Tab.

**Straight line** drags between two endpoints, ignoring intermediate pointer
bends. Release to keep the numbered line and its distance. **Trace** follows
mouse, pen or finger movement. Releasing closes an outline only if its endpoint
is within ten screen pixels of its start (after tracing more than twenty pixels
away). Other traces remain open. Switching modes preserves completed
measurements and their Undo/Redo history.

Lines and shapes share sequential measurement numbers. Each line gets a marker
halfway along its path and its own calibrated distance; shapes list their
individual perimeter and area. Clicking without dragging adds no points.
Results stay inside the map without changing the toolbar height. Clear removes
measurements; Undo and Redo restore lines, traces or clearing. Choose Pan or
press Escape to move the map again. Each map has independent temporary
measurements; they are never saved to notes, published content or shared rooms.

Choose **Sketch** to draw without distance or area readings. Its Options menu
contains Trace path, color, stroke width and Close shape. The header’s Clear icon
clears sketches in Sketch, Select or Eraser mode, with confirmation in shared rooms. Drag to
trace; turn Trace path off to click points or pan. Return to the first point or
choose Close shape to fill an outline. Choose Pan or press Escape to finish an
open point outline. Undo and Redo sit beside Clear and follow the active annotation type. They
restore points, strokes, erasing, deletion and clearing. Shared undo checks the
affected drawings before changing them, so concurrent edits are retained.
Sketch works even when measurement calibration is unavailable. Closed sketches
retain numbered labels in drawing order.

**Select** clicks nearby ink or drags a box across drawings; Shift adds or toggles
selection. Delete selected, Delete or Backspace removes the selection. Empty
space or Escape clears it. **Eraser** removes portions of open strokes while
dragging, retaining disconnected fragments. Its brush grows with pointer speed
from 10 to 42 screen pixels independently of zoom. Filled shapes erase as whole
objects. Selection and brush previews stay local.

Inline note maps use the pane width and take their height from the map crop,
within a minimum for using the controls and a maximum based on the window height.
The fitted view shows the entire crop as the pane resizes. Authors can set a
map’s width or height in the block.
Fullscreen fills the window below the toolbar. The map returns to its inline
size when you leave fullscreen.

Undo/redo history stays in the current browser and resets when the map unloads.
It retains up to 50 changes; sketch history also has a bounded geometry budget.

Website and Obsidian sketches disappear when the map unloads.
Maps labeled **Shared** use drawings saved by the character manager, which owns
room access and persists sketch commands.

Trace samples preserve bends rather than measuring only the chord between the
start and end. Each trace is one Undo action. Separate traces do not gain a
connecting segment. Zoom buttons remain available; zoom in for finer tracing.
A cancelled stroke or a view change discards the unfinished stroke without
changing completed measurements. The live stroke refreshes once per display
frame without rebuilding completed drawings. Releasing the pointer immediately
commits the final result. Crossing the map boundary finishes a trace at its
intersection with the edge. Moving outside or back inside while still pressed
does not draw along the border or add a connecting segment. Start another stroke
to continue drawing.

Nearby automatic closure uses the same outline repair as Sketch's **Close shape**:
accidental crossings, loops, touches and retraced overshoots keep the larger
enclosed region. Valid concave outlines retain their bends. The corrected line,
fill, distance and area use the same outline. Traces without a valid enclosed
area remain distance traces.

Area uses the polygon's original bends and the calibrated horizontal and vertical
scales, without a projection. Concave outlines and either drawing direction are
supported. Each closed outline has its own area in square miles.

The [Taelgarverse Obsidian plugin](../obsidian/taelgarverse/README.md) uses the
same map viewer, tracing controller, and calibration. Both hosts render version 2 `taelgar-map` blocks backed by a PNG and its `.map.json` manifest. Legacy image/bounds blocks require conversion. Obsidian Leaflet handles its own `leaflet` fences separately.

## Coordinates and distance

Version 2 maps use the original Photoshop canvas coordinates and a fixed scale
of **0.6 miles per native pixel**. Both website and Obsidian accept per-map crops
in native pixels or inclusive square addresses. Quote both endpoints. To select the whole atlas box 15.14, use `15.14.00` through `15.14.99`.
**Fit map**, zoom-out limits and pan bounds use the crop. The image, tiles, grid,
and selection stay clipped to it during pan and zoom. Older draft manifests and
frame-bearing blocks need [explicit conversion](map-baseline-progress.md#older-drafts).

In **Layers**, choose **Off**, **Grid**, or **Grid atlas**. Both grid views show
24-mile squares when they reach 18 CSS pixels per side, with 6-mile subdivisions
at closer zoom. **Grid** reports global row and column, such as `143.137`.
**Grid atlas** adds 10 × 10 atlas box boundaries and reports the equivalent
`15.14.26`. At overview zoom it shows the atlas boxes by themselves. The grid
follows the same world origin on every crop. Hover to read the address along
the map edge, and click or tap to select it for copying. Zoom in to 1:1 or closer
to see native X/Y and select a pixel for copying. A square selected at a wider
zoom stays selected until you choose a new position or clear it. See
[map addresses](map-editor.md#map-addresses)
for numbering and [map crops](map-editor.md#per-map-crop) for examples.

In Obsidian, **Latitude** in **Layers** offers **Off**, **Major** (equator,
23.5° N tropic, and 66.5° N Arctic Circle), and **Major + 5°** (also 5° N
through 60° N). The
burgundy lines use the MapV4 Photoshop graticule, with the equator at native
Y 11199.5 and 140 pixels per degree. The bottom-left readout includes latitude
to the nearest tenth of a degree when either the coordinate grid or latitude
overlay is on. It reads the hovered or selected point, including south of the
equator. Latitude labels and lines use the full source coordinates on cropped
exports.

Version 2 maps draw opt-in symbols and names from place notes’ `Metadata:map:v2` blocks. Both hosts use the same zoom thresholds, independent controls for points of interest and place names, and collision handling. The website includes only places available to the reader and links them in the current date and campaign context. Place notes can also carry an invisible geographic position. See [Place POI or label](map-editor.md#place-poi-or-label).

## Delivery and maintenance

Version 2 maps reference a `.map.json` file in the vault. The store reads map manifests from files ending in `.map.json`.
The source can be a quoted wikilink, an exact vault path, or a path relative to
the note. Missing qualified paths never fall back to a matching basename. The
manifest's PNG path resolves exactly relative to the manifest, and normal folder
publication folder exclusions apply to both files.

Preparation validates pixel or square-grid crop bounds and fully decodes the static
PNG before tiling. The tiny version 2 manifest contains `version`, `image`
and either `sourceOffset` for a native export or `registrationPoints` for regional artwork. Two or more image/world pairs fit a similarity transform. Image dimensions come from the PNG. The shared Taelgar grid
sets the scale to 0.6 miles/pixel. Rendering projects saved world geometry into the source image. On a native export this subtracts `sourceOffset`; a registered image also accounts for rotation and scale. Crops
are intersected with available coverage; a disjoint crop displays an error. An invalid authored map fence, including malformed YAML, fails publication preparation with a source location; quick local preview shows a map warning while
other pages remain available. Notes excluded from all publication are ignored.
The snapshot carries `mapManifest` and image `mapImageInfo`
metadata into both regular and compiled Worker renderers; requests perform no
filesystem reads. Original manifests are also available as JSON assets. Multiple
crops share the full image's tile pyramid, and home/campaign-only maps participate
in preparation. **Open full source image** explicitly opens the underlying PNG.

Deploy the updated website code before publishing version 2 blocks. Install or
release the Obsidian plugin separately.

The website and local Node preview generate 512-pixel WebP tiles at multiple
zoom levels for map images with an original edge of at least 2,048 pixels or a
file size of at least 1 MiB. Smaller PNGs display directly as image overlays.

The viewer requests tiles for the visible area and zoom level. Generated tile
URLs include a hash of the source bytes and tile recipe, so changed imagery gets
new URLs. Tiles use a one-year immutable cache policy; original image URLs still
revalidate. Tile generation preserves the original download and calibration.
Obsidian reads the local original. For version 2 basemaps of at least
16,777,216 pixels (the area of a 4096 × 4096 image), open views share one decoded image. Each
view draws visible tiles in memory and uses a smaller copy for overview
zooms. Closing the last view releases both copies. If bitmap decoding is
unavailable, the viewer displays the PNG directly.

## Reusable viewer and map catalogue

The website, Obsidian plugin and `@taelgar/maps` package build from the same
maintained viewer, tool controller and geometry modules. `map-tools.mjs` owns
controls and gestures; DOM-free `map-sketch.mjs` owns selection, partial erasing
and sketch commands. The package adds no room access, network or encounter state.
Hosts mount the common controls with `tools`, supply drawings and an `onCommand`
adapter, and refresh the document with `updateTools`. The `decorate` hook remains
available for host overlays. See the
[package guide](../packages/maps/README.md) for installation, mounting and
Photoshop/Leaflet coordinate conversion. This does not release an Obsidian plugin.

Build a local versioned archive from a pinned core checkout:

```sh
npm ci
npm run maps:pack
```

Run `npm run test:ui:map-places` to check the shared labels at overview and close zoom, including font loading, collision priority, native offsets and both layer toggles in Chromium.

The archive is `.cache/packages/taelgar-maps-0.7.0.tgz`. CI also builds it and
attaches it as the **taelgar-maps** artifact. A consuming app installs the archive
and locks its integrity; its own build bundles the viewer. `maps:build` produces
the unpacked package. These commands do not publish to a package registry or
change the website. Keep package versions in `packages/maps/package.json` aligned
with changes to its public API or behavior.

`GET /api/maps` lists map views authored directly in published pages and the
current hostname's homepage. Embedded maps are listed at their source page,
without duplicate transclusion entries. The catalogue includes `taelgar-map`
blocks. The API uses the website's page availability, comment,
campaign/date and Behind the Curtain rules; campaign hosts enforce their normal
locked context. These are public reading preferences, not room memberships.

Parameters:

- `context`, `date`, `campaigns`, `dm`: the existing website context controls.
- `page`: optionally restrict to one source page, resolved like `/api/page`.
- `q` (up to 200 characters): filter map titles, source pages and block IDs before pagination.
- `limit` (1–100, default 50), `offset` (0–10000, default 0): list pagination.
- `id`: return one resolved map, using an identity from the list.
- `revision`: require the currently published content revision; mismatch is 409.

The version 1 list returns `revision`, effective `context`, `total`, pagination,
`maps` summaries and `warnings`. Each summary includes `id`, optional `blockId`,
`title`, source `page`, a full-image `preview` URL, `sourceRevision`, and
`coordinates`. Preview currently uses the original map image, not a thumbnail.
A request with `id` returns `map`, including the same summary and its resolved
`config`. Imagery, tiles and place links use
absolute URLs on the requested origin. Crops, calibration, grids and geometry
are the same values consumed by the existing viewer.

A map identity combines its source note path and authored block `id`. It survives
prose, block-order and view-setting changes. Editable maps require a unique block ID within the source note. Without one, identity uses the normalized block text and changes when the
block changes. Duplicate identities in one visible page are omitted with a
warning. Invalid maps and unsafe comment syntax are isolated with warnings;
unavailable direct map requests return 404.

`sourceRevision` fingerprints the resolved definition, source image hash and
manifest. Saving clients retain both the definition and revision and explicitly
choose when to refresh. The API resolves the current publication; it is not a
historical snapshot or asset-retention service. Renaming a source note changes
its map identities. Existing retention of active plus previous content remains
unchanged.

The hash-verified `runtime/maps.json` contains source bodies with map blocks.
The Worker loads it on the first catalogue request and reuses it within that
snapshot. Filtering and resolution happen per request. Article rendering reads
its own prepared note shard independently.

The common toolbar exposes Ping only to shared hosts that supply `onPing`. The
host broadcasts source-local coordinates and calls `showPing` on recipients;
core renders a brief pulse without saving a sketch. `pingEnabled` follows the
host connection. Ordinary website and Obsidian note maps omit Ping.
