# Photoshop map exports

The exporter writes a native-resolution PNG and a small `.map.json` file. The
website and Obsidian share the same map viewer, grid and rectangular crop behavior.
All saved positions use the original Photoshop canvas: X increases rightward,
Y increases downward, and `[0,0]` is the canvas's top-left corner.

## Recipe

`scripts/map-export/taelgar-core.recipe.json` contains one `layers` object:

```json
{
  "layers": {
    "/forest": true,
    "/points-of-interest/roads": false,
    "/latitude/lat-major/tropics": false
  }
}
```

List every **drawable layer** by its full Photoshop path. Groups are containers,
so they need no entries. `true` includes the layer; `false` excludes it. Saved
Photoshop visibility, including group visibility, does not change these choices.
An unlisted drawable layer produces a warning and is omitted. A selected path
that is missing is an error; an absent excluded path is harmless.

Repeat `--include-layer /group/layer` or `--exclude-layer /group/layer` to override
defaults for one export. A newly included CLI layer still warns if it is absent
from the recipe. Latitude, longitude, old grid labels, and points of interest
have no special code rules: their defaults are ordinary `false` entries.

The compositor uses saved layer pixels in Photoshop stacking order over white,
with ordinary layer opacity. Unsupported blend modes, masks, effects, group
opacity and color profiles produce an error. No scaling or resampling occurs.
The current source lacks the geographic names on the published map; using it
for this first baseline was approved.

## Export one layer on transparency

Use `--only-layer` with the exact full path of one drawable Photoshop layer:

```powershell
.venv-map-lab/Scripts/python.exe scripts/map-export/export_core.py --source experiments/map-lab/aveil/source/taelgar-basemap.psb --only-layer "/points-of-interest/roads" --output .cache/map-baseline/roads
```

This mode ignores the recipe entirely and exports only that layer, even if it
or its parent group is hidden in Photoshop. It writes an **RGBA PNG** on a
transparent background, preserving saved pixel alpha and layer opacity. It
still rejects unsupported masks, blending, effects and ancestor compositing;
select a drawable leaf, not a group. `--include-layer` and `--exclude-layer`
cannot be combined with `--only-layer`.

With no crop options, the PNG retains the entire Photoshop canvas, including
transparent margins. Use the same square endpoints or pixel rectangle as the
basemap to produce a layer PNG with exactly the same extent. No trimming,
scaling or resampling occurs. A crop that misses the selected layer produces a
fully transparent PNG of the requested size.

Both `PREFIX.png` and `PREFIX.map.json` are written, retaining the normal
no-overwrite and cleanup guarantees. The manifest records `sourceOffset` in native Photoshop pixels.

The Windows helper supports the same option:

```powershell
.\scripts\test-map-export.ps1 -OnlyLayer '/points-of-interest/roads' -FullCanvas -Output .cache/map-baseline/roads
.\scripts\test-map-export.ps1 -OnlyLayer '/points-of-interest/roads' -TopLeft 181.157 -BottomRight 191.167 -Plan
```

The helper defaults to square `181.157`. Use `-FullCanvas` for the whole source or
provide square endpoints or `-Rect` for a specific extent. `-Preview` works with
these options. `--plan` / `-Plan` prints the selected path, extent and transparent
background without reading the source PSB or writing outputs.

## Manifest and note

A newly generated manifest has three fields:

```json
{
  "version": 2,
  "image": "taelgar-core.png",
  "sourceOffset": [5605, 7180]
}
```

`image` is relative to the manifest; `sourceOffset` is the PNG's top-left in the
Photoshop canvas. Dimensions come from the PNG. There are no calibration knobs,
frame IDs, fingerprints, transformation matrices or provenance files.

Keep both files together in a publishable vault folder. An editable example is:

````markdown
```taelgar-map
version: 2
id: world-overview
source: "[[assets/maps/taelgar-core.map.json]]"
```
````

Optional `crop` and `grid` settings live in the note. Crops accept Photoshop
pixels or inclusive cell addresses; see [per-map crops](map-editor.md#per-map-crop). The viewer
subtracts the export offset for display. A later export with different coverage
preserves these positions; only the intersection with the available image is
shown. A crop completely outside that image produces an error. Saved geometry
is never clipped or rewritten merely by loading a smaller export.

## Reproduce locally

Use Python 3.11 and the checked-in dependency versions:

```powershell
py -3.11 -m venv .venv-map-lab
.venv-map-lab/Scripts/python.exe -m pip install -r scripts/map-export/requirements.txt
.venv-map-lab/Scripts/python.exe scripts/map-export/export_core.py --source experiments/map-lab/aveil/source/taelgar-basemap.psb --output .cache/map-baseline/my-export --top-left 143.137 --bottom-right 15.14.49
```

The source PSB is local and ignored by Git. `--recipe` defaults to the checked-in
recipe. `--output` is a file prefix: `.cache/map-baseline/my-export` creates
`my-export.png` and `my-export.map.json` beside each other. Parent folders are
created as needed. Existing output files are never overwritten; choose a new
prefix if either file exists. The manifest references the chosen PNG filename.
With no crop options, the Python CLI exports the entire Photoshop canvas. With
only `--top-left`, it exports that square. Use `--rect '5000,7000,1200,900'` to
give a native pixel rectangle in `x,y,width,height` order. `--plan` prints layer
choices and calculated bounds without opening the PSB. Source inventory and
canvas coverage are checked during the actual export.

## Quick option testing on Windows

```powershell
.\scripts\test-map-export.ps1 -TopLeft 143.137 -BottomRight 15.14.49 -Preview
.\scripts\test-map-export.ps1 -Rect '5000,7000,1200,900' -IncludeLayer /points-of-interest/locations,/points-of-interest/roads -ExcludeLayer /forest -Plan
.\scripts\test-map-export.ps1 -TopLeft 15.14.26/13 -Preview
```

The helper chooses a fresh `.cache/map-baseline/trial-*` file prefix and prints
the PNG and manifest paths. Use `-Output .cache/map-baseline/my-export` to choose
your own prefix. Preview uses port 8881; override it with `-Port`.
To inspect an export, pass its same file prefix to `--export`:

```powershell
node scripts/preview-map-baseline.mjs --export .cache/map-baseline/my-export
```

The viewer defaults to port 8878. The separate editor runs in Obsidian; the
former browser `--editor` harness is retired.

## Locator numbering and export bounds

Maps use [square and atlas addresses](map-editor.md#map-addresses). The two
endpoints may use either notation at the same resolution. The crop includes both
whole endpoint squares, and the bottom-right endpoint must be at or below and
to the right of the top-left endpoint. To crop at 6-mile resolution, give both
endpoints a two-digit `/rc` suffix (digits `0`–`3`).

### Historical hex addressing

The retired hex grid used 40 pixels across opposite edges for 24 miles.
Its grid anchor was `[16.5,20.5]`, axial origin `[0,0]`, block origin `[0,0]`.
The exporter and version 2 maps now require square endpoints or pixel rectangles.

`16.11` means the 16th block from the top and 11th from the left. Each block
has 18 columns and 12 rows of hexes. Sections are arranged `A D G / B E H / C F I`;
each contains six columns of four hexes, numbered downward then rightward 01–24.
`02.04`, `02.04.A`, and `02.04.A.01` named the same first hex. An entire block
ran through `.I.24`. The exporter enclosed the endpoint cells and rounded its
final edges outward to whole pixels.

The former viewer's regular hex geometry has a slightly wider horizontal pitch
than the Photoshop raster grid. Old Core hex addresses used the former viewer's
geometry.

#### Seven-child hex families

Each 24-mile hex has seven children, and each child has seven more. A reference
appends a slash and one digit per level: `16.10.C.07/3251`. Digit `0` is the
center; `1` is the surrounding child closest to map north, then `2`–`6` proceed
clockwise. Leading zeros matter: `/0031` has four levels, `/31` has two.

| Depth | Miles across opposite edges | Example |
| --- | ---: | --- |
| 0 | 24 | `16.10.C.07` |
| 1 | 9.071147 | `16.10.C.07/3` |
| 2 | 3.428571 | `16.10.C.07/32` |
| 3 | 1.295878 | `16.10.C.07/325` |
| 4 | 0.489796 | `16.10.C.07/3251` |

Sizes are `24 / sqrt(7)^depth`. Regular children can cross the outline of their
logical parent, so a coarser lookup of the same point can have a different
prefix near boundaries.

In the former flat hierarchy, odd depths rotated
−19.10660535°, even depths return to the base orientation. Fine axial coordinates
are `M × parent + offset`, with `M=[[2,-1],[1,3]]` at odd depths and
`M=[[3,1],[-1,2]]` at even depths. Child offsets 0–6 are
`[0,0], [0,-1], [1,-1], [1,0], [0,1], [-1,1], [-1,0]`.
These are seven distinct residue classes, so every fine cell has one owner.

The former exporter also accepted slash references at matching depths and
numbered `.01`–`.16` suffixes for an older 6-mile layout. Existing pixel-based
crops still use the same canvas coordinates.

## Older drafts

Earlier manifests used version 1 and export-local geometry. Re-export using the
new exporter. For an existing draft note, add the **old export's** Photoshop
offset to `crop.x` and `crop.y`, then remove `coordinateFrame` and retired `overlays`.
Find that old offset by negating the translations in the old manifest's
`sourceToCore` matrix, or from its recorded crop rectangle. Keep width and height
unchanged. Do not just remove `coordinateFrame` from a note containing geometry.
An image/bounds fence requires a version 2 source manifest before it can render.

### Historical raster registration

The historical reference
image, `assets/world-map-regions-new.png`, was calibrated using 245 horizontal
grid edges spanning 123 hexes. The measured spacing was 20.166667 image pixels
per 24 miles, with a 0.091-pixel edge-fit RMS residual. The table below records
how the other images were registered to that raster. The native world canvas
has its own scale of 0.6 miles per pixel.

Other exports were registered to the reference using matching landmarks, a
robust affine fit, and rejection of inconsistent matches. Every fit supported
a uniform source-pixel scale of 1, 1/2, or 2/3 relative to the reference, within
0.06%; no geographic transform is used at runtime. These comparisons establish
relationships between exported rasters, not an independent physical calibration.
Median fit residuals are in reference-image pixels:

| Image under `assets/` | Source pixels | Reference pixels per source pixel | Matching landmarks | Median residual |
| --- | --- | --- | --- | --- |
| `taelgar-world-map.png` | 11329 × 9419 | 1/2 | 2527 | 0.236 |
| `world-map-regions-new.png` | 7200 × 4536 | 1 | Reference | — |
| `north-sentinels-map.png` | 1042 × 953 | 1 | 696 | 0.163 |
| `region-central-highlands.png` | 1876 × 2930 | 1/2 | 304 | 0.188 |
| `region-drankorian-hinterland.png` | 4429 × 2232 | 1/2 | 217 | 0.255 |
| `sembara-region-map.png` | 2192 × 2507 | 1/2 | 411 | 0.176 |
| `sembara-regions.png` | 2308 × 2468 | 1/2 | 271 | 0.206 |
| `north-green-sea-region.png` | 2534 × 1076 | 2/3 | 246 | 0.204 |
| `region-northwest-coast.png` | 1340 × 1187 | 1 | 207 | 0.285 |
| `upper-istaros-region-map.png` | 2013 × 1693 | 1/2 | 363 | 0.174 |
| `region-west-green-sea.png` | 1753 × 3220 | 1/2 | 147 | 0.222 |

## Checks and rollout

See [Place POI or label](map-editor.md#place-poi-or-label) for the current point and marker
workflow. The 2026-10-27 town update passed
1,732 JavaScript tests, including atomic/live-buffer saves, cancel/conflict
behavior and marker visibility. A browser-only demo verified placement and saved
YAML without modifying real town notes. The Worker dry-run package check passed;
the rebuilt plugin is installed in `D:\personal\taelgar`, with settings and the
demo note unchanged. Reload Taelgarverse or restart Obsidian to activate it.

The October 2026 town editor offered seven source symbols, defaulting to the burgundy square.
Its **Symbol** selector saved the then-current frontmatter symbol. Symbol-only edits kept the position and importance.
Seven transparent
native variants were extracted from `/points-of-interest/locations`; their
source rectangles, hashes and regeneration command are recorded in
[map-symbols](../public/images/map-symbols/README.md). Drafts outline the same
symbol in blue. Placement, visibility and self-contained plugin checks pass
(25 targeted tests); a browser demo verifies the selector, rendered artwork,
note save and restored choice when reopening placement.

The 2026-10-27 hierarchy update passes the full JavaScript suite, focused
ownership/geometry tests, Python exporter tests and the Worker dry-run package
check. Browser review verified all four subdivision levels, matching tile/PNG
references and clipboard copying. The local plugin was rebuilt and installed
into `D:\personal\taelgar`, preserving settings, the enabled-plugin list and the
demo note. Reload the plugin or restart Obsidian to activate it.

Python tests cover layer selection, unknown-layer warnings, hidden source layers,
unsupported composition, exact crop pixels, generic overrides and locator fixtures.
JS tests cover town saves and pixel/square crops, changing export coverage,
grid references, Node/Worker publication, and Obsidian loading. The local 636×501
sample at `[5605,7180]` was pixel-identical to the same region of the prior export.

Run `npm test`, `.venv-map-lab/Scripts/python.exe tests/map-export.test.py`,
`.venv-map-lab/Scripts/python.exe tests/map-export-links.test.py`, and
`node scripts/cloudflare.mjs check`. Publication checks use the local emulator:
`node --test tests/publish-r2.integration.mjs`.

Install locally with `npm run dev -- --plugin --vault D:/personal/taelgar`.
Deploy website code before publishing new map content; plugin releases are
independent. Production writes and pushes require the permissions in `AGENTS.md`.
The user manages the vault export and test note. No production rollout is implied
by these local changes or the development plugin install.

## Drawing and zoom performance (2026-10-28)

Freehand measurement/sketch previews reuse one line and endpoint markers, update
once per animation frame, and accumulate live distance incrementally. Completed
drawings are rebuilt only on edits, commits or tool changes. Pointer samples are
retained, and pending frames are cancelled on cancellation, navigation and unload.
Town markers are reused when unchanged and culled outside the viewport plus a
15% margin. Grid levels reuse vertex offsets; unchanged views and same-cell
hover avoid rebuilding geometry.

A local headless Chromium comparison used real Leaflet, a synthetic 12,000 ×
10,000 basemap and a 1,400 × 1,000 browser viewport. These measure handler time,
not frame rate or image decoding on a real vault:

| Workload | Before | After |
| --- | ---: | ---: |
| Median synchronous view update; 1,200 towns, 36 pans/zooms at zoom 0–5 | 288.3 ms | 1.1 ms |
| Median batch of four pointer events; 20 completed strokes plus 400 new samples | 26.4 ms | 0.8 ms |
| Burst of 10,000 hover events within one hex | 458.4 ms | 75.1 ms |

The town run created 108 markers instead of 43,200. The drawing run created 22
polylines instead of 8,440 and retained the same final 6,862.6-mile total. Grid-only
zoom timing showed no consistent improvement. A 100-region/18,000-vertex overlay
already moved cheaply as one SVG and did not need a rendering rewrite.
Regression tests cover sampled bends, frame cancellation, marker reuse and
viewport re-entry, and grid geometry at every hierarchy level.


## Dropbox sources and layer inspection

The desktop plugin [bundles this exporter](map-editor.md#create-a-map-from-photoshop)
and uses a configured local Python environment. CLI users can also download a
public Dropbox shared-file link without credentials:

```sh
python scripts/map-export/export_core.py \
  --dropbox-link 'https://www.dropbox.com/scl/fi/FILE_ID/world.psb?rlkey=SHARED_LINK_KEY&dl=0' \
  --cache-dir /private/cache/taelgarverse-dropbox \
  --output .cache/map-baseline/world
```

This uses the existing core layer recipe. Add `--recipe my-layers.json`,
`--only-layer /group/layer`, or `--transparent` for your desired selection and
background. The `--top-left`, `--bottom-right`, and `--rect`
options work with shared links too. `--source`, `--dropbox-link`, and
`--dropbox-link-env` are mutually exclusive. The latter reads `TAELGAR_DROPBOX_LINK`
from the process environment; the plugin uses it to keep shared access keys out
of process arguments. `--plan` makes no download request.

Only public `/scl/fi/` or `/s/` PSD/PSB file links that allow downloads without
sign-in/passwords are supported. Account paths, IDs, API credentials, refresh
flows and root namespaces have been removed. See
[shared links and caching](map-editor.md#dropbox-shared-links-and-cache).

The CLI cache defaults to `~/.cache/taelgarverse/dropbox`; the plugin uses the
system temp directory. `--max-download-gib` defaults to 16, with a maximum of 64.
Downloads are streamed, checked for a PSD/PSB signature and declared length,
and cached atomically with a local SHA-256 checksum. Reuse requires valid cached
bytes and a successful HTTP revalidation; links without HTTP validators download
again on inspection. The shared-link service does not supply Dropbox API revision
IDs/content hashes. The cache is not automatically pruned. No Dropbox writes occur.

Inspect a local source (or substitute either shared-link option):

```sh
python scripts/map-export/export_core.py \
  --source /absolute/path/world.psb \
  --inventory-json .cache/world-layers.json
```

The JSON records canvas dimensions, drawable layer paths, saved visibility,
supported-compositing status/reasons, and the local source's path, size, and
nanosecond modification time. Pass `--expected-source .cache/world-layers.json`
during export to reject a file changed since inspection. For a shared-link
inspection, use the inventory's cached `source.path` for export to retain those
exact downloaded bytes. Inventories are created exclusively; choose a new path
or remove the old inventory before reloading.

Offline tests cover link normalization, HTTPS redirect restrictions, absent
authentication headers, cache revalidation/corruption, truncated/oversized
responses, HTML instead of Photoshop data, and interruption cleanup. They never
access a personal Dropbox file.
