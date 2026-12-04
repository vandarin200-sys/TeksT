const __clone = (v)=>{try{return structuredClone(v);}catch(_){return JSON.parse(JSON.stringify(v));}};
/**
 * TeksT UXP Entry Controller
 * Coordinates pinned live preview, collapsible preset folders,
 * per-preset Font/Warp/Style editor, and preset create/update/delete.
 */

import {
  getPhotoshopContext,
  getActiveTextLayers,
  selectLayerById,
  moveLayerIntoGroupById,
  runInModal,
  duplicateTextLayerNonDestructive,
  readSelectedLayerEffects,
  subscribeSelectionChanges,
  createGroupFromLayers,
  buildGroupName
} from "./photoshop.js";
import { applyWarpToTextLayer, getWarpModeInfo } from "./warp-engine.js";
import {
  applyTypographyToLayer,
  applyLayerEffectsToLayer,
  createMultiStrokeLayer,
  parseLayerEffectsDescriptorToStyle
} from "./style-engine.js";
import {
  getFontInventory,
  checkPresetFontAvailability,
  pickLocalFontFile
} from "./font-manager.js";
import {
  collectFontDependencies,
  checkFontDependencies,
  downloadFontDependency
} from "./font-dependencies.js";
import {
  exportFontPackage,
  pickTargetFolder
} from "./font-package.js";
import * as FontUI from "./font-manager-ui.js";
import {
  loadBuiltInPresets,
  getAllPresets,
  filterAndSortPresets,
  toggleFavoritePreset,
  markPresetUsed,
  updateExistingPreset,
  applyImportedPresetChanges,
  saveNewPreset,
  deletePresetById,
  validatePresetSchema
} from "./preset-manager.js";
import {
  buildPresetSharePackage,
  createImportResolution,
  getPresetShareByteSize,
  MAX_PRESET_SHARE_BYTES,
  parsePresetShareFile,
  PRESET_SHARE_PLUGIN_VERSION
} from "./preset-sharing.js";
import { renderLivePreview, getPreviewWarpLabel } from "./preview-engine.js";
import {
  readLayerMetaSync,
  writeLayerMeta,
  findLayerById,
  removeLayerById,
  buildMeta
} from "./preset-metadata.js";
import { createIcon, hydrateIcons } from "./icons.js";
import { perfEnabled, perfMeasure, perfReport } from "./perf.js";
import { installPanelScroll } from "./panel-scroll.js";
import {
  loadFavorites,
  loadPrefs,
  savePrefs,
  loadCustomFolders,
  saveCustomFolders,
  loadHiddenFolders,
  saveHiddenFolders
} from "./storage.js";

function buildGroupNameForLayer(layerName, presetName) {
  try {
    return buildGroupName(layerName, presetName);
  } catch (_) {
    return (layerName || "Text") + " - " + (presetName || "TeksT");
  }
}

const FAVORITES_FOLDER_ID = "favorites";
const FAVORITES_FOLDER = { id: FAVORITES_FOLDER_ID, label: "Favorit" };
const FOLDER_DEFS = [
  { id: "comic", label: "Comic SFX" },
  { id: "manga", label: "Manga SFX" },
  { id: "cartoon", label: "Cartoon" },
  { id: "typography", label: "Typography" }
];

function getFolderList() {
  const hidden = state.hiddenFolders || new Set();
  const all = [...FOLDER_DEFS, ...(state.customFolders || [])];
  return [FAVORITES_FOLDER, ...all.filter((folder) => !hidden.has(folder.id))];
}

const state = {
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
  hiddenFolders: new Set(),
  menuFolderId: null,
  favoriteRenderToken: 0,
  editorSyncToken: 0,
  installedFonts: new Set(),
  deviceFonts: [],
  deviceFontLookup: new Map(),
  fontDependencies: [],
  fontCheckResult: null,
  fontCheckDone: false,
  fontDownloadCancel: false,
  fontDownloadController: null,
  fontDownloadBusy: false,
  fontDownloads: new Map(),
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

const el = {};

// ---- Frame scheduling ------------------------------------------------------
// UXP builds may not expose requestAnimationFrame; fall back to a 16ms timer.
const HAS_RAF = (() => {
  try {
    return typeof window !== "undefined" && typeof window.requestAnimationFrame === "function";
  } catch (_) {
    return false;
  }
})();

let rafWorks = null; // null = untested, true = fires, false = broken in this UXP build

function nextFrame(callback) {
  const handle = { raf: false, id: null, fallback: null, done: false };
  const run = () => {
    if (handle.done) return;
    handle.done = true;
    if (handle.fallback) {
      try {
        clearTimeout(handle.fallback);
      } catch (_) {}
      handle.fallback = null;
    }
    callback();
  };
  // Some UXP builds expose requestAnimationFrame but never fire it. Test it
  // once with a short timer, then use plain timers for the rest of the session
  // so input feedback never waits on a frame that will not arrive.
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
      if (rafWorks === null) rafWorks = false;
      run();
    }, 32);
  } else {
    handle.id = setTimeout(run, 16);
  }
  return handle;
}

function cancelFrame(handle) {
  if (!handle || handle.done) return;
  handle.done = true;
  try {
    if (handle.raf && handle.id != null) window.cancelAnimationFrame(handle.id);
  } catch (_) {
    // Frame already ran.
  }
  try {
    if (!handle.raf && handle.id != null) clearTimeout(handle.id);
    if (handle.fallback != null) clearTimeout(handle.fallback);
  } catch (_) {
    // Timer already fired.
  }
}

function nowMs() {
  try {
    if (typeof performance !== "undefined" && typeof performance.now === "function") return performance.now();
  } catch (_) {}
  return Date.now();
}

function cacheElements() {
  el.statusBar = document.getElementById("layer-status-bar");
  el.statusDot = document.getElementById("status-dot");
  el.statusLabel = document.getElementById("layer-status-label");
  el.statusMeta = document.getElementById("layer-status-meta");
  el.previewCanvas = document.getElementById("live-preview-canvas");
  el.previewWarpLabel = document.getElementById("preview-warp-label");
  el.previewFontLabel = document.getElementById("preview-font-label");
  el.panelContent = document.querySelector(".panel-content");
  el.activePresetName = document.getElementById("active-preset-name");
  el.activePresetCategory = document.getElementById("active-preset-category");
  el.btnEditActive = document.getElementById("btn-edit-active");
  el.viewLibrary = document.getElementById("view-library");
  el.viewEditor = document.getElementById("view-editor");
  el.editorTitleLabel = document.getElementById("editor-title-label");
  el.presetFolders = document.getElementById("preset-folders");
  el.presetSearch = document.getElementById("preset-search");
  el.toast = document.getElementById("toast-banner");
  el.btnAddFolder = document.getElementById("btn-add-folder");
  el.btnImportPresets = document.getElementById("btn-import-presets");
  el.btnExportAllPresets = document.getElementById("btn-export-all-presets");
  el.folderMenu = document.getElementById("folder-menu");
  el.folderModal = document.getElementById("folder-create-row");
  el.folderNameInput = document.getElementById("folder-name-input");
  el.folderModalCreate = document.getElementById("btn-folder-create");
  el.folderModalCancel = document.getElementById("btn-folder-cancel");
  el.shareModal = document.getElementById("preset-sharing-modal");
  el.shareModalTitle = document.getElementById("preset-sharing-title");
  el.shareModalMessage = document.getElementById("preset-sharing-message");
  el.shareImportList = document.getElementById("preset-sharing-list");
  el.sharePreviewName = document.getElementById("preset-sharing-preview-name");
  el.sharePreviewMeta = document.getElementById("preset-sharing-preview-meta");
  el.sharePreviewCanvas = document.getElementById("preset-sharing-preview-canvas");
  el.sharePreviewDetails = document.getElementById("preset-sharing-preview-details");
  el.shareConflict = document.getElementById("preset-sharing-conflict");
  el.shareConflictMessage = document.getElementById("preset-sharing-conflict-message");
  el.shareRenameInput = document.getElementById("preset-sharing-rename");
  el.shareExportOptions = document.getElementById("preset-sharing-export-options");
  el.shareExportAuthor = document.getElementById("preset-sharing-export-author");

  el.editName = document.getElementById("preset-edit-name");
  el.editCategory = document.getElementById("preset-edit-category");
  el.editSample = document.getElementById("preset-edit-sample");

  el.warpStyle = document.getElementById("warp-style-select");
  el.warpModeIndicator = document.getElementById("warp-mode-indicator");
  el.warpCustomNotice = document.getElementById("warp-custom-notice");
  el.warpStyleCaption = document.getElementById("warp-style-caption");
  el.warpBend = document.getElementById("warp-bend");
  el.warpBendVal = document.getElementById("warp-bend-val");
  el.warpHdist = document.getElementById("warp-hdist");
  el.warpHdistVal = document.getElementById("warp-hdist-val");
  el.warpVdist = document.getElementById("warp-vdist");
  el.warpVdistVal = document.getElementById("warp-vdist-val");

  el.fontSize = document.getElementById("style-font-size");
  el.fontSizeVal = document.getElementById("style-font-size-val");
  el.tracking = document.getElementById("style-tracking");
  el.trackingVal = document.getElementById("style-tracking-val");
  el.hScale = document.getElementById("style-hscale");
  el.hScaleVal = document.getElementById("style-hscale-val");
  el.vScale = document.getElementById("style-vscale");
  el.vScaleVal = document.getElementById("style-vscale-val");
  el.leading = document.getElementById("style-leading");
  el.leadingVal = document.getElementById("style-leading-val");
  el.autoLeading = document.getElementById("style-auto-leading");
  el.baselineShift = document.getElementById("style-baseline-shift");
  el.baselineShiftVal = document.getElementById("style-baseline-shift-val");
  el.autoKerning = document.getElementById("style-auto-kerning");
  el.antiAlias = document.getElementById("style-antialias");
  el.fauxBold = document.getElementById("style-faux-bold");
  el.fauxItalic = document.getElementById("style-faux-italic");
  el.underline = document.getElementById("style-underline");
  el.strikeThrough = document.getElementById("style-strike-through");
  el.ligatures = document.getElementById("style-ligatures");
  el.capitalization = document.getElementById("style-capitalization");
  el.baseline = document.getElementById("style-baseline");

  el.fillSolidControls = document.getElementById("fill-solid-controls");
  el.fillGradientControls = document.getElementById("fill-gradient-controls");
  el.fillSolidColor = document.getElementById("fill-solid-color");
  el.gradStop0 = document.getElementById("grad-stop-0");
  el.gradStop1 = document.getElementById("grad-stop-1");
  el.gradAngle = document.getElementById("grad-angle");
  el.gradAngleVal = document.getElementById("grad-angle-val");

  el.strokeEnabled = document.getElementById("stroke-enabled");
  el.strokeColor = document.getElementById("stroke-color");
  el.strokeWidth = document.getElementById("stroke-width");
  el.strokeWidthVal = document.getElementById("stroke-width-val");
  el.strokeMulti = document.getElementById("stroke-multi");
  el.strokeMultiControls = document.getElementById("stroke-multi-controls");
  el.strokeSecColor = document.getElementById("stroke-sec-color");
  el.strokeSecWidth = document.getElementById("stroke-sec-width");
  el.strokeSecWidthVal = document.getElementById("stroke-sec-width-val");

  el.shadowEnabled = document.getElementById("shadow-enabled");
  el.shadowColor = document.getElementById("shadow-color");
  el.shadowDist = document.getElementById("shadow-dist");
  el.shadowDistVal = document.getElementById("shadow-dist-val");
  el.shadowBlur = document.getElementById("shadow-blur");
  el.shadowBlurVal = document.getElementById("shadow-blur-val");

  el.fxOuterGlow = document.getElementById("fx-outer-glow");
  el.fxInnerGlow = document.getElementById("fx-inner-glow");
  el.fxBevel = document.getElementById("fx-bevel");
  el.fxSatin = document.getElementById("fx-satin");

  el.fontStatusBanner = document.getElementById("font-status-banner");
  el.fontStatusDot = document.getElementById("font-status-dot");
  el.fontSearchInput = document.getElementById("font-search-input");
  el.fontDeviceSelect = document.getElementById("font-device-select");
  el.fontResultsMeta = document.getElementById("font-results-meta");
}

function normalizeFontLookupName(name) {
  return String(name || "").replace(/[^a-z0-9]/gi, "").toLowerCase();
}

function rebuildDeviceFontLookup() {
  const lookup = new Map();
  for (const font of state.deviceFonts) {
    const names = [font.postScript, font.family];
    for (const name of names) {
      const key = normalizeFontLookupName(name);
      if (key && !lookup.has(key)) lookup.set(key, font);
    }
  }
  state.deviceFontLookup = lookup;
}

function getLayerFontForPreview(fontName) {
  const name = String(fontName || "").trim();
  if (!name || /^(default|unknown)$/i.test(name)) return null;
  const font = state.deviceFontLookup.get(normalizeFontLookupName(name));
  return font || { family: name, postScript: name };
}

function updatePanelLayout() {
  const width =
    (document.documentElement && document.documentElement.clientWidth) ||
    (document.body && document.body.clientWidth) ||
    window.innerWidth ||
    360;
  const height =
    (document.documentElement && document.documentElement.clientHeight) ||
    window.innerHeight ||
    720;
  const root = document.documentElement;
  root.classList.remove("panel-wide", "panel-medium", "panel-narrow", "panel-short");
  if (width >= 560) root.classList.add("panel-wide");
  else if (width >= 420) root.classList.add("panel-medium");
  else root.classList.add("panel-narrow");
  if (height < 620) root.classList.add("panel-short");
}

let layoutHandle = null;

// Resizing a docked panel fires a burst of events and each layout pass reads
// clientWidth (a forced reflow). One pass per frame is enough.
function schedulePanelLayout() {
  if (layoutHandle) return;
  layoutHandle = nextFrame(() => {
    layoutHandle = null;
    updatePanelLayout();
    invalidatePanelScroll();
  });
}

// The wheel smoother caches scroll extents; tell it when the content height
// could have changed so it re-measures once instead of every frame.
function invalidatePanelScroll() {
  try {
    if (state.panelScroll && typeof state.panelScroll.invalidate === "function") {
      state.panelScroll.invalidate();
    }
  } catch (_) {}
}

// Move to a known position and stop any smoother tween aimed at the old one.
function resetPanelScroll(top) {
  try {
    if (state.panelScroll && typeof state.panelScroll.reset === "function") {
      state.panelScroll.reset(top);
      return;
    }
  } catch (_) {}
  try {
    if (el.panelContent) el.panelContent.scrollTop = top;
  } catch (_) {}
  invalidatePanelScroll();
}

function showToast(message, type = "info") {
  el.toast.textContent = message;
  el.toast.className = `toast-banner fixed bottom-28 right-6 z-30 px-gutter-lg py-gutter-sm rounded-md bg-light-inverse-surface dark:bg-dark-inverse-surface text-light-inverse-on-surface dark:text-dark-inverse-on-surface font-label text-label-md border border-light-outline dark:border-dark-outline shadow-lg is-visible ${type === "error" ? "is-error" : type === "success" ? "is-success" : ""}`;
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => {
    el.toast.classList.remove("is-visible");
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
  if (!banner || !message || !review) return;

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
  // Detect a previously-applied TeksT preset on the selected text layer.
  // Use a cache keyed by layer id to avoid a synchronous batchPlay on every
  // status refresh (which made the panel feel heavy).
  try {
    if (ctx && ctx.ok && Array.isArray(ctx.textLayers) && ctx.textLayers.length > 0) {
      const layerId = ctx.textLayers[0].id;
      if (state._layerMetaCache && state._layerMetaCache.id === layerId) {
        ctx.managedPreset = state._layerMetaCache.meta;
      } else {
        ctx.managedPreset = null;
        // Async read; update cache + status meta when done.
        readLayerMeta(ctx.textLayers[0]).then((meta) => {
          try {
            state._layerMetaCache = { id: layerId, meta };
            if (state.psContext && state.psContext.textLayers && state.psContext.textLayers[0] && state.psContext.textLayers[0].id === layerId) {
              state.psContext.managedPreset = meta;
              let metaText = state.psContext.meta || "";
              if (meta && meta.presetName) {
                metaText = (metaText ? metaText + " • " : "") + "Current Preset: " + meta.presetName;
              }
              if (el.statusMeta) el.statusMeta.textContent = metaText;
            }
          } catch (_) {}
        }).catch(() => {});
      }
    } else {
      ctx.managedPreset = null;
      state._layerMetaCache = null;
    }
  } catch (_) {
    if (ctx) ctx.managedPreset = null;
  }

  const stateClass = ctx.ok ? "is-ready" : ctx.code === "NO_DOCUMENT" ? "is-error" : "is-warning";
  el.statusBar.className = `layer-status-bar sr-only ${stateClass}`;
  if (el.statusDot) el.statusDot.className = `status-dot ${stateClass}`;
  el.statusLabel.textContent = ctx.message;
  let metaText = ctx.meta || "";
  if (ctx.managedPreset && ctx.managedPreset.presetName) {
    metaText = (metaText ? metaText + " • " : "") + "Current Preset: " + ctx.managedPreset.presetName;
  }
  el.statusMeta.textContent = metaText;

  const hasText = ctx.ok && ctx.textLayers.length > 0;
  document.getElementById("btn-apply-selected").disabled = !hasText;
  const multiBtn = document.getElementById("btn-apply-multi");
  if (multiBtn) multiBtn.disabled = !hasText;
  document.getElementById("btn-apply-warp").disabled = !hasText;

  schedulePreviewRefresh({ quality: "full" });
  endStatus();
}

function setViewMode(mode) {
  state.viewMode = mode;
  el.viewLibrary.classList.toggle("is-active", mode === "library");
  el.viewEditor.classList.toggle("is-active", mode === "editor");
  if (el.panelContent) resetPanelScroll(0);
  if (mode === "library") {
    state.editorSyncToken += 1;
    el.viewEditor.classList.remove("editor-syncing");
    el.viewEditor.removeAttribute("aria-busy");
    if (state.libraryDirty) scheduleLibraryRender();
  }
  if (mode === "editor" && state.activeConfig && el.editorTitleLabel) {
    el.editorTitleLabel.textContent = `Edit: ${state.activeConfig.name}`;
  }
  if (mode === "editor" && (state.controlsDirty || state.fontPanelDirty)) scheduleEditorSync();
}

function selectPreset(preset, options = {}) {
  const shouldRerender =
    options.rerender === true || (options.rerender !== false && state.viewMode !== "editor");
  state.activePresetId = preset.id;
  state.activeConfig = __clone(preset);
  try {
    const prefs = loadPrefs();
    // localStorage writes are synchronous; skip the rewrite when nothing changed.
    if (prefs.lastPresetId !== preset.id) savePrefs({ ...prefs, lastPresetId: preset.id });
  } catch (_) {
    // Storage is optional; selecting a preset must still work.
  }
  // Rebuilding the library destroys the card whose click handler is running,
  // which can hang the UXP panel, so the editor path skips this.
  if (shouldRerender) updatePresetSelection();
  // Let the selection border paint first, then render the preview. Rendering
  // synchronously inside the click handler made preset clicks feel delayed.
  schedulePreviewRefresh();
  // The editor holds ~50 native controls; syncing them while it is hidden was
  // the bulk of the delay users felt when clicking a preset.
  if (state.viewMode === "editor" && options.syncControls !== false) {
    state.controlsDirty = true;
    state.fontPanelDirty = true;
    scheduleEditorSync();
  } else if (state.viewMode !== "editor") {
    markControlsDirty();
  }
  if (el.activePresetName) el.activePresetName.textContent = preset.name || "Preset";
  if (el.activePresetCategory) el.activePresetCategory.textContent = getCategoryLabel(preset.category || "comic");
  if (state.viewMode === "editor" && el.editorTitleLabel) {
    el.editorTitleLabel.textContent = "Edit: " + preset.name;
  }
}

function showPreviewMessage(message) {
  if (!el.previewCanvas) return;
  el.previewCanvas.classList.add("is-message");
  el.previewCanvas.innerHTML = `<div class="preview-message">${message}</div>`;
  if (el.previewWarpLabel) el.previewWarpLabel.textContent = "—";
  if (el.previewFontLabel) el.previewFontLabel.textContent = "—";
}

const PREVIEW_INTERACTIVE_GAP_MS = 32; // minimum spacing between draft renders
const PREVIEW_SETTLE_MS = 180; // full-quality pass once input stops

function schedulePreviewRefresh(options = {}) {
  const quality = options && options.quality === "full" ? "full" : "interactive";

  // Host-driven updates (status/selection changes) must never downgrade the
  // preview: render them directly at full quality on the next frame.
  if (quality === "full") {
    if (state.previewRefreshTimer) return;
    state.previewRefreshTimer = nextFrame(() => {
      state.previewRefreshTimer = null;
      refreshPreview("full");
    });
    return;
  }

  // Interactive changes paint a cheaper draft on the next frame (or shortly
  // after when the last render was expensive), then one full-quality pass runs
  // once typing / dragging stops. Interaction stays at frame rate without
  // permanently losing glow and secondary-stroke detail.
  if (state.previewSettleTimer) clearTimeout(state.previewSettleTimer);
  state.previewSettleTimer = setTimeout(() => {
    state.previewSettleTimer = null;
    refreshPreview("full");
  }, PREVIEW_SETTLE_MS);

  if (state.previewRefreshTimer) return;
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
  if (state.isUxp) return Math.max(14, Math.min(30, source * 0.42));
  return Math.max(16, Math.min(56, source * 0.5));
}

function refreshPreview(quality) {
  if (!state.activeConfig) return;
  const interactive = quality === "interactive";
  const startedAt = nowMs();
  let previewText = state.activeConfig.sampleText || "TeksT";
  try {
    if (el.previewCanvas) el.previewCanvas.classList.remove("is-message");
    const previewSize = getPreviewFontSize(state.activeConfig);

    // Always automatic: use the selected Photoshop text layer, falling back to
    // the preset sample so the studio never goes blank.
    const ctx = state.psContext;
    const hasLayerText = Boolean(ctx && ctx.ok && ctx.previewText);
    if (hasLayerText) previewText = ctx.previewText;
    const fontStatus = checkPresetFontAvailability(state.activeConfig, state.installedFonts);
    const layerFont = !fontStatus.available && hasLayerText
      ? getLayerFontForPreview(ctx.currentFont)
      : null;
    const previewConfig = hasLayerText && (ctx.paragraphAlignment || layerFont)
      ? {
          ...state.activeConfig,
          typography: {
            ...state.activeConfig.typography,
            ...(ctx.paragraphAlignment ? { previewAlignment: ctx.paragraphAlignment } : {}),
            ...(layerFont
              ? { fontFamily: layerFont.family, fontPostScript: layerFont.postScript }
              : {})
          }
        }
      : state.activeConfig;

    renderLivePreview(el.previewCanvas, previewConfig, previewText, previewSize, {
      quality: interactive ? "interactive" : "full"
    });

    if (!interactive) {
      if (el.previewWarpLabel) {
        el.previewWarpLabel.textContent = getPreviewWarpLabel(state.activeConfig.warp);
      }

      if (el.previewFontLabel) {
        el.previewFontLabel.textContent = fontStatus.available
          ? fontStatus.family
          : `Missing: ${fontStatus.family}${layerFont ? ` — using layer font ${layerFont.family}` : ""}`;
      }
    }
  } catch (err) {
    console.error("TeksT preview error:", err);
    try {
      if (el.previewCanvas) {
        el.previewCanvas.classList.remove("is-message");
        el.previewCanvas.textContent = previewText;
      }
      if (el.previewWarpLabel) el.previewWarpLabel.textContent = "—";
      if (el.previewFontLabel) el.previewFontLabel.textContent = "—";
    } catch (_) {
      // Nothing more we can do; leave the previous preview on screen.
    }
  }
  // Rolling average of the real render cost, used by the scheduler above.
  state.previewCost = state.previewCost * 0.7 + (nowMs() - startedAt) * 0.3;
}

// Every <input>/<select> in a UXP panel is a host-native widget, so a single
// assignment can cost far more than in a browser. The editor holds ~50 of them;
// writing all of them on every preset click is what made clicks feel delayed.
// These helpers only touch a control when its value actually changes.
function setCtlValue(input, value) {
  if (!input) return;
  const next = value == null ? "" : String(value);
  if (input.value !== next) input.value = next;
}

function setCtlChecked(input, checked) {
  if (!input) return;
  const next = Boolean(checked);
  if (input.checked !== next) input.checked = next;
}

function setCtlText(node, text) {
  if (!node) return;
  const next = text == null ? "" : String(text);
  if (node.textContent !== next) node.textContent = next;
}

function setCtlDisplay(node, display) {
  if (!node) return;
  if (node.style.display !== display) node.style.display = display;
}

function setCtlDisabled(node, disabled) {
  if (!node) return;
  const next = Boolean(disabled);
  if (node.disabled !== next) node.disabled = next;
}

// The editor is the only consumer of these controls. While the library is on
// screen the sync is deferred, and run once by setViewMode("editor").
function markControlsDirty() {
  state.controlsDirty = true;
  state.fontPanelDirty = true;
}

function scheduleEditorSync() {
  const token = ++state.editorSyncToken;
  const endSync = perfMeasure("editorSync");
  let spanClosed = false;
  const closeSpan = () => {
    if (spanClosed) return;
    spanClosed = true;
    endSync();
  };
  const phases = ["warp", "typography", "appearance"];
  let phase = 0;
  el.viewEditor.classList.add("editor-syncing");
  el.viewEditor.setAttribute("aria-busy", "true");

  const finish = () => {
    if (token !== state.editorSyncToken) return;
    el.viewEditor.classList.remove("editor-syncing");
    el.viewEditor.removeAttribute("aria-busy");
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
  if (!cfg) return;

  if (!section || section === "warp") {
    setCtlValue(el.editName, cfg.name || "");
    setCtlValue(el.editCategory, cfg.category || "comic");
    setCtlValue(el.editSample, cfg.sampleText || "");
    setCtlValue(el.warpStyle, cfg.warp.style || "none");
    const warpInfo = getWarpModeInfo(cfg.warp.style || "none");
    setCtlText(el.warpModeIndicator, warpInfo.mode === "custom" ? "Custom Warp" : "Native Warp");
    setCtlDisplay(el.warpCustomNotice, warpInfo.mode === "custom" ? "block" : "none");
    syncWarpPresets();
    setCtlValue(el.warpBend, cfg.warp.bend ?? 0);
    setCtlText(el.warpBendVal, `${cfg.warp.bend ?? 0}%`);
    setCtlValue(el.warpHdist, cfg.warp.horizontalDistortion ?? 0);
    setCtlText(el.warpHdistVal, `${cfg.warp.horizontalDistortion ?? 0}%`);
    setCtlValue(el.warpVdist, cfg.warp.verticalDistortion ?? 0);
    setCtlText(el.warpVdistVal, `${cfg.warp.verticalDistortion ?? 0}%`);
    document.querySelectorAll("#warp-direction-bar .seg-btn").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.dir === (cfg.warp.direction || "horizontal"));
    });
  }

  if (!section || section === "typography") {
    setCtlValue(el.fontSize, cfg.typography.fontSize || 72);
    setCtlText(el.fontSizeVal, `${cfg.typography.fontSize || 72}pt`);
    setCtlValue(el.tracking, cfg.typography.tracking ?? 0);
    setCtlText(el.trackingVal, `${cfg.typography.tracking ?? 0}`);
    setCtlValue(el.hScale, cfg.typography.horizontalScale ?? 100);
    setCtlText(el.hScaleVal, `${cfg.typography.horizontalScale ?? 100}%`);
    setCtlValue(el.vScale, cfg.typography.verticalScale ?? 100);
    setCtlText(el.vScaleVal, `${cfg.typography.verticalScale ?? 100}%`);
    const leading = cfg.typography.leading ?? Math.round((cfg.typography.fontSize || 72) * 1.2);
    setCtlValue(el.leading, leading);
    setCtlText(el.leadingVal, `${leading}pt`);
    setCtlChecked(el.autoLeading, cfg.typography.useAutoLeading ?? cfg.typography.leading == null);
    setCtlDisabled(el.leading, el.autoLeading.checked);
    setCtlValue(el.baselineShift, cfg.typography.baselineShift ?? 0);
    setCtlText(el.baselineShiftVal, `${cfg.typography.baselineShift ?? 0}pt`);
    syncIconToggleStates(cfg);
    setCtlValue(el.autoKerning, cfg.typography.autoKerning || "METRICS");
    setCtlValue(el.antiAlias, cfg.typography.antiAliasMethod || "SHARP");
    setCtlChecked(el.fauxBold, Boolean(cfg.typography.fauxBold));
    setCtlChecked(el.fauxItalic, Boolean(cfg.typography.fauxItalic));
    setCtlValue(el.underline, cfg.typography.underline || "NONE");
    setCtlValue(el.strikeThrough, cfg.typography.strikeThrough || "STRIKEOFF");
    setCtlChecked(el.ligatures, cfg.typography.ligatures !== false);
    setCtlValue(
      el.capitalization,
      cfg.typography.capitalization || (cfg.typography.allCaps ? "ALLCAPS" : "NORMAL")
    );
    setCtlValue(el.baseline, cfg.typography.baseline || "NORMAL");
  }

  if (!section || section === "appearance") {
    const isGrad = cfg.fill.type === "gradient";
    document.querySelectorAll("#fill-type-bar .seg-btn").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.fill === (isGrad ? "gradient" : "solid"));
    });
    setCtlDisplay(el.fillSolidControls, isGrad ? "none" : "flex");
    setCtlDisplay(el.fillGradientControls, isGrad ? "block" : "none");
    setCtlValue(el.fillSolidColor, cfg.fill.solidColor || "#FFE600");
    setCtlValue(el.gradStop0, cfg.fill.stops?.[0]?.color || "#FFF23B");
    setCtlValue(el.gradStop1, cfg.fill.stops?.[cfg.fill.stops.length - 1]?.color || "#E51919");
    setCtlValue(el.gradAngle, cfg.fill.angle ?? -90);
    setCtlText(el.gradAngleVal, `${cfg.fill.angle ?? -90}°`);
    setCtlChecked(el.strokeEnabled, Boolean(cfg.stroke?.enabled));
    setCtlValue(el.strokeColor, cfg.stroke?.color || "#0F0F12");
    setCtlValue(el.strokeWidth, cfg.stroke?.width || 8);
    setCtlText(el.strokeWidthVal, `${cfg.stroke?.width || 8}px`);
    setCtlChecked(el.strokeMulti, Boolean(cfg.stroke?.multiStroke));
    setCtlDisplay(el.strokeMultiControls, cfg.stroke?.multiStroke ? "flex" : "none");
    setCtlValue(el.strokeSecColor, cfg.stroke?.secondaryColor || "#FFFFFF");
    setCtlValue(el.strokeSecWidth, cfg.stroke?.secondaryWidth || 14);
    setCtlText(el.strokeSecWidthVal, `${cfg.stroke?.secondaryWidth || 14}px`);
    setCtlChecked(el.shadowEnabled, Boolean(cfg.shadow?.dropShadow?.enabled));
    setCtlValue(el.shadowColor, cfg.shadow?.dropShadow?.color || "#000000");
    setCtlValue(el.shadowDist, cfg.shadow?.dropShadow?.distance ?? 10);
    setCtlText(el.shadowDistVal, `${cfg.shadow?.dropShadow?.distance ?? 10}px`);
    setCtlValue(el.shadowBlur, cfg.shadow?.dropShadow?.blur ?? 0);
    setCtlText(el.shadowBlurVal, `${cfg.shadow?.dropShadow?.blur ?? 0}px`);
    setCtlChecked(el.fxOuterGlow, Boolean(cfg.effects?.outerGlow?.enabled));
    setCtlChecked(el.fxInnerGlow, Boolean(cfg.effects?.innerGlow?.enabled));
    setCtlChecked(el.fxBevel, Boolean(cfg.effects?.bevelEmboss?.enabled));
    setCtlChecked(el.fxSatin, Boolean(cfg.effects?.satin?.enabled));
  }

  if (!section) syncUxpSelectLabels();
}

function syncIconToggleStates(cfg) {
  const setPressed = (id, pressed) => {
    const btn = document.getElementById(id);
    if (!btn) return;
    const next = pressed ? "true" : "false";
    if (btn.getAttribute("aria-pressed") === next) return;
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
  const capitalization =
    cfg?.typography?.capitalization || (cfg?.typography?.allCaps ? "ALLCAPS" : "NORMAL");
  setPressed("toggle-all-caps", capitalization === "ALLCAPS");
  setPressed("toggle-small-caps", capitalization === "SMALLCAPS");
  setPressed("toggle-super", cfg?.typography?.baseline === "SUPERSCRIPT");
  setPressed("toggle-sub", cfg?.typography?.baseline === "SUBSCRIPT");
}

const CARD_CLASS_BASE =
  "h-full flex flex-row items-center gap-gutter-sm p-gutter-md rounded-md bg-light-surface-container dark:bg-dark-surface-container cursor-pointer transition-colors duration-state-change ease-state-change ";
const CARD_CLASS_SELECTED = "border-2 border-light-primary-container dark:border-dark-primary-container";
const CARD_CLASS_IDLE =
  "border-2 border-light-outline-variant dark:border-dark-outline-variant hover:border-light-outline dark:hover:border-dark-outline";

const thumbCache = new Map();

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

// Rendering a thumbnail builds dozens of styled spans. Cache the markup per
// preset instead of rebuilding it every time the library is shown.
function getPresetThumbMarkup(preset) {
  const key = thumbCacheKey(preset);
  if (key && thumbCache.has(key)) return thumbCache.get(key);
  const holder = document.createElement("span");
  holder.className = "sfx-text-render";
  renderLivePreview(holder, preset, preset.sampleText, 12);
  const markup = holder.innerHTML;
  if (key) {
    if (thumbCache.size > 400) thumbCache.clear();
    thumbCache.set(key, markup);
  }
  return markup;
}

// Cards are expensive subtrees (thumbnail layers, title, badges, actions).
// Rebuilding them for every search keystroke was the main source of list jank,
// so an unchanged preset reuses its existing node instead.
const cardCache = new Map();
const CARD_CACHE_LIMIT = 500;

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
  // Re-selecting the same preset must not restyle 16 cards.
  if (card.getAttribute("data-selected") === next) return;
  card.setAttribute("data-selected", next);
  card.className = CARD_CLASS_BASE + (isSelected ? CARD_CLASS_SELECTED : CARD_CLASS_IDLE);
  card.setAttribute("data-component-id", isSelected ? "card-action-selected" : "card-action");
}

// Selecting a preset only changes a border, so the whole library is not
// rebuilt (which used to re-render every thumbnail and reset the scroll).
function updatePresetSelection() {
  if (!el.presetFolders) return;
  const cards = el.presetFolders.querySelectorAll("article[data-preset-id]");
  for (let index = 0; index < cards.length; index += 1) {
    applyCardSelection(cards[index], cards[index].getAttribute("data-preset-id") === state.activePresetId);
  }
}

function buildPresetCard(preset, favorites, folderId) {
  const missingFont = Boolean(
    (state.fontDependencies || []).find(
      (dep) => dep.family === (preset.typography && preset.typography.fontFamily)
    )?.missing
  );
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
  thumb.className =
    "flex items-center justify-center h-7 w-14 rounded-sm bg-light-surface-container-lowest dark:bg-dark-surface-container-lowest border border-light-outline-variant dark:border-dark-outline-variant overflow-hidden px-gutter-sm shrink-0";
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

  // Missing Font badge for presets whose required font is not installed.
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
    fav.className = isFavorite
      ? "text-favorite is-favorite"
      : "text-light-outline dark:text-dark-outline hover:text-favorite";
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
      if (
        cachedCard.getAttribute("data-preset-id") === preset.id &&
        typeof cachedCard._tekstSyncFav === "function"
      ) {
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
  editBtn.className =
    "inline-flex items-center justify-center w-8 h-8 rounded bg-light-surface-container-high dark:bg-dark-surface-container-high text-light-on-surface dark:text-dark-on-surface border border-light-outline-variant dark:border-dark-outline-variant hover:bg-light-surface-container-highest dark:hover:bg-dark-surface-container-highest";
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
  copyBtn.className =
    "inline-flex items-center justify-center w-8 h-8 rounded bg-light-surface-container-high dark:bg-dark-surface-container-high text-light-on-surface-variant dark:text-dark-on-surface-variant border border-light-outline-variant dark:border-dark-outline-variant hover:text-light-on-surface dark:hover:text-light-on-surface hover:bg-light-surface-container-highest dark:hover:bg-dark-surface-container-highest";
  copyBtn.title = "Duplicate preset";
  copyBtn.setAttribute("aria-label", "Duplicate preset " + preset.name);
  copyBtn.appendChild(createIcon("content_copy"));
  copyBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    copyPresetLayerStyle(preset);
  });
  const exportBtn = document.createElement("button");
  exportBtn.type = "button";
  exportBtn.className =
    "inline-flex items-center justify-center w-8 h-8 rounded bg-light-surface-container-high dark:bg-dark-surface-container-high text-light-on-surface-variant dark:text-dark-on-surface-variant border border-light-outline-variant dark:border-dark-outline-variant hover:text-light-on-surface dark:hover:text-light-on-surface hover:bg-light-surface-container-highest dark:hover:bg-dark-surface-container-highest";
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
    if (cardCache.size >= CARD_CACHE_LIMIT) cardCache.clear();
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
    if (started) return;
    started = true;
    let index = 0;
    // Cards are appended in small batches so a large folder never blocks the
    // panel for a single long frame while the user is scrolling.
    const CHUNK = 16;
    const step = () => {
      if (token !== state.libraryRenderToken) return;
      const fragment = document.createDocumentFragment();
      const end = Math.min(index + CHUNK, items.length);
      for (; index < end; index += 1) {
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
      if (index < items.length) setTimeout(step, 0);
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
  if (totalEl) totalEl.textContent = filteredAll.length + " presets";

  el.presetFolders.innerHTML = "";
  const searching = state.query.trim().length > 0;

  for (const folder of getFolderList()) {
    try {
      const isFavoritesFolder = folder.id === FAVORITES_FOLDER_ID;
      const items = isFavoritesFolder
        ? filteredAll.filter((preset) => favorites.has(preset.id))
        : filteredAll.filter((preset) => preset.category === folder.id);
      if (searching && items.length === 0 && !isFavoritesFolder) continue;

      const isOpen = searching || state.openFolders.has(folder.id);

      const folderBox = document.createElement("div");
      folderBox.className =
        "rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant overflow-hidden";
      folderBox.setAttribute("data-folder-id", folder.id);

      const headerBtn = document.createElement("div");
      headerBtn.className =
        "w-full flex items-center justify-between px-gutter-md py-gutter-sm bg-light-surface-container dark:bg-dark-surface-container hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high transition-colors duration-state-change ease-state-change cursor-pointer";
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
      countEl.className =
        "font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums";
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
        if (isFavoritesFolder) return;
        openFolderMenu(folder, e.clientX || 24, e.clientY || 24);
      });

      const { body, renderCards } = buildFolderBody(token, items, favorites, folder.id);
      body.style.display = isOpen ? "" : "none";
      // Only open folders build cards: a closed folder costs one header row.
      if (isOpen) renderCards();

      headerBtn.addEventListener("click", () => {
        if (searching) return;
        const nextOpen = !state.openFolders.has(folder.id);
        if (nextOpen) state.openFolders.add(folder.id);
        else state.openFolders.delete(folder.id);
        // Expand/collapse in place instead of rebuilding the list.
        body.style.display = nextOpen ? "" : "none";
        chevronSlot.innerHTML = "";
        chevronSlot.appendChild(createIcon(nextOpen ? "expand_more" : "chevron_right"));
        if (nextOpen) renderCards();
      });

      folderBox.appendChild(headerBtn);
      folderBox.appendChild(body);
      el.presetFolders.appendChild(folderBox);
    } catch (err) {
      console.error('TeksT: could not render folder "' + folder.id + '":', err);
    }
  }
}

function renderFavoriteFolderCards() {
  const folderBox = el.presetFolders.querySelector(`[data-folder-id="${FAVORITES_FOLDER_ID}"]`);
  if (!folderBox) return;
  const grid = folderBox.querySelector(".preset-grid");
  if (!grid) return;

  const favorites = new Set(loadFavorites());
  const filteredAll = filterAndSortPresets(state.allPresets, {
    query: state.query,
    category: "all",
    sort: "default"
  });
  const items = filteredAll.filter((preset) => favorites.has(preset.id));
  const count = folderBox.querySelector("[data-folder-count]");
  if (count) count.textContent = String(items.length);

  grid.innerHTML = "";
  const libraryToken = state.libraryRenderToken;
  const renderToken = ++state.favoriteRenderToken;
  let index = 0;
  const step = () => {
    if (libraryToken !== state.libraryRenderToken || renderToken !== state.favoriteRenderToken) return;
    const fragment = document.createDocumentFragment();
    const end = Math.min(index + 16, items.length);
    for (; index < end; index += 1) {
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
    if (index < items.length) setTimeout(step, 0);
  };
  step();
}

function scheduleLibraryRender() {
  if (state.libraryRenderTimer) clearTimeout(state.libraryRenderTimer);
  state.libraryRenderTimer = setTimeout(() => {
    state.libraryRenderTimer = null;
    if (state.viewMode !== "library") return;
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
  if (!state.activeConfig) return;
  // Font status and the device-font picker live in the editor: while the
  // library is on screen there is nothing to paint, so defer the work.
  if (state.viewMode !== "editor") {
    state.fontPanelDirty = true;
    return;
  }
  const check = checkPresetFontAvailability(state.activeConfig, state.installedFonts);

  if (check.available) {
    el.fontStatusBanner.className = "font-status-text flex-1 min-w-0 text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant";
    el.fontStatusBanner.textContent = `Installed in Photoshop: ${check.family} (${check.postScript}).`;
    if (el.fontStatusDot) el.fontStatusDot.className = "font-status-dot is-ready shrink-0";
  } else {
    el.fontStatusBanner.className = "font-status-text flex-1 min-w-0 text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant";
    el.fontStatusBanner.textContent = `Missing Font "${check.family}". Applying this preset keeps the layer's current font. Choose an installed device font below to change it.`;
    if (el.fontStatusDot) el.fontStatusDot.className = "font-status-dot is-warn shrink-0";
  }

  const q = (state.fontQuery || "").trim().toLowerCase();
  const activePs = state.activeConfig.typography.fontPostScript;
  const activeFam = state.activeConfig.typography.fontFamily;
  const queryKey = `${q}|${state.deviceFonts.length}`;

  // Photoshop can expose thousands of fonts. Building that <select> on every
  // preset selection froze the panel, so the list is capped and built once.
  if (state.fontOptionsKey !== queryKey) {
    const filtered = state.deviceFonts.filter(
      (f) => !q || f.label.toLowerCase().includes(q) || f.postScript.toLowerCase().includes(q)
    );
    const activeFont = filtered.find(
      (font) => font.postScript === activePs || font.family === activeFam
    );

    const options = [];
    const maxOptions = 24;
    if (activeFont) options.push(activeFont);
    for (const font of filtered) {
      if (options.length >= maxOptions) break;
      if (font === activeFont) continue;
      options.push(font);
    }

    el.fontDeviceSelect.innerHTML = "";
    if (options.length === 0) {
      const opt = document.createElement("option");
      opt.value = "";
      opt.textContent = "No matching device fonts found";
      el.fontDeviceSelect.appendChild(opt);
      setCtlText(el.fontResultsMeta, "No matching fonts. Try another search.");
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
    el.fontDeviceSelect.appendChild(optionFragment);
    setCtlText(
      el.fontResultsMeta,
      filtered.length > options.length
        ? `Showing ${options.length} of ${filtered.length} installed fonts. Search above to find more.`
        : `${filtered.length} installed font${filtered.length === 1 ? "" : "s"} available.`
    );
    state.fontOptionsKey = queryKey;
  }

  // Keep the active preset font selected without rebuilding the options, and
  // without writing every <option> (each one is a host widget write).
  const fontOptions = el.fontDeviceSelect.options || [];
  let activeIndex = -1;
  for (let index = 0; index < fontOptions.length; index += 1) {
    const opt = fontOptions[index];
    if (opt.value === activePs || (opt.dataset && opt.dataset.family === activeFam)) {
      activeIndex = index;
      break;
    }
  }
  if (activeIndex >= 0 && el.fontDeviceSelect.selectedIndex !== activeIndex) {
    el.fontDeviceSelect.selectedIndex = activeIndex;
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
      // Re-read the live selection inside the modal so we always style the
      // exact layers the user has selected in Photoshop right now.
      const liveLayers = getActiveTextLayers(doc);
      // Only ever use layers that are actually selected right now. Falling back
      // to a cached psContext snapshot risks referencing a layer that has since
      // been deleted ("The layer with an id of X does not exist").
      const targetLayers =
        liveLayers.length > 0
          ? multi
            ? liveLayers
            : [liveLayers[0]]
          : [];

      if (targetLayers.length === 0) {
        throw new Error("No editable text layer is selected.");
      }

      for (const layer of targetLayers) {
        let originalName = "Text";
        try {
          originalName = layer.name || "Text";
        } catch (_) {}

        // Detect a previously-applied TeksT preset on this layer.
        let oldMeta = null;
        try {
          oldMeta = await readLayerMeta(layer);
        } catch (_) {
          oldMeta = null;
        }

        // Same preset already applied: do nothing.
        const fontCanApply = checkPresetFontAvailability(config, state.installedFonts).available;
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
          // Remove managed extra layers from the previous preset.
          try {
            const managed = Array.isArray(oldMeta.managedLayers) ? oldMeta.managedLayers : [];
            for (const mid of managed) {
              try { await removeLayerById(doc, mid); } catch (_) {}
            }
          } catch (_) {}
        }

        const workingLayer = createCopy
          ? await duplicateTextLayerNonDestructive(layer, " (" + config.name + ")")
          : layer;

        await selectLayerById(workingLayer.id);

        let scale = 1;
        let fontWasMissing = false;

        // Each step is isolated: one unsupported effect must not roll back the
        // whole preset, which previously left the selected layer untouched.
        try {
          const fontRes = await applyTypographyToLayer(workingLayer, config.typography, state.installedFonts);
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

        // Extra editable layers created by the preset (for example the outer
        // stroke copy) belong in the same folder as the main text layer.
        const relatedLayers = [workingLayer];
        const newManagedLayers = [];
        try {
          const extraLayer = await createMultiStrokeLayer(doc, workingLayer, config, scale);
          if (extraLayer) {
            relatedLayers.push(extraLayer);
            try { newManagedLayers.push(extraLayer.id); } catch (_) {}
          }
        } catch (err) {
          skippedSteps.push(stepError("multi stroke", err));
        }

        const groupName = buildGroupNameForLayer(originalName, config.name);

        let groupId = null;
        if (isReplacement) {
          // Reuse the existing group if it still exists.
          const existingGroup = findLayerById(doc, oldMeta.groupId);
          if (existingGroup) {
            try { existingGroup.name = groupName; } catch (_) {}
            groupId = oldMeta.groupId;
            // Move any newly-created extra layers into the reused group.
            for (const rl of relatedLayers) {
              if (rl === workingLayer) continue;
              try {
                await moveLayerIntoGroupById(rl.id, groupId);
              } catch (_) {}
            }
            groupedCount += 1;
          } else {
            // Group gone: fall back to creating a new one.
            try {
              const group = await createGroupFromLayers(doc, groupName, relatedLayers);
              if (group) { groupId = group.id; groupedCount += 1; }
              else groupErrors.push("group was not created");
            } catch (groupErr) {
              groupErrors.push(groupErr.message || "grouping failed");
            }
          }
        } else {
          try {
            const group = await createGroupFromLayers(doc, groupName, relatedLayers);
            if (group) { groupId = group.id; groupedCount += 1; }
            else groupErrors.push("group was not created");
          } catch (groupErr) {
            groupErrors.push(groupErr.message || "grouping failed");
          }
        }

        // Persist TeksT preset metadata on the text layer.
        try {
          const meta = buildMeta({
            preset: config,
            layer: workingLayer,
            groupId: groupId,
            managedLayers: newManagedLayers
          });
          meta.fontApplied = !fontWasMissing;
          // Preserve original creation time if replacing.
          if (isReplacement && oldMeta && oldMeta.createdAt) meta.createdAt = oldMeta.createdAt;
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
      showToast(
        'Applied "' +
          config.name +
          '" — font "' +
          fontFailures.join('", "') +
          '" could not be applied. Kept the current font on the layer(s).' +
          (skippedSteps.length > 0 ? " Skipped: " + skippedSteps.join(", ") + "." : ""),
        "info"
      );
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
      showToast(
        'Applied "' +
          config.name +
          '" — grouped ' +
          groupedCount +
          "/" +
          appliedCount +
          " (" +
          detail +
          ").",
        "info"
      );
    } else {
      showToast(
        'Applied "' + config.name + '" to ' + appliedCount + " layer(s) — " + groupedCount + " folder(s) created.",
        "success"
      );
    }
  } catch (err) {
    showToast(err.message || "Failed to apply TeksT style.", "error");
  } finally {
    state.isApplying = false;
    endApply();
  }
}

function copyPresetLayerStyle(preset) {
  if (!preset) return;
  state.copiedLayerStyle = {
    sourceName: preset.name,
    fill: __clone(preset.fill),
    stroke: __clone(preset.stroke),
    shadow: __clone(preset.shadow),
    effects: __clone(preset.effects)
  };
  if (el.btnPasteLayerStyle) el.btnPasteLayerStyle.disabled = false;
  showToast(`Copied Layer Style from "${preset.name}".`, "success");
}

function getUxpStorageModule() {
  try {
    const req =
      (typeof globalThis !== "undefined" && typeof globalThis.require === "function" && globalThis.require) ||
      (typeof window !== "undefined" && typeof window.require === "function" && window.require);
    if (typeof req === "function") {
      const mod = req("uxp");
      return mod && mod.storage ? mod.storage : null;
    }
  } catch (_) {
    // Not running inside UXP.
  }
  return null;
}

function openFolderMenu(folder, x, y) {
  if (!el.folderMenu || !folder || folder.id === FAVORITES_FOLDER_ID) return;
  state.menuFolderId = folder.id;
  el.folderMenu.classList.remove("hidden");
  el.folderMenu.style.visibility = "hidden";
  el.folderMenu.style.left = "8px";
  el.folderMenu.style.top = "8px";
  const width = el.folderMenu.offsetWidth || 264;
  const height = el.folderMenu.offsetHeight || 180;
  const viewportW = (document.documentElement && document.documentElement.clientWidth) || 360;
  const viewportH = (window && window.innerHeight) || 640;
  el.folderMenu.style.left = `${Math.max(8, Math.min(x, viewportW - width - 8))}px`;
  el.folderMenu.style.top = `${Math.max(8, Math.min(y, viewportH - height - 8))}px`;
  el.folderMenu.style.visibility = "visible";
}

function closeFolderMenu() {
  if (el.folderMenu) el.folderMenu.classList.add("hidden");
  state.menuFolderId = null;
}

function getMenuFolder() {
  if (!state.menuFolderId) return null;
  return getFolderList().find((folder) => folder.id === state.menuFolderId) || null;
}

function openFolderModal() {
  if (!el.folderModal) return;
  el.folderModal.classList.remove("hidden");
  if (el.folderNameInput) el.folderNameInput.value = "";
  // The row sits at the top of the library right under the Add Folder button,
  // so it is already on screen; scrolling it would move it out of view.
}

function closeFolderModal() {
  if (el.folderModal) el.folderModal.classList.add("hidden");
}

function submitFolderModal() {
  const value = el.folderNameInput ? el.folderNameInput.value : "";
  const folder = addFolder(value);
  if (folder) closeFolderModal();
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
    return storageModule.localFileSystem
      .getFileForOpening({ types: ["json", "tekSt"] })
      .then(async (file) => {
        if (!file) return null;
        if (Number.isFinite(file.size) && file.size > MAX_PRESET_SHARE_BYTES) {
          throw new Error("Preset file exceeds the 5 MB import limit.");
        }
        const data = await file.read();
        let raw;
        if (typeof data === "string") {
          raw = data;
        } else if (data instanceof ArrayBuffer || (typeof Uint8Array !== "undefined" && data instanceof Uint8Array)) {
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

  // Browser fallback used by the preview build.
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
          if (input.parentNode) input.parentNode.removeChild(input);
          resolve(null);
          return;
        }
        if (file.size > MAX_PRESET_SHARE_BYTES) {
          if (input.parentNode) input.parentNode.removeChild(input);
          reject(new Error("Preset file exceeds the 5 MB import limit."));
          return;
        }
        const reader = new FileReader();
        reader.onload = () => {
          if (input.parentNode) input.parentNode.removeChild(input);
          resolve({ raw: String(reader.result || ""), name: file.name || "preset file" });
        };
        reader.onerror = () => {
          if (input.parentNode) input.parentNode.removeChild(input);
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
  if (el.shareModal) el.shareModal.classList.add("hidden");
  if (el.shareImportList) el.shareImportList.classList.remove("hidden");
  const preview = document.querySelector(".preset-sharing-preview");
  if (preview) preview.classList.remove("hidden");
  if (el.shareConflict) el.shareConflict.classList.add("hidden");
  if (el.shareExportOptions) el.shareExportOptions.classList.add("hidden");
  const previewActions = document.getElementById("preset-sharing-preview-actions");
  const conflictActions = document.getElementById("preset-sharing-conflict-actions");
  if (previewActions) previewActions.classList.remove("hidden");
  if (conflictActions) conflictActions.classList.add("hidden");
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
    if (el.shareModalTitle) el.shareModalTitle.textContent = "Export presets";
    if (el.shareModalMessage) {
      el.shareModalMessage.textContent =
        `${presets.length} preset${presets.length === 1 ? "" : "s"} ready. ` +
        "Add author information before choosing where to save the JSON file.";
      el.shareModalMessage.classList.remove("is-warning");
    }
    if (el.shareImportList) {
      el.shareImportList.classList.add("hidden");
      el.shareImportList.textContent = "";
    }
    const preview = document.querySelector(".preset-sharing-preview");
    if (preview) preview.classList.add("hidden");
    if (el.shareConflict) el.shareConflict.classList.add("hidden");
    if (el.shareExportOptions) el.shareExportOptions.classList.remove("hidden");
    if (el.shareExportAuthor) el.shareExportAuthor.value = "";
    const previewActions = document.getElementById("preset-sharing-preview-actions");
    const conflictActions = document.getElementById("preset-sharing-conflict-actions");
    if (previewActions) previewActions.classList.remove("hidden");
    if (conflictActions) conflictActions.classList.add("hidden");
    const button = document.getElementById("btn-share-import");
    if (button) {
      button.textContent = "Continue to Save";
      button.disabled = false;
    }
    if (el.shareModal) el.shareModal.classList.remove("hidden");
  });
}

function submitPresetSharingAction() {
  if (state.pendingShareExport) {
    const pending = state.pendingShareExport;
    const author = String(el.shareExportAuthor ? el.shareExportAuthor.value : "").trim();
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
  const strokeCount = preset.stroke && preset.stroke.enabled
    ? (preset.stroke.multiStroke ? 2 : 1)
    : 0;
  const effects = preset.effects && typeof preset.effects === "object"
    ? Object.keys(preset.effects).filter((key) => preset.effects[key] && preset.effects[key].enabled)
    : [];
  const shadows = preset.shadow && typeof preset.shadow === "object"
    ? Object.keys(preset.shadow).filter((key) => preset.shadow[key] && preset.shadow[key].enabled)
    : [];
  return [
    `Folder: ${preset.category}`,
    `Fill: ${(preset.fill && preset.fill.type) || "unknown"}`,
    `Warp: ${(preset.warp && preset.warp.style) || "none"}`,
    `Strokes: ${strokeCount}`,
    `Shadows: ${shadows.length ? shadows.join(", ") : "none"}`,
    `Effects: ${effects.length ? effects.join(", ") : "none"}`,
    `Author: ${record.metadata.author}`,
    `Version: ${record.metadata.version}`,
    `Created: ${record.metadata.createdAt}${record.metadata.createdAtEstimated ? " (estimated)" : ""}`,
    `Exported: ${record.metadata.exportedAt}`
  ].join("\n");
}

function renderSharedPresetPreview(index) {
  const pending = state.pendingShareImport;
  if (!pending || !pending.records[index]) return;
  pending.previewIndex = index;
  const record = pending.records[index];
  if (el.sharePreviewName) el.sharePreviewName.textContent = record.preset.name;
  if (el.sharePreviewMeta) {
    el.sharePreviewMeta.textContent = `${record.metadata.author} · ${record.metadata.version}`;
  }

  if (el.sharePreviewDetails) el.sharePreviewDetails.textContent = describeSharedPreset(record);
  if (el.sharePreviewCanvas) {
    try {
      renderLivePreview(
        el.sharePreviewCanvas,
        record.preset,
        record.preset.sampleText || record.preset.name,
        24
      );
    } catch (err) {
      console.warn("TeksT: preset preview could not be rendered:", err);
      el.sharePreviewCanvas.textContent = record.preset.sampleText || record.preset.name;
    }
  }
  if (el.shareImportList) {
    el.shareImportList.querySelectorAll("[data-share-preview-index]").forEach((row) => {
      row.classList.toggle("is-selected", Number(row.dataset.sharePreviewIndex) === index);
    });
  }
}

function updateShareImportButton() {
  if (!el.shareModal) return;
  const checked = el.shareImportList
    ? el.shareImportList.querySelectorAll("input[data-share-import-index]:checked").length
    : 0;
  const button = document.getElementById("btn-share-import");
  if (button) {
    button.textContent = `Import ${checked} preset${checked === 1 ? "" : "s"}`;
    button.disabled = checked === 0;
  }
}

function openPresetSharePreview(parsed, fileName, targetFolder) {
  state.pendingShareExport = null;
  const records = parsed.records.map((record) => {
    const preset = __clone(record.preset);
    if (parsed.isLegacy && targetFolder) preset.category = targetFolder.id;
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
  if (el.shareModalTitle) el.shareModalTitle.textContent = "Import presets";
  if (el.shareModalMessage) {
    const warnings = [];
    if (parsed.isNewerFormat) warnings.push("This file uses a newer sharing format.");
    if (parsed.isNewerPlugin) warnings.push(`Created with newer TeksT version ${parsed.pluginVersion}.`);
    if (parsed.hasUnrecognizedVersion) warnings.push("The source TeksT version could not be compared.");
    el.shareModalMessage.textContent =
      `${fileName} · ${records.length} preset${records.length === 1 ? "" : "s"}. ` +
      (warnings.length
        ? `${warnings.join(" ")} Unknown properties will be retained; continue only if you trust this file.`
        : "Review the preset details, then choose which presets to import.");
    el.shareModalMessage.classList.toggle("is-warning", warnings.length > 0);
  }
  if (el.shareConflict) el.shareConflict.classList.add("hidden");
  if (el.shareExportOptions) el.shareExportOptions.classList.add("hidden");
  const previewActions = document.getElementById("preset-sharing-preview-actions");
  const conflictActions = document.getElementById("preset-sharing-conflict-actions");
  if (previewActions) previewActions.classList.remove("hidden");
  if (conflictActions) conflictActions.classList.add("hidden");
  if (el.shareImportList) el.shareImportList.classList.remove("hidden");
  const preview = document.querySelector(".preset-sharing-preview");
  if (preview) preview.classList.remove("hidden");

  if (el.shareImportList) {
    el.shareImportList.textContent = "";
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
      el.shareImportList.appendChild(row);
    });
  }

  if (el.shareModal) el.shareModal.classList.remove("hidden");
  updateShareImportButton();
  renderSharedPresetPreview(0);
}

async function importPresetFile(targetFolder) {
  try {
    const file = await readPresetShareFile();
    if (!file) return;
    const parsed = parsePresetShareFile(file.raw);
    openPresetSharePreview(parsed, file.name, targetFolder || null);
  } catch (err) {
    showToast(err && err.message ? err.message : "Import failed.", "error");
  }
}

function attachShareMetadata(preset, metadata) {
  const copy = __clone(preset);
  const previous = copy.tekStSharing && typeof copy.tekStSharing === "object"
    ? copy.tekStSharing
    : {};
  const hasPreviousDate = Boolean(
    previous.createdAt && previous.createdAt !== "Date not recorded"
  );
  copy.tekStSharing = {
    ...previous,
    author: previous.author || metadata.author,
    version: previous.version || metadata.version,
    createdAt: hasPreviousDate ? previous.createdAt : metadata.createdAt,
    createdAtEstimated: hasPreviousDate
      ? previous.createdAtEstimated === true
      : metadata.createdAtEstimated
  };
  return copy;
}

function beginPresetImport() {
  const pending = state.pendingShareImport;
  if (!pending || !el.shareImportList) return;
  const selected = Array.from(el.shareImportList.querySelectorAll("input[data-share-import-index]:checked"))
    .map((input) => pending.records[Number(input.dataset.shareImportIndex)])
    .filter(Boolean);
  if (selected.length === 0) {
    showToast("Select at least one preset to import.", "error");
    return;
  }

  const existingById = new Map();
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
  if (!pending || !pending.plans) return;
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
  if (el.shareModalTitle) el.shareModalTitle.textContent = "Preset already exists";
  if (el.shareModalMessage) {
    el.shareModalMessage.textContent = "Choose how to handle this matching preset identity.";
    el.shareModalMessage.classList.remove("is-warning");
  }
  if (el.shareConflictMessage) {
    el.shareConflictMessage.textContent =
      `"${plan.record.preset.name}" matches existing preset "${plan.existing.name}" (ID: ${plan.record.preset.id}).`;
  }
  if (el.shareRenameInput) {
    el.shareRenameInput.value = `${plan.record.preset.name} (Imported)`.slice(0, 200);
  }
  if (el.shareImportList) el.shareImportList.classList.add("hidden");
  const preview = document.querySelector(".preset-sharing-preview");
  if (preview) preview.classList.add("hidden");
  if (el.shareConflict) el.shareConflict.classList.remove("hidden");
  const previewActions = document.getElementById("preset-sharing-preview-actions");
  const conflictActions = document.getElementById("preset-sharing-conflict-actions");
  if (previewActions) previewActions.classList.add("hidden");
  if (conflictActions) conflictActions.classList.remove("hidden");
  document.querySelectorAll("[data-share-resolution]").forEach((button) => {
    button.disabled = false;
  });
}

function resolvePresetConflict(resolution) {
  const pending = state.pendingShareImport;
  if (!pending || !pending.plans) return;
  const plan = pending.plans[pending.planIndex];
  if (!plan || !plan.existing) return;
  try {
    const preset = createImportResolution(
      plan.record.preset,
      resolution,
      el.shareRenameInput ? el.shareRenameInput.value : "",
      pending.usedIds
    );
    if (!preset) {
      pending.skippedCount += 1;
    } else {
      plan.preset = attachShareMetadata(preset, plan.record.metadata);
      plan.replace = resolution === "replace";
      pending.usedIds.add(plan.preset.id);
      pending.importedCount += 1;
    }
    pending.planIndex += 1;
    if (el.shareConflict) el.shareConflict.classList.add("hidden");
    if (el.shareImportList) el.shareImportList.classList.remove("hidden");
    const preview = document.querySelector(".preset-sharing-preview");
    if (preview) preview.classList.remove("hidden");
    const previewActions = document.getElementById("preset-sharing-preview-actions");
    const conflictActions = document.getElementById("preset-sharing-conflict-actions");
    if (previewActions) previewActions.classList.remove("hidden");
    if (conflictActions) conflictActions.classList.add("hidden");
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
    if (id === FAVORITES_FOLDER_ID) continue;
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
  if (!pending || !pending.plans) return;
  const changes = pending.plans
    .filter((plan) => plan.preset)
    .map((plan) => ({ preset: plan.preset, replace: plan.replace }));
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
    showToast(
      `Imported ${importedCount} preset(s)${skippedCount ? `; skipped ${skippedCount}` : ""}.`,
      "success"
    );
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
    if (author === null) return;
    const payload = JSON.stringify(
      buildPresetSharePackage(presets, {
        author,
        pluginVersion: PRESET_SHARE_PLUGIN_VERSION
      }),
      null,
      2
    );
    if (getPresetShareByteSize(payload) > MAX_PRESET_SHARE_BYTES) {
      throw new Error("Export file exceeds the 5 MB sharing limit. Export fewer presets at a time.");
    }
    const storageModule = getUxpStorageModule();
    const fileSystem = storageModule && storageModule.localFileSystem;
    if (fileSystem && typeof fileSystem.getFileForSaving === "function") {
      const file = await fileSystem.getFileForSaving(suggestedName, { types: ["json"] });
      if (!file) return;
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
    if (!input || !chip) return;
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

  el.presetSearch.addEventListener("input", (e) => {
    state.query = e.target.value;
    // Debounced so typing does not rebuild the library on every keystroke.
    scheduleLibraryRender();
  });

  el.editName.addEventListener("input", (e) => {
    state.activeConfig.name = e.target.value;
  });
  el.editCategory.addEventListener("change", (e) => {
    state.activeConfig.category = e.target.value;
  });
  el.editSample.addEventListener("input", (e) => {
    state.activeConfig.sampleText = e.target.value;
    // Auto-grow the multiline textarea once per frame: reading scrollHeight on
    // every keystroke forced a synchronous layout.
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

  if (el.btnEditActive) {
    el.btnEditActive.addEventListener("click", () => {
      if (!state.activeConfig) return;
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

  if (el.btnAddFolder) {
    el.btnAddFolder.addEventListener("click", openFolderModal);
  }
  if (el.btnImportPresets) {
    el.btnImportPresets.addEventListener("click", () => importPresetFile(null));
  }
  if (el.btnExportAllPresets) {
    el.btnExportAllPresets.addEventListener("click", exportAllPresets);
  }
  const shareClose = document.getElementById("btn-share-close");
  const shareCancel = document.getElementById("btn-share-cancel");
  const shareImport = document.getElementById("btn-share-import");
  if (shareClose) shareClose.addEventListener("click", closePresetSharingModal);
  if (shareCancel) shareCancel.addEventListener("click", closePresetSharingModal);
  if (shareImport) shareImport.addEventListener("click", submitPresetSharingAction);
  if (el.shareModal) {
    el.shareModal.addEventListener("click", (event) => {
      if (event.target && event.target.dataset && event.target.dataset.shareDismiss) {
        closePresetSharingModal();
      }
    });
  }
  document.querySelectorAll("[data-share-resolution]").forEach((button) => {
    button.addEventListener("click", () => resolvePresetConflict(button.dataset.shareResolution));
  });
  if (el.folderModalCancel) {
    el.folderModalCancel.addEventListener("click", closeFolderModal);
  }
  if (el.folderModalCreate) {
    el.folderModalCreate.addEventListener("click", submitFolderModal);
  }
  if (el.folderNameInput) {
    el.folderNameInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") submitFolderModal();
    });
  }
  if (el.folderMenu) {
    el.folderMenu.addEventListener("click", (e) => {
      let node = e.target;
      let action = null;
      while (node && node !== el.folderMenu) {
        if (node.dataset && node.dataset.folderAction) {
          action = node.dataset.folderAction;
          break;
        }
        node = node.parentNode;
      }
      if (!action) return;
      const folder = getMenuFolder();
      closeFolderMenu();
      if (!folder) return;
      if (action === "add-preset") addPresetToFolder(folder);
      else if (action === "import-preset") importPresetFile(folder);
      else if (action === "export-preset") exportFolderPresets(folder);
      else if (action === "delete-folder") deleteFolder(folder);
    });
  }

  document.addEventListener("click", (e) => {
    if (!el.folderMenu || el.folderMenu.classList.contains("hidden")) return;
    let node = e.target;
    while (node) {
      if (node === el.folderMenu) return;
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
    if (!state.psContext.ok) return showToast(state.psContext.message, "error");
    try {
      let effectsDesc = null;
      let characterStyle = {};
      const activeLayer = state.psContext.textLayers[0];
      const documentResolution = Number(state.psContext.doc && state.psContext.doc.resolution);
      const pointsPerDocumentPixel = documentResolution > 0 ? 72 / documentResolution : 1;
      await runInModal("TeksT: Read Layer Style", async () => {
        effectsDesc = await readSelectedLayerEffects();
        const character = activeLayer && activeLayer.textItem && activeLayer.textItem.characterStyle;
        if (!character) return;
        const copyNumber = (source, target, convertToPoints = false) => {
          try {
            const value = Number(character[source]);
            if (Number.isFinite(value)) characterStyle[target] = convertToPoints ? value * pointsPerDocumentPixel : value;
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
          if (font) characterStyle.fontPostScript = String(font);
        } catch (_) {}
      });
      const parsed = parseLayerEffectsDescriptorToStyle(effectsDesc, state.activeConfig);
      if (parsed) state.activeConfig = parsed;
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
  if (grabBtn) grabBtn.addEventListener("click", copyLayerStyleFromActive);
  const copyStyleBtn = document.getElementById("btn-copy-layer-style");
  if (copyStyleBtn) copyStyleBtn.addEventListener("click", copyLayerStyleFromActive);

  el.warpStyle.addEventListener("change", (e) => {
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
  el.warpBend.addEventListener("input", (e) => {
    state.activeConfig.warp.bend = Number(e.target.value);
    el.warpBendVal.textContent = `${e.target.value}%`;
    schedulePreviewRefresh();
  });
  el.warpHdist.addEventListener("input", (e) => {
    state.activeConfig.warp.horizontalDistortion = Number(e.target.value);
    el.warpHdistVal.textContent = `${e.target.value}%`;
    schedulePreviewRefresh();
  });
  el.warpVdist.addEventListener("input", (e) => {
    state.activeConfig.warp.verticalDistortion = Number(e.target.value);
    el.warpVdistVal.textContent = `${e.target.value}%`;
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
    if (!state.psContext.ok) return showToast(state.psContext.message, "error");
    try {
      await runInModal("TeksT: Apply Warp", async () => {
        await applyWarpToTextLayer(state.psContext.textLayers[0], state.activeConfig.warp);
      });
      showToast("Warp applied non-destructively.", "success");
    } catch (err) {
      showToast(err.message, "error");
    }
  });

  el.fontSize.addEventListener("input", (e) => {
    state.activeConfig.typography.fontSize = Number(e.target.value);
    if (el.fontSizeVal) el.fontSizeVal.textContent = `${e.target.value}pt`;
    schedulePreviewRefresh();
  });
  el.tracking.addEventListener("input", (e) => {
    state.activeConfig.typography.tracking = Number(e.target.value);
    if (el.trackingVal) el.trackingVal.textContent = e.target.value;
    schedulePreviewRefresh();
  });
  el.hScale.addEventListener("input", (e) => {
    state.activeConfig.typography.horizontalScale = Number(e.target.value);
    if (el.hScaleVal) el.hScaleVal.textContent = `${e.target.value}%`;
    schedulePreviewRefresh();
  });
  el.vScale.addEventListener("input", (e) => {
    state.activeConfig.typography.verticalScale = Number(e.target.value);
    if (el.vScaleVal) el.vScaleVal.textContent = `${e.target.value}%`;
    schedulePreviewRefresh();
  });
  el.leading.addEventListener("input", (e) => {
    state.activeConfig.typography.leading = Number(e.target.value);
    state.activeConfig.typography.useAutoLeading = false;
    el.autoLeading.checked = false;
    if (el.leadingVal) el.leadingVal.textContent = `${e.target.value}pt`;
    schedulePreviewRefresh();
  });
  el.autoLeading.addEventListener("change", (e) => {
    state.activeConfig.typography.useAutoLeading = e.target.checked;
    el.leading.disabled = e.target.checked;
    schedulePreviewRefresh();
  });
  el.baselineShift.addEventListener("input", (e) => {
    state.activeConfig.typography.baselineShift = Number(e.target.value);
    if (el.baselineShiftVal) el.baselineShiftVal.textContent = `${e.target.value}pt`;
    schedulePreviewRefresh();
  });
  [
    [el.fauxBold, "fauxBold"],
    [el.fauxItalic, "fauxItalic"],
    [el.ligatures, "ligatures"]
  ].forEach(([input, key]) => {
    input.addEventListener("change", (e) => {
      state.activeConfig.typography[key] = e.target.checked;
      schedulePreviewRefresh();
    });
  });
  el.capitalization.addEventListener("change", (e) => {
    state.activeConfig.typography.capitalization = e.target.value;
    schedulePreviewRefresh();
  });
  [
    [el.autoKerning, "autoKerning"],
    [el.antiAlias, "antiAliasMethod"],
    [el.underline, "underline"],
    [el.strikeThrough, "strikeThrough"]
  ].forEach(([input, key]) => {
    input.addEventListener("change", (e) => {
      state.activeConfig.typography[key] = e.target.value;
      schedulePreviewRefresh();
    });
  });
  el.baseline.addEventListener("change", (e) => {
    state.activeConfig.typography.baseline = e.target.value;
    schedulePreviewRefresh();
  });

  // Icon toggle buttons (reference design) -> sync hidden backing inputs
  const toggleMap = {
    "toggle-faux-bold": "style-faux-bold",
    "toggle-faux-italic": "style-faux-italic",
    "toggle-ligatures": "style-ligatures"
  };
  Object.keys(toggleMap).forEach((btnId) => {
    const btn = document.getElementById(btnId);
    const inputId = toggleMap[btnId];
    if (!btn) return;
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

  // Cap-mode toggles
  ["toggle-all-caps", "toggle-small-caps"].forEach((btnId) => {
    const btn = document.getElementById(btnId);
    if (!btn) return;
    btn.addEventListener("click", () => {
      const mode = btn.getAttribute("data-cap-mode");
      const cur = state.activeConfig.typography.capitalization ||
        (state.activeConfig.typography.allCaps ? "ALLCAPS" : "NORMAL");
      const next = cur === mode ? "NORMAL" : mode;
      state.activeConfig.typography.capitalization = next;
      if (el.capitalization) el.capitalization.value = next;
      syncIconToggleStates(state.activeConfig);
      schedulePreviewRefresh();
    });
  });

  // Base-mode toggles
  ["toggle-super", "toggle-sub"].forEach((btnId) => {
    const btn = document.getElementById(btnId);
    if (!btn) return;
    btn.addEventListener("click", () => {
      const mode = btn.getAttribute("data-base-mode");
      const cur = state.activeConfig.typography.baseline || "NORMAL";
      const next = cur === mode ? "NORMAL" : mode;
      state.activeConfig.typography.baseline = next;
      if (el.baseline) el.baseline.value = next;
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
  el.fillSolidColor.addEventListener("input", (e) => {
    state.activeConfig.fill.solidColor = e.target.value;
    schedulePreviewRefresh();
  });
  el.gradStop0.addEventListener("input", (e) => {
    state.activeConfig.fill.stops[0].color = e.target.value;
    schedulePreviewRefresh();
  });
  el.gradStop1.addEventListener("input", (e) => {
    const last = state.activeConfig.fill.stops.length - 1;
    state.activeConfig.fill.stops[last].color = e.target.value;
    schedulePreviewRefresh();
  });
  el.gradAngle.addEventListener("input", (e) => {
    state.activeConfig.fill.angle = Number(e.target.value);
    el.gradAngleVal.textContent = `${e.target.value}°`;
    schedulePreviewRefresh();
  });

  el.strokeEnabled.addEventListener("change", (e) => {
    state.activeConfig.stroke.enabled = e.target.checked;
    schedulePreviewRefresh();
  });
  el.strokeColor.addEventListener("input", (e) => {
    state.activeConfig.stroke.color = e.target.value;
    schedulePreviewRefresh();
  });
  el.strokeWidth.addEventListener("input", (e) => {
    state.activeConfig.stroke.width = Number(e.target.value);
    el.strokeWidthVal.textContent = `${e.target.value}px`;
    schedulePreviewRefresh();
  });
  el.strokeMulti.addEventListener("change", (e) => {
    state.activeConfig.stroke.multiStroke = e.target.checked;
    el.strokeMultiControls.style.display = e.target.checked ? "flex" : "none";
    schedulePreviewRefresh();
  });
  el.strokeSecColor.addEventListener("input", (e) => {
    state.activeConfig.stroke.secondaryColor = e.target.value;
    schedulePreviewRefresh();
  });
  el.strokeSecWidth.addEventListener("input", (e) => {
    state.activeConfig.stroke.secondaryWidth = Number(e.target.value);
    el.strokeSecWidthVal.textContent = `${e.target.value}px`;
    schedulePreviewRefresh();
  });

  el.shadowEnabled.addEventListener("change", (e) => {
    state.activeConfig.shadow.dropShadow.enabled = e.target.checked;
    schedulePreviewRefresh();
  });
  el.shadowColor.addEventListener("input", (e) => {
    state.activeConfig.shadow.dropShadow.color = e.target.value;
    schedulePreviewRefresh();
  });
  el.shadowDist.addEventListener("input", (e) => {
    state.activeConfig.shadow.dropShadow.distance = Number(e.target.value);
    el.shadowDistVal.textContent = `${e.target.value}px`;
    schedulePreviewRefresh();
  });
  el.shadowBlur.addEventListener("input", (e) => {
    state.activeConfig.shadow.dropShadow.blur = Number(e.target.value);
    el.shadowBlurVal.textContent = `${e.target.value}px`;
    schedulePreviewRefresh();
  });

  el.fxOuterGlow.addEventListener("change", (e) => {
    state.activeConfig.effects.outerGlow.enabled = e.target.checked;
    schedulePreviewRefresh();
  });
  el.fxInnerGlow.addEventListener("change", (e) => {
    state.activeConfig.effects.innerGlow.enabled = e.target.checked;
  });
  el.fxBevel.addEventListener("change", (e) => {
    state.activeConfig.effects.bevelEmboss.enabled = e.target.checked;
  });
  el.fxSatin.addEventListener("change", (e) => {
    state.activeConfig.effects.satin.enabled = e.target.checked;
  });

  el.fontSearchInput.addEventListener("input", (e) => {
    state.fontQuery = e.target.value;
    // The installed-font inventory can be large; filter it after a short
    // pause instead of rebuilding options on every keystroke.
    if (state.fontSearchTimer) clearTimeout(state.fontSearchTimer);
    state.fontSearchTimer = setTimeout(() => {
      state.fontSearchTimer = null;
      refreshFontPanel();
    }, 160);
  });
  el.fontDeviceSelect.addEventListener("change", (e) => {
    const selectedOpt = e.target.selectedOptions?.[0];
    if (!selectedOpt || !selectedOpt.value) return;
    state.activeConfig.typography.fontPostScript = selectedOpt.value;
    const family = selectedOpt.dataset.family || selectedOpt.textContent;
    state.activeConfig.typography.fontFamily = family;
    el.fontStatusBanner.className = "font-status-text flex-1 min-w-0 text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant";
    el.fontStatusBanner.textContent = `Installed in Photoshop: ${family} (${selectedOpt.value}).`;
    if (el.fontStatusDot) el.fontStatusDot.className = "font-status-dot is-ready shrink-0";
    schedulePreviewRefresh();
    syncUxpSelectLabels();
  });
  document.getElementById("btn-download-missing-fonts").addEventListener("click", async () => {
    const missing = (state.fontCheckResult && state.fontCheckResult.missing) || [];
    if (missing.length === 0) {
      return showToast("All preset font faces are already installed in Photoshop.", "success");
    }
    FontUI.showMissingState(missing, downloadedFontPostScripts());
    FontUI.openModal();
  });
  const startupFontReview = document.getElementById("btn-font-startup-review");
  if (startupFontReview) startupFontReview.addEventListener("click", async () => {
    if (state.fontCheckResult && state.fontCheckResult.error) {
      await runFontCheckAgain();
      return;
    }
    const missing = (state.fontCheckResult && state.fontCheckResult.missing) || [];
    FontUI.showMissingState(missing, downloadedFontPostScripts());
    FontUI.openModal();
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

  // ---- Font Manager Modal handlers ----
  const fmClose = document.getElementById("btn-font-manager-close");
  if (fmClose) fmClose.addEventListener("click", () => {
    if (state.fontDownloadController) {
      state.fontDownloadCancel = true;
      state.fontDownloadController.abort();
    }
    FontUI.closeModal();
    showToast("Skipped font check. Some presets may show Missing Font.", "info");
  });
  const fmSkip = document.getElementById("btn-font-skip");
  if (fmSkip) fmSkip.addEventListener("click", () => {
    FontUI.closeModal();
    showToast("Skipped for now. Install fonts later via Fonts tab.", "info");
  });
  const fmDownloadAll = document.getElementById("btn-font-download-all");
  if (fmDownloadAll) fmDownloadAll.addEventListener("click", async () => {
    await runFontDownloadAll();
  });
  const fmCancel = document.getElementById("btn-font-cancel");
  if (fmCancel) fmCancel.addEventListener("click", () => {
    state.fontDownloadCancel = true;
    if (state.fontDownloadController) state.fontDownloadController.abort();
  });
  const fmMissingList = document.getElementById("font-manager-list");
  if (fmMissingList) fmMissingList.addEventListener("click", async (event) => {
    const button = event.target && event.target.closest
      ? event.target.closest(".font-card-download")
      : null;
    if (!button || button.disabled) return;
    const family = button.getAttribute("data-font-family");
    const dependency = ((state.fontCheckResult && state.fontCheckResult.missing) || [])
      .find((item) => item.family === family);
    if (dependency) await runFontDownloadAll([dependency]);
  });
  const fmChoose = document.getElementById("btn-font-choose-folder");
  if (fmChoose) fmChoose.addEventListener("click", async () => {
    await runFontExportPackage();
  });
  const fmGuide = document.getElementById("btn-font-install-guide");
  if (fmGuide) fmGuide.addEventListener("click", () => {
    showToast("Open the exported folder and run Install_Fonts.bat manually.", "info");
  });
  const fmCheckAgain = document.getElementById("btn-font-check-again");
  if (fmCheckAgain) fmCheckAgain.addEventListener("click", async () => {
    await runFontCheckAgain();
  });
  const fmDownloadMissing = document.getElementById("btn-font-download-missing");
  if (fmDownloadMissing) fmDownloadMissing.addEventListener("click", async () => {
    await runFontDownloadAll();
  });
  const fmLaunch = document.getElementById("btn-font-launch");
  if (fmLaunch) fmLaunch.addEventListener("click", () => {
    FontUI.closeModal();
  });
  const fmLaunchComplete = document.getElementById("btn-font-launch-complete");
  if (fmLaunchComplete) fmLaunchComplete.addEventListener("click", () => {
    FontUI.closeModal();
  });

  document.getElementById("btn-refresh-doc").addEventListener("click", refreshPhotoshopStatus);
  document.getElementById("btn-apply-selected").addEventListener("click", () =>
    applyToLayers({ createCopy: false, multi: false })
  );
  const multiBtn2 = document.getElementById("btn-apply-multi");
  if (multiBtn2) multiBtn2.addEventListener("click", () =>
    applyToLayers({ createCopy: false, multi: true })
  );
}

async function runFontDownloadAll(selectedDependencies) {
  if (state.fontDownloadBusy) return;
  const missing = (state.fontCheckResult && state.fontCheckResult.missing) || [];
  const requested = selectedDependencies || missing;
  const pending = requested.filter((dependency) => !state.fontDownloads.has(fontDownloadKey(dependency)));
  if (pending.length === 0) {
    FontUI.showCompleteState("The selected font files are already downloaded. They are not installed yet.");
    return;
  }
  state.fontDownloadBusy = true;
  state.fontDownloadCancel = false;
  state.fontDownloadController = typeof AbortController === "function" ? new AbortController() : null;
  FontUI.showDownloadingState();
  const rows = pending.map((d) => ({ family: d.family, filename: d.filename, status: "waiting" }));
  let done = 0;
  FontUI.updateProgress(rows, done, pending.length);
  FontUI.setCancelEnabled(true);

  try {
    for (let i = 0; i < pending.length; i += 1) {
      if (state.fontDownloadCancel) break;
      rows[i].status = "downloading";
      FontUI.updateProgress(rows, done, pending.length);
      try {
        const result = await downloadFontDependency(pending[i], {
          signal: state.fontDownloadController && state.fontDownloadController.signal,
          onProgress: (loaded, totalBytes) => {
            const progress = totalBytes > 0 ? Math.min(1, loaded / totalBytes) : 0;
            rows[i].progressPct = Math.round(progress * 100);
            const now = Date.now();
            if (now - (rows[i].lastProgressUpdate || 0) >= 100 || progress === 1) {
              rows[i].lastProgressUpdate = now;
              FontUI.updateProgress(rows, done, pending.length, progress);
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
        rows[i].error = state.fontDownloadCancel ? "Cancelled" : (err && err.message ? err.message : "Download failed");
      }
      done += 1;
      FontUI.updateProgress(rows, done, pending.length);
    }
    if (state.fontDownloadCancel) {
      showToast("Download cancelled. Completed font files are retained for export.", "info");
      FontUI.showMissingState(missing, downloadedFontPostScripts());
      return;
    }
    const failed = rows.filter((row) => row.status === "error");
    if (failed.length) {
      FontUI.showMissingState(missing, downloadedFontPostScripts());
      showToast("Downloaded " + (pending.length - failed.length) + "/" + pending.length +
        " font(s). " + failed[0].family + ": " + failed[0].error, "error");
      return;
    }
    const title = pending.length === 1
      ? pending[0].family + " downloaded and verified; it is not installed yet."
      : pending.length + " font files downloaded and verified; they are not installed yet.";
    FontUI.showCompleteState(title);
  } finally {
    state.fontDownloadController = null;
    state.fontDownloadBusy = false;
    FontUI.setCancelEnabled(false);
  }
}

async function runFontExportPackage() {
  const deps = (state.fontDependencies || [])
    .filter((dependency) => state.fontDownloads.has(fontDownloadKey(dependency)))
    .map((dependency) => {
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
      showToast(((res && res.error) || "Export failed.") + details, "error");
    }
  } catch (err) {
    showToast(err && err.message ? err.message : "Export failed.", "error");
  }
}

async function runFontCheckAgain() {
  // Re-read installed fonts from Photoshop.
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
  const snap = (snapshot && snapshot.length) ? snapshot : Array.from(state.installedFonts).map((f) => ({ family: f, postScriptName: f }));
  const result = checkFontDependencies(state.fontDependencies, snap);
  state.fontCheckResult = result;
  state.fontCheckDone = true;
  updateFontStartupStatus();
  const stillMissing = result.missing || [];
  if (result.allInstalled) {
    FontUI.showCheckState(true, result.installed, []);
    showToast("All required fonts are installed!", "success");
  } else {
    FontUI.showCheckState(false, result.installed, stillMissing);
    showToast(stillMissing.length + " font(s) still missing.", "info");
  }
}

// --- UXP: native <select> option popups render as floating labels that cover
// the panel. Replace each visible select with a styled overlay dropdown
// (button + list). The native select stays in the DOM (hidden) as the value/change
// source, so all existing el.*.value reads and change listeners keep working.
function setupUxpSelects() {
  if (!state.isUxp) return;
  document.querySelectorAll("select").forEach((select) => {
    if (!select || select.dataset.uxpSelect === "1") return;
    if (select.classList.contains("hidden")) return;
    select.dataset.uxpSelect = "1";

    const wrapper = document.createElement("div");
    const kind =
      select.id === "warp-style-select" ? "warp" :
      select.id === "font-device-select" ? "font" :
      "default";
    wrapper.className = `uxp-select uxp-select-${kind}`;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "uxp-select-btn";
    const label = document.createElement("span");
    label.className = "uxp-select-label";
    const caret = document.createElement("span");
    caret.className = "uxp-select-caret";
    caret.textContent = "\u25BE";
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
    if (select.parentNode) select.parentNode.insertBefore(wrapper, select.nextSibling);

    const syncLabel = () => {
      const opt = select.options ? select.options[select.selectedIndex] : null;
      label.textContent = opt ? opt.textContent : "";
      btn.setAttribute("aria-label", `${select.getAttribute("aria-label") || select.id}: ${label.textContent}`);
      if (!list.classList.contains("is-open")) return;
      list.querySelectorAll(".uxp-select-option").forEach((item) => {
        const selected = item.dataset.value === select.value;
        item.classList.toggle("is-selected", selected);
        item.setAttribute("aria-selected", selected ? "true" : "false");
        const indicator = item.querySelector(".uxp-select-option-indicator");
        if (indicator) indicator.textContent = selected ? "\u2713" : "";
      });
    };
    const close = () => {
      const wasOpen = list.classList.contains("is-open");
      list.classList.remove("is-open");
      list.classList.remove("opens-up");
      wrapper.classList.remove("is-open");
      if (wrapper.parentNode) wrapper.parentNode.classList.remove("uxp-select-host-open");
      btn.setAttribute("aria-expanded", "false");
      if (wasOpen && list._tekstScrollController) list._tekstScrollController.reset();
      if (wasOpen) invalidatePanelScroll();
    };
    const renderOptions = () => {
      const opts = select.options ? Array.prototype.slice.call(select.options) : [];
      const visibleOpts = kind === "font" ? opts.filter((opt) => opt.value) : opts;
      const key = JSON.stringify(opts.map((opt) => [opt.value, opt.textContent, opt.dataset.family || ""]));
      if (wrapper._optionKey === key) return;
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
          const parts = opt.textContent.split(" \u2014 ");
          title.textContent = parts[1]
            ? `${parts[0]} · ${parts[1]}`
            : parts[0] || opt.textContent;
          const sample = document.createElement("span");
          sample.className = "uxp-select-font-sample";
          sample.textContent = "Aa · ";
          const family = String(opt.dataset.family || "").trim();
          sample.style.fontFamily = family
            ? `"${family.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`
            : "sans-serif";
          item.appendChild(sample);
        } else {
          title.textContent = kind === "warp"
            ? `${opt.textContent} · ${group === "Custom Warp" ? "Editable custom transform" : "Photoshop envelope"}`
            : opt.textContent;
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
        if (list._tekstScrollController) list._tekstScrollController.invalidate();
        list.classList.add("is-open");
        wrapper.classList.add("is-open");
        if (wrapper.parentNode) wrapper.parentNode.classList.add("uxp-select-host-open");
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
      if (list.classList.contains("is-open")) close();
      else open();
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
    if (list.parentNode) list.parentNode.classList.remove("is-open");
    if (list.parentNode && list.parentNode.parentNode) {
      list.parentNode.parentNode.classList.remove("uxp-select-host-open");
    }
    if (list._tekstScrollController) list._tekstScrollController.reset();
    const btn = list.parentNode && list.parentNode.querySelector(".uxp-select-btn");
    if (btn) btn.setAttribute("aria-expanded", "false");
    closedAny = true;
  });
  if (closedAny) invalidatePanelScroll();
}

function syncUxpSelectLabels() {
  document.querySelectorAll(".uxp-select").forEach((wrapper) => {
    if (typeof wrapper._syncUxpLabel === "function") wrapper._syncUxpLabel();
  });
}

function syncWarpPresets() {
  if (!el.warpStyle) return;
  const val = el.warpStyle.value;
  document.querySelectorAll("[data-warp-preset]").forEach((btn) => {
    const active = btn.dataset.warpPreset === val;
    btn.classList.toggle("is-active", active);
    btn.setAttribute("aria-pressed", active ? "true" : "false");
  });
  if (el.warpStyleCaption) {
    const mode = getWarpModeInfo(val).mode;
    setCtlText(el.warpStyleCaption, mode === "custom" ? "Custom" : val === "none" ? "None" : "Photoshop");
  }
}

function setupWarpPresets() {
  document.querySelectorAll("[data-warp-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      el.warpStyle.value = btn.dataset.warpPreset;
      el.warpStyle.dispatchEvent(new Event("change", { bubbles: true }));
    });
  });
  syncWarpPresets();
}

async function init() {
  const endInit = perfMeasure("panelInit");
  document.documentElement.classList.add("dark");
  try {
    state.isUxp =
      (typeof globalThis !== "undefined" && typeof globalThis.require === "function") ||
      (typeof window !== "undefined" && typeof window.require === "function");
  } catch (_) {
    state.isUxp = false;
  }
  if (state.isUxp) document.documentElement.classList.add("is-uxp");
  cacheElements();
  bindEvents();
  // UXP delivers touchpad scrolling as sparse oversized jumps; smooth them.
  if (state.isUxp) {
    try {
      state.panelScroll = installPanelScroll(el.panelContent);
    } catch (err) {
      console.warn("TeksT scroll smoothing unavailable:", err);
    }
  }
  hydrateIcons(document);
  setupUxpSelects();
  setupWarpPresets();
  try {
    const supportsGap = window.CSS && typeof window.CSS.supports === "function" && window.CSS.supports("gap", "1px");
    if (state.isUxp || !supportsGap) document.documentElement.classList.add("no-flex-gap");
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

  // Keep the main UI available while checking; only the font prompt is gated.
  try {
    state.fontDependencies = collectFontDependencies(state.allPresets);
    if (fontInventory.error) throw new Error(fontInventory.error);
    const snapshot = fontInventory.fontSnapshot;
    const snap = (snapshot && snapshot.length)
      ? snapshot
      : Array.from(state.installedFonts).map((f) => ({ family: f, postScriptName: f }));
    state.fontCheckResult = checkFontDependencies(state.fontDependencies, snap);
    state.fontCheckDone = true;
    updateFontStartupStatus();
    const missingSet = new Set(
      (state.fontCheckResult.missing || []).map((d) => `${d.family.toLowerCase()}|${d.postScript.toLowerCase()}`)
    );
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
    FontUI.showMissingState(state.fontCheckResult.missing, downloadedFontPostScripts());
    FontUI.openModal();
  }

  const prefs = loadPrefs();
  const initialPreset = state.allPresets.find((p) => p.id === prefs.lastPresetId) || state.allPresets[0];
  if (initialPreset) {
    // A preset/library rendering problem must never stop the rest of the panel
    // (status, apply, warp, fonts) from initializing.
    try {
      selectPreset(initialPreset);
    } catch (err) {
      console.error("TeksT preset init failed:", err);
    }
  }

  // Selecting a preset only updates an existing card border, so the library
  // itself is built explicitly once the presets and folders are loaded.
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
    // Photoshop emits many notifications while a preset is applied; throttle
    // them so the panel does not query Photoshop on every single event.
    state.selectionUnsubscribe = subscribeSelectionChanges(() => {
      try {
        if (state.isApplying) return;
        if (state.statusRefreshTimer) return;
        // Throttle Photoshop notifications, but keep a trailing refresh so a
        // quick text edit immediately after another refresh is not lost.
        const elapsed = Date.now() - (state.lastStatusRefresh || 0);
        const delay = Math.max(0, 400 - elapsed);
        state.statusRefreshTimer = setTimeout(() => {
          state.statusRefreshTimer = null;
          try {
            refreshPhotoshopStatus();
          } catch (err) {
            try { console.warn("TeksT status refresh failed:", err && err.message ? err.message : err); } catch (_) {}
          }
        }, delay);
      } catch (err) {
        try { console.warn("TeksT selection callback failed:", err && err.message ? err.message : err); } catch (_) {}
      }
    });
  } catch (err) {
    console.error("TeksT selection listener failed:", err);
  }

  endInit();
  if (perfEnabled()) {
    // Development only: report once the panel has settled.
    setTimeout(() => {
      try {
        perfReport();
      } catch (_) {}
    }, 2000);
  }
}

/**
 * Releases everything the panel owns. Photoshop may keep a panel script alive
 * between open/close cycles; without this the selection listener and timers
 * survive the UI and keep doing host work.
 */
function teardownPanel() {
  state.fontDownloadCancel = true;
  if (state.fontDownloadController) state.fontDownloadController.abort();
  state.fontDownloadController = null;
  state.fontDownloads.clear();
  try {
    if (state.selectionUnsubscribe) state.selectionUnsubscribe();
  } catch (_) {}
  state.selectionUnsubscribe = null;
  try {
    if (state.statusRefreshTimer) clearTimeout(state.statusRefreshTimer);
  } catch (_) {}
  state.statusRefreshTimer = null;
  try {
    if (state.fontSearchTimer) clearTimeout(state.fontSearchTimer);
  } catch (_) {}
  state.fontSearchTimer = null;
  try {
    if (state.libraryRenderTimer) clearTimeout(state.libraryRenderTimer);
  } catch (_) {}
  state.libraryRenderTimer = null;
  cancelFrame(state.previewRefreshTimer);
  state.previewRefreshTimer = null;
  try {
    if (state.previewSettleTimer) clearTimeout(state.previewSettleTimer);
  } catch (_) {}
  state.previewSettleTimer = null;
  cancelFrame(state.sampleGrowHandle);
  state.sampleGrowHandle = null;
  try {
    if (state.panelScroll) state.panelScroll.destroy();
  } catch (_) {}
  state.panelScroll = null;
  document.querySelectorAll(".uxp-select-list").forEach((list) => {
    if (list._tekstScrollController) list._tekstScrollController.destroy();
    list._tekstScrollController = null;
  });
  clearThumbCache();
  cardCache.clear();
}

window.addEventListener("unload", teardownPanel);

init().catch((err) => {
  console.error("TeksT init failure:", err);
  const label = document.getElementById("layer-status-label");
  if (label) label.textContent = "TeksT error: " + (err && err.message ? err.message : String(err));
  const toast = document.getElementById("toast-banner");
  if (toast) {
    toast.textContent = "TeksT failed to start: " + (err && err.message ? err.message : String(err));
    toast.className += " is-visible is-error";
  }
});
