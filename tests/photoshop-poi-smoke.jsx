/* Optional desktop test. Open in Photoshop, or set TaelgarPoiSmokeQuiet=true before $.evalFile. */
var taelgarPoiSmokeFile = new File($.fileName);
var taelgarPoiSmokePreviousMode = typeof TaelgarPoiRefreshLibraryOnly === "undefined" ? undefined : TaelgarPoiRefreshLibraryOnly;
var taelgarPoiSmokePreviousImporter = typeof TaelgarPoiRefresh === "undefined" ? undefined : TaelgarPoiRefresh;
var TaelgarPoiRefreshLibraryOnly = true;
var taelgarPoiSmokeResult;
try {
    $.evalFile(new File(taelgarPoiSmokeFile.parent.parent.fsName + "/scripts/map-export/refresh_pois.jsx"));
    taelgarPoiSmokeResult = (function (importer) {
        var quiet = typeof TaelgarPoiSmokeQuiet !== "undefined" && TaelgarPoiSmokeQuiet;
        try {
            var result = smoke();
            if (!quiet) alert(result);
            return result;
        } catch (error) {
            if (quiet) throw error;
            alert("Taelgar POI smoke test failed.\n\n" + error.message);
            return error.message;
        }

        function smoke() {
            var previousDocument = app.documents.length ? app.activeDocument : null;
            var previousUnits = app.preferences.rulerUnits;
            var previousDialogs = app.displayDialogs;
            var temporary = makeTestFolder();
            var first = new File(temporary.fsName + "/first.json");
            var changed = new File(temporary.fsName + "/changed.json");
            var artwork = new File(temporary.fsName + "/disposable.psd");
            var document;
            try {
                var edge = pin("Edge", 12, 13, "dot", "local");
                var local = pin("Local", 575, 577, "diagonal-square", "local");
                writeExport(first, [pin("World", 100.75, 150.5, "triangle", "world"),
                    pin("Detail", 678, 692, "gate", "detail"), edge, local]);
                writeExport(changed, [pin("World", 325.25, 538.75, "triangle", "world"), edge, local]);

                app.displayDialogs = DialogModes.NO;
                app.preferences.rulerUnits = Units.PIXELS;
                document = app.documents.add(14400, 14400, 300, "Disposable Taelgar POI test",
                    NewDocumentMode.RGB, DocumentFill.TRANSPARENT);
                var terrain = document.activeLayer;
                terrain.name = "Terrain";
                paint(document, terrain, 18, 21, 918, 921);
                var legacy = document.layerSets.add();
                legacy.name = "points-of-interest";
                var legacyArt = legacy.artLayers.add();
                legacyArt.name = "locations";
                paint(document, legacyArt, 30, 32, 40, 44);

                check(importer.run(first) === 4, "Expected four imported pins.");
                var group = checkGroup(document);
                var groupId = group.id;
                var legacyId = legacyArt.id;
                check(document.layers[0].id === groupId, "Expected the generated artwork above the terrain.");
                checkFirstPins(group);

                var options = new PhotoshopSaveOptions();
                options.layers = true;
                options.embedColorProfile = false;
                document.saveAs(artwork, options, false, Extension.LOWERCASE);
                document.close(SaveOptions.DONOTSAVECHANGES);
                document = null;
                document = app.open(artwork);

                check(importer.run(first) === 4, "Expected four pins after saving, reopening, and repeating the import.");
                group = checkGroup(document);
                check(group.id === groupId, "The refresh replaced the existing group.");
                checkFirstPins(group);

                group.artLayers.getByName("World").visible = false;
                group.visible = false;
                var beforeChange = document.activeHistoryState;
                app.preferences.rulerUnits = Units.INCHES;
                check(importer.run(changed) === 3, "Expected three pins after moving one and removing another.");
                check(app.preferences.rulerUnits === Units.INCHES, "The importer changed the ruler preference.");
                app.preferences.rulerUnits = Units.PIXELS;
                group = checkGroup(document);
                check(!group.visible, "The refresh showed the hidden group.");
                check(!group.artLayers.getByName("World").visible, "The refresh showed the hidden tier.");
                checkBounds(group.artLayers.getByName("World"), "314,528,336,548");
                checkBounds(group.artLayers.getByName("Detail"), "0,0,0,0");
                checkBounds(group.artLayers.getByName("Local"), "0,0,597,599");

                document.activeHistoryState = beforeChange;
                check(importer.run(changed) === 3, "The refresh failed after undoing a previous refresh.");
                terrain = document.artLayers.getByName("Terrain");
                legacyArt = document.layerSets.getByName("points-of-interest").artLayers.getByName("locations");
                check(legacyArt.id === legacyId, "The refresh replaced the legacy artwork.");
                checkBounds(terrain, "18,21,918,921");
                checkBounds(legacyArt, "30,32,40,44");
                return "Taelgar POI Photoshop smoke test passed.";
            } finally {
                try {
                    if (document) document.close(SaveOptions.DONOTSAVECHANGES);
                    if (previousDocument) app.activeDocument = previousDocument;
                } finally {
                    app.preferences.rulerUnits = previousUnits;
                    app.displayDialogs = previousDialogs;
                    if (first.exists) first.remove();
                    if (changed.exists) changed.remove();
                    if (artwork.exists) artwork.remove();
                    temporary.remove();
                }
            }
        }

        function check(condition, error) {
            if (!condition) throw new Error(error);
        }

        function checkGroup(document) {
            var group = document.layerSets.getByName("Taelgar POIs (Obsidian)");
            check(document.layers.length === 3, "Expected one generated group beside the terrain and legacy group.");
            var order = [];
            for (var i = 0; i < group.layers.length; i++) order.push(group.layers[i].name);
            check(order.join(",") === "World,Continent,Regional,Realm,Local,Detail", "Unexpected tier order.");
            return group;
        }

        function checkFirstPins(group) {
            checkBounds(group.artLayers.getByName("World"), "90,140,112,160");
            checkBounds(group.artLayers.getByName("Detail"), "668,684,688,700");
            checkBounds(group.artLayers.getByName("Local"), "0,0,597,599");
        }

        function checkBounds(layer, expected) {
            var bounds = layer.bounds;
            var values = [];
            for (var i = 0; i < bounds.length; i++) values.push(bounds[i].as("px"));
            var actual = values.join(",");
            check(actual === expected, layer.name + " bounds were " + actual + " instead of " + expected + ".");
        }

        function paint(document, layer, left, top, right, bottom) {
            document.activeLayer = layer;
            var paintColor = new SolidColor();
            paintColor.rgb.hexValue = "22bf5a";
            document.selection.select([[left, top], [right, top], [right, bottom], [left, bottom]]);
            document.selection.fill(paintColor);
            document.selection.deselect();
        }

        function pin(name, x, y, symbol, tier) {
            return '{"id":"Places/' + name + '.md","x":' + x + ',"y":' + y +
                ',"symbol":"' + symbol + '","importance":"' + tier + '"}';
        }

        function writeExport(file, pins) {
            file.encoding = "UTF-8";
            check(file.open("w"), "Could not create the disposable POI export.");
            try {
                check(file.write('{"version":1,"map":"world","coordinateSpace":"photoshop-canvas-pixels",' +
                    '"canvas":{"width":14400,"height":14400},"pins":[' + pins.join(",") + "]}"), "Could not write the disposable POI export.");
            } finally {
                file.close();
            }
        }

        function makeTestFolder() {
            for (var attempt = 0; attempt < 5; attempt++) {
                var unique = new Date().getTime() + "-" + Math.floor(Math.random() * 1000000000);
                var folder = new Folder(Folder.temp.fsName + "/taelgar-poi-smoke-" + unique);
                if (!folder.exists && folder.create()) return folder;
            }
            throw new Error("Could not create a disposable Photoshop test folder.");
        }
    }(TaelgarPoiRefresh));
} finally {
    TaelgarPoiRefreshLibraryOnly = taelgarPoiSmokePreviousMode;
    TaelgarPoiRefresh = taelgarPoiSmokePreviousImporter;
}
taelgarPoiSmokeResult;
