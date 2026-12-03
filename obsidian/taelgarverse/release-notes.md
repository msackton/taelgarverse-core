Taelgarverse 5.1.0

- Choose **Edit this map** beneath a map to frame its crop, fade terrain around a focus outline, or add numbered locations with an optional key. Each editable block needs a stable `id` unique within its note. The image and Photoshop creation commands supply one and open the new map for editing.
- **Add map to current note** reuses the configured world map or another vault manifest. Image and Photoshop imports can also add their map to an existing note or create one in `Gazetteer/`. Set the preferred world map and Photoshop source in plugin settings.
- Inline maps resize with the note pane. Editing tools sit together, and POI names appear one zoom tier after their pins. Label sizes increase slightly as you zoom in.
- Save includes typed crop bounds and changes to a selected marker. Invalid values keep the draft open. With the preview canvas focused, Ctrl+Z or Cmd+Z undoes the preview interaction.
- Use **Export world POIs for Photoshop** to refresh the six importance layers in the full world document. The Photoshop map creation dialog leaves these generated pins unchecked by default.
- Map embeds now require `version: 2` and a `.map.json` source manifest. Older image/bounds blocks need conversion before they can display.
- Removed **Open map editor**, including its border layers, authored river and road paths, tracing references and regional artwork templates.
