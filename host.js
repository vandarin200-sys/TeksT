(() => {
  // js/perf.js
  var enabled = false;
  try {
    if (typeof window !== "undefined") {
      const search = window.location && window.location.search || "";
      let stored = null;
      try {
        stored = window.localStorage ? window.localStorage.getItem("tekst.profile") : null;
      } catch (_) {
        stored = null;
      }
      enabled = Boolean(window.TEKST_PROFILE) || search.indexOf("tekstProfile=1") !== -1 || stored === "1";
    }
  } catch (_) {
    enabled = false;
  }
  var counters = /* @__PURE__ */ Object.create(null);
  var timers = /* @__PURE__ */ Object.create(null);
  function clock() {
    try {
      if (typeof performance !== "undefined" && typeof performance.now === "function") {
        return performance.now();
      }
    } catch (_) {
    }
    return Date.now();
  }
  var startedAt = clock();
  function perfCount(name, amount) {
    if (!enabled) return;
    counters[name] = (counters[name] || 0) + (amount == null ? 1 : amount);
  }
  function perfBegin(name) {
    if (!enabled) return null;
    return { name, at: clock() };
  }
  function perfFinish(span) {
    if (!span) return 0;
    const duration = clock() - span.at;
    const slot = timers[span.name] || (timers[span.name] = { count: 0, total: 0, max: 0 });
    slot.count += 1;
    slot.total += duration;
    if (duration > slot.max) slot.max = duration;
    return duration;
  }
  function perfMeasure(name) {
    const span = perfBegin(name);
    if (!span) return function noop() {
    };
    return function end() {
      perfFinish(span);
    };
  }
  function buildReport() {
    const timings = {};
    for (const name of Object.keys(timers)) {
      const slot = timers[name];
      timings[name] = {
        count: slot.count,
        avgMs: +(slot.total / Math.max(1, slot.count)).toFixed(2),
        maxMs: +slot.max.toFixed(2)
      };
    }
    return {
      uptimeMs: Math.round(clock() - startedAt),
      counters: Object.assign({}, counters),
      timings
    };
  }
  function perfReport() {
    if (!enabled) return null;
    const report = buildReport();
    try {
      console.log("[TeksT perf]", report.counters, report.timings);
      if (typeof console.table === "function") console.table(report.timings);
    } catch (_) {
    }
    try {
      const label = document.getElementById("layer-status-meta");
      if (label) {
        const parts = Object.keys(report.timings).map(
          (name) => `${name} ${report.timings[name].avgMs}ms x${report.timings[name].count}`
        );
        const counts = Object.keys(report.counters).map((name) => `${name}=${report.counters[name]}`);
        label.textContent = "PERF " + parts.concat(counts).join(" | ");
      }
    } catch (_) {
    }
    return report;
  }
  function perfReset() {
    for (const key of Object.keys(counters)) delete counters[key];
    for (const key of Object.keys(timers)) delete timers[key];
  }
  function instrumentHost(action5, core3) {
    if (!enabled) return;
    try {
      if (action5 && typeof action5.batchPlay === "function" && !action5.batchPlay.__tekstPerf) {
        const original = action5.batchPlay;
        const wrapped = function(...args) {
          perfCount("batchPlay");
          const span = perfBegin("batchPlay");
          try {
            const result = original.apply(this, args);
            if (result && typeof result.then === "function") {
              return result.then(
                (value) => {
                  perfFinish(span);
                  return value;
                },
                (error) => {
                  perfFinish(span);
                  throw error;
                }
              );
            }
            perfFinish(span);
            return result;
          } catch (error) {
            perfFinish(span);
            throw error;
          }
        };
        wrapped.__tekstPerf = true;
        action5.batchPlay = wrapped;
      }
    } catch (_) {
    }
    try {
      if (core3 && typeof core3.executeAsModal === "function" && !core3.executeAsModal.__tekstPerf) {
        const original = core3.executeAsModal;
        const wrapped = function(...args) {
          perfCount("executeAsModal");
          const span = perfBegin("executeAsModal");
          try {
            const result = original.apply(this, args);
            if (result && typeof result.then === "function") {
              return result.then(
                (value) => {
                  perfFinish(span);
                  return value;
                },
                (error) => {
                  perfFinish(span);
                  throw error;
                }
              );
            }
            perfFinish(span);
            return result;
          } catch (error) {
            perfFinish(span);
            throw error;
          }
        };
        wrapped.__tekstPerf = true;
        core3.executeAsModal = wrapped;
      }
    } catch (_) {
    }
  }
  if (enabled && typeof window !== "undefined") {
    window.TeksTPerf = { report: perfReport, reset: perfReset, enabled: true };
  }

  // js/photoshop.js
  var _uxpRequire = (name) => {
    try {
      const nativeRequire = typeof globalThis !== "undefined" ? globalThis.require : null;
      if (typeof nativeRequire === "function") return nativeRequire(name);
      if (typeof window !== "undefined" && typeof window.require === "function") return window.require(name);
    } catch (_) {
    }
    return {};
  };
  var { app, core, action, constants } = _uxpRequire("photoshop");
  instrumentHost(action, core);
  function getPhotoshopContext() {
    const endRead = perfMeasure("psContextRead");
    try {
      return readPhotoshopContext();
    } finally {
      endRead();
    }
  }
  function readPhotoshopContext() {
    if (!app) {
      return { ok: false, code: "NO_DOCUMENT", message: "No Photoshop Document Open", meta: "Open a PSD", textLayers: [] };
    }
    const doc = app.activeDocument;
    if (!doc) {
      return {
        ok: false,
        code: "NO_DOCUMENT",
        message: "No Photoshop Document Open",
        meta: "Open a PSD",
        textLayers: []
      };
    }
    const rawActiveLayers = Array.isArray(doc.activeLayers) ? doc.activeLayers : [];
    const activeLayers = rawActiveLayers.filter((layer) => {
      try {
        if (!layer) return false;
        void layer.kind;
        void layer.name;
        return true;
      } catch (_) {
        return false;
      }
    });
    if (activeLayers.length === 0) {
      return {
        ok: false,
        code: "NO_LAYER",
        message: "Select at least one text layer.",
        meta: doc.name,
        textLayers: []
      };
    }
    const textLayers = activeLayers.filter((layer) => layer.kind === constants.LayerKind.TEXT);
    if (textLayers.length === 0) {
      return {
        ok: false,
        code: "NOT_TEXT_LAYER",
        message: `Layer "${activeLayers[0].name}" is not a Text Layer.`,
        meta: String(activeLayers[0].kind || "Layer"),
        textLayers: []
      };
    }
    const locked = textLayers.filter((layer) => layer.locked);
    if (locked.length === textLayers.length) {
      return {
        ok: false,
        code: "LAYER_LOCKED",
        message: `Text layer "${locked[0].name}" is locked.`,
        meta: "Unlock layer",
        textLayers: []
      };
    }
    const editableLayers = textLayers.filter((layer) => !layer.locked);
    const primary = editableLayers[0];
    let previewText = primary.name;
    let currentFont = "Unknown";
    let layerWarp = null;
    let paragraphAlignment = null;
    let textKind = "point";
    try {
      if (primary.textItem) {
        const rawContents = primary.textItem.contents;
        if (typeof rawContents === "string" && rawContents.length > 0) {
          previewText = rawContents;
        } else if (rawContents != null) {
          previewText = String(rawContents);
        }
        currentFont = primary.textItem.characterStyle?.font || primary.textItem.font || "Default";
        try {
          const justification = primary.textItem.paragraphStyle?.justification;
          if (justification != null) paragraphAlignment = String(justification);
        } catch (_) {
        }
        try {
          const k = primary.textItem.kind;
          if (k != null) textKind = String(k).toLowerCase();
        } catch (_) {
        }
        try {
          const w = primary.textItem.warpStyle;
          if (w) {
            layerWarp = {
              style: w.style && String(w.style) || "none",
              bend: Number.isFinite(Number(w.bend)) ? Number(w.bend) : 0,
              horizontalDistortion: Number.isFinite(Number(w.horizontalDistortion)) ? Number(w.horizontalDistortion) : 0,
              verticalDistortion: Number.isFinite(Number(w.verticalDistortion)) ? Number(w.verticalDistortion) : 0,
              direction: w.direction && String(w.direction) || "horizontal"
            };
          }
        } catch (_) {
        }
      }
    } catch {
    }
    return {
      ok: true,
      code: "READY",
      doc,
      message: editableLayers.length > 1 ? `${editableLayers.length} Text Layers Selected` : primary.name,
      meta: editableLayers.length > 1 ? "Batch Ready" : currentFont,
      currentFont,
      previewText,
      textLayers: editableLayers,
      layerWarp,
      paragraphAlignment,
      textKind
    };
  }
  function getActiveTextLayers(doc) {
    const targetDoc = doc || (app ? app.activeDocument : null);
    if (!targetDoc) return [];
    const rawActiveLayers = Array.isArray(targetDoc.activeLayers) ? targetDoc.activeLayers : [];
    return rawActiveLayers.filter((layer) => {
      try {
        if (!layer) return false;
        void layer.id;
        return layer.kind === constants.LayerKind.TEXT;
      } catch (_) {
        return false;
      }
    });
  }
  async function runInModal(commandName, taskFn) {
    const doc = app.activeDocument;
    if (!doc) {
      throw new Error("No active document open in Photoshop.");
    }
    return core.executeAsModal(
      async (executionContext) => {
        const hostControl = executionContext.hostControl;
        const suspensionID = await hostControl.suspendHistory({
          documentID: doc.id,
          name: commandName
        });
        try {
          const result = await taskFn(executionContext, doc);
          await hostControl.resumeHistory(suspensionID);
          return result;
        } catch (error) {
          await hostControl.resumeHistory(suspensionID, false);
          throw error;
        }
      },
      { commandName }
    );
  }
  async function selectLayerById(layerId) {
    if (layerId == null) return;
    try {
      await action.batchPlay(
        [
          {
            _obj: "select",
            _target: [{ _ref: "layer", _id: layerId }],
            makeVisible: false,
            _options: { dialogOptions: "dontDisplay" }
          }
        ],
        {}
      );
    } catch (err) {
      try {
        console.warn("TeksT selectLayerById failed:", err && err.message ? err.message : err);
      } catch (_) {
      }
    }
  }
  function buildGroupName(layerName, presetName) {
    const layer = String(layerName || "Text").trim() || "Text";
    let preset = String(presetName || "TeksT").trim() || "TeksT";
    const layerWord = layer.replace(/[^a-z0-9]/gi, "").toLowerCase();
    const match = preset.match(/^(\S+)\s*[-\u2013\u2014]?\s*(.+)$/);
    if (layerWord && match) {
      const head = match[1].replace(/[^a-z0-9]/gi, "").toLowerCase();
      const remainder = match[2].trim();
      if (head && head === layerWord && /[a-z0-9]/i.test(remainder)) {
        preset = remainder;
      }
    }
    const name = preset && preset.toLowerCase() !== layer.toLowerCase() ? `${layer} - ${preset}` : layer;
    return name.slice(0, 200);
  }
  function readLayerPosition(layer) {
    try {
      const bounds = layer.bounds;
      if (!bounds) return null;
      const left = Number(bounds.left);
      const top = Number(bounds.top);
      if (!Number.isFinite(left) || !Number.isFinite(top)) return null;
      return { left, top };
    } catch (_) {
      return null;
    }
  }
  async function translateLayerById(layerId, dx, dy) {
    if (!dx && !dy) return;
    await action.batchPlay(
      [
        {
          _obj: "transform",
          _target: [{ _ref: "layer", _id: layerId }],
          freeTransformCenterState: { _enum: "quadCenterState", _value: "QCSAverage" },
          offset: {
            _obj: "offset",
            horizontal: { _unit: "pixelsUnit", _value: dx },
            vertical: { _unit: "pixelsUnit", _value: dy }
          },
          _options: { dialogOptions: "dontDisplay" }
        }
      ],
      {}
    );
  }
  async function restoreLayerPositions(layers, before) {
    for (let index = 0; index < layers.length; index += 1) {
      const original = before[index];
      if (!original) continue;
      const current = readLayerPosition(layers[index]);
      if (!current) continue;
      const dx = original.left - current.left;
      const dy = original.top - current.top;
      if (Math.abs(dx) > 1.5 || Math.abs(dy) > 1.5) {
        try {
          await translateLayerById(layers[index].id, dx, dy);
        } catch (_) {
        }
      }
    }
  }
  async function moveLayerIntoGroupById(layerId, groupId) {
    const results = await action.batchPlay(
      [
        {
          _obj: "move",
          _target: [{ _ref: "layer", _id: layerId }],
          to: { _ref: "layer", _id: groupId },
          _options: { dialogOptions: "dontDisplay" }
        }
      ],
      {}
    );
    const result = Array.isArray(results) ? results[0] : null;
    if (result && (result._obj === "error" || result.message)) {
      throw new Error(result.message || "Photoshop could not move the layer into the group.");
    }
  }
  async function safeMoveLayerIntoGroupById(layerId, groupId) {
    try {
      await moveLayerIntoGroupById(layerId, groupId);
      return true;
    } catch (_) {
      return false;
    }
  }
  async function createGroupFromLayers(doc, groupName, layersToGroup) {
    if (!doc || !Array.isArray(layersToGroup)) return null;
    const layers = [];
    const seen = /* @__PURE__ */ new Set();
    for (const layer of layersToGroup) {
      let id = null;
      try {
        id = layer && layer.id;
      } catch (_) {
        id = null;
      }
      if (id == null || seen.has(id)) continue;
      seen.add(id);
      layers.push(layer);
    }
    if (layers.length === 0) return null;
    const name = String(groupName || "TeksT Group").trim().slice(0, 200) || "TeksT Group";
    const before = layers.map(readLayerPosition);
    try {
      const group2 = await doc.createLayerGroup({ name, fromLayers: layers });
      if (group2) {
        await restoreLayerPositions(layers, before);
        return group2;
      }
    } catch (_) {
    }
    let group = null;
    const moved = [];
    const parents = layers.map((layer) => {
      try {
        return layer.parent || null;
      } catch (_) {
        return null;
      }
    });
    try {
      group = await doc.createLayerGroup({ name });
      if (!group) throw new Error("Photoshop could not create a layer group.");
      for (const layer of layers) {
        const ok = await safeMoveLayerIntoGroupById(layer.id, group.id);
        if (ok) moved.push(layer);
      }
      if (moved.length === 0) throw new Error("No layer could be moved into the group.");
      await restoreLayerPositions(layers, before);
      return group;
    } catch (err) {
      for (let index = 0; index < moved.length; index += 1) {
        const layer = moved[index];
        const parent = parents[layers.indexOf(layer)];
        if (!layer || !parent) continue;
        try {
          await layer.move(parent, constants.ElementPlacement.PLACEINSIDE);
        } catch (_) {
        }
      }
      try {
        if (group && typeof group.delete === "function") await group.delete();
      } catch (_) {
      }
      throw new Error("Could not group the styled layer: " + (err && err.message ? err.message : String(err)));
    }
  }
  async function duplicateTextLayerNonDestructive(layer, suffix = " (TeksT)") {
    const duplicated = await layer.duplicate();
    duplicated.name = `${layer.name}${suffix}`;
    return duplicated;
  }
  async function readSelectedLayerEffects() {
    const res = await action.batchPlay(
      [
        {
          _obj: "get",
          _target: [
            { _property: "layerEffects" },
            { _ref: "layer", _enum: "ordinal", _value: "targetEnum" }
          ],
          _options: { dialogOptions: "dontDisplay" }
        }
      ],
      {}
    );
    return res?.[0]?.layerEffects || null;
  }
  function subscribeSelectionChanges(callback) {
    const events = ["select", "open", "close", "set"];
    const listener = (eventName, descriptor) => {
      try {
        callback(eventName, descriptor);
      } catch (err) {
        try {
          console.warn("TeksT selection listener error:", err && err.message ? err.message : err);
        } catch (_) {
        }
      }
    };
    if (!action || typeof action.addNotificationListener !== "function") {
      return () => {
      };
    }
    try {
      action.addNotificationListener(events, listener);
    } catch (err) {
      try {
        console.warn("TeksT could not attach selection listener:", err && err.message ? err.message : err);
      } catch (_) {
      }
      return () => {
      };
    }
    return () => {
      try {
        action.removeNotificationListener(events, listener);
      } catch {
      }
    };
  }

  // js/font-dependencies.js
  var _uxpRequire2 = (name) => {
    try {
      const nativeRequire = typeof globalThis !== "undefined" ? globalThis.require : null;
      if (typeof nativeRequire === "function") return nativeRequire(name);
      if (typeof window !== "undefined" && typeof window.require === "function") return window.require(name);
    } catch (_) {
    }
    return {};
  };
  var { app: app2 } = _uxpRequire2("photoshop");
  var FONT_CATALOG = {
    Bangers: { family: "Bangers", postScript: "Bangers-Regular", style: "Regular", weight: "400", filename: "Bangers-Regular.ttf", downloadUrl: "https://raw.githubusercontent.com/google/fonts/main/ofl/bangers/Bangers-Regular.ttf", license: "SIL Open Font License 1.1", licenseFile: "OFL-1.1.txt", licenseUrl: "https://raw.githubusercontent.com/google/fonts/main/ofl/bangers/OFL.txt", sourceUrl: "https://fonts.google.com/specimen/Bangers", category: "Comic SFX", groups: ["comic"], note: "Explosive comic display" },
    Anton: { family: "Anton", postScript: "Anton-Regular", style: "Regular", weight: "400", filename: "Anton-Regular.ttf", downloadUrl: "https://raw.githubusercontent.com/google/fonts/main/ofl/anton/Anton-Regular.ttf", license: "SIL Open Font License 1.1", licenseFile: "OFL-1.1.txt", licenseUrl: "https://raw.githubusercontent.com/google/fonts/main/ofl/anton/OFL.txt", sourceUrl: "https://fonts.google.com/specimen/Anton", category: "Comic SFX", groups: ["comic"], note: "Heavy condensed impact" },
    "Permanent Marker": { family: "Permanent Marker", postScript: "PermanentMarker-Regular", style: "Regular", weight: "400", filename: "PermanentMarker-Regular.ttf", downloadUrl: "https://raw.githubusercontent.com/google/fonts/main/apache/permanentmarker/PermanentMarker-Regular.ttf", license: "Apache License 2.0", licenseFile: "Apache-2.0.txt", licenseUrl: "https://raw.githubusercontent.com/google/fonts/main/apache/permanentmarker/LICENSE.txt", sourceUrl: "https://fonts.google.com/specimen/Permanent+Marker", category: "Comic SFX", groups: ["comic"], note: "Hand-drawn comic marker" },
    "Black Ops One": { family: "Black Ops One", postScript: "BlackOpsOne-Regular", style: "Regular", weight: "400", filename: "BlackOpsOne-Regular.ttf", downloadUrl: "https://raw.githubusercontent.com/google/fonts/main/ofl/blackopsone/BlackOpsOne-Regular.ttf", license: "SIL Open Font License 1.1", licenseFile: "OFL-1.1.txt", licenseUrl: "https://raw.githubusercontent.com/google/fonts/main/ofl/blackopsone/OFL.txt", sourceUrl: "https://fonts.google.com/specimen/Black+Ops+One", category: "Comic SFX", groups: ["comic"], note: "Angular stencil SFX" },
    Caveat: { family: "Caveat", postScript: "Caveat-Bold", style: "Bold", weight: "700", filename: "Caveat-Variable.ttf", downloadUrl: "https://raw.githubusercontent.com/google/fonts/main/ofl/caveat/Caveat%5Bwght%5D.ttf", license: "SIL Open Font License 1.1", licenseFile: "OFL-1.1.txt", licenseUrl: "https://raw.githubusercontent.com/google/fonts/main/ofl/caveat/OFL.txt", sourceUrl: "https://fonts.google.com/specimen/Caveat", category: "Manga SFX", groups: ["manga", "cartoon", "typography"], variable: true, note: "Expressive webtoon brush" },
    "Reggae One": { family: "Reggae One", postScript: "ReggaeOne-Regular", style: "Regular", weight: "400", filename: "ReggaeOne-Regular.ttf", downloadUrl: "https://raw.githubusercontent.com/google/fonts/main/ofl/reggaeone/ReggaeOne-Regular.ttf", license: "SIL Open Font License 1.1", licenseFile: "OFL-1.1.txt", licenseUrl: "https://raw.githubusercontent.com/google/fonts/main/ofl/reggaeone/OFL.txt", sourceUrl: "https://fonts.google.com/specimen/Reggae+One", category: "Manga SFX", groups: ["manga"], note: "Sharp manga brush-display" },
    "Dela Gothic One": { family: "Dela Gothic One", postScript: "DelaGothicOne-Regular", style: "Regular", weight: "400", filename: "DelaGothicOne-Regular.ttf", downloadUrl: "https://raw.githubusercontent.com/google/fonts/main/ofl/delagothicone/DelaGothicOne-Regular.ttf", license: "SIL Open Font License 1.1", licenseFile: "OFL-1.1.txt", licenseUrl: "https://raw.githubusercontent.com/google/fonts/main/ofl/delagothicone/OFL.txt", sourceUrl: "https://fonts.google.com/specimen/Dela+Gothic+One", category: "Manga SFX", groups: ["manga"], note: "Ultra-heavy Japanese ink gothic" },
    Syne: { family: "Syne", postScript: "Syne-ExtraBold", style: "ExtraBold", weight: "800", filename: "Syne-Variable.ttf", downloadUrl: "https://raw.githubusercontent.com/google/fonts/main/ofl/syne/Syne%5Bwght%5D.ttf", license: "SIL Open Font License 1.1", licenseFile: "OFL-1.1.txt", licenseUrl: "https://raw.githubusercontent.com/google/fonts/main/ofl/syne/OFL.txt", sourceUrl: "https://fonts.google.com/specimen/Syne", category: "Manga SFX", groups: ["manga"], variable: true, note: "Wide kinetic slash display" },
    "Rubik Bubbles": { family: "Rubik Bubbles", postScript: "RubikBubbles-Regular", style: "Regular", weight: "400", filename: "RubikBubbles-Regular.ttf", downloadUrl: "https://raw.githubusercontent.com/google/fonts/main/ofl/rubikbubbles/RubikBubbles-Regular.ttf", license: "SIL Open Font License 1.1", licenseFile: "OFL-1.1.txt", licenseUrl: "https://raw.githubusercontent.com/google/fonts/main/ofl/rubikbubbles/OFL.txt", sourceUrl: "https://fonts.google.com/specimen/Rubik+Bubbles", category: "Cartoon", groups: ["cartoon"], note: "Soft bubbly cartoon" },
    Fredoka: { family: "Fredoka", postScript: "Fredoka-Bold", style: "Bold", weight: "700", filename: "Fredoka-Variable.ttf", downloadUrl: "https://raw.githubusercontent.com/google/fonts/main/ofl/fredoka/Fredoka%5Bwdth%2Cwght%5D.ttf", license: "SIL Open Font License 1.1", licenseFile: "OFL-1.1.txt", licenseUrl: "https://raw.githubusercontent.com/google/fonts/main/ofl/fredoka/OFL.txt", sourceUrl: "https://fonts.google.com/specimen/Fredoka", category: "Cartoon", groups: ["cartoon"], variable: true, note: "Rounded friendly bounce" },
    Creepster: { family: "Creepster", postScript: "Creepster-Regular", style: "Regular", weight: "400", filename: "Creepster-Regular.ttf", downloadUrl: "https://raw.githubusercontent.com/google/fonts/main/ofl/creepster/Creepster-Regular.ttf", license: "SIL Open Font License 1.1", licenseFile: "OFL-1.1.txt", licenseUrl: "https://raw.githubusercontent.com/google/fonts/main/ofl/creepster/OFL.txt", sourceUrl: "https://fonts.google.com/specimen/Creepster", category: "Cartoon", groups: ["cartoon"], note: "Slimy/spooky SFX display" },
    Righteous: { family: "Righteous", postScript: "Righteous-Regular", style: "Regular", weight: "400", filename: "Righteous-Regular.ttf", downloadUrl: "https://raw.githubusercontent.com/google/fonts/main/ofl/righteous/Righteous-Regular.ttf", license: "SIL Open Font License 1.1", licenseFile: "OFL-1.1.txt", licenseUrl: "https://raw.githubusercontent.com/google/fonts/main/ofl/righteous/OFL.txt", sourceUrl: "https://fonts.google.com/specimen/Righteous", category: "Typography", groups: ["typography"], note: "Retro geometric display" },
    "Playfair Display": { family: "Playfair Display", postScript: "PlayfairDisplay-Bold", style: "Bold", weight: "700", filename: "PlayfairDisplay-Variable.ttf", downloadUrl: "https://raw.githubusercontent.com/google/fonts/main/ofl/playfairdisplay/PlayfairDisplay%5Bwght%5D.ttf", license: "SIL Open Font License 1.1", licenseFile: "OFL-1.1.txt", licenseUrl: "https://raw.githubusercontent.com/google/fonts/main/ofl/playfairdisplay/OFL.txt", sourceUrl: "https://fonts.google.com/specimen/Playfair+Display", category: "Typography", groups: ["typography"], variable: true, note: "Editorial high-contrast serif" }
  };
  var FONT_DEPENDENCY_VERSION = 1;
  var MAX_FONT_DOWNLOAD_BYTES = 12 * 1024 * 1024;
  function norm(value) {
    return String(value || "").replace(/[^a-z0-9]/gi, "").toLowerCase();
  }
  function catalogEntry(family, postScript) {
    if (family && FONT_CATALOG[family]) return FONT_CATALOG[family];
    const needle = norm(family);
    if (needle) {
      for (const key of Object.keys(FONT_CATALOG)) {
        if (norm(key) === needle) return FONT_CATALOG[key];
      }
    }
    const ps = norm(postScript);
    if (ps) {
      for (const key of Object.keys(FONT_CATALOG)) {
        if (norm(FONT_CATALOG[key].postScript) === ps) return FONT_CATALOG[key];
      }
    }
    if (family) {
      return {
        family,
        postScript: postScript || family,
        style: "Regular",
        weight: "400",
        filename: (postScript || family).replace(/[^a-z0-9._-]/gi, "") + ".ttf",
        bytes: 0,
        license: "Unknown",
        sourceUrl: "",
        downloadUrl: "",
        licenseUrl: "",
        category: "Typography",
        downloadable: false
      };
    }
    return null;
  }
  function isVariableFontDependency(dependency) {
    return Boolean(
      catalogEntry(
        dependency?.family || dependency?.fontFamily,
        dependency?.postScript || dependency?.fontPostScript
      )?.variable
    );
  }
  function toFontBytes(value) {
    if (value instanceof Uint8Array) return value;
    if (value instanceof ArrayBuffer) return new Uint8Array(value);
    if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    return null;
  }
  function decodeFontName(bytes, platform) {
    if (platform === 0 || platform === 3) {
      let value2 = "";
      for (let i = 0; i + 1 < bytes.length; i += 2) {
        value2 += String.fromCharCode(bytes[i] << 8 | bytes[i + 1]);
      }
      return value2.replace(/\0/g, "").trim();
    }
    let value = "";
    for (let i = 0; i < bytes.length; i += 1) value += String.fromCharCode(bytes[i]);
    return value.replace(/\0/g, "").trim();
  }
  function inspectFontBytes(value) {
    const bytes = toFontBytes(value);
    if (!bytes || bytes.length < 1024) return null;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const signature = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
    if (signature !== "OTTO" && signature !== "true" && !(bytes[0] === 0 && bytes[1] === 1 && bytes[2] === 0 && bytes[3] === 0)) return null;
    const tableCount = view.getUint16(4, false);
    if (!tableCount || tableCount > 256 || 12 + tableCount * 16 > bytes.length) return null;
    const tables = /* @__PURE__ */ new Map();
    for (let i = 0; i < tableCount; i += 1) {
      const offset = 12 + i * 16;
      const tag = String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]);
      const tableOffset = view.getUint32(offset + 8, false);
      const tableLength = view.getUint32(offset + 12, false);
      if (tableOffset + tableLength > bytes.length) return null;
      tables.set(tag, { offset: tableOffset, length: tableLength });
    }
    const head = tables.get("head");
    const maxp = tables.get("maxp");
    const cmap = tables.get("cmap");
    const hasTrueTypeOutlines = tables.has("glyf") && tables.has("loca");
    const hasCffOutlines = tables.has("CFF ") || tables.has("CFF2");
    if (!head || head.length < 54 || !maxp || maxp.length < 6 || !cmap || cmap.length < 4 || !hasTrueTypeOutlines && !hasCffOutlines) return null;
    const nameTable = tables.get("name");
    if (!nameTable || nameTable.length < 6) return null;
    const nameBase = nameTable.offset;
    const nameCount = view.getUint16(nameBase + 2, false);
    const stringsOffset = view.getUint16(nameBase + 4, false);
    if (nameCount > 4096 || nameBase + 6 + nameCount * 12 > bytes.length) return null;
    const names = { family: [], postScript: [] };
    for (let i = 0; i < nameCount; i += 1) {
      const record = nameBase + 6 + i * 12;
      const platform = view.getUint16(record, false);
      const nameId = view.getUint16(record + 6, false);
      const length = view.getUint16(record + 8, false);
      const relativeOffset = view.getUint16(record + 10, false);
      const stringStart = nameBase + stringsOffset + relativeOffset;
      if (stringStart + length > nameBase + nameTable.length) return null;
      if (nameId !== 1 && nameId !== 6 && nameId !== 16) continue;
      const decoded = decodeFontName(bytes.subarray(stringStart, stringStart + length), platform);
      if (!decoded) continue;
      if (nameId === 6) names.postScript.push(decoded);
      else names.family.push(decoded);
    }
    if (!names.family.length || !names.postScript.length) return null;
    let weightRange = null;
    const fvar = tables.get("fvar");
    if (fvar && fvar.length >= 16) {
      const axesOffset = fvar.offset + view.getUint16(fvar.offset + 4, false);
      const axisCount = view.getUint16(fvar.offset + 8, false);
      const axisSize = view.getUint16(fvar.offset + 10, false);
      if (axisCount > 64 || axisSize < 20 || axesOffset + axisCount * axisSize > fvar.offset + fvar.length) return null;
      for (let i = 0; i < axisCount; i += 1) {
        const axis = axesOffset + i * axisSize;
        const tag = String.fromCharCode(bytes[axis], bytes[axis + 1], bytes[axis + 2], bytes[axis + 3]);
        if (tag === "wght") {
          weightRange = {
            min: view.getInt32(axis + 4, false) / 65536,
            max: view.getInt32(axis + 12, false) / 65536
          };
          break;
        }
      }
    }
    return { familyNames: names.family, postScriptNames: names.postScript, weightRange };
  }
  function validateFontBytes(value, dependency) {
    const metadata = inspectFontBytes(value);
    if (!metadata) return { valid: false, error: "The response is not a complete, readable TrueType/OpenType font." };
    if (!dependency) return { valid: true, metadata };
    const expectedFamily = norm(dependency.family);
    const familyMatches = metadata.familyNames.some((name) => norm(name) === expectedFamily);
    if (!familyMatches) return { valid: false, error: "The downloaded font family does not match the preset." };
    const expectedPostScript = norm(dependency.postScript);
    const exactFaceMatches = metadata.postScriptNames.some((name) => norm(name) === expectedPostScript);
    const expectedWeight = Number(dependency.weight || 400);
    const variableFaceMatches = Boolean(
      dependency.variable && metadata.weightRange && expectedWeight >= metadata.weightRange.min && expectedWeight <= metadata.weightRange.max
    );
    if (!exactFaceMatches && !variableFaceMatches) {
      return { valid: false, error: "The downloaded font does not contain the requested PostScript face or variable weight." };
    }
    return { valid: true, metadata };
  }
  function isValidFontBytes(bytes) {
    return Boolean(inspectFontBytes(bytes));
  }
  async function fetchResponse(url, options, fetchImpl) {
    if (typeof fetchImpl !== "function") throw new Error("This UXP runtime does not provide network fetch.");
    const response = await fetchImpl(url, options);
    if (!response || !response.ok) {
      const status = response ? " (HTTP " + response.status + ")" : "";
      throw new Error("Download failed" + status + ".");
    }
    return response;
  }
  function isTrustedCatalogUrl(url) {
    return typeof url === "string" && url.indexOf("https://raw.githubusercontent.com/google/fonts/main/") === 0;
  }
  async function readFontResponse(response, declaredSize, options) {
    const reader = response.body && typeof response.body.getReader === "function" ? response.body.getReader() : null;
    if (!reader) {
      const bytes2 = new Uint8Array(await response.arrayBuffer());
      if (typeof options.onProgress === "function") options.onProgress(bytes2.length, declaredSize || bytes2.length);
      return bytes2;
    }
    const chunks = [];
    let total = 0;
    while (true) {
      if (options.signal && options.signal.aborted) {
        try {
          await reader.cancel();
        } catch (_) {
        }
        const error = new Error("The font download was cancelled.");
        error.name = "AbortError";
        throw error;
      }
      const part = await reader.read();
      if (part.done) break;
      const chunk = toFontBytes(part.value);
      if (!chunk) throw new Error("The font download returned an invalid data chunk.");
      total += chunk.length;
      if (total > MAX_FONT_DOWNLOAD_BYTES) {
        try {
          await reader.cancel();
        } catch (_) {
        }
        throw new Error("The font file exceeds the 12 MB safety limit.");
      }
      chunks.push(chunk);
      if (typeof options.onProgress === "function") options.onProgress(total, declaredSize);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    return bytes;
  }
  async function downloadFontDependency(dependency, options = {}) {
    if (!dependency || !dependency.downloadable || !dependency.downloadUrl || !dependency.licenseUrl) {
      throw new Error("No verified download source is available for " + (dependency?.family || "this font") + ".");
    }
    if (!isTrustedCatalogUrl(dependency.downloadUrl) || !isTrustedCatalogUrl(dependency.licenseUrl)) {
      throw new Error("The font catalog contains an untrusted source URL.");
    }
    const fetchImpl = options.fetchImpl || (typeof fetch === "function" ? fetch.bind(globalThis) : null);
    const signal = options.signal;
    const response = await fetchResponse(
      dependency.downloadUrl,
      { signal, redirect: "error", headers: { Accept: "font/ttf,application/octet-stream;q=0.9,*/*;q=0.1" } },
      fetchImpl
    );
    const declaredSize = Number(response.headers?.get?.("content-length") || 0);
    if (declaredSize > MAX_FONT_DOWNLOAD_BYTES) throw new Error("The font file exceeds the 12 MB safety limit.");
    const bytes = await readFontResponse(response, declaredSize, options);
    if (bytes.length > MAX_FONT_DOWNLOAD_BYTES) throw new Error("The font file exceeds the 12 MB safety limit.");
    const validation = validateFontBytes(bytes, dependency);
    if (!validation.valid) throw new Error(validation.error);
    const licenseResponse = await fetchResponse(
      dependency.licenseUrl,
      { signal, redirect: "error", headers: { Accept: "text/plain" } },
      fetchImpl
    );
    const licenseSize = Number(licenseResponse.headers?.get?.("content-length") || 0);
    if (licenseSize > 100 * 1024) throw new Error("The font license exceeds the safety limit.");
    const licenseText = await licenseResponse.text();
    if (!licenseText || licenseText.length > 100 * 1024) throw new Error("The font license could not be verified.");
    const licenseNeedle = dependency.license.indexOf("Apache") >= 0 ? "apache" : "open font license";
    if (licenseText.toLowerCase().indexOf(licenseNeedle) < 0) {
      throw new Error("The downloaded license does not match the catalog entry.");
    }
    return {
      bytes,
      size: bytes.length,
      checksum: fontChecksum(bytes),
      licenseText,
      metadata: validation.metadata
    };
  }
  function fontChecksum(bytes) {
    let hash = 2166136261;
    for (let i = 0; i < bytes.length; i += 1) {
      hash ^= bytes[i];
      hash = Math.imul(hash, 16777619);
    }
    return ("00000000" + (hash >>> 0).toString(16)).slice(-8);
  }

  // js/style-engine.js
  var __clone = (v) => {
    try {
      return structuredClone(v);
    } catch (_) {
      try {
        return JSON.parse(JSON.stringify(v));
      } catch (__) {
        return v;
      }
    }
  };
  var _uxpRequire3 = (name) => {
    try {
      const nativeRequire = typeof globalThis !== "undefined" ? globalThis.require : null;
      if (typeof nativeRequire === "function") return nativeRequire(name);
      if (typeof window !== "undefined" && typeof window.require === "function") return window.require(name);
    } catch (_) {
    }
    return {};
  };
  var { action: action2, constants: constants2, app: app3 } = _uxpRequire3("photoshop");
  function hexToRgb(hex) {
    const clean = String(hex || "#FFFFFF").replace("#", "");
    const full = clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean.padEnd(6, "0").slice(0, 6);
    const num = parseInt(full, 16);
    return {
      red: num >> 16 & 255,
      green: num >> 8 & 255,
      blue: num & 255
    };
  }
  function psColor(hex) {
    const { red, green, blue } = hexToRgb(hex);
    return { _obj: "RGBColor", red, green, blue };
  }
  function buildGradientDescriptor(fill) {
    const stops = Array.isArray(fill?.stops) && fill.stops.length >= 2 ? fill.stops : [
      { position: 0, color: "#FFF23B" },
      { position: 100, color: "#E51919" }
    ];
    return {
      _obj: "gradientClassEvent",
      name: "TeksT Gradient",
      gradientForm: { _enum: "gradientForm", _value: "customStops" },
      interfaceIconFrameDimmed: 4096,
      colors: stops.map((stop) => ({
        _obj: "colorStop",
        color: psColor(stop.color),
        type: { _enum: "colorStopType", _value: "userStop" },
        location: Math.round(stop.position / 100 * 4096),
        midpoint: 50
      })),
      transparency: [
        { _obj: "transferSpec", opacity: { _unit: "percentUnit", _value: 100 }, location: 0, midpoint: 50 },
        { _obj: "transferSpec", opacity: { _unit: "percentUnit", _value: 100 }, location: 4096, midpoint: 50 }
      ]
    };
  }
  function normalizeFontName(name) {
    return String(name || "").replace(/[^a-z0-9]/gi, "").toLowerCase();
  }
  function fontsReadBackMatch(applied, expected) {
    const a = normalizeFontName(applied);
    const b = normalizeFontName(expected);
    if (!a || !b) return false;
    return a === b || a.indexOf(b) === 0 || b.indexOf(a) === 0;
  }
  function resolveFontDescriptor(postScriptOrFamily, familyHint, availableFontsSet, requireExactPostScript, preferredStyle) {
    const wanted = String(postScriptOrFamily || familyHint || "").trim();
    if (!wanted) return null;
    let installedFonts = [];
    try {
      installedFonts = app3 && app3.fonts || [];
    } catch (_) {
      installedFonts = [];
    }
    const lower = wanted.toLowerCase();
    const norm2 = normalizeFontName(wanted);
    const find = (test) => {
      for (const font of installedFonts) {
        try {
          if (test(font)) return font;
        } catch (_) {
        }
      }
      return null;
    };
    const exactPostScriptMatch = find(
      (font) => normalizeFontName(font.postScriptName || font.postScript) === norm2
    );
    const familyMatch = (font) => String(font.family || font.name || "").toLowerCase() === String(familyHint || "").toLowerCase() || normalizeFontName(font.family || font.name) === normalizeFontName(familyHint);
    const preferredStyleMatch = preferredStyle ? find((font) => familyMatch(font) && normalizeFontName(font.style) === normalizeFontName(preferredStyle)) : null;
    const match = exactPostScriptMatch || (!requireExactPostScript ? preferredStyleMatch || find((font) => String(font.family || font.name || "").toLowerCase() === lower) || find((font) => normalizeFontName(font.family || font.name) === norm2) || find(familyMatch) : null);
    if (match) {
      return {
        postScript: match.postScriptName || match.postScript || wanted,
        family: match.family || match.name || familyHint || wanted,
        style: preferredStyle || match.style || "Regular",
        installed: true
      };
    }
    const knownInSet = Boolean(
      availableFontsSet && [...availableFontsSet].some(
        (value) => normalizeFontName(value) === norm2 || !requireExactPostScript && normalizeFontName(value) === normalizeFontName(familyHint)
      )
    );
    const styleSeparator = wanted.lastIndexOf("-");
    const style = styleSeparator > 0 ? wanted.slice(styleSeparator + 1) : "Regular";
    return {
      postScript: wanted,
      family: familyHint || wanted,
      style,
      installed: knownInSet
    };
  }
  async function setTextStyleProperty(properties) {
    await action2.batchPlay(
      [
        {
          _obj: "set",
          _target: [
            { _ref: "property", _property: "textStyle" },
            { _ref: "textLayer", _enum: "ordinal", _value: "targetEnum" }
          ],
          to: { _obj: "textStyle", styleSheetHasParent: true, ...properties },
          _options: { dialogOptions: "dontDisplay" }
        }
      ],
      {}
    );
  }
  async function applyTypographyToLayer(layer, typography, availableFontsSet) {
    if (!typography) return { fontMissing: false, fontApplied: false, scale: 1 };
    let textItem = null;
    try {
      textItem = layer.textItem || null;
    } catch (_) {
      textItem = null;
    }
    if (!textItem) return { fontMissing: false, fontApplied: false, scale: 1 };
    const character = textItem.characterStyle || null;
    const paragraph = textItem.paragraphStyle || null;
    const readNumber = (target, key) => {
      if (!target) return 0;
      try {
        const value = Number(target[key]);
        return Number.isFinite(value) ? value : 0;
      } catch (_) {
        return 0;
      }
    };
    let currentSize = readNumber(character, "size") || readNumber(textItem, "size");
    const presetSize = Number(typography.fontSize || 72) || 72;
    const documentResolution = Number(app3 && app3.activeDocument && app3.activeDocument.resolution);
    const resolutionScale = documentResolution > 0 ? documentResolution / 72 : 1;
    const appliedSize = presetSize > 0 ? presetSize * resolutionScale : currentSize || 72;
    const scale = Math.max(0.25, Math.min(3, appliedSize / (presetSize * resolutionScale)));
    const setOn = (target, key, value) => {
      if (!target) return false;
      try {
        target[key] = value;
        return true;
      } catch (_) {
        return false;
      }
    };
    const requestedFont = typography.fontPostScript || typography.fontFamily;
    const variableDependency = isVariableFontDependency(typography);
    const requestedStyle = String(typography.fontPostScript || "").split("-").pop();
    const descriptor = resolveFontDescriptor(
      requestedFont,
      typography.fontFamily,
      availableFontsSet,
      Boolean(typography.fontPostScript) && !variableDependency,
      variableDependency ? requestedStyle : ""
    );
    const readFont = () => {
      try {
        return String(character && character.font || textItem.font || "");
      } catch (_) {
        return "";
      }
    };
    let appliedFont = readFont();
    let fontApplied = false;
    const expectsPostScript = Boolean(typography.fontPostScript);
    const matchesRequestedFont = (font) => {
      if (!font) return false;
      return expectsPostScript && !variableDependency ? normalizeFontName(font) === normalizeFontName(descriptor.postScript) : fontsReadBackMatch(font, descriptor.postScript) || fontsReadBackMatch(font, descriptor.family);
    };
    if (descriptor && descriptor.installed) {
      const candidates = [descriptor.postScript];
      if (descriptor.family && normalizeFontName(descriptor.family) !== normalizeFontName(descriptor.postScript)) {
        candidates.push(descriptor.family);
      }
      for (const candidate of candidates) {
        if (fontApplied) break;
        setOn(character, "font", candidate);
        setOn(textItem, "font", candidate);
        appliedFont = readFont();
        fontApplied = matchesRequestedFont(appliedFont);
      }
      try {
        await setTextStyleProperty({
          fontPostScriptName: descriptor.postScript,
          fontName: descriptor.family,
          fontStyleName: descriptor.style,
          fontAvailable: true
        });
      } catch (_) {
      }
      const readAfter = readFont();
      if (readAfter) appliedFont = readAfter;
      fontApplied = fontApplied || matchesRequestedFont(appliedFont);
    }
    setOn(character, "size", appliedSize);
    setOn(textItem, "size", appliedSize);
    if (typeof typography.tracking === "number") {
      setOn(character, "tracking", typography.tracking);
      setOn(textItem, "tracking", typography.tracking);
    }
    if (typeof typography.horizontalScale === "number") {
      setOn(character, "horizontalScale", typography.horizontalScale);
      setOn(textItem, "horizontalScale", typography.horizontalScale);
    }
    if (typeof typography.verticalScale === "number") {
      setOn(character, "verticalScale", typography.verticalScale);
      setOn(textItem, "verticalScale", typography.verticalScale);
    }
    const enumProperties = {
      autoKerning: constants2 && constants2.AutoKernType,
      capitalization: constants2 && constants2.TextCase,
      baseline: constants2 && constants2.Baseline,
      antiAliasMethod: constants2 && constants2.AntiAlias,
      underline: constants2 && constants2.Underline,
      strikeThrough: constants2 && constants2.StrikeThrough
    };
    for (const key of Object.keys(enumProperties)) {
      const value = key === "capitalization" && typography.capitalization === void 0 && typeof typography.allCaps === "boolean" ? typography.allCaps ? "ALLCAPS" : "NORMAL" : typography[key];
      if (value === void 0) continue;
      const enumValue = enumProperties[key] && enumProperties[key][String(value).toUpperCase()];
      setOn(character, key, enumValue !== void 0 ? enumValue : value);
    }
    for (const key of ["fauxBold", "fauxItalic", "ligatures"]) {
      if (typography[key] !== void 0) setOn(character, key, typography[key]);
    }
    if (typeof typography.baselineShift === "number") {
      setOn(character, "baselineShift", typography.baselineShift * resolutionScale);
    }
    if (typeof typography.useAutoLeading === "boolean") {
      setOn(character, "useAutoLeading", typography.useAutoLeading);
      setOn(paragraph, "autoLeading", typography.useAutoLeading);
      setOn(textItem, "autoLeading", typography.useAutoLeading);
    }
    if (typeof typography.leading === "number" && typography.leading > 0) {
      if (typography.useAutoLeading !== true) {
        const leading = typography.useAutoLeading === false ? typography.leading * resolutionScale : Math.max(appliedSize, typography.leading * scale * resolutionScale);
        setOn(character, "leading", leading);
        setOn(paragraph, "autoLeading", false);
        setOn(paragraph, "leading", leading);
        setOn(textItem, "autoLeading", false);
        setOn(textItem, "leading", leading);
      }
    }
    const readSize = () => readNumber(character, "size") || readNumber(textItem, "size");
    if (Math.abs(readSize() - appliedSize) > 0.5) {
      try {
        await setTextStyleProperty({ size: { _unit: "pointsUnit", _value: presetSize } });
      } catch (_) {
      }
    }
    return {
      fontMissing: Boolean(requestedFont) && !fontApplied,
      fontApplied,
      requestedFont,
      appliedFont,
      descriptor,
      appliedSize,
      scale
    };
  }
  async function applyLayerEffectsToLayer(layer, config, scale = 1, options = {}) {
    if (!options.skipSelect) await selectLayerById(layer.id);
    const sizeScale = Number.isFinite(scale) && scale > 0 ? scale : 1;
    const scalePx = (value, fallback = 0, min = 0) => {
      const n = Number(value ?? fallback);
      const safe = Number.isFinite(n) ? n : fallback;
      return Math.max(min, Math.round(safe * sizeScale));
    };
    const fill = config.fill || { type: "solid", solidColor: "#FFFFFF" };
    const stroke = config.stroke || { enabled: false };
    const drop = config.shadow?.dropShadow || { enabled: false };
    const innerShadow = config.shadow?.innerShadow || { enabled: false };
    const fx = config.effects || {};
    const layerEffectsPayload = {
      _obj: "layerEffects",
      scale: { _unit: "percentUnit", _value: 100 }
    };
    if (fill.type === "gradient") {
      layerEffectsPayload.gradientFill = {
        _obj: "gradientFill",
        enabled: true,
        mode: { _enum: "blendMode", _value: "normal" },
        opacity: { _unit: "percentUnit", _value: 100 },
        gradient: buildGradientDescriptor(fill),
        angle: { _unit: "angleUnit", _value: Number(fill.angle ?? -90) },
        type: { _enum: "gradientType", _value: fill.gradientType === "radial" ? "radial" : "linear" },
        reverse: false,
        align: true,
        scale: { _unit: "percentUnit", _value: 100 }
      };
    } else {
      layerEffectsPayload.solidFill = {
        _obj: "solidFill",
        enabled: true,
        mode: { _enum: "blendMode", _value: "normal" },
        opacity: { _unit: "percentUnit", _value: 100 },
        color: psColor(fill.solidColor || "#FFFFFF")
      };
    }
    if (stroke.enabled) {
      const strokePos = stroke.position === "inside" ? "insetFrame" : stroke.position === "center" ? "centeredFrame" : "outsetFrame";
      layerEffectsPayload.frameFX = {
        _obj: "frameFX",
        enabled: true,
        style: { _enum: "frameStyle", _value: strokePos },
        paintType: { _enum: "frameFill", _value: "solidColor" },
        mode: { _enum: "blendMode", _value: "normal" },
        opacity: { _unit: "percentUnit", _value: 100 },
        size: { _unit: "pixelsUnit", _value: scalePx(stroke.width, 6, 1) },
        color: psColor(stroke.color || "#000000")
      };
    }
    if (drop.enabled) {
      layerEffectsPayload.dropShadow = {
        _obj: "dropShadow",
        enabled: true,
        mode: { _enum: "blendMode", _value: "multiply" },
        color: psColor(drop.color || "#000000"),
        opacity: { _unit: "percentUnit", _value: Number(drop.opacity ?? 90) },
        useGlobalAngle: false,
        localLightingAngle: { _unit: "angleUnit", _value: Number(drop.angle ?? 135) },
        distance: { _unit: "pixelsUnit", _value: scalePx(drop.distance, 10, 0) },
        chokeMatte: { _unit: "pixelsUnit", _value: scalePx(Number(drop.spread ?? 0) / 100 * 15, 0, 0) },
        blur: { _unit: "pixelsUnit", _value: scalePx(drop.blur, 4, 0) },
        noise: { _unit: "percentUnit", _value: 0 }
      };
    }
    if (innerShadow.enabled) {
      layerEffectsPayload.innerShadow = {
        _obj: "innerShadow",
        enabled: true,
        mode: { _enum: "blendMode", _value: "normal" },
        color: psColor(innerShadow.color || "#FFFFFF"),
        opacity: { _unit: "percentUnit", _value: Number(innerShadow.opacity ?? 45) },
        useGlobalAngle: false,
        localLightingAngle: { _unit: "angleUnit", _value: Number(innerShadow.angle ?? -90) },
        distance: { _unit: "pixelsUnit", _value: scalePx(innerShadow.distance, 3, 0) },
        chokeMatte: { _unit: "pixelsUnit", _value: 0 },
        blur: { _unit: "pixelsUnit", _value: scalePx(innerShadow.blur, 2, 0) }
      };
    }
    if (fx.outerGlow?.enabled) {
      layerEffectsPayload.outerGlow = {
        _obj: "outerGlow",
        enabled: true,
        mode: { _enum: "blendMode", _value: "screen" },
        color: psColor(fx.outerGlow.color || "#38BDF8"),
        opacity: { _unit: "percentUnit", _value: Number(fx.outerGlow.opacity ?? 65) },
        blur: { _unit: "pixelsUnit", _value: scalePx(fx.outerGlow.size, 14, 1) }
      };
    }
    if (fx.innerGlow?.enabled) {
      layerEffectsPayload.innerGlow = {
        _obj: "innerGlow",
        enabled: true,
        mode: { _enum: "blendMode", _value: "screen" },
        color: psColor(fx.innerGlow.color || "#FFFFFF"),
        opacity: { _unit: "percentUnit", _value: Number(fx.innerGlow.opacity ?? 45) },
        blur: { _unit: "pixelsUnit", _value: scalePx(fx.innerGlow.size, 4, 1) }
      };
    }
    if (fx.bevelEmboss?.enabled) {
      layerEffectsPayload.bevelEmboss = {
        _obj: "bevelEmboss",
        enabled: true,
        bevelStyle: { _enum: "bevelEmbossStyle", _value: "innerBevel" },
        bevelTechnique: { _enum: "bevelTechnique", _value: "smooth" },
        strengthRatio: { _unit: "percentUnit", _value: Number(fx.bevelEmboss.depth ?? 130) },
        blur: { _unit: "pixelsUnit", _value: scalePx(fx.bevelEmboss.size, 5, 1) },
        localLightingAngle: { _unit: "angleUnit", _value: Number(fx.bevelEmboss.angle ?? 120) },
        localLightingAltitude: { _unit: "angleUnit", _value: 30 }
      };
    }
    if (fx.satin?.enabled) {
      layerEffectsPayload.chromeFX = {
        _obj: "chromeFX",
        enabled: true,
        mode: { _enum: "blendMode", _value: "multiply" },
        color: psColor(fx.satin.color || "#000000"),
        opacity: { _unit: "percentUnit", _value: Number(fx.satin.opacity ?? 30) },
        distance: { _unit: "pixelsUnit", _value: scalePx(fx.satin.distance, 6, 0) },
        blur: { _unit: "pixelsUnit", _value: scalePx(8, 8, 0) }
      };
    }
    await action2.batchPlay(
      [
        {
          _obj: "set",
          _target: [
            { _ref: "property", _property: "layerEffects" },
            { _ref: "layer", _enum: "ordinal", _value: "targetEnum" }
          ],
          to: layerEffectsPayload,
          _options: { dialogOptions: "dontDisplay" }
        }
      ],
      {}
    );
  }
  async function createMultiStrokeLayer(doc, baseLayer, config, scale = 1) {
    if (!config?.stroke?.enabled || !config?.stroke?.multiStroke) {
      return null;
    }
    const sizeScale = Number.isFinite(scale) && scale > 0 ? scale : 1;
    let outerLayer = null;
    try {
      outerLayer = await duplicateTextLayerNonDestructive(baseLayer, " [Outer Stroke]");
    } catch (_) {
      return null;
    }
    if (!outerLayer) return null;
    try {
      await outerLayer.move(baseLayer, constants2.ElementPlacement.PLACEAFTER);
    } catch (error) {
      try {
        await outerLayer.delete();
      } catch (cleanupError) {
        console.warn("TeksT could not remove the unused outer-stroke layer:", cleanupError);
      }
      throw new Error(
        "Could not place the outer-stroke layer: " + (error && error.message ? error.message : String(error))
      );
    }
    await selectLayerById(outerLayer.id);
    try {
      await action2.batchPlay(
        [
          {
            _obj: "set",
            _target: [
              { _ref: "property", _property: "layerEffects" },
              { _ref: "layer", _enum: "ordinal", _value: "targetEnum" }
            ],
            to: {
              _obj: "layerEffects",
              scale: { _unit: "percentUnit", _value: 100 },
              frameFX: {
                _obj: "frameFX",
                enabled: true,
                style: { _enum: "frameStyle", _value: "outsetFrame" },
                paintType: { _enum: "frameFill", _value: "solidColor" },
                mode: { _enum: "blendMode", _value: "normal" },
                opacity: { _unit: "percentUnit", _value: 100 },
                size: { _unit: "pixelsUnit", _value: Math.max(1, Math.round(Number(config.stroke.secondaryWidth || 14) * sizeScale)) },
                color: psColor(config.stroke.secondaryColor || "#FFFFFF")
              }
            },
            _options: { dialogOptions: "dontDisplay" }
          }
        ],
        {}
      );
    } catch (_) {
    }
    return outerLayer;
  }
  function rgbDescriptorToHex(colorObj, fallback = "#FFFFFF") {
    if (!colorObj) return fallback;
    const r = Math.max(0, Math.min(255, Math.round(colorObj.red ?? 255)));
    const g = Math.max(0, Math.min(255, Math.round(colorObj.grain ?? colorObj.green ?? 255)));
    const b = Math.max(0, Math.min(255, Math.round(colorObj.blue ?? 255)));
    return `#${[r, g, b].map((n) => n.toString(16).padStart(2, "0")).join("").toUpperCase()}`;
  }
  function parseLayerEffectsDescriptorToStyle(layerEffects, baseConfig) {
    if (!layerEffects) return null;
    const next = __clone(baseConfig);
    if (layerEffects.gradientFill?.enabled) {
      const gf = layerEffects.gradientFill;
      const rawStops = gf.gradient?.colors || [];
      const stops = rawStops.length >= 2 ? rawStops.map((s) => ({
        position: Math.round((s.location ?? 0) / 4096 * 100),
        color: rgbDescriptorToHex(s.color, "#FFFFFF")
      })) : next.fill.stops;
      next.fill = {
        ...next.fill,
        type: "gradient",
        gradientType: gf.type?._value === "radial" ? "radial" : "linear",
        angle: Math.round(gf.angle?._value ?? -90),
        stops
      };
    } else if (layerEffects.solidFill?.enabled) {
      next.fill = {
        ...next.fill,
        type: "solid",
        solidColor: rgbDescriptorToHex(layerEffects.solidFill.color, next.fill.solidColor)
      };
    }
    if (layerEffects.frameFX) {
      next.stroke = {
        ...next.stroke,
        enabled: Boolean(layerEffects.frameFX.enabled),
        width: Math.round(layerEffects.frameFX.size?._value ?? next.stroke.width),
        color: rgbDescriptorToHex(layerEffects.frameFX.color, next.stroke.color),
        position: layerEffects.frameFX.style?._value === "insetFrame" ? "inside" : layerEffects.frameFX.style?._value === "centeredFrame" ? "center" : "outside"
      };
    }
    if (layerEffects.dropShadow) {
      next.shadow = {
        ...next.shadow,
        dropShadow: {
          ...next.shadow.dropShadow,
          enabled: Boolean(layerEffects.dropShadow.enabled),
          color: rgbDescriptorToHex(layerEffects.dropShadow.color, "#000000"),
          opacity: Math.round(layerEffects.dropShadow.opacity?._value ?? 90),
          angle: Math.round(layerEffects.dropShadow.localLightingAngle?._value ?? 135),
          distance: Math.round(layerEffects.dropShadow.distance?._value ?? 10),
          blur: Math.round(layerEffects.dropShadow.blur?._value ?? 4)
        }
      };
    }
    if (layerEffects.outerGlow) {
      next.effects.outerGlow = {
        ...next.effects.outerGlow,
        enabled: Boolean(layerEffects.outerGlow.enabled),
        color: rgbDescriptorToHex(layerEffects.outerGlow.color, "#38BDF8"),
        opacity: Math.round(layerEffects.outerGlow.opacity?._value ?? 65),
        size: Math.round(layerEffects.outerGlow.blur?._value ?? 14)
      };
    }
    if (layerEffects.innerGlow) {
      next.effects.innerGlow = {
        ...next.effects.innerGlow,
        enabled: Boolean(layerEffects.innerGlow.enabled),
        color: rgbDescriptorToHex(layerEffects.innerGlow.color, "#FFFFFF"),
        opacity: Math.round(layerEffects.innerGlow.opacity?._value ?? 45),
        size: Math.round(layerEffects.innerGlow.blur?._value ?? 4)
      };
    }
    if (layerEffects.bevelEmboss) {
      next.effects.bevelEmboss = {
        ...next.effects.bevelEmboss,
        enabled: Boolean(layerEffects.bevelEmboss.enabled),
        depth: Math.round(layerEffects.bevelEmboss.strengthRatio?._value ?? 130),
        size: Math.round(layerEffects.bevelEmboss.blur?._value ?? 5)
      };
    }
    if (layerEffects.chromeFX) {
      next.effects.satin = {
        ...next.effects.satin,
        enabled: Boolean(layerEffects.chromeFX.enabled),
        color: rgbDescriptorToHex(layerEffects.chromeFX.color, "#000000"),
        opacity: Math.round(layerEffects.chromeFX.opacity?._value ?? 30),
        distance: Math.round(layerEffects.chromeFX.distance?._value ?? 6)
      };
    }
    return next;
  }

  // js/warp-engine.js
  var _uxpRequire4 = (name) => {
    try {
      const nativeRequire = typeof globalThis !== "undefined" ? globalThis.require : null;
      if (typeof nativeRequire === "function") return nativeRequire(name);
      if (typeof window !== "undefined" && typeof window.require === "function") return window.require(name);
    } catch (_) {
    }
    return {};
  };
  var { action: action3 } = _uxpRequire4("photoshop");
  var NATIVE_WARP_MAP = {
    none: "warpNone",
    arc: "warpArc",
    arcLower: "warpArcLower",
    arcUpper: "warpArcUpper",
    arch: "warpArch",
    bulge: "warpBulge",
    shellLower: "warpShellLower",
    shellUpper: "warpShellUpper",
    flag: "warpFlag",
    wave: "warpWave",
    fish: "warpFish",
    rise: "warpRise",
    fisheye: "warpFisheye",
    inflate: "warpInflate",
    squeeze: "warpSqueeze",
    twist: "warpTwist"
  };
  var CUSTOM_WARP_STYLES = /* @__PURE__ */ new Set(["wedge", "slant"]);
  function getWarpModeInfo(styleKey) {
    if (CUSTOM_WARP_STYLES.has(styleKey)) {
      return {
        mode: "custom",
        label: "Custom Warp (Transform + Closest Envelope)",
        nativeFallback: styleKey === "wedge" ? "warpRise" : "warpNone"
      };
    }
    return {
      mode: "native",
      label: "Native Photoshop Warp",
      nativeValue: NATIVE_WARP_MAP[styleKey] || "warpNone"
    };
  }
  function clampPercent(val) {
    const num = Number(val);
    if (Number.isNaN(num)) return 0;
    return Math.max(-100, Math.min(100, num));
  }
  function warpStyleKey(value) {
    return String(value || "").replace(/^warp/i, "").replace(/[^a-z]/gi, "").toLowerCase();
  }
  async function applyWarpDescriptor(layerId, psWarpStyle, bend, hDist, vDist, direction) {
    await action3.batchPlay(
      [
        {
          _obj: "set",
          _target: [{ _ref: "textLayer", _id: layerId }],
          to: {
            _obj: "textLayer",
            warp: {
              _obj: "warp",
              warpStyle: { _enum: "warpStyle", _value: psWarpStyle },
              warpValue: psWarpStyle === "warpNone" ? 0 : bend,
              warpPerspective: hDist,
              warpPerspectiveOther: vDist,
              warpRotate: { _enum: "orientation", _value: direction }
            }
          },
          _options: { dialogOptions: "dontDisplay" }
        }
      ],
      {}
    );
  }
  function readWarpStyle(layer) {
    try {
      const textItem = layer.textItem;
      const warp = textItem && textItem.warpStyle;
      if (!warp) return "";
      return String(warp.style || "");
    } catch (_) {
      return "";
    }
  }
  async function applyWarpToTextLayer(layer, warpConfig, options = {}) {
    const style = warpConfig?.style || "none";
    const bend = clampPercent(warpConfig?.bend ?? 0);
    const hDist = clampPercent(warpConfig?.horizontalDistortion ?? 0);
    const vDist = clampPercent(warpConfig?.verticalDistortion ?? 0);
    const direction = warpConfig?.direction === "vertical" ? "vertical" : "horizontal";
    if (!options.skipSelect) await selectLayerById(layer.id);
    const modeInfo = getWarpModeInfo(style);
    const psWarpStyle = modeInfo.mode === "native" ? modeInfo.nativeValue : modeInfo.nativeFallback;
    const domStyle = modeInfo.mode === "native" ? style : style === "wedge" ? "rise" : "none";
    const domBend = psWarpStyle === "warpNone" ? 0 : bend;
    let domWrote = false;
    let domError = null;
    try {
      const textItem = layer.textItem;
      const warp = textItem && textItem.warpStyle;
      if (warp) {
        try {
          warp.style = domStyle;
          domWrote = true;
        } catch (err) {
          domError = err;
        }
        if (domWrote) {
          try {
            warp.bend = domBend;
          } catch (_) {
          }
          try {
            warp.horizontalDistortion = hDist;
          } catch (_) {
          }
          try {
            warp.verticalDistortion = vDist;
          } catch (_) {
          }
          try {
            warp.direction = direction;
          } catch (_) {
          }
        }
      }
    } catch (err) {
      domError = err;
    }
    let descriptorError = null;
    try {
      await applyWarpDescriptor(layer.id, psWarpStyle, bend, hDist, vDist, direction);
    } catch (err) {
      descriptorError = err;
    }
    if (!domWrote && descriptorError) {
      const reason = descriptorError && descriptorError.message || domError && domError.message || "warp is not supported by this Photoshop build";
      throw new Error(reason);
    }
    const confirmedStyle = readWarpStyle(layer);
    const confirmed = confirmedStyle ? warpStyleKey(confirmedStyle) === warpStyleKey(domStyle) : domWrote || !descriptorError;
    if (modeInfo.mode === "custom") {
      const skewAngle = style === "slant" ? Math.round(bend / 100 * -18) : 0;
      const scaleY = style === "wedge" ? 100 + Math.round(vDist / 100 * 14) : 100;
      if (skewAngle !== 0 || scaleY !== 100) {
        try {
          await action3.batchPlay(
            [
              {
                _obj: "transform",
                _target: [{ _ref: "layer", _id: layer.id }],
                freeTransformCenterState: { _enum: "quadCenterState", _value: "QCSAverage" },
                width: { _unit: "percentUnit", _value: 100 },
                height: { _unit: "percentUnit", _value: scaleY },
                skew: {
                  _obj: "paint",
                  horizontal: { _unit: "angleUnit", _value: skewAngle },
                  vertical: { _unit: "angleUnit", _value: 0 }
                },
                _options: { dialogOptions: "dontDisplay" }
              }
            ],
            {}
          );
        } catch (_) {
        }
      }
    }
    return { ...modeInfo, confirmed };
  }

  // js/font-manager.js
  var _uxpRequire5 = (name) => {
    try {
      const nativeRequire = typeof globalThis !== "undefined" ? globalThis.require : null;
      if (typeof nativeRequire === "function") return nativeRequire(name);
      if (typeof window !== "undefined" && typeof window.require === "function") return window.require(name);
    } catch (_) {
    }
    return {};
  };
  var { app: app4 } = _uxpRequire5("photoshop");
  var { storage } = _uxpRequire5("uxp");
  function getFontInventory(options = {}) {
    if (options.refresh) {
      if (!app4 || typeof app4.refreshFonts !== "function") {
        throw new Error("Photoshop cannot refresh its font list. Restart Photoshop and try again.");
      }
      app4.refreshFonts();
    }
    const installedFonts = /* @__PURE__ */ new Set();
    const deviceFonts = [];
    const fontSnapshot = [];
    const seen = /* @__PURE__ */ new Set();
    let error = null;
    try {
      for (const font of app4.fonts || []) {
        try {
          const rawFamily = font.family || "";
          const name = font.name || "";
          const installedPostScriptName = font.postScriptName || "";
          const postScriptName = installedPostScriptName || font.postScript || "";
          const postScript = postScriptName || name || rawFamily;
          const family = rawFamily || name || postScript;
          const style = font.style || "";
          if (postScriptName) installedFonts.add(postScriptName);
          if (name) installedFonts.add(name);
          if (rawFamily) installedFonts.add(rawFamily);
          fontSnapshot.push({ family: rawFamily || name, name, postScriptName, style });
          if (!postScript || seen.has(postScript)) continue;
          seen.add(postScript);
          deviceFonts.push({
            family: family || postScript,
            postScript,
            label: style ? `${family || postScript} \u2014 ${style}` : family || postScript
          });
        } catch (fontError) {
          error = error || String(fontError && fontError.message ? fontError.message : fontError);
        }
      }
    } catch (inventoryError) {
      error = String(inventoryError && inventoryError.message ? inventoryError.message : inventoryError);
    }
    deviceFonts.sort((a, b) => a.label.localeCompare(b.label));
    return { installedFonts, deviceFonts, fontSnapshot, error };
  }
  function checkPresetFontAvailability(preset, installedFontSet) {
    const family = preset?.typography?.fontFamily || "";
    const postScript = preset?.typography?.fontPostScript || family;
    const available = preset?.typography?.fontPostScript ? installedFontSet.has(postScript) : installedFontSet.has(family);
    return {
      available,
      family,
      postScript,
      alternatives: findGoogleFontAlternatives(preset?.category || "comic", preset?.fontAlternatives || [])
    };
  }
  function findGoogleFontAlternatives(category, explicitNames = []) {
    const allEntries = Object.values(FONT_CATALOG).map((font) => ({
      family: font.family,
      postScript: font.postScript,
      license: font.license,
      note: font.note || "",
      groups: font.groups || []
    }));
    const categoryKey = String(category || "comic").toLowerCase();
    const pool = allEntries.filter((font) => font.groups.indexOf(categoryKey) >= 0);
    const prioritized = [];
    for (const name of explicitNames) {
      const match = allEntries.find((item) => item.family.toLowerCase() === name.toLowerCase());
      if (match && !prioritized.includes(match)) {
        prioritized.push(match);
      }
    }
    for (const item of pool.length ? pool : allEntries) {
      if (!prioritized.includes(item)) {
        prioritized.push(item);
      }
    }
    return prioritized;
  }
  async function pickLocalFontFile() {
    const file = await storage.localFileSystem.getFileForOpening({
      types: ["ttf", "otf"]
    });
    if (!file) return null;
    return {
      name: file.name,
      nativePath: file.nativePath || file.name,
      note: "Install this font file in your OS Font Manager (Font Book on macOS / Windows Fonts), then click Refresh Fonts."
    };
  }

  // js/font-package.js
  var _uxpRequire6 = (name) => {
    try {
      const nativeRequire = typeof globalThis !== "undefined" ? globalThis.require : null;
      if (typeof nativeRequire === "function") return nativeRequire(name);
      if (typeof window !== "undefined" && typeof window.require === "function") return window.require(name);
    } catch (_) {
    }
    return {};
  };
  var { storage: storage2 } = _uxpRequire6("uxp");
  var WINDOWS_INSTALL_BAT = `@echo off
setlocal
set "INSTALLER=%~dp0Install_Fonts.ps1"
if not exist "%INSTALLER%" (
  echo Installer script is missing: "%INSTALLER%"
  pause
  exit /b 1
)
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%INSTALLER%"
if errorlevel 1 (
  echo Font installation failed. See the error above.
  pause
  exit /b 1
)
pause
`;
  var WINDOWS_INSTALL_POWERSHELL = `$ErrorActionPreference = 'Stop'
$packageRoot = Split-Path -Parent $PSScriptRoot
$sourceDir = Join-Path $packageRoot 'Fonts'
$manifestPath = Join-Path $packageRoot 'Font_Manifest.json'
$fontDir = Join-Path $env:LOCALAPPDATA 'Microsoft\\Windows\\Fonts'
$registryPath = 'HKCU:\\Software\\Microsoft\\Windows NT\\CurrentVersion\\Fonts'

if (-not (Test-Path -LiteralPath $sourceDir)) {
  throw "Fonts folder was not found: $sourceDir"
}
if (-not (Test-Path -LiteralPath $manifestPath)) {
  throw "Font_Manifest.json was not found: $manifestPath"
}
$manifest = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
if (-not $manifest.fonts -or $manifest.fonts.Count -eq 0) {
  throw 'The font manifest contains no installable font files.'
}
New-Item -ItemType Directory -Path $fontDir -Force | Out-Null
New-Item -Path $registryPath -Force | Out-Null
Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class TeksTFontApi { [DllImport("gdi32.dll")] public static extern int AddFontResource(string path); [DllImport("user32.dll")] public static extern IntPtr SendMessageTimeout(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam, uint flags, uint timeout, out IntPtr result); }'
$fontFiles = @()
foreach ($font in $manifest.fonts) {
  $filename = [string]$font.filename
  if ([string]::IsNullOrWhiteSpace($filename) -or [IO.Path]::GetFileName($filename) -ne $filename) {
    throw "Unsafe font filename in manifest: $filename"
  }
  $extension = [IO.Path]::GetExtension($filename)
  if ($extension -notin '.ttf', '.otf') {
    throw "Unsupported font file in manifest: $filename"
  }
  $sourcePath = Join-Path $sourceDir $filename
  if (-not (Test-Path -LiteralPath $sourcePath -PathType Leaf)) {
    throw "Font file listed in the manifest is missing: $filename"
  }
  $fontFiles += Get-Item -LiteralPath $sourcePath
}

foreach ($font in $fontFiles) {
  $destination = Join-Path $fontDir $font.Name
  if (Test-Path -LiteralPath $destination -PathType Leaf) {
    $sourceHash = (Get-FileHash -LiteralPath $font.FullName -Algorithm SHA256).Hash
    $installedHash = (Get-FileHash -LiteralPath $destination -Algorithm SHA256).Hash
    if ($sourceHash -ne $installedHash) {
      throw "A different font file already exists at $destination; it was not overwritten."
    }
    Write-Host "$($font.Name) is already present; verifying its per-user registration."
  } else {
    Copy-Item -LiteralPath $font.FullName -Destination $destination
  }
  $kind = if ($font.Extension -ieq '.otf') { 'OpenType' } else { 'TrueType' }
  $displayName = "$($font.BaseName) ($kind)"
  Set-ItemProperty -Path $registryPath -Name $displayName -Value $destination
  [void][TeksTFontApi]::AddFontResource($destination)
  Write-Host "Installed $($font.Name) for the current Windows user."
}

$out = [IntPtr]::Zero
[void][TeksTFontApi]::SendMessageTimeout([IntPtr]0xffff, 0x1D, [IntPtr]::Zero, [IntPtr]::Zero, 2, 1000, [ref]$out)
Write-Host 'Installation finished. Restart Photoshop, then use Check Installed Fonts Again in TeksT.'
`;
  var README_TXT = `TeksT Font Package
==================

Fonts/                Verified TTF files for the missing preset faces.
Licenses/             License text required by the font authors.
Installer/            Windows per-user installer scripts.
Font_Manifest.json    Face names, source URLs, licenses, and checksums.

The selected destination contains a new TeksT_Font_Package folder. Existing
files and packages are not overwritten.

Windows installation
--------------------
1. Keep the Fonts, Licenses, and Installer folders together.
2. Double-click Installer/Install_Fonts.bat.
3. Restart Photoshop.
4. In TeksT, click Check Installed Fonts Again.

The installer uses the current Windows user's font folder and HKCU registry;
administrator access is not requested. TeksT never executes these scripts.

macOS installation
------------------
Install the files in Fonts/ with Font Book, then restart Photoshop.

License and source details for each file are included in Font_Manifest.json
and in Licenses/. Font files are downloaded from the listed Google Fonts
repository sources only after an explicit user action.
`;
  function hasUxpStorage() {
    try {
      return Boolean(storage2 && storage2.localFileSystem);
    } catch (_) {
      return false;
    }
  }
  function buildManifest(dependencies) {
    const fonts = (dependencies || []).map((dep) => ({
      family: dep.family,
      postScript: dep.postScript,
      style: dep.style || "Regular",
      weight: dep.weight || "400",
      filename: dep.filename,
      size: dep.downloadedBytes?.length || dep.bytes || 0,
      checksum: dep.checksum || "",
      checksumAlgorithm: "FNV-1a-32",
      license: dep.license || "Unknown",
      licenseFile: dep.licenseFile || "",
      licenseUrl: dep.licenseUrl || "",
      sourceUrl: dep.sourceUrl || "",
      downloadUrl: dep.downloadUrl || "",
      category: dep.category || "Typography",
      requiredBy: dep.presets || [],
      presetIds: dep.presetIds || []
    }));
    return {
      name: "TeksT Font Package",
      version: 1,
      dependencyCatalogVersion: FONT_DEPENDENCY_VERSION,
      generatedAt: (/* @__PURE__ */ new Date()).toISOString(),
      fontCount: fonts.length,
      fonts
    };
  }
  async function pickTargetFolder() {
    if (!hasUxpStorage()) throw new Error("UXP LocalFileSystem is unavailable.");
    return storage2.localFileSystem.getFolder();
  }
  async function createUniquePackageFolder(parent) {
    for (let suffix = 1; suffix <= 100; suffix += 1) {
      const name = suffix === 1 ? "TeksT_Font_Package" : "TeksT_Font_Package_" + suffix;
      if (typeof parent.getEntry === "function") {
        try {
          await parent.getEntry(name);
          continue;
        } catch (_) {
        }
      }
      try {
        return await parent.createFolder(name);
      } catch (createError) {
        if (typeof parent.getEntry !== "function") throw createError;
        try {
          await parent.getEntry(name);
        } catch (_) {
          throw createError;
        }
      }
    }
    throw new Error("Could not find an unused TeksT_Font_Package folder name.");
  }
  async function writeFile(folder, name, content) {
    const file = await folder.createFile(name, { overwrite: true });
    await file.write(content);
    return file;
  }
  async function writeBinary(folder, name, bytes) {
    const file = await folder.createFile(name, { overwrite: true });
    await file.write(bytes, { format: storage2.formats.binary });
    return file;
  }
  function safeFontFilename(filename) {
    return typeof filename === "string" && /^[a-z0-9][a-z0-9._ -]*\.(ttf|otf)$/i.test(filename);
  }
  async function exportFontPackage(dependencies, targetFolder) {
    if (!targetFolder) return { ok: false, error: "No target folder selected." };
    if (!hasUxpStorage()) return { ok: false, error: "UXP LocalFileSystem is unavailable." };
    const fonts = (dependencies || []).filter(Boolean);
    if (!fonts.length) return { ok: false, error: "There are no downloaded fonts to export." };
    let packageFolder;
    let fontsDir;
    let licensesDir;
    let installerDir;
    try {
      packageFolder = await createUniquePackageFolder(targetFolder);
      fontsDir = await packageFolder.createFolder("Fonts");
      licensesDir = await packageFolder.createFolder("Licenses");
      installerDir = await packageFolder.createFolder("Installer");
    } catch (err) {
      return { ok: false, error: "Could not create a new font package: " + (err?.message || err) };
    }
    const results = [];
    const errors = [];
    const licenseFiles = /* @__PURE__ */ new Map();
    for (const dep of fonts) {
      try {
        const bytes = dep.downloadedBytes;
        if (!safeFontFilename(dep.filename)) throw new Error("Unsafe font filename.");
        const validation = validateFontBytes(bytes, dep);
        if (!validation.valid) throw new Error(validation.error);
        if (!dep.licenseText || !/^[a-z0-9][a-z0-9.-]*\.txt$/i.test(dep.licenseFile || "")) {
          throw new Error("The verified font license is unavailable.");
        }
        const checksum = fontChecksum(bytes);
        await writeBinary(fontsDir, dep.filename, bytes);
        dep.bytes = bytes.length;
        dep.checksum = checksum;
        licenseFiles.set(dep.licenseFile, dep.licenseText);
        results.push({ family: dep.family, ok: true, filename: dep.filename, checksum });
      } catch (err) {
        const reason = String(err?.message || err);
        errors.push(dep.family + ": " + reason);
        results.push({ family: dep.family, ok: false, reason });
      }
    }
    try {
      for (const [filename, text] of licenseFiles) await writeFile(licensesDir, filename, text);
      await writeFile(installerDir, "Install_Fonts.bat", WINDOWS_INSTALL_BAT);
      await writeFile(installerDir, "Install_Fonts.ps1", WINDOWS_INSTALL_POWERSHELL);
      await writeFile(packageFolder, "README.txt", README_TXT);
      const successfulFonts = fonts.filter((dep) => results.some((result) => result.family === dep.family && result.ok));
      await writeFile(packageFolder, "Font_Manifest.json", JSON.stringify(buildManifest(successfulFonts), null, 2));
    } catch (err) {
      errors.push("Package metadata or installer: " + String(err?.message || err));
    }
    const copied = results.filter((result) => result.ok).length;
    return {
      ok: errors.length === 0 && copied === fonts.length,
      copied,
      total: fonts.length,
      folderName: packageFolder.name || "TeksT_Font_Package",
      results,
      errors
    };
  }

  // js/font-finder-api.js
  var FONT_FINDER_API_BASE = "https://tools.carbonscans.com/fonts/api";
  var normalizeList = (values) => Array.from(new Set((Array.isArray(values) ? values : []).map((value) => String(value || "").trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b));
  var buildFontFinderQuery = ({
    page = 1,
    perPage = 24,
    q = "",
    tags = [],
    genres = [],
    styles = [],
    collections = []
  } = {}) => {
    const params = [
      ["page", Math.max(1, Number(page) || 1)],
      ["per_page", Math.min(100, Math.max(1, Number(perPage) || 24))]
    ];
    const query = String(q || "").trim();
    if (query) params.push(["q", query]);
    [
      ["tag", tags],
      ["genre", genres],
      ["style", styles],
      ["collection", collections]
    ].forEach(([key, values]) => {
      const list = normalizeList(values);
      if (list.length) params.push([key, list.join(",")]);
    });
    return params.map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`).join("&");
  };
  var requestJson = async (url, fetchImpl) => {
    const fetcher = fetchImpl || (typeof fetch === "function" ? fetch.bind(globalThis) : null);
    if (!fetcher) throw new Error("This runtime does not provide network fetch.");
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 2e4) : null;
    try {
      const response = await fetcher(url, {
        headers: { Accept: "application/json" },
        redirect: "error",
        signal: controller ? controller.signal : void 0
      });
      if (!response || !response.ok) {
        const status = response ? ` (HTTP ${response.status})` : "";
        throw new Error(response && response.status === 429 ? "Font FindeR is rate-limiting requests. Wait a moment and retry." : `Font FindeR request failed${status}.`);
      }
      const data = await response.json();
      if (!data || data.success === false) throw new Error("Font FindeR returned an invalid response.");
      return data;
    } finally {
      if (timer) clearTimeout(timer);
    }
  };
  var getFontFinderStatus = async (fetchImpl) => {
    const data = await requestJson(`${FONT_FINDER_API_BASE}/status`, fetchImpl);
    if (typeof data.enabled !== "boolean") throw new Error("Font FindeR returned an invalid status.");
    return data;
  };
  var getFontFinderFilters = async (fetchImpl) => {
    const data = await requestJson(`${FONT_FINDER_API_BASE}/filters`, fetchImpl);
    ["tags", "genres", "styles", "collections"].forEach((key) => {
      if (!Array.isArray(data[key])) throw new Error(`Font FindeR returned invalid ${key} filters.`);
    });
    return data;
  };
  var searchFontFinderFamilies = async (params = {}, fetchImpl) => {
    const query = buildFontFinderQuery(params);
    const data = await requestJson(`${FONT_FINDER_API_BASE}/fonts?${query}`, fetchImpl);
    if (!Array.isArray(data.families) || !data.pagination) {
      throw new Error("Font FindeR returned an invalid font list.");
    }
    return data;
  };

  // js/fontFinderInstall.js
  var DOWNLOAD_CONCURRENCY = 3;
  var MAX_FONT_COUNT = 24;
  var MAX_BATCH_DOWNLOAD_BYTES = 64 * 1024 * 1024;
  var REQUEST_TIMEOUT_MS = 6e4;
  var _uxpRequire7 = (name) => {
    try {
      const nativeRequire = typeof globalThis !== "undefined" ? globalThis.require : null;
      if (typeof nativeRequire === "function") return nativeRequire(name);
      if (typeof window !== "undefined" && typeof window.require === "function") return window.require(name);
    } catch (_) {
    }
    return {};
  };
  var { storage: uxpStorage } = _uxpRequire7("uxp");
  var safeFileName = (name, fallback = "font.otf") => {
    const clean = String(name || fallback).replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").replace(/[. ]+$/g, "").trim();
    const fileName = clean || fallback;
    const extension = /\.(ttf|otf)$/i.exec(fileName);
    if (/\.[a-z0-9]+$/i.test(fileName) && !extension) {
      throw new Error("Font FindeR returned an unsupported font file type.");
    }
    const suffix = extension ? extension[0] : ".otf";
    const stem = extension ? fileName.slice(0, -suffix.length) : fileName;
    return `${stem.slice(0, 110) || "font"}${suffix}`;
  };
  var getFontEntries = (families) => {
    const seen = /* @__PURE__ */ new Set();
    const fonts = [];
    (families || []).forEach((family) => {
      if (!family || typeof family !== "object") return;
      (family && family.fonts || []).forEach((font) => {
        const id = Number(font && font.id);
        if (!Number.isSafeInteger(id) || id <= 0 || seen.has(id)) return;
        seen.add(id);
        fonts.push({
          id,
          family: String(family.family || font.family || ""),
          name: String(font.name || ""),
          fileName: safeFileName(font.file_name, `${font.name || id}.otf`)
        });
      });
    });
    if (fonts.length > MAX_FONT_COUNT) {
      throw new Error(`Select no more than ${MAX_FONT_COUNT} font files at a time.`);
    }
    return fonts;
  };
  var readFontBytes = async (response, maxBytes) => {
    const declaredSize = Number(response.headers && response.headers.get("content-length")) || 0;
    if (declaredSize > maxBytes) throw new Error("The font file exceeds the download size limit.");
    const reader = response.body && typeof response.body.getReader === "function" ? response.body.getReader() : null;
    if (!reader) {
      const bytes2 = new Uint8Array(await response.arrayBuffer());
      if (bytes2.length > maxBytes) throw new Error("The font file exceeds the download size limit.");
      return bytes2;
    }
    const chunks = [];
    let total = 0;
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      const chunk = part.value instanceof Uint8Array ? part.value : new Uint8Array(part.value);
      total += chunk.byteLength;
      if (total > maxBytes) {
        try {
          await reader.cancel();
        } catch (_) {
        }
        throw new Error("The font file exceeds the download size limit.");
      }
      chunks.push(chunk);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    chunks.forEach((chunk) => {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    });
    return bytes;
  };
  var fetchFontFile = async (font, options) => {
    const fetchImpl = options.fetchImpl || (typeof fetch === "function" ? fetch.bind(globalThis) : null);
    if (!fetchImpl) throw new Error("This UXP runtime does not provide network fetch.");
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    const externalSignal = options.signal;
    let timedOut = false;
    let timer = null;
    const abortFromCaller = () => {
      if (controller) controller.abort();
    };
    if (externalSignal && externalSignal.aborted) abortFromCaller();
    else if (externalSignal) externalSignal.addEventListener("abort", abortFromCaller, { once: true });
    if (controller) {
      timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, REQUEST_TIMEOUT_MS);
    }
    try {
      const response = await fetchImpl(
        `${FONT_FINDER_API_BASE}/fonts/${font.id}/file`,
        {
          headers: { Accept: "font/ttf, font/otf, application/octet-stream" },
          redirect: "error",
          signal: controller ? controller.signal : externalSignal
        }
      );
      if (!response || !response.ok) {
        throw new Error(`Font download failed for ${font.name || font.fileName} (HTTP ${response ? response.status : "unknown"}).`);
      }
      const bytes = await readFontBytes(response, MAX_FONT_DOWNLOAD_BYTES);
      if (!isValidFontBytes(bytes)) {
        throw new Error(`The downloaded file for ${font.name || font.fileName} is not a valid OpenType font.`);
      }
      return {
        id: font.id,
        family: font.family,
        name: font.name || font.fileName,
        fileName: font.fileName,
        sourceUrl: `${FONT_FINDER_API_BASE}/fonts/${font.id}/file`,
        checksum: fontChecksum(bytes),
        bytes
      };
    } catch (error) {
      if (timedOut) throw new Error(`Font download timed out for ${font.name || font.fileName}.`);
      if (externalSignal && externalSignal.aborted) {
        const cancelled = new Error("Font download was cancelled.");
        cancelled.name = "AbortError";
        throw cancelled;
      }
      throw error;
    } finally {
      if (timer) clearTimeout(timer);
      if (externalSignal) externalSignal.removeEventListener("abort", abortFromCaller);
    }
  };
  var fetchFontFinderFiles = async (families, options = {}) => {
    const fonts = getFontEntries(families);
    if (!fonts.length) return [];
    const files = new Array(fonts.length);
    let nextIndex = 0;
    let totalBytes = 0;
    let completed = 0;
    const worker = async () => {
      while (nextIndex < fonts.length) {
        if (options.signal && options.signal.aborted) {
          const cancelled = new Error("Font download was cancelled.");
          cancelled.name = "AbortError";
          throw cancelled;
        }
        const index = nextIndex++;
        const file = await fetchFontFile(fonts[index], options);
        totalBytes += file.bytes.byteLength;
        if (totalBytes > MAX_BATCH_DOWNLOAD_BYTES) {
          throw new Error("The selected fonts exceed the 64 MB batch download limit.");
        }
        files[index] = file;
        completed += 1;
        if (typeof options.onProgress === "function") {
          options.onProgress(completed, fonts.length, file);
        }
      }
    };
    await Promise.all(
      new Array(Math.min(DOWNLOAD_CONCURRENCY, fonts.length)).fill(null).map(() => worker())
    );
    return files;
  };
  var makeUniqueFileNames = (files) => {
    const used = /* @__PURE__ */ new Set();
    return (files || []).map((file) => {
      const original = safeFileName(file.fileName, `${file.name || file.id}.otf`);
      const dot = original.lastIndexOf(".");
      const stem = dot > 0 ? original.slice(0, dot) : original;
      const extension = dot > 0 ? original.slice(dot) : ".otf";
      let fileName = original;
      for (let suffix = 2; used.has(fileName.toLowerCase()); suffix += 1) {
        fileName = `${stem}-${suffix}${extension}`;
      }
      used.add(fileName.toLowerCase());
      return { ...file, fileName };
    });
  };
  var createUniqueFolder = async (parent, baseName) => {
    for (let suffix = 1; suffix <= 100; suffix += 1) {
      const name = suffix === 1 ? baseName : `${baseName}_${suffix}`;
      if (typeof parent.getEntry === "function") {
        try {
          await parent.getEntry(name);
          continue;
        } catch (_) {
        }
      }
      try {
        return await parent.createFolder(name);
      } catch (error) {
        if (typeof parent.getEntry !== "function") throw error;
        try {
          await parent.getEntry(name);
        } catch (_) {
          throw error;
        }
      }
    }
    throw new Error("Could not find an unused Font FindeR download folder.");
  };
  var writeTextFile = async (folder, name, content) => {
    const file = await folder.createFile(name, { overwrite: false });
    await file.write(content);
  };
  var writeBinaryFile = async (folder, name, bytes, storage3) => {
    const file = await folder.createFile(name, { overwrite: false });
    await file.write(bytes, { format: storage3.formats.binary });
  };
  var buildReadme = (files) => [
    "TeksT Font FindeR downloads",
    "",
    "These font files were downloaded from Carbon Scans Font FindeR.",
    "Check the font's license and usage terms on the source website before use.",
    "Windows: run Installer/Install_Fonts.bat to install for the current user.",
    "Restart Photoshop, then refresh TeksT's installed-font list.",
    "macOS: install the files in Fonts/ with Font Book, then restart Photoshop.",
    "",
    "Files:",
    ...files.map((file) => `- ${file.fileName} \u2014 ${file.family || file.name}`),
    "",
    "Source: https://tools.carbonscans.com/fonts/"
  ].join("\n");
  var installFontFinderFamilies = async (families, options = {}) => {
    if (!hasUxpStorage()) throw new Error("UXP LocalFileSystem is unavailable.");
    const targetFolder = options.targetFolder || await pickTargetFolder();
    if (!targetFolder) return { ok: false, cancelled: true };
    const files = makeUniqueFileNames(await fetchFontFinderFiles(families, options));
    if (!files.length) return { ok: false, error: "No downloadable font files were selected." };
    const storage3 = options.storage || uxpStorage;
    if (!storage3 || !storage3.formats) throw new Error("UXP binary file writing is unavailable.");
    const outputFolder = await createUniqueFolder(targetFolder, "TeksT_FontFindeR");
    const fontsFolder = await outputFolder.createFolder("Fonts");
    const installerFolder = await outputFolder.createFolder("Installer");
    for (const file of files) {
      await writeBinaryFile(fontsFolder, file.fileName, file.bytes, storage3);
    }
    const manifest = {
      source: "Carbon Scans Font FindeR",
      sourceUrl: "https://tools.carbonscans.com/fonts/",
      createdAt: (/* @__PURE__ */ new Date()).toISOString(),
      fonts: files.map(({ id, family, name, fileName, sourceUrl, checksum, bytes }) => ({
        id,
        family,
        name,
        filename: fileName,
        sourceUrl,
        checksum,
        size: bytes.byteLength,
        license: "Verify terms on the source website"
      }))
    };
    await writeTextFile(outputFolder, "Font_Manifest.json", JSON.stringify(manifest, null, 2));
    await writeTextFile(outputFolder, "README.txt", buildReadme(files));
    await writeTextFile(installerFolder, "Install_Fonts.bat", WINDOWS_INSTALL_BAT);
    await writeTextFile(installerFolder, "Install_Fonts.ps1", WINDOWS_INSTALL_POWERSHELL);
    return {
      ok: true,
      folderName: outputFolder.name || "TeksT_FontFindeR",
      files: manifest.fonts
    };
  };

  // js/preset-metadata.js
  var _uxpRequire8 = (name) => {
    try {
      const nativeRequire = typeof globalThis !== "undefined" ? globalThis.require : null;
      if (typeof nativeRequire === "function") return nativeRequire(name);
      if (typeof window !== "undefined" && typeof window.require === "function") return window.require(name);
    } catch (_) {
    }
    return {};
  };
  var { action: action4, core: core2, app: app5 } = _uxpRequire8("photoshop");
  var MARKER = "TEKST_META:";
  var NS_URI = "http://teksT.app/ns/";
  function toBase64(str) {
    try {
      return btoa(unescape(encodeURIComponent(str)));
    } catch (_) {
      try {
        return btoa(str);
      } catch (__) {
        return "";
      }
    }
  }
  function fromBase64(b64) {
    try {
      return decodeURIComponent(escape(atob(b64)));
    } catch (_) {
      try {
        return atob(b64);
      } catch (__) {
        return "";
      }
    }
  }
  function makeXmpPacket(jsonStr) {
    const b64 = toBase64(jsonStr);
    return '<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>\n<x:xmpmeta xmlns:x="adobe:ns:meta/">\n <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">\n  <rdf:Description rdf:about="" xmlns:tekst="' + NS_URI + '">\n   <tekst:meta>' + MARKER + b64 + '</tekst:meta>\n  </rdf:Description>\n </rdf:RDF>\n</x:xmpmeta>\n<?xpacket end="w"?>';
  }
  function parseMetaFromXmp(xmpStr) {
    if (!xmpStr || typeof xmpStr !== "string") return null;
    const m = xmpStr.match(/TEKST_META:([A-Za-z0-9+/=]+)/);
    if (!m) return null;
    const jsonStr = fromBase64(m[1]);
    if (!jsonStr) return null;
    try {
      const obj = JSON.parse(jsonStr);
      if (obj && obj.plugin === "TeksT" && obj.managed === true) return obj;
    } catch (_) {
    }
    return null;
  }
  async function readLayerMeta(layer) {
    if (!layer) return null;
    let id = null;
    try {
      id = layer.id;
    } catch (_) {
      id = null;
    }
    if (id == null) return null;
    try {
      const res = await action4.batchPlay(
        [
          {
            _obj: "get",
            _target: [
              { _property: "XMPMetadataAsUTF8" },
              { _ref: "layer", _id: id }
            ],
            _options: { dialogOptions: "dontDisplay" }
          }
        ],
        { synchronousExecution: true }
      );
      const xmp = res && res[0] ? res[0].XMPMetadataAsUTF8 : null;
      return parseMetaFromXmp(xmp);
    } catch (_) {
      return null;
    }
  }
  async function writeLayerMeta(layer, meta) {
    if (!layer) return false;
    let id = null;
    try {
      id = layer.id;
    } catch (_) {
      id = null;
    }
    if (id == null) return false;
    const payload = { plugin: "TeksT", managed: true, ...meta };
    const jsonStr = JSON.stringify(payload);
    const xmp = makeXmpPacket(jsonStr);
    try {
      await action4.batchPlay(
        [
          {
            _obj: "set",
            _target: [
              { _ref: "property", _property: "XMPMetadataAsUTF8" },
              { _ref: "layer", _id: id }
            ],
            to: { _obj: "layer", XMPMetadataAsUTF8: xmp },
            _options: { dialogOptions: "dontDisplay" }
          }
        ],
        {}
      );
      return true;
    } catch (err) {
      try {
        await core2.executeAsModal(async () => {
          await action4.batchPlay(
            [
              {
                _obj: "set",
                _target: [
                  { _ref: "property", _property: "XMPMetadataAsUTF8" },
                  { _ref: "layer", _id: id }
                ],
                to: { _obj: "layer", XMPMetadataAsUTF8: xmp },
                _options: { dialogOptions: "dontDisplay" }
              }
            ],
            {}
          );
        }, { commandName: "TeksT: save preset metadata" });
        return true;
      } catch (_) {
        return false;
      }
    }
  }
  function findLayerById(doc, targetId) {
    if (!doc || targetId == null) return null;
    const walk = (layers) => {
      if (!Array.isArray(layers)) return null;
      for (const layer of layers) {
        try {
          if (layer && layer.id === targetId) return layer;
        } catch (_) {
        }
        try {
          if (layer && layer.layers) {
            const found = walk(layer.layers);
            if (found) return found;
          }
        } catch (_) {
        }
      }
      return null;
    };
    try {
      return walk(doc.layers || []);
    } catch (_) {
      return null;
    }
  }
  async function removeLayerById(doc, targetId) {
    const layer = findLayerById(doc, targetId);
    if (!layer) return false;
    try {
      try {
        await layer.delete();
      } catch (_) {
      }
      return true;
    } catch (_) {
      try {
        await core2.executeAsModal(async () => {
          try {
            await layer.delete();
          } catch (_2) {
          }
        }, { commandName: "TeksT: remove managed layer" });
        return true;
      } catch (__) {
        return false;
      }
    }
  }
  function buildMeta({ preset, layer, groupId, managedLayers }) {
    const now = (/* @__PURE__ */ new Date()).toISOString();
    let layerId = null;
    try {
      layerId = layer.id;
    } catch (_) {
      layerId = null;
    }
    return {
      plugin: "TeksT",
      managed: true,
      presetId: preset.id,
      presetName: preset.name,
      version: 1,
      originalTextLayerId: layerId,
      groupId,
      managedLayers: Array.isArray(managedLayers) ? managedLayers : [],
      managedEffects: [],
      createdAt: now,
      updatedAt: now
    };
  }

  // js/storage.js
  var memoryStore = {};
  function writeRaw(key, value) {
    memoryStore[key] = value;
    try {
      if (typeof window !== "undefined" && window.__tekstHostStorage) {
        window.__tekstHostStorage[key] = value;
        if (typeof window.__tekstHostStorageSet === "function") window.__tekstHostStorageSet(key, value);
      }
    } catch (_) {
    }
    try {
      if (typeof window !== "undefined" && window.localStorage) {
        window.localStorage.setItem(key, value);
      }
    } catch (_) {
    }
  }
  function getStorageSnapshot() {
    const snapshot = { ...memoryStore };
    try {
      if (typeof window !== "undefined" && window.localStorage) {
        for (let index = 0; index < window.localStorage.length; index += 1) {
          const key = window.localStorage.key(index);
          if (key && key.indexOf("tekst.") === 0) snapshot[key] = window.localStorage.getItem(key);
        }
      }
    } catch (_) {
    }
    return snapshot;
  }
  function setStorageValue(key, value) {
    if (typeof key !== "string" || key.indexOf("tekst.") !== 0) return false;
    writeRaw(key, String(value));
    return true;
  }

  // js/host-entry.js
  var webview = document.getElementById("tekst-view");
  var fontDownloads = /* @__PURE__ */ new Map();
  var fontRequests = /* @__PURE__ */ new Map();
  var selectionWatched = false;
  function send(payload) {
    try {
      if (webview && typeof webview.postMessage === "function") {
        webview.postMessage(JSON.stringify(payload));
        return;
      }
    } catch (_) {
    }
    setTimeout(() => send(payload), 120);
  }
  function fontKey(dependency) {
    return String(dependency && (dependency.postScript || dependency.family) || "").toLowerCase();
  }
  async function buildContext() {
    const ctx = getPhotoshopContext();
    const plain = {
      ok: !!ctx.ok,
      code: ctx.code,
      message: ctx.message,
      meta: ctx.meta,
      currentFont: ctx.currentFont,
      previewText: ctx.previewText,
      layerWarp: ctx.layerWarp,
      paragraphAlignment: ctx.paragraphAlignment,
      textKind: ctx.textKind,
      textLayers: [],
      managedPreset: null
    };
    if (ctx.ok && Array.isArray(ctx.textLayers)) {
      plain.textLayers = ctx.textLayers.map((layer) => {
        let id = null;
        let name = "";
        try {
          id = layer.id;
          name = layer.name;
        } catch (_) {
        }
        return { id, name };
      });
      try {
        plain.managedPreset = await readLayerMeta(ctx.textLayers[0]);
      } catch (_) {
        plain.managedPreset = null;
      }
    }
    return plain;
  }
  async function applyPreset(payload) {
    const config = payload && payload.config;
    if (!config) throw new Error("No preset configuration was sent.");
    const createCopy = Boolean(payload.createCopy);
    const multi = Boolean(payload.multi);
    const installedFonts = new Set(
      Array.isArray(payload.installedFonts) ? payload.installedFonts : []
    );
    let appliedCount = 0;
    let groupedCount = 0;
    const skippedSteps = [];
    const groupErrors = [];
    const fontFailures = [];
    const alreadyApplied = [];
    const replaced = [];
    const stepError = (label, err) => {
      const message = err && err.message ? String(err.message).replace(/\s+/g, " ").slice(0, 90) : "failed";
      return label + " (" + message + ")";
    };
    await runInModal("TeksT: " + config.name, async (executionContext, doc) => {
      const liveLayers = getActiveTextLayers(doc);
      const targetLayers = liveLayers.length > 0 ? multi ? liveLayers : [liveLayers[0]] : [];
      if (targetLayers.length === 0) {
        throw new Error("No editable text layer is selected.");
      }
      for (const layer of targetLayers) {
        let originalName = "Text";
        try {
          originalName = layer.name || "Text";
        } catch (_) {
        }
        let oldMeta = null;
        try {
          oldMeta = await readLayerMeta(layer);
        } catch (_) {
          oldMeta = null;
        }
        const fontCanApply = checkPresetFontAvailability(config, installedFonts).available;
        const alreadyAppliedWithFont = oldMeta && oldMeta.presetId === config.id && !createCopy && fontCanApply && oldMeta.fontApplied !== false;
        if (alreadyAppliedWithFont) {
          if (alreadyApplied.indexOf(config.name) === -1) alreadyApplied.push(config.name);
          continue;
        }
        const isReplacement = Boolean(oldMeta && !createCopy);
        if (isReplacement) {
          replaced.push(oldMeta && oldMeta.presetName || "previous preset");
          try {
            const managed = Array.isArray(oldMeta.managedLayers) ? oldMeta.managedLayers : [];
            for (const mid of managed) {
              try {
                await removeLayerById(doc, mid);
              } catch (_) {
              }
            }
          } catch (_) {
          }
        }
        const workingLayer = createCopy ? await duplicateTextLayerNonDestructive(layer, " (" + config.name + ")") : layer;
        await selectLayerById(workingLayer.id);
        let scale = 1;
        let fontWasMissing = false;
        try {
          const fontRes = await applyTypographyToLayer(workingLayer, config.typography, installedFonts);
          scale = fontRes && fontRes.scale ? fontRes.scale : 1;
          if (fontRes && fontRes.fontMissing) {
            fontWasMissing = true;
            const label = config.typography?.fontFamily || fontRes.requestedFont || "preset font";
            if (fontFailures.indexOf(label) === -1) fontFailures.push(label);
          }
        } catch (err) {
          skippedSteps.push(stepError("font/size", err));
        }
        try {
          await applyLayerEffectsToLayer(workingLayer, config, scale, { skipSelect: true });
        } catch (err) {
          skippedSteps.push(stepError("layer effects", err));
        }
        try {
          await applyWarpToTextLayer(workingLayer, config.warp, { skipSelect: true });
        } catch (err) {
          skippedSteps.push(stepError("warp", err));
        }
        const relatedLayers = [workingLayer];
        const newManagedLayers = [];
        try {
          const extraLayer = await createMultiStrokeLayer(doc, workingLayer, config, scale);
          if (extraLayer) {
            relatedLayers.push(extraLayer);
            try {
              newManagedLayers.push(extraLayer.id);
            } catch (_) {
            }
          }
        } catch (err) {
          skippedSteps.push(stepError("multi stroke", err));
        }
        const groupName = buildGroupName(originalName, config.name);
        let groupId = null;
        if (isReplacement) {
          const existingGroup = findLayerById(doc, oldMeta.groupId);
          if (existingGroup) {
            try {
              existingGroup.name = groupName;
            } catch (_) {
            }
            groupId = oldMeta.groupId;
            for (const rl of relatedLayers) {
              if (rl === workingLayer) continue;
              try {
                const parent = rl.parent;
                if (parent && String(parent.id) === String(groupId)) continue;
                await moveLayerIntoGroupById(rl.id, groupId);
              } catch (err) {
                skippedSteps.push(stepError("grouping", err));
              }
            }
            groupedCount += 1;
          } else {
            try {
              const group = await createGroupFromLayers(doc, groupName, relatedLayers);
              if (group) {
                groupId = group.id;
                groupedCount += 1;
              } else groupErrors.push("group was not created");
            } catch (groupErr) {
              groupErrors.push(groupErr.message || "grouping failed");
            }
          }
        } else {
          try {
            const group = await createGroupFromLayers(doc, groupName, relatedLayers);
            if (group) {
              groupId = group.id;
              groupedCount += 1;
            } else groupErrors.push("group was not created");
          } catch (groupErr) {
            groupErrors.push(groupErr.message || "grouping failed");
          }
        }
        try {
          const meta = buildMeta({
            preset: config,
            layer: workingLayer,
            groupId,
            managedLayers: newManagedLayers
          });
          meta.fontApplied = !fontWasMissing;
          if (isReplacement && oldMeta && oldMeta.createdAt) meta.createdAt = oldMeta.createdAt;
          await writeLayerMeta(workingLayer, meta);
        } catch (_) {
        }
        appliedCount += 1;
      }
    });
    return {
      configName: config.name,
      appliedCount,
      groupedCount,
      skippedSteps,
      groupErrors,
      fontFailures,
      alreadyApplied,
      replaced
    };
  }
  async function applyWarp(warp) {
    const layers = getActiveTextLayers();
    if (!layers.length) throw new Error("Select an editable text layer first.");
    await runInModal("TeksT: Apply Warp", async () => {
      await applyWarpToTextLayer(layers[0], warp);
    });
    return { ok: true };
  }
  async function copyStyle(currentConfig) {
    let effectsDesc = null;
    let characterStyle = {};
    let characterStyleCount = 0;
    await runInModal("TeksT: Read Layer Style", async (executionContext, doc) => {
      effectsDesc = await readSelectedLayerEffects();
      const activeLayer = getActiveTextLayers(doc)[0];
      const character = activeLayer && activeLayer.textItem && activeLayer.textItem.characterStyle;
      if (!character) return;
      const documentResolution = Number(doc && doc.resolution);
      const pointsPerDocumentPixel = documentResolution > 0 ? 72 / documentResolution : 1;
      const copyNumber = (source, target, convertToPoints = false) => {
        try {
          const value = Number(character[source]);
          if (Number.isFinite(value)) {
            characterStyle[target] = convertToPoints ? value * pointsPerDocumentPixel : value;
          }
        } catch (_) {
        }
      };
      const copyBoolean = (key) => {
        try {
          if (typeof character[key] === "boolean") characterStyle[key] = character[key];
        } catch (_) {
        }
      };
      copyNumber("size", "fontSize", true);
      copyNumber("tracking", "tracking");
      copyNumber("horizontalScale", "horizontalScale");
      copyNumber("verticalScale", "verticalScale");
      copyNumber("leading", "leading", true);
      copyNumber("baselineShift", "baselineShift", true);
      ["useAutoLeading", "fauxBold", "fauxItalic", "ligatures"].forEach(copyBoolean);
      ["autoKerning", "capitalization", "baseline", "antiAliasMethod", "underline", "strikeThrough"].forEach((key) => {
        try {
          if (character[key] != null) {
            characterStyle[key] = String(character[key]).split(".").pop().toUpperCase();
          }
        } catch (_) {
        }
      });
      try {
        const font = character.font;
        if (font) characterStyle.fontPostScript = String(font);
      } catch (_) {
      }
      characterStyleCount = Object.keys(characterStyle).length;
    });
    const base = currentConfig && typeof currentConfig === "object" ? currentConfig : {};
    const parsed = parseLayerEffectsDescriptorToStyle(effectsDesc, base);
    const config = parsed || base;
    if (!config.typography) config.typography = {};
    Object.assign(config.typography, characterStyle);
    return {
      config,
      parsed: Boolean(parsed),
      characterStyleCount
    };
  }
  function uxpStorage2() {
    const req = typeof globalThis !== "undefined" && typeof globalThis.require === "function" && globalThis.require || typeof window !== "undefined" && typeof window.require === "function" && window.require;
    if (typeof req !== "function") throw new Error("UXP storage is unavailable in the host.");
    const mod = req("uxp");
    if (!mod || !mod.storage) throw new Error("UXP storage is unavailable in the host.");
    return mod.storage;
  }
  async function openPresetFile() {
    const storage3 = uxpStorage2();
    const file = await storage3.localFileSystem.getFileForOpening({ types: ["json", "tekSt"] });
    if (!file) return null;
    const data = await file.read();
    let raw;
    if (typeof data === "string") raw = data;
    else if (data instanceof ArrayBuffer || typeof Uint8Array !== "undefined" && data instanceof Uint8Array) {
      raw = new TextDecoder("utf-8").decode(data);
    } else {
      throw new Error("Could not read the selected preset file as text.");
    }
    return { raw, name: file.name || "preset file" };
  }
  async function savePresetFile(payload, suggestedName) {
    const storage3 = uxpStorage2();
    const file = await storage3.localFileSystem.getFileForSaving(suggestedName, { types: ["json"] });
    if (!file) return { saved: false };
    await file.write(payload);
    return { saved: true, name: file.name };
  }
  var commands = {
    async hello() {
      return { ok: true, shell: "uxp", version: 1 };
    },
    async uiReady() {
      const status = document.getElementById("tekst-shell-status");
      if (status) status.style.display = "none";
      return true;
    },
    async storageHydrate() {
      return getStorageSnapshot();
    },
    async storageSet(key, value) {
      return setStorageValue(key, value);
    },
    async getContext() {
      return buildContext();
    },
    async applyPreset(payload) {
      return applyPreset(payload);
    },
    async applyWarp(warp) {
      return applyWarp(warp);
    },
    async copyStyle(config) {
      return copyStyle(config);
    },
    async getFonts(refresh) {
      const inventory = getFontInventory({ refresh: Boolean(refresh) });
      return {
        installedFonts: Array.from(inventory.installedFonts || []),
        deviceFonts: inventory.deviceFonts || [],
        fontSnapshot: inventory.fontSnapshot || [],
        error: inventory.error || null
      };
    },
    async fontFinderStatus() {
      return getFontFinderStatus();
    },
    async fontFinderFilters() {
      return getFontFinderFilters();
    },
    async fontFinderSearch(params) {
      return searchFontFinderFamilies(params || {});
    },
    async installFontFinderFamilies(families) {
      return installFontFinderFamilies(Array.isArray(families) ? families : []);
    },
    async pickFontFile() {
      return pickLocalFontFile();
    },
    async downloadFont(dependency, requestId) {
      const controller = typeof AbortController === "function" ? new AbortController() : null;
      if (requestId) fontRequests.set(requestId, controller);
      try {
        const result = await downloadFontDependency(dependency, {
          signal: controller ? controller.signal : void 0,
          onProgress: (loaded, total) => {
            send({ event: "fontProgress", data: { requestId, loaded, total } });
          }
        });
        const key = fontKey(dependency);
        fontDownloads.set(key, {
          downloadedBytes: result.bytes,
          licenseText: result.licenseText,
          checksum: result.checksum
        });
        return { key, size: result.size, checksum: result.checksum };
      } finally {
        if (requestId) fontRequests.delete(requestId);
      }
    },
    async cancelFont(requestId) {
      const controller = fontRequests.get(requestId);
      if (controller) controller.abort();
      return true;
    },
    async pickTargetFolder() {
      const folder = await pickTargetFolder();
      return folder ? { name: folder.name } : null;
    },
    async exportFontPackage(dependencies) {
      const list = Array.isArray(dependencies) ? dependencies : [];
      const withBytes = list.map((dependency) => {
        const cached = fontDownloads.get(fontKey(dependency)) || {};
        return {
          ...dependency,
          downloadedBytes: cached.downloadedBytes,
          licenseText: cached.licenseText,
          checksum: cached.checksum || dependency.checksum
        };
      });
      if (!withBytes.length) return { ok: false, error: "There are no downloaded fonts to export." };
      const folder = await pickTargetFolder();
      if (!folder) return { ok: false, cancelled: true };
      const result = await exportFontPackage(withBytes, folder);
      return result;
    },
    async openPresetFile() {
      return openPresetFile();
    },
    async savePresetFile(payload, suggestedName) {
      return savePresetFile(payload, suggestedName);
    },
    async watchSelection() {
      if (selectionWatched) return true;
      selectionWatched = true;
      try {
        subscribeSelectionChanges(() => {
          send({ event: "selection", data: { at: Date.now() } });
        });
      } catch (_) {
      }
      return true;
    }
  };
  var handledIds = /* @__PURE__ */ new Set();
  function handleWebviewMessage(event) {
    let message = event && event.data;
    for (let depth = 0; depth < 3 && typeof message === "string"; depth += 1) {
      try {
        message = JSON.parse(message);
      } catch (_) {
        return;
      }
    }
    if (message && message.event === "uiError") {
      const detail = message.data || {};
      console.error("TeksT UI error:", detail.message, detail.source, detail.line);
      clearTimers();
      showStatus(
        "TeksT UI error: " + (detail.message || "unknown error") + (detail.source ? "\n" + detail.source + ":" + detail.line : ""),
        true
      );
      return;
    }
    if (!message || !message.id || !message.method) return;
    if (handledIds.has(message.id)) return;
    handledIds.add(message.id);
    if (handledIds.size > 500) handledIds.clear();
    const command = commands[message.method];
    if (!command) {
      send({ id: message.id, error: { message: "Unknown host command: " + message.method } });
      return;
    }
    Promise.resolve().then(() => command(...Array.isArray(message.args) ? message.args : [])).then((result) => {
      if (message.method === "uiReady") {
        uiReadySeen = true;
        if (readyWatchdog) clearTimeout(readyWatchdog);
        readyWatchdog = null;
        showWebview();
      }
      send({ id: message.id, result });
    }).catch(
      (err) => send({
        id: message.id,
        error: { message: err && err.message ? err.message : String(err) }
      })
    );
  }
  if (webview) webview.addEventListener("message", handleWebviewMessage);
  window.addEventListener("message", (event) => {
    if (!webview || event.source && event.source !== webview) return;
    handleWebviewMessage(event);
  });
  var lastUrl = "";
  var uiReadySeen = false;
  var loadWatchdog = null;
  var readyWatchdog = null;
  function statusElement() {
    return document.getElementById("tekst-shell-status");
  }
  function setStatusText(text, isError) {
    const status = statusElement();
    if (!status) return;
    status.className = isError ? "is-error" : "";
    status.textContent = text;
    status.style.display = "flex";
  }
  function showStatus(text, isError) {
    setStatusText(text, isError);
    if (webview) webview.style.display = "none";
  }
  function showWebview() {
    const status = statusElement();
    if (status) status.style.display = "none";
    if (webview) webview.style.display = "block";
  }
  function clearTimers() {
    if (loadWatchdog) clearTimeout(loadWatchdog);
    if (readyWatchdog) clearTimeout(readyWatchdog);
    loadWatchdog = null;
    readyWatchdog = null;
  }
  if (!webview) {
    try {
      const created = document.createElement("webview");
      created.id = "tekst-view";
      created.setAttribute("width", "100%");
      created.setAttribute("height", "100%");
      created.setAttribute("uxpAllowInspector", "true");
      const status = statusElement();
      document.body.insertBefore(created, status || null);
      webview = created;
    } catch (err) {
      console.error("TeksT webview creation failed:", err);
      showStatus(
        "TeksT could not create its webview.\n" + (err && err.message ? err.message : String(err)) + "\nCheck that manifest.json grants the webview permission (allowLocalRendering) and that Photoshop is v25+/UXP 8+.",
        true
      );
    }
  }
  if (webview) {
    webview.addEventListener("loadstart", (event) => {
      lastUrl = String(event && event.url || "");
      console.log("TeksT webview loadstart:", lastUrl);
      setStatusText("Loading TeksT interface\u2026\n" + lastUrl, false);
      clearTimers();
      loadWatchdog = setTimeout(() => {
        console.log("TeksT webview did not finish loading:", lastUrl);
        showStatus(
          "TeksT interface did not load.\nURL: " + (lastUrl || "(none)") + "\nOpen the UXP Developer Tool console for the exact error.",
          true
        );
      }, 15e3);
    });
    webview.addEventListener("loadstop", () => {
      console.log("TeksT webview loadstop:", lastUrl);
      if (loadWatchdog) clearTimeout(loadWatchdog);
      loadWatchdog = null;
      readyWatchdog = setTimeout(() => {
        if (uiReadySeen) return;
        showStatus(
          "TeksT interface loaded but never became ready.\nCheck the UXP Developer Tool console for a JavaScript error.",
          true
        );
      }, 4e4);
      send({ event: "hostReady", data: { at: Date.now() } });
    });
    const loadFailed = (event) => {
      const detail = event && (event.message || event.reason) || "unknown webview error";
      const url = event && event.url || lastUrl;
      console.error("TeksT webview load error:", detail, url);
      clearTimers();
      showStatus(
        "TeksT could not load its interface.\n" + detail + "\nURL: " + (url || "(none)"),
        true
      );
    };
    webview.addEventListener("loaderror", loadFailed);
    webview.addEventListener("loadfail", loadFailed);
    try {
      webview.src = "plugin:/app.html";
      clearTimers();
      loadWatchdog = setTimeout(() => {
        console.log("TeksT webview never started loading app.html");
        showStatus(
          "TeksT webview did not start.\nURL: plugin:/app.html\nMake sure Photoshop is v25+/UXP 8+, reload the plugin in UXP Developer Tool, then check the developer console.",
          true
        );
      }, 2e4);
    } catch (err) {
      showStatus("TeksT could not start the webview: " + (err && err.message ? err.message : err), true);
    }
  }
})();
