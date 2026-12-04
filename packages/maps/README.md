# @taelgar/maps

A versioned build of the maintained Leaflet viewer, tool strip and map geometry
used by TaelgarVerse. It contains no vault, server renderer, room access, network
or encounter state. Website and Obsidian note sketches are private and temporary;
room hosts supply their own saved drawings and persistence adapter.

From a pinned core checkout, run `npm ci` then `npm run maps:pack`. Install
`.cache/packages/taelgar-maps-0.7.0.tgz` and retain its integrity-locked dependency.
This builds a local archive; it does not publish to npm or GitHub. Bump the package
version when its public API or behavior changes.

```js
import {mountMap} from '@taelgar/maps';
import '@taelgar/maps/styles.css';
figure.dataset.map = JSON.stringify(definition.config);
const dispose = mountMap(figure); // private, temporary tools
// Call dispose() before removing the figure.
```

The figure contains `.map-canvas`, a `figcaption` and `.map-status`. Configurations
come from core's map API or resolver. Leaflet 1.9.4 is a peer dependency; only the
viewer requires browser globals. TypeScript declarations ship in the archive.
The viewer takes a version 2 map configuration and mounts the common tool strip.
Pass `tools: {editable: false}` to hide sketch editing controls. Hosts can supply
`decorate` for custom interactions, `openPlace` for place navigation, and
`imageTiles` for a local PNG tile adapter. If only the image content changes,
`await dispose.replaceImage(url)` loads the new URL in the current map with
the same registration, camera and annotations. Use a new URL for each
revision. The method returns false if the update was cancelled or the view
uses a published tile pyramid. It rejects on an image load failure.

The common strip places Delete selected, Clear, Undo and Redo next to the
editing modes. Zoom, Fit map, Layers, Fullscreen and the source-image link sit
at the right. Clear removes local measurements in Measure mode or sketches in
the drawing modes.
Measure has a split button for Straight line and Trace, remembering the last
choice in this browser. Straight line keeps two endpoints from each drag; Trace
follows pointer bends and closes only when released within ten screen pixels
of its start. Its readout stays on
the canvas. Tracing past the map edge finishes the stroke at the boundary;
it never slides along the edge or connects across the outside. Lines and shapes share sequential measurement numbers, with each
line’s distance and each shape’s perimeter and area listed separately. Line
numbers sit halfway along their traced path. Eraser and Measure have no Options menu.
It is disabled in Pan; shared sketch clearing keeps its confirmation. An existing source-image link in the caption
moves into the header and returns to the caption when the viewer is disposed. To host it in a shared room:

```js
const dispose = mountMap(figure, {tools: {
  mount: headerElement,
  scope: 'shared',
  editable: canDraw,
  drawings: savedDrawings,
  fullscreenTarget: workspaceElement,
  onCommand: command => saveSketchCommand(command),
  onError: message => showNotice(message),
}});
dispose.updateTools({drawings: nextSavedDrawings, editable: canDraw});
```

The host authenticates, validates, orders and saves commands, and updates the
snapshot before its `onCommand` promise resolves. The controller previews pending
commands locally and reports failures. Hosts handle retry and connection status.
Measurements and selections remain local. `stopTools()` returns to Pan.

`@taelgar/maps/sketch` exports DOM-free drawing/eraser types, hit/box selection,
speed-dependent radius, partial erasing and immutable `applySketchCommand`.
Servers must validate input and permissions before applying commands. Drawings
use fractional source-local pixels; stroke widths use screen pixels.

`@taelgar/maps/coordinates` retains coordinate and measurement helpers. Version 2
geometry uses Photoshop `[x,y]`. Convert a world point with `worldToImage(config, point)` before calling `coreToLatLng`. Convert a local image point back with `imageToWorld(config, point)`. These functions support native exports and maps registered to two or more landmarks. Use `parseSquareLocator(address)` and `squareCenter(cell)` for the center in native pixels. `latitudeAtY(y)` and `yAtLatitude(degrees)` convert numeric latitude in both directions. Global and atlas
addresses identify the same 24-mile cells and optional 6-mile subdivisions.
The `Layers` control switches between plain and atlas views. Measurements use
the map's resolved calibration independently of zoom and tile size.

The tool strip inherits the host palette, including website light/dark appearance
and Obsidian theme colors, for text, surfaces, hover, selection and menus.

Undo/Redo and Clear appear together in the header. Measurements use local history;
sketch history emits `patchDrawings` with per-drawing expected/replacement values
and original indices. Shared hosts must validate these values and apply the
whole patch atomically; `patchDrawings(drawings, patches, {strict: true})` checks
for changed geometry. Unrelated drawings are preserved. A failed undo/redo leaves
history in place; rejected edits are not recorded; scene/source changes remount the controller and reset history.
Fullscreen note maps fill the window below the toolbar.

Shared save adapters may return `{changes, undoable?}` with the canonical
`sketchChanges(before, after)` from the accepted command. This keeps history
consistent with server geometry and command ordering. A multi-command adapter
combines only its own changes and marks history unavailable if another edit
changes the same drawing between commands.

Shared hosts can provide `onPing(point)` and `pingEnabled` to add Ping to the
strip for all room roles. Call `dispose.showPing({x,y})` when the host receives
a live ping. Coordinates are source-local pixels and respect the visible crop.
Pulses last 2.2 seconds, stay anchored during zoom/pan and never enter sketch
history. Disable ping while disconnected with `updateTools({pingEnabled:false})`.
The host owns authentication and broadcast; local website/Obsidian maps do not
show Ping.

Dropdowns use centered SVG chevrons that rotate when opened, inherit the host
palette, and respect reduced-motion preferences.
