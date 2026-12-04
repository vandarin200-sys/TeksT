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
  var counters = Object.create(null);
  var timers = Object.create(null);
  function clock() {
    try {
      if (typeof performance !== "undefined" && typeof performance.now === "function") {
        return performance.now();
      }
    } catch (_) {}
    return Date.now();
  }
  var startedAt = clock();
  function perfEnabled() {
    return enabled;
  }
  function perfCount(name, amount) {
    if (!enabled)
      return;
    counters[name] = (counters[name] || 0) + (amount == null ? 1 : amount);
  }
  function perfBegin(name) {
    if (!enabled)
      return null;
    return { name, at: clock() };
  }
  function perfFinish(span) {
    if (!span)
      return 0;
    const duration = clock() - span.at;
    const slot = timers[span.name] || (timers[span.name] = { count: 0, total: 0, max: 0 });
    slot.count += 1;
    slot.total += duration;
    if (duration > slot.max)
      slot.max = duration;
    return duration;
  }
  function perfMeasure(name) {
    const span = perfBegin(name);
    if (!span)
      return function noop() {};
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
    if (!enabled)
      return null;
    const report = buildReport();
    try {
      console.log("[TeksT perf]", report.counters, report.timings);
      if (typeof console.table === "function")
        console.table(report.timings);
    } catch (_) {}
    try {
      const label = document.getElementById("layer-status-meta");
      if (label) {
        const parts = Object.keys(report.timings).map((name) => `${name} ${report.timings[name].avgMs}ms x${report.timings[name].count}`);
        const counts = Object.keys(report.counters).map((name) => `${name}=${report.counters[name]}`);
        label.textContent = "PERF " + parts.concat(counts).join(" | ");
      }
    } catch (_) {}
    return report;
  }
  function perfReset() {
    for (const key of Object.keys(counters))
      delete counters[key];
    for (const key of Object.keys(timers))
      delete timers[key];
  }
  function instrumentHost(action, core) {
    if (!enabled)
      return;
    try {
      if (action && typeof action.batchPlay === "function" && !action.batchPlay.__tekstPerf) {
        const original = action.batchPlay;
        const wrapped = function(...args) {
          perfCount("batchPlay");
          const span = perfBegin("batchPlay");
          try {
            const result = original.apply(this, args);
            if (result && typeof result.then === "function") {
              return result.then((value) => {
                perfFinish(span);
                return value;
              }, (error) => {
                perfFinish(span);
                throw error;
              });
            }
            perfFinish(span);
            return result;
          } catch (error) {
            perfFinish(span);
            throw error;
          }
        };
        wrapped.__tekstPerf = true;
        action.batchPlay = wrapped;
      }
    } catch (_) {}
    try {
      if (core && typeof core.executeAsModal === "function" && !core.executeAsModal.__tekstPerf) {
        const original = core.executeAsModal;
        const wrapped = function(...args) {
          perfCount("executeAsModal");
          const span = perfBegin("executeAsModal");
          try {
            const result = original.apply(this, args);
            if (result && typeof result.then === "function") {
              return result.then((value) => {
                perfFinish(span);
                return value;
              }, (error) => {
                perfFinish(span);
                throw error;
              });
            }
            perfFinish(span);
            return result;
          } catch (error) {
            perfFinish(span);
            throw error;
          }
        };
        wrapped.__tekstPerf = true;
        core.executeAsModal = wrapped;
      }
    } catch (_) {}
  }
  if (enabled && typeof window !== "undefined") {
    window.TeksTPerf = { report: perfReport, reset: perfReset, enabled: true };
  }

  // js/photoshop.js
  var _uxpRequire = (name) => {
    try {
      const nativeRequire = typeof globalThis !== "undefined" ? globalThis.require : null;
      if (typeof nativeRequire === "function")
        return nativeRequire(name);
      if (typeof window !== "undefined" && typeof window.require === "function")
        return window.require(name);
    } catch (_) {}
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
        if (!layer)
          return false;
        layer.kind;
        layer.name;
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
          if (justification != null)
            paragraphAlignment = String(justification);
        } catch (_) {}
        try {
          const k = primary.textItem.kind;
          if (k != null)
            textKind = String(k).toLowerCase();
        } catch (_) {}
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
        } catch (_) {}
      }
    } catch {}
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
    if (!targetDoc)
      return [];
    const rawActiveLayers = Array.isArray(targetDoc.activeLayers) ? targetDoc.activeLayers : [];
    return rawActiveLayers.filter((layer) => {
      try {
        if (!layer)
          return false;
        layer.id;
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
    return core.executeAsModal(async (executionContext) => {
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
    }, { commandName });
  }
  async function selectLayerById(layerId) {
    if (layerId == null)
      return;
    try {
      await action.batchPlay([
        {
          _obj: "select",
          _target: [{ _ref: "layer", _id: layerId }],
          makeVisible: false,
          _options: { dialogOptions: "dontDisplay" }
        }
      ], {});
    } catch (err) {
      try {
        console.warn("TeksT selectLayerById failed:", err && err.message ? err.message : err);
      } catch (_) {}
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
      if (!bounds)
        return null;
      const left = Number(bounds.left);
      const top = Number(bounds.top);
      if (!Number.isFinite(left) || !Number.isFinite(top))
        return null;
      return { left, top };
    } catch (_) {
      return null;
    }
  }
  async function translateLayerById(layerId, dx, dy) {
    if (!dx && !dy)
      return;
    await action.batchPlay([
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
    ], {});
  }
  async function restoreLayerPositions(layers, before) {
    for (let index = 0;index < layers.length; index += 1) {
      const original = before[index];
      if (!original)
        continue;
      const current = readLayerPosition(layers[index]);
      if (!current)
        continue;
      const dx = original.left - current.left;
      const dy = original.top - current.top;
      if (Math.abs(dx) > 1.5 || Math.abs(dy) > 1.5) {
        try {
          await translateLayerById(layers[index].id, dx, dy);
        } catch (_) {}
      }
    }
  }
  async function moveLayerIntoGroupById(layerId, groupId) {
    await action.batchPlay([
      {
        _obj: "move",
        _target: [{ _ref: "layer", _id: layerId }],
        to: { _ref: "layer", _id: groupId },
        _options: { dialogOptions: "dontDisplay" }
      }
    ], {});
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
    if (!doc || !Array.isArray(layersToGroup))
      return null;
    const layers = [];
    const seen = new Set;
    for (const layer of layersToGroup) {
      let id = null;
      try {
        id = layer && layer.id;
      } catch (_) {
        id = null;
      }
      if (id == null || seen.has(id))
        continue;
      seen.add(id);
      layers.push(layer);
    }
    if (layers.length === 0)
      return null;
    const name = String(groupName || "TeksT Group").trim().slice(0, 200) || "TeksT Group";
    const before = layers.map(readLayerPosition);
    try {
      const group = await doc.createLayerGroup({ name, fromLayers: layers });
      if (group) {
        await restoreLayerPositions(layers, before);
        return group;
      }
    } catch (_) {}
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
      if (!group)
        throw new Error("Photoshop could not create a layer group.");
      for (const layer of layers) {
        const ok = await safeMoveLayerIntoGroupById(layer.id, group.id);
        if (ok)
          moved.push(layer);
      }
      if (moved.length === 0)
        throw new Error("No layer could be moved into the group.");
      await restoreLayerPositions(layers, before);
      return group;
    } catch (err) {
      for (let index = 0;index < moved.length; index += 1) {
        const layer = moved[index];
        const parent = parents[layers.indexOf(layer)];
        if (!layer || !parent)
          continue;
        try {
          await layer.move(parent, constants.ElementPlacement.INSIDE);
        } catch (_) {}
      }
      try {
        if (group && typeof group.delete === "function")
          await group.delete();
      } catch (_) {}
      throw new Error("Could not group the styled layer: " + (err && err.message ? err.message : String(err)));
    }
  }
  async function duplicateTextLayerNonDestructive(layer, suffix = " (TeksT)") {
    const duplicated = await layer.duplicate();
    duplicated.name = `${layer.name}${suffix}`;
    return duplicated;
  }
  async function readSelectedLayerEffects() {
    const res = await action.batchPlay([
      {
        _obj: "get",
        _target: [
          { _property: "layerEffects" },
          { _ref: "layer", _enum: "ordinal", _value: "targetEnum" }
        ],
        _options: { dialogOptions: "dontDisplay" }
      }
    ], {});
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
        } catch (_) {}
      }
    };
    if (!action || typeof action.addNotificationListener !== "function") {
      return () => {};
    }
    try {
      action.addNotificationListener(events, listener);
    } catch (err) {
      try {
        console.warn("TeksT could not attach selection listener:", err && err.message ? err.message : err);
      } catch (_) {}
      return () => {};
    }
    return () => {
      try {
        action.removeNotificationListener(events, listener);
      } catch {}
    };
  }

  // js/warp-engine.js
  var _uxpRequire2 = (name) => {
    try {
      const nativeRequire = typeof globalThis !== "undefined" ? globalThis.require : null;
      if (typeof nativeRequire === "function")
        return nativeRequire(name);
      if (typeof window !== "undefined" && typeof window.require === "function")
        return window.require(name);
    } catch (_) {}
    return {};
  };
  var { action: action2 } = _uxpRequire2("photoshop");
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
  var CUSTOM_WARP_STYLES = new Set(["wedge", "slant"]);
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
    if (Number.isNaN(num))
      return 0;
    return Math.max(-100, Math.min(100, num));
  }
  function warpStyleKey(value) {
    return String(value || "").replace(/^warp/i, "").replace(/[^a-z]/gi, "").toLowerCase();
  }
  async function applyWarpDescriptor(layerId, psWarpStyle, bend, hDist, vDist, direction) {
    await action2.batchPlay([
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
    ], {});
  }
  function readWarpStyle(layer) {
    try {
      const textItem = layer.textItem;
      const warp = textItem && textItem.warpStyle;
      if (!warp)
        return "";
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
    if (!options.skipSelect)
      await selectLayerById(layer.id);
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
          } catch (_) {}
          try {
            warp.horizontalDistortion = hDist;
          } catch (_) {}
          try {
            warp.verticalDistortion = vDist;
          } catch (_) {}
          try {
            warp.direction = direction;
          } catch (_) {}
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
          await action2.batchPlay([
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
          ], {});
        } catch (_) {}
      }
    }
    return { ...modeInfo, confirmed };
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
      if (typeof nativeRequire === "function")
        return nativeRequire(name);
      if (typeof window !== "undefined" && typeof window.require === "function")
        return window.require(name);
    } catch (_) {}
    return {};
  };
  var { action: action3, constants: constants2, app: app2 } = _uxpRequire3("photoshop");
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
    if (!a || !b)
      return false;
    return a === b || a.indexOf(b) === 0 || b.indexOf(a) === 0;
  }
  function resolveFontDescriptor(postScriptOrFamily, familyHint, availableFontsSet, requireExactPostScript) {
    const wanted = String(postScriptOrFamily || familyHint || "").trim();
    if (!wanted)
      return null;
    let installedFonts = [];
    try {
      installedFonts = app2 && app2.fonts || [];
    } catch (_) {
      installedFonts = [];
    }
    const lower = wanted.toLowerCase();
    const norm = normalizeFontName(wanted);
    const find = (test) => {
      for (const font of installedFonts) {
        try {
          if (test(font))
            return font;
        } catch (_) {}
      }
      return null;
    };
    const exactPostScriptMatch = find((font) => normalizeFontName(font.postScriptName || font.postScript) === norm);
    const match = exactPostScriptMatch || (!requireExactPostScript ? find((font) => String(font.family || font.name || "").toLowerCase() === lower) || find((font) => normalizeFontName(font.family || font.name) === norm) : null);
    if (match) {
      return {
        postScript: match.postScriptName || match.postScript || wanted,
        family: match.family || match.name || familyHint || wanted,
        style: match.style || "Regular",
        installed: true
      };
    }
    const knownInSet = Boolean(availableFontsSet && [...availableFontsSet].some((value) => normalizeFontName(value) === norm));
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
    await action3.batchPlay([
      {
        _obj: "set",
        _target: [
          { _ref: "property", _property: "textStyle" },
          { _ref: "textLayer", _enum: "ordinal", _value: "targetEnum" }
        ],
        to: { _obj: "textStyle", styleSheetHasParent: true, ...properties },
        _options: { dialogOptions: "dontDisplay" }
      }
    ], {});
  }
  async function applyTypographyToLayer(layer, typography, availableFontsSet) {
    if (!typography)
      return { fontMissing: false, fontApplied: false, scale: 1 };
    let textItem = null;
    try {
      textItem = layer.textItem || null;
    } catch (_) {
      textItem = null;
    }
    if (!textItem)
      return { fontMissing: false, fontApplied: false, scale: 1 };
    const character = textItem.characterStyle || null;
    const paragraph = textItem.paragraphStyle || null;
    const readNumber = (target, key) => {
      if (!target)
        return 0;
      try {
        const value = Number(target[key]);
        return Number.isFinite(value) ? value : 0;
      } catch (_) {
        return 0;
      }
    };
    let currentSize = readNumber(character, "size") || readNumber(textItem, "size");
    const presetSize = Number(typography.fontSize || 72) || 72;
    const documentResolution = Number(app2 && app2.activeDocument && app2.activeDocument.resolution);
    const resolutionScale = documentResolution > 0 ? documentResolution / 72 : 1;
    const appliedSize = presetSize > 0 ? presetSize * resolutionScale : currentSize || 72;
    const scale = Math.max(0.25, Math.min(3, appliedSize / (presetSize * resolutionScale)));
    const setOn = (target, key, value) => {
      if (!target)
        return false;
      try {
        target[key] = value;
        return true;
      } catch (_) {
        return false;
      }
    };
    const requestedFont = typography.fontPostScript || typography.fontFamily;
    const descriptor = resolveFontDescriptor(requestedFont, typography.fontFamily, availableFontsSet, Boolean(typography.fontPostScript));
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
      if (!font)
        return false;
      return expectsPostScript ? normalizeFontName(font) === normalizeFontName(descriptor.postScript) : fontsReadBackMatch(font, descriptor.postScript) || fontsReadBackMatch(font, descriptor.family);
    };
    if (descriptor && descriptor.installed) {
      const candidates = [descriptor.postScript];
      if (descriptor.family && normalizeFontName(descriptor.family) !== normalizeFontName(descriptor.postScript)) {
        candidates.push(descriptor.family);
      }
      for (const candidate of candidates) {
        if (fontApplied)
          break;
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
      } catch (_) {}
      const readAfter = readFont();
      if (readAfter)
        appliedFont = readAfter;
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
      const value = key === "capitalization" && typography.capitalization === undefined && typeof typography.allCaps === "boolean" ? typography.allCaps ? "ALLCAPS" : "NORMAL" : typography[key];
      if (value === undefined)
        continue;
      const enumValue = enumProperties[key] && enumProperties[key][String(value).toUpperCase()];
      setOn(character, key, enumValue !== undefined ? enumValue : value);
    }
    for (const key of ["fauxBold", "fauxItalic", "ligatures"]) {
      if (typography[key] !== undefined)
        setOn(character, key, typography[key]);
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
      } catch (_) {}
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
    if (!options.skipSelect)
      await selectLayerById(layer.id);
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
    await action3.batchPlay([
      {
        _obj: "set",
        _target: [
          { _ref: "property", _property: "layerEffects" },
          { _ref: "layer", _enum: "ordinal", _value: "targetEnum" }
        ],
        to: layerEffectsPayload,
        _options: { dialogOptions: "dontDisplay" }
      }
    ], {});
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
    if (!outerLayer)
      return null;
    try {
      outerLayer.move(baseLayer, constants2.ElementPlacement.PLACEAFTER);
    } catch (_) {}
    await selectLayerById(outerLayer.id);
    try {
      await action3.batchPlay([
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
      ], {});
    } catch (_) {}
    return outerLayer;
  }
  function rgbDescriptorToHex(colorObj, fallback = "#FFFFFF") {
    if (!colorObj)
      return fallback;
    const r = Math.max(0, Math.min(255, Math.round(colorObj.red ?? 255)));
    const g = Math.max(0, Math.min(255, Math.round(colorObj.grain ?? colorObj.green ?? 255)));
    const b = Math.max(0, Math.min(255, Math.round(colorObj.blue ?? 255)));
    return `#${[r, g, b].map((n) => n.toString(16).padStart(2, "0")).join("").toUpperCase()}`;
  }
  function parseLayerEffectsDescriptorToStyle(layerEffects, baseConfig) {
    if (!layerEffects)
      return null;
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

  // js/font-dependencies.js
  var _uxpRequire4 = (name) => {
    try {
      const nativeRequire = typeof globalThis !== "undefined" ? globalThis.require : null;
      if (typeof nativeRequire === "function")
        return nativeRequire(name);
      if (typeof window !== "undefined" && typeof window.require === "function")
        return window.require(name);
    } catch (_) {}
    return {};
  };
  var { app: app3 } = _uxpRequire4("photoshop");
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
    if (family && FONT_CATALOG[family])
      return FONT_CATALOG[family];
    const needle = norm(family);
    if (needle) {
      for (const key of Object.keys(FONT_CATALOG)) {
        if (norm(key) === needle)
          return FONT_CATALOG[key];
      }
    }
    const ps = norm(postScript);
    if (ps) {
      for (const key of Object.keys(FONT_CATALOG)) {
        if (norm(FONT_CATALOG[key].postScript) === ps)
          return FONT_CATALOG[key];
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
  function fontKey(font) {
    return {
      family: norm(font.family || font.name || ""),
      postScript: norm(font.postScriptName || font.postScript || font.name || ""),
      style: String(font.style || "").toLowerCase(),
      name: norm(font.name || "")
    };
  }
  function fontMatchesDependency(font, dependency) {
    if (!font || !dependency)
      return false;
    const f = fontKey(font);
    const depFamily = norm(dependency.family);
    const depPost = norm(dependency.postScript);
    const depStyle = String(dependency.style || "Regular").toLowerCase();
    if (depPost && (f.postScript === depPost || f.name === depPost))
      return true;
    if (depPost)
      return false;
    if (depFamily && (f.family === depFamily || f.name === depFamily)) {
      if (!depStyle || depStyle === "regular")
        return true;
      if (f.style && f.style.includes(depStyle))
        return true;
      if (f.name.includes(depStyle))
        return true;
    }
    if (!depPost && f.name === depFamily + depStyle.replace(/\s+/g, ""))
      return true;
    return false;
  }
  function collectFontDependencies(presets) {
    const map = new Map;
    for (const preset of presets || []) {
      const family = preset?.typography?.fontFamily;
      if (!family)
        continue;
      const requestedPostScript = preset?.typography?.fontPostScript;
      const meta = catalogEntry(family, requestedPostScript || family);
      const postScript = requestedPostScript || meta?.postScript || family;
      const key = norm(family) + "|" + norm(postScript);
      if (!map.has(key)) {
        const styleSeparator = postScript.lastIndexOf("-");
        map.set(key, {
          family,
          postScript,
          style: styleSeparator > 0 ? postScript.slice(styleSeparator + 1) : meta?.style || "Regular",
          weight: meta?.weight || "400",
          filename: meta?.filename || postScript + ".ttf",
          downloadUrl: meta?.downloadUrl || "",
          licenseUrl: meta?.licenseUrl || "",
          licenseFile: meta?.licenseFile || "",
          variable: Boolean(meta?.variable),
          groups: meta?.groups || [],
          note: meta?.note || "",
          downloadable: Boolean(meta?.downloadUrl && meta?.licenseUrl),
          license: meta?.license || "Unknown",
          sourceUrl: meta?.sourceUrl || "",
          category: meta?.category || preset.category || "Typography",
          presets: [],
          presetIds: []
        });
      }
      const dep = map.get(key);
      if (dep.presets.indexOf(preset.name) === -1)
        dep.presets.push(preset.name);
      if (dep.presetIds.indexOf(preset.id) === -1)
        dep.presetIds.push(preset.id);
      if (!dep.category && preset.category)
        dep.category = preset.category;
    }
    const items = Array.from(map.values()).sort((a, b) => {
      if (a.category !== b.category)
        return a.category.localeCompare(b.category);
      return a.family.localeCompare(b.family);
    });
    return items;
  }
  function isDependencyInstalled(dependency, snapshot) {
    return (snapshot || []).some((font) => fontMatchesDependency(font, dependency));
  }
  function checkFontDependencies(dependencies, snapshot) {
    const installed = [];
    const missing = [];
    for (const dep of dependencies || []) {
      if (isDependencyInstalled(dep, snapshot))
        installed.push(dep);
      else
        missing.push(dep);
    }
    return {
      dependencies: dependencies || [],
      installed,
      missing,
      allInstalled: missing.length === 0
    };
  }
  function toFontBytes(value) {
    if (value instanceof Uint8Array)
      return value;
    if (value instanceof ArrayBuffer)
      return new Uint8Array(value);
    if (ArrayBuffer.isView(value))
      return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    return null;
  }
  function decodeFontName(bytes, platform) {
    if (platform === 0 || platform === 3) {
      let value = "";
      for (let i = 0;i + 1 < bytes.length; i += 2) {
        value += String.fromCharCode(bytes[i] << 8 | bytes[i + 1]);
      }
      return value.replace(/\0/g, "").trim();
    }
    let value = "";
    for (let i = 0;i < bytes.length; i += 1)
      value += String.fromCharCode(bytes[i]);
    return value.replace(/\0/g, "").trim();
  }
  function inspectFontBytes(value) {
    const bytes = toFontBytes(value);
    if (!bytes || bytes.length < 1024)
      return null;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const signature = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
    if (signature !== "OTTO" && signature !== "true" && !(bytes[0] === 0 && bytes[1] === 1 && bytes[2] === 0 && bytes[3] === 0))
      return null;
    const tableCount = view.getUint16(4, false);
    if (!tableCount || tableCount > 256 || 12 + tableCount * 16 > bytes.length)
      return null;
    const tables = new Map;
    for (let i = 0;i < tableCount; i += 1) {
      const offset = 12 + i * 16;
      const tag = String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]);
      const tableOffset = view.getUint32(offset + 8, false);
      const tableLength = view.getUint32(offset + 12, false);
      if (tableOffset + tableLength > bytes.length)
        return null;
      tables.set(tag, { offset: tableOffset, length: tableLength });
    }
    const head = tables.get("head");
    const maxp = tables.get("maxp");
    const cmap = tables.get("cmap");
    const hasTrueTypeOutlines = tables.has("glyf") && tables.has("loca");
    const hasCffOutlines = tables.has("CFF ") || tables.has("CFF2");
    if (!head || head.length < 54 || !maxp || maxp.length < 6 || !cmap || cmap.length < 4 || !hasTrueTypeOutlines && !hasCffOutlines)
      return null;
    const nameTable = tables.get("name");
    if (!nameTable || nameTable.length < 6)
      return null;
    const nameBase = nameTable.offset;
    const nameCount = view.getUint16(nameBase + 2, false);
    const stringsOffset = view.getUint16(nameBase + 4, false);
    if (nameCount > 4096 || nameBase + 6 + nameCount * 12 > bytes.length)
      return null;
    const names = { family: [], postScript: [] };
    for (let i = 0;i < nameCount; i += 1) {
      const record = nameBase + 6 + i * 12;
      const platform = view.getUint16(record, false);
      const nameId = view.getUint16(record + 6, false);
      const length = view.getUint16(record + 8, false);
      const relativeOffset = view.getUint16(record + 10, false);
      const stringStart = nameBase + stringsOffset + relativeOffset;
      if (stringStart + length > nameBase + nameTable.length)
        return null;
      if (nameId !== 1 && nameId !== 6 && nameId !== 16)
        continue;
      const decoded = decodeFontName(bytes.subarray(stringStart, stringStart + length), platform);
      if (!decoded)
        continue;
      if (nameId === 6)
        names.postScript.push(decoded);
      else
        names.family.push(decoded);
    }
    if (!names.family.length || !names.postScript.length)
      return null;
    let weightRange = null;
    const fvar = tables.get("fvar");
    if (fvar && fvar.length >= 16) {
      const axesOffset = fvar.offset + view.getUint16(fvar.offset + 4, false);
      const axisCount = view.getUint16(fvar.offset + 8, false);
      const axisSize = view.getUint16(fvar.offset + 10, false);
      if (axisCount > 64 || axisSize < 20 || axesOffset + axisCount * axisSize > fvar.offset + fvar.length)
        return null;
      for (let i = 0;i < axisCount; i += 1) {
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
    if (!metadata)
      return { valid: false, error: "The response is not a complete, readable TrueType/OpenType font." };
    if (!dependency)
      return { valid: true, metadata };
    const expectedFamily = norm(dependency.family);
    const familyMatches = metadata.familyNames.some((name) => norm(name) === expectedFamily);
    if (!familyMatches)
      return { valid: false, error: "The downloaded font family does not match the preset." };
    const expectedPostScript = norm(dependency.postScript);
    const exactFaceMatches = metadata.postScriptNames.some((name) => norm(name) === expectedPostScript);
    const expectedWeight = Number(dependency.weight || 400);
    const variableFaceMatches = Boolean(dependency.variable && metadata.weightRange && expectedWeight >= metadata.weightRange.min && expectedWeight <= metadata.weightRange.max);
    if (!exactFaceMatches && !variableFaceMatches) {
      return { valid: false, error: "The downloaded font does not contain the requested PostScript face or variable weight." };
    }
    return { valid: true, metadata };
  }
  async function fetchResponse(url, options, fetchImpl) {
    if (typeof fetchImpl !== "function")
      throw new Error("This UXP runtime does not provide network fetch.");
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
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (typeof options.onProgress === "function")
        options.onProgress(bytes.length, declaredSize || bytes.length);
      return bytes;
    }
    const chunks = [];
    let total = 0;
    while (true) {
      if (options.signal && options.signal.aborted) {
        try {
          await reader.cancel();
        } catch (_) {}
        const error = new Error("The font download was cancelled.");
        error.name = "AbortError";
        throw error;
      }
      const part = await reader.read();
      if (part.done)
        break;
      const chunk = toFontBytes(part.value);
      if (!chunk)
        throw new Error("The font download returned an invalid data chunk.");
      total += chunk.length;
      if (total > MAX_FONT_DOWNLOAD_BYTES) {
        try {
          await reader.cancel();
        } catch (_) {}
        throw new Error("The font file exceeds the 12 MB safety limit.");
      }
      chunks.push(chunk);
      if (typeof options.onProgress === "function")
        options.onProgress(total, declaredSize);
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
    const response = await fetchResponse(dependency.downloadUrl, { signal, redirect: "error", headers: { Accept: "font/ttf,application/octet-stream;q=0.9,*/*;q=0.1" } }, fetchImpl);
    const declaredSize = Number(response.headers?.get?.("content-length") || 0);
    if (declaredSize > MAX_FONT_DOWNLOAD_BYTES)
      throw new Error("The font file exceeds the 12 MB safety limit.");
    const bytes = await readFontResponse(response, declaredSize, options);
    if (bytes.length > MAX_FONT_DOWNLOAD_BYTES)
      throw new Error("The font file exceeds the 12 MB safety limit.");
    const validation = validateFontBytes(bytes, dependency);
    if (!validation.valid)
      throw new Error(validation.error);
    const licenseResponse = await fetchResponse(dependency.licenseUrl, { signal, redirect: "error", headers: { Accept: "text/plain" } }, fetchImpl);
    const licenseSize = Number(licenseResponse.headers?.get?.("content-length") || 0);
    if (licenseSize > 100 * 1024)
      throw new Error("The font license exceeds the safety limit.");
    const licenseText = await licenseResponse.text();
    if (!licenseText || licenseText.length > 100 * 1024)
      throw new Error("The font license could not be verified.");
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
    for (let i = 0;i < bytes.length; i += 1) {
      hash ^= bytes[i];
      hash = Math.imul(hash, 16777619);
    }
    return ("00000000" + (hash >>> 0).toString(16)).slice(-8);
  }

  // js/font-manager.js
  var _uxpRequire5 = (name) => {
    try {
      const nativeRequire = typeof globalThis !== "undefined" ? globalThis.require : null;
      if (typeof nativeRequire === "function")
        return nativeRequire(name);
      if (typeof window !== "undefined" && typeof window.require === "function")
        return window.require(name);
    } catch (_) {}
    return {};
  };
  var { app: app4 } = _uxpRequire5("photoshop");
  var { storage } = _uxpRequire5("uxp");
  function getFontInventory() {
    const installedFonts = new Set;
    const deviceFonts = [];
    const fontSnapshot = [];
    const seen = new Set;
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
          if (postScriptName)
            installedFonts.add(postScriptName);
          if (name)
            installedFonts.add(name);
          if (rawFamily)
            installedFonts.add(rawFamily);
          fontSnapshot.push({ family: rawFamily || name, name, postScriptName, style });
          if (!postScript || seen.has(postScript))
            continue;
          seen.add(postScript);
          deviceFonts.push({
            family: family || postScript,
            postScript,
            label: style ? `${family || postScript} — ${style}` : family || postScript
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
    if (!file)
      return null;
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
      if (typeof nativeRequire === "function")
        return nativeRequire(name);
      if (typeof window !== "undefined" && typeof window.require === "function")
        return window.require(name);
    } catch (_) {}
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
  Write-Host "Installed $($font.Name) for the current Windows user."
}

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
      generatedAt: new Date().toISOString(),
      fontCount: fonts.length,
      fonts
    };
  }
  async function pickTargetFolder() {
    if (!hasUxpStorage())
      throw new Error("UXP LocalFileSystem is unavailable.");
    return storage2.localFileSystem.getFolder();
  }
  async function createUniquePackageFolder(parent) {
    for (let suffix = 1;suffix <= 100; suffix += 1) {
      const name = suffix === 1 ? "TeksT_Font_Package" : "TeksT_Font_Package_" + suffix;
      if (typeof parent.getEntry === "function") {
        try {
          await parent.getEntry(name);
          continue;
        } catch (_) {}
      }
      try {
        return await parent.createFolder(name);
      } catch (createError) {
        if (typeof parent.getEntry !== "function")
          throw createError;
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
    if (!targetFolder)
      return { ok: false, error: "No target folder selected." };
    if (!hasUxpStorage())
      return { ok: false, error: "UXP LocalFileSystem is unavailable." };
    const fonts = (dependencies || []).filter(Boolean);
    if (!fonts.length)
      return { ok: false, error: "There are no downloaded fonts to export." };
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
    const licenseFiles = new Map;
    for (const dep of fonts) {
      try {
        const bytes = dep.downloadedBytes;
        if (!safeFontFilename(dep.filename))
          throw new Error("Unsafe font filename.");
        const validation = validateFontBytes(bytes, dep);
        if (!validation.valid)
          throw new Error(validation.error);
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
      for (const [filename, text] of licenseFiles)
        await writeFile(licensesDir, filename, text);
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

  // js/font-manager-ui.js
  function el(id) {
    return document.getElementById(id);
  }
  function show(id) {
    const node = el(id);
    if (node)
      node.classList.remove("hidden");
  }
  function hide(id) {
    const node = el(id);
    if (node)
      node.classList.add("hidden");
  }
  function openModal() {
    if (document.body)
      document.body.classList.add("font-manager-open");
    show("font-manager-modal");
  }
  function closeModal() {
    hide("font-manager-modal");
    if (document.body)
      document.body.classList.remove("font-manager-open");
  }
  function renderMissingList(missingDeps, downloadedPostScripts = new Set) {
    const container = el("font-manager-list");
    if (!container)
      return;
    container.innerHTML = "";
    if (!missingDeps || missingDeps.length === 0) {
      const empty = document.createElement("div");
      empty.className = "font-manager-empty";
      empty.textContent = "All required fonts are already installed.";
      container.appendChild(empty);
      return;
    }
    for (const dep of missingDeps) {
      const card = document.createElement("div");
      card.className = "font-card";
      card.setAttribute("data-font-family", dep.family);
      const name = document.createElement("div");
      name.className = "font-card-name";
      name.textContent = (dep.family || "").toUpperCase();
      const meta = document.createElement("div");
      meta.className = "font-card-meta";
      const cat = document.createElement("span");
      cat.className = "font-card-category";
      cat.textContent = dep.category || "Typography";
      const req = document.createElement("span");
      req.className = "font-card-required";
      req.textContent = "Required by: " + (dep.presets || []).join(", ");
      const license = document.createElement("span");
      license.className = "font-card-license";
      license.textContent = (dep.style || "Regular") + " (" + (dep.postScript || "") + ") · " + (dep.license || "License unavailable");
      meta.appendChild(cat);
      meta.appendChild(req);
      meta.appendChild(license);
      const isDownloaded = downloadedPostScripts.has(String(dep.postScript || "").toLowerCase());
      const status = document.createElement("div");
      status.className = "font-card-status is-missing";
      status.textContent = isDownloaded ? "Downloaded, not installed. Restart Photoshop after installing." : "Status: Missing" + (dep.bytes ? "  ·  " + formatSize(dep.bytes) : "");
      const actions = document.createElement("div");
      actions.className = "font-card-actions";
      const dl = document.createElement("button");
      dl.type = "button";
      dl.className = "font-card-download";
      dl.textContent = isDownloaded ? "Downloaded" : dep.downloadable ? "Download" : "Unavailable";
      dl.setAttribute("data-font-family", dep.family);
      dl.disabled = isDownloaded || !dep.downloadable;
      actions.appendChild(dl);
      card.appendChild(name);
      card.appendChild(meta);
      card.appendChild(status);
      card.appendChild(actions);
      container.appendChild(card);
    }
  }
  function formatSize(bytes) {
    if (!bytes || bytes <= 0)
      return "";
    if (bytes < 1024)
      return bytes + " B";
    if (bytes < 1024 * 1024)
      return Math.round(bytes / 1024) + " KB";
    return (bytes / (1024 * 1024)).toFixed(1) + " MB";
  }
  function showMissingState(missingDeps, downloadedPostScripts = new Set) {
    hide("font-manager-downloading");
    hide("font-manager-complete");
    hide("font-manager-check");
    show("font-manager-missing");
    renderMissingList(missingDeps, downloadedPostScripts);
    const title = el("font-manager-subtitle");
    if (title)
      title.textContent = "Missing preset fonts will keep each layer's current font when applied.";
  }
  function showDownloadingState() {
    hide("font-manager-missing");
    hide("font-manager-complete");
    hide("font-manager-check");
    show("font-manager-downloading");
  }
  function updateProgress(rows, done, total, currentProgress = 0) {
    const list = el("font-manager-progress-list");
    if (list) {
      list.innerHTML = "";
      for (const row of rows) {
        const div = document.createElement("div");
        div.className = "font-progress-row " + (row.status || "");
        const name = document.createElement("span");
        name.className = "font-progress-name";
        name.textContent = row.filename || row.family;
        const status = document.createElement("span");
        status.className = "font-progress-status";
        status.textContent = row.status === "done" ? "✓ Downloaded (not installed)" : row.status === "downloading" ? "Downloading" + (row.progressPct ? " " + row.progressPct + "%" : "") + "..." : row.status === "error" ? row.error || "Failed" : row.status === "cancelled" ? "Cancelled" : "Waiting...";
        div.appendChild(name);
        div.appendChild(status);
        list.appendChild(div);
      }
    }
    const label = el("font-manager-progress-label");
    if (label)
      label.textContent = "Downloading fonts...";
    const count = el("font-manager-progress-count");
    if (count)
      count.textContent = "Progress: " + done + "/" + total;
    const bar = el("font-manager-progress-bar");
    if (bar) {
      const pct = total > 0 ? Math.round((done + currentProgress) / total * 100) : 0;
      bar.style.width = pct + "%";
    }
    const pctLabel = el("font-manager-progress-pct");
    if (pctLabel) {
      const pct = total > 0 ? Math.round((done + currentProgress) / total * 100) : 0;
      pctLabel.textContent = pct + "%";
    }
  }
  function showCompleteState(message) {
    hide("font-manager-missing");
    hide("font-manager-downloading");
    hide("font-manager-check");
    show("font-manager-complete");
    const title = el("font-manager-subtitle");
    if (title)
      title.textContent = message || "Font files downloaded and verified.";
    const messageNode = el("font-manager-complete-message");
    if (messageNode)
      messageNode.textContent = message || "Font files downloaded and verified.";
    const sub = el("font-manager-complete-sub");
    if (sub)
      sub.textContent = "The files are not installed yet. Export the package, run its installer manually, restart Photoshop, then check again.";
  }
  function showCheckState(allInstalled, installed, stillMissing) {
    hide("font-manager-missing");
    hide("font-manager-downloading");
    hide("font-manager-complete");
    show("font-manager-check");
    const title = el("font-manager-subtitle");
    const body = el("font-manager-check-body");
    const list = el("font-manager-check-list");
    if (list) {
      list.innerHTML = "";
      for (const dep of installed || []) {
        const row = document.createElement("div");
        row.className = "font-check-row is-installed";
        row.textContent = (dep.family || "") + " (" + (dep.postScript || "") + ")  ✓ Installed";
        list.appendChild(row);
      }
      for (const dep of stillMissing || []) {
        const row = document.createElement("div");
        row.className = "font-check-row is-missing";
        row.textContent = (dep.family || "") + " (" + (dep.postScript || "") + ")  ✗ Missing";
        list.appendChild(row);
      }
    }
    if (allInstalled) {
      if (title)
        title.textContent = "All required fonts are installed!";
      if (body)
        body.textContent = "Photoshop detected every required preset face.";
    } else {
      if (title)
        title.textContent = "Some fonts are still missing.";
      if (body)
        body.textContent = "Install the downloaded files and restart Photoshop before checking again.";
    }
    const downloadButton = el("btn-font-download-missing");
    if (downloadButton) {
      if (allInstalled)
        downloadButton.classList.add("hidden");
      else
        downloadButton.classList.remove("hidden");
    }
  }
  function setCancelEnabled(enabled) {
    const btn = el("btn-font-cancel");
    if (btn)
      btn.disabled = !enabled;
  }

  // presets/comic.js
  var comic_default = [
    {
      id: "comic-boom-outline",
      name: "BOOM! Double Ink",
      category: "comic",
      sampleText: "BOOM!",
      description: "Fiery orange-red comic brush lettering with tight dark ink stroke and crisp white outer sticker outline.",
      typography: {
        fontFamily: "Permanent Marker",
        fontPostScript: "PermanentMarker-Regular",
        fontSize: 84,
        tracking: 15,
        leading: 82,
        horizontalScale: 102,
        verticalScale: 110,
        allCaps: true
      },
      warp: {
        style: "rise",
        mode: "native",
        bend: 22,
        horizontalDistortion: 10,
        verticalDistortion: 8,
        direction: "horizontal"
      },
      fill: {
        type: "gradient",
        gradientType: "linear",
        angle: -90,
        solidColor: "#FF5E1A",
        stops: [
          { position: 0, color: "#FF7B1C" },
          { position: 55, color: "#E63917" },
          { position: 100, color: "#B91C1C" }
        ]
      },
      stroke: {
        enabled: true,
        color: "#111113",
        width: 7,
        position: "outside",
        multiStroke: true,
        secondaryColor: "#FFFFFF",
        secondaryWidth: 13
      },
      shadow: {
        dropShadow: {
          enabled: true,
          color: "#000000",
          opacity: 95,
          angle: 135,
          distance: 8,
          blur: 2,
          spread: 70
        },
        innerShadow: { enabled: false, color: "#FFFFFF", opacity: 40, angle: -90, distance: 2, blur: 2 }
      },
      effects: {
        outerGlow: { enabled: true, color: "#DC2626", opacity: 55, size: 10 },
        innerGlow: { enabled: false, color: "#FFFFFF", opacity: 40, size: 4 },
        bevelEmboss: { enabled: false, depth: 100, size: 4, angle: 120 },
        satin: { enabled: false, color: "#000000", opacity: 25, distance: 6 }
      },
      fontAlternatives: ["Bangers", "Anton", "Luckiest Guy"]
    },
    {
      id: "comic-thud-violet",
      name: "THUD! Heavy Drop",
      category: "comic",
      sampleText: "THUD",
      description: "Webtoon-style tall condensed impact with violet-to-crimson gradient, crisp white border, and heavy bulge.",
      typography: {
        fontFamily: "Anton",
        fontPostScript: "Anton-Regular",
        fontSize: 88,
        tracking: 10,
        leading: 84,
        horizontalScale: 94,
        verticalScale: 122,
        allCaps: true
      },
      warp: {
        style: "bulge",
        mode: "native",
        bend: 38,
        horizontalDistortion: 0,
        verticalDistortion: 16,
        direction: "horizontal"
      },
      fill: {
        type: "gradient",
        gradientType: "linear",
        angle: -90,
        solidColor: "#4F46E5",
        stops: [
          { position: 0, color: "#4338CA" },
          { position: 50, color: "#7E22CE" },
          { position: 100, color: "#BE185D" }
        ]
      },
      stroke: {
        enabled: true,
        color: "#FFFFFF",
        width: 7,
        position: "outside",
        multiStroke: false,
        secondaryColor: "#1E1B4B",
        secondaryWidth: 12
      },
      shadow: {
        dropShadow: {
          enabled: true,
          color: "#09090B",
          opacity: 65,
          angle: 135,
          distance: 6,
          blur: 6,
          spread: 0
        },
        innerShadow: { enabled: false, color: "#FFFFFF", opacity: 40, angle: -90, distance: 2, blur: 2 }
      },
      effects: {
        outerGlow: { enabled: false, color: "#7E22CE", opacity: 40, size: 10 },
        innerGlow: { enabled: false, color: "#FFFFFF", opacity: 30, size: 4 },
        bevelEmboss: { enabled: false, depth: 100, size: 4, angle: 120 },
        satin: { enabled: false, color: "#000000", opacity: 25, distance: 6 }
      },
      fontAlternatives: ["Bangers", "Oswald", "Syne"]
    },
    {
      id: "comic-kaboom-impact",
      name: "KABOOM! Impact",
      category: "comic",
      sampleText: "KABOOM!",
      description: "High-contrast yellow-to-red explosive comic burst with heavy black outline and hard offset shadow.",
      typography: {
        fontFamily: "Bangers",
        fontPostScript: "Bangers-Regular",
        fontSize: 88,
        tracking: 40,
        leading: 84,
        horizontalScale: 108,
        verticalScale: 115,
        allCaps: true
      },
      warp: {
        style: "bulge",
        mode: "native",
        bend: 42,
        horizontalDistortion: 10,
        verticalDistortion: 18,
        direction: "horizontal"
      },
      fill: {
        type: "gradient",
        gradientType: "linear",
        angle: -90,
        solidColor: "#FFE600",
        stops: [
          { position: 0, color: "#FFF23B" },
          { position: 55, color: "#FF9800" },
          { position: 100, color: "#E51919" }
        ]
      },
      stroke: {
        enabled: true,
        color: "#0F0F12",
        width: 10,
        position: "outside",
        multiStroke: true,
        secondaryColor: "#FFFFFF",
        secondaryWidth: 16
      },
      shadow: {
        dropShadow: {
          enabled: true,
          color: "#000000",
          opacity: 100,
          angle: 135,
          distance: 12,
          blur: 0,
          spread: 100
        },
        innerShadow: { enabled: false, color: "#FFFFFF", opacity: 40, angle: -90, distance: 3, blur: 0 }
      },
      effects: {
        outerGlow: { enabled: false, color: "#FF9800", opacity: 65, size: 14 },
        innerGlow: { enabled: true, color: "#FFFFFF", opacity: 45, size: 4 },
        bevelEmboss: { enabled: false, depth: 120, size: 5, angle: 120 },
        satin: { enabled: false, color: "#FF4500", opacity: 35, distance: 8 }
      },
      fontAlternatives: ["Anton", "Permanent Marker", "Luckiest Guy"]
    },
    {
      id: "comic-zap-bolt",
      name: "ZAP! Electric Bolt",
      category: "comic",
      sampleText: "ZAP!!",
      description: "Sharp kinetic slant with electric cyan-white gradient and razor black-blue double outline.",
      typography: {
        fontFamily: "Black Ops One",
        fontPostScript: "BlackOpsOne-Regular",
        fontSize: 82,
        tracking: 25,
        leading: 80,
        horizontalScale: 100,
        verticalScale: 110,
        allCaps: true
      },
      warp: {
        style: "slant",
        mode: "custom",
        bend: 28,
        horizontalDistortion: 26,
        verticalDistortion: -12,
        direction: "horizontal"
      },
      fill: {
        type: "gradient",
        gradientType: "linear",
        angle: 110,
        solidColor: "#00E5FF",
        stops: [
          { position: 0, color: "#FFFFFF" },
          { position: 45, color: "#26E6FF" },
          { position: 100, color: "#0072FF" }
        ]
      },
      stroke: {
        enabled: true,
        color: "#091124",
        width: 8,
        position: "outside",
        multiStroke: true,
        secondaryColor: "#FFE600",
        secondaryWidth: 13
      },
      shadow: {
        dropShadow: {
          enabled: true,
          color: "#060B19",
          opacity: 95,
          angle: 145,
          distance: 10,
          blur: 2,
          spread: 80
        },
        innerShadow: { enabled: false, color: "#FFFFFF", opacity: 50, angle: 90, distance: 2, blur: 2 }
      },
      effects: {
        outerGlow: { enabled: true, color: "#38BDF8", opacity: 65, size: 16 },
        innerGlow: { enabled: false, color: "#FFFFFF", opacity: 40, size: 4 },
        bevelEmboss: { enabled: false, depth: 100, size: 4, angle: 120 },
        satin: { enabled: false, color: "#000000", opacity: 30, distance: 6 }
      },
      fontAlternatives: ["Bangers", "Russo One", "Chakra Petch"]
    },
    {
      id: "comic-whoosh-speed",
      name: "WHOOSH! Speed Rise",
      category: "comic",
      sampleText: "WHOOSH!",
      description: "Forward-rushing perspective rise for action panels and motion trails.",
      typography: {
        fontFamily: "Anton",
        fontPostScript: "Anton-Regular",
        fontSize: 74,
        tracking: 60,
        leading: 72,
        horizontalScale: 112,
        verticalScale: 96,
        allCaps: true
      },
      warp: {
        style: "rise",
        mode: "native",
        bend: 24,
        horizontalDistortion: 32,
        verticalDistortion: 0,
        direction: "horizontal"
      },
      fill: {
        type: "gradient",
        gradientType: "linear",
        angle: 0,
        solidColor: "#FFFFFF",
        stops: [
          { position: 0, color: "#FF3B30" },
          { position: 60, color: "#FF9500" },
          { position: 100, color: "#FFFFFF" }
        ]
      },
      stroke: {
        enabled: true,
        color: "#141418",
        width: 7,
        position: "outside",
        multiStroke: false,
        secondaryColor: "#FFFFFF",
        secondaryWidth: 11
      },
      shadow: {
        dropShadow: {
          enabled: true,
          color: "#141418",
          opacity: 90,
          angle: 170,
          distance: 14,
          blur: 0,
          spread: 100
        },
        innerShadow: { enabled: false, color: "#FFFFFF", opacity: 40, angle: 90, distance: 2, blur: 2 }
      },
      effects: {
        outerGlow: { enabled: false, color: "#FF9500", opacity: 50, size: 10 },
        innerGlow: { enabled: false, color: "#FFFFFF", opacity: 40, size: 4 },
        bevelEmboss: { enabled: false, depth: 100, size: 4, angle: 120 },
        satin: { enabled: false, color: "#000000", opacity: 25, distance: 6 }
      },
      fontAlternatives: ["Bangers", "Oswald", "Bebas Neue"]
    }
  ];

  // presets/manga.js
  var manga_default = [
    {
      id: "manga-heheh-smirk",
      name: "Heheh... Ink Smirk",
      category: "manga",
      sampleText: "Heheh...",
      description: "Tall condensed ink-black brush lettering with expressive arch bounce for mischievous webtoon/manga moments.",
      typography: {
        fontFamily: "Caveat",
        fontPostScript: "Caveat-Bold",
        fontSize: 88,
        tracking: -15,
        leading: 82,
        horizontalScale: 82,
        verticalScale: 128,
        allCaps: false
      },
      warp: {
        style: "arch",
        mode: "native",
        bend: 34,
        horizontalDistortion: 10,
        verticalDistortion: 12,
        direction: "horizontal"
      },
      fill: {
        type: "solid",
        gradientType: "linear",
        angle: -90,
        solidColor: "#0A0B24",
        stops: [
          { position: 0, color: "#1E1B4B" },
          { position: 100, color: "#09090B" }
        ]
      },
      stroke: {
        enabled: true,
        color: "#FFFFFF",
        width: 4,
        position: "outside",
        multiStroke: false,
        secondaryColor: "#0A0B24",
        secondaryWidth: 8
      },
      shadow: {
        dropShadow: { enabled: false, color: "#000000", opacity: 40, angle: 135, distance: 4, blur: 4, spread: 0 },
        innerShadow: { enabled: false, color: "#FFFFFF", opacity: 30, angle: 90, distance: 2, blur: 2 }
      },
      effects: {
        outerGlow: { enabled: false, color: "#000000", opacity: 30, size: 8 },
        innerGlow: { enabled: false, color: "#FFFFFF", opacity: 30, size: 4 },
        bevelEmboss: { enabled: false, depth: 100, size: 4, angle: 120 },
        satin: { enabled: false, color: "#000000", opacity: 25, distance: 6 }
      },
      fontAlternatives: ["Permanent Marker", "Reggae One", "Syne"]
    },
    {
      id: "manga-huh-question",
      name: "Huh~? Coral Rise",
      category: "manga",
      sampleText: "Huh~?",
      description: "Playful rising brush SFX with warm coral-to-slate vertical gradient and crisp white sticker stroke.",
      typography: {
        fontFamily: "Caveat",
        fontPostScript: "Caveat-Bold",
        fontSize: 86,
        tracking: -10,
        leading: 82,
        horizontalScale: 86,
        verticalScale: 124,
        allCaps: false
      },
      warp: {
        style: "rise",
        mode: "native",
        bend: 26,
        horizontalDistortion: 14,
        verticalDistortion: 8,
        direction: "horizontal"
      },
      fill: {
        type: "gradient",
        gradientType: "linear",
        angle: -90,
        solidColor: "#EA580C",
        stops: [
          { position: 0, color: "#F97316" },
          { position: 55, color: "#C26D6D" },
          { position: 100, color: "#7C7484" }
        ]
      },
      stroke: {
        enabled: true,
        color: "#FFFFFF",
        width: 6,
        position: "outside",
        multiStroke: false,
        secondaryColor: "#18181B",
        secondaryWidth: 10
      },
      shadow: {
        dropShadow: {
          enabled: true,
          color: "#000000",
          opacity: 35,
          angle: 135,
          distance: 4,
          blur: 6,
          spread: 0
        },
        innerShadow: { enabled: false, color: "#FFFFFF", opacity: 30, angle: 90, distance: 2, blur: 2 }
      },
      effects: {
        outerGlow: { enabled: false, color: "#F97316", opacity: 40, size: 8 },
        innerGlow: { enabled: false, color: "#FFFFFF", opacity: 30, size: 4 },
        bevelEmboss: { enabled: false, depth: 100, size: 4, angle: 120 },
        satin: { enabled: false, color: "#000000", opacity: 25, distance: 6 }
      },
      fontAlternatives: ["Permanent Marker", "Fredoka", "Bangers"]
    },
    {
      id: "manga-menacing-aura",
      name: "MENACING (ゴゴゴ)",
      category: "manga",
      sampleText: "ゴゴゴ!!",
      description: "Ominous deep violet ink gradient with stark white edge and heavy black manga drop aura.",
      typography: {
        fontFamily: "Reggae One",
        fontPostScript: "ReggaeOne-Regular",
        fontSize: 80,
        tracking: 50,
        leading: 84,
        horizontalScale: 100,
        verticalScale: 118,
        allCaps: false
      },
      warp: {
        style: "wedge",
        mode: "custom",
        bend: 22,
        horizontalDistortion: 18,
        verticalDistortion: -14,
        direction: "horizontal"
      },
      fill: {
        type: "gradient",
        gradientType: "linear",
        angle: -90,
        solidColor: "#7C3AED",
        stops: [
          { position: 0, color: "#C084FC" },
          { position: 48, color: "#6D28D9" },
          { position: 100, color: "#1E1B4B" }
        ]
      },
      stroke: {
        enabled: true,
        color: "#FFFFFF",
        width: 5,
        position: "outside",
        multiStroke: true,
        secondaryColor: "#09090B",
        secondaryWidth: 11
      },
      shadow: {
        dropShadow: {
          enabled: true,
          color: "#000000",
          opacity: 100,
          angle: 135,
          distance: 9,
          blur: 3,
          spread: 60
        },
        innerShadow: { enabled: true, color: "#000000", opacity: 45, angle: 90, distance: 3, blur: 2 }
      },
      effects: {
        outerGlow: { enabled: true, color: "#9333EA", opacity: 70, size: 18 },
        innerGlow: { enabled: false, color: "#FFFFFF", opacity: 30, size: 4 },
        bevelEmboss: { enabled: false, depth: 100, size: 4, angle: 120 },
        satin: { enabled: false, color: "#000000", opacity: 30, distance: 6 }
      },
      fontAlternatives: ["Dela Gothic One", "RocknRoll One", "Stick"]
    },
    {
      id: "manga-katana-slash",
      name: "SLASH! Katana",
      category: "manga",
      sampleText: "SLASH!!",
      description: "Razor-thin horizontal squeeze with crisp monochrome ink contrast and metallic glint.",
      typography: {
        fontFamily: "Syne",
        fontPostScript: "Syne-ExtraBold",
        fontSize: 78,
        tracking: 80,
        leading: 76,
        horizontalScale: 115,
        verticalScale: 92,
        allCaps: true
      },
      warp: {
        style: "squeeze",
        mode: "native",
        bend: -26,
        horizontalDistortion: 28,
        verticalDistortion: 0,
        direction: "horizontal"
      },
      fill: {
        type: "gradient",
        gradientType: "linear",
        angle: 15,
        solidColor: "#F4F4F5",
        stops: [
          { position: 0, color: "#FFFFFF" },
          { position: 50, color: "#D4D4D8" },
          { position: 100, color: "#52525B" }
        ]
      },
      stroke: {
        enabled: true,
        color: "#09090B",
        width: 7,
        position: "outside",
        multiStroke: true,
        secondaryColor: "#EF4444",
        secondaryWidth: 11
      },
      shadow: {
        dropShadow: {
          enabled: true,
          color: "#000000",
          opacity: 100,
          angle: 180,
          distance: 14,
          blur: 0,
          spread: 100
        },
        innerShadow: { enabled: false, color: "#FFFFFF", opacity: 40, angle: 90, distance: 2, blur: 2 }
      },
      effects: {
        outerGlow: { enabled: false, color: "#EF4444", opacity: 55, size: 12 },
        innerGlow: { enabled: true, color: "#FFFFFF", opacity: 50, size: 3 },
        bevelEmboss: { enabled: true, depth: 160, size: 3, angle: 120 },
        satin: { enabled: false, color: "#000000", opacity: 30, distance: 6 }
      },
      fontAlternatives: ["Anton", "Oswald", "Archivo Black"]
    }
  ];

  // presets/cartoon.js
  var cartoon_default = [
    {
      id: "cartoon-panic-wave",
      name: "Panic! Orange Rush",
      category: "cartoon",
      sampleText: "Panic",
      description: "Energetic orange-amber brush lettering with crisp white sticker stroke and frantic wave bounce.",
      typography: {
        fontFamily: "Caveat",
        fontPostScript: "Caveat-Bold",
        fontSize: 88,
        tracking: -10,
        leading: 84,
        horizontalScale: 88,
        verticalScale: 120,
        allCaps: false
      },
      warp: {
        style: "wave",
        mode: "native",
        bend: 28,
        horizontalDistortion: 12,
        verticalDistortion: 6,
        direction: "horizontal"
      },
      fill: {
        type: "gradient",
        gradientType: "linear",
        angle: -90,
        solidColor: "#FF6B00",
        stops: [
          { position: 0, color: "#FF5500" },
          { position: 55, color: "#FF8A00" },
          { position: 100, color: "#FDBA74" }
        ]
      },
      stroke: {
        enabled: true,
        color: "#FFFFFF",
        width: 6,
        position: "outside",
        multiStroke: false,
        secondaryColor: "#18181B",
        secondaryWidth: 10
      },
      shadow: {
        dropShadow: {
          enabled: true,
          color: "#000000",
          opacity: 35,
          angle: 135,
          distance: 4,
          blur: 6,
          spread: 0
        },
        innerShadow: { enabled: false, color: "#FFFFFF", opacity: 40, angle: 90, distance: 2, blur: 2 }
      },
      effects: {
        outerGlow: { enabled: false, color: "#FF8A00", opacity: 40, size: 10 },
        innerGlow: { enabled: false, color: "#FFFFFF", opacity: 30, size: 4 },
        bevelEmboss: { enabled: false, depth: 100, size: 4, angle: 120 },
        satin: { enabled: false, color: "#000000", opacity: 20, distance: 6 }
      },
      fontAlternatives: ["Permanent Marker", "Fredoka", "Bangers"]
    },
    {
      id: "cartoon-chomp-bite",
      name: "Chomp! Terracotta Arch",
      category: "cartoon",
      sampleText: "Chomp",
      description: "Tall playful handwritten bite SFX with terracotta-to-mauve gradient and soft arc curve.",
      typography: {
        fontFamily: "Caveat",
        fontPostScript: "Caveat-Bold",
        fontSize: 88,
        tracking: -12,
        leading: 84,
        horizontalScale: 84,
        verticalScale: 126,
        allCaps: false
      },
      warp: {
        style: "arc",
        mode: "native",
        bend: 24,
        horizontalDistortion: 6,
        verticalDistortion: 10,
        direction: "horizontal"
      },
      fill: {
        type: "gradient",
        gradientType: "linear",
        angle: -90,
        solidColor: "#EA6A47",
        stops: [
          { position: 0, color: "#F97316" },
          { position: 55, color: "#C97C74" },
          { position: 100, color: "#8E8494" }
        ]
      },
      stroke: {
        enabled: true,
        color: "#FFFFFF",
        width: 5,
        position: "outside",
        multiStroke: false,
        secondaryColor: "#27272A",
        secondaryWidth: 9
      },
      shadow: {
        dropShadow: {
          enabled: false,
          color: "#000000",
          opacity: 40,
          angle: 135,
          distance: 4,
          blur: 6,
          spread: 0
        },
        innerShadow: { enabled: false, color: "#FFFFFF", opacity: 40, angle: 90, distance: 2, blur: 2 }
      },
      effects: {
        outerGlow: { enabled: false, color: "#F97316", opacity: 40, size: 10 },
        innerGlow: { enabled: false, color: "#FFFFFF", opacity: 30, size: 4 },
        bevelEmboss: { enabled: false, depth: 100, size: 4, angle: 120 },
        satin: { enabled: false, color: "#000000", opacity: 20, distance: 6 }
      },
      fontAlternatives: ["Permanent Marker", "Fredoka", "Rubik Bubbles"]
    },
    {
      id: "cartoon-boing-elastic",
      name: "BOING! Elastic Pop",
      category: "cartoon",
      sampleText: "BOING!",
      description: "Playful inflated bubble lettering with glossy sky-blue gradient and crisp dark outline.",
      typography: {
        fontFamily: "Rubik Bubbles",
        fontPostScript: "RubikBubbles-Regular",
        fontSize: 82,
        tracking: 25,
        leading: 84,
        horizontalScale: 106,
        verticalScale: 104,
        allCaps: true
      },
      warp: {
        style: "inflate",
        mode: "native",
        bend: 36,
        horizontalDistortion: 0,
        verticalDistortion: 10,
        direction: "horizontal"
      },
      fill: {
        type: "gradient",
        gradientType: "linear",
        angle: -90,
        solidColor: "#38BDF8",
        stops: [
          { position: 0, color: "#BAE6FD" },
          { position: 50, color: "#38BDF8" },
          { position: 100, color: "#0284C7" }
        ]
      },
      stroke: {
        enabled: true,
        color: "#0C4A6E",
        width: 8,
        position: "outside",
        multiStroke: true,
        secondaryColor: "#FFFFFF",
        secondaryWidth: 13
      },
      shadow: {
        dropShadow: {
          enabled: true,
          color: "#082F49",
          opacity: 95,
          angle: 135,
          distance: 10,
          blur: 0,
          spread: 100
        },
        innerShadow: { enabled: true, color: "#FFFFFF", opacity: 65, angle: -90, distance: 4, blur: 3 }
      },
      effects: {
        outerGlow: { enabled: false, color: "#38BDF8", opacity: 50, size: 12 },
        innerGlow: { enabled: true, color: "#FFFFFF", opacity: 45, size: 5 },
        bevelEmboss: { enabled: true, depth: 140, size: 6, angle: 120 },
        satin: { enabled: false, color: "#000000", opacity: 20, distance: 6 }
      },
      fontAlternatives: ["Fredoka", "Luckiest Guy", "Modak"]
    },
    {
      id: "cartoon-splat-slime",
      name: "SPLAT! Gooey Slime",
      category: "cartoon",
      sampleText: "SPLAT!",
      description: "Acid-lime cartoon drip aesthetic with wavy warp and glossy highlight bevel.",
      typography: {
        fontFamily: "Creepster",
        fontPostScript: "Creepster-Regular",
        fontSize: 84,
        tracking: 35,
        leading: 82,
        horizontalScale: 105,
        verticalScale: 108,
        allCaps: true
      },
      warp: {
        style: "flag",
        mode: "native",
        bend: 26,
        horizontalDistortion: 8,
        verticalDistortion: -8,
        direction: "horizontal"
      },
      fill: {
        type: "gradient",
        gradientType: "linear",
        angle: -90,
        solidColor: "#84CC16",
        stops: [
          { position: 0, color: "#D9F99D" },
          { position: 45, color: "#84CC16" },
          { position: 100, color: "#3F6212" }
        ]
      },
      stroke: {
        enabled: true,
        color: "#1A2E05",
        width: 7,
        position: "outside",
        multiStroke: false,
        secondaryColor: "#FFFFFF",
        secondaryWidth: 11
      },
      shadow: {
        dropShadow: {
          enabled: true,
          color: "#1A2E05",
          opacity: 100,
          angle: 135,
          distance: 9,
          blur: 1,
          spread: 90
        },
        innerShadow: { enabled: true, color: "#ECFCCB", opacity: 55, angle: -90, distance: 3, blur: 2 }
      },
      effects: {
        outerGlow: { enabled: true, color: "#A3E635", opacity: 45, size: 14 },
        innerGlow: { enabled: false, color: "#FFFFFF", opacity: 40, size: 4 },
        bevelEmboss: { enabled: true, depth: 180, size: 5, angle: 115 },
        satin: { enabled: false, color: "#000000", opacity: 20, distance: 6 }
      },
      fontAlternatives: ["Rubik Bubbles", "Permanent Marker", "Bangers"]
    }
  ];

  // presets/typography.js
  var typography_default = [
    {
      id: "typo-chrome-sunset",
      name: "Chrome Sunset 84",
      category: "typography",
      sampleText: "RETRO 84",
      description: "High-gloss metallic horizon gradient with crisp bevel and subtle retro arch.",
      typography: {
        fontFamily: "Righteous",
        fontPostScript: "Righteous-Regular",
        fontSize: 76,
        tracking: 55,
        leading: 78,
        horizontalScale: 106,
        verticalScale: 100,
        allCaps: true
      },
      warp: {
        style: "arcUpper",
        mode: "native",
        bend: 14,
        horizontalDistortion: 0,
        verticalDistortion: 0,
        direction: "horizontal"
      },
      fill: {
        type: "gradient",
        gradientType: "linear",
        angle: -90,
        solidColor: "#FDE047",
        stops: [
          { position: 0, color: "#FFFFFF" },
          { position: 46, color: "#38BDF8" },
          { position: 50, color: "#1E1B4B" },
          { position: 74, color: "#F43F5E" },
          { position: 100, color: "#FACC15" }
        ]
      },
      stroke: {
        enabled: true,
        color: "#F8FAFC",
        width: 3,
        position: "outside",
        multiStroke: false,
        secondaryColor: "#0F172A",
        secondaryWidth: 6
      },
      shadow: {
        dropShadow: {
          enabled: true,
          color: "#090D16",
          opacity: 85,
          angle: 125,
          distance: 10,
          blur: 10,
          spread: 20
        },
        innerShadow: { enabled: false, color: "#FFFFFF", opacity: 40, angle: 90, distance: 2, blur: 2 }
      },
      effects: {
        outerGlow: { enabled: true, color: "#F43F5E", opacity: 45, size: 16 },
        innerGlow: { enabled: false, color: "#FFFFFF", opacity: 40, size: 4 },
        bevelEmboss: { enabled: true, depth: 180, size: 4, angle: 120 },
        satin: { enabled: true, color: "#1E293B", opacity: 25, distance: 8 }
      },
      fontAlternatives: ["Syne", "Russo One", "Orbitron"]
    },
    {
      id: "typo-brush-signature",
      name: "Brush Ink Signature",
      category: "typography",
      sampleText: "Signature",
      description: "Organic handwritten brush lettering with subtle paper-ink lift and warm coral accent.",
      typography: {
        fontFamily: "Caveat",
        fontPostScript: "Caveat-Bold",
        fontSize: 88,
        tracking: 10,
        leading: 84,
        horizontalScale: 102,
        verticalScale: 100,
        allCaps: false
      },
      warp: {
        style: "none",
        mode: "native",
        bend: 0,
        horizontalDistortion: 0,
        verticalDistortion: 0,
        direction: "horizontal"
      },
      fill: {
        type: "gradient",
        gradientType: "linear",
        angle: -25,
        solidColor: "#F97316",
        stops: [
          { position: 0, color: "#FDBA74" },
          { position: 55, color: "#F97316" },
          { position: 100, color: "#EA580C" }
        ]
      },
      stroke: {
        enabled: true,
        color: "#18181B",
        width: 3,
        position: "outside",
        multiStroke: false,
        secondaryColor: "#FFFFFF",
        secondaryWidth: 6
      },
      shadow: {
        dropShadow: {
          enabled: true,
          color: "#000000",
          opacity: 55,
          angle: 135,
          distance: 6,
          blur: 8,
          spread: 0
        },
        innerShadow: { enabled: false, color: "#FFFFFF", opacity: 30, angle: 90, distance: 2, blur: 2 }
      },
      effects: {
        outerGlow: { enabled: false, color: "#F97316", opacity: 30, size: 8 },
        innerGlow: { enabled: false, color: "#FFFFFF", opacity: 30, size: 3 },
        bevelEmboss: { enabled: false, depth: 80, size: 3, angle: 120 },
        satin: { enabled: false, color: "#000000", opacity: 20, distance: 5 }
      },
      fontAlternatives: ["Permanent Marker", "Pacifico", "Satisfy"]
    },
    {
      id: "typo-editorial-gold",
      name: "Editorial Serif Gold",
      category: "typography",
      sampleText: "ATELIER",
      description: "Refined luxury display title with brushed champagne-gold gradient and sculpted bevel.",
      typography: {
        fontFamily: "Playfair Display",
        fontPostScript: "PlayfairDisplay-Bold",
        fontSize: 72,
        tracking: 110,
        leading: 76,
        horizontalScale: 100,
        verticalScale: 100,
        allCaps: true
      },
      warp: {
        style: "none",
        mode: "native",
        bend: 0,
        horizontalDistortion: 0,
        verticalDistortion: 0,
        direction: "horizontal"
      },
      fill: {
        type: "gradient",
        gradientType: "linear",
        angle: -65,
        solidColor: "#EAB308",
        stops: [
          { position: 0, color: "#FEF08A" },
          { position: 45, color: "#D4AF37" },
          { position: 100, color: "#854D0E" }
        ]
      },
      stroke: {
        enabled: false,
        color: "#1C1917",
        width: 2,
        position: "outside",
        multiStroke: false,
        secondaryColor: "#FFFFFF",
        secondaryWidth: 5
      },
      shadow: {
        dropShadow: {
          enabled: true,
          color: "#000000",
          opacity: 75,
          angle: 135,
          distance: 8,
          blur: 14,
          spread: 0
        },
        innerShadow: { enabled: true, color: "#FEF9C3", opacity: 40, angle: -90, distance: 2, blur: 2 }
      },
      effects: {
        outerGlow: { enabled: false, color: "#FDE047", opacity: 30, size: 10 },
        innerGlow: { enabled: false, color: "#FFFFFF", opacity: 30, size: 4 },
        bevelEmboss: { enabled: true, depth: 130, size: 3, angle: 125 },
        satin: { enabled: true, color: "#713F12", opacity: 25, distance: 6 }
      },
      fontAlternatives: ["Cormorant Garamond", "Cinzel", "Bodoni Moda"]
    }
  ];

  // js/storage.js
  var STORAGE_KEYS = {
    CUSTOM_PRESETS: "tekst.customPresets.v1",
    PRESET_OVERRIDES: "tekst.presetOverrides.v1",
    DELETED_IDS: "tekst.deletedPresetIds.v1",
    FAVORITES: "tekst.favorites.v1",
    RECENTS: "tekst.recents.v1",
    PREFS: "tekst.prefs.v1",
    CUSTOM_FOLDERS: "tekst.customFolders.v1",
    HIDDEN_FOLDERS: "tekst.hiddenFolders.v1"
  };
  var memoryStore = {};
  function readRaw(key) {
    try {
      if (typeof window !== "undefined" && window.localStorage) {
        const value = window.localStorage.getItem(key);
        if (value !== null && value !== undefined)
          return value;
      }
    } catch (_) {}
    return Object.prototype.hasOwnProperty.call(memoryStore, key) ? memoryStore[key] : null;
  }
  function writeRaw(key, value) {
    memoryStore[key] = value;
    try {
      if (typeof window !== "undefined" && window.localStorage) {
        window.localStorage.setItem(key, value);
      }
    } catch (_) {}
  }
  function safeParse(raw, fallback) {
    if (!raw)
      return fallback;
    try {
      return JSON.parse(raw);
    } catch (_) {
      return fallback;
    }
  }
  function loadCustomPresets() {
    return safeParse(readRaw(STORAGE_KEYS.CUSTOM_PRESETS), []);
  }
  function saveCustomPresets(presets) {
    writeRaw(STORAGE_KEYS.CUSTOM_PRESETS, JSON.stringify(presets));
  }
  function loadPresetOverrides() {
    return safeParse(readRaw(STORAGE_KEYS.PRESET_OVERRIDES), {});
  }
  function savePresetOverrides(overrides) {
    writeRaw(STORAGE_KEYS.PRESET_OVERRIDES, JSON.stringify(overrides));
  }
  function loadDeletedPresetIds() {
    return safeParse(readRaw(STORAGE_KEYS.DELETED_IDS), []);
  }
  function saveDeletedPresetIds(ids) {
    writeRaw(STORAGE_KEYS.DELETED_IDS, JSON.stringify(ids));
  }
  function loadFavorites() {
    return safeParse(readRaw(STORAGE_KEYS.FAVORITES), []);
  }
  function saveFavorites(favoriteIds) {
    writeRaw(STORAGE_KEYS.FAVORITES, JSON.stringify(favoriteIds));
  }
  function loadRecents() {
    return safeParse(readRaw(STORAGE_KEYS.RECENTS), []);
  }
  function pushRecentPreset(presetId) {
    const current = loadRecents().filter((id) => id !== presetId);
    const next = [presetId, ...current].slice(0, 12);
    writeRaw(STORAGE_KEYS.RECENTS, JSON.stringify(next));
    return next;
  }
  function loadPrefs() {
    return safeParse(readRaw(STORAGE_KEYS.PREFS), {
      lastPresetId: "comic-boom-outline"
    });
  }
  function savePrefs(prefs) {
    writeRaw(STORAGE_KEYS.PREFS, JSON.stringify(prefs));
  }
  function loadCustomFolders() {
    return safeParse(readRaw(STORAGE_KEYS.CUSTOM_FOLDERS), []);
  }
  function saveCustomFolders(folders) {
    writeRaw(STORAGE_KEYS.CUSTOM_FOLDERS, JSON.stringify(folders));
  }
  function loadHiddenFolders() {
    return safeParse(readRaw(STORAGE_KEYS.HIDDEN_FOLDERS), []);
  }
  function saveHiddenFolders(ids) {
    writeRaw(STORAGE_KEYS.HIDDEN_FOLDERS, JSON.stringify(ids));
  }

  // js/preset-manager.js
  var __clone2 = (v) => {
    try {
      return JSON.parse(JSON.stringify(v));
    } catch (_) {
      return v;
    }
  };
  function validatePresetSchema(preset) {
    if (!preset || typeof preset !== "object") {
      throw new Error("Preset must be a JSON object.");
    }
    if (!preset.id || !preset.name || !preset.category) {
      throw new Error("Preset is missing required fields (id, name, category).");
    }
    if (!preset.typography || !preset.warp || !preset.fill) {
      throw new Error(`Preset "${preset.name}" is missing typography, warp, or fill configuration.`);
    }
    return true;
  }
  async function loadBuiltInPresets() {
    const loaded = [];
    const modules = [comic_default, manga_default, cartoon_default, typography_default];
    for (const mod of modules) {
      const list = mod && mod.default ? mod.default : mod;
      for (const item of list) {
        validatePresetSchema(item);
        loaded.push({ ...item, isCustom: false });
      }
    }
    return loaded;
  }
  function getAllPresets(builtInPresets) {
    const overrides = loadPresetOverrides();
    const deletedSet = new Set(loadDeletedPresetIds());
    const mergedBuiltIn = builtInPresets.filter((p) => !deletedSet.has(p.id)).map((p) => overrides[p.id] ? { ...overrides[p.id], isCustom: false } : p);
    const custom = loadCustomPresets().filter((p) => !deletedSet.has(p.id)).map((item) => ({ ...item, isCustom: true }));
    return [...mergedBuiltIn, ...custom];
  }
  function filterAndSortPresets(presets, { query = "", category = "all", sort = "default" }) {
    const favorites = new Set(loadFavorites());
    const recents = loadRecents();
    const q = query.trim().toLowerCase();
    const filtered = presets.filter((preset) => {
      const catMatch = category === "all" || preset.category === category;
      if (!catMatch)
        return false;
      if (!q)
        return true;
      return preset.name.toLowerCase().includes(q) || (preset.sampleText || "").toLowerCase().includes(q) || (preset.description || "").toLowerCase().includes(q) || (preset.typography?.fontFamily || "").toLowerCase().includes(q);
    });
    if (sort === "name") {
      return [...filtered].sort((a, b) => a.name.localeCompare(b.name));
    }
    if (sort === "favorites") {
      return [...filtered].sort((a, b) => Number(favorites.has(b.id)) - Number(favorites.has(a.id)));
    }
    if (sort === "recent") {
      return [...filtered].sort((a, b) => {
        const ia = recents.indexOf(a.id);
        const ib = recents.indexOf(b.id);
        if (ia === -1 && ib === -1)
          return 0;
        if (ia === -1)
          return 1;
        if (ib === -1)
          return -1;
        return ia - ib;
      });
    }
    return filtered;
  }
  function toggleFavoritePreset(presetId) {
    const current = new Set(loadFavorites());
    if (current.has(presetId)) {
      current.delete(presetId);
    } else {
      current.add(presetId);
    }
    const next = Array.from(current);
    saveFavorites(next);
    return next;
  }
  function markPresetUsed(presetId) {
    return pushRecentPreset(presetId);
  }
  function updateExistingPreset(presetConfig) {
    validatePresetSchema(presetConfig);
    const customList = loadCustomPresets();
    const customIdx = customList.findIndex((p) => p.id === presetConfig.id);
    if (customIdx >= 0) {
      customList[customIdx] = { ...__clone2(presetConfig), isCustom: true };
      saveCustomPresets(customList);
      return customList[customIdx];
    }
    const overrides = loadPresetOverrides();
    overrides[presetConfig.id] = { ...__clone2(presetConfig), isCustom: false };
    savePresetOverrides(overrides);
    return overrides[presetConfig.id];
  }
  function applyImportedPresetChanges(changes, builtInPresets) {
    const customList = loadCustomPresets();
    const overrides = loadPresetOverrides();
    const deletedIds = new Set(loadDeletedPresetIds());
    const builtInIds = new Set((builtInPresets || []).map((preset) => preset.id));
    const changedIds = new Set;
    const nextCustom = __clone2(customList);
    const nextOverrides = __clone2(overrides);
    for (const change of changes) {
      const preset = change && change.preset;
      validatePresetSchema(preset);
      if (changedIds.has(preset.id)) {
        throw new Error(`Preset identity "${preset.id}" appears more than once in the import.`);
      }
      changedIds.add(preset.id);
      const customIndex = nextCustom.findIndex((item) => item.id === preset.id);
      const hasOverride = Object.prototype.hasOwnProperty.call(nextOverrides, preset.id);
      const isExisting = customIndex >= 0 || builtInIds.has(preset.id) || hasOverride;
      if (isExisting && !change.replace) {
        throw new Error(`Preset identity "${preset.id}" already exists.`);
      }
      if (customIndex >= 0) {
        nextCustom[customIndex] = { ...__clone2(preset), isCustom: true };
      } else if (builtInIds.has(preset.id)) {
        nextOverrides[preset.id] = { ...__clone2(preset), isCustom: false };
      } else {
        nextCustom.unshift({ ...__clone2(preset), isCustom: true });
      }
      deletedIds.delete(preset.id);
    }
    saveCustomPresets(nextCustom);
    savePresetOverrides(nextOverrides);
    saveDeletedPresetIds(Array.from(deletedIds));
    return Array.from(changedIds);
  }
  function saveNewPreset(name, category, activeConfig) {
    const cleanName = String(name || "").trim();
    if (!cleanName) {
      throw new Error("Please enter a preset name.");
    }
    const id = `custom-${Date.now()}`;
    const newPreset = {
      ...__clone2(activeConfig),
      id,
      name: cleanName,
      category: category || activeConfig.category || "comic",
      createdAt: activeConfig.createdAt || new Date().toISOString(),
      isCustom: true
    };
    validatePresetSchema(newPreset);
    const existing = loadCustomPresets();
    saveCustomPresets([newPreset, ...existing]);
    return newPreset;
  }
  function deletePresetById(presetId) {
    const nextCustom = loadCustomPresets().filter((p) => p.id !== presetId);
    saveCustomPresets(nextCustom);
    const deleted = new Set(loadDeletedPresetIds());
    deleted.add(presetId);
    saveDeletedPresetIds(Array.from(deleted));
  }

  // js/preset-sharing.js
  var PRESET_SHARE_FORMAT = "tekSt-preset-share";
  var PRESET_SHARE_FORMAT_VERSION = 1;
  var PRESET_SHARE_PLUGIN_VERSION = "1.0.0";
  var MAX_PRESET_SHARE_BYTES = 5 * 1024 * 1024;
  var MAX_SHARED_PRESETS = 200;
  var FORBIDDEN_KEYS = new Set(["__proto__", "prototype", "constructor"]);
  var ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/;
  var CATEGORY_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;
  function isRecord(value) {
    return Boolean(value && typeof value === "object" && !Array.isArray(value));
  }
  function safeString(value, fallback) {
    return typeof value === "string" && value.trim() ? value.trim() : fallback;
  }
  function getPresetShareByteSize(text) {
    let bytes = 0;
    for (let index = 0;index < text.length; index += 1) {
      const code = text.charCodeAt(index);
      if (code <= 127) {
        bytes += 1;
      } else if (code <= 2047) {
        bytes += 2;
      } else if (code >= 55296 && code <= 56319 && index + 1 < text.length) {
        const next = text.charCodeAt(index + 1);
        if (next >= 56320 && next <= 57343) {
          bytes += 4;
          index += 1;
        } else {
          bytes += 3;
        }
      } else {
        bytes += 3;
      }
      if (bytes > MAX_PRESET_SHARE_BYTES)
        return bytes;
    }
    return bytes;
  }
  function assertSafeJsonTree(root) {
    const stack = [{ value: root, depth: 0 }];
    let nodeCount = 0;
    while (stack.length) {
      const current = stack.pop();
      nodeCount += 1;
      if (nodeCount > 1e5)
        throw new Error("Preset file contains too much data.");
      if (current.depth > 40)
        throw new Error("Preset file nesting is too deep.");
      const value = current.value;
      if (typeof value === "number" && !Number.isFinite(value)) {
        throw new Error("Preset file contains an invalid number.");
      }
      if (typeof value === "string" && value.length > 500000) {
        throw new Error("Preset file contains an oversized text value.");
      }
      if (Array.isArray(value)) {
        if (value.length > 1e4)
          throw new Error("Preset file contains an oversized list.");
        for (let index = 0;index < value.length; index += 1) {
          stack.push({ value: value[index], depth: current.depth + 1 });
        }
      } else if (isRecord(value)) {
        const keys = Object.keys(value);
        if (keys.length > 1e4)
          throw new Error("Preset file contains too many properties.");
        for (const key of keys) {
          if (FORBIDDEN_KEYS.has(key))
            throw new Error("Preset file contains an unsafe property.");
          if (key.length > 128)
            throw new Error("Preset file contains an oversized property name.");
          stack.push({ value: value[key], depth: current.depth + 1 });
        }
      }
    }
  }
  function validatePortablePreset(preset, index) {
    if (!isRecord(preset))
      throw new Error(`Preset ${index + 1} is not a JSON object.`);
    if (typeof preset.id !== "string" || !ID_PATTERN.test(preset.id)) {
      throw new Error(`Preset ${index + 1} has an invalid identity.`);
    }
    if (typeof preset.name !== "string" || !preset.name.trim() || preset.name.length > 200) {
      throw new Error(`Preset ${index + 1} has an invalid name.`);
    }
    if (typeof preset.category !== "string" || !CATEGORY_PATTERN.test(preset.category) || preset.category === "favorites") {
      throw new Error(`Preset "${preset.name}" has an invalid folder identifier.`);
    }
    for (const key of ["typography", "warp", "fill"]) {
      if (!isRecord(preset[key])) {
        throw new Error(`Preset "${preset.name}" is missing valid ${key} configuration.`);
      }
    }
  }
  function compareVersions(left, right) {
    const parse = (version) => {
      if (typeof version !== "string" || !/^\d+(?:\.\d+){0,3}$/.test(version))
        return null;
      return version.split(".").map((part) => Number(part));
    };
    const a = parse(left);
    const b = parse(right);
    if (!a || !b)
      return null;
    for (let index = 0;index < Math.max(a.length, b.length); index += 1) {
      const av = a[index] || 0;
      const bv = b[index] || 0;
      if (av !== bv)
        return av > bv ? 1 : -1;
    }
    return 0;
  }
  function buildPresetSharePackage(presets, options = {}) {
    if (!Array.isArray(presets) || presets.length === 0) {
      throw new Error("Select at least one preset to export.");
    }
    if (presets.length > MAX_SHARED_PRESETS) {
      throw new Error(`A share file can contain at most ${MAX_SHARED_PRESETS} presets.`);
    }
    const exportedAt = options.exportedAt || new Date().toISOString();
    const pluginVersion = options.pluginVersion || PRESET_SHARE_PLUGIN_VERSION;
    const defaultAuthor = safeString(options.author, "TeksT User");
    const ids = new Set;
    const entries = presets.map((preset, index) => {
      validatePortablePreset(preset, index);
      if (ids.has(preset.id))
        throw new Error(`Preset identity "${preset.id}" appears more than once.`);
      ids.add(preset.id);
      const copy = JSON.parse(JSON.stringify(preset));
      delete copy.isCustom;
      assertSafeJsonTree(copy);
      const previous = isRecord(copy.tekStSharing) ? copy.tekStSharing : {};
      const storedCreatedAt = previous.createdAt || copy.createdAt;
      const hasRecordedCreationDate = Boolean(storedCreatedAt && storedCreatedAt !== "Date not recorded");
      return {
        preset: copy,
        metadata: {
          author: safeString(previous.author || copy.author, defaultAuthor),
          version: safeString(previous.version || copy.version, pluginVersion),
          createdAt: safeString(hasRecordedCreationDate ? storedCreatedAt : "", exportedAt),
          createdAtEstimated: !hasRecordedCreationDate || previous.createdAtEstimated === true,
          exportedAt
        }
      };
    });
    return {
      format: PRESET_SHARE_FORMAT,
      formatVersion: PRESET_SHARE_FORMAT_VERSION,
      pluginVersion,
      exportedAt,
      presets: entries
    };
  }
  function parsePresetShareFile(raw) {
    if (typeof raw !== "string" || raw.length === 0) {
      throw new Error("The selected preset file is empty.");
    }
    if (getPresetShareByteSize(raw) > MAX_PRESET_SHARE_BYTES) {
      throw new Error("Preset file exceeds the 5 MB import limit.");
    }
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (_) {
      throw new Error("This file is not valid JSON.");
    }
    assertSafeJsonTree(parsed);
    let records;
    let formatVersion = 0;
    let pluginVersion = "";
    let exportedAt = "";
    let isLegacy = false;
    if (Array.isArray(parsed)) {
      records = parsed.map((preset) => ({ preset, metadata: {} }));
      isLegacy = true;
    } else if (isRecord(parsed) && parsed.format === PRESET_SHARE_FORMAT) {
      if (!Number.isInteger(parsed.formatVersion) || parsed.formatVersion < 1) {
        throw new Error("The preset sharing format version is invalid.");
      }
      if (!Array.isArray(parsed.presets))
        throw new Error("The preset file has no preset list.");
      formatVersion = parsed.formatVersion;
      pluginVersion = typeof parsed.pluginVersion === "string" ? parsed.pluginVersion : "";
      exportedAt = typeof parsed.exportedAt === "string" ? parsed.exportedAt : "";
      records = parsed.presets.map((entry) => {
        if (!isRecord(entry) || !isRecord(entry.preset)) {
          throw new Error("The preset file contains a malformed entry.");
        }
        return {
          preset: entry.preset,
          metadata: isRecord(entry.metadata) ? entry.metadata : {}
        };
      });
    } else if (isRecord(parsed) && typeof parsed.id === "string") {
      records = [{ preset: parsed, metadata: {} }];
      isLegacy = true;
    } else {
      throw new Error("This is not a TeksT preset or preset sharing file.");
    }
    if (records.length === 0)
      throw new Error("No presets were found in this file.");
    if (records.length > MAX_SHARED_PRESETS) {
      throw new Error(`A share file can contain at most ${MAX_SHARED_PRESETS} presets.`);
    }
    const ids = new Set;
    records.forEach((record, index) => {
      validatePortablePreset(record.preset, index);
      if (ids.has(record.preset.id)) {
        throw new Error(`The file contains duplicate preset identity "${record.preset.id}".`);
      }
      ids.add(record.preset.id);
      const meta = record.metadata;
      const hasCreatedAt = typeof meta.createdAt === "string" && Boolean(meta.createdAt.trim());
      record.metadata = {
        author: safeString(meta.author, "Unknown author"),
        version: safeString(meta.version, pluginVersion || "Legacy"),
        createdAt: safeString(meta.createdAt, exportedAt || "Date not recorded"),
        createdAtEstimated: meta.createdAtEstimated === true || !hasCreatedAt,
        exportedAt: safeString(meta.exportedAt, exportedAt || "Date not recorded")
      };
    });
    const versionComparison = pluginVersion ? compareVersions(pluginVersion, PRESET_SHARE_PLUGIN_VERSION) : null;
    return {
      records,
      formatVersion,
      pluginVersion,
      exportedAt,
      isLegacy,
      isNewerFormat: formatVersion > PRESET_SHARE_FORMAT_VERSION,
      isNewerPlugin: versionComparison === 1,
      hasUnrecognizedVersion: Boolean(pluginVersion && versionComparison === null)
    };
  }
  function createImportResolution(preset, resolution, name, usedIds) {
    if (resolution === "skip")
      return null;
    if (resolution !== "replace" && resolution !== "rename" && resolution !== "keep-both") {
      throw new Error("Choose a valid duplicate handling option.");
    }
    if (resolution === "rename" && (!String(name || "").trim() || String(name).trim().length > 200)) {
      throw new Error("Enter a new preset name (up to 200 characters).");
    }
    const copy = JSON.parse(JSON.stringify(preset));
    if (resolution === "replace")
      return copy;
    if (resolution === "rename")
      copy.name = String(name).trim();
    const occupied = usedIds instanceof Set ? usedIds : new Set(usedIds || []);
    let newId = "";
    for (let attempt = 0;attempt < 20; attempt += 1) {
      newId = `import-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}-${attempt}`;
      if (!occupied.has(newId))
        break;
      newId = "";
    }
    if (!newId)
      throw new Error("Could not generate a unique preset identity.");
    copy.id = newId;
    return copy;
  }

  // js/preview-engine.js
  function isUxpRuntime() {
    try {
      return typeof globalThis !== "undefined" && typeof globalThis.require === "function" || typeof window !== "undefined" && typeof window.require === "function";
    } catch (_) {
      return false;
    }
  }
  function clamp(value, min, max) {
    const n = Number(value);
    if (!Number.isFinite(n))
      return min;
    return Math.max(min, Math.min(max, n));
  }
  function midStopColor(stops, fallback) {
    if (!Array.isArray(stops) || stops.length === 0)
      return fallback;
    return stops[Math.floor(stops.length / 2)]?.color || stops[0].color || fallback;
  }
  function safeFamily(family) {
    return String(family || "Impact").replace(/["']/g, "").trim() || "Impact";
  }
  function clearContainer(containerEl) {
    try {
      containerEl.innerHTML = "";
    } catch (_) {}
  }
  function splitLines(text) {
    return String(text == null ? "" : text).split(/\r\n|\r|\n/);
  }
  function warpOffsetsForChars(chars, warp, fontSize) {
    const n = chars.length;
    const style = warp?.style || "none";
    const bend = clamp(warp?.bend ?? 0, -100, 100);
    const hDist = clamp(warp?.horizontalDistortion ?? 0, -100, 100);
    const vDist = clamp(warp?.verticalDistortion ?? 0, -100, 100);
    const k = Math.max(0.4, Math.min(2, fontSize / 72));
    const offsets = [];
    for (let index = 0;index < n; index += 1) {
      const t = n <= 1 ? 0.5 : index / (n - 1);
      const centered = t * 2 - 1;
      let dx = 0;
      let dy = 0;
      switch (style) {
        case "rise":
          dy = -bend * 0.5 * k * t;
          break;
        case "arc":
        case "arch":
        case "arcUpper":
        case "shellUpper":
          dy = -Math.sin(t * Math.PI) * bend * 0.5 * k;
          break;
        case "arcLower":
        case "shellLower":
          dy = Math.sin(t * Math.PI) * bend * 0.5 * k;
          break;
        case "wave":
        case "flag":
          dy = Math.sin(t * Math.PI * 2) * bend * 0.32 * k;
          break;
        case "bulge":
        case "inflate":
          dy = -Math.sin(t * Math.PI) * Math.abs(bend) * 0.45 * k;
          dx = centered * hDist * 0.18 * k;
          break;
        case "fisheye":
          dy = Math.cos(t * Math.PI) * Math.abs(bend) * 0.28 * k;
          break;
        case "squeeze":
          dx = centered * Math.abs(bend) * 0.35 * k;
          break;
        case "twist":
          dy = centered * centered * bend * 0.38 * k;
          break;
        case "fish":
          dx = centered * bend * 0.22 * k;
          break;
        case "slant":
          dx = t * bend * 0.5 * k;
          break;
        case "wedge":
          dx = centered * bend * 0.22 * k;
          break;
        default:
          break;
      }
      dy += centered * vDist * 0.22 * k;
      offsets.push({ dx, dy });
    }
    return offsets;
  }
  function makeWarpedLine(entry, color, fontSize, fontFamily, trackingPx, offsets, textStyle) {
    const lineEl = document.createElement("div");
    lineEl.style.display = "block";
    lineEl.style.whiteSpace = "pre";
    lineEl.style.lineHeight = String(textStyle.lineHeight);
    lineEl.style.letterSpacing = `${trackingPx.toFixed(2)}px`;
    lineEl.style.color = color;
    lineEl.style.textAlign = textStyle.alignment;
    lineEl.style.transformOrigin = "center center";
    lineEl.style.transform = `scale(${textStyle.horizontalScale / 100}, ${textStyle.verticalScale / 100})`;
    if (textStyle.textDecoration)
      lineEl.style.textDecorationLine = textStyle.textDecoration;
    const chars = entry.chars;
    if (chars.length === 0) {
      const spacer = document.createElement("span");
      spacer.textContent = " ";
      spacer.style.display = "inline-block";
      spacer.style.fontSize = `${fontSize * textStyle.fontScale}px`;
      spacer.style.fontWeight = textStyle.fontWeight;
      spacer.style.fontStyle = textStyle.fontStyle;
      lineEl.appendChild(spacer);
      return lineEl;
    }
    for (let index = 0;index < chars.length; index += 1) {
      const char = chars[index];
      const span = document.createElement("span");
      span.textContent = char === " " ? " " : char;
      span.style.display = "inline-block";
      span.style.fontFamily = `'${fontFamily}', Impact, 'Arial Black', sans-serif`;
      span.style.fontSize = `${fontSize * textStyle.fontScale}px`;
      span.style.fontWeight = textStyle.fontWeight;
      span.style.fontStyle = textStyle.fontStyle;
      span.style.fontVariant = textStyle.fontVariant;
      span.style.lineHeight = String(textStyle.lineHeight);
      const offset = offsets[index] || { dx: 0, dy: 0 };
      if (offset.dx || offset.dy) {
        span.style.position = "relative";
        span.style.left = `${offset.dx.toFixed(1)}px`;
        span.style.top = `${offset.dy.toFixed(1)}px`;
      }
      lineEl.appendChild(span);
    }
    return lineEl;
  }
  function makePlainLine(entry, color, fontSize, fontFamily, trackingPx, textStyle) {
    const lineEl = document.createElement("div");
    lineEl.style.display = "block";
    lineEl.style.whiteSpace = "pre";
    lineEl.style.lineHeight = String(textStyle.lineHeight);
    lineEl.style.letterSpacing = `${trackingPx.toFixed(2)}px`;
    lineEl.style.color = color;
    lineEl.style.fontFamily = `'${fontFamily}', Impact, 'Arial Black', sans-serif`;
    lineEl.style.fontSize = `${fontSize * textStyle.fontScale}px`;
    lineEl.style.fontWeight = textStyle.fontWeight;
    lineEl.style.fontStyle = textStyle.fontStyle;
    lineEl.style.fontVariant = textStyle.fontVariant;
    lineEl.style.textAlign = textStyle.alignment;
    lineEl.style.transformOrigin = "center center";
    lineEl.style.transform = `scale(${textStyle.horizontalScale / 100}, ${textStyle.verticalScale / 100})`;
    if (textStyle.textDecoration)
      lineEl.style.textDecorationLine = textStyle.textDecoration;
    if (entry.line.length === 0) {
      lineEl.textContent = " ";
    } else {
      lineEl.textContent = entry.line;
    }
    return lineEl;
  }
  function getPreviewTextStyle(config, fontSize, renderSize) {
    const typography = config?.typography || {};
    const postScript = String(typography.fontPostScript || "");
    const styleSeparator = postScript.lastIndexOf("-");
    const faceStyle = styleSeparator > 0 ? postScript.slice(styleSeparator + 1) : "";
    let fontWeight = 400;
    if (/black|heavy|ultra/i.test(faceStyle))
      fontWeight = 900;
    else if (/extra.?bold/i.test(faceStyle))
      fontWeight = 800;
    else if (/semi.?bold|demi/i.test(faceStyle))
      fontWeight = 600;
    else if (/bold/i.test(faceStyle))
      fontWeight = 700;
    else if (/medium/i.test(faceStyle))
      fontWeight = 500;
    else if (/light/i.test(faceStyle))
      fontWeight = 300;
    const nativeItalic = /italic|oblique/i.test(faceStyle);
    const leading = Number(typography.leading);
    const sourceSize = Number(typography.fontSize) || fontSize;
    let lineHeight = 1.2;
    if (Number.isFinite(leading) && leading > 0 && sourceSize > 0 && typography.useAutoLeading !== true) {
      const ratio = leading / sourceSize;
      lineHeight = typography.useAutoLeading === false ? ratio : Math.max(1, ratio);
    }
    const alignmentValue = String(typography.previewAlignment || "center").toLowerCase();
    const alignment = alignmentValue.indexOf("left") >= 0 ? "left" : alignmentValue.indexOf("right") >= 0 ? "right" : "center";
    const baseline = String(typography.baseline || "NORMAL").toUpperCase();
    const baselineScale = baseline === "SUPERSCRIPT" || baseline === "SUBSCRIPT" ? 0.65 : 1;
    const baselineOffset = baseline === "SUPERSCRIPT" ? -renderSize * 0.25 : baseline === "SUBSCRIPT" ? renderSize * 0.15 : 0;
    const decorations = [];
    if (typography.underline && String(typography.underline).toUpperCase() !== "NONE") {
      decorations.push("underline");
    }
    if (typography.strikeThrough && String(typography.strikeThrough).toUpperCase() !== "STRIKEOFF") {
      decorations.push("line-through");
    }
    return {
      fontWeight: String(Math.max(fontWeight, typography.fauxBold ? 700 : 0)),
      fontStyle: typography.fauxItalic || nativeItalic ? "italic" : "normal",
      fontVariant: typography.capitalization === "SMALLCAPS" ? "small-caps" : "normal",
      fontScale: baselineScale,
      lineHeight: Number.isFinite(lineHeight) && lineHeight > 0 ? lineHeight : 1.2,
      alignment,
      textDecoration: decorations.join(" "),
      horizontalScale: Number(typography.horizontalScale) || 100,
      verticalScale: Number(typography.verticalScale) || 100,
      baselineShift: baselineOffset + (Number(typography.baselineShift) || 0) * renderSize / Math.max(1, sourceSize)
    };
  }
  var DEFAULT_PREVIEW_TEXT_STYLE = {
    fontWeight: "400",
    fontStyle: "normal",
    fontVariant: "normal",
    fontScale: 1,
    lineHeight: 1.2,
    alignment: "center",
    textDecoration: "",
    horizontalScale: 100,
    verticalScale: 100,
    baselineShift: 0
  };
  function makeTextBlock(entries, color, fontSize, fontFamily, trackingPx, offsetsPerLine, useWarp, textStyle = DEFAULT_PREVIEW_TEXT_STYLE) {
    const block = document.createElement("div");
    block.style.display = "inline-block";
    block.style.textAlign = textStyle.alignment;
    block.style.whiteSpace = "pre-wrap";
    block.style.lineHeight = String(textStyle.lineHeight);
    block.style.color = color;
    for (let i = 0;i < entries.length; i += 1) {
      const entry = entries[i];
      const offsets = useWarp ? offsetsPerLine[i] || [] : null;
      const lineEl = offsets ? makeWarpedLine(entry, color, fontSize, fontFamily, trackingPx, offsets, textStyle) : makePlainLine(entry, color, fontSize, fontFamily, trackingPx, textStyle);
      block.appendChild(lineEl);
    }
    if (entries.length === 0) {
      const spacer = document.createElement("div");
      spacer.textContent = " ";
      spacer.style.lineHeight = String(textStyle.lineHeight);
      block.appendChild(spacer);
    }
    return block;
  }
  function renderPreviewInternal(containerEl, config, sampleTextOverride, fontSize, quality) {
    const uxp = isUxpRuntime();
    const interactive = quality === "interactive";
    const rawText = sampleTextOverride != null ? sampleTextOverride : config && config.sampleText || "TeksT";
    const capitalization = config?.typography?.capitalization;
    const useAllCaps = capitalization !== undefined ? capitalization === "ALLCAPS" : config?.typography?.allCaps === true;
    const text = useAllCaps ? String(rawText).toUpperCase() : String(rawText);
    const fontFamily = safeFamily(config?.typography?.fontFamily);
    const tracking = Number(config?.typography?.tracking) || 0;
    const fill = config?.fill || {};
    const stops = Array.isArray(fill.stops) ? fill.stops : [];
    const hasGradient = fill.type === "gradient" && stops.length >= 2;
    const fillColor = hasGradient ? midStopColor(stops, fill.solidColor || "#FFE600") : fill.solidColor || "#FFE600";
    const stroke = config?.stroke || {};
    const drop = config?.shadow?.dropShadow || {};
    const glow = config?.effects?.outerGlow || {};
    const compact = fontSize <= 24;
    const lines = splitLines(text);
    const entries = new Array(lines.length);
    let totalChars = 0;
    let maxLineLen = 1;
    for (let i = 0;i < lines.length; i += 1) {
      const chars = Array.from(lines[i]);
      entries[i] = { line: lines[i], chars };
      totalChars += chars.length;
      if (chars.length > maxLineLen)
        maxLineLen = chars.length;
    }
    const lineCount = Math.max(1, entries.length);
    let scale = 1;
    if (lineCount > 3)
      scale *= Math.max(0.7, 3 / lineCount);
    if (maxLineLen > 18)
      scale *= Math.max(0.7, 18 / maxLineLen);
    if (totalChars > 80)
      scale *= Math.max(0.65, 80 / totalChars);
    const renderSize = Math.max(10, Math.round(fontSize * scale));
    const scaled = scale < 0.985;
    const trackingPx = tracking / 1000 * renderSize;
    const textStyle = getPreviewTextStyle(config, fontSize, renderSize);
    const useWarp = !compact && totalChars <= (interactive ? 40 : 120);
    const offsetsPerLine = useWarp ? entries.map((entry) => warpOffsetsForChars(entry.chars, config?.warp, renderSize)) : null;
    const stage = document.createElement("div");
    stage.style.position = "relative";
    stage.style.display = "inline-block";
    stage.style.textAlign = textStyle.alignment;
    if (textStyle.baselineShift)
      stage.style.top = `${-textStyle.baselineShift.toFixed(1)}px`;
    const layers = [];
    if (drop.enabled) {
      const rad = Number(drop.angle ?? 135) * Math.PI / 180;
      const dist = clamp(Number(drop.distance ?? 8) * (compact ? 0.3 : 0.5), 1, compact ? 5 : 10);
      layers.push({
        color: drop.color || "#000000",
        dx: Math.cos(rad) * dist,
        dy: Math.sin(rad) * dist,
        opacity: clamp(Number(drop.opacity ?? 90) / 100, 0.25, 1)
      });
    }
    if (!compact && glow.enabled) {
      const glowSize = clamp(Number(glow.size ?? 8) * 0.4, 2, 7);
      const glowColor = glow.color || "#38BDF8";
      const alpha = clamp(Number(glow.opacity ?? 55) / 100 * 0.7, 0.15, 0.7);
      [[-glowSize, 0], [glowSize, 0], [0, -glowSize], [0, glowSize]].forEach(([dx, dy]) => {
        layers.push({ color: glowColor, dx, dy, opacity: alpha });
      });
    }
    const strokeWidth = stroke.enabled ? clamp(Number(stroke.width || 6) * (compact ? 0.35 : 0.45), 1, compact ? 4 : 6) : 0;
    const secondaryWidth = !compact && stroke.enabled && stroke.multiStroke ? clamp(Math.max(strokeWidth + 2, Number(stroke.secondaryWidth || 12) * 0.45), 2, 9) : 0;
    const addRing = (width, color) => {
      if (width <= 0)
        return;
      const d = Math.max(1, width);
      const points = compact ? [[-d, 0], [d, 0], [0, -d], [0, d]] : [
        [-d, 0],
        [d, 0],
        [0, -d],
        [0, d],
        [-d * 0.72, -d * 0.72],
        [d * 0.72, -d * 0.72],
        [-d * 0.72, d * 0.72],
        [d * 0.72, d * 0.72]
      ];
      points.forEach(([dx, dy]) => layers.push({ color, dx, dy, opacity: 1 }));
    };
    addRing(secondaryWidth, stroke.secondaryColor || "#FFFFFF");
    addRing(strokeWidth, stroke.color || "#000000");
    layers.forEach((layer) => {
      const block = makeTextBlock(entries, layer.color, renderSize, fontFamily, trackingPx, offsetsPerLine, useWarp, textStyle);
      block.style.position = "absolute";
      block.style.left = `${layer.dx.toFixed(1)}px`;
      block.style.top = `${layer.dy.toFixed(1)}px`;
      block.style.opacity = String(layer.opacity);
      stage.appendChild(block);
    });
    const main = makeTextBlock(entries, fillColor, renderSize, fontFamily, trackingPx, offsetsPerLine, useWarp, textStyle);
    main.style.position = "relative";
    if (hasGradient && !uxp) {
      try {
        const stopsCss = stops.map((stop) => `${stop.color} ${Number(stop.position) || 0}%`).join(", ");
        main.style.backgroundImage = `linear-gradient(${Number(fill.angle ?? -90) + 180}deg, ${stopsCss})`;
        main.style.webkitBackgroundClip = "text";
        main.style.backgroundClip = "text";
        main.style.color = "transparent";
      } catch (_) {}
    }
    stage.appendChild(main);
    clearContainer(containerEl);
    containerEl.appendChild(stage);
    if (scaled) {
      const note = document.createElement("div");
      note.textContent = "Auto-scaled to fit preview";
      note.style.fontSize = "9px";
      note.style.opacity = "0.6";
      note.style.marginTop = "4px";
      note.style.textAlign = "center";
      containerEl.appendChild(note);
    }
    return stage;
  }
  var renderCache = new WeakMap;
  function previewCacheKey(config, text, fontSize, uxp, warpVariant) {
    try {
      return fontSize + "|" + (uxp ? "u" : "b") + "|" + (warpVariant || "full") + "|" + text + "|" + JSON.stringify([
        config.typography,
        config.fill,
        config.stroke,
        config.shadow,
        config.effects,
        config.warp
      ]);
    } catch (_) {
      return "";
    }
  }
  function renderLivePreview(containerEl, config, sampleTextOverride, fontSize = 44, options = {}) {
    if (!containerEl || !config)
      return;
    const quality = options && options.quality === "interactive" ? "interactive" : "full";
    const text = sampleTextOverride != null ? sampleTextOverride : config && config.sampleText || "TeksT";
    let key = "";
    const warpVariant = quality === "interactive" && fontSize > 24 && Array.from(text).length > 40 ? "interactive" : "full";
    try {
      key = previewCacheKey(config, text, fontSize, isUxpRuntime(), warpVariant);
    } catch (_) {
      key = "";
    }
    const cached = key ? renderCache.get(containerEl) : null;
    if (cached && cached.key === key && cached.stage && cached.stage.parentNode === containerEl) {
      perfCount("previewCacheHit");
      return;
    }
    perfCount(quality === "interactive" ? "previewRenderInteractive" : "previewRender");
    const endRender = perfMeasure("previewRender");
    try {
      const stage = renderPreviewInternal(containerEl, config, sampleTextOverride, fontSize, quality);
      if (key && stage)
        renderCache.set(containerEl, { key, stage });
    } catch (err) {
      console.error("TeksT preview render fallback:", err);
      renderCache.delete(containerEl);
      try {
        containerEl.innerHTML = "";
        const fallback = document.createElement("div");
        fallback.style.whiteSpace = "pre-wrap";
        fallback.style.textAlign = "center";
        fallback.style.color = config.fill && config.fill.solidColor || "#FFE600";
        fallback.style.fontSize = `${Math.max(14, Math.min(Number(fontSize) || 28, 40))}px`;
        fallback.style.fontWeight = "700";
        fallback.style.lineHeight = "1.05";
        fallback.style.display = "inline-block";
        fallback.textContent = sampleTextOverride || config.sampleText || "TeksT";
        containerEl.appendChild(fallback);
      } catch (_) {}
    } finally {
      endRender();
    }
  }
  function getPreviewWarpLabel(warp) {
    const info = getWarpModeInfo(warp?.style || "none");
    const prefix = info.mode === "custom" ? "Custom Warp" : "Native Warp";
    return `${prefix}: ${warp?.style || "none"}`;
  }

  // js/preset-metadata.js
  var _uxpRequire7 = (name) => {
    try {
      const nativeRequire = typeof globalThis !== "undefined" ? globalThis.require : null;
      if (typeof nativeRequire === "function")
        return nativeRequire(name);
      if (typeof window !== "undefined" && typeof window.require === "function")
        return window.require(name);
    } catch (_) {}
    return {};
  };
  var { action: action4, core: core2, app: app5 } = _uxpRequire7("photoshop");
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
  function makeXmpPacket(jsonStr) {
    const b64 = toBase64(jsonStr);
    return `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>
` + `<x:xmpmeta xmlns:x="adobe:ns:meta/">
` + ` <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
` + '  <rdf:Description rdf:about="" xmlns:tekst="' + NS_URI + `">
` + "   <tekst:meta>" + MARKER + b64 + `</tekst:meta>
` + `  </rdf:Description>
` + ` </rdf:RDF>
` + `</x:xmpmeta>
` + '<?xpacket end="w"?>';
  }
  async function writeLayerMeta(layer, meta) {
    if (!layer)
      return false;
    let id = null;
    try {
      id = layer.id;
    } catch (_) {
      id = null;
    }
    if (id == null)
      return false;
    const payload = { plugin: "TeksT", managed: true, ...meta };
    const jsonStr = JSON.stringify(payload);
    const xmp = makeXmpPacket(jsonStr);
    try {
      await action4.batchPlay([
        {
          _obj: "set",
          _target: [
            { _ref: "property", _property: "XMPMetadataAsUTF8" },
            { _ref: "layer", _id: id }
          ],
          to: { _obj: "layer", XMPMetadataAsUTF8: xmp },
          _options: { dialogOptions: "dontDisplay" }
        }
      ], {});
      return true;
    } catch (err) {
      try {
        await core2.executeAsModal(async () => {
          await action4.batchPlay([
            {
              _obj: "set",
              _target: [
                { _ref: "property", _property: "XMPMetadataAsUTF8" },
                { _ref: "layer", _id: id }
              ],
              to: { _obj: "layer", XMPMetadataAsUTF8: xmp },
              _options: { dialogOptions: "dontDisplay" }
            }
          ], {});
        }, { commandName: "TeksT: save preset metadata" });
        return true;
      } catch (_) {
        return false;
      }
    }
  }
  function findLayerById(doc, targetId) {
    if (!doc || targetId == null)
      return null;
    const walk = (layers) => {
      if (!Array.isArray(layers))
        return null;
      for (const layer of layers) {
        try {
          if (layer && layer.id === targetId)
            return layer;
        } catch (_) {}
        try {
          if (layer && layer.layers) {
            const found = walk(layer.layers);
            if (found)
              return found;
          }
        } catch (_) {}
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
    if (!layer)
      return false;
    try {
      try {
        await layer.delete();
      } catch (_) {}
      return true;
    } catch (_) {
      try {
        await core2.executeAsModal(async () => {
          try {
            await layer.delete();
          } catch (_) {}
        }, { commandName: "TeksT: remove managed layer" });
        return true;
      } catch (__) {
        return false;
      }
    }
  }
  function buildMeta({ preset, layer, groupId, managedLayers }) {
    const now = new Date().toISOString();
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

  // js/icons.js
  var GLYPHS = {
    sync: "↻",
    edit: "✎",
    content_copy: "❐",
    content_paste: "❐",
    add: "+",
    folder_add: "+",
    arrow_back: "←",
    colorize: "◉",
    download: "↓",
    search: "⌕",
    star: "★",
    expand_more: "▾",
    chevron_right: "▸",
    folder: "\uD83D\uDCC1",
    folder_favorite: "\uD83D\uDCC2",
    more_vert: "⋮"
  };
  function createIcon(name, className = "") {
    const span = document.createElement("span");
    span.setAttribute("class", className ? `icon-glyph ${className}` : "icon-glyph");
    span.setAttribute("aria-hidden", "true");
    span.textContent = GLYPHS[name] || "•";
    return span;
  }
  function hydrateIcons(root) {
    const scope = root || document;
    const slots = scope.querySelectorAll("[data-icon]");
    for (const slot of slots) {
      try {
        if (!slot.dataset || !slot.dataset.icon)
          continue;
        slot.innerHTML = "";
        slot.appendChild(createIcon(slot.dataset.icon, slot.dataset.iconClass || ""));
      } catch (_) {}
    }
  }

  // js/panel-scroll.js
  var FRAME_STEP = 36;
  var MAX_PENDING = 360;
  var WATCHDOG_MS = 32;
  var FRAME_FALLBACK_MS = 16;
  var METRICS_TTL_MS = 750;
  var WHEEL_OPTIONS = { passive: false };
  function installPanelScroll(container) {
    if (!container || container._tekstScrollInstalled)
      return null;
    try {
      if (typeof window !== "undefined" && window.TEKST_NATIVE_SCROLL === true)
        return null;
    } catch (_) {}
    container._tekstScrollInstalled = true;
    let target = 0;
    let current = 0;
    let active = false;
    let maxTop = -1;
    let measuredAt = 0;
    let frame = null;
    let rafUsable = null;
    function maxScroll(force) {
      const now = Date.now();
      if (!force && maxTop >= 0 && now - measuredAt < METRICS_TTL_MS)
        return maxTop;
      measuredAt = now;
      try {
        maxTop = Math.max(0, container.scrollHeight - container.clientHeight);
      } catch (_) {
        maxTop = 0;
      }
      return maxTop;
    }
    function invalidate() {
      maxTop = -1;
    }
    function reset(nextTop) {
      cancelFrame();
      active = false;
      maxTop = -1;
      try {
        if (typeof nextTop === "number")
          container.scrollTop = nextTop;
        current = container.scrollTop;
      } catch (_) {
        current = typeof nextTop === "number" ? nextTop : 0;
      }
      target = current;
    }
    function cancelFrame() {
      if (!frame)
        return;
      const handle = frame;
      frame = null;
      handle.cancelled = true;
      try {
        if (handle.timer !== null)
          clearTimeout(handle.timer);
      } catch (_) {}
      handle.timer = null;
      try {
        if (handle.rafId !== null)
          window.cancelAnimationFrame(handle.rafId);
      } catch (_) {}
      handle.rafId = null;
    }
    function schedule() {
      if (frame)
        return;
      const handle = { cancelled: false, rafId: null, timer: null };
      frame = handle;
      const run = () => {
        if (handle.cancelled)
          return;
        handle.cancelled = true;
        if (handle.timer !== null) {
          try {
            clearTimeout(handle.timer);
          } catch (_) {}
          handle.timer = null;
        }
        if (frame === handle)
          frame = null;
        tick();
      };
      try {
        if (rafUsable !== false && typeof window.requestAnimationFrame === "function") {
          handle.rafId = window.requestAnimationFrame(() => {
            rafUsable = true;
            run();
          });
        }
      } catch (_) {
        handle.rafId = null;
        rafUsable = false;
      }
      if (handle.rafId === null) {
        handle.timer = setTimeout(run, FRAME_FALLBACK_MS);
      } else if (rafUsable === null) {
        handle.timer = setTimeout(() => {
          if (handle.rafId !== null) {
            rafUsable = false;
            try {
              window.cancelAnimationFrame(handle.rafId);
            } catch (_) {}
            handle.rafId = null;
          }
          run();
        }, WATCHDOG_MS);
      }
    }
    function tick() {
      const remaining = target - current;
      if (Math.abs(remaining) <= 0.5) {
        current = target;
        active = false;
        return;
      }
      const step = remaining > FRAME_STEP ? FRAME_STEP : remaining < -FRAME_STEP ? -FRAME_STEP : remaining;
      current += step;
      try {
        container.scrollTop = current;
      } catch (_) {}
      schedule();
    }
    function onWheel(event) {
      if (!event || event.ctrlKey || event.metaKey || event.shiftKey)
        return;
      if (event.cancelable === false)
        return;
      try {
        const node = event.target;
        if (node && typeof node.closest === "function") {
          const nestedScroller = node.closest(".uxp-select-list, textarea, .font-manager-list, .font-manager-check-list");
          if (nestedScroller && nestedScroller !== container)
            return;
        }
      } catch (_) {}
      let delta = Number(event.deltaY);
      if (!Number.isFinite(delta) || delta === 0)
        return;
      if (event.deltaMode === 1)
        delta *= 16;
      else if (event.deltaMode === 2)
        delta *= container.clientHeight || 360;
      const max = maxScroll(false);
      if (max <= 0)
        return;
      if (!active && Math.abs(delta) <= FRAME_STEP)
        return;
      if (current > max)
        current = max;
      if (target > max)
        target = max;
      event.preventDefault();
      if (!active) {
        active = true;
        try {
          current = container.scrollTop;
        } catch (_) {
          current = 0;
        }
        target = current;
      }
      const amount = Math.max(-MAX_PENDING, Math.min(MAX_PENDING, delta));
      const low = Math.max(0, current - MAX_PENDING);
      const high = Math.min(max, current + MAX_PENDING);
      target = Math.max(low, Math.min(high, target + amount));
      schedule();
    }
    function destroy() {
      try {
        container.removeEventListener("wheel", onWheel, WHEEL_OPTIONS);
      } catch (_) {}
      cancelFrame();
      active = false;
      container._tekstScrollInstalled = false;
    }
    container.addEventListener("wheel", onWheel, WHEEL_OPTIONS);
    return { destroy, invalidate, reset };
  }

  // js/main.js
  var __clone3 = (v) => {
    try {
      return structuredClone(v);
    } catch (_) {
      return JSON.parse(JSON.stringify(v));
    }
  };
  function buildGroupNameForLayer(layerName, presetName) {
    try {
      return buildGroupName(layerName, presetName);
    } catch (_) {
      return (layerName || "Text") + " - " + (presetName || "TeksT");
    }
  }
  var FAVORITES_FOLDER_ID = "favorites";
  var FAVORITES_FOLDER = { id: FAVORITES_FOLDER_ID, label: "Favorit" };
  var FOLDER_DEFS = [
    { id: "comic", label: "Comic SFX" },
    { id: "manga", label: "Manga SFX" },
    { id: "cartoon", label: "Cartoon" },
    { id: "typography", label: "Typography" }
  ];
  function getFolderList() {
    const hidden = state.hiddenFolders || new Set;
    const all = [...FOLDER_DEFS, ...state.customFolders || []];
    return [FAVORITES_FOLDER, ...all.filter((folder) => !hidden.has(folder.id))];
  }
  var state = {
    builtInPresets: [],
    allPresets: [],
    activeConfig: null,
    activePresetId: null,
    viewMode: "library",
    copiedLayerStyle: null,
    query: "",
    fontQuery: "",
    openFolders: new Set([FAVORITES_FOLDER_ID, "comic"]),
    customFolders: [],
    hiddenFolders: new Set,
    menuFolderId: null,
    favoriteRenderToken: 0,
    editorSyncToken: 0,
    installedFonts: new Set,
    deviceFonts: [],
    deviceFontLookup: new Map,
    fontDependencies: [],
    fontCheckResult: null,
    fontCheckDone: false,
    fontDownloadCancel: false,
    fontDownloadController: null,
    fontDownloadBusy: false,
    fontDownloads: new Map,
    psContext: null,
    _layerMetaCache: null,
    isUxp: false,
    previewRefreshTimer: null,
    previewSettleTimer: null,
    previewCost: 0,
    sampleGrowHandle: null,
    fontSearchTimer: null,
    selectionUnsubscribe: null,
    fontOptionsKey: null,
    isApplying: false,
    statusRefreshTimer: null,
    lastStatusRefresh: 0,
    libraryRenderToken: 0,
    libraryRenderTimer: null,
    libraryDirty: false,
    pendingShareImport: null,
    pendingShareExport: null,
    shareExportBusy: false
  };
  var el2 = {};
  var HAS_RAF = (() => {
    try {
      return typeof window !== "undefined" && typeof window.requestAnimationFrame === "function";
    } catch (_) {
      return false;
    }
  })();
  var rafWorks = null;
  function nextFrame(callback) {
    const handle = { raf: false, id: null, fallback: null, done: false };
    const run = () => {
      if (handle.done)
        return;
      handle.done = true;
      if (handle.fallback) {
        try {
          clearTimeout(handle.fallback);
        } catch (_) {}
        handle.fallback = null;
      }
      callback();
    };
    if (HAS_RAF && rafWorks !== false) {
      handle.raf = true;
      try {
        handle.id = window.requestAnimationFrame(() => {
          rafWorks = true;
          run();
        });
      } catch (_) {
        handle.raf = false;
      }
    }
    if (handle.raf) {
      handle.fallback = setTimeout(() => {
        if (rafWorks === null)
          rafWorks = false;
        run();
      }, 32);
    } else {
      handle.id = setTimeout(run, 16);
    }
    return handle;
  }
  function cancelFrame(handle) {
    if (!handle || handle.done)
      return;
    handle.done = true;
    try {
      if (handle.raf && handle.id != null)
        window.cancelAnimationFrame(handle.id);
    } catch (_) {}
    try {
      if (!handle.raf && handle.id != null)
        clearTimeout(handle.id);
      if (handle.fallback != null)
        clearTimeout(handle.fallback);
    } catch (_) {}
  }
  function nowMs() {
    try {
      if (typeof performance !== "undefined" && typeof performance.now === "function")
        return performance.now();
    } catch (_) {}
    return Date.now();
  }
  function cacheElements() {
    el2.statusBar = document.getElementById("layer-status-bar");
    el2.statusDot = document.getElementById("status-dot");
    el2.statusLabel = document.getElementById("layer-status-label");
    el2.statusMeta = document.getElementById("layer-status-meta");
    el2.previewCanvas = document.getElementById("live-preview-canvas");
    el2.previewWarpLabel = document.getElementById("preview-warp-label");
    el2.previewFontLabel = document.getElementById("preview-font-label");
    el2.panelContent = document.querySelector(".panel-content");
    el2.activePresetName = document.getElementById("active-preset-name");
    el2.activePresetCategory = document.getElementById("active-preset-category");
    el2.btnEditActive = document.getElementById("btn-edit-active");
    el2.viewLibrary = document.getElementById("view-library");
    el2.viewEditor = document.getElementById("view-editor");
    el2.editorTitleLabel = document.getElementById("editor-title-label");
    el2.presetFolders = document.getElementById("preset-folders");
    el2.presetSearch = document.getElementById("preset-search");
    el2.toast = document.getElementById("toast-banner");
    el2.btnAddFolder = document.getElementById("btn-add-folder");
    el2.btnImportPresets = document.getElementById("btn-import-presets");
    el2.btnExportAllPresets = document.getElementById("btn-export-all-presets");
    el2.folderMenu = document.getElementById("folder-menu");
    el2.folderModal = document.getElementById("folder-create-row");
    el2.folderNameInput = document.getElementById("folder-name-input");
    el2.folderModalCreate = document.getElementById("btn-folder-create");
    el2.folderModalCancel = document.getElementById("btn-folder-cancel");
    el2.shareModal = document.getElementById("preset-sharing-modal");
    el2.shareModalTitle = document.getElementById("preset-sharing-title");
    el2.shareModalMessage = document.getElementById("preset-sharing-message");
    el2.shareImportList = document.getElementById("preset-sharing-list");
    el2.sharePreviewName = document.getElementById("preset-sharing-preview-name");
    el2.sharePreviewMeta = document.getElementById("preset-sharing-preview-meta");
    el2.sharePreviewCanvas = document.getElementById("preset-sharing-preview-canvas");
    el2.sharePreviewDetails = document.getElementById("preset-sharing-preview-details");
    el2.shareConflict = document.getElementById("preset-sharing-conflict");
    el2.shareConflictMessage = document.getElementById("preset-sharing-conflict-message");
    el2.shareRenameInput = document.getElementById("preset-sharing-rename");
    el2.shareExportOptions = document.getElementById("preset-sharing-export-options");
    el2.shareExportAuthor = document.getElementById("preset-sharing-export-author");
    el2.editName = document.getElementById("preset-edit-name");
    el2.editCategory = document.getElementById("preset-edit-category");
    el2.editSample = document.getElementById("preset-edit-sample");
    el2.warpStyle = document.getElementById("warp-style-select");
    el2.warpModeIndicator = document.getElementById("warp-mode-indicator");
    el2.warpCustomNotice = document.getElementById("warp-custom-notice");
    el2.warpStyleCaption = document.getElementById("warp-style-caption");
    el2.warpBend = document.getElementById("warp-bend");
    el2.warpBendVal = document.getElementById("warp-bend-val");
    el2.warpHdist = document.getElementById("warp-hdist");
    el2.warpHdistVal = document.getElementById("warp-hdist-val");
    el2.warpVdist = document.getElementById("warp-vdist");
    el2.warpVdistVal = document.getElementById("warp-vdist-val");
    el2.fontSize = document.getElementById("style-font-size");
    el2.fontSizeVal = document.getElementById("style-font-size-val");
    el2.tracking = document.getElementById("style-tracking");
    el2.trackingVal = document.getElementById("style-tracking-val");
    el2.hScale = document.getElementById("style-hscale");
    el2.hScaleVal = document.getElementById("style-hscale-val");
    el2.vScale = document.getElementById("style-vscale");
    el2.vScaleVal = document.getElementById("style-vscale-val");
    el2.leading = document.getElementById("style-leading");
    el2.leadingVal = document.getElementById("style-leading-val");
    el2.autoLeading = document.getElementById("style-auto-leading");
    el2.baselineShift = document.getElementById("style-baseline-shift");
    el2.baselineShiftVal = document.getElementById("style-baseline-shift-val");
    el2.autoKerning = document.getElementById("style-auto-kerning");
    el2.antiAlias = document.getElementById("style-antialias");
    el2.fauxBold = document.getElementById("style-faux-bold");
    el2.fauxItalic = document.getElementById("style-faux-italic");
    el2.underline = document.getElementById("style-underline");
    el2.strikeThrough = document.getElementById("style-strike-through");
    el2.ligatures = document.getElementById("style-ligatures");
    el2.capitalization = document.getElementById("style-capitalization");
    el2.baseline = document.getElementById("style-baseline");
    el2.fillSolidControls = document.getElementById("fill-solid-controls");
    el2.fillGradientControls = document.getElementById("fill-gradient-controls");
    el2.fillSolidColor = document.getElementById("fill-solid-color");
    el2.gradStop0 = document.getElementById("grad-stop-0");
    el2.gradStop1 = document.getElementById("grad-stop-1");
    el2.gradAngle = document.getElementById("grad-angle");
    el2.gradAngleVal = document.getElementById("grad-angle-val");
    el2.strokeEnabled = document.getElementById("stroke-enabled");
    el2.strokeColor = document.getElementById("stroke-color");
    el2.strokeWidth = document.getElementById("stroke-width");
    el2.strokeWidthVal = document.getElementById("stroke-width-val");
    el2.strokeMulti = document.getElementById("stroke-multi");
    el2.strokeMultiControls = document.getElementById("stroke-multi-controls");
    el2.strokeSecColor = document.getElementById("stroke-sec-color");
    el2.strokeSecWidth = document.getElementById("stroke-sec-width");
    el2.strokeSecWidthVal = document.getElementById("stroke-sec-width-val");
    el2.shadowEnabled = document.getElementById("shadow-enabled");
    el2.shadowColor = document.getElementById("shadow-color");
    el2.shadowDist = document.getElementById("shadow-dist");
    el2.shadowDistVal = document.getElementById("shadow-dist-val");
    el2.shadowBlur = document.getElementById("shadow-blur");
    el2.shadowBlurVal = document.getElementById("shadow-blur-val");
    el2.fxOuterGlow = document.getElementById("fx-outer-glow");
    el2.fxInnerGlow = document.getElementById("fx-inner-glow");
    el2.fxBevel = document.getElementById("fx-bevel");
    el2.fxSatin = document.getElementById("fx-satin");
    el2.fontStatusBanner = document.getElementById("font-status-banner");
    el2.fontStatusDot = document.getElementById("font-status-dot");
    el2.fontSearchInput = document.getElementById("font-search-input");
    el2.fontDeviceSelect = document.getElementById("font-device-select");
    el2.fontResultsMeta = document.getElementById("font-results-meta");
  }
  function normalizeFontLookupName(name) {
    return String(name || "").replace(/[^a-z0-9]/gi, "").toLowerCase();
  }
  function rebuildDeviceFontLookup() {
    const lookup = new Map;
    for (const font of state.deviceFonts) {
      const names = [font.postScript, font.family];
      for (const name of names) {
        const key = normalizeFontLookupName(name);
        if (key && !lookup.has(key))
          lookup.set(key, font);
      }
    }
    state.deviceFontLookup = lookup;
  }
  function getLayerFontForPreview(fontName) {
    const name = String(fontName || "").trim();
    if (!name || /^(default|unknown)$/i.test(name))
      return null;
    const font = state.deviceFontLookup.get(normalizeFontLookupName(name));
    return font || { family: name, postScript: name };
  }
  function updatePanelLayout() {
    const width = document.documentElement && document.documentElement.clientWidth || document.body && document.body.clientWidth || window.innerWidth || 360;
    const height = document.documentElement && document.documentElement.clientHeight || window.innerHeight || 720;
    const root = document.documentElement;
    root.classList.remove("panel-wide", "panel-medium", "panel-narrow", "panel-short");
    if (width >= 560)
      root.classList.add("panel-wide");
    else if (width >= 420)
      root.classList.add("panel-medium");
    else
      root.classList.add("panel-narrow");
    if (height < 620)
      root.classList.add("panel-short");
  }
  var layoutHandle = null;
  function schedulePanelLayout() {
    if (layoutHandle)
      return;
    layoutHandle = nextFrame(() => {
      layoutHandle = null;
      updatePanelLayout();
      invalidatePanelScroll();
    });
  }
  function invalidatePanelScroll() {
    try {
      if (state.panelScroll && typeof state.panelScroll.invalidate === "function") {
        state.panelScroll.invalidate();
      }
    } catch (_) {}
  }
  function resetPanelScroll(top) {
    try {
      if (state.panelScroll && typeof state.panelScroll.reset === "function") {
        state.panelScroll.reset(top);
        return;
      }
    } catch (_) {}
    try {
      if (el2.panelContent)
        el2.panelContent.scrollTop = top;
    } catch (_) {}
    invalidatePanelScroll();
  }
  function showToast(message, type = "info") {
    el2.toast.textContent = message;
    el2.toast.className = `toast-banner fixed bottom-28 right-6 z-30 px-gutter-lg py-gutter-sm rounded-md bg-light-inverse-surface dark:bg-dark-inverse-surface text-light-inverse-on-surface dark:text-dark-inverse-on-surface font-label text-label-md border border-light-outline dark:border-dark-outline shadow-lg is-visible ${type === "error" ? "is-error" : type === "success" ? "is-success" : ""}`;
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => {
      el2.toast.classList.remove("is-visible");
    }, 3200);
  }
  function fontDownloadKey(dependency) {
    return String(dependency && (dependency.postScript || dependency.family) || "").toLowerCase();
  }
  function downloadedFontPostScripts() {
    return new Set(Array.from(state.fontDownloads.keys()));
  }
  function updateFontStartupStatus() {
    const banner = document.getElementById("font-startup-status");
    const message = document.getElementById("font-startup-message");
    const review = document.getElementById("btn-font-startup-review");
    if (!banner || !message || !review)
      return;
    const result = state.fontCheckResult || {};
    const missing = result.missing || [];
    review.classList.add("hidden");
    if (!state.fontCheckDone) {
      banner.className = "font-startup-status is-checking";
      message.textContent = "Checking preset font installation...";
    } else if (result.error) {
      banner.className = "font-startup-status is-warning";
      message.textContent = "Could not verify installed fonts: " + result.error;
      review.textContent = "Retry";
      review.classList.remove("hidden");
    } else if (missing.length) {
      banner.className = "font-startup-status is-warning";
      message.textContent = missing.length + " preset font(s) are not installed. Applying them keeps the layer's current font.";
      review.textContent = "Review";
      review.classList.remove("hidden");
    } else {
      banner.className = "font-startup-status is-ready";
      message.textContent = "All preset fonts are installed in Photoshop.";
    }
  }
  function getCategoryLabel(category) {
    const folder = getFolderList().find((item) => item.id === category);
    return folder ? folder.label.replace(/ SFX$/, "") : category;
  }
  function refreshPhotoshopStatus() {
    state.lastStatusRefresh = Date.now();
    const endStatus = perfMeasure("statusRefresh");
    state.psContext = getPhotoshopContext();
    const ctx = state.psContext;
    try {
      if (ctx && ctx.ok && Array.isArray(ctx.textLayers) && ctx.textLayers.length > 0) {
        const layerId = ctx.textLayers[0].id;
        if (state._layerMetaCache && state._layerMetaCache.id === layerId) {
          ctx.managedPreset = state._layerMetaCache.meta;
        } else {
          ctx.managedPreset = null;
          readLayerMeta(ctx.textLayers[0]).then((meta) => {
            try {
              state._layerMetaCache = { id: layerId, meta };
              if (state.psContext && state.psContext.textLayers && state.psContext.textLayers[0] && state.psContext.textLayers[0].id === layerId) {
                state.psContext.managedPreset = meta;
                let metaText = state.psContext.meta || "";
                if (meta && meta.presetName) {
                  metaText = (metaText ? metaText + " • " : "") + "Current Preset: " + meta.presetName;
                }
                if (el2.statusMeta)
                  el2.statusMeta.textContent = metaText;
              }
            } catch (_) {}
          }).catch(() => {});
        }
      } else {
        ctx.managedPreset = null;
        state._layerMetaCache = null;
      }
    } catch (_) {
      if (ctx)
        ctx.managedPreset = null;
    }
    const stateClass = ctx.ok ? "is-ready" : ctx.code === "NO_DOCUMENT" ? "is-error" : "is-warning";
    el2.statusBar.className = `layer-status-bar sr-only ${stateClass}`;
    if (el2.statusDot)
      el2.statusDot.className = `status-dot ${stateClass}`;
    el2.statusLabel.textContent = ctx.message;
    let metaText = ctx.meta || "";
    if (ctx.managedPreset && ctx.managedPreset.presetName) {
      metaText = (metaText ? metaText + " • " : "") + "Current Preset: " + ctx.managedPreset.presetName;
    }
    el2.statusMeta.textContent = metaText;
    const hasText = ctx.ok && ctx.textLayers.length > 0;
    document.getElementById("btn-apply-selected").disabled = !hasText;
    const multiBtn = document.getElementById("btn-apply-multi");
    if (multiBtn)
      multiBtn.disabled = !hasText;
    document.getElementById("btn-apply-warp").disabled = !hasText;
    schedulePreviewRefresh({ quality: "full" });
    endStatus();
  }
  function setViewMode(mode) {
    state.viewMode = mode;
    el2.viewLibrary.classList.toggle("is-active", mode === "library");
    el2.viewEditor.classList.toggle("is-active", mode === "editor");
    if (el2.panelContent)
      resetPanelScroll(0);
    if (mode === "library") {
      state.editorSyncToken += 1;
      el2.viewEditor.classList.remove("editor-syncing");
      el2.viewEditor.removeAttribute("aria-busy");
      if (state.libraryDirty)
        scheduleLibraryRender();
    }
    if (mode === "editor" && state.activeConfig && el2.editorTitleLabel) {
      el2.editorTitleLabel.textContent = `Edit: ${state.activeConfig.name}`;
    }
    if (mode === "editor" && (state.controlsDirty || state.fontPanelDirty))
      scheduleEditorSync();
  }
  function selectPreset(preset, options = {}) {
    const shouldRerender = options.rerender === true || options.rerender !== false && state.viewMode !== "editor";
    state.activePresetId = preset.id;
    state.activeConfig = __clone3(preset);
    try {
      const prefs = loadPrefs();
      if (prefs.lastPresetId !== preset.id)
        savePrefs({ ...prefs, lastPresetId: preset.id });
    } catch (_) {}
    if (shouldRerender)
      updatePresetSelection();
    schedulePreviewRefresh();
    if (state.viewMode === "editor" && options.syncControls !== false) {
      state.controlsDirty = true;
      state.fontPanelDirty = true;
      scheduleEditorSync();
    } else if (state.viewMode !== "editor") {
      markControlsDirty();
    }
    if (el2.activePresetName)
      el2.activePresetName.textContent = preset.name || "Preset";
    if (el2.activePresetCategory)
      el2.activePresetCategory.textContent = getCategoryLabel(preset.category || "comic");
    if (state.viewMode === "editor" && el2.editorTitleLabel) {
      el2.editorTitleLabel.textContent = "Edit: " + preset.name;
    }
  }
  var PREVIEW_INTERACTIVE_GAP_MS = 32;
  var PREVIEW_SETTLE_MS = 180;
  function schedulePreviewRefresh(options = {}) {
    const quality = options && options.quality === "full" ? "full" : "interactive";
    if (quality === "full") {
      if (state.previewRefreshTimer)
        return;
      state.previewRefreshTimer = nextFrame(() => {
        state.previewRefreshTimer = null;
        refreshPreview("full");
      });
      return;
    }
    if (state.previewSettleTimer)
      clearTimeout(state.previewSettleTimer);
    state.previewSettleTimer = setTimeout(() => {
      state.previewSettleTimer = null;
      refreshPreview("full");
    }, PREVIEW_SETTLE_MS);
    if (state.previewRefreshTimer)
      return;
    const run = () => {
      state.previewRefreshTimer = null;
      refreshPreview("interactive");
    };
    if (state.previewCost > 8) {
      state.previewRefreshTimer = { raf: false, id: setTimeout(run, PREVIEW_INTERACTIVE_GAP_MS) };
      return;
    }
    state.previewRefreshTimer = nextFrame(run);
  }
  function getPreviewFontSize(config) {
    const source = Number(config?.typography?.fontSize || 72);
    if (state.isUxp)
      return Math.max(14, Math.min(30, source * 0.42));
    return Math.max(16, Math.min(56, source * 0.5));
  }
  function refreshPreview(quality) {
    if (!state.activeConfig)
      return;
    const interactive = quality === "interactive";
    const startedAt = nowMs();
    let previewText = state.activeConfig.sampleText || "TeksT";
    try {
      if (el2.previewCanvas)
        el2.previewCanvas.classList.remove("is-message");
      const previewSize = getPreviewFontSize(state.activeConfig);
      const ctx = state.psContext;
      const hasLayerText = Boolean(ctx && ctx.ok && ctx.previewText);
      if (hasLayerText)
        previewText = ctx.previewText;
      const fontStatus = checkPresetFontAvailability(state.activeConfig, state.installedFonts);
      const layerFont = !fontStatus.available && hasLayerText ? getLayerFontForPreview(ctx.currentFont) : null;
      const previewConfig = hasLayerText && (ctx.paragraphAlignment || layerFont) ? {
        ...state.activeConfig,
        typography: {
          ...state.activeConfig.typography,
          ...ctx.paragraphAlignment ? { previewAlignment: ctx.paragraphAlignment } : {},
          ...layerFont ? { fontFamily: layerFont.family, fontPostScript: layerFont.postScript } : {}
        }
      } : state.activeConfig;
      renderLivePreview(el2.previewCanvas, previewConfig, previewText, previewSize, {
        quality: interactive ? "interactive" : "full"
      });
      if (!interactive) {
        if (el2.previewWarpLabel) {
          el2.previewWarpLabel.textContent = getPreviewWarpLabel(state.activeConfig.warp);
        }
        if (el2.previewFontLabel) {
          el2.previewFontLabel.textContent = fontStatus.available ? fontStatus.family : `Missing: ${fontStatus.family}${layerFont ? ` — using layer font ${layerFont.family}` : ""}`;
        }
      }
    } catch (err) {
      console.error("TeksT preview error:", err);
      try {
        if (el2.previewCanvas) {
          el2.previewCanvas.classList.remove("is-message");
          el2.previewCanvas.textContent = previewText;
        }
        if (el2.previewWarpLabel)
          el2.previewWarpLabel.textContent = "—";
        if (el2.previewFontLabel)
          el2.previewFontLabel.textContent = "—";
      } catch (_) {}
    }
    state.previewCost = state.previewCost * 0.7 + (nowMs() - startedAt) * 0.3;
  }
  function setCtlValue(input, value) {
    if (!input)
      return;
    const next = value == null ? "" : String(value);
    if (input.value !== next)
      input.value = next;
  }
  function setCtlChecked(input, checked) {
    if (!input)
      return;
    const next = Boolean(checked);
    if (input.checked !== next)
      input.checked = next;
  }
  function setCtlText(node, text) {
    if (!node)
      return;
    const next = text == null ? "" : String(text);
    if (node.textContent !== next)
      node.textContent = next;
  }
  function setCtlDisplay(node, display) {
    if (!node)
      return;
    if (node.style.display !== display)
      node.style.display = display;
  }
  function setCtlDisabled(node, disabled) {
    if (!node)
      return;
    const next = Boolean(disabled);
    if (node.disabled !== next)
      node.disabled = next;
  }
  function markControlsDirty() {
    state.controlsDirty = true;
    state.fontPanelDirty = true;
  }
  function scheduleEditorSync() {
    const token = ++state.editorSyncToken;
    const endSync = perfMeasure("editorSync");
    let spanClosed = false;
    const closeSpan = () => {
      if (spanClosed)
        return;
      spanClosed = true;
      endSync();
    };
    const phases = ["warp", "typography", "appearance"];
    let phase = 0;
    el2.viewEditor.classList.add("editor-syncing");
    el2.viewEditor.setAttribute("aria-busy", "true");
    const finish = () => {
      if (token !== state.editorSyncToken)
        return;
      el2.viewEditor.classList.remove("editor-syncing");
      el2.viewEditor.removeAttribute("aria-busy");
      closeSpan();
    };
    const run = () => {
      if (token !== state.editorSyncToken || state.viewMode !== "editor") {
        closeSpan();
        return;
      }
      try {
        const endPhase = perfMeasure(`editorSync:${phases[phase]}`);
        try {
          syncControlsFromConfig(phases[phase]);
        } finally {
          endPhase();
        }
        phase += 1;
        if (phase < phases.length) {
          nextFrame(run);
          return;
        }
        syncUxpSelectLabels();
        state.controlsDirty = false;
        if (state.fontPanelDirty) {
          state.fontPanelDirty = false;
          try {
            refreshFontPanel();
          } catch (err) {
            state.fontPanelDirty = true;
            console.error("TeksT font panel error:", err);
          }
        }
        finish();
      } catch (err) {
        state.controlsDirty = true;
        console.error("TeksT editor sync error:", err);
        finish();
      }
    };
    nextFrame(run);
  }
  function syncControlsFromConfig(section) {
    const cfg = state.activeConfig;
    if (!cfg)
      return;
    if (!section || section === "warp") {
      setCtlValue(el2.editName, cfg.name || "");
      setCtlValue(el2.editCategory, cfg.category || "comic");
      setCtlValue(el2.editSample, cfg.sampleText || "");
      setCtlValue(el2.warpStyle, cfg.warp.style || "none");
      const warpInfo = getWarpModeInfo(cfg.warp.style || "none");
      setCtlText(el2.warpModeIndicator, warpInfo.mode === "custom" ? "Custom Warp" : "Native Warp");
      setCtlDisplay(el2.warpCustomNotice, warpInfo.mode === "custom" ? "block" : "none");
      syncWarpPresets();
      setCtlValue(el2.warpBend, cfg.warp.bend ?? 0);
      setCtlText(el2.warpBendVal, `${cfg.warp.bend ?? 0}%`);
      setCtlValue(el2.warpHdist, cfg.warp.horizontalDistortion ?? 0);
      setCtlText(el2.warpHdistVal, `${cfg.warp.horizontalDistortion ?? 0}%`);
      setCtlValue(el2.warpVdist, cfg.warp.verticalDistortion ?? 0);
      setCtlText(el2.warpVdistVal, `${cfg.warp.verticalDistortion ?? 0}%`);
      document.querySelectorAll("#warp-direction-bar .seg-btn").forEach((btn) => {
        btn.classList.toggle("is-active", btn.dataset.dir === (cfg.warp.direction || "horizontal"));
      });
    }
    if (!section || section === "typography") {
      setCtlValue(el2.fontSize, cfg.typography.fontSize || 72);
      setCtlText(el2.fontSizeVal, `${cfg.typography.fontSize || 72}pt`);
      setCtlValue(el2.tracking, cfg.typography.tracking ?? 0);
      setCtlText(el2.trackingVal, `${cfg.typography.tracking ?? 0}`);
      setCtlValue(el2.hScale, cfg.typography.horizontalScale ?? 100);
      setCtlText(el2.hScaleVal, `${cfg.typography.horizontalScale ?? 100}%`);
      setCtlValue(el2.vScale, cfg.typography.verticalScale ?? 100);
      setCtlText(el2.vScaleVal, `${cfg.typography.verticalScale ?? 100}%`);
      const leading = cfg.typography.leading ?? Math.round((cfg.typography.fontSize || 72) * 1.2);
      setCtlValue(el2.leading, leading);
      setCtlText(el2.leadingVal, `${leading}pt`);
      setCtlChecked(el2.autoLeading, cfg.typography.useAutoLeading ?? cfg.typography.leading == null);
      setCtlDisabled(el2.leading, el2.autoLeading.checked);
      setCtlValue(el2.baselineShift, cfg.typography.baselineShift ?? 0);
      setCtlText(el2.baselineShiftVal, `${cfg.typography.baselineShift ?? 0}pt`);
      syncIconToggleStates(cfg);
      setCtlValue(el2.autoKerning, cfg.typography.autoKerning || "METRICS");
      setCtlValue(el2.antiAlias, cfg.typography.antiAliasMethod || "SHARP");
      setCtlChecked(el2.fauxBold, Boolean(cfg.typography.fauxBold));
      setCtlChecked(el2.fauxItalic, Boolean(cfg.typography.fauxItalic));
      setCtlValue(el2.underline, cfg.typography.underline || "NONE");
      setCtlValue(el2.strikeThrough, cfg.typography.strikeThrough || "STRIKEOFF");
      setCtlChecked(el2.ligatures, cfg.typography.ligatures !== false);
      setCtlValue(el2.capitalization, cfg.typography.capitalization || (cfg.typography.allCaps ? "ALLCAPS" : "NORMAL"));
      setCtlValue(el2.baseline, cfg.typography.baseline || "NORMAL");
    }
    if (!section || section === "appearance") {
      const isGrad = cfg.fill.type === "gradient";
      document.querySelectorAll("#fill-type-bar .seg-btn").forEach((btn) => {
        btn.classList.toggle("is-active", btn.dataset.fill === (isGrad ? "gradient" : "solid"));
      });
      setCtlDisplay(el2.fillSolidControls, isGrad ? "none" : "flex");
      setCtlDisplay(el2.fillGradientControls, isGrad ? "block" : "none");
      setCtlValue(el2.fillSolidColor, cfg.fill.solidColor || "#FFE600");
      setCtlValue(el2.gradStop0, cfg.fill.stops?.[0]?.color || "#FFF23B");
      setCtlValue(el2.gradStop1, cfg.fill.stops?.[cfg.fill.stops.length - 1]?.color || "#E51919");
      setCtlValue(el2.gradAngle, cfg.fill.angle ?? -90);
      setCtlText(el2.gradAngleVal, `${cfg.fill.angle ?? -90}°`);
      setCtlChecked(el2.strokeEnabled, Boolean(cfg.stroke?.enabled));
      setCtlValue(el2.strokeColor, cfg.stroke?.color || "#0F0F12");
      setCtlValue(el2.strokeWidth, cfg.stroke?.width || 8);
      setCtlText(el2.strokeWidthVal, `${cfg.stroke?.width || 8}px`);
      setCtlChecked(el2.strokeMulti, Boolean(cfg.stroke?.multiStroke));
      setCtlDisplay(el2.strokeMultiControls, cfg.stroke?.multiStroke ? "flex" : "none");
      setCtlValue(el2.strokeSecColor, cfg.stroke?.secondaryColor || "#FFFFFF");
      setCtlValue(el2.strokeSecWidth, cfg.stroke?.secondaryWidth || 14);
      setCtlText(el2.strokeSecWidthVal, `${cfg.stroke?.secondaryWidth || 14}px`);
      setCtlChecked(el2.shadowEnabled, Boolean(cfg.shadow?.dropShadow?.enabled));
      setCtlValue(el2.shadowColor, cfg.shadow?.dropShadow?.color || "#000000");
      setCtlValue(el2.shadowDist, cfg.shadow?.dropShadow?.distance ?? 10);
      setCtlText(el2.shadowDistVal, `${cfg.shadow?.dropShadow?.distance ?? 10}px`);
      setCtlValue(el2.shadowBlur, cfg.shadow?.dropShadow?.blur ?? 0);
      setCtlText(el2.shadowBlurVal, `${cfg.shadow?.dropShadow?.blur ?? 0}px`);
      setCtlChecked(el2.fxOuterGlow, Boolean(cfg.effects?.outerGlow?.enabled));
      setCtlChecked(el2.fxInnerGlow, Boolean(cfg.effects?.innerGlow?.enabled));
      setCtlChecked(el2.fxBevel, Boolean(cfg.effects?.bevelEmboss?.enabled));
      setCtlChecked(el2.fxSatin, Boolean(cfg.effects?.satin?.enabled));
    }
    if (!section)
      syncUxpSelectLabels();
  }
  function syncIconToggleStates(cfg) {
    const setPressed = (id, pressed) => {
      const btn = document.getElementById(id);
      if (!btn)
        return;
      const next = pressed ? "true" : "false";
      if (btn.getAttribute("aria-pressed") === next)
        return;
      btn.setAttribute("aria-pressed", next);
      if (pressed) {
        btn.classList.remove("bg-light-surface-container-low", "dark:bg-dark-surface-container-low", "border-transparent", "text-light-on-surface-variant", "dark:text-dark-on-surface-variant");
        btn.classList.add("bg-light-surface-dim", "dark:bg-dark-surface-dim", "border-light-outline", "dark:border-dark-outline", "text-light-on-surface", "dark:text-dark-on-surface");
      } else {
        btn.classList.add("bg-light-surface-container-low", "dark:bg-dark-surface-container-low", "border-transparent", "text-light-on-surface-variant", "dark:text-dark-on-surface-variant");
        btn.classList.remove("bg-light-surface-dim", "dark:bg-dark-surface-dim", "border-light-outline", "dark:border-dark-outline", "text-light-on-surface", "dark:text-dark-on-surface");
      }
    };
    setPressed("toggle-faux-bold", Boolean(cfg?.typography?.fauxBold));
    setPressed("toggle-faux-italic", Boolean(cfg?.typography?.fauxItalic));
    setPressed("toggle-ligatures", cfg?.typography?.ligatures !== false);
    const capitalization = cfg?.typography?.capitalization || (cfg?.typography?.allCaps ? "ALLCAPS" : "NORMAL");
    setPressed("toggle-all-caps", capitalization === "ALLCAPS");
    setPressed("toggle-small-caps", capitalization === "SMALLCAPS");
    setPressed("toggle-super", cfg?.typography?.baseline === "SUPERSCRIPT");
    setPressed("toggle-sub", cfg?.typography?.baseline === "SUBSCRIPT");
  }
  var CARD_CLASS_BASE = "h-full flex flex-row items-center gap-gutter-sm p-gutter-md rounded-md bg-light-surface-container dark:bg-dark-surface-container cursor-pointer transition-colors duration-state-change ease-state-change ";
  var CARD_CLASS_SELECTED = "border-2 border-light-primary-container dark:border-dark-primary-container";
  var CARD_CLASS_IDLE = "border-2 border-light-outline-variant dark:border-dark-outline-variant hover:border-light-outline dark:hover:border-dark-outline";
  var thumbCache = new Map;
  function clearThumbCache() {
    thumbCache.clear();
  }
  function thumbCacheKey(preset) {
    try {
      return [
        preset.id,
        preset.name,
        preset.sampleText,
        preset.typography?.fontSize,
        preset.typography?.fontFamily,
        preset.typography?.tracking,
        preset.typography?.allCaps ? 1 : 0,
        preset.fill?.type,
        preset.fill?.solidColor,
        (preset.fill?.stops || []).map((stop) => stop.color).join(","),
        preset.stroke?.enabled ? 1 : 0,
        preset.stroke?.width,
        preset.stroke?.color,
        preset.stroke?.multiStroke ? 1 : 0,
        preset.stroke?.secondaryWidth,
        preset.stroke?.secondaryColor,
        preset.shadow?.dropShadow?.enabled ? 1 : 0,
        preset.shadow?.dropShadow?.distance,
        preset.effects?.outerGlow?.enabled ? 1 : 0,
        preset.warp?.style,
        preset.warp?.bend,
        preset.warp?.horizontalDistortion,
        preset.warp?.verticalDistortion
      ].join("|");
    } catch (_) {
      return "";
    }
  }
  function getPresetThumbMarkup(preset) {
    const key = thumbCacheKey(preset);
    if (key && thumbCache.has(key))
      return thumbCache.get(key);
    const holder = document.createElement("span");
    holder.className = "sfx-text-render";
    renderLivePreview(holder, preset, preset.sampleText, 12);
    const markup = holder.innerHTML;
    if (key) {
      if (thumbCache.size > 400)
        thumbCache.clear();
      thumbCache.set(key, markup);
    }
    return markup;
  }
  var cardCache = new Map;
  var CARD_CACHE_LIMIT = 500;
  function cardCacheKey(preset, missingFont) {
    try {
      return [
        preset.id,
        thumbCacheKey(preset),
        preset.category || "",
        missingFont ? 1 : 0,
        preset.warp && preset.warp.mode === "custom" ? 1 : 0
      ].join("#");
    } catch (_) {
      return "";
    }
  }
  function applyCardSelection(card, isSelected) {
    const next = isSelected ? "1" : "0";
    if (card.getAttribute("data-selected") === next)
      return;
    card.setAttribute("data-selected", next);
    card.className = CARD_CLASS_BASE + (isSelected ? CARD_CLASS_SELECTED : CARD_CLASS_IDLE);
    card.setAttribute("data-component-id", isSelected ? "card-action-selected" : "card-action");
  }
  function updatePresetSelection() {
    if (!el2.presetFolders)
      return;
    const cards = el2.presetFolders.querySelectorAll("article[data-preset-id]");
    for (let index = 0;index < cards.length; index += 1) {
      applyCardSelection(cards[index], cards[index].getAttribute("data-preset-id") === state.activePresetId);
    }
  }
  function buildPresetCard(preset, favorites, folderId) {
    const missingFont = Boolean((state.fontDependencies || []).find((dep) => dep.family === (preset.typography && preset.typography.fontFamily))?.missing);
    const baseCacheKey = cardCacheKey(preset, missingFont);
    const cacheKey = baseCacheKey ? `${folderId}|${baseCacheKey}` : "";
    const cachedCard = cacheKey ? cardCache.get(cacheKey) : null;
    if (cachedCard) {
      if (typeof cachedCard._tekstSyncFav === "function") {
        cachedCard._tekstSyncFav(favorites.has(preset.id));
      }
      applyCardSelection(cachedCard, preset.id === state.activePresetId);
      return cachedCard;
    }
    const isSelected = preset.id === state.activePresetId;
    const card = document.createElement("article");
    applyCardSelection(card, isSelected);
    card.setAttribute("data-preset-id", preset.id);
    card.setAttribute("data-component-type", "card");
    card.setAttribute("data-component-variant", "action");
    const thumb = document.createElement("div");
    thumb.className = "flex items-center justify-center h-7 w-14 rounded-sm bg-light-surface-container-lowest dark:bg-dark-surface-container-lowest border border-light-outline-variant dark:border-dark-outline-variant overflow-hidden px-gutter-sm shrink-0";
    const thumbText = document.createElement("span");
    thumbText.className = "sfx-text-render";
    thumbText.innerHTML = getPresetThumbMarkup(preset);
    thumb.appendChild(thumbText);
    const head = document.createElement("header");
    head.className = "flex-1 min-w-0 flex items-center justify-between gap-gutter-sm";
    const details = document.createElement("div");
    details.className = "min-w-0";
    const title = document.createElement("h3");
    title.setAttribute("data-design-text-token", "title-md");
    title.className = "font-title text-title-md text-light-on-surface dark:text-dark-on-surface truncate";
    title.textContent = preset.name;
    const meta = document.createElement("p");
    meta.setAttribute("data-design-text-token", "body-sm");
    meta.className = "text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant";
    meta.textContent = (preset.warp.mode === "custom" ? "Custom" : "Native") + " " + preset.warp.style;
    if (missingFont) {
      const badge = document.createElement("span");
      badge.className = "preset-missing-badge";
      badge.textContent = "Missing Font";
      title.appendChild(badge);
    }
    details.appendChild(title);
    details.appendChild(meta);
    const fav = document.createElement("button");
    fav.type = "button";
    const applyFavState = (isFavorite) => {
      fav.className = isFavorite ? "text-favorite is-favorite" : "text-light-outline dark:text-dark-outline hover:text-favorite";
      fav.setAttribute("aria-label", isFavorite ? "Remove favorite" : "Add favorite");
    };
    applyFavState(favorites.has(preset.id));
    card._tekstSyncFav = applyFavState;
    fav.appendChild(createIcon("star"));
    fav.addEventListener("click", (e) => {
      e.stopPropagation();
      const nextFavorites = toggleFavoritePreset(preset.id);
      const isFavorite = nextFavorites.indexOf(preset.id) !== -1;
      for (const cachedCard of cardCache.values()) {
        if (cachedCard.getAttribute("data-preset-id") === preset.id && typeof cachedCard._tekstSyncFav === "function") {
          cachedCard._tekstSyncFav(isFavorite);
        }
      }
      renderFavoriteFolderCards();
    });
    head.appendChild(details);
    head.appendChild(fav);
    const actions = document.createElement("footer");
    actions.className = "flex items-center justify-end gap-gutter-sm pt-gutter-xs";
    const editBtn = document.createElement("button");
    editBtn.type = "button";
    editBtn.className = "inline-flex items-center justify-center w-8 h-8 rounded bg-light-surface-container-high dark:bg-dark-surface-container-high text-light-on-surface dark:text-dark-on-surface border border-light-outline-variant dark:border-dark-outline-variant hover:bg-light-surface-container-highest dark:hover:bg-dark-surface-container-highest";
    editBtn.title = "Edit Preset";
    editBtn.setAttribute("aria-label", "Edit preset " + preset.name);
    editBtn.appendChild(createIcon("edit"));
    editBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      try {
        selectPreset(preset, { rerender: false });
        setViewMode("editor");
      } catch (err) {
        console.error("TeksT: could not open editor:", err);
      }
    });
    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "inline-flex items-center justify-center w-8 h-8 rounded bg-light-surface-container-high dark:bg-dark-surface-container-high text-light-on-surface-variant dark:text-dark-on-surface-variant border border-light-outline-variant dark:border-dark-outline-variant hover:text-light-on-surface dark:hover:text-light-on-surface hover:bg-light-surface-container-highest dark:hover:bg-dark-surface-container-highest";
    copyBtn.title = "Duplicate preset";
    copyBtn.setAttribute("aria-label", "Duplicate preset " + preset.name);
    copyBtn.appendChild(createIcon("content_copy"));
    copyBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      copyPresetLayerStyle(preset);
    });
    const exportBtn = document.createElement("button");
    exportBtn.type = "button";
    exportBtn.className = "inline-flex items-center justify-center w-8 h-8 rounded bg-light-surface-container-high dark:bg-dark-surface-container-high text-light-on-surface-variant dark:text-dark-on-surface-variant border border-light-outline-variant dark:border-dark-outline-variant hover:text-light-on-surface dark:hover:text-light-on-surface hover:bg-light-surface-container-highest dark:hover:bg-dark-surface-container-highest";
    exportBtn.title = "Export preset";
    exportBtn.setAttribute("aria-label", "Export preset " + preset.name);
    exportBtn.textContent = "↑";
    exportBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      exportSinglePreset(preset);
    });
    actions.appendChild(editBtn);
    actions.appendChild(copyBtn);
    actions.appendChild(exportBtn);
    card.appendChild(thumb);
    card.appendChild(head);
    card.appendChild(actions);
    card.addEventListener("click", () => selectPreset(preset));
    if (cacheKey) {
      if (cardCache.size >= CARD_CACHE_LIMIT)
        cardCache.clear();
      cardCache.set(cacheKey, card);
    }
    return card;
  }
  function buildFolderBody(token, items, favorites, folderId) {
    const body = document.createElement("div");
    body.className = "p-gutter-md folder-body";
    const grid = document.createElement("div");
    grid.className = "preset-grid";
    body.appendChild(grid);
    let started = false;
    const renderCards = () => {
      if (started)
        return;
      started = true;
      let index = 0;
      const CHUNK = 16;
      const step = () => {
        if (token !== state.libraryRenderToken)
          return;
        const fragment = document.createDocumentFragment();
        const end = Math.min(index + CHUNK, items.length);
        for (;index < end; index += 1) {
          const preset = items[index];
          try {
            const cell = document.createElement("div");
            cell.className = "preset-cell";
            cell.appendChild(buildPresetCard(preset, favorites, folderId));
            fragment.appendChild(cell);
          } catch (err) {
            console.error('TeksT: could not render preset "' + (preset && preset.name) + '":', err);
          }
        }
        grid.appendChild(fragment);
        invalidatePanelScroll();
        if (index < items.length)
          setTimeout(step, 0);
      };
      step();
    };
    return { body, renderCards };
  }
  function renderPresetFolders() {
    state.libraryDirty = false;
    state.libraryRenderToken += 1;
    const token = state.libraryRenderToken;
    state.favoriteRenderToken += 1;
    invalidatePanelScroll();
    const favorites = new Set(loadFavorites());
    const filteredAll = filterAndSortPresets(state.allPresets, {
      query: state.query,
      category: "all",
      sort: "default"
    });
    const totalEl = document.getElementById("preset-total-count");
    if (totalEl)
      totalEl.textContent = filteredAll.length + " presets";
    el2.presetFolders.innerHTML = "";
    const searching = state.query.trim().length > 0;
    for (const folder of getFolderList()) {
      try {
        const isFavoritesFolder = folder.id === FAVORITES_FOLDER_ID;
        const items = isFavoritesFolder ? filteredAll.filter((preset) => favorites.has(preset.id)) : filteredAll.filter((preset) => preset.category === folder.id);
        if (searching && items.length === 0 && !isFavoritesFolder)
          continue;
        const isOpen = searching || state.openFolders.has(folder.id);
        const folderBox = document.createElement("div");
        folderBox.className = "rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant overflow-hidden";
        folderBox.setAttribute("data-folder-id", folder.id);
        const headerBtn = document.createElement("div");
        headerBtn.className = "w-full flex items-center justify-between px-gutter-md py-gutter-sm bg-light-surface-container dark:bg-dark-surface-container hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high transition-colors duration-state-change ease-state-change cursor-pointer";
        headerBtn.setAttribute("role", "button");
        headerBtn.setAttribute("tabindex", "0");
        const headerLeft = document.createElement("div");
        headerLeft.className = "flex items-center gap-gutter-sm";
        const chevronSlot = document.createElement("span");
        chevronSlot.className = "icon-slot";
        chevronSlot.setAttribute("aria-hidden", "true");
        chevronSlot.appendChild(createIcon(isOpen ? "expand_more" : "chevron_right"));
        const folderSlot = document.createElement("span");
        folderSlot.className = "icon-slot text-light-primary dark:text-dark-primary";
        folderSlot.setAttribute("aria-hidden", "true");
        folderSlot.appendChild(createIcon(isFavoritesFolder ? "folder_favorite" : "folder"));
        const folderTitle = document.createElement("span");
        folderTitle.setAttribute("data-design-text-token", "title-md");
        folderTitle.className = "font-title text-title-md text-light-on-surface dark:text-dark-on-surface";
        folderTitle.textContent = folder.label;
        headerLeft.appendChild(chevronSlot);
        headerLeft.appendChild(folderSlot);
        headerLeft.appendChild(folderTitle);
        const headerRight = document.createElement("div");
        headerRight.className = "flex items-center gap-gutter-md";
        const countEl = document.createElement("span");
        countEl.setAttribute("data-design-text-token", "mono-sm");
        countEl.className = "font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums";
        countEl.textContent = String(items.length);
        countEl.setAttribute("data-folder-count", "");
        headerRight.appendChild(countEl);
        if (!isFavoritesFolder) {
          const addSlot = document.createElement("span");
          addSlot.className = "icon-slot";
          addSlot.setAttribute("aria-hidden", "true");
          addSlot.appendChild(createIcon("add"));
          headerRight.appendChild(addSlot);
          const moreBtn = document.createElement("button");
          moreBtn.type = "button";
          moreBtn.className = "icon-slot folder-menu-btn";
          moreBtn.setAttribute("aria-label", "Folder options " + folder.label);
          moreBtn.appendChild(createIcon("more_vert"));
          moreBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            const rect = moreBtn.getBoundingClientRect();
            openFolderMenu(folder, (rect.right || 40) - 8, (rect.bottom || 40) + 2);
          });
          headerRight.appendChild(moreBtn);
        }
        headerBtn.appendChild(headerLeft);
        headerBtn.appendChild(headerRight);
        headerBtn.addEventListener("contextmenu", (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (isFavoritesFolder)
            return;
          openFolderMenu(folder, e.clientX || 24, e.clientY || 24);
        });
        const { body, renderCards } = buildFolderBody(token, items, favorites, folder.id);
        body.style.display = isOpen ? "" : "none";
        if (isOpen)
          renderCards();
        headerBtn.addEventListener("click", () => {
          if (searching)
            return;
          const nextOpen = !state.openFolders.has(folder.id);
          if (nextOpen)
            state.openFolders.add(folder.id);
          else
            state.openFolders.delete(folder.id);
          body.style.display = nextOpen ? "" : "none";
          chevronSlot.innerHTML = "";
          chevronSlot.appendChild(createIcon(nextOpen ? "expand_more" : "chevron_right"));
          if (nextOpen)
            renderCards();
        });
        folderBox.appendChild(headerBtn);
        folderBox.appendChild(body);
        el2.presetFolders.appendChild(folderBox);
      } catch (err) {
        console.error('TeksT: could not render folder "' + folder.id + '":', err);
      }
    }
  }
  function renderFavoriteFolderCards() {
    const folderBox = el2.presetFolders.querySelector(`[data-folder-id="${FAVORITES_FOLDER_ID}"]`);
    if (!folderBox)
      return;
    const grid = folderBox.querySelector(".preset-grid");
    if (!grid)
      return;
    const favorites = new Set(loadFavorites());
    const filteredAll = filterAndSortPresets(state.allPresets, {
      query: state.query,
      category: "all",
      sort: "default"
    });
    const items = filteredAll.filter((preset) => favorites.has(preset.id));
    const count = folderBox.querySelector("[data-folder-count]");
    if (count)
      count.textContent = String(items.length);
    grid.innerHTML = "";
    const libraryToken = state.libraryRenderToken;
    const renderToken = ++state.favoriteRenderToken;
    let index = 0;
    const step = () => {
      if (libraryToken !== state.libraryRenderToken || renderToken !== state.favoriteRenderToken)
        return;
      const fragment = document.createDocumentFragment();
      const end = Math.min(index + 16, items.length);
      for (;index < end; index += 1) {
        const preset = items[index];
        try {
          const cell = document.createElement("div");
          cell.className = "preset-cell";
          cell.appendChild(buildPresetCard(preset, favorites, FAVORITES_FOLDER_ID));
          fragment.appendChild(cell);
        } catch (err) {
          console.error('TeksT: could not render favorite preset "' + (preset && preset.name) + '":', err);
        }
      }
      grid.appendChild(fragment);
      invalidatePanelScroll();
      if (index < items.length)
        setTimeout(step, 0);
    };
    step();
  }
  function scheduleLibraryRender() {
    if (state.libraryRenderTimer)
      clearTimeout(state.libraryRenderTimer);
    state.libraryRenderTimer = setTimeout(() => {
      state.libraryRenderTimer = null;
      if (state.viewMode !== "library")
        return;
      const endRender = perfMeasure("libraryRender");
      try {
        renderPresetFolders();
      } finally {
        endRender();
      }
    }, 80);
  }
  function refreshFontPanel() {
    const endFontPanel = perfMeasure("fontPanel");
    try {
      refreshFontPanelContent();
    } finally {
      endFontPanel();
    }
  }
  function refreshFontPanelContent() {
    if (!state.activeConfig)
      return;
    if (state.viewMode !== "editor") {
      state.fontPanelDirty = true;
      return;
    }
    const check = checkPresetFontAvailability(state.activeConfig, state.installedFonts);
    if (check.available) {
      el2.fontStatusBanner.className = "font-status-text flex-1 min-w-0 text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant";
      el2.fontStatusBanner.textContent = `Installed in Photoshop: ${check.family} (${check.postScript}).`;
      if (el2.fontStatusDot)
        el2.fontStatusDot.className = "font-status-dot is-ready shrink-0";
    } else {
      el2.fontStatusBanner.className = "font-status-text flex-1 min-w-0 text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant";
      el2.fontStatusBanner.textContent = `Missing Font "${check.family}". Applying this preset keeps the layer's current font. Choose an installed device font below to change it.`;
      if (el2.fontStatusDot)
        el2.fontStatusDot.className = "font-status-dot is-warn shrink-0";
    }
    const q = (state.fontQuery || "").trim().toLowerCase();
    const activePs = state.activeConfig.typography.fontPostScript;
    const activeFam = state.activeConfig.typography.fontFamily;
    const queryKey = `${q}|${state.deviceFonts.length}`;
    if (state.fontOptionsKey !== queryKey) {
      const filtered = state.deviceFonts.filter((f) => !q || f.label.toLowerCase().includes(q) || f.postScript.toLowerCase().includes(q));
      const activeFont = filtered.find((font) => font.postScript === activePs || font.family === activeFam);
      const options = [];
      const maxOptions = 24;
      if (activeFont)
        options.push(activeFont);
      for (const font of filtered) {
        if (options.length >= maxOptions)
          break;
        if (font === activeFont)
          continue;
        options.push(font);
      }
      el2.fontDeviceSelect.innerHTML = "";
      if (options.length === 0) {
        const opt = document.createElement("option");
        opt.value = "";
        opt.textContent = "No matching device fonts found";
        el2.fontDeviceSelect.appendChild(opt);
        setCtlText(el2.fontResultsMeta, "No matching fonts. Try another search.");
        state.fontOptionsKey = queryKey;
        return;
      }
      const optionFragment = document.createDocumentFragment();
      for (const font of options) {
        const opt = document.createElement("option");
        opt.value = font.postScript;
        opt.textContent = font.label;
        opt.dataset.family = font.family;
        optionFragment.appendChild(opt);
      }
      el2.fontDeviceSelect.appendChild(optionFragment);
      setCtlText(el2.fontResultsMeta, filtered.length > options.length ? `Showing ${options.length} of ${filtered.length} installed fonts. Search above to find more.` : `${filtered.length} installed font${filtered.length === 1 ? "" : "s"} available.`);
      state.fontOptionsKey = queryKey;
    }
    const fontOptions = el2.fontDeviceSelect.options || [];
    let activeIndex = -1;
    for (let index = 0;index < fontOptions.length; index += 1) {
      const opt = fontOptions[index];
      if (opt.value === activePs || opt.dataset && opt.dataset.family === activeFam) {
        activeIndex = index;
        break;
      }
    }
    if (activeIndex >= 0 && el2.fontDeviceSelect.selectedIndex !== activeIndex) {
      el2.fontDeviceSelect.selectedIndex = activeIndex;
    }
    syncUxpSelectLabels();
  }
  async function applyToLayers({ createCopy = false, multi = false } = {}) {
    refreshPhotoshopStatus();
    if (!state.psContext.ok) {
      showToast(state.psContext.message, "error");
      return;
    }
    const config = state.activeConfig;
    if (!config) {
      showToast("Select a preset first.", "error");
      return;
    }
    let appliedCount = 0;
    let groupedCount = 0;
    const skippedSteps = [];
    const groupErrors = [];
    const fontFailures = [];
    const stepError = (label, err) => {
      const message = err && err.message ? String(err.message).replace(/\s+/g, " ").slice(0, 90) : "failed";
      return label + " (" + message + ")";
    };
    state.isApplying = true;
    const endApply = perfMeasure("applyPreset");
    const alreadyApplied = [];
    const replaced = [];
    try {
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
          } catch (_) {}
          let oldMeta = null;
          try {
            oldMeta = await readLayerMeta(layer);
          } catch (_) {
            oldMeta = null;
          }
          const fontCanApply = checkPresetFontAvailability(config, state.installedFonts).available;
          const alreadyAppliedWithFont = oldMeta && oldMeta.presetId === config.id && !createCopy && fontCanApply && oldMeta.fontApplied !== false;
          if (alreadyAppliedWithFont) {
            if (alreadyApplied.indexOf(config.name) === -1)
              alreadyApplied.push(config.name);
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
                } catch (_) {}
              }
            } catch (_) {}
          }
          const workingLayer = createCopy ? await duplicateTextLayerNonDestructive(layer, " (" + config.name + ")") : layer;
          await selectLayerById(workingLayer.id);
          let scale = 1;
          let fontWasMissing = false;
          try {
            const fontRes = await applyTypographyToLayer(workingLayer, config.typography, state.installedFonts);
            scale = fontRes && fontRes.scale ? fontRes.scale : 1;
            if (fontRes && fontRes.fontMissing) {
              fontWasMissing = true;
              const label = config.typography?.fontFamily || fontRes.requestedFont || "preset font";
              if (fontFailures.indexOf(label) === -1)
                fontFailures.push(label);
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
              } catch (_) {}
            }
          } catch (err) {
            skippedSteps.push(stepError("multi stroke", err));
          }
          const groupName = buildGroupNameForLayer(originalName, config.name);
          let groupId = null;
          if (isReplacement) {
            const existingGroup = findLayerById(doc, oldMeta.groupId);
            if (existingGroup) {
              try {
                existingGroup.name = groupName;
              } catch (_) {}
              groupId = oldMeta.groupId;
              for (const rl of relatedLayers) {
                if (rl === workingLayer)
                  continue;
                try {
                  await moveLayerIntoGroupById(rl.id, groupId);
                } catch (_) {}
              }
              groupedCount += 1;
            } else {
              try {
                const group = await createGroupFromLayers(doc, groupName, relatedLayers);
                if (group) {
                  groupId = group.id;
                  groupedCount += 1;
                } else
                  groupErrors.push("group was not created");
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
              } else
                groupErrors.push("group was not created");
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
            if (isReplacement && oldMeta && oldMeta.createdAt)
              meta.createdAt = oldMeta.createdAt;
            await writeLayerMeta(workingLayer, meta);
          } catch (_) {}
          appliedCount += 1;
        }
      });
      markPresetUsed(config.id);
      refreshPhotoshopStatus();
      if (alreadyApplied.length > 0) {
        showToast('"' + config.name + '" is already applied to the selected layer(s).', "info");
        return;
      }
      if (fontFailures.length > 0) {
        showToast('Applied "' + config.name + '" — font "' + fontFailures.join('", "') + '" could not be applied. Kept the current font on the layer(s).' + (skippedSteps.length > 0 ? " Skipped: " + skippedSteps.join(", ") + "." : ""), "info");
        return;
      }
      if (replaced.length > 0) {
        showToast('Replaced "' + replaced.join('", "') + '" with "' + config.name + '".', "success");
        if (skippedSteps.length > 0) {
          showToast('Applied "' + config.name + '" — skipped: ' + skippedSteps.join(", ") + ".", "info");
        }
        return;
      }
      if (skippedSteps.length > 0) {
        showToast('Applied "' + config.name + '" — skipped: ' + skippedSteps.join(", ") + ".", "info");
      } else if (groupErrors.length > 0) {
        const detail = groupErrors[0];
        showToast('Applied "' + config.name + '" — grouped ' + groupedCount + "/" + appliedCount + " (" + detail + ").", "info");
      } else {
        showToast('Applied "' + config.name + '" to ' + appliedCount + " layer(s) — " + groupedCount + " folder(s) created.", "success");
      }
    } catch (err) {
      showToast(err.message || "Failed to apply TeksT style.", "error");
    } finally {
      state.isApplying = false;
      endApply();
    }
  }
  function copyPresetLayerStyle(preset) {
    if (!preset)
      return;
    state.copiedLayerStyle = {
      sourceName: preset.name,
      fill: __clone3(preset.fill),
      stroke: __clone3(preset.stroke),
      shadow: __clone3(preset.shadow),
      effects: __clone3(preset.effects)
    };
    if (el2.btnPasteLayerStyle)
      el2.btnPasteLayerStyle.disabled = false;
    showToast(`Copied Layer Style from "${preset.name}".`, "success");
  }
  function getUxpStorageModule() {
    try {
      const req = typeof globalThis !== "undefined" && typeof globalThis.require === "function" && globalThis.require || typeof window !== "undefined" && typeof window.require === "function" && window.require;
      if (typeof req === "function") {
        const mod = req("uxp");
        return mod && mod.storage ? mod.storage : null;
      }
    } catch (_) {}
    return null;
  }
  function openFolderMenu(folder, x, y) {
    if (!el2.folderMenu || !folder || folder.id === FAVORITES_FOLDER_ID)
      return;
    state.menuFolderId = folder.id;
    el2.folderMenu.classList.remove("hidden");
    el2.folderMenu.style.visibility = "hidden";
    el2.folderMenu.style.left = "8px";
    el2.folderMenu.style.top = "8px";
    const width = el2.folderMenu.offsetWidth || 264;
    const height = el2.folderMenu.offsetHeight || 180;
    const viewportW = document.documentElement && document.documentElement.clientWidth || 360;
    const viewportH = window && window.innerHeight || 640;
    el2.folderMenu.style.left = `${Math.max(8, Math.min(x, viewportW - width - 8))}px`;
    el2.folderMenu.style.top = `${Math.max(8, Math.min(y, viewportH - height - 8))}px`;
    el2.folderMenu.style.visibility = "visible";
  }
  function closeFolderMenu() {
    if (el2.folderMenu)
      el2.folderMenu.classList.add("hidden");
    state.menuFolderId = null;
  }
  function getMenuFolder() {
    if (!state.menuFolderId)
      return null;
    return getFolderList().find((folder) => folder.id === state.menuFolderId) || null;
  }
  function openFolderModal() {
    if (!el2.folderModal)
      return;
    el2.folderModal.classList.remove("hidden");
    if (el2.folderNameInput)
      el2.folderNameInput.value = "";
  }
  function closeFolderModal() {
    if (el2.folderModal)
      el2.folderModal.classList.add("hidden");
  }
  function submitFolderModal() {
    const value = el2.folderNameInput ? el2.folderNameInput.value : "";
    const folder = addFolder(value);
    if (folder)
      closeFolderModal();
  }
  function addFolder(rawName) {
    const label = String(rawName || "").trim();
    if (!label) {
      showToast("Folder name is required.", "error");
      return null;
    }
    const duplicate = getFolderList().some((folder) => folder.label.toLowerCase() === label.toLowerCase());
    if (duplicate) {
      showToast("A folder with that name already exists.", "error");
      return null;
    }
    const folder = { id: `folder-${Date.now()}`, label, isCustom: true };
    state.customFolders = [...state.customFolders, folder];
    saveCustomFolders(state.customFolders);
    state.openFolders.add(folder.id);
    renderPresetFolders();
    showToast(`Folder "${label}" added.`, "success");
    return folder;
  }
  function addPresetToFolder(folder) {
    try {
      const base = state.activeConfig || state.allPresets[0];
      if (!base) {
        showToast("No preset available to duplicate.", "error");
        return;
      }
      const created = saveNewPreset(`${base.name} Copy`, folder.id, base);
      clearThumbCache();
      state.allPresets = getAllPresets(state.builtInPresets);
      state.libraryDirty = true;
      state.openFolders.add(folder.id);
      selectPreset(created, { rerender: false });
      setViewMode("editor");
      showToast(`Preset added to "${folder.label}".`, "success");
    } catch (err) {
      showToast(err.message || "Could not add preset.", "error");
    }
  }
  function readPresetShareFile() {
    const storageModule = getUxpStorageModule();
    if (storageModule && storageModule.localFileSystem && storageModule.localFileSystem.getFileForOpening) {
      return storageModule.localFileSystem.getFileForOpening({ types: ["json", "tekSt"] }).then(async (file) => {
        if (!file)
          return null;
        if (Number.isFinite(file.size) && file.size > MAX_PRESET_SHARE_BYTES) {
          throw new Error("Preset file exceeds the 5 MB import limit.");
        }
        const data = await file.read();
        let raw;
        if (typeof data === "string") {
          raw = data;
        } else if (data instanceof ArrayBuffer || typeof Uint8Array !== "undefined" && data instanceof Uint8Array) {
          raw = new TextDecoder("utf-8").decode(data);
        } else {
          throw new Error("Could not read the selected preset file as text.");
        }
        if (getPresetShareByteSize(raw) > MAX_PRESET_SHARE_BYTES) {
          throw new Error("Preset file exceeds the 5 MB import limit.");
        }
        return { raw, name: file.name || "preset file" };
      });
    }
    return new Promise((resolve, reject) => {
      try {
        const input = document.createElement("input");
        input.type = "file";
        input.accept = ".json,.tekSt,application/json";
        input.style.display = "none";
        document.body.appendChild(input);
        input.addEventListener("change", () => {
          const file = input.files && input.files[0];
          if (!file) {
            if (input.parentNode)
              input.parentNode.removeChild(input);
            resolve(null);
            return;
          }
          if (file.size > MAX_PRESET_SHARE_BYTES) {
            if (input.parentNode)
              input.parentNode.removeChild(input);
            reject(new Error("Preset file exceeds the 5 MB import limit."));
            return;
          }
          const reader = new FileReader;
          reader.onload = () => {
            if (input.parentNode)
              input.parentNode.removeChild(input);
            resolve({ raw: String(reader.result || ""), name: file.name || "preset file" });
          };
          reader.onerror = () => {
            if (input.parentNode)
              input.parentNode.removeChild(input);
            reject(new Error("Could not read the selected preset file."));
          };
          reader.readAsText(file);
        });
        input.click();
      } catch (err) {
        reject(err);
      }
    });
  }
  function closePresetSharingModal() {
    if (el2.shareModal)
      el2.shareModal.classList.add("hidden");
    if (el2.shareImportList)
      el2.shareImportList.classList.remove("hidden");
    const preview = document.querySelector(".preset-sharing-preview");
    if (preview)
      preview.classList.remove("hidden");
    if (el2.shareConflict)
      el2.shareConflict.classList.add("hidden");
    if (el2.shareExportOptions)
      el2.shareExportOptions.classList.add("hidden");
    const previewActions = document.getElementById("preset-sharing-preview-actions");
    const conflictActions = document.getElementById("preset-sharing-conflict-actions");
    if (previewActions)
      previewActions.classList.remove("hidden");
    if (conflictActions)
      conflictActions.classList.add("hidden");
    state.pendingShareImport = null;
    if (state.pendingShareExport) {
      const pending = state.pendingShareExport;
      state.pendingShareExport = null;
      pending.resolve(null);
    }
  }
  function requestShareExportAuthor(presets) {
    return new Promise((resolve) => {
      state.pendingShareImport = null;
      state.pendingShareExport = { resolve };
      if (el2.shareModalTitle)
        el2.shareModalTitle.textContent = "Export presets";
      if (el2.shareModalMessage) {
        el2.shareModalMessage.textContent = `${presets.length} preset${presets.length === 1 ? "" : "s"} ready. ` + "Add author information before choosing where to save the JSON file.";
        el2.shareModalMessage.classList.remove("is-warning");
      }
      if (el2.shareImportList) {
        el2.shareImportList.classList.add("hidden");
        el2.shareImportList.textContent = "";
      }
      const preview = document.querySelector(".preset-sharing-preview");
      if (preview)
        preview.classList.add("hidden");
      if (el2.shareConflict)
        el2.shareConflict.classList.add("hidden");
      if (el2.shareExportOptions)
        el2.shareExportOptions.classList.remove("hidden");
      if (el2.shareExportAuthor)
        el2.shareExportAuthor.value = "";
      const previewActions = document.getElementById("preset-sharing-preview-actions");
      const conflictActions = document.getElementById("preset-sharing-conflict-actions");
      if (previewActions)
        previewActions.classList.remove("hidden");
      if (conflictActions)
        conflictActions.classList.add("hidden");
      const button = document.getElementById("btn-share-import");
      if (button) {
        button.textContent = "Continue to Save";
        button.disabled = false;
      }
      if (el2.shareModal)
        el2.shareModal.classList.remove("hidden");
    });
  }
  function submitPresetSharingAction() {
    if (state.pendingShareExport) {
      const pending = state.pendingShareExport;
      const author = String(el2.shareExportAuthor ? el2.shareExportAuthor.value : "").trim();
      if (author.length > 100) {
        showToast("Author name must be 100 characters or fewer.", "error");
        return;
      }
      state.pendingShareExport = null;
      closePresetSharingModal();
      pending.resolve(author || "TeksT User");
      return;
    }
    beginPresetImport();
  }
  function describeSharedPreset(record) {
    const preset = record.preset;
    const strokeCount = preset.stroke && preset.stroke.enabled ? preset.stroke.multiStroke ? 2 : 1 : 0;
    const effects = preset.effects && typeof preset.effects === "object" ? Object.keys(preset.effects).filter((key) => preset.effects[key] && preset.effects[key].enabled) : [];
    const shadows = preset.shadow && typeof preset.shadow === "object" ? Object.keys(preset.shadow).filter((key) => preset.shadow[key] && preset.shadow[key].enabled) : [];
    return [
      `Folder: ${preset.category}`,
      `Fill: ${preset.fill && preset.fill.type || "unknown"}`,
      `Warp: ${preset.warp && preset.warp.style || "none"}`,
      `Strokes: ${strokeCount}`,
      `Shadows: ${shadows.length ? shadows.join(", ") : "none"}`,
      `Effects: ${effects.length ? effects.join(", ") : "none"}`,
      `Author: ${record.metadata.author}`,
      `Version: ${record.metadata.version}`,
      `Created: ${record.metadata.createdAt}${record.metadata.createdAtEstimated ? " (estimated)" : ""}`,
      `Exported: ${record.metadata.exportedAt}`
    ].join(`
`);
  }
  function renderSharedPresetPreview(index) {
    const pending = state.pendingShareImport;
    if (!pending || !pending.records[index])
      return;
    pending.previewIndex = index;
    const record = pending.records[index];
    if (el2.sharePreviewName)
      el2.sharePreviewName.textContent = record.preset.name;
    if (el2.sharePreviewMeta) {
      el2.sharePreviewMeta.textContent = `${record.metadata.author} · ${record.metadata.version}`;
    }
    if (el2.sharePreviewDetails)
      el2.sharePreviewDetails.textContent = describeSharedPreset(record);
    if (el2.sharePreviewCanvas) {
      try {
        renderLivePreview(el2.sharePreviewCanvas, record.preset, record.preset.sampleText || record.preset.name, 24);
      } catch (err) {
        console.warn("TeksT: preset preview could not be rendered:", err);
        el2.sharePreviewCanvas.textContent = record.preset.sampleText || record.preset.name;
      }
    }
    if (el2.shareImportList) {
      el2.shareImportList.querySelectorAll("[data-share-preview-index]").forEach((row) => {
        row.classList.toggle("is-selected", Number(row.dataset.sharePreviewIndex) === index);
      });
    }
  }
  function updateShareImportButton() {
    if (!el2.shareModal)
      return;
    const checked = el2.shareImportList ? el2.shareImportList.querySelectorAll("input[data-share-import-index]:checked").length : 0;
    const button = document.getElementById("btn-share-import");
    if (button) {
      button.textContent = `Import ${checked} preset${checked === 1 ? "" : "s"}`;
      button.disabled = checked === 0;
    }
  }
  function openPresetSharePreview(parsed, fileName, targetFolder) {
    state.pendingShareExport = null;
    const records = parsed.records.map((record) => {
      const preset = __clone3(record.preset);
      if (parsed.isLegacy && targetFolder)
        preset.category = targetFolder.id;
      validatePresetSchema(preset);
      return { preset, metadata: { ...record.metadata } };
    });
    state.pendingShareImport = {
      records,
      fileName,
      parsed,
      targetFolder,
      previewIndex: 0,
      plans: null,
      planIndex: 0,
      usedIds: null,
      importedCount: 0,
      skippedCount: 0
    };
    if (el2.shareModalTitle)
      el2.shareModalTitle.textContent = "Import presets";
    if (el2.shareModalMessage) {
      const warnings = [];
      if (parsed.isNewerFormat)
        warnings.push("This file uses a newer sharing format.");
      if (parsed.isNewerPlugin)
        warnings.push(`Created with newer TeksT version ${parsed.pluginVersion}.`);
      if (parsed.hasUnrecognizedVersion)
        warnings.push("The source TeksT version could not be compared.");
      el2.shareModalMessage.textContent = `${fileName} · ${records.length} preset${records.length === 1 ? "" : "s"}. ` + (warnings.length ? `${warnings.join(" ")} Unknown properties will be retained; continue only if you trust this file.` : "Review the preset details, then choose which presets to import.");
      el2.shareModalMessage.classList.toggle("is-warning", warnings.length > 0);
    }
    if (el2.shareConflict)
      el2.shareConflict.classList.add("hidden");
    if (el2.shareExportOptions)
      el2.shareExportOptions.classList.add("hidden");
    const previewActions = document.getElementById("preset-sharing-preview-actions");
    const conflictActions = document.getElementById("preset-sharing-conflict-actions");
    if (previewActions)
      previewActions.classList.remove("hidden");
    if (conflictActions)
      conflictActions.classList.add("hidden");
    if (el2.shareImportList)
      el2.shareImportList.classList.remove("hidden");
    const preview = document.querySelector(".preset-sharing-preview");
    if (preview)
      preview.classList.remove("hidden");
    if (el2.shareImportList) {
      el2.shareImportList.textContent = "";
      records.forEach((record, index) => {
        const row = document.createElement("div");
        row.className = "preset-sharing-row";
        row.dataset.sharePreviewIndex = String(index);
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.checked = true;
        checkbox.dataset.shareImportIndex = String(index);
        checkbox.setAttribute("aria-label", `Import ${record.preset.name}`);
        checkbox.addEventListener("change", updateShareImportButton);
        const select = document.createElement("button");
        select.type = "button";
        select.className = "preset-sharing-row-select";
        select.textContent = record.preset.name;
        select.addEventListener("click", () => renderSharedPresetPreview(index));
        row.appendChild(checkbox);
        row.appendChild(select);
        el2.shareImportList.appendChild(row);
      });
    }
    if (el2.shareModal)
      el2.shareModal.classList.remove("hidden");
    updateShareImportButton();
    renderSharedPresetPreview(0);
  }
  async function importPresetFile(targetFolder) {
    try {
      const file = await readPresetShareFile();
      if (!file)
        return;
      const parsed = parsePresetShareFile(file.raw);
      openPresetSharePreview(parsed, file.name, targetFolder || null);
    } catch (err) {
      showToast(err && err.message ? err.message : "Import failed.", "error");
    }
  }
  function attachShareMetadata(preset, metadata) {
    const copy = __clone3(preset);
    const previous = copy.tekStSharing && typeof copy.tekStSharing === "object" ? copy.tekStSharing : {};
    const hasPreviousDate = Boolean(previous.createdAt && previous.createdAt !== "Date not recorded");
    copy.tekStSharing = {
      ...previous,
      author: previous.author || metadata.author,
      version: previous.version || metadata.version,
      createdAt: hasPreviousDate ? previous.createdAt : metadata.createdAt,
      createdAtEstimated: hasPreviousDate ? previous.createdAtEstimated === true : metadata.createdAtEstimated
    };
    return copy;
  }
  function beginPresetImport() {
    const pending = state.pendingShareImport;
    if (!pending || !el2.shareImportList)
      return;
    const selected = Array.from(el2.shareImportList.querySelectorAll("input[data-share-import-index]:checked")).map((input) => pending.records[Number(input.dataset.shareImportIndex)]).filter(Boolean);
    if (selected.length === 0) {
      showToast("Select at least one preset to import.", "error");
      return;
    }
    const existingById = new Map;
    (state.builtInPresets || []).forEach((preset) => existingById.set(preset.id, preset));
    (state.allPresets || []).forEach((preset) => existingById.set(preset.id, preset));
    const usedIds = new Set(existingById.keys());
    const plans = selected.map((record) => ({
      record,
      existing: existingById.get(record.preset.id) || null,
      preset: null,
      replace: false
    }));
    pending.plans = plans;
    pending.planIndex = 0;
    pending.usedIds = usedIds;
    pending.importedCount = 0;
    pending.skippedCount = 0;
    continuePresetImport();
  }
  function continuePresetImport() {
    const pending = state.pendingShareImport;
    if (!pending || !pending.plans)
      return;
    while (pending.planIndex < pending.plans.length) {
      const plan = pending.plans[pending.planIndex];
      if (plan.existing) {
        showPresetConflict(plan);
        return;
      }
      plan.preset = attachShareMetadata(plan.record.preset, plan.record.metadata);
      pending.usedIds.add(plan.preset.id);
      pending.planIndex += 1;
    }
    commitPresetImport();
  }
  function showPresetConflict(plan) {
    if (el2.shareModalTitle)
      el2.shareModalTitle.textContent = "Preset already exists";
    if (el2.shareModalMessage) {
      el2.shareModalMessage.textContent = "Choose how to handle this matching preset identity.";
      el2.shareModalMessage.classList.remove("is-warning");
    }
    if (el2.shareConflictMessage) {
      el2.shareConflictMessage.textContent = `"${plan.record.preset.name}" matches existing preset "${plan.existing.name}" (ID: ${plan.record.preset.id}).`;
    }
    if (el2.shareRenameInput) {
      el2.shareRenameInput.value = `${plan.record.preset.name} (Imported)`.slice(0, 200);
    }
    if (el2.shareImportList)
      el2.shareImportList.classList.add("hidden");
    const preview = document.querySelector(".preset-sharing-preview");
    if (preview)
      preview.classList.add("hidden");
    if (el2.shareConflict)
      el2.shareConflict.classList.remove("hidden");
    const previewActions = document.getElementById("preset-sharing-preview-actions");
    const conflictActions = document.getElementById("preset-sharing-conflict-actions");
    if (previewActions)
      previewActions.classList.add("hidden");
    if (conflictActions)
      conflictActions.classList.remove("hidden");
    document.querySelectorAll("[data-share-resolution]").forEach((button) => {
      button.disabled = false;
    });
  }
  function resolvePresetConflict(resolution) {
    const pending = state.pendingShareImport;
    if (!pending || !pending.plans)
      return;
    const plan = pending.plans[pending.planIndex];
    if (!plan || !plan.existing)
      return;
    try {
      const preset = createImportResolution(plan.record.preset, resolution, el2.shareRenameInput ? el2.shareRenameInput.value : "", pending.usedIds);
      if (!preset) {
        pending.skippedCount += 1;
      } else {
        plan.preset = attachShareMetadata(preset, plan.record.metadata);
        plan.replace = resolution === "replace";
        pending.usedIds.add(plan.preset.id);
        pending.importedCount += 1;
      }
      pending.planIndex += 1;
      if (el2.shareConflict)
        el2.shareConflict.classList.add("hidden");
      if (el2.shareImportList)
        el2.shareImportList.classList.remove("hidden");
      const preview = document.querySelector(".preset-sharing-preview");
      if (preview)
        preview.classList.remove("hidden");
      const previewActions = document.getElementById("preset-sharing-preview-actions");
      const conflictActions = document.getElementById("preset-sharing-conflict-actions");
      if (previewActions)
        previewActions.classList.remove("hidden");
      if (conflictActions)
        conflictActions.classList.add("hidden");
      continuePresetImport();
    } catch (err) {
      showToast(err && err.message ? err.message : "Could not resolve preset conflict.", "error");
    }
  }
  function ensureImportedPresetFolders(presets) {
    const known = new Set([...FOLDER_DEFS.map((folder) => folder.id), ...state.customFolders.map((folder) => folder.id)]);
    const additions = [];
    for (const preset of presets) {
      const id = preset.category;
      if (id === FAVORITES_FOLDER_ID)
        continue;
      if (!known.has(id)) {
        known.add(id);
        additions.push({ id, label: id, isCustom: true });
      }
      if (state.hiddenFolders.has(id) && FOLDER_DEFS.some((folder) => folder.id === id)) {
        state.hiddenFolders.delete(id);
      }
      state.openFolders.add(id);
    }
    if (additions.length) {
      state.customFolders = [...state.customFolders, ...additions];
      saveCustomFolders(state.customFolders);
    }
    saveHiddenFolders(Array.from(state.hiddenFolders));
  }
  function commitPresetImport() {
    const pending = state.pendingShareImport;
    if (!pending || !pending.plans)
      return;
    const changes = pending.plans.filter((plan) => plan.preset).map((plan) => ({ preset: plan.preset, replace: plan.replace }));
    if (changes.length === 0) {
      closePresetSharingModal();
      showToast(`Import skipped ${pending.skippedCount} preset(s); nothing was changed.`, "info");
      return;
    }
    try {
      changes.forEach((change) => validatePresetSchema(change.preset));
      ensureImportedPresetFolders(changes.map((change) => change.preset));
      applyImportedPresetChanges(changes, state.builtInPresets);
      clearThumbCache();
      cardCache.clear();
      state.allPresets = getAllPresets(state.builtInPresets);
      state.libraryDirty = true;
      renderPresetFolders();
      const importedCount = changes.length;
      const skippedCount = pending.skippedCount;
      closePresetSharingModal();
      showToast(`Imported ${importedCount} preset(s)${skippedCount ? `; skipped ${skippedCount}` : ""}.`, "success");
    } catch (err) {
      showToast(err && err.message ? err.message : "Import failed; existing presets were not changed.", "error");
    }
  }
  async function exportPresets(presets, suggestedName) {
    if (state.shareExportBusy) {
      showToast("Finish the current preset export first.", "info");
      return;
    }
    if (!presets || presets.length === 0) {
      showToast("There are no presets to export.", "error");
      return;
    }
    state.shareExportBusy = true;
    try {
      const author = await requestShareExportAuthor(presets);
      if (author === null)
        return;
      const payload = JSON.stringify(buildPresetSharePackage(presets, {
        author,
        pluginVersion: PRESET_SHARE_PLUGIN_VERSION
      }), null, 2);
      if (getPresetShareByteSize(payload) > MAX_PRESET_SHARE_BYTES) {
        throw new Error("Export file exceeds the 5 MB sharing limit. Export fewer presets at a time.");
      }
      const storageModule = getUxpStorageModule();
      const fileSystem = storageModule && storageModule.localFileSystem;
      if (fileSystem && typeof fileSystem.getFileForSaving === "function") {
        const file = await fileSystem.getFileForSaving(suggestedName, { types: ["json"] });
        if (!file)
          return;
        await file.write(payload);
        showToast(`Exported ${presets.length} preset(s) to "${file.name}".`, "success");
        return;
      }
      const blob = new Blob([payload], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = suggestedName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast(`Exported ${presets.length} preset(s).`, "success");
    } catch (err) {
      showToast(err && err.message ? err.message : "Export failed.", "error");
    } finally {
      state.shareExportBusy = false;
    }
  }
  async function exportFolderPresets(folder) {
    const items = state.allPresets.filter((preset) => preset.category === folder.id);
    const safeName = folder.label.replace(/[^a-z0-9-_]+/gi, "-").replace(/^-+|-+$/g, "") || "folder";
    await exportPresets(items, `TeksT-${safeName}.json`);
  }
  async function exportAllPresets() {
    await exportPresets(state.allPresets, "TeksT-All-Presets.json");
  }
  async function exportSinglePreset(preset) {
    const safeName = String(preset.name || "Preset").replace(/[^a-z0-9-_]+/gi, "-").replace(/^-+|-+$/g, "") || "Preset";
    await exportPresets([preset], `TeksT-${safeName}.json`);
  }
  function deleteFolder(folder) {
    if (!folder || folder.id === FAVORITES_FOLDER_ID) {
      showToast("The Favorit folder cannot be deleted.", "error");
      return;
    }
    const isBuiltIn = FOLDER_DEFS.some((item) => item.id === folder.id);
    if (isBuiltIn) {
      state.hiddenFolders = new Set([...state.hiddenFolders, folder.id]);
      saveHiddenFolders(Array.from(state.hiddenFolders));
    } else {
      state.customFolders = state.customFolders.filter((item) => item.id !== folder.id);
      saveCustomFolders(state.customFolders);
    }
    state.openFolders.delete(folder.id);
    renderPresetFolders();
    showToast(`Folder "${folder.label}" deleted.`);
  }
  function bindEvents() {
    document.querySelectorAll(".color-field").forEach((field) => {
      const input = field.querySelector("input");
      const chip = field.querySelector(".color-chip");
      if (!input || !chip)
        return;
      const syncChip = () => {
        chip.style.backgroundColor = input.value;
      };
      input.addEventListener("input", syncChip);
      input.addEventListener("change", syncChip);
      syncChip();
    });
    document.querySelectorAll("[data-subtab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = btn.dataset.subtab;
        document.querySelectorAll("[data-subtab]").forEach((b) => b.classList.toggle("is-active", b === btn));
        document.querySelectorAll(".subtab-panel").forEach((p) => {
          const active = p.id === `subtab-${target}`;
          p.classList.toggle("is-active", active);
          p.classList.toggle("hidden", !active);
        });
      });
    });
    el2.presetSearch.addEventListener("input", (e) => {
      state.query = e.target.value;
      scheduleLibraryRender();
    });
    el2.editName.addEventListener("input", (e) => {
      state.activeConfig.name = e.target.value;
    });
    el2.editCategory.addEventListener("change", (e) => {
      state.activeConfig.category = e.target.value;
    });
    el2.editSample.addEventListener("input", (e) => {
      state.activeConfig.sampleText = e.target.value;
      const ta = e.target;
      if (!state.sampleGrowHandle) {
        state.sampleGrowHandle = nextFrame(() => {
          state.sampleGrowHandle = null;
          try {
            ta.style.height = "auto";
            ta.style.height = Math.max(2.5, ta.scrollHeight / 16) + "rem";
          } catch (_) {}
        });
      }
      schedulePreviewRefresh();
    });
    if (el2.btnEditActive) {
      el2.btnEditActive.addEventListener("click", () => {
        if (!state.activeConfig)
          return;
        setViewMode("editor");
      });
    }
    document.getElementById("btn-back-library").addEventListener("click", () => {
      const libraryNeedsRender = state.libraryDirty;
      setViewMode("library");
      if (!libraryNeedsRender) {
        try {
          updatePresetSelection();
        } catch (err) {
          console.error("TeksT library refresh error:", err);
        }
      }
    });
    if (el2.btnAddFolder) {
      el2.btnAddFolder.addEventListener("click", openFolderModal);
    }
    if (el2.btnImportPresets) {
      el2.btnImportPresets.addEventListener("click", () => importPresetFile(null));
    }
    if (el2.btnExportAllPresets) {
      el2.btnExportAllPresets.addEventListener("click", exportAllPresets);
    }
    const shareClose = document.getElementById("btn-share-close");
    const shareCancel = document.getElementById("btn-share-cancel");
    const shareImport = document.getElementById("btn-share-import");
    if (shareClose)
      shareClose.addEventListener("click", closePresetSharingModal);
    if (shareCancel)
      shareCancel.addEventListener("click", closePresetSharingModal);
    if (shareImport)
      shareImport.addEventListener("click", submitPresetSharingAction);
    if (el2.shareModal) {
      el2.shareModal.addEventListener("click", (event) => {
        if (event.target && event.target.dataset && event.target.dataset.shareDismiss) {
          closePresetSharingModal();
        }
      });
    }
    document.querySelectorAll("[data-share-resolution]").forEach((button) => {
      button.addEventListener("click", () => resolvePresetConflict(button.dataset.shareResolution));
    });
    if (el2.folderModalCancel) {
      el2.folderModalCancel.addEventListener("click", closeFolderModal);
    }
    if (el2.folderModalCreate) {
      el2.folderModalCreate.addEventListener("click", submitFolderModal);
    }
    if (el2.folderNameInput) {
      el2.folderNameInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter")
          submitFolderModal();
      });
    }
    if (el2.folderMenu) {
      el2.folderMenu.addEventListener("click", (e) => {
        let node = e.target;
        let action = null;
        while (node && node !== el2.folderMenu) {
          if (node.dataset && node.dataset.folderAction) {
            action = node.dataset.folderAction;
            break;
          }
          node = node.parentNode;
        }
        if (!action)
          return;
        const folder = getMenuFolder();
        closeFolderMenu();
        if (!folder)
          return;
        if (action === "add-preset")
          addPresetToFolder(folder);
        else if (action === "import-preset")
          importPresetFile(folder);
        else if (action === "export-preset")
          exportFolderPresets(folder);
        else if (action === "delete-folder")
          deleteFolder(folder);
      });
    }
    document.addEventListener("click", (e) => {
      if (!el2.folderMenu || el2.folderMenu.classList.contains("hidden"))
        return;
      let node = e.target;
      while (node) {
        if (node === el2.folderMenu)
          return;
        node = node.parentNode;
      }
      closeFolderMenu();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        closeFolderMenu();
        closeFolderModal();
        closePresetSharingModal();
        closeAllUxpSelects();
      }
    });
    document.getElementById("btn-save-preset").addEventListener("click", () => {
      try {
        const updated = updateExistingPreset(state.activeConfig);
        clearThumbCache();
        state.allPresets = getAllPresets(state.builtInPresets);
        state.libraryDirty = true;
        state.openFolders.add(updated.category);
        selectPreset(updated, { rerender: false, syncControls: false });
        showToast(`Saved changes to "${updated.name}".`, "success");
      } catch (err) {
        showToast(err.message, "error");
      }
    });
    document.getElementById("btn-save-as-new").addEventListener("click", () => {
      try {
        const created = saveNewPreset(`${state.activeConfig.name} New`, state.activeConfig.category, state.activeConfig);
        clearThumbCache();
        state.allPresets = getAllPresets(state.builtInPresets);
        state.libraryDirty = true;
        state.openFolders.add(created.category);
        selectPreset(created, { rerender: false, syncControls: false });
        showToast(`Created "${created.name}".`, "success");
      } catch (err) {
        showToast(err.message, "error");
      }
    });
    document.getElementById("btn-delete-preset").addEventListener("click", () => {
      if (state.allPresets.length <= 1) {
        return showToast("At least one preset must remain.", "error");
      }
      const delName = state.activeConfig.name;
      deletePresetById(state.activeConfig.id);
      clearThumbCache();
      state.allPresets = getAllPresets(state.builtInPresets);
      state.libraryDirty = true;
      selectPreset(state.allPresets[0], { rerender: false, syncControls: false });
      setViewMode("library");
      showToast(`Deleted "${delName}".`);
    });
    async function copyLayerStyleFromActive() {
      refreshPhotoshopStatus();
      if (!state.psContext.ok)
        return showToast(state.psContext.message, "error");
      try {
        let effectsDesc = null;
        let characterStyle = {};
        const activeLayer = state.psContext.textLayers[0];
        const documentResolution = Number(state.psContext.doc && state.psContext.doc.resolution);
        const pointsPerDocumentPixel = documentResolution > 0 ? 72 / documentResolution : 1;
        await runInModal("TeksT: Read Layer Style", async () => {
          effectsDesc = await readSelectedLayerEffects();
          const character = activeLayer && activeLayer.textItem && activeLayer.textItem.characterStyle;
          if (!character)
            return;
          const copyNumber = (source, target, convertToPoints = false) => {
            try {
              const value = Number(character[source]);
              if (Number.isFinite(value))
                characterStyle[target] = convertToPoints ? value * pointsPerDocumentPixel : value;
            } catch (_) {}
          };
          const copyBoolean = (key) => {
            try {
              if (typeof character[key] === "boolean")
                characterStyle[key] = character[key];
            } catch (_) {}
          };
          copyNumber("size", "fontSize", true);
          copyNumber("tracking", "tracking");
          copyNumber("horizontalScale", "horizontalScale");
          copyNumber("verticalScale", "verticalScale");
          copyNumber("leading", "leading", true);
          copyNumber("baselineShift", "baselineShift", true);
          [
            "useAutoLeading",
            "fauxBold",
            "fauxItalic",
            "ligatures"
          ].forEach(copyBoolean);
          ["autoKerning", "capitalization", "baseline", "antiAliasMethod", "underline", "strikeThrough"].forEach((key) => {
            try {
              if (character[key] != null) {
                characterStyle[key] = String(character[key]).split(".").pop().toUpperCase();
              }
            } catch (_) {}
          });
          try {
            const font = character.font;
            if (font)
              characterStyle.fontPostScript = String(font);
          } catch (_) {}
        });
        const parsed = parseLayerEffectsDescriptorToStyle(effectsDesc, state.activeConfig);
        if (parsed)
          state.activeConfig = parsed;
        Object.assign(state.activeConfig.typography, characterStyle);
        if (!parsed && Object.keys(characterStyle).length === 0) {
          return showToast("The selected layer has no readable character style or Layer Effects.", "info");
        }
        syncControlsFromConfig();
        schedulePreviewRefresh();
        showToast("Copied Character and Layer Style from active Photoshop layer.", "success");
      } catch (err) {
        showToast(err.message || "Failed to read layer style.", "error");
      }
    }
    const grabBtn = document.getElementById("btn-grab-ps-style");
    if (grabBtn)
      grabBtn.addEventListener("click", copyLayerStyleFromActive);
    const copyStyleBtn = document.getElementById("btn-copy-layer-style");
    if (copyStyleBtn)
      copyStyleBtn.addEventListener("click", copyLayerStyleFromActive);
    el2.warpStyle.addEventListener("change", (e) => {
      const val = e.target.value;
      state.activeConfig.warp.style = val;
      state.activeConfig.warp.mode = getWarpModeInfo(val).mode;
      syncControlsFromConfig("warp");
      syncUxpSelectLabels();
      schedulePreviewRefresh();
    });
    document.querySelectorAll("#warp-direction-bar .seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.activeConfig.warp.direction = btn.dataset.dir;
        syncControlsFromConfig("warp");
        schedulePreviewRefresh();
      });
    });
    el2.warpBend.addEventListener("input", (e) => {
      state.activeConfig.warp.bend = Number(e.target.value);
      el2.warpBendVal.textContent = `${e.target.value}%`;
      schedulePreviewRefresh();
    });
    el2.warpHdist.addEventListener("input", (e) => {
      state.activeConfig.warp.horizontalDistortion = Number(e.target.value);
      el2.warpHdistVal.textContent = `${e.target.value}%`;
      schedulePreviewRefresh();
    });
    el2.warpVdist.addEventListener("input", (e) => {
      state.activeConfig.warp.verticalDistortion = Number(e.target.value);
      el2.warpVdistVal.textContent = `${e.target.value}%`;
      schedulePreviewRefresh();
    });
    document.getElementById("btn-reset-warp").addEventListener("click", () => {
      state.activeConfig.warp = { style: "none", mode: "native", bend: 0, horizontalDistortion: 0, verticalDistortion: 0, direction: "horizontal" };
      syncControlsFromConfig("warp");
      syncUxpSelectLabels();
      schedulePreviewRefresh();
    });
    document.getElementById("btn-apply-warp").addEventListener("click", async () => {
      refreshPhotoshopStatus();
      if (!state.psContext.ok)
        return showToast(state.psContext.message, "error");
      try {
        await runInModal("TeksT: Apply Warp", async () => {
          await applyWarpToTextLayer(state.psContext.textLayers[0], state.activeConfig.warp);
        });
        showToast("Warp applied non-destructively.", "success");
      } catch (err) {
        showToast(err.message, "error");
      }
    });
    el2.fontSize.addEventListener("input", (e) => {
      state.activeConfig.typography.fontSize = Number(e.target.value);
      if (el2.fontSizeVal)
        el2.fontSizeVal.textContent = `${e.target.value}pt`;
      schedulePreviewRefresh();
    });
    el2.tracking.addEventListener("input", (e) => {
      state.activeConfig.typography.tracking = Number(e.target.value);
      if (el2.trackingVal)
        el2.trackingVal.textContent = e.target.value;
      schedulePreviewRefresh();
    });
    el2.hScale.addEventListener("input", (e) => {
      state.activeConfig.typography.horizontalScale = Number(e.target.value);
      if (el2.hScaleVal)
        el2.hScaleVal.textContent = `${e.target.value}%`;
      schedulePreviewRefresh();
    });
    el2.vScale.addEventListener("input", (e) => {
      state.activeConfig.typography.verticalScale = Number(e.target.value);
      if (el2.vScaleVal)
        el2.vScaleVal.textContent = `${e.target.value}%`;
      schedulePreviewRefresh();
    });
    el2.leading.addEventListener("input", (e) => {
      state.activeConfig.typography.leading = Number(e.target.value);
      state.activeConfig.typography.useAutoLeading = false;
      el2.autoLeading.checked = false;
      if (el2.leadingVal)
        el2.leadingVal.textContent = `${e.target.value}pt`;
      schedulePreviewRefresh();
    });
    el2.autoLeading.addEventListener("change", (e) => {
      state.activeConfig.typography.useAutoLeading = e.target.checked;
      el2.leading.disabled = e.target.checked;
      schedulePreviewRefresh();
    });
    el2.baselineShift.addEventListener("input", (e) => {
      state.activeConfig.typography.baselineShift = Number(e.target.value);
      if (el2.baselineShiftVal)
        el2.baselineShiftVal.textContent = `${e.target.value}pt`;
      schedulePreviewRefresh();
    });
    [
      [el2.fauxBold, "fauxBold"],
      [el2.fauxItalic, "fauxItalic"],
      [el2.ligatures, "ligatures"]
    ].forEach(([input, key]) => {
      input.addEventListener("change", (e) => {
        state.activeConfig.typography[key] = e.target.checked;
        schedulePreviewRefresh();
      });
    });
    el2.capitalization.addEventListener("change", (e) => {
      state.activeConfig.typography.capitalization = e.target.value;
      schedulePreviewRefresh();
    });
    [
      [el2.autoKerning, "autoKerning"],
      [el2.antiAlias, "antiAliasMethod"],
      [el2.underline, "underline"],
      [el2.strikeThrough, "strikeThrough"]
    ].forEach(([input, key]) => {
      input.addEventListener("change", (e) => {
        state.activeConfig.typography[key] = e.target.value;
        schedulePreviewRefresh();
      });
    });
    el2.baseline.addEventListener("change", (e) => {
      state.activeConfig.typography.baseline = e.target.value;
      schedulePreviewRefresh();
    });
    const toggleMap = {
      "toggle-faux-bold": "style-faux-bold",
      "toggle-faux-italic": "style-faux-italic",
      "toggle-ligatures": "style-ligatures"
    };
    Object.keys(toggleMap).forEach((btnId) => {
      const btn = document.getElementById(btnId);
      const inputId = toggleMap[btnId];
      if (!btn)
        return;
      btn.addEventListener("click", () => {
        const input = document.getElementById(inputId);
        if (input) {
          input.checked = !input.checked;
          input.dispatchEvent(new Event("change", { bubbles: true }));
        }
        btn.setAttribute("aria-pressed", btn.getAttribute("aria-pressed") === "true" ? "false" : "true");
        if (btn.getAttribute("aria-pressed") === "true") {
          btn.classList.remove("bg-light-surface-container-low", "dark:bg-dark-surface-container-low", "border-transparent", "text-light-on-surface-variant", "dark:text-dark-on-surface-variant");
          btn.classList.add("bg-light-surface-dim", "dark:bg-dark-surface-dim", "border-light-outline", "dark:border-dark-outline", "text-light-on-surface", "dark:text-dark-on-surface");
        } else {
          btn.classList.add("bg-light-surface-container-low", "dark:bg-dark-surface-container-low", "border-transparent", "text-light-on-surface-variant", "dark:text-dark-on-surface-variant");
          btn.classList.remove("bg-light-surface-dim", "dark:bg-dark-surface-dim", "border-light-outline", "dark:border-dark-outline", "text-light-on-surface", "dark:text-dark-on-surface");
        }
      });
    });
    ["toggle-all-caps", "toggle-small-caps"].forEach((btnId) => {
      const btn = document.getElementById(btnId);
      if (!btn)
        return;
      btn.addEventListener("click", () => {
        const mode = btn.getAttribute("data-cap-mode");
        const cur = state.activeConfig.typography.capitalization || (state.activeConfig.typography.allCaps ? "ALLCAPS" : "NORMAL");
        const next = cur === mode ? "NORMAL" : mode;
        state.activeConfig.typography.capitalization = next;
        if (el2.capitalization)
          el2.capitalization.value = next;
        syncIconToggleStates(state.activeConfig);
        schedulePreviewRefresh();
      });
    });
    ["toggle-super", "toggle-sub"].forEach((btnId) => {
      const btn = document.getElementById(btnId);
      if (!btn)
        return;
      btn.addEventListener("click", () => {
        const mode = btn.getAttribute("data-base-mode");
        const cur = state.activeConfig.typography.baseline || "NORMAL";
        const next = cur === mode ? "NORMAL" : mode;
        state.activeConfig.typography.baseline = next;
        if (el2.baseline)
          el2.baseline.value = next;
        syncIconToggleStates(state.activeConfig);
        schedulePreviewRefresh();
      });
    });
    document.querySelectorAll("#fill-type-bar .seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.activeConfig.fill.type = btn.dataset.fill;
        syncControlsFromConfig("appearance");
        schedulePreviewRefresh();
      });
    });
    el2.fillSolidColor.addEventListener("input", (e) => {
      state.activeConfig.fill.solidColor = e.target.value;
      schedulePreviewRefresh();
    });
    el2.gradStop0.addEventListener("input", (e) => {
      state.activeConfig.fill.stops[0].color = e.target.value;
      schedulePreviewRefresh();
    });
    el2.gradStop1.addEventListener("input", (e) => {
      const last = state.activeConfig.fill.stops.length - 1;
      state.activeConfig.fill.stops[last].color = e.target.value;
      schedulePreviewRefresh();
    });
    el2.gradAngle.addEventListener("input", (e) => {
      state.activeConfig.fill.angle = Number(e.target.value);
      el2.gradAngleVal.textContent = `${e.target.value}°`;
      schedulePreviewRefresh();
    });
    el2.strokeEnabled.addEventListener("change", (e) => {
      state.activeConfig.stroke.enabled = e.target.checked;
      schedulePreviewRefresh();
    });
    el2.strokeColor.addEventListener("input", (e) => {
      state.activeConfig.stroke.color = e.target.value;
      schedulePreviewRefresh();
    });
    el2.strokeWidth.addEventListener("input", (e) => {
      state.activeConfig.stroke.width = Number(e.target.value);
      el2.strokeWidthVal.textContent = `${e.target.value}px`;
      schedulePreviewRefresh();
    });
    el2.strokeMulti.addEventListener("change", (e) => {
      state.activeConfig.stroke.multiStroke = e.target.checked;
      el2.strokeMultiControls.style.display = e.target.checked ? "flex" : "none";
      schedulePreviewRefresh();
    });
    el2.strokeSecColor.addEventListener("input", (e) => {
      state.activeConfig.stroke.secondaryColor = e.target.value;
      schedulePreviewRefresh();
    });
    el2.strokeSecWidth.addEventListener("input", (e) => {
      state.activeConfig.stroke.secondaryWidth = Number(e.target.value);
      el2.strokeSecWidthVal.textContent = `${e.target.value}px`;
      schedulePreviewRefresh();
    });
    el2.shadowEnabled.addEventListener("change", (e) => {
      state.activeConfig.shadow.dropShadow.enabled = e.target.checked;
      schedulePreviewRefresh();
    });
    el2.shadowColor.addEventListener("input", (e) => {
      state.activeConfig.shadow.dropShadow.color = e.target.value;
      schedulePreviewRefresh();
    });
    el2.shadowDist.addEventListener("input", (e) => {
      state.activeConfig.shadow.dropShadow.distance = Number(e.target.value);
      el2.shadowDistVal.textContent = `${e.target.value}px`;
      schedulePreviewRefresh();
    });
    el2.shadowBlur.addEventListener("input", (e) => {
      state.activeConfig.shadow.dropShadow.blur = Number(e.target.value);
      el2.shadowBlurVal.textContent = `${e.target.value}px`;
      schedulePreviewRefresh();
    });
    el2.fxOuterGlow.addEventListener("change", (e) => {
      state.activeConfig.effects.outerGlow.enabled = e.target.checked;
      schedulePreviewRefresh();
    });
    el2.fxInnerGlow.addEventListener("change", (e) => {
      state.activeConfig.effects.innerGlow.enabled = e.target.checked;
    });
    el2.fxBevel.addEventListener("change", (e) => {
      state.activeConfig.effects.bevelEmboss.enabled = e.target.checked;
    });
    el2.fxSatin.addEventListener("change", (e) => {
      state.activeConfig.effects.satin.enabled = e.target.checked;
    });
    el2.fontSearchInput.addEventListener("input", (e) => {
      state.fontQuery = e.target.value;
      if (state.fontSearchTimer)
        clearTimeout(state.fontSearchTimer);
      state.fontSearchTimer = setTimeout(() => {
        state.fontSearchTimer = null;
        refreshFontPanel();
      }, 160);
    });
    el2.fontDeviceSelect.addEventListener("change", (e) => {
      const selectedOpt = e.target.selectedOptions?.[0];
      if (!selectedOpt || !selectedOpt.value)
        return;
      state.activeConfig.typography.fontPostScript = selectedOpt.value;
      const family = selectedOpt.dataset.family || selectedOpt.textContent;
      state.activeConfig.typography.fontFamily = family;
      el2.fontStatusBanner.className = "font-status-text flex-1 min-w-0 text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant";
      el2.fontStatusBanner.textContent = `Installed in Photoshop: ${family} (${selectedOpt.value}).`;
      if (el2.fontStatusDot)
        el2.fontStatusDot.className = "font-status-dot is-ready shrink-0";
      schedulePreviewRefresh();
      syncUxpSelectLabels();
    });
    document.getElementById("btn-download-missing-fonts").addEventListener("click", async () => {
      const missing = state.fontCheckResult && state.fontCheckResult.missing || [];
      if (missing.length === 0) {
        return showToast("All preset font faces are already installed in Photoshop.", "success");
      }
      showMissingState(missing, downloadedFontPostScripts());
      openModal();
    });
    const startupFontReview = document.getElementById("btn-font-startup-review");
    if (startupFontReview)
      startupFontReview.addEventListener("click", async () => {
        if (state.fontCheckResult && state.fontCheckResult.error) {
          await runFontCheckAgain();
          return;
        }
        const missing = state.fontCheckResult && state.fontCheckResult.missing || [];
        showMissingState(missing, downloadedFontPostScripts());
        openModal();
      });
    document.getElementById("btn-choose-font-file").addEventListener("click", async () => {
      try {
        const picked = await pickLocalFontFile();
        if (picked) {
          showToast(`Selected ${picked.name}. Install via OS Font Manager, then Refresh Fonts.`);
        }
      } catch (err) {
        showToast(err.message, "error");
      }
    });
    document.getElementById("btn-refresh-fonts").addEventListener("click", async () => {
      await runFontCheckAgain();
    });
    const fmClose = document.getElementById("btn-font-manager-close");
    if (fmClose)
      fmClose.addEventListener("click", () => {
        if (state.fontDownloadController) {
          state.fontDownloadCancel = true;
          state.fontDownloadController.abort();
        }
        closeModal();
        showToast("Skipped font check. Some presets may show Missing Font.", "info");
      });
    const fmSkip = document.getElementById("btn-font-skip");
    if (fmSkip)
      fmSkip.addEventListener("click", () => {
        closeModal();
        showToast("Skipped for now. Install fonts later via Fonts tab.", "info");
      });
    const fmDownloadAll = document.getElementById("btn-font-download-all");
    if (fmDownloadAll)
      fmDownloadAll.addEventListener("click", async () => {
        await runFontDownloadAll();
      });
    const fmCancel = document.getElementById("btn-font-cancel");
    if (fmCancel)
      fmCancel.addEventListener("click", () => {
        state.fontDownloadCancel = true;
        if (state.fontDownloadController)
          state.fontDownloadController.abort();
      });
    const fmMissingList = document.getElementById("font-manager-list");
    if (fmMissingList)
      fmMissingList.addEventListener("click", async (event) => {
        const button = event.target && event.target.closest ? event.target.closest(".font-card-download") : null;
        if (!button || button.disabled)
          return;
        const family = button.getAttribute("data-font-family");
        const dependency = (state.fontCheckResult && state.fontCheckResult.missing || []).find((item) => item.family === family);
        if (dependency)
          await runFontDownloadAll([dependency]);
      });
    const fmChoose = document.getElementById("btn-font-choose-folder");
    if (fmChoose)
      fmChoose.addEventListener("click", async () => {
        await runFontExportPackage();
      });
    const fmGuide = document.getElementById("btn-font-install-guide");
    if (fmGuide)
      fmGuide.addEventListener("click", () => {
        showToast("Open the exported folder and run Install_Fonts.bat manually.", "info");
      });
    const fmCheckAgain = document.getElementById("btn-font-check-again");
    if (fmCheckAgain)
      fmCheckAgain.addEventListener("click", async () => {
        await runFontCheckAgain();
      });
    const fmDownloadMissing = document.getElementById("btn-font-download-missing");
    if (fmDownloadMissing)
      fmDownloadMissing.addEventListener("click", async () => {
        await runFontDownloadAll();
      });
    const fmLaunch = document.getElementById("btn-font-launch");
    if (fmLaunch)
      fmLaunch.addEventListener("click", () => {
        closeModal();
      });
    const fmLaunchComplete = document.getElementById("btn-font-launch-complete");
    if (fmLaunchComplete)
      fmLaunchComplete.addEventListener("click", () => {
        closeModal();
      });
    document.getElementById("btn-refresh-doc").addEventListener("click", refreshPhotoshopStatus);
    document.getElementById("btn-apply-selected").addEventListener("click", () => applyToLayers({ createCopy: false, multi: false }));
    const multiBtn2 = document.getElementById("btn-apply-multi");
    if (multiBtn2)
      multiBtn2.addEventListener("click", () => applyToLayers({ createCopy: false, multi: true }));
  }
  async function runFontDownloadAll(selectedDependencies) {
    if (state.fontDownloadBusy)
      return;
    const missing = state.fontCheckResult && state.fontCheckResult.missing || [];
    const requested = selectedDependencies || missing;
    const pending = requested.filter((dependency) => !state.fontDownloads.has(fontDownloadKey(dependency)));
    if (pending.length === 0) {
      showCompleteState("The selected font files are already downloaded. They are not installed yet.");
      return;
    }
    state.fontDownloadBusy = true;
    state.fontDownloadCancel = false;
    state.fontDownloadController = typeof AbortController === "function" ? new AbortController : null;
    showDownloadingState();
    const rows = pending.map((d) => ({ family: d.family, filename: d.filename, status: "waiting" }));
    let done = 0;
    updateProgress(rows, done, pending.length);
    setCancelEnabled(true);
    try {
      for (let i = 0;i < pending.length; i += 1) {
        if (state.fontDownloadCancel)
          break;
        rows[i].status = "downloading";
        updateProgress(rows, done, pending.length);
        try {
          const result = await downloadFontDependency(pending[i], {
            signal: state.fontDownloadController && state.fontDownloadController.signal,
            onProgress: (loaded, totalBytes) => {
              const progress = totalBytes > 0 ? Math.min(1, loaded / totalBytes) : 0;
              rows[i].progressPct = Math.round(progress * 100);
              const now = Date.now();
              if (now - (rows[i].lastProgressUpdate || 0) >= 100 || progress === 1) {
                rows[i].lastProgressUpdate = now;
                updateProgress(rows, done, pending.length, progress);
              }
            }
          });
          pending[i].bytes = result.size;
          pending[i].checksum = result.checksum;
          state.fontDownloads.set(fontDownloadKey(pending[i]), {
            bytes: result.bytes,
            licenseText: result.licenseText,
            checksum: result.checksum
          });
          rows[i].status = "done";
        } catch (err) {
          rows[i].status = state.fontDownloadCancel ? "cancelled" : "error";
          rows[i].error = state.fontDownloadCancel ? "Cancelled" : err && err.message ? err.message : "Download failed";
        }
        done += 1;
        updateProgress(rows, done, pending.length);
      }
      if (state.fontDownloadCancel) {
        showToast("Download cancelled. Completed font files are retained for export.", "info");
        showMissingState(missing, downloadedFontPostScripts());
        return;
      }
      const failed = rows.filter((row) => row.status === "error");
      if (failed.length) {
        showMissingState(missing, downloadedFontPostScripts());
        showToast("Downloaded " + (pending.length - failed.length) + "/" + pending.length + " font(s). " + failed[0].family + ": " + failed[0].error, "error");
        return;
      }
      const title = pending.length === 1 ? pending[0].family + " downloaded and verified; it is not installed yet." : pending.length + " font files downloaded and verified; they are not installed yet.";
      showCompleteState(title);
    } finally {
      state.fontDownloadController = null;
      state.fontDownloadBusy = false;
      setCancelEnabled(false);
    }
  }
  async function runFontExportPackage() {
    const deps = (state.fontDependencies || []).filter((dependency) => state.fontDownloads.has(fontDownloadKey(dependency))).map((dependency) => {
      const download = state.fontDownloads.get(fontDownloadKey(dependency));
      return {
        ...dependency,
        downloadedBytes: download.bytes,
        licenseText: download.licenseText,
        checksum: download.checksum
      };
    });
    if (!deps.length) {
      showToast("Download at least one missing font before exporting a package.", "error");
      return;
    }
    let folder;
    try {
      folder = await pickTargetFolder();
    } catch (err) {
      showToast(err && err.message ? err.message : "Could not open the folder picker.", "error");
      return;
    }
    if (!folder) {
      showToast("No folder selected.", "info");
      return;
    }
    showToast("Exporting font package...");
    try {
      const res = await exportFontPackage(deps, folder);
      if (res && res.ok) {
        showToast(`Exported ${res.copied} font(s) to "${res.folderName}".`, "success");
      } else {
        const details = res && res.errors && res.errors.length ? " " + res.errors[0] : "";
        showToast((res && res.error || "Export failed.") + details, "error");
      }
    } catch (err) {
      showToast(err && err.message ? err.message : "Export failed.", "error");
    }
  }
  async function runFontCheckAgain() {
    const inventory = getFontInventory();
    if (inventory.error) {
      state.fontCheckResult = {
        dependencies: state.fontDependencies,
        installed: [],
        missing: [],
        allInstalled: false,
        error: inventory.error
      };
      state.fontCheckDone = true;
      updateFontStartupStatus();
      showToast("Could not read Photoshop's installed fonts: " + inventory.error, "error");
      return;
    }
    state.installedFonts = inventory.installedFonts;
    state.deviceFonts = inventory.deviceFonts;
    state.fontOptionsKey = null;
    rebuildDeviceFontLookup();
    refreshFontPanel();
    const snapshot = inventory.fontSnapshot;
    const snap = snapshot && snapshot.length ? snapshot : Array.from(state.installedFonts).map((f) => ({ family: f, postScriptName: f }));
    const result = checkFontDependencies(state.fontDependencies, snap);
    state.fontCheckResult = result;
    state.fontCheckDone = true;
    updateFontStartupStatus();
    const stillMissing = result.missing || [];
    if (result.allInstalled) {
      showCheckState(true, result.installed, []);
      showToast("All required fonts are installed!", "success");
    } else {
      showCheckState(false, result.installed, stillMissing);
      showToast(stillMissing.length + " font(s) still missing.", "info");
    }
  }
  function setupUxpSelects() {
    if (!state.isUxp)
      return;
    document.querySelectorAll("select").forEach((select) => {
      if (!select || select.dataset.uxpSelect === "1")
        return;
      if (select.classList.contains("hidden"))
        return;
      select.dataset.uxpSelect = "1";
      const wrapper = document.createElement("div");
      const kind = select.id === "warp-style-select" ? "warp" : select.id === "font-device-select" ? "font" : "default";
      wrapper.className = `uxp-select uxp-select-${kind}`;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "uxp-select-btn";
      const label = document.createElement("span");
      label.className = "uxp-select-label";
      const caret = document.createElement("span");
      caret.className = "uxp-select-caret";
      caret.textContent = "▾";
      btn.appendChild(label);
      btn.appendChild(caret);
      const list = document.createElement("div");
      list.className = "uxp-select-list";
      list.setAttribute("role", "listbox");
      if (kind === "font" || kind === "warp") {
        list._tekstScrollController = installPanelScroll(list);
      }
      wrapper.appendChild(btn);
      wrapper.appendChild(list);
      select.classList.add("uxp-native-select-hidden");
      if (select.parentNode)
        select.parentNode.insertBefore(wrapper, select.nextSibling);
      const syncLabel = () => {
        const opt = select.options ? select.options[select.selectedIndex] : null;
        label.textContent = opt ? opt.textContent : "";
        btn.setAttribute("aria-label", `${select.getAttribute("aria-label") || select.id}: ${label.textContent}`);
        if (!list.classList.contains("is-open"))
          return;
        list.querySelectorAll(".uxp-select-option").forEach((item) => {
          const selected = item.dataset.value === select.value;
          item.classList.toggle("is-selected", selected);
          item.setAttribute("aria-selected", selected ? "true" : "false");
          const indicator = item.querySelector(".uxp-select-option-indicator");
          if (indicator)
            indicator.textContent = selected ? "✓" : "";
        });
      };
      const close = () => {
        const wasOpen = list.classList.contains("is-open");
        list.classList.remove("is-open");
        list.classList.remove("opens-up");
        wrapper.classList.remove("is-open");
        if (wrapper.parentNode)
          wrapper.parentNode.classList.remove("uxp-select-host-open");
        btn.setAttribute("aria-expanded", "false");
        if (wasOpen && list._tekstScrollController)
          list._tekstScrollController.reset();
        if (wasOpen)
          invalidatePanelScroll();
      };
      const renderOptions = () => {
        const opts = select.options ? Array.prototype.slice.call(select.options) : [];
        const visibleOpts = kind === "font" ? opts.filter((opt) => opt.value) : opts;
        const key = JSON.stringify(opts.map((opt) => [opt.value, opt.textContent, opt.dataset.family || ""]));
        if (wrapper._optionKey === key)
          return;
        list.innerHTML = "";
        const fragment = document.createDocumentFragment();
        if (kind === "font") {
          const heading = document.createElement("div");
          heading.className = "uxp-select-list-heading";
          heading.textContent = `Photoshop fonts · ${visibleOpts.length}`;
          fragment.appendChild(heading);
        }
        let previousGroup = "";
        visibleOpts.forEach((opt) => {
          let group = "";
          if (kind === "warp") {
            group = getWarpModeInfo(opt.value).mode === "custom" ? "Custom Warp" : "Photoshop Warp";
            if (group !== previousGroup) {
              const heading = document.createElement("div");
              heading.className = "uxp-select-group-heading";
              heading.textContent = group;
              fragment.appendChild(heading);
              previousGroup = group;
            }
          }
          const item = document.createElement("button");
          item.type = "button";
          item.className = "uxp-select-option";
          item.setAttribute("role", "option");
          item.dataset.value = opt.value;
          item.title = opt.textContent;
          const indicator = document.createElement("span");
          indicator.className = "uxp-select-option-indicator";
          indicator.setAttribute("aria-hidden", "true");
          item.appendChild(indicator);
          const copy = document.createElement("span");
          copy.className = "uxp-select-option-copy";
          const title = document.createElement("span");
          title.className = "uxp-select-option-title";
          if (kind === "font") {
            const parts = opt.textContent.split(" — ");
            title.textContent = parts[1] ? `${parts[0]} · ${parts[1]}` : parts[0] || opt.textContent;
            const sample = document.createElement("span");
            sample.className = "uxp-select-font-sample";
            sample.textContent = "Aa · ";
            const family = String(opt.dataset.family || "").trim();
            sample.style.fontFamily = family ? `"${family.replace(/\\/g, "\\\\").replace(/"/g, "\\\"")}"` : "sans-serif";
            item.appendChild(sample);
          } else {
            title.textContent = kind === "warp" ? `${opt.textContent} · ${group === "Custom Warp" ? "Editable custom transform" : "Photoshop envelope"}` : opt.textContent;
          }
          copy.appendChild(title);
          item.appendChild(copy);
          item.addEventListener("click", (event) => {
            event.stopPropagation();
            select.value = opt.value;
            select.dispatchEvent(new Event("change", { bubbles: true }));
            syncLabel();
            close();
          });
          fragment.appendChild(item);
        });
        if (visibleOpts.length === 0) {
          const empty = document.createElement("div");
          empty.className = "uxp-select-empty";
          empty.textContent = kind === "font" ? "No matching fonts. Try another search." : "No options available.";
          fragment.appendChild(empty);
        }
        list.appendChild(fragment);
        wrapper._optionKey = key;
        syncLabel();
      };
      const open = () => {
        const endOpen = perfMeasure(`uxpSelectOpen:${kind}`);
        try {
          closeAllUxpSelects();
          renderOptions();
          if (list._tekstScrollController)
            list._tekstScrollController.invalidate();
          list.classList.add("is-open");
          wrapper.classList.add("is-open");
          if (wrapper.parentNode)
            wrapper.parentNode.classList.add("uxp-select-host-open");
          btn.setAttribute("aria-expanded", "true");
          syncLabel();
          invalidatePanelScroll();
        } finally {
          endOpen();
        }
      };
      btn.setAttribute("aria-haspopup", "listbox");
      btn.setAttribute("aria-expanded", "false");
      btn.addEventListener("click", (event) => {
        event.stopPropagation();
        if (list.classList.contains("is-open"))
          close();
        else
          open();
      });
      wrapper._syncUxpLabel = syncLabel;
      syncLabel();
    });
    document.removeEventListener("click", closeAllUxpSelects);
    document.addEventListener("click", closeAllUxpSelects);
  }
  function closeAllUxpSelects() {
    let closedAny = false;
    document.querySelectorAll(".uxp-select-list.is-open").forEach((list) => {
      list.classList.remove("is-open");
      list.classList.remove("opens-up");
      if (list.parentNode)
        list.parentNode.classList.remove("is-open");
      if (list.parentNode && list.parentNode.parentNode) {
        list.parentNode.parentNode.classList.remove("uxp-select-host-open");
      }
      if (list._tekstScrollController)
        list._tekstScrollController.reset();
      const btn = list.parentNode && list.parentNode.querySelector(".uxp-select-btn");
      if (btn)
        btn.setAttribute("aria-expanded", "false");
      closedAny = true;
    });
    if (closedAny)
      invalidatePanelScroll();
  }
  function syncUxpSelectLabels() {
    document.querySelectorAll(".uxp-select").forEach((wrapper) => {
      if (typeof wrapper._syncUxpLabel === "function")
        wrapper._syncUxpLabel();
    });
  }
  function syncWarpPresets() {
    if (!el2.warpStyle)
      return;
    const val = el2.warpStyle.value;
    document.querySelectorAll("[data-warp-preset]").forEach((btn) => {
      const active = btn.dataset.warpPreset === val;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", active ? "true" : "false");
    });
    if (el2.warpStyleCaption) {
      const mode = getWarpModeInfo(val).mode;
      setCtlText(el2.warpStyleCaption, mode === "custom" ? "Custom" : val === "none" ? "None" : "Photoshop");
    }
  }
  function setupWarpPresets() {
    document.querySelectorAll("[data-warp-preset]").forEach((btn) => {
      btn.addEventListener("click", () => {
        el2.warpStyle.value = btn.dataset.warpPreset;
        el2.warpStyle.dispatchEvent(new Event("change", { bubbles: true }));
      });
    });
    syncWarpPresets();
  }
  async function init() {
    const endInit = perfMeasure("panelInit");
    document.documentElement.classList.add("dark");
    try {
      state.isUxp = typeof globalThis !== "undefined" && typeof globalThis.require === "function" || typeof window !== "undefined" && typeof window.require === "function";
    } catch (_) {
      state.isUxp = false;
    }
    if (state.isUxp)
      document.documentElement.classList.add("is-uxp");
    cacheElements();
    bindEvents();
    if (state.isUxp) {
      try {
        state.panelScroll = installPanelScroll(el2.panelContent);
      } catch (err) {
        console.warn("TeksT scroll smoothing unavailable:", err);
      }
    }
    hydrateIcons(document);
    setupUxpSelects();
    setupWarpPresets();
    try {
      const supportsGap = window.CSS && typeof window.CSS.supports === "function" && window.CSS.supports("gap", "1px");
      if (state.isUxp || !supportsGap)
        document.documentElement.classList.add("no-flex-gap");
    } catch (_) {
      document.documentElement.classList.add("no-flex-gap");
    }
    updatePanelLayout();
    window.addEventListener("resize", schedulePanelLayout);
    const fontInventory = getFontInventory();
    state.installedFonts = fontInventory.installedFonts;
    state.deviceFonts = fontInventory.deviceFonts;
    rebuildDeviceFontLookup();
    const endPresetLoad = perfMeasure("presetLoad");
    state.builtInPresets = await loadBuiltInPresets();
    endPresetLoad();
    clearThumbCache();
    state.allPresets = getAllPresets(state.builtInPresets);
    state.customFolders = loadCustomFolders();
    state.hiddenFolders = new Set(loadHiddenFolders());
    try {
      state.fontDependencies = collectFontDependencies(state.allPresets);
      if (fontInventory.error)
        throw new Error(fontInventory.error);
      const snapshot = fontInventory.fontSnapshot;
      const snap = snapshot && snapshot.length ? snapshot : Array.from(state.installedFonts).map((f) => ({ family: f, postScriptName: f }));
      state.fontCheckResult = checkFontDependencies(state.fontDependencies, snap);
      state.fontCheckDone = true;
      updateFontStartupStatus();
      const missingSet = new Set((state.fontCheckResult.missing || []).map((d) => `${d.family.toLowerCase()}|${d.postScript.toLowerCase()}`));
      for (const dep of state.fontDependencies) {
        dep.missing = missingSet.has(`${dep.family.toLowerCase()}|${dep.postScript.toLowerCase()}`);
      }
    } catch (err) {
      console.error("TeksT font dependency check failed:", err);
      state.fontCheckResult = {
        dependencies: state.fontDependencies,
        installed: [],
        missing: [],
        allInstalled: false,
        error: String(err && err.message ? err.message : err)
      };
      state.fontCheckDone = true;
      updateFontStartupStatus();
      showToast("Could not verify installed Photoshop fonts. Refresh Fonts and check the font status before applying.", "error");
    }
    if (state.fontCheckResult && state.fontCheckResult.missing && state.fontCheckResult.missing.length > 0) {
      showMissingState(state.fontCheckResult.missing, downloadedFontPostScripts());
      openModal();
    }
    const prefs = loadPrefs();
    const initialPreset = state.allPresets.find((p) => p.id === prefs.lastPresetId) || state.allPresets[0];
    if (initialPreset) {
      try {
        selectPreset(initialPreset);
      } catch (err) {
        console.error("TeksT preset init failed:", err);
      }
    }
    try {
      renderPresetFolders();
    } catch (err) {
      console.error("TeksT library init failed:", err);
    }
    try {
      refreshPhotoshopStatus();
    } catch (err) {
      console.error("TeksT status init failed:", err);
    }
    try {
      state.selectionUnsubscribe = subscribeSelectionChanges(() => {
        try {
          if (state.isApplying)
            return;
          if (state.statusRefreshTimer)
            return;
          const elapsed = Date.now() - (state.lastStatusRefresh || 0);
          const delay = Math.max(0, 400 - elapsed);
          state.statusRefreshTimer = setTimeout(() => {
            state.statusRefreshTimer = null;
            try {
              refreshPhotoshopStatus();
            } catch (err) {
              try {
                console.warn("TeksT status refresh failed:", err && err.message ? err.message : err);
              } catch (_) {}
            }
          }, delay);
        } catch (err) {
          try {
            console.warn("TeksT selection callback failed:", err && err.message ? err.message : err);
          } catch (_) {}
        }
      });
    } catch (err) {
      console.error("TeksT selection listener failed:", err);
    }
    endInit();
    if (perfEnabled()) {
      setTimeout(() => {
        try {
          perfReport();
        } catch (_) {}
      }, 2000);
    }
  }
  function teardownPanel() {
    state.fontDownloadCancel = true;
    if (state.fontDownloadController)
      state.fontDownloadController.abort();
    state.fontDownloadController = null;
    state.fontDownloads.clear();
    try {
      if (state.selectionUnsubscribe)
        state.selectionUnsubscribe();
    } catch (_) {}
    state.selectionUnsubscribe = null;
    try {
      if (state.statusRefreshTimer)
        clearTimeout(state.statusRefreshTimer);
    } catch (_) {}
    state.statusRefreshTimer = null;
    try {
      if (state.fontSearchTimer)
        clearTimeout(state.fontSearchTimer);
    } catch (_) {}
    state.fontSearchTimer = null;
    try {
      if (state.libraryRenderTimer)
        clearTimeout(state.libraryRenderTimer);
    } catch (_) {}
    state.libraryRenderTimer = null;
    cancelFrame(state.previewRefreshTimer);
    state.previewRefreshTimer = null;
    try {
      if (state.previewSettleTimer)
        clearTimeout(state.previewSettleTimer);
    } catch (_) {}
    state.previewSettleTimer = null;
    cancelFrame(state.sampleGrowHandle);
    state.sampleGrowHandle = null;
    try {
      if (state.panelScroll)
        state.panelScroll.destroy();
    } catch (_) {}
    state.panelScroll = null;
    document.querySelectorAll(".uxp-select-list").forEach((list) => {
      if (list._tekstScrollController)
        list._tekstScrollController.destroy();
      list._tekstScrollController = null;
    });
    clearThumbCache();
    cardCache.clear();
  }
  window.addEventListener("unload", teardownPanel);
  init().catch((err) => {
    console.error("TeksT init failure:", err);
    const label = document.getElementById("layer-status-label");
    if (label)
      label.textContent = "TeksT error: " + (err && err.message ? err.message : String(err));
    const toast = document.getElementById("toast-banner");
    if (toast) {
      toast.textContent = "TeksT failed to start: " + (err && err.message ? err.message : String(err));
      toast.className += " is-visible is-error";
    }
  });
})();
