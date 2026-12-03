# Native Photoshop map symbols

These seven PNGs are unscaled RGBA crops from the Taelgar Photoshop document's
`/points-of-interest/locations` layer. Original burgundy color, soft edges and
partial transparency are preserved; no recoloring, tracing or generated artwork.
`source.json` records the source hash, exact Photoshop rectangles and PNG hashes.
Names describe their visual shapes, not a settlement hierarchy or a map legend.

On an exact pin, `symbol: auto` reads the appropriate type and importance rule from the vault’s `assets/maps/poi-symbols.yaml`. An explicit `square`, `open-square`, `diagonal-square`, `crossed-square`, `dot`, `triangle` or `gate` selects that artwork in both hosts. Omitting the symbol hides the icon.

Rebuild from the local source using the map-export Python dependencies:

```powershell
python scripts/map-export/extract_symbols.py --source experiments/map-lab/aveil/source/taelgar-basemap.psb
```

This writes the PNGs and provenance here plus `src/map-symbols.json`, which embeds
the same PNG bytes as data URLs for a self-contained plugin. It does not alter
the Photoshop file, map recipe, town notes or map exports. Verify the source
rectangles visually before regenerating from a different source revision.
