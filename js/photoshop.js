/**
 * TeksT Photoshop Bridge
 * Handles document validation, active text layer detection, executeAsModal,
 * non-destructive styled copies, layer grouping, and history suspension.
 */

const _uxpRequire = (name) => {
  try {
    const nativeRequire = typeof globalThis !== "undefined" ? globalThis.require : null;
    if (typeof nativeRequire === "function") return nativeRequire(name);
    if (typeof window !== "undefined" && typeof window.require === "function") return window.require(name);
  } catch (_) {}
  return {};
};
const { app, core, action, constants, imaging } = _uxpRequire("photoshop");

import { perfMeasure, instrumentHost } from "./perf.js";

// Profiling only: wraps batchPlay / executeAsModal when profiling is enabled.
instrumentHost(action, core);

export function getImagingApi() {
  if (imaging) return imaging;
  const ps = _uxpRequire("photoshop");
  return ps.imaging || null;
}

export function isPhotoshopRuntime() {
  if (app && core && action) return true;
  const photoshop = _uxpRequire("photoshop");
  return Boolean(photoshop.app && photoshop.core && photoshop.action);
}

/**
 * Reads the Photoshop state the panel needs, timed so the profiler can report
 * how long a Text Layer read really takes on the host.
 */
export function getPhotoshopContext() {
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
      // Drop stale references Photoshop may still report for deleted layers.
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
  // Read the FULL text contents (including every newline / paragraph break) so
  // the live preview can reproduce multiline text exactly as authored.
  let previewText = primary.name;
  let currentFont = "Unknown";
  let layerWarp = null;
  let paragraphAlignment = null;
  let paragraphWidthRatio = null;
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
      } catch (_) {}
      let isParagraphText;
      try {
        isParagraphText = primary.textItem.isParagraphText;
      } catch (_) {}
      if (typeof isParagraphText === "boolean") {
        textKind = isParagraphText ? "paragraph" : "point";
      } else {
        try {
          const k = primary.textItem.kind;
          if (k != null) textKind = String(k).toLowerCase();
        } catch (_) {}
      }
      if (textKind === "paragraph") {
        try {
          const bounds = primary.boundsNoEffects || primary.bounds;
          const layerWidth = Number(bounds && bounds.right) - Number(bounds && bounds.left);
          const documentWidth = Number(doc.width);
          if (Number.isFinite(layerWidth) && layerWidth > 0 && Number.isFinite(documentWidth) && documentWidth > 0) {
            paragraphWidthRatio = layerWidth / documentWidth;
          }
        } catch (_) {}
      }
      try {
        const w = primary.textItem.warpStyle;
        if (w) {
          layerWarp = {
            style: (w.style && String(w.style)) || "none",
            bend: Number.isFinite(Number(w.bend)) ? Number(w.bend) : 0,
            horizontalDistortion: Number.isFinite(Number(w.horizontalDistortion)) ? Number(w.horizontalDistortion) : 0,
            verticalDistortion: Number.isFinite(Number(w.verticalDistortion)) ? Number(w.verticalDistortion) : 0,
            direction: (w.direction && String(w.direction)) || "horizontal"
          };
        }
      } catch (_) {}
    }
  } catch {
    // Some nested/uncommitted text items require modal access; fallback safely.
  }

  return {
    ok: true,
    code: "READY",
    doc,
    message:
      editableLayers.length > 1
        ? `${editableLayers.length} Text Layers Selected`
        : primary.name,
    meta: editableLayers.length > 1 ? "Batch Ready" : currentFont,
    currentFont,
    previewText,
    textLayers: editableLayers,
    layerWarp,
    paragraphAlignment,
    paragraphWidthRatio,
    textKind
  };
}

/**
 * Reads the document's current selection directly from Photoshop so actions
 * always target the layer the user has selected right now, never a stale copy.
 */
export function getActiveTextLayers(doc) {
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

export async function runInModal(commandName, taskFn) {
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

/**
 * Runs a modal command that may not touch the user's active document
 * (used for isolated preview rendering in a temporary document).
 */
export async function runIsolatedModal(commandName, taskFn, options = {}) {
  if (!core || typeof core.executeAsModal !== "function") {
    throw new Error("Photoshop modal execution is unavailable.");
  }
  return core.executeAsModal(
    async (executionContext) => {
      return taskFn(executionContext, app && app.activeDocument ? app.activeDocument : null);
    },
    { commandName, ...options }
  );
}

export async function selectLayerById(layerId) {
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
    // Best-effort: a stale id must never abort the whole apply.
    try { console.warn("TeksT selectLayerById failed:", err && err.message ? err.message : err); } catch (_) {}
  }
}

/**
 * Builds the Photoshop group name for an applied preset.
 * "BOOM!" + "BOOM! Double Ink" becomes "BOOM! - Double Ink" instead of
 * repeating the layer word twice; unrelated names are joined with a dash.
 */
export function buildGroupName(layerName, presetName) {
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
    const right = Number(bounds.right);
    const bottom = Number(bounds.bottom);
    if (![left, top, right, bottom].every(Number.isFinite)) return null;
    if (right <= left || bottom <= top) return null;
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

/**
 * Grouping through the DOM normally keeps text layers at their document
 * position, but some builds report/keep a parent-relative origin. If Photoshop
 * moved a layer while grouping, translate it back so the visual result is
 * identical to the ungrouped layer.
 */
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
        // Position already matched closely enough for practical use.
      }
    }
  }
}

export async function moveLayerIntoGroupById(layerId, groupId) {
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

// Best-effort wrapper used by createGroupFromLayers.
async function safeMoveLayerIntoGroupById(layerId, groupId) {
  try {
    await moveLayerIntoGroupById(layerId, groupId);
    return true;
  } catch (_) {
    return false;
  }
}

/**
 * Puts the applied text layer (and any extra editable layers belonging to the
 * preset) into one named Layer Group.
 *
 * Uses Photoshop's native "Group Layers" so Layer Styles, blend mode,
 * opacity/fill, transform and the editable text are preserved by Photoshop
 * itself. If that fails, the layers are moved by ID into a new group and the
 * whole operation is rolled back on error so a document is never left
 * half-grouped.
 */
export async function createGroupFromLayers(doc, groupName, layersToGroup) {
  if (!doc || !Array.isArray(layersToGroup)) return null;

  const layers = [];
  const seen = new Set();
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
    const group = await doc.createLayerGroup({ name, fromLayers: layers });
    if (group) {
      await restoreLayerPositions(layers, before);
      return group;
    }
  } catch (_) {
    // Fall through to the manual move path below.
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
        // Best-effort rollback; the group deletion below still runs.
      }
    }
    try {
      if (group && typeof group.delete === "function") await group.delete();
    } catch (_) {
      // Group may already be gone.
    }
    throw new Error("Could not group the styled layer: " + (err && err.message ? err.message : String(err)));
  }
}

export async function duplicateTextLayerNonDestructive(layer, suffix = " (TeksT)") {
  const duplicated = await layer.duplicate();
  duplicated.name = `${layer.name}${suffix}`;
  return duplicated;
}

export async function resetLayerEffectsAndWarp(layer) {
  await selectLayerById(layer.id);

  // Clear Layer Effects via batchPlay
  await action.batchPlay(
    [
      {
        _obj: "disableLayerStyle",
        _target: [{ _ref: "layer", _enum: "ordinal", _value: "targetEnum" }],
        _options: { dialogOptions: "dontDisplay" }
      }
    ],
    {}
  );

  // Reset Native Warp to None (the "set" command is rejected on current builds)
  await action.batchPlay(
    [
      {
        _obj: "transform",
        _target: [{ _ref: "layer", _enum: "ordinal", _value: "targetEnum" }],
        freeTransformCenterState: { _enum: "quadCenterState", _value: "QCSAverage" },
        warp: {
          _obj: "warp",
          warpStyle: { _enum: "warpStyle", _value: "warpNone" },
          warpValue: 0,
          warpPerspective: 0,
          warpPerspectiveOther: 0,
          warpRotate: { _enum: "orientation", _value: "horizontal" }
        },
        _options: { dialogOptions: "dontDisplay" }
      }
    ],
    {}
  );
}

export async function readSelectedLayerEffects() {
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

export async function copyNativeLayerStyle(layer) {
  await selectLayerById(layer.id);
  const effectsDescriptor = await readSelectedLayerEffects();
  try {
    await action.batchPlay(
      [
        {
          _obj: "copyEffects",
          _options: { dialogOptions: "dontDisplay" }
        }
      ],
      {}
    );
  } catch {
    // Layer may not currently have active layer effects; descriptor read handles empty state gracefully.
  }
  return effectsDescriptor;
}

export async function pasteNativeLayerStyle(layer) {
  await selectLayerById(layer.id);
  await action.batchPlay(
    [
      {
        _obj: "pasteEffects",
        _options: { dialogOptions: "dontDisplay" }
      }
    ],
    {}
  );
}

export function subscribeSelectionChanges(callback) {
  // "set" also covers text content/style edits. The listener only queues a
  // throttled context refresh, so it never dereferences a stale layer.
  const events = ["select", "open", "close", "set"];
  const listener = (eventName, descriptor) => {
    try {
      callback(eventName, descriptor);
    } catch (err) {
      // Swallow so a stale layer reference can never escape as an
      // "Uncaught exception discarded" from the host.
      try { console.warn("TeksT selection listener error:", err && err.message ? err.message : err); } catch (_) {}
    }
  };
  if (!action || typeof action.addNotificationListener !== "function") {
    return () => {};
  }
  try {
    action.addNotificationListener(events, listener);
  } catch (err) {
    try { console.warn("TeksT could not attach selection listener:", err && err.message ? err.message : err); } catch (_) {}
    return () => {};
  }
  return () => {
    try {
      action.removeNotificationListener(events, listener);
    } catch {
      // Ignore cleanup errors on panel unload.
    }
  };
}
