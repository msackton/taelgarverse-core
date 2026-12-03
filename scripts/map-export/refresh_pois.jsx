/* Run from Photoshop's File > Scripts > Browse. Keep the script in the core checkout. */
var TaelgarPoiRefresh = (function (checkout) {
    var groupName = "Taelgar POIs (Obsidian)";
    var ownerNamespace = "https://taelgar.org/ns/photoshop-poi/1.0/";
    var ownerKey = "generatedLayerIds";
    var worldSize = 14400;
    var tiers = ["World", "Continent", "Regional", "Realm", "Local", "Detail"];
    var symbols = ["square", "open-square", "diagonal-square", "crossed-square", "dot", "gate", "triangle"];
    var pending;

    // ExtendScript cannot rely on a native JSON implementation.
    function parseJson(source) {
        source = source.replace(/^\uFEFF/, "");
        var pattern = /"(?:[^"\\\x00-\x1f]|\\(?:["\\\/bfnrt]|u[0-9a-fA-F]{4}))*"|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null|[{}\[\],:]/g;
        var escapeChars = {'"': '"', "\\": "\\", "/": "/", b: "\b", f: "\f", n: "\n", r: "\r", t: "\t"};
        var offset = 0;
        var token;
        advance();
        var value = readValue(0);
        if (token !== null) invalid();
        return value;

        function invalid() {
            throw new Error("Invalid POI export JSON near character " + offset + ".");
        }

        function advance() {
            while (offset < source.length && /[ \t\r\n]/.test(source.charAt(offset))) offset++;
            if (offset === source.length) {
                token = null;
                return;
            }
            pattern.lastIndex = offset;
            var match = pattern.exec(source);
            if (!match || match.index !== offset) invalid();
            token = match[0];
            offset = pattern.lastIndex;
        }

        function readString(quoted) {
            return quoted.slice(1, -1).replace(/\\(?:u([0-9a-fA-F]{4})|(["\\\/bfnrt]))/g, function (_, hex, letter) {
                return hex ? String.fromCharCode(parseInt(hex, 16)) : escapeChars[letter];
            });
        }

        function readValue(depth) {
            if (token === null || depth > 32) invalid();
            var start = token;
            advance();
            if (start === "{" || start === "[") return readCollection(start === "{", depth + 1);
            if (start.charAt(0) === '"') return readString(start);
            if (start === "true") return true;
            if (start === "false") return false;
            if (start === "null") return null;
            if (/-?\d/.test(start)) return Number(start);
            invalid();
        }

        function readCollection(object, depth) {
            var result = object ? {} : [];
            var end = object ? "}" : "]";
            if (token !== end) {
                while (true) {
                    if (object) {
                        if (!token || token.charAt(0) !== '"') invalid();
                        var key = readString(token);
                        if (key === "__proto__" || Object.prototype.hasOwnProperty.call(result, key)) invalid();
                        advance();
                        if (token !== ":") invalid();
                        advance();
                        result[key] = readValue(depth);
                    } else {
                        result.push(readValue(depth));
                    }
                    if (token === end) break;
                    if (token !== ",") invalid();
                    advance();
                }
            }
            advance();
            return result;
        }
    }

    function parseExport(text) {
        var data = parseJson(text);
        if (!data || data.version !== 1 || data.map !== "world" || data.coordinateSpace !== "photoshop-canvas-pixels" ||
            !data.canvas || data.canvas.width !== worldSize || data.canvas.height !== worldSize || !(data.pins instanceof Array)) {
            throw new Error("Select a version 1 POI export for the 14,400 × 14,400 px Taelgar world canvas.");
        }
        var seen = {};
        for (var i = 0; i < data.pins.length; i++) {
            var pin = data.pins[i];
            if (!pin || typeof pin.id !== "string" || !/\S/.test(pin.id) ||
                !axisInWorld(pin.x) || !axisInWorld(pin.y) || typeof pin.importance !== "string" ||
                !/^(?:world|continent|regional|realm|local|detail)$/.test(pin.importance) || indexOf(symbols, pin.symbol) < 0) {
                throw new Error("Invalid POI at entry " + (i + 1) + ". Export the pins again from Taelgarverse.");
            }
            if (Object.prototype.hasOwnProperty.call(seen, "$" + pin.id)) {
                throw new Error("Duplicate POI in the export at entry " + (i + 1) + ".");
            }
            seen["$" + pin.id] = true;
        }
        return data;
    }

    function axisInWorld(value) {
        return typeof value === "number" && value >= 0 && value < worldSize;
    }

    function indexOf(values, value) {
        for (var i = 0; i < values.length; i++) if (values[i] === value) return i;
        return -1;
    }

    function readFile(file) {
        file.encoding = "UTF-8";
        if (!file.open("r")) throw new Error("Could not read the selected POI export.");
        try {
            return file.read();
        } finally {
            file.close();
        }
    }

    function ownershipMetadata(document) {
        if (typeof ExternalObject.AdobeXMPScript === "undefined") {
            ExternalObject.AdobeXMPScript = new ExternalObject("lib:AdobeXMPScript");
        }
        XMPMeta.registerNamespace(ownerNamespace, "taelgarPoi");
        var raw = document.xmpMetadata.rawData;
        return raw ? new XMPMeta(raw) : new XMPMeta();
    }

    function ownership(document) {
        var property = ownershipMetadata(document).getProperty(ownerNamespace, ownerKey);
        return property ? String(property.value) : null;
    }

    function writeOwnership(document, signature) {
        // Keep other document XMP intact. Include the group and all six actual Photoshop IDs.
        var metadata = ownershipMetadata(document);
        metadata.setProperty(ownerNamespace, ownerKey, signature);
        document.xmpMetadata.rawData = metadata.serialize();
        if (ownership(document) !== signature) throw new Error("Photoshop could not record ownership of the generated POI layers.");
    }

    function groupSignature(group) {
        if (group.typename !== "LayerSet" || group.layers.length !== tiers.length) return null;
        var ids = ["v1", group.id];
        for (var i = 0; i < tiers.length; i++) {
            var layer = group.layers[i];
            if (layer.typename !== "ArtLayer" || layer.kind !== LayerKind.NORMAL || layer.name !== tiers[i]) return null;
            ids.push(layer.id);
        }
        return ids.join(":");
    }

    function ownedGroup(document) {
        var knownSignature = ownership(document);
        if (knownSignature !== null && !/^v1:\d+(?::\d+){6}$/.test(knownSignature)) {
            throw new Error("Photoshop found invalid Taelgar POI ownership metadata in this document.");
        }
        var result = null;
        for (var i = 0; i < document.layers.length; i++) {
            var layer = document.layers[i];
            if (layer.name !== groupName) continue;
            var signature = groupSignature(layer);
            if (result || !signature || knownSignature !== signature) {
                throw new Error('Photoshop found a conflicting or changed "' + groupName +
                    '" layer or group. Rename unrelated artwork, or preserve artist changes and restore or remove the generated group.');
            }
            result = layer;
        }
        if (!result && knownSignature && hasOwnedLayer(document, knownSignature.split(":").slice(1))) {
            throw new Error('Restore the top-level "' + groupName + '" group with its original six tiers before refreshing.');
        }
        return result;
    }

    function hasOwnedLayer(parent, ids) {
        for (var i = 0; i < parent.layers.length; i++) {
            var layer = parent.layers[i];
            if (indexOf(ids, String(layer.id)) >= 0 || layer.typename === "LayerSet" && hasOwnedLayer(layer, ids)) return true;
        }
        return false;
    }

    function pixelBounds(layer) {
        var bounds = layer.bounds;
        return [bounds[0].as("px"), bounds[1].as("px"), bounds[2].as("px"), bounds[3].as("px")];
    }

    function openArtwork(pins, artwork) {
        for (var i = 0; i < pins.length; i++) {
            var symbol = pins[i].symbol;
            if (artwork[symbol]) continue;
            var file = new File(checkout.fsName + "/public/images/map-symbols/" + symbol + ".png");
            if (!file.exists) throw new Error("Missing POI artwork. Run the script from the complete taelgarverse-core checkout.");
            var previouslyOpen = app.documents.length;
            var source = app.open(file);
            if (app.documents.length === previouslyOpen) {
                throw new Error("Close the open " + symbol + ".png artwork in Photoshop and try again.");
            }
            artwork[symbol] = {document: source};
            if (source.layers.length !== 1 || source.activeLayer.isBackgroundLayer) {
                throw new Error("Photoshop could not open " + symbol + ".png as transparent artwork.");
            }
            var raster = artwork[symbol];
            raster.layer = source.activeLayer;
            raster.bounds = pixelBounds(raster.layer);
            if (raster.bounds[0] >= raster.bounds[2] || raster.bounds[1] >= raster.bounds[3]) {
                throw new Error("The POI artwork for " + symbol + " is blank.");
            }
            raster.width = source.width.as("px");
            raster.height = source.height.as("px");
        }
    }

    function drawPin(document, parent, pin, raster) {
        app.activeDocument = raster.document;
        var layer = raster.layer.duplicate(document, ElementPlacement.PLACEATBEGINNING);
        app.activeDocument = document;
        layer.move(parent, ElementPlacement.INSIDE);
        var bounds = pixelBounds(layer);
        var sourceBounds = raster.bounds;
        if (bounds[2] - bounds[0] !== sourceBounds[2] - sourceBounds[0] || bounds[3] - bounds[1] !== sourceBounds[3] - sourceBounds[1]) {
            throw new Error("Photoshop did not copy the " + pin.symbol + " artwork at its native pixel size.");
        }

        // Pin coordinates are the center of the full PNG, including transparent padding.
        // Snap its upper-left edge to the nearest integer, towards larger coordinates on a tie.
        var dx = Math.round(pin.x - raster.width / 2) + sourceBounds[0] - bounds[0];
        var dy = Math.round(pin.y - raster.height / 2) + sourceBounds[1] - bounds[1];
        if (dx || dy) layer.translate(new UnitValue(dx, "px"), new UnitValue(dy, "px"));
        return layer;
    }

    function drawTier(document, group, pins, artwork) {
        if (!pins.length) return group.artLayers.add();
        if (pins.length === 1) return drawPin(document, group, pins[0], artwork[pins[0].symbol]);
        var stack = group.layerSets.add();
        for (var i = 0; i < pins.length; i++) drawPin(document, stack, pins[i], artwork[pins[i].symbol]);
        return stack.merge();
    }

    function refreshInHistory() {
        var job = pending;
        job.started = true;
        try {
            var document = job.document;
            var previousLayers = [];
            var tierVisibility = [];
            var groupVisible = !job.group || job.group.visible;
            var tierPins = {};
            for (var i = 0; i < tiers.length; i++) {
                tierPins[tiers[i].toLowerCase()] = [];
                if (job.group) {
                    previousLayers.push(job.group.layers[i]);
                    tierVisibility.push(previousLayers[i].visible);
                }
            }
            for (var j = 0; j < job.pins.length; j++) tierPins[job.pins[j].importance].push(job.pins[j]);

            var firstLayer = document.layers[0];
            document.activeLayer = firstLayer;
            var staging = document.layerSets.add();
            var freshLayers = [];
            var activeLayer = job.activeLayer;
            for (var tier = tiers.length - 1; tier >= 0; tier--) {
                var name = tiers[tier];
                freshLayers[tier] = drawTier(document, staging, tierPins[name.toLowerCase()], job.artwork);
                freshLayers[tier].name = name;
                if (job.group && previousLayers[tier].id === activeLayer.id) activeLayer = freshLayers[tier];
            }

            var group = job.group || staging;
            if (job.group) {
                for (var move = tiers.length - 1; move >= 0; move--) {
                    freshLayers[move].move(group.layers[0], ElementPlacement.PLACEBEFORE);
                }
                for (var remove = 0; remove < tiers.length; remove++) previousLayers[remove].remove();
                staging.remove();
            } else {
                if (document.layers[0].id !== group.id) group.move(firstLayer, ElementPlacement.PLACEBEFORE);
                group.name = groupName;
            }

            var signature = groupSignature(group);
            if (!signature) throw new Error("Photoshop could not assemble the six POI artwork layers.");
            document.activeLayer = activeLayer;
            if (job.group) {
                // Photoshop can show layers when moving them or restoring the active selection.
                for (var visibility = 0; visibility < tiers.length; visibility++) {
                    freshLayers[visibility].visible = tierVisibility[visibility];
                }
                group.visible = groupVisible;
            }
            job.writingMetadata = true;
            writeOwnership(document, signature);
            job.completed = true;
        } catch (error) {
            // Report outside suspendHistory so the caller can restore the prior state even
            // when Photoshop does not propagate exceptions from the callback.
            job.error = error;
        }
    }

    function closeArtwork(artwork) {
        var closeError;
        for (var i = 0; i < symbols.length; i++) {
            var raster = artwork[symbols[i]];
            if (!raster) continue;
            try {
                app.activeDocument = raster.document;
                raster.document.close(SaveOptions.DONOTSAVECHANGES);
            } catch (error) {
                closeError = error;
            }
        }
        if (closeError) throw closeError;
    }

    function run(file) {
        if (!app.documents.length) throw new Error("Open the full Taelgar Photoshop world map first.");
        var document = app.activeDocument;
        var data = parseExport(readFile(file));
        var previousDialogs = app.displayDialogs;
        var previousRulers = app.preferences.rulerUnits;
        var artwork = {};
        try {
            app.displayDialogs = DialogModes.NO;
            app.preferences.rulerUnits = Units.PIXELS;
            if (document.width.as("px") !== worldSize || document.height.as("px") !== worldSize ||
                document.mode !== DocumentMode.RGB) {
                throw new Error("Open the full 14,400 × 14,400 px Taelgar RGB world map in Photoshop.");
            }
            var group = ownedGroup(document);
            var activeLayer = document.activeLayer;
            openArtwork(data.pins, artwork);
            app.activeDocument = document;

            var previousHistory = document.activeHistoryState;
            var previousMetadata = document.xmpMetadata.rawData;
            pending = {document: document, group: group, pins: data.pins, artwork: artwork, activeLayer: activeLayer};
            try {
                document.suspendHistory("Refresh Taelgar POIs", "TaelgarPoiRefresh.refreshInHistory()");
                if (!pending.completed) throw pending.error || new Error("Photoshop interrupted the POI refresh.");
            } catch (error) {
                if (pending.started) {
                    app.activeDocument = document;
                    document.activeHistoryState = previousHistory;
                    if (pending.writingMetadata && document.xmpMetadata.rawData !== previousMetadata) {
                        document.xmpMetadata.rawData = previousMetadata;
                    }
                }
                throw error;
            } finally {
                pending = null;
            }
            return data.pins.length;
        } finally {
            try {
                closeArtwork(artwork);
            } finally {
                app.activeDocument = document;
                app.preferences.rulerUnits = previousRulers;
                app.displayDialogs = previousDialogs;
            }
        }
    }

    return {run: run, parseExport: parseExport, refreshInHistory: refreshInHistory};
}(new File($.fileName).parent.parent.parent));

if (typeof TaelgarPoiRefreshLibraryOnly === "undefined" || !TaelgarPoiRefreshLibraryOnly) {
    try {
        if (!app.documents.length) throw new Error("Open the full Taelgar Photoshop world map first.");
        var taelgarPoiFile = File.openDialog("Select the Taelgar world POI export JSON");
        if (taelgarPoiFile) {
            var taelgarPoiCount = TaelgarPoiRefresh.run(taelgarPoiFile);
            alert("Refreshed " + taelgarPoiCount + (taelgarPoiCount === 1 ? " POI." : " POIs."));
        }
    } catch (taelgarPoiError) {
        alert("Taelgar POIs could not be refreshed.\n\n" + taelgarPoiError.message);
    }
}
