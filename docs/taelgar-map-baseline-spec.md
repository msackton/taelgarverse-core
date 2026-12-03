# Taelgar map baseline contract

This is the current implementation contract. The earlier progressive-detail
experiments are reference material. See [the practical guide](map-baseline-progress.md)
for commands, numbering, examples and migration from older drafts.

## Export

- One explicit layer recipe selects native Photoshop pixels. It contains only
  full drawable layer paths mapped to booleans. Groups are containers; saved
  visibility does not control output.
- Unknown drawable layers warn and are omitted unless explicitly included by
  CLI. Missing selected layers fail. Repeatable `--include-layer` and
  `--exclude-layer` flags override defaults. There are no special POI or
  latitude/longitude policies in code.
- `--only-layer /group/layer` bypasses the recipe and selects exactly one
  drawable leaf. It outputs transparent RGBA with saved alpha and layer opacity,
  preserving the full canvas or explicit cell crop. Include/exclude overrides
  cannot be combined with this mode. Both output files and offset semantics are
  unchanged.
- Compose recipe-selected layers in source stacking order on white, preserving opacity.
  Fail on unsupported compositing features. Preserve native resolution.
- Choose an integer pixel rectangle or inclusive square endpoints for a crop.
  With neither option, export the full canvas. Bounds enclose the specified cells in whole
  pixels. Reject bounds extending beyond the source canvas.
- `--output PREFIX` writes `PREFIX.png` and `PREFIX.map.json`, creating parent
  folders when needed and refusing to overwrite either file. The manifest contains `version: 2`, a
  relative PNG filename in `image`, and integer `[x,y]` `sourceOffset`.
  Dimensions are decoded, not configured. No source hash lock, frame identity,
  historical registration, provenance report or configurable calibration.

## Coordinates

Saved geometries use original Photoshop canvas pixels, X right and Y down. The
shared geometry file defines the world grid at `[0,0]` and 0.6 miles per pixel.
The 14,400 × 14,400 grid has 24-mile squares (40 pixels), 6-mile subdivisions
(10 pixels), and 10 × 10 atlas boxes (400 pixels). Global `ddd.ddd` and atlas
`rr.cc.rc` labels identify the same cells. The optional `/rc` uses digits `0`–`3`
for the fine cell. Whole native pixel indices identify points and can be copied
as `x,y`. Grid edges belong to the cell on the right or below the edge.

Rendering subtracts `sourceOffset`. Changing the export extent preserves world
positions. Display coverage is the intersection of the note crop and available
image. A disjoint crop fails. JS and Python share the geometry and square crop
fixtures. A bare atlas box label is ambiguous as an endpoint. Select its full
extent using its first and last squares, such as `15.14.00` through `15.14.99`.
Numeric latitude uses the equator at native Y 11199.5 and 140 pixels per degree northward.

## Notes and presentation

A version 2 `taelgar-map` block needs `source`, usually a quoted manifest wikilink.
Optional properties include a stable `id`, rectangular `crop`, grid settings and
display sizing. Crops accept native `x/y/width/height` rectangles or inclusive
`topLeft/bottomRight` cell addresses. Quote cell addresses in YAML. Retired
`overlays` fields are ignored.

The shared website and Obsidian renderer clips image, tiles, grid and selection
to the crop. Fit, minimum zoom and pan limits use the crop intersected with
available image coverage. The grid control offers Off, Grid, and Grid atlas.
Squares and subdivisions appear at the finest level that reaches 18 CSS pixels
per side. Atlas boundaries also give an overview at wider zoom. Address text
appears in the map-edge readout in the format of the active grid view. X/Y uses
the pointer’s native pixel at 1:1 zoom or closer. Copy X,Y requires selecting a
position at that scale. The peer viewer can load older world
configurations using their existing crop-relative origins. Grid geometry is
viewport-culled and redrawn after gestures settle. See [map addresses](map-editor.md#map-addresses).

## Editor and delivery

The Obsidian map editor is a separate workspace tab using the full exported
source. Embedded maps have viewer controls and an editor-opening button.
Town placement and its importance/symbol controls live in the editor; Save
patches only the town's guarded `mapLocation`, preserving other metadata and
live editor text. Opening or viewing never writes a note. Existing source tabs
are reused without resetting their town draft. Workspace restoration remembers
the source; unsaved drafts are temporary. Region authoring saves shared
`.map-layers.json` files referenced by the manifest. Both hosts display these
layers with per-map opt-in visibility controls (`toggleableLayers`, empty by
default); they do not use the retired mask
system. See [region layer format](map-layers.md).
The editor can also load a temporary transparent PNG tracing reference, aligned
in Photoshop coordinates with opacity controls. It is never stored in the map
block or manifest. See [editor details](map-editor.md).

Website preparation resolves exact manifest/image paths, decodes the PNG, validates
geometry and generates reusable full-image tile pyramids. Snapshot metadata keeps
the tiny manifest plus decoded image dimensions, so Node and Worker render the
same geometry without runtime filesystem access. Invalid referenced maps stop
publication preparation; local preview isolates errors to affected maps.

Legacy image/bounds maps retain their existing semantics. Old development
manifest/frame blocks require explicit conversion to Photoshop coordinates.
Website deployment, vault publication and plugin release remain independent
actions.
