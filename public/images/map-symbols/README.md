# Map symbols

Six symbols are unscaled RGBA crops from the Taelgar Photoshop document's
`/points-of-interest/locations` layer. The crops preserve their original burgundy
color, soft edges and partial transparency. The filled `triangle` is drawn in the
extractor using the solid burgundy of the original square and dot (`#66010d`).
The original artwork from Photoshop at that position is preserved byte for byte
as `location-crop-4444-4304.png`. `source.json` records the source hash, crop
rectangles, triangle recipe and PNG hashes. The symbol names describe their shapes.

On an exact pin, `symbol: auto` reads the appropriate type and importance rule from the vault’s `_tools/Config/map-style.yaml` under `symbols`. An explicit `square`, `open-square`, `diagonal-square`, `crossed-square`, `dot`, `triangle` or `gate` selects that artwork in both hosts. Omitting the symbol hides the icon.

Rebuild from the archived source revision using the map-export Python dependencies:

```powershell
python scripts/map-export/extract_symbols.py --source /path/to/taelgar-basemap-V0.psb
```

This writes the PNGs and provenance here plus `src/map-symbols.json`, which embeds
the same PNG bytes as data URLs for a self-contained plugin. It does not alter
the Photoshop file, map recipe, town notes or map exports. Verify the source
rectangles visually before regenerating from a different source revision.
