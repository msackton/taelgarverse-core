Taelgarverse 5.0.0

- **Upgrading from 4.x:** Map pins now come from a place note’s `Metadata:map:v2` block. To display a town previously pinned using top-level `mapLocation`, open **Place POI or label**, confirm its position and save. Existing v1 image maps still open.
- Use **Place POI or label** to work through a folder of places. Filter by place type or missing v2 block, then use **Save & Next** to place a batch. You can save an exact point, an approximate square for lookups, or a separate name for a feature such as a forest.
- Place pins and names have independent layer controls and six visibility tiers. The furthest zoom shows small World pins. Names appear from Continent scale, keep their placement as you pan, and have a pale halo for readability. A separately placed name can be angled with a live preview.
- Choose an explicit symbol or configure automatic pin shapes by place type and importance in `assets/maps/poi-symbols.yaml`. Install that defaults file in each vault where you use **Auto**.
- Large local basemaps share decoded artwork across open views and draw the visible tiles as you pan and zoom.
