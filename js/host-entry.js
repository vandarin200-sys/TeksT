/**
 * TeksT UXP host.
 *
 * index.html is now a thin UXP shell that embeds the real UI (app.html) in a
 * Chromium webview, like TypeR. Photoshop, the file system and persistence stay
 * in this host document because the webview has no UXP APIs. The UI talks to
 * this file over postMessage and never touches layer objects directly.
 *
 * Bundled to host.js with the command in README.md.
 */

import {
  getPhotoshopContext,
  getActiveTextLayers,
  runInModal,
  runIsolatedModal,
  selectLayerById,
  moveLayerIntoGroupById,
  duplicateTextLayerNonDestructive,
  readSelectedLayerEffects,
  subscribeSelectionChanges,
  createGroupFromLayers,
  buildGroupName,
  getImagingApi
} from "./photoshop.js";
import {
  applyTypographyToLayer,
  applyLayerEffectsToLayer,
  createMultiStrokeLayer,
  parseLayerEffectsDescriptorToStyle
} from "./style-engine.js";
import { applyWarpToTextLayer } from "./warp-engine.js";
import { getFontInventory, pickLocalFontFile, checkPresetFontAvailability } from "./font-manager.js";
import { downloadFontDependency } from "./font-dependencies.js";
import {
  getFontFinderFilters,
  getFontFinderStatus,
  installFontFinderFamilies as saveFontFinderFamilies,
  searchFontFinderFamilies,
  downloadFontFromFontFinder
} from "./fontFinderInstall.js";
import { exportFontPackage, pickTargetFolder } from "./font-package.js";
import {
  readLayerMeta,
  writeLayerMeta,
  findLayerById,
  removeLayerById,
  buildMeta
} from "./preset-metadata.js";
import { getStorageSnapshot, setStorageValue } from "./storage.js";

const _uxpRequire = (name) => {
  try {
    const nativeRequire = typeof globalThis !== "undefined" ? globalThis.require : null;
    if (typeof nativeRequire === "function") return nativeRequire(name);
    if (typeof window !== "undefined" && typeof window.require === "function") return window.require(name);
  } catch (_) {}
  return {};
};
const { shell } = _uxpRequire("uxp");

async function copyLinkToClipboard(text) {
  try {
    if (
      typeof navigator !== "undefined" &&
      navigator.clipboard &&
      typeof navigator.clipboard.writeText === "function"
    ) {
      await navigator.clipboard.writeText({ "text/plain": text });
      return true;
    }
  } catch (_) {}
  try {
    const uxpModule = _uxpRequire("uxp");
    const clip = (uxpModule && uxpModule.clipboard) || null;
    if (clip && typeof clip.copy === "function") {
      await clip.copy(text);
      return true;
    }
  } catch (_) {}
  return false;
}

let webview = document.getElementById("tekst-view");
const fontDownloads = new Map();
const fontRequests = new Map();
let selectionWatched = false;

function send(payload) {
  try {
    if (webview && typeof webview.postMessage === "function") {
      webview.postMessage(JSON.stringify(payload));
      return;
    }
  } catch (_) {}
  setTimeout(() => send(payload), 120);
}

function fontKey(dependency) {
  return String((dependency && (dependency.postScript || dependency.family)) || "").toLowerCase();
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
    paragraphWidthRatio: ctx.paragraphWidthRatio,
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
      } catch (_) {}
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
  const warpFallbacks = [];
  const alreadyApplied = [];
  const replaced = [];

  const stepError = (label, err) => {
    const message = err && err.message ? String(err.message).replace(/\s+/g, " ").slice(0, 90) : "failed";
    return label + " (" + message + ")";
  };

  await runInModal("TeksT: " + config.name, async (executionContext, doc) => {
    const liveLayers = getActiveTextLayers(doc);
    const targetLayers =
      liveLayers.length > 0 ? (multi ? liveLayers : [liveLayers[0]]) : [];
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

      const fontCanApply = checkPresetFontAvailability(config, installedFonts).available;
      const alreadyAppliedWithFont =
        oldMeta &&
        oldMeta.presetId === config.id &&
        !createCopy &&
        fontCanApply &&
        oldMeta.fontApplied !== false;
      if (alreadyAppliedWithFont) {
        if (alreadyApplied.indexOf(config.name) === -1) alreadyApplied.push(config.name);
        continue;
      }

      const isReplacement = Boolean(oldMeta && !createCopy);
      if (isReplacement) {
        replaced.push((oldMeta && oldMeta.presetName) || "previous preset");
        try {
          const managed = Array.isArray(oldMeta.managedLayers) ? oldMeta.managedLayers : [];
          for (const mid of managed) {
            try {
              await removeLayerById(doc, mid);
            } catch (_) {}
          }
        } catch (_) {}
      }

      const workingLayer = createCopy
        ? await duplicateTextLayerNonDestructive(layer, " (" + config.name + ")")
        : layer;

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
        const warpResult = await applyWarpToTextLayer(workingLayer, config.warp, { skipSelect: true });
        if (warpResult && warpResult.mode === "custom" && warpResult.mesh === false) {
          if (warpFallbacks.indexOf(config.name) === -1) warpFallbacks.push(config.name);
        }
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

      const groupName = buildGroupName(originalName, config.name);
      let groupId = null;
      if (isReplacement) {
        const existingGroup = findLayerById(doc, oldMeta.groupId);
        if (existingGroup) {
          try {
            existingGroup.name = groupName;
          } catch (_) {}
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
          groupId: groupId,
          managedLayers: newManagedLayers
        });
        meta.fontApplied = !fontWasMissing;
        if (isReplacement && oldMeta && oldMeta.createdAt) meta.createdAt = oldMeta.createdAt;
        await writeLayerMeta(workingLayer, meta);
      } catch (_) {}

      await selectLayerById(workingLayer.id);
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
    warpFallbacks,
    alreadyApplied,
    replaced
  };
}

async function applyWarp(warp) {
  const layers = getActiveTextLayers();
  if (!layers.length) throw new Error("Select an editable text layer first.");
  let info = null;
  await runInModal("TeksT: Apply Warp", async () => {
    info = await applyWarpToTextLayer(layers[0], warp);
  });
  return {
    ok: true,
    mode: info ? info.mode : "native",
    mesh: info ? info.mesh !== false : true
  };
}

function _ps() {
  const req =
    (typeof globalThis !== "undefined" && typeof globalThis.require === "function" && globalThis.require) ||
    (typeof window !== "undefined" && typeof window.require === "function" && window.require);
  return typeof req === "function" ? req("photoshop") : {};
}

function _num(v, fallback = 0) {
  if (v && typeof v === "object" && typeof v._value === "number") return v._value;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function _boundsRect(bounds) {
  if (!bounds) return null;
  const left = _num(bounds.left, NaN);
  const top = _num(bounds.top, NaN);
  const right = _num(bounds.right, NaN);
  const bottom = _num(bounds.bottom, NaN);
  if (![left, top, right, bottom].every(Number.isFinite)) return null;
  return { left, top, right, bottom, width: right - left, height: bottom - top };
}

function _layerBounds(layer) {
  try {
    return _boundsRect(layer.boundsNoEffects || layer.bounds);
  } catch (_) {
    return null;
  }
}

function _unionBounds(boundsList) {
  let out = null;
  for (const b of boundsList) {
    if (!b || b.width <= 0 || b.height <= 0) continue;
    if (!out) out = { ...b };
    else {
      out.left = Math.min(out.left, b.left);
      out.top = Math.min(out.top, b.top);
      out.right = Math.max(out.right, b.right);
      out.bottom = Math.max(out.bottom, b.bottom);
      out.width = out.right - out.left;
      out.height = out.bottom - out.top;
    }
  }
  return out;
}

async function _restoreActiveDocument(sourceDoc) {
  if (!sourceDoc) return;
  const ps = _ps();
  const psApp = ps.app;
  const action = ps.action;
  try {
    if (psApp && psApp.activeDocument && String(psApp.activeDocument.id) === String(sourceDoc.id)) return;
  } catch (_) {}
  try {
    psApp.activeDocument = sourceDoc;
    return;
  } catch (_) {}
  try {
    if (action) {
      await action.batchPlay(
        [
          {
            _obj: "select",
            _target: [{ _ref: "document", _id: sourceDoc.id }],
            _options: { dialogOptions: "dontDisplay" }
          }
        ],
        {}
      );
    }
  } catch (_) {}
}

function _isDocumentOpen(docId) {
  if (docId == null) return false;
  const ps = _ps();
  try {
    const docs = (ps.app && ps.app.documents) || [];
    for (let i = 0; i < docs.length; i += 1) {
      try {
        if (String(docs[i].id) === String(docId)) return true;
      } catch (_) {}
    }
  } catch (_) {}
  return false;
}

async function _closeDocWithoutSaving(doc) {
  if (!doc) return true;
  const ps = _ps();
  const constants = ps.constants || {};
  const action = ps.action;
  let docId = null;
  try {
    docId = doc.id;
  } catch (_) {}

  // DOM close without saving never prompts to save.
  try {
    if (typeof doc.closeWithoutSaving === "function") {
      await doc.closeWithoutSaving();
      if (!_isDocumentOpen(docId)) return true;
    }
  } catch (_) {}

  // DOM close() always prompts unless SaveOptions says not to save.
  try {
    if (
      typeof doc.close === "function" &&
      constants.SaveOptions &&
      constants.SaveOptions.DONOTSAVECHANGES
    ) {
      await doc.close(constants.SaveOptions.DONOTSAVECHANGES);
      if (!_isDocumentOpen(docId)) return true;
    }
  } catch (_) {}

  // Last resort: batchPlay close. Use "silent" so a missing parameter returns
  // an error instead of falling back to Photoshop's "Save changes?" prompt.
  try {
    if (action && docId != null) {
      await action.batchPlay(
        [
          {
            _obj: "close",
            _target: [{ _ref: "document", _id: docId }],
            saving: { _enum: "yesNo", _value: "no" },
            _options: { dialogOptions: "silent" }
          }
        ],
        {}
      );
    }
  } catch (_) {}
  return !_isDocumentOpen(docId);
}

async function _encodeLayerPreview(doc, layerIds, options = {}) {
  const imaging = getImagingApi();
  if (!imaging || typeof imaging.getPixels !== "function" || typeof imaging.encodeImageData !== "function") {
    throw new Error("Photoshop imaging API is unavailable for native preview.");
  }
  const docId = doc.id;
  // Prefer merged document pixels for full fidelity (captures all effects/strokes/extra layers).
  let sourceBounds = null;
  const layers = Array.isArray(layerIds) ? layerIds : [];
  if (layers.length === 1 && layers[0] && layers[0].id != null) {
    // try layer bounds
    sourceBounds = _layerBounds(layers[0]);
  }
  if (!sourceBounds) {
    // read all target layer bounds
    sourceBounds = _unionBounds(layers.map(_layerBounds));
  }
  // Fallback to whole document bounds.
  const docWidth = Math.max(1, Math.round(_num(doc.width, 1200)));
  const docHeight = Math.max(1, Math.round(_num(doc.height, 800)));
  if (!sourceBounds || sourceBounds.width <= 0 || sourceBounds.height <= 0) {
    sourceBounds = { left: 0, top: 0, right: docWidth, bottom: docHeight, width: docWidth, height: docHeight };
  }

  const pad = Math.max(8, Math.round(Math.min(sourceBounds.width, sourceBounds.height) * 0.08));
  const left = Math.max(0, Math.floor(sourceBounds.left - pad));
  const top = Math.max(0, Math.floor(sourceBounds.top - pad));
  const right = Math.min(docWidth, Math.ceil(sourceBounds.right + pad));
  const bottom = Math.min(docHeight, Math.ceil(sourceBounds.bottom + pad));
  const width = Math.max(1, right - left);
  const height = Math.max(1, bottom - top);

  const maxDim = Math.max(64, Math.min(1600, Number(options.maxDimension) || 900));
  const scale = Math.min(1, maxDim / Math.max(width, height));
  const targetWidth = Math.max(1, Math.round(width * scale));
  const targetHeight = Math.max(1, Math.round(height * scale));

  const request = {
    documentID: docId,
    sourceBounds: { left, top, right, bottom },
    targetSize: { width: targetWidth, height: targetHeight },
    componentSize: 8,
    colorSpace: "RGB",
    applyAlpha: true
  };

  let pixels;
  try {
    pixels = await imaging.getPixels(request);
  } catch (err) {
    // Some hosts prefer omitting componentSize/colorSpace.
    const fallbackReq = {
      documentID: docId,
      sourceBounds: request.sourceBounds,
      targetSize: request.targetSize,
      applyAlpha: true
    };
    pixels = await imaging.getPixels(fallbackReq);
  }

  let imageData = pixels && (pixels.imageData || pixels);
  if (!imageData) throw new Error("Preview capture returned no image data.");

  let encoded;
  try {
    encoded = await imaging.encodeImageData({ imageData, base64: true });
  } catch (err) {
    // Try without base64 option name differences.
    encoded = await imaging.encodeImageData({ imageData });
  }

  // Release pixel memory if API requires it.
  try {
    if (imageData && typeof imageData.dispose === "function") imageData.dispose();
  } catch (_) {}
  try {
    if (pixels && pixels.imageData && pixels.imageData !== imageData && typeof pixels.imageData.dispose === "function") {
      pixels.imageData.dispose();
    }
  } catch (_) {}

  const data = encoded && (encoded.data || encoded.base64 || encoded);
  let base64 = "";
  if (typeof data === "string") {
    base64 = data;
  } else if (data instanceof ArrayBuffer) {
    // Convert ArrayBuffer to base64
    const bytes = new Uint8Array(data);
    let binary = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    base64 = btoa(binary);
  } else if (ArrayBuffer.isView && ArrayBuffer.isView(data)) {
    const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    let binary = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    base64 = btoa(binary);
  }

  if (!base64) throw new Error("Preview capture could not be encoded.");
  const mime = (encoded && encoded.format === "jpg") ? "image/jpeg" : "image/png";
  return {
    dataUrl: `data:${mime};base64,${base64}`,
    width: targetWidth,
    height: targetHeight,
    sourceWidth: width,
    sourceHeight: height
  };
}

function _containsLayerId(container, ids) {
  try {
    const layers = (container && container.layers) || [];
    for (let i = 0; i < layers.length; i += 1) {
      let id = null;
      try {
        id = layers[i].id;
      } catch (_) {}
      if (id != null && ids.has(String(id))) return true;
      if (layers[i].layers && _containsLayerId(layers[i], ids)) return true;
    }
  } catch (_) {}
  return false;
}

/**
 * Prepares the document for the preview capture. The preview should show the
 * styled text sitting on the document's real backdrop, so only layers that sit
 * in front of the preview (and the source layer the preview duplicates) are
 * hidden; everything behind the text stays as the user sees it in Photoshop.
 * Returns the layers whose visibility was changed so the caller can restore
 * them.
 */
function _hideLayersExcept(doc, keepLayers, hideLayers) {
  const keep = new Set();
  for (const layer of keepLayers || []) {
    try {
      if (layer && layer.id != null) keep.add(String(layer.id));
    } catch (_) {}
  }
  const hide = new Set();
  for (const layer of hideLayers || []) {
    try {
      if (layer && layer.id != null) hide.add(String(layer.id));
    } catch (_) {}
  }
  const changed = [];
  const setVisible = (layer, next) => {
    let visible = true;
    try {
      visible = layer.visible !== false;
    } catch (_) {}
    if (visible === next) return;
    try {
      layer.visible = next;
      changed.push([layer, visible]);
    } catch (_) {}
  };
  // Doc layers are ordered top to bottom, so everything above the preview layer
  // is in front of the text and has to go; everything below is the backdrop the
  // preview must keep.
  const walk = (container) => {
    let layers = [];
    try {
      layers = container && container.layers ? container.layers : [];
    } catch (_) {
      layers = [];
    }
    let reachedPreview = false;
    for (let i = 0; i < layers.length; i += 1) {
      const layer = layers[i];
      let id = null;
      try {
        id = layer.id;
      } catch (_) {}
      if (id == null) continue;
      const key = String(id);
      const isPreview = keep.has(key);
      const holdsPreview = !isPreview && layer.layers && _containsLayerId(layer, keep);
      if (hide.has(key)) {
        setVisible(layer, false);
        continue;
      }
      if (isPreview) {
        setVisible(layer, true);
        reachedPreview = true;
        continue;
      }
      if (holdsPreview) {
        setVisible(layer, true);
        walk(layer);
        reachedPreview = true;
        continue;
      }
      if (!reachedPreview) setVisible(layer, false);
    }
  };
  walk(doc);
  return changed;
}

/**
 * Renders the preview from a temporary duplicate of the layer the user selected,
 * inside their own document, and discards it afterwards via a suspended
 * history state. The preset is applied with exactly the same functions as
 * Apply, so the warp (which depends on the layer's real bounds, paragraph box,
 * font and resolution) matches what Apply produces.
 */
async function renderPreviewFromLayer(payload, sourceDoc) {
  const config = payload.config;
  const requestId = payload && payload.requestId != null ? String(payload.requestId) : "";
  const installedFonts = new Set(
    Array.isArray(payload && payload.installedFonts) ? payload.installedFonts : []
  );
  const maxDimension = Math.max(128, Math.min(1400, Number(payload && payload.maxDimension) || 900));

  // Interactive mode keeps Photoshop from showing its blocking "TeksT: Preview"
  // progress dialog for the background preview render; the panel stays usable.
  return runIsolatedModal("TeksT: Preview", async (executionContext) => {
    const hostControl = executionContext && executionContext.hostControl;
    let suspensionID = null;
    if (hostControl && typeof hostControl.suspendHistory === "function") {
      try {
        suspensionID = await hostControl.suspendHistory({
          documentID: sourceDoc.id,
          name: "TeksT: Preview"
        });
      } catch (_) {
        suspensionID = null;
      }
    }

    const created = [];
    let visibility = [];
    try {
      const activeLayer = getActiveTextLayers(sourceDoc)[0];
      if (!activeLayer) throw new Error("Select an editable text layer to preview.");

      const previewLayer = await duplicateTextLayerNonDestructive(activeLayer, " (TeksT Preview)");
      created.push(previewLayer);
      await selectLayerById(previewLayer.id);

      let scale = 1;
      let fontWasMissing = false;
      let fontApplied = true;
      try {
        const fontRes = await applyTypographyToLayer(previewLayer, config.typography, installedFonts);
        scale = fontRes && fontRes.scale ? fontRes.scale : 1;
        fontWasMissing = Boolean(fontRes && fontRes.fontMissing);
        fontApplied = fontRes ? fontRes.fontApplied !== false : true;
      } catch (err) {
        throw new Error("Preview typography failed: " + (err && err.message ? err.message : String(err)));
      }

      try {
        await applyLayerEffectsToLayer(previewLayer, config, scale, { skipSelect: true });
      } catch (err) {
        throw new Error("Preview effects failed: " + (err && err.message ? err.message : String(err)));
      }

      if (!_layerBounds(previewLayer)) {
        throw new Error("Preview text layer has no visible pixels.");
      }

      try {
        await applyWarpToTextLayer(previewLayer, config.warp, { skipSelect: true });
      } catch (err) {
        throw new Error("Preview warp failed: " + (err && err.message ? err.message : String(err)));
      }

      const relatedLayers = [previewLayer];
      try {
        const extraLayer = await createMultiStrokeLayer(sourceDoc, previewLayer, config, scale);
        if (extraLayer) {
          relatedLayers.push(extraLayer);
          created.push(extraLayer);
        }
      } catch (err) {
        console.warn("TeksT preview multi-stroke failed:", err);
      }

      try {
        visibility = _hideLayersExcept(sourceDoc, relatedLayers, [activeLayer]);
      } catch (_) {}

      const capture = await _encodeLayerPreview(sourceDoc, relatedLayers, { maxDimension });
      return {
        requestId,
        configId: config.id || null,
        configName: config.name || "",
        fontMissing: fontWasMissing,
        fontApplied,
        fontFamily: config.typography?.fontFamily || "",
        ...capture
      };
    } finally {
      for (const entry of visibility) {
        try {
          if (entry && entry[0]) entry[0].visible = entry[1];
        } catch (_) {}
      }
      visibility = [];
      if (suspensionID != null) {
        // Discarding the suspended state removes every preview change at once.
        try {
          await hostControl.resumeHistory(suspensionID, false);
        } catch (_) {}
      } else {
        for (let i = created.length - 1; i >= 0; i -= 1) {
          try {
            if (created[i]) await created[i].delete();
          } catch (_) {}
        }
      }
    }
  }, { interactive: true });
}

async function renderPreview(payload) {
  const requestId = payload && payload.requestId != null ? String(payload.requestId) : "";
  const config = payload && payload.config;
  if (!config) throw new Error("No preset configuration was sent for preview.");

  const ps = _ps();
  const app = ps.app;
  const constants = ps.constants || {};
  const action = ps.action;
  if (!app || !action) throw new Error("Photoshop runtime is unavailable for preview.");

  const sourceDoc = app.activeDocument || null;
  if (!sourceDoc && payload && payload.requireDocument) {
    throw new Error("No active Photoshop document.");
  }
  const sourceResolution = sourceDoc ? _num(sourceDoc.resolution, 72) : 72;
  const previewText = String((payload && payload.text) || config.sampleText || "TeksT");
  const textKind = payload && payload.textKind === "paragraph" ? "paragraph" : "point";
  const paragraphWidthRatio = Number(payload && payload.paragraphWidthRatio);
  const installedFonts = new Set(Array.isArray(payload && payload.installedFonts) ? payload.installedFonts : []);
  const maxDimension = Math.max(128, Math.min(1400, Number(payload && payload.maxDimension) || 900));
  const timeoutMs = Math.max(3000, Math.min(30000, Number(payload && payload.timeoutMs) || 15000));

  // Preview the real selected layer when possible: a blank temp document can
  // only approximate it, because a warp follows the text layer's actual bounds,
  // paragraph box, font and resolution.
  if (sourceDoc && getActiveTextLayers(sourceDoc).length > 0) {
    try {
      return await renderPreviewFromLayer(payload, sourceDoc);
    } catch (err) {
      console.warn(
        "TeksT: layer preview failed; falling back to a temporary document.",
        err && err.message ? err.message : err
      );
    }
  }

  let tempDoc = null;
  let finished = false;
  let timer = null;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      if (!finished) reject(new Error("Preview render timed out."));
    }, timeoutMs);
  });

  const work = (async () => {
    try {
      const result = await runIsolatedModal("TeksT: Preview", async () => {
        try {
        const widthPx = 1600;
        const heightPx = 1000;
        try {
          tempDoc = await app.createDocument({
            width: widthPx,
            height: heightPx,
            resolution: sourceResolution,
            mode: constants.NewDocumentMode ? constants.NewDocumentMode.RGB : "RGBColorMode",
            fill: constants.DocumentFill ? constants.DocumentFill.TRANSPARENT : "transparent",
            name: "TeksT Preview Temp"
          });
        } catch (_) {
          tempDoc = await app.createDocument(widthPx, heightPx, sourceResolution, "TeksT Preview Temp");
        }
        if (!tempDoc) throw new Error("Could not create a temporary preview document.");

        // Create text layer. Prefer DOM API (more reliable for text content), fallback to batchPlay.
        let workingLayer = null;
        try {
          if (typeof tempDoc.createLayer === "function" && constants.LayerKind && constants.LayerKind.TEXT) {
            workingLayer = await tempDoc.createLayer({ name: "TeksT Preview", kind: constants.LayerKind.TEXT });
            if (workingLayer && workingLayer.textItem) {
              workingLayer.textItem.contents = previewText;
            }
          }
        } catch (_) {
          workingLayer = null;
        }

        if (!workingLayer) {
          const paragraphWidth = Math.max(240, Math.round(widthPx * (Number.isFinite(paragraphWidthRatio) && paragraphWidthRatio > 0 ? Math.max(0.2, Math.min(1, paragraphWidthRatio)) : 0.72)));
          const makeArgs = {
            _obj: "make",
            _target: [{ _ref: "textLayer" }],
            using: {
              _obj: "textLayer",
              textKey: previewText,
              textStyleRange: [{
                _obj: "textStyleRange",
                from: 0,
                to: Math.max(1, previewText.length),
                textStyle: {
                  _obj: "textStyle",
                  size: { _unit: "pointsUnit", _value: Number(config.typography?.fontSize || 72) }
                }
              }],
              paragraphStyleRange: [{
                _obj: "paragraphStyleRange",
                from: 0,
                to: Math.max(1, previewText.length),
                paragraphStyle: {
                  _obj: "paragraphStyle",
                  alignment: { _enum: "alignmentType", _value: String((payload && payload.paragraphAlignment) || "center").toLowerCase() }
                }
              }]
            },
            _options: { dialogOptions: "dontDisplay" }
          };
          if (textKind === "paragraph") {
            makeArgs.using.textShape = [{
              _obj: "textShape",
              char: { _enum: "char", _value: "box" },
              bounds: {
                _obj: "rectangle",
                top: { _unit: "pixelsUnit", _value: 120 },
                left: { _unit: "pixelsUnit", _value: 120 },
                bottom: { _unit: "pixelsUnit", _value: heightPx - 120 },
                right: { _unit: "pixelsUnit", _value: 120 + paragraphWidth }
              }
            }];
          }
          await action.batchPlay([makeArgs], {});
        }

        if (!workingLayer) {
          try {
            const active = tempDoc.activeLayers && tempDoc.activeLayers[0];
            if (active && active.kind === constants.LayerKind.TEXT) workingLayer = active;
          } catch (_) {}
        }
        if (!workingLayer) {
          const layers = getActiveTextLayers(tempDoc);
          workingLayer = layers[0] || null;
        }
        if (!workingLayer) throw new Error("Could not create a temporary text layer for preview.");

        // If text was created via DOM API, ensure it's the right content and selected.
        try { if (workingLayer.textItem && workingLayer.textItem.contents !== previewText) workingLayer.textItem.contents = previewText; } catch (_) {}
        try { workingLayer.visible = true; } catch (_) {}
        await selectLayerById(workingLayer.id);

        let scale = 1;
        let fontWasMissing = false;
        let fontApplied = true;
        try {
          // Same apply sequence as host applyPreset.
          const fontRes = await applyTypographyToLayer(workingLayer, config.typography, installedFonts);
          scale = fontRes && fontRes.scale ? fontRes.scale : 1;
          fontWasMissing = Boolean(fontRes && fontRes.fontMissing);
          fontApplied = fontRes ? fontRes.fontApplied !== false : true;
        } catch (err) {
          throw new Error("Preview typography failed: " + (err && err.message ? err.message : String(err)));
        }

        try {
          await applyLayerEffectsToLayer(workingLayer, config, scale, { skipSelect: true });
        } catch (err) {
          throw new Error("Preview effects failed: " + (err && err.message ? err.message : String(err)));
        }

        if (!_layerBounds(workingLayer)) {
          throw new Error("Preview text layer has no visible pixels.");
        }
        try {
          await applyWarpToTextLayer(workingLayer, config.warp, { skipSelect: true });
        } catch (err) {
          const message = err && err.message ? err.message : String(err);
          throw new Error("Preview warp failed: " + message);
        }

        const relatedLayers = [workingLayer];
        try {
          const extraLayer = await createMultiStrokeLayer(tempDoc, workingLayer, config, scale);
          if (extraLayer) relatedLayers.push(extraLayer);
        } catch (err) {
          console.warn("TeksT preview multi-stroke failed:", err);
        }

        const capture = await _encodeLayerPreview(tempDoc, relatedLayers, { maxDimension });
        return {
          requestId,
          configId: config.id || null,
          configName: config.name || "",
          fontMissing: fontWasMissing,
          fontApplied,
          fontFamily: config.typography?.fontFamily || "",
          ...capture
        };
        } finally {
          // Clean up inside the modal session: UXP refuses document.close()
          // outside executeAsModal, which left "TeksT Preview Temp" open and
          // active so Photoshop showed its "TeksT Preview" layer instead of
          // the user's text layer.
          const docToClose = tempDoc;
          tempDoc = null;
          try {
            if (docToClose) await _closeDocWithoutSaving(docToClose);
          } catch (_) {}
          await _restoreActiveDocument(sourceDoc);
        }
      }, { interactive: true });
      return result;
    } finally {
      finished = true;
      if (timer) clearTimeout(timer);
      const docToClose = tempDoc;
      tempDoc = null;
      try {
        if (docToClose) await _closeDocWithoutSaving(docToClose);
      } catch (_) {
        // best-effort cleanup
      }
    }
  })();

  return Promise.race([work, timeoutPromise]);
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
      } catch (_) {}
    };
    const copyBoolean = (key) => {
      try {
        if (typeof character[key] === "boolean") characterStyle[key] = character[key];
      } catch (_) {}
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
      } catch (_) {}
    });
    try {
      const font = character.font;
      if (font) characterStyle.fontPostScript = String(font);
    } catch (_) {}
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

function uxpStorage() {
  const req =
    (typeof globalThis !== "undefined" && typeof globalThis.require === "function" && globalThis.require) ||
    (typeof window !== "undefined" && typeof window.require === "function" && window.require);
  if (typeof req !== "function") throw new Error("UXP storage is unavailable in the host.");
  const mod = req("uxp");
  if (!mod || !mod.storage) throw new Error("UXP storage is unavailable in the host.");
  return mod.storage;
}

async function openPresetFile() {
  const storage = uxpStorage();
  const file = await storage.localFileSystem.getFileForOpening({ types: ["json", "tekSt"] });
  if (!file) return null;
  const data = await file.read();
  let raw;
  if (typeof data === "string") raw = data;
  else if (data instanceof ArrayBuffer || (typeof Uint8Array !== "undefined" && data instanceof Uint8Array)) {
    raw = new TextDecoder("utf-8").decode(data);
  } else {
    throw new Error("Could not read the selected preset file as text.");
  }
  return { raw, name: file.name || "preset file" };
}

async function savePresetFile(payload, suggestedName) {
  const storage = uxpStorage();
  const file = await storage.localFileSystem.getFileForSaving(suggestedName, { types: ["json"] });
  if (!file) return { saved: false };
  await file.write(payload);
  return { saved: true, name: file.name };
}

const commands = {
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
  async renderPreview(payload) {
    return renderPreview(payload);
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
  async openExternal(url) {
    const target = String(url || "");
    const allowed = /^https:\/\/(www\.)?(dafont\.com|fontsquirrel\.com|fontshare\.com|fonts\.google\.com|google\.com)\//i;
    if (!allowed.test(target)) throw new Error("This font site link is not allowed.");
    const uxpModule = _uxpRequire("uxp");
    const shellApi =
      (uxpModule && uxpModule.shell) ||
      (uxpModule && uxpModule.default && uxpModule.default.shell) ||
      shell;
    if (!shellApi || typeof shellApi.openExternal !== "function") {
      throw new Error(
        "shell.openExternal is unavailable. Reload the plugin so the launchProcess permission is applied, then retry."
      );
    }
    let openError = null;
    try {
      const result = await shellApi.openExternal(
        target,
        "TeksT opens this font website in your browser so the font can be downloaded manually."
      );
      if (typeof result === "string" && result.trim()) openError = new Error(result);
    } catch (err) {
      openError = err;
    }
    if (!openError) return { opened: true, url: target };

    const reason = openError && openError.message ? openError.message : String(openError);
    const copied = await copyLinkToClipboard(target);
    if (copied) {
      return { opened: false, copied: true, url: target, reason };
    }
    throw new Error(
      "The host could not open the browser: " +
        reason +
        ". Reload TeksT (remove and add it again in UXP Developer Tool) so the launchProcess permission is applied, then retry."
    );
  },
  async installFontFinderFamilies(families) {
    return saveFontFinderFamilies(Array.isArray(families) ? families : []);
  },
  async pickFontFile() {
    return pickLocalFontFile();
  },
  async downloadFont(dependency, requestId) {
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    if (requestId) fontRequests.set(requestId, controller);
    try {
      const signal = controller ? controller.signal : undefined;
      const reportProgress = (loaded, total) => {
        send({ event: "fontProgress", data: { requestId, loaded, total } });
      };
      let result;
      let source = "google";
      try {
        result = await downloadFontDependency(dependency, { signal, onProgress: reportProgress });
      } catch (catalogError) {
        // Not in the local Google Fonts catalog (or that download failed):
        // search the online Font FindeR catalogue for the exact family.
        try {
          result = await downloadFontFromFontFinder(dependency, {
            signal,
            onProgress: (completed, total) => reportProgress(completed, total)
          });
          source = "font-finder";
        } catch (finderError) {
          throw new Error(
            (catalogError && catalogError.message ? catalogError.message + " " : "") +
              (finderError && finderError.message ? finderError.message : String(finderError))
          );
        }
      }
      const key = fontKey(dependency);
      fontDownloads.set(key, {
        downloadedBytes: result.bytes,
        licenseText: result.licenseText,
        checksum: result.checksum,
        license: result.license || dependency.license,
        licenseFile: result.licenseFile || dependency.licenseFile,
        sourceUrl: result.sourceUrl || dependency.sourceUrl
      });
      return {
        key,
        size: result.size,
        checksum: result.checksum,
        source,
        license: result.license || dependency.license,
        licenseFile: result.licenseFile || dependency.licenseFile,
        sourceUrl: result.sourceUrl || dependency.sourceUrl
      };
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
        license: cached.license || dependency.license,
        licenseFile: cached.licenseFile || dependency.licenseFile,
        sourceUrl: cached.sourceUrl || dependency.sourceUrl,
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
    } catch (_) {}
    return true;
  }
};

// Photoshop delivers webview messages on the element and some UXP builds also
// mirror them on window. Handle both, but never run the same command twice.
const handledIds = new Set();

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
      "TeksT UI error: " + (detail.message || "unknown error") +
        (detail.source ? "\n" + detail.source + ":" + detail.line : ""),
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
  Promise.resolve()
    .then(() => command(...(Array.isArray(message.args) ? message.args : [])))
    .then((result) => {
      if (message.method === "uiReady") {
        uiReadySeen = true;
        if (readyWatchdog) clearTimeout(readyWatchdog);
        readyWatchdog = null;
        showWebview();
      }
      send({ id: message.id, result });
    })
    .catch((err) =>
      send({
        id: message.id,
        error: {
          message: err && err.message ? err.message : String(err),
          code: err && err.code ? String(err.code) : ""
        }
      })
    );
}

if (webview) webview.addEventListener("message", handleWebviewMessage);
window.addEventListener("message", (event) => {
  if (!webview || (event.source && event.source !== webview)) return;
  handleWebviewMessage(event);
});

// ---- WebView lifecycle diagnostics ---------------------------------------
// The webview is a native surface that paints above the panel DOM, so a
// failed load would look like an empty black panel. Keep it hidden until it
// actually reports something, and replace it with a readable message when it
// cannot load or reach the host.
let lastUrl = "";
let uiReadySeen = false;
let loadWatchdog = null;
let readyWatchdog = null;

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

// Only failures hide the native webview surface so the message is visible.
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

// Create the webview from script (like TypeR) instead of parsing it from
// index.html. If the UXP build rejects <webview>, the panel still loads and
// shows the real error instead of failing the whole plugin load.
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
      "TeksT could not create its webview.\n" +
        (err && err.message ? err.message : String(err)) +
        "\nCheck that manifest.json grants the webview permission (allowLocalRendering) " +
        "and that Photoshop is v25+/UXP 8+.",
      true
    );
  }
}

if (webview) {
  webview.addEventListener("loadstart", (event) => {
    lastUrl = String((event && event.url) || "");
    console.log("TeksT webview loadstart:", lastUrl);
    setStatusText("Loading TeksT interface…\n" + lastUrl, false);
    clearTimers();
    loadWatchdog = setTimeout(() => {
      console.log("TeksT webview did not finish loading:", lastUrl);
      showStatus(
        "TeksT interface did not load.\nURL: " + (lastUrl || "(none)") +
          "\nOpen the UXP Developer Tool console for the exact error.",
        true
      );
    }, 15000);
  });

  webview.addEventListener("loadstop", () => {
    console.log("TeksT webview loadstop:", lastUrl);
    if (loadWatchdog) clearTimeout(loadWatchdog);
    loadWatchdog = null;
    readyWatchdog = setTimeout(() => {
      if (uiReadySeen) return;
      showStatus(
        "TeksT interface loaded but never became ready.\n" +
          "Check the UXP Developer Tool console for a JavaScript error.",
        true
      );
    }, 40000);
    send({ event: "hostReady", data: { at: Date.now() } });
  });

  const loadFailed = (event) => {
    const detail = (event && (event.message || event.reason)) || "unknown webview error";
    const url = (event && event.url) || lastUrl;
    console.error("TeksT webview load error:", detail, url);
    clearTimers();
    showStatus(
      "TeksT could not load its interface.\n" + detail + "\nURL: " + (url || "(none)"),
      true
    );
  };
  webview.addEventListener("loaderror", loadFailed);
  webview.addEventListener("loadfail", loadFailed);

  // Local content needs the plugin: scheme. Setting src after the listeners
  // (instead of a static attribute) matches the proven TypeR setup.
  try {
    webview.src = "plugin:/app.html";
    // A hidden/never-started webview emits no loadstart, so arm the watchdog
    // here as well; loadstart simply resets it.
    clearTimers();
    loadWatchdog = setTimeout(() => {
      console.log("TeksT webview never started loading app.html");
      showStatus(
        "TeksT webview did not start.\nURL: plugin:/app.html\n" +
          "Make sure Photoshop is v25+/UXP 8+, reload the plugin in UXP Developer Tool, " +
          "then check the developer console.",
        true
      );
    }, 20000);
  } catch (err) {
    showStatus("TeksT could not start the webview: " + (err && err.message ? err.message : err), true);
  }
}
