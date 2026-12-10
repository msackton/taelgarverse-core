# Authoring maps in Obsidian

Choose **Edit this map** beneath an embed to change its crop, focus outline and numbered markers. Give each editable block a stable `id` unique within its note. **Place POI or label** opens the placement tab to edit place notes.

## Add a map to an existing note

Open the destination note and run **Taelgarverse: Add map to current note**. Press Enter to use the current world map, or search for another `.map.json` manifest. If the configured world manifest is missing, the picker says so and lists the available maps alphabetically. The command inserts a block with its own ID and opens **Edit this map**. Set the crop there. Each note can frame and annotate the same image independently.

In an editing pane, a blank line at the cursor can receive the block. Otherwise the block goes at the end of the note body, before trailing metadata and lint blocks. Reading view uses the same end-of-body placement.

**Settings → Taelgarverse → Current world map** selects the preferred manifest. Taelgar uses `assets/maps/current-world-map.map.json`, which points to `current-world-map.png` in the same folder. To update the artwork for every crop, replace that PNG with a full-canvas export at the same dimensions, scale, and origin. Open reading embeds refresh in place when the image is replaced. If a block editor or placement tab was already open, reopen it to load the new artwork. Publish the updated content when the website should receive it.

For a hand-written block, use a vault path or a quoted wikilink:

````markdown
```taelgar-map
version: 2
id: world-overview
source: "[[assets/maps/current-world-map.map.json]]"
```
````

## Create a map from an image

Use **Taelgarverse: Create map from image** when the PNG needs its first manifest. Choose a vault PNG or import one from your computer. The dialog defaults to the open Markdown note. You can choose another existing note or create a new one under `Gazetteer/`. With no Markdown note active, the dialog starts in new-note mode.

Review the paths and world offset, then choose **Create map and open editor**. The command reuses a vault PNG or copies an imported PNG into `assets/maps/`. It creates the manifest beside the image by default and opens the new block for editing. You can also put the manifest in a parent folder of the image.

For a native-scale Photoshop export, enter the top-left world pixel as **World offset X/Y**. A full canvas starts at `0, 0`.

For a regional drawing, select **Use landmark registration**. Choose two widely separated features visible on both maps. Enter each feature's image and world X,Y, counting right and down from the top left. Two pairs fix the scale, rotation and position. Additional pairs give an equally weighted least-squares fit. An unused landmark gives an independent check on accuracy. The artwork stays upright at its original resolution. Clicking it returns world coordinates, and distances use the fitted world scale.

The manifest stores the pairs in `registrationPoints`. Each entry has an `image` pair, a `world` pair, and an optional landmark `name`. A registered image can be recalibrated by editing these pairs in its manifest.

The importer decodes static PNGs up to 256 MiB, 50,000 pixels per side, and 250 million pixels total. New asset and note paths must be available. When adding a block to an existing note, a conflicting edit stops the insertion. If creation stops after an asset has been written, the message names the retained files.

## Create a map from Photoshop

Run **Taelgarverse: Create map from Photoshop file** on desktop. No existing map
is required. This runs the local Python exporter in a child process; Photoshop
itself does not need to be installed or open.

The exporter, geometry, recipe, and supporting Python modules are embedded in the
plugin's `main.js`. BRAT installs/updates them with the plugin; no separate
checkout or script download is needed. They are unpacked into the job's private
temporary folder and removed when it closes.

You still need a local 64-bit Python 3.11 environment and its dependencies. For a
new environment, use the Python executable for that environment to install:

```sh
python -m pip install psd-tools==1.26.0 Pillow==12.0.0 numpy==2.3.4 attrs==26.1.0
```

In **Settings → Taelgarverse**, set **Map exporter: Python executable** to that
executable (for example `/path/to/.venv-map/bin/python` or
`C:\path\.venv-map\Scripts\python.exe`), without shell arguments. Map creation
always uses the bundled exporter. The script override setting has been removed;
previously saved checkout paths are ignored.
The plugin does not bundle a Python interpreter or install packages automatically.

Executable names and absolute paths are accepted. On Windows, layer loading and
export resolve a native `.exe`, skip non-executable Windows aliases, and normalize
the executable and working directory to forward-slash paths before launching.
This shares the session review hub's Python fix. An explicit environment path is
recommended when the exporter dependencies are installed in a virtual environment.

You can save a frequently used PSD/PSB path or public Dropbox file link under **Settings → Taelgarverse → Default Photoshop source**. The dialog offers that source on opening. Choosing a different file in the dialog applies to that export.

Choose **Local Photoshop file** and paste its absolute PSD/PSB path, or choose
**Dropbox shared link** and paste a public file link. Pasting an HTTPS URL also
switches to Dropbox mode automatically. Click **Load Photoshop layers**.
Review individual layer checkboxes. The dialog initially selects supported,
saved-visible layers and leaves the Obsidian POI group unchecked.
Choose an **Export area** and a white or transparent background, and
review the new PNG and manifest paths. Choose an existing note or a new note under `Gazetteer/`.
**Export, create map and open editor** exports the selected layers, copies the
PNG into the vault, creates its manifest, and opens the inserted map block for editing.

**Full canvas** is the default. Choose **Square endpoints** to enter inclusive
[grid or atlas addresses](#map-addresses) at the same resolution. A first square
alone exports one cell. Choose **Pixel rectangle** to enter `x,y,width,height`
as whole Photoshop pixels, for example `5000,7000,1200,900`. World offset is
carried from the export automatically.

The exporter supports saved RGB 8-bit drawable layers with normal blending,
restricted group compositing, and no embedded ICC profile. Unsupported layers
are disabled with an explanation; unsupported document modes/profiles stop loading.
Masks, effects, arbitrary blending and color conversion are not reproduced.
Flatten/rasterize such artwork into a supported source in Photoshop when needed.
Changing the source requires loading its layers again. A file changed since
inspection is rejected before export; a Dropbox export uses the downloaded
revision inspected by the dialog.

Cancel or close terminates the Python job and removes its temporary export folder. If an asset was already written to the vault, the notice identifies it for recovery.

### Dropbox shared links and cache

Paste a standard HTTPS Dropbox file link such as:

```text
https://www.dropbox.com/scl/fi/FILE_ID/world.psb?rlkey=SHARED_LINK_KEY&dl=0
```

Both modern `/scl/fi/` and older `/s/` file links work. The downloader preserves
`rlkey`, removes tracking/preview parameters, and requests the original file with
`dl=1`. Suggested output names come from the URL's filename, without query strings.
The link must allow downloads without signing in or entering a password; folder
links and access-restricted links are not supported. No Dropbox account, API app,
token, credential file, or namespace configuration is needed. Account paths and
`id:` identifiers have been removed. Old credential-path settings are ignored;
private credential files created for the old integration are never read or deleted.

Downloads stream to `taelgarverse-dropbox` under the system temp directory, with
a 16 GiB limit, PSD/PSB signature checks, and declared-length validation. Redirects
stay on HTTPS Dropbox download hosts. Shared URLs are passed to Python through
its environment and are not saved in map notes or cache indexes.

Cached files have local SHA-256 checksums. On another load, the cached bytes are
verified and the download is revalidated with HTTP ETag/Last-Modified headers
when supplied by Dropbox. Without those validators, loading downloads again.
Shared links do not provide the authenticated API's revision/content-hash
contract. Once layers are inspected, export uses that exact local file and checks
its size/modification time; it does not download again.

Cached files remain for reuse and can consume significant disk space. Remove the
cache folder when no Photoshop job is running to reclaim it. Interrupted downloads
are discarded; a forced process kill or OS crash may leave a removable `.part`
file. The CLI accepts `--cache-dir` and `--max-download-gib` overrides.
Nothing is uploaded or modified in Dropbox.

Decoded artwork retains the exporter's 50000-pixel edge/250-million-pixel limit;
imported PNGs have a 256 MiB limit. Large PSD/PSB files require sufficient disk and
RAM even though downloading is streamed.

## Map addresses

Version 2 maps share the MapV4 origin at the upper-left canvas corner. Native X/Y
increase right/down at 0.6 miles per pixel. X/Y identifies the native pixel under
the pointer. The readout offers it when one native pixel spans at least one
screen pixel (1:1 zoom or closer). Click at that zoom to select a pixel and use
**Copy X,Y** for a pair such as `5465,5695`. If you selected a square while zoomed
out, click again after zooming in to pick a pixel.

The **Grid** view uses one-based `row.column` with three digits per axis. The
**Grid atlas** view uses one-based box row and column followed by two digits for
the cell's zero-based row and column inside its box. Each 400 × 400 pixel box
contains 10 × 10 squares, and each 24-mile square is 40 × 40 pixels. The same
square is `143.137` in **Grid** and `15.14.26` in **Grid atlas**. Both notations
accept a two-digit `/rc` suffix (digits `0`–`3`) for a 6-mile square. For
example, `143.137/12` selects fine row 1 and column 2 within `143.137`.

Hover over the map to read its address along the map edge. Click or tap to select
a square, then copy its address or clear the selection from the same readout.
Use **Layers** to switch the grid view. Set `grid: {visible: true}` to enable
**Grid** on load, or
`grid: {visible: true, view: atlas}` for **Grid atlas**. Use
`showCoordinates: false` within `grid` to hide lookup controls while keeping
lines visible.

## Per-map crop

Use a rectangle in native Photoshop pixels:

```yaml
crop: {x: 5000, y: 7000, width: 1200, height: 900}
```

Or use two inclusive cell addresses at the same resolution. Quote each value
for YAML. Either notation is accepted at either corner:

```yaml
crop:
  topLeft: "143.137"
  bottomRight: "15.14.49"
```

A crop includes the full top-left and bottom-right squares. For a 6-mile crop,
add a two-digit `/rc` suffix to both addresses. Crops using historical hex
addresses or bare atlas boxes need square endpoints or a pixel rectangle.

The crop clips the image, limits panning, determines **Fit map** and the zoom-out
limit, and excludes town markers outside it. Omit `crop` for the whole image.
The viewer applies `sourceOffset` and intersects the crop with the available PNG.
A disjoint crop is an error. The website uses the same crop and grid settings.

## Edit this map

Choose **Edit this map** beneath the embed you want to change. Two embeds can share a basemap and have different crops, focus outlines and numbers. Opening the same block again brings its editor tab forward.

- Drag a frame around the part of the source you want to show. Move or resize it, or choose **Pan source** to look beyond the frame. For an exact frame, enter pixel bounds or two inclusive grid addresses and choose **Apply bounds**. **Use full source** restores the full image. A smaller frame clips the outline and numbers for readers. Widening it reveals them again.
- Draw a focus outline by dragging around the area to keep clear. Release to close it. Pull any part of the edge to bend it locally, or choose **Redraw** to replace the outline. To simplify it, choose **Delete point** and click an anchor. Each deletion is one Undo step. A crossing stroke leaves the last valid outline in place. **Feather** sets how far the transition extends outward in original canvas pixels. Zero makes a sharp edge. Adjust **Outside fade** in whole percentages. At 100%, the exterior matches the gray map background.
- Add a number, give it optional key text and click its location. Drag a number to move it. Numbers can have gaps. The key lists the numbered locations inside the frame that have text, in numeric order. Hide the key to keep the numbers alone.
- **Preview** shows the draft as a reader would see it. **Undo** reverses the last change, including a whole lasso or drag. **Preview** and **Save** both include typed bounds and edits to the selected marker, even before you click **Apply bounds** or **Update marker**. A validation error keeps the draft open for correction. **Cancel** closes the draft. If the block changed elsewhere, the editor keeps the draft and reports the conflict.

The optional fields below can accompany either crop notation. All points use original Photoshop canvas pixels, including on a PNG with a nonzero `sourceOffset`. The last outline point connects directly to the first.

```yaml
focus:
  outline: [[6900, 4100], [8100, 4000], [8500, 4750], [7300, 5100]]
  featherPx: 80
  outsideFade: 70
numberedMarkers:
  - {number: 1, at: {x: 7100, y: 4250}, text: Western shore}
  - {number: 4, at: {x: 8100, y: 4650}}
showKey: true
```

## Place POI or label

Open **Place POI or label** from a version 2 map to begin in that map’s crop, or run the Obsidian command from a note tagged `place` to select it immediately. If the saved position is outside the current view, the command pans to it when it lies on the loaded map. Use **Go to position** to return to it while editing. The placement tab lets you pan across the full source image.

For a first pass, leave **Show** on **Needs a v2 block**. Select a folder such as `Gazetteer/Greater Dunmar`, choose **settlement** under **Place type**, and pick a note from the **Place** dropdown. The types come from the `typeOf` values of notes tagged `place` in that folder and its subfolders. Search matches names and aliases. Any valid v2 block completes this pass, including a forest with only a name or a road with only endpoints. Use **All places** to return to completed notes. More specific filters let you look for missing positions, pins or names.

Enable **Check status only** to limit the picker to places with a tag under `status/check/`, such as `status/check/metadata` or `status/check/ai`. It works with the other filters. To review places that already have v2 blocks, set **Show** to **All places**.

**Edit target** determines what your next map click places. Choose **Geographic position** to set the point or square used by lookups. Choose **Separate name position** to place lettering for a forest or to move a town’s name away from its pin. Switching targets keeps the current map view and your pending edits. The editor displays the saved and pending coordinates.

| To place | Controls |
| --- | --- |
| A town pin and name | Edit the geographic position. A new POI starts with **Map pin → Auto** and **Map name → At geographic position**. Click the town. |
| A location for lookups only | Edit the geographic position and set both **Map pin** and **Map name** to **Hidden**. Choose an exact point or an approximate square. |
| A name for a forest | Edit the separate name position and click where the name should appear. Its geographic position can stay empty. |
| A river or road endpoint | Select the waterway or road. Choose **Source** or **Outlet** for a waterway, or **End 1** or **End 2** for a road. Click an exact point or choose a square. |

The sidebar shows the feature and saved position for each end. The map highlights both known ends of the selected route. Use **Go to position** to center the selected end. Choose **Separate name position** to place or angle the route's name independently.

Use **Show → Missing endpoint positions** to find roads and waterways with either end still unplaced. You can save one end now and return for the other. A named junction or lake still needs its own endpoint position. Once both ends have positions, the route leaves this queue. **Without a geographic position** includes routes only while their geographic locator and both endpoint positions are empty.

**Save** keeps the current note open. **Next** advances through the filtered batch. **Save & Next** does both (Command+Enter or Ctrl+Enter). **Skip** sets the note aside for this session. **Back** returns to a previously selected note even after it leaves the filtered list. Clicking an existing pin or name selects its note. If you have pending edits, choose **Save** or **Discard draft** before switching notes.

A save updates the selected note’s map record and preserves unrelated edits. New coordinates use compact YAML. Existing coordinate formatting is retained until the corresponding field changes. This example gives a town a regional marker and label.

```yaml
%%^Metadata:map:v2%%
locations:
  - map: world
    locator: {x: 5724, y: 7665}
    importance: regional
    symbol: auto
    label: true
%%^End%%
```

Use a quoted square such as `"192.144"` for an approximate position. Both global and atlas addresses accept a finer `/rc` suffix. Use `label: {at: "192.144", angle: -25}` for an independent sloping name. In **Separate name position**, drag **Name angle** to preview it in place before saving. Positive degrees tilt clockwise, negative degrees tilt counterclockwise, and zero gives a horizontal name. Omit `symbol` or `label` to hide that component.

Importance runs from **World → Continent → Regional → Realm → Local → Detail** and defaults to **Local**. The world overview shows only world pins. Each closer tier adds its own pins and the previous tier’s names. Detail names appear at zoom 2, one step after detail pins. Names with a separate position or no pin use the same zoom threshold as other names of their importance. Lettering stays fixed relative to the terrain when you pan, and part of a name can scroll past the window edge.

### Map style

Edit `_tools/Config/map-style.yaml` in the vault. The [complete, commented example](map-style.yaml) reproduces the built-in appearance. Save the file to update reading maps, the block editor and the placement draft in Obsidian. The next vault content publication carries the style to the website. If Obsidian reports an invalid field it continues displaying the last valid style. Removing the file restores the built-in style.

- **Lettering.** Set `labels` for all names, `tiers.<importance>.label` for a tier and `labels.byType.<typeOf>` for an exact place type. Later rules override individual fields. For example, `waterway: {italic: true, color: "#35596d", halo: {outsetPx: 1.5}}` gives waterways blue italic names with a thin halo. Use quoted hexadecimal colors. Font families are tried in order; Radley ships with both viewers. Other families must be available on the reading device.
- **Zoom.** Thresholds use the screen width in pixels of a 24-mile world square, including on registered regional maps. A tier's pin and name can appear independently. A world pin threshold of zero appears at every zoom. Every tier has overview and close font sizes; `labelZoom` sets the two zoom endpoints. Labels yield to higher-importance names, pins, numbered markers and the edge of the crop.
- **Pins.** Set minimum, overview and maximum symbol heights and their zoom breakpoints. `pins.bySymbol` takes size multipliers. The click target is at least 22 pixels. The Photoshop refresh uses the resolved symbol at native artwork dimensions.
- **Spacing.** `halo.outsetPx` measures the visible stroke outside each letter. Collision layout reserves that space plus `placement.clearancePx`. Set `pinGapPx` and order `preferredSides` to control where names try to fit beside a pin.
- **Symbols.** An exact pin with `symbol: auto` uses `symbols.byType` followed by `symbols.default` at the authored importance. A named symbol such as `gate` takes precedence. A supplied `symbols.byType` table replaces the built-in type rules. During upgrade, move customized rules from `poi-symbols.yaml` under `symbols` in the new file. For a four-tier table copy its world rule to continent and its local rule to realm, including any type overrides.

The **Points of interest** and **Place names (beta)** layers can be toggled separately. When Obsidian has a viewing date, embedded maps show places available by that date. The placement tab shows places from every date.

The basemap still contains any lettering or symbols baked into its Photoshop export. When a group of names or pins is ready in the vault, hide the matching artwork for that export. Keep the other Photoshop layers until the corresponding notes are ready.

## Refresh world POIs in Photoshop

1. Save the places you want to draw in Obsidian. In the command palette, run **Taelgarverse: Export world POIs for Photoshop** and save `taelgar-world-pois.json`. The export collects every exact world position with **Map pin** set to **Auto** or a named symbol, across all six importance tiers and all dates. Zoom, the open map’s crop, and the position of any separate name have no effect. A hidden pin, an approximate square, or a name by itself contributes no mark.
2. In desktop Photoshop, open the full **14,400 × 14,400 px RGB** Taelgar world PSD or PSB at its original scale and registration. Coordinates start at the original canvas’s top-left corner, with X to the right and Y down. Cropped, shifted or resampled documents use a different frame. Choose **File → Scripts → Browse**, run [refresh_pois.jsx](../scripts/map-export/refresh_pois.jsx) from its location in the core checkout, then select the JSON. The script uses the [original symbol PNGs](../public/images/map-symbols/README.md) at their native pixel size and centers each on its authored point, rounding the artwork’s top-left corner to the nearest pixel.
3. Inspect **Taelgar POIs (Obsidian)** and save the Photoshop document when ready. The group contains one raster layer per tier, from **World** through **Detail**. Keep its name, top-level location and six generated layers together. Put hand-drawn additions on separate layers outside the group. After moving, hiding or deleting a pin in Obsidian, export again and run the script with the new JSON. An empty export clears the generated marks.
4. When exporting terrain for Obsidian, hide the group in Photoshop or leave its tiers unchecked in **Create map from Photoshop file**. If you used **Saved visibility** or **Select all supported**, click **Exclude Obsidian POIs** before exporting. The core command-line basemap recipe also omits the six tiers. Control any legacy artwork, such as `points-of-interest/locations`, separately.
