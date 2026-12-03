Taelgarverse 4.0.0

- Standalone image maps now measure in miles per original image pixel. In each calibrated v1 map, replace the two old fields with `calibration.milesPerPixel`, using the previous `hexMiles / hexPixels` value. Keep the original image dimensions and optional fingerprint.
- Use quoted square-grid addresses or native pixel rectangles for map crops and Photoshop exports. Legacy hex inputs are retired. To crop a whole atlas box such as 15.14, use `15.14.00` and `15.14.99`.
- Region and detail overlays added after opening a cropped export now align with the original Photoshop artwork.
- Use the Latitude control in Obsidian to display the equator, tropic and Arctic Circle, optional five-degree lines, and a latitude readout on the world map.
