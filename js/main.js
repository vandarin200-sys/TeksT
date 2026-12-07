const __clone = (v)=>{try{return structuredClone(v);}catch(_){return JSON.parse(JSON.stringify(v));}};
/**
 * TeksT UXP Entry Controller
 * Coordinates pinned live preview, collapsible preset folders,
 * per-preset Font/Warp/Style editor, and preset create/update/delete.
 */

// The UI runs inside a Chromium webview. Everything that touches Photoshop,
// the file system or persistence goes through the UXP host bridge.
import { getWarpModeInfo } from "./warp-engine.js";
import { createDefaultWarpMesh, warpMeshRecord } from "./warp-mesh.js";
import { initWarpMeshEditor, renderWarpMeshEditor } from "./warp-mesh-editor.js";
import { checkPresetFontAvailability } from "./font-manager.js";
import {
  collectFontDependencies,
  checkFontDependencies
} from "./font-dependencies.js";
import {
  hasHost,
  ensureHostReady,
  hydrateHostStorage,
  refreshPhotoshopContext,
  applyPresetOnHost,
  applyWarpOnHost,
  copyStyleFromHost,
  getFontInventoryFromHost,
  pickFontFileFromHost,
  downloadFontFromHost,
  pickFolderFromHost,
  exportFontPackageOnHost,
  openPresetFileFromHost,
  savePresetFileOnHost,
  renderPreviewOnHost,
  subscribeSelection,
  notifyUiReady
} from "./host-client.js";
import * as FontUI from "./font-manager-ui.js";
import * as FontFinderUI from "./font-finder-ui.js";
import * as AiPromptUI from "./ai-prompt-builder.js";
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
import { appendButtonIcon, createIcon, hydrateIcons } from "./icons.js";
import { perfEnabled, perfMeasure, perfReport } from "./perf.js";
import {
  loadFavorites,
  loadPrefs,
  savePrefs,
  loadCustomFolders,
  saveCustomFolders,
  loadHiddenFolders,
  saveHiddenFolders
} from "./storage.js";

const FAVORITES_FOLDER_ID = "favorites";
const FAVORITES_FOLDER = { id: FAVORITES_FOLDER_ID, label: "Favorit" };
const DEFAULT_SETTINGS_SHORTCUTS = {
  focusSearch: "Ctrl+K",
  openSettings: "Ctrl+,",
  sync: "Ctrl+Shift+R",
  apply: "Ctrl+Enter"
};
const SETTINGS_BACKUP_VERSION = 1;
const SETTINGS_BACKUP_MAX_BYTES = 1024 * 1024;
const SETTINGS_THEMES = ["photoshop", "darkplus", "light"];
const PREVIEW_HEIGHT_MIN = 72;
const PREVIEW_HEIGHT_DEFAULT = 180;
const PREVIEW_HEIGHT_MAX = 360;
const PREVIEW_HEIGHT_STEP = 12;
const PREVIEW_HEIGHT_LAYOUT_VERSION = 2;
const PORTABLE_SETTING_KEYS = [
  "autoSyncSelection", "multiSelectApply", "autoApplyPreset", "compactFooter", "showPreview",
  "appearanceTheme", "previewHeight",
  "defaultSampleText", "defaultPresetTags", "defaultPresetId", "copyByDefault", "shortcuts"
];
const FOLDER_DEFS = [
  { id: "sample", label: "Sample", categories: ["sample", "comic", "manga", "cartoon", "typography"] }
];

function folderContainsCategory(folder, category) {
  return Array.isArray(folder.categories) ? folder.categories.includes(category) : folder.id === category;
}

function getFolderList() {
  const hidden = state.hiddenFolders || new Set();
  const all = [...FOLDER_DEFS, ...(state.customFolders || [])];
  return [FAVORITES_FOLDER, ...all.filter((folder) => !hidden.has(folder.id))];
}

function syncEditorFolderOptions(category) {
  const select = el.editCategory;
  if (!select) return "";

  const folders = getFolderList().filter((folder) => folder.id !== FAVORITES_FOLDER_ID);
  const selectedFolder =
    folders.find((folder) => folder.id === category) ||
    folders.find((folder) => folderContainsCategory(folder, category)) ||
    folders[0] ||
    null;

  select.innerHTML = "";
  for (const folder of folders) {
    const option = document.createElement("option");
    option.value = folder.id;
    option.textContent = folder.label;
    select.appendChild(option);
  }
  select.disabled = folders.length === 0;
  select.value = selectedFolder ? selectedFolder.id : "";
  return selectedFolder ? selectedFolder.id : "";
}

const state = {
  builtInPresets: [],
  allPresets: [],
  activeConfig: null,
  activePresetId: null,
  viewMode: "library",
  // "edit" opens an existing preset; "add" is the new-preset flow, which
  // changes the editor title, the save label and where saving returns to.
  editorMode: "edit",
  copiedLayerStyle: null,
  query: "",
  fontQuery: "",
  openFolders: new Set(),
  customFolders: [],
  hiddenFolders: new Set(),
  menuFolderId: null,
  favoriteRenderToken: 0,
  favoriteRenderFrame: null,
  editorSyncToken: 0,
  installedFonts: new Set(),
  deviceFonts: [],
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
  sampleGrowHandle: null,
  fontSearchTimer: null,
  selectionUnsubscribe: null,
  autoSyncSelection: true,
  multiSelectApply: false,
  autoApplyPreset: false,
  compactFooter: false,
  showPreview: true,
  appearanceTheme: "photoshop",
  previewHeight: PREVIEW_HEIGHT_DEFAULT,
  footerInfoReturnFocus: null,
  footerSettingsTab: "general",
  fontOptionsKey: null,
  fontPickerOpen: false,
  fontPickerActive: -1,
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
  el.appShell = document.querySelector(".app-shell");
  el.footer = document.querySelector(".tekst-footer");
  el.footerHelp = document.getElementById("btn-footer-help");
  el.footerSettings = document.getElementById("btn-footer-settings");
  el.footerInfoModal = document.getElementById("footer-info-modal");
  el.footerInfoTitle = document.getElementById("footer-info-title");
  el.footerSettingsSearchWrap = document.getElementById("footer-settings-search-wrap");
  el.footerSettingsSearch = document.getElementById("footer-settings-search");
  el.footerHelpContent = document.getElementById("footer-help-content");
  el.footerSettingsContent = document.getElementById("footer-settings-content");
  el.footerInfoClose = document.getElementById("btn-footer-info-close");
  el.settingAutoSync = document.getElementById("setting-auto-sync");
  el.settingMultiSelect = document.getElementById("setting-multi-select");
  el.settingAutoApply = document.getElementById("setting-auto-apply");
  el.settingFooterCompact = document.getElementById("setting-footer-compact");
  el.settingPreviewVisible = document.getElementById("setting-preview-visible");
  el.settingPreviewHeight = document.getElementById("setting-preview-height");
  el.settingPreviewHeightValue = document.getElementById("setting-preview-height-value");
  el.previewResizeHandle = document.getElementById("preview-resize-handle");
  el.settingDefaultSample = document.getElementById("setting-default-sample");
  el.settingDefaultTags = document.getElementById("setting-default-tags");
  el.settingDefaultPreset = document.getElementById("setting-default-preset");
  el.settingCopyByDefault = document.getElementById("setting-copy-by-default");
  el.settingProfileName = document.getElementById("setting-profile-name");
  el.settingProfileList = document.getElementById("setting-profile-list");
  el.settingFontSearch = document.getElementById("setting-font-search");
  el.settingsFontStatus = document.getElementById("settings-font-status");
  el.settingsFontList = document.getElementById("settings-font-list");
  el.settingsMissingFontList = document.getElementById("settings-missing-font-list");
  el.settingsImportFile = document.getElementById("settings-import-file");
  el.modeAutoSync = document.getElementById("btn-mode-auto-sync");
  el.modeAutoApply = document.getElementById("btn-mode-auto-apply");
  el.statusBar = document.getElementById("layer-status-bar");
  el.statusDot = document.getElementById("status-dot");
  el.statusLabel = document.getElementById("layer-status-label");
  el.statusMeta = document.getElementById("layer-status-meta");
  el.previewCanvas = document.getElementById("live-preview-canvas");
  el.previewWarpLabel = document.getElementById("preview-warp-label");
  el.previewFontLabel = document.getElementById("preview-font-label");
  el.panelContent = document.querySelector(".panel-content");
  el.viewLibrary = document.getElementById("view-library");
  el.viewEditor = document.getElementById("view-editor");
  el.editorTitleLabel = document.getElementById("editor-title-label");
  el.presetFolders = document.getElementById("preset-folders");
  el.presetSearch = document.getElementById("preset-search");
  el.toast = document.getElementById("toast-banner");
  el.btnImportPresets = document.getElementById("btn-import-presets");
  el.btnExportAllPresets = document.getElementById("btn-export-all-presets");
  el.folderMenu = document.getElementById("folder-menu");
  el.footerMenuToggle = document.getElementById("btn-footer-menu");
  el.footerMenu = document.getElementById("tekst-footer-menu");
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
  el.editTags = document.getElementById("preset-edit-tags");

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
  el.warpCustomEditor = document.getElementById("warp-custom-editor");
  el.warpMeshStage = document.getElementById("warp-mesh-stage");
  el.btnResetMesh = document.getElementById("btn-reset-mesh");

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
  el.fontPicker = document.getElementById("font-picker");
  el.fontPickerTrigger = document.getElementById("font-picker-trigger");
  el.fontPickerValue = document.getElementById("font-picker-value");
  el.fontPickerSample = document.getElementById("font-picker-sample");
  el.fontPickerPanel = document.getElementById("font-picker-panel");
  el.fontPickerList = document.getElementById("font-picker-list");
  el.fontSearchInput = document.getElementById("font-search-input");
  el.fontResultsMeta = document.getElementById("font-results-meta");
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

async function refreshPhotoshopStatus() {
  state.lastStatusRefresh = Date.now();
  const endStatus = perfMeasure("statusRefresh");
  try {
    state.psContext = await refreshPhotoshopContext();
  } catch (err) {
    state.psContext = {
      ok: false,
      code: "NO_HOST",
      message: err && err.message ? err.message : "Photoshop bridge unavailable.",
      meta: "",
      textLayers: []
    };
  }
  const ctx = state.psContext || { ok: false, message: "Photoshop bridge unavailable.", textLayers: [] };

  const stateClass = ctx.ok ? "is-ready" : ctx.code === "NO_DOCUMENT" ? "is-error" : "is-warning";
  el.statusBar.className = `layer-status-bar sr-only ${stateClass}`;
  if (el.statusDot) el.statusDot.className = `status-dot ${stateClass}`;
  el.statusLabel.textContent = ctx.message;
  let metaText = ctx.meta || "";
  if (ctx.managedPreset && ctx.managedPreset.presetName) {
    metaText = (metaText ? metaText + " \u2022 " : "") + "Current Preset: " + ctx.managedPreset.presetName;
  }
  el.statusMeta.textContent = metaText;

  const hasText = ctx.ok && Array.isArray(ctx.textLayers) && ctx.textLayers.length > 0;
  document.getElementById("btn-apply-selected").disabled = !hasText;
  const multiBtn = document.getElementById("btn-apply-multi");
  if (multiBtn) multiBtn.disabled = !hasText;
  document.getElementById("btn-apply-warp").disabled = !hasText;

  if (!state.isApplying) schedulePreviewRefresh({ immediate: false });
  endStatus();
}

function updateEditorHeader() {
  const isNew = state.editorMode === "add";
  if (el.editorTitleLabel) el.editorTitleLabel.textContent = isNew ? "New Preset" : "Edit Preset";
  const subtitle = document.getElementById("editor-subtitle");
  if (subtitle) {
    const preset = state.activeConfig;
    const name = preset && preset.name ? preset.name : "Untitled";
    const category = preset ? getCategoryLabel(preset.category || "comic") : "";
    subtitle.textContent = category ? `${name} \u00b7 ${category}` : name;
  }
  const saveLabel = document.getElementById("editor-save-label");
  if (saveLabel) saveLabel.textContent = isNew ? "Create" : "Save";
  const saveBottomLabel = document.getElementById("editor-save-label-bottom");
  if (saveBottomLabel) saveBottomLabel.textContent = isNew ? "Create Preset" : "Save Preset";
  // A new preset has nothing to copy or delete yet.
  const secondary = document.getElementById("preset-secondary-actions");
  if (secondary) secondary.classList.toggle("hidden", isNew);
  updatePresetSectionSummaries();
}

function getPresetSectionSummaries() {
  const cfg = state.activeConfig || {};
  const typography = cfg.typography || {};
  const fill = cfg.fill || {};
  const stroke = cfg.stroke || {};
  const shadow = (cfg.shadow && cfg.shadow.dropShadow) || {};
  const effects = cfg.effects || {};

  const family = typography.fontFamily || "No font";
  const size = typography.fontSize ? `${Math.round(typography.fontSize)} pt` : "";
  const autoLeading = typography.useAutoLeading ?? typography.leading == null;
  const leading = autoLeading ? "auto leading" : `${Math.round(typography.leading)} pt leading`;

  const fillSummary = fill.type === "gradient"
    ? `Gradient \u00b7 ${fill.angle ?? -90}\u00b0`
    : `Solid ${(fill.solidColor || "\u2014").toUpperCase()}`;

  const effectNames = [];
  if (stroke.enabled) effectNames.push("Stroke");
  if (shadow.enabled) effectNames.push("Shadow");
  if (effects.outerGlow && effects.outerGlow.enabled) effectNames.push("Outer Glow");
  if (effects.innerGlow && effects.innerGlow.enabled) effectNames.push("Inner Glow");
  if (effects.bevelEmboss && effects.bevelEmboss.enabled) effectNames.push("Bevel");
  if (effects.satin && effects.satin.enabled) effectNames.push("Satin");

  return {
    "editor-font": [family, size].filter(Boolean).join(" \u00b7 "),
    "editor-character": [`Tracking ${typography.tracking ?? 0}`, leading].join(" \u00b7 "),
    "editor-fill": fillSummary,
    "editor-effects": effectNames.join(" \u00b7 ") || "None"
  };
}

function updatePresetSectionSummaries() {
  const summaries = getPresetSectionSummaries();
  const nodes = document.querySelectorAll("[data-section-summary]");
  for (const node of nodes) {
    const text = summaries[node.getAttribute("data-section-summary")];
    if (text != null && node.textContent !== text) node.textContent = text;
  }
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
  if (mode === "editor") updateEditorHeader();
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
  if (state.viewMode === "editor") updateEditorHeader();
}

function showPreviewMessage(message) {
  if (!el.previewCanvas) return;
  el.previewCanvas.classList.add("is-message");
  el.previewCanvas.innerHTML = `<div class="preview-message">${escapeHtml(String(message || "Preview unavailable."))}</div>`;
  if (el.previewWarpLabel) el.previewWarpLabel.textContent = "—";
  if (el.previewFontLabel) el.previewFontLabel.textContent = "—";
}

function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const PREVIEW_DEBOUNCE_MS = 220;
const UXP_PREVIEW_DEBOUNCE_MS = 420;
const NATIVE_PREVIEW_DEBOUNCE_MS = 700;

// The DOM preview approximates Photoshop's native warp. When a warp is active,
// ask the host to render the styled text with the same apply functions used by
// preset apply, so the pinned preview shows the real layer result.
let nativePreviewTimer = null;
let nativePreviewToken = 0;
let nativePreviewKey = "";
let nativePreviewWarned = false;

function clearNativePreview() {
  nativePreviewToken += 1;
  nativePreviewKey = "";
  if (nativePreviewTimer) {
    clearTimeout(nativePreviewTimer);
    nativePreviewTimer = null;
  }
}

function scheduleNativePreview(config, text, options) {
  if (!hasHost() || !el.previewCanvas || state.isApplying) return;
  const warpStyle = config && config.warp ? config.warp.style : "none";
  if (!warpStyle || warpStyle === "none") {
    clearNativePreview();
    return;
  }
  let key = "";
  try {
    key = JSON.stringify([
      config.typography,
      config.fill,
      config.stroke,
      config.shadow,
      config.effects,
      config.warp,
      text,
      options?.textKind || "",
      options?.paragraphWidthRatio ?? null
    ]);
  } catch (_) {
    key = "";
  }
  if (key && key === nativePreviewKey) return;
  nativePreviewKey = key;
  const token = ++nativePreviewToken;
  if (nativePreviewTimer) clearTimeout(nativePreviewTimer);
  nativePreviewTimer = setTimeout(async () => {
    nativePreviewTimer = null;
    if (token !== nativePreviewToken || !el.previewCanvas || state.isApplying) return;
    try {
      const shot = await renderPreviewOnHost({
        config,
        text,
        textKind: options?.textKind || null,
        paragraphWidthRatio: options?.paragraphWidthRatio,
        paragraphAlignment: config.typography?.previewAlignment,
        installedFonts: Array.from(state.installedFonts || []),
        maxDimension: 900
      });
      if (token !== nativePreviewToken || !shot || !shot.dataUrl) return;
      el.previewCanvas.classList.remove("is-message");
      el.previewCanvas.innerHTML = "";
      const img = document.createElement("img");
      img.className = "preview-native-shot";
      img.alt = "";
      img.src = shot.dataUrl;
      el.previewCanvas.appendChild(img);
    } catch (err) {
      if (!nativePreviewWarned) {
        nativePreviewWarned = true;
        console.warn("TeksT: native preview render failed; using the DOM preview.", err);
      }
    }
  }, NATIVE_PREVIEW_DEBOUNCE_MS);
}

function schedulePreviewRefresh(options = {}) {
  if (!state.activeConfig) return;
  const immediate = options && options.immediate === true;
  const delay = immediate ? 0 : (state.isUxp ? UXP_PREVIEW_DEBOUNCE_MS : PREVIEW_DEBOUNCE_MS);

  if (state.previewRefreshTimer) {
    if (state.previewRefreshTimer.raf) cancelFrame(state.previewRefreshTimer);
    else clearTimeout(state.previewRefreshTimer.id);
    state.previewRefreshTimer = null;
  }
  const run = () => {
    state.previewRefreshTimer = null;
    void refreshPreview();
  };

  if (delay <= 0) {
    state.previewRefreshTimer = nextFrame(run);
  } else {
    state.previewRefreshTimer = { raf: false, id: setTimeout(run, delay) };
  }
}

function getPreviewFontSize(config, matchDocumentScale = false, previewContainer = null) {
  const source = Number(config?.typography?.fontSize || 72);
  const scale = matchDocumentScale ? 0.45 : 0.5;
  const previewHeight = Number(previewContainer?.parentElement?.clientHeight || 0);
  const areaDrivenSize = previewHeight > 30 ? previewHeight * 2 : 0;
  return Math.max(16, Math.min(720, Math.max(source * scale, areaDrivenSize)));
}

function refreshPreview() {
  if (!state.activeConfig) return;
  if (!el.previewCanvas) return;
  if (state.isApplying) return;
  renderLegacyDomPreview();
}

function renderLegacyDomPreview() {
  const cfg = state.activeConfig;
  if (!cfg || !el.previewCanvas) return;
  const ctx = state.psContext || {};
  const hasLayerText = Boolean(ctx && ctx.ok && ctx.previewText);
  const previewText = hasLayerText ? ctx.previewText : (cfg.sampleText || "TeksT");
  const previewSize = getPreviewFontSize(cfg, hasLayerText, el.previewCanvas);
  const fontStatus = checkPresetFontAvailability(cfg, state.installedFonts);
  // Always preview the preset's primary font. A missing face stays missing
  // instead of being replaced by the layer's current font.
  const previewConfig = hasLayerText && ctx.paragraphAlignment
    ? {
        ...cfg,
        typography: {
          ...cfg.typography,
          previewAlignment: ctx.paragraphAlignment
        }
      }
    : cfg;
  const previewOptions = {
    quality: "full",
    textKind: hasLayerText ? ctx.textKind : null,
    preserveWarp: true
  };
  if (hasLayerText && Number.isFinite(ctx.paragraphWidthRatio)) {
    previewOptions.paragraphWidthRatio = ctx.paragraphWidthRatio;
  }
  try {
    el.previewCanvas.classList.remove("is-message");
    renderLivePreview(el.previewCanvas, previewConfig, previewText, previewSize, previewOptions);
    if (el.previewWarpLabel) el.previewWarpLabel.textContent = getPreviewWarpLabel(cfg.warp);
    if (el.previewFontLabel) {
      el.previewFontLabel.textContent = fontStatus.available
        ? fontStatus.family
        : `Missing: ${fontStatus.family}`;
    }
    scheduleNativePreview(previewConfig, previewText, previewOptions);
  } catch (err) {
    console.error("TeksT legacy preview error:", err);
    showPreviewMessage("Preview failed: " + (err && err.message ? err.message : String(err)));
  }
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
    const category = syncEditorFolderOptions(cfg.category);
    if (category) cfg.category = category;
    setCtlValue(el.editSample, cfg.sampleText || "");
    setCtlValue(el.editTags, Array.isArray(cfg.tags) ? cfg.tags.join(", ") : "");
    setCtlValue(el.warpStyle, cfg.warp.style || "none");
    const warpInfo = getWarpModeInfo(cfg.warp.style || "none");
    setCtlText(el.warpModeIndicator, warpInfo.mode === "custom" ? "Custom Warp" : "Native Warp");
    setCtlDisplay(el.warpCustomNotice, warpInfo.mode === "custom" ? "block" : "none");
    const isCustomMesh = cfg.warp.style === "custom";
    if (isCustomMesh && !cfg.warp.mesh) {
      cfg.warp.mesh = warpMeshRecord(createDefaultWarpMesh());
    }
    setCtlDisplay(el.warpCustomEditor, isCustomMesh ? "flex" : "none");
    if (isCustomMesh) renderWarpMeshEditor(cfg.warp);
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
  renderLivePreview(holder, preset, preset.sampleText, 12, {
    previewWidth: 34,
    previewHeight: 24,
    minimumRenderSize: 4
  });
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
const PRESET_CARD_RENDER_BATCH = 4;
const UXP_PRESET_CARD_RENDER_BATCH = 2;
const presetCardRenderQueue = [];
let presetCardRenderFrame = null;
const PRESET_THUMB_RENDER_BATCH = 2;
const UXP_PRESET_THUMB_RENDER_BATCH = 1;
const presetThumbRenderQueue = [];
let presetThumbRenderQueueIndex = 0;
let presetThumbRenderFrame = null;
let presetThumbObserver = null;

function flushPresetCardRenderQueue() {
  presetCardRenderFrame = null;
  const renderStep = presetCardRenderQueue.shift();
  if (renderStep && renderStep()) presetCardRenderQueue.push(renderStep);
  if (presetCardRenderQueue.length > 0) {
    presetCardRenderFrame = nextFrame(flushPresetCardRenderQueue);
  }
}

function schedulePresetCardRender(renderStep) {
  presetCardRenderQueue.push(renderStep);
  if (!presetCardRenderFrame) {
    presetCardRenderFrame = nextFrame(flushPresetCardRenderQueue);
  }
}

function clearPresetCardRenderQueue() {
  cancelFrame(presetCardRenderFrame);
  presetCardRenderFrame = null;
  presetCardRenderQueue.length = 0;
}

function clearPresetThumbnailQueue() {
  cancelFrame(presetThumbRenderFrame);
  presetThumbRenderFrame = null;
  for (let index = presetThumbRenderQueueIndex; index < presetThumbRenderQueue.length; index += 1) {
    const thumb = presetThumbRenderQueue[index];
    if (thumb) thumb._tekstThumbQueued = false;
  }
  presetThumbRenderQueue.length = 0;
  presetThumbRenderQueueIndex = 0;
}

function unobservePresetThumbnails(root) {
  if (!presetThumbObserver || !root) return;
  const thumbnails = root.querySelectorAll(".preset-thumbnail");
  for (let index = 0; index < thumbnails.length; index += 1) {
    presetThumbObserver.unobserve(thumbnails[index]);
  }
}

function renderPresetThumbnail(thumb) {
  if (!thumb || thumb._tekstThumbReady || !thumb._tekstThumbText) return;
  try {
    thumb._tekstThumbText.innerHTML = getPresetThumbMarkup(thumb._tekstPreset);
    thumb._tekstThumbReady = true;
  } catch (err) {
    console.error("TeksT: could not render preset thumbnail:", err);
  }
}

function isPresetThumbnailConnected(thumb) {
  try {
    if (typeof thumb.isConnected === "boolean") return thumb.isConnected;
    return Boolean(document.documentElement && document.documentElement.contains(thumb));
  } catch (_) {
    return false;
  }
}

function flushPresetThumbnailQueue() {
  presetThumbRenderFrame = null;
  let rendered = 0;
  const batchSize = state.isUxp ? UXP_PRESET_THUMB_RENDER_BATCH : PRESET_THUMB_RENDER_BATCH;
  while (
    presetThumbRenderQueueIndex < presetThumbRenderQueue.length &&
    rendered < batchSize
  ) {
    const thumb = presetThumbRenderQueue[presetThumbRenderQueueIndex++];
    if (!thumb) continue;
    thumb._tekstThumbQueued = false;
    if (!isPresetThumbnailConnected(thumb) || thumb._tekstThumbReady) continue;
    renderPresetThumbnail(thumb);
    rendered += 1;
  }

  if (presetThumbRenderQueueIndex >= presetThumbRenderQueue.length) {
    presetThumbRenderQueue.length = 0;
    presetThumbRenderQueueIndex = 0;
    return;
  }
  presetThumbRenderFrame = nextFrame(flushPresetThumbnailQueue);
}

function queuePresetThumbnail(thumb) {
  if (!thumb || thumb._tekstThumbReady || thumb._tekstThumbQueued) return;
  thumb._tekstThumbQueued = true;
  presetThumbRenderQueue.push(thumb);
  if (!presetThumbRenderFrame) {
    presetThumbRenderFrame = nextFrame(flushPresetThumbnailQueue);
  }
}

function getPresetThumbnailObserver() {
  if (presetThumbObserver) return presetThumbObserver;
  try {
    if (typeof window.IntersectionObserver !== "function" || !el.panelContent) return null;
    const observer = new window.IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) {
          if (!isPresetThumbnailConnected(entry.target)) observer.unobserve(entry.target);
          continue;
        }
        observer.unobserve(entry.target);
        queuePresetThumbnail(entry.target);
      }
    }, {
      root: el.panelContent,
      rootMargin: "160px 0px",
      threshold: 0
    });
    presetThumbObserver = observer;
    return observer;
  } catch (err) {
    console.warn("TeksT: lazy thumbnail observation unavailable; using frame batches:", err);
    return null;
  }
}

function schedulePresetThumbnail(thumb) {
  if (!thumb || thumb._tekstThumbReady || thumb._tekstThumbQueued) return;
  const observer = getPresetThumbnailObserver();
  if (!observer) {
    queuePresetThumbnail(thumb);
    return;
  }
  try {
    observer.observe(thumb);
  } catch (err) {
    console.warn("TeksT: could not observe preset thumbnail; using frame batches:", err);
    queuePresetThumbnail(thumb);
  }
}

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
    "preset-thumbnail flex items-center justify-center h-7 w-14 rounded-sm bg-light-surface-container-lowest dark:bg-dark-surface-container-lowest border border-light-outline-variant dark:border-dark-outline-variant overflow-hidden px-gutter-sm shrink-0";
  const thumbText = document.createElement("span");
  thumbText.className = "sfx-text-render";
  thumb._tekstPreset = preset;
  thumb._tekstThumbText = thumbText;
  thumb.appendChild(thumbText);
  card._tekstThumbnail = thumb;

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

  details.appendChild(title);
  details.appendChild(meta);

  // Missing Font badge below the title so truncation never hides it.
  if (missingFont) {
    const badge = document.createElement("span");
    badge.className = "preset-missing-badge";
    badge.textContent = "Missing Font";
    details.appendChild(badge);
  }

  const fav = document.createElement("div");
  fav.setAttribute("role", "button");
  fav.setAttribute("tabindex", "0");
  const applyFavState = (isFavorite) => {
    fav.className = isFavorite
      ? "uxp-btn inline-flex items-center justify-center text-favorite is-favorite"
      : "uxp-btn inline-flex items-center justify-center text-light-outline dark:text-dark-outline hover:text-favorite";
    fav.setAttribute("aria-label", isFavorite ? "Remove favorite" : "Add favorite");
  };
  applyFavState(favorites.has(preset.id));
  card._tekstSyncFav = applyFavState;
  appendButtonIcon(fav, "star");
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
    scheduleFavoriteFolderRender();
  });

  head.appendChild(details);
  head.appendChild(fav);

  const actions = document.createElement("footer");
  actions.className = "flex items-center justify-end gap-gutter-sm pt-gutter-xs";
  const editBtn = document.createElement("div");
  editBtn.setAttribute("role", "button");
  editBtn.setAttribute("tabindex", "0");
  editBtn.className =
    "uxp-btn preset-edit-btn inline-flex items-center justify-center rounded bg-light-surface-container-high dark:bg-dark-surface-container-high text-light-on-surface dark:text-dark-on-surface border border-light-outline-variant dark:border-dark-outline-variant hover:bg-light-surface-container-highest dark:hover:bg-dark-surface-container-highest";
  editBtn.title = "Edit Preset";
  editBtn.setAttribute("aria-label", "Edit preset " + preset.name);
  appendButtonIcon(editBtn, "edit");
  editBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    try {
      state.editorMode = "edit";
      selectPreset(preset, { rerender: false });
      setViewMode("editor");
    } catch (err) {
      console.error("TeksT: could not open editor:", err);
    }
  });
  const copyBtn = document.createElement("div");
  copyBtn.setAttribute("role", "button");
  copyBtn.setAttribute("tabindex", "0");
  copyBtn.className =
    "uxp-btn inline-flex items-center justify-center w-8 h-8 rounded bg-light-surface-container-high dark:bg-dark-surface-container-high text-light-on-surface-variant dark:text-dark-on-surface-variant border border-light-outline-variant dark:border-dark-outline-variant hover:text-light-on-surface dark:hover:text-light-on-surface hover:bg-light-surface-container-highest dark:hover:bg-dark-surface-container-highest";
  copyBtn.title = "Duplicate preset";
  copyBtn.setAttribute("aria-label", "Duplicate preset " + preset.name);
  appendButtonIcon(copyBtn, "content_copy");
  copyBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    copyPresetLayerStyle(preset);
  });
  const exportBtn = document.createElement("div");
  exportBtn.setAttribute("role", "button");
  exportBtn.setAttribute("tabindex", "0");
  exportBtn.className =
    "uxp-btn inline-flex items-center justify-center w-8 h-8 rounded bg-light-surface-container-high dark:bg-dark-surface-container-high text-light-on-surface-variant dark:text-dark-on-surface-variant border border-light-outline-variant dark:border-dark-outline-variant hover:text-light-on-surface dark:hover:text-light-on-surface hover:bg-light-surface-container-highest dark:hover:bg-dark-surface-container-highest";
  exportBtn.title = "Export preset";
  exportBtn.setAttribute("aria-label", "Export preset " + preset.name);
  appendButtonIcon(exportBtn, "upload");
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
  card.addEventListener("click", () => {
    if (state.autoApplyPreset && state.isApplying) {
      showToast("Wait for the current preset to finish applying.", "info");
      return;
    }
    selectPreset(preset);
    if (state.autoApplyPreset) {
      applyToLayers({ createCopy: state.copyByDefault, multi: state.multiSelectApply });
    }
  });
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
  let index = 0;
  const renderCards = () => {
    if (started || index >= items.length) return;
    started = true;
    // Cards are appended in small batches so a large folder never blocks the
    // panel for a single long frame while the user is scrolling.
    const step = () => {
      if (token !== state.libraryRenderToken || body.style.display === "none") {
        started = false;
        return false;
      }
      const fragment = document.createDocumentFragment();
      const thumbnails = [];
      const batchSize = state.isUxp ? UXP_PRESET_CARD_RENDER_BATCH : PRESET_CARD_RENDER_BATCH;
      const end = Math.min(index + batchSize, items.length);
      for (; index < end; index += 1) {
        const preset = items[index];
        try {
          const cell = document.createElement("div");
          cell.className = "preset-cell";
          const card = buildPresetCard(preset, favorites, folderId);
          cell.appendChild(card);
          if (card._tekstThumbnail) thumbnails.push(card._tekstThumbnail);
          fragment.appendChild(cell);
        } catch (err) {
          console.error('TeksT: could not render preset "' + (preset && preset.name) + '":', err);
        }
      }
      grid.appendChild(fragment);
      thumbnails.forEach(schedulePresetThumbnail);
      invalidatePanelScroll();
      if (index < items.length) return true;
      started = false;
      return false;
    };
    schedulePresetCardRender(step);
  };

  return { body, renderCards };
}

function renderPresetFolders() {
  state.libraryDirty = false;
  state.libraryRenderToken += 1;
  const token = state.libraryRenderToken;
  state.favoriteRenderToken += 1;
  clearPresetCardRenderQueue();
  clearPresetThumbnailQueue();
  unobservePresetThumbnails(el.presetFolders);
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
  const heading = document.querySelector("#view-library h2");
  if (heading) heading.textContent = searching ? "Search Results" : "Preset Folders";

  for (const folder of searching ? [] : getFolderList()) {
    try {
      const isFavoritesFolder = folder.id === FAVORITES_FOLDER_ID;
      const items = isFavoritesFolder
        ? filteredAll.filter((preset) => favorites.has(preset.id))
        : filteredAll.filter((preset) => folderContainsCategory(folder, preset.category));

      const isOpen = state.openFolders.has(folder.id);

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
      folderSlot.className = "icon-slot folder-emoji-icon";
      folderSlot.setAttribute("aria-hidden", "true");
      folderSlot.textContent = isOpen ? "📂" : "📁";

      const folderTitle = document.createElement("span");
      folderTitle.setAttribute("data-design-text-token", "title-md");
      folderTitle.className = "font-title text-title-md text-light-on-surface dark:text-dark-on-surface";
      folderTitle.textContent = folder.label;

      headerLeft.appendChild(chevronSlot);
      headerLeft.appendChild(folderSlot);
      headerLeft.appendChild(folderTitle);

      const headerRight = document.createElement("div");
      headerRight.className = "folder-header-actions";

      const countEl = document.createElement("span");
      countEl.setAttribute("data-design-text-token", "mono-sm");
      countEl.className = "folder-count-badge font-mono text-mono-sm tabular-nums";
      countEl.textContent = String(items.length);
      countEl.setAttribute("data-folder-count", "");

      headerRight.appendChild(countEl);
      if (!isFavoritesFolder) {
        const actionGroup = document.createElement("div");
        actionGroup.className = "folder-header-action-group";

        const addSlot = document.createElement("div");
        addSlot.setAttribute("role", "button");
        addSlot.setAttribute("tabindex", "0");
        addSlot.className = "uxp-btn icon-slot folder-menu-btn folder-add-btn";
        addSlot.setAttribute("aria-label", "Add preset to " + folder.label);
        addSlot.title = "Add preset";
        appendButtonIcon(addSlot, "add");
        addSlot.addEventListener("click", (e) => {
          e.stopPropagation();
          addPresetToFolder(folder);
        });
        actionGroup.appendChild(addSlot);

        const moreBtn = document.createElement("div");
        moreBtn.setAttribute("role", "button");
        moreBtn.setAttribute("tabindex", "0");
        moreBtn.className = "uxp-btn icon-slot folder-menu-btn";
        moreBtn.setAttribute("aria-label", "Folder options " + folder.label);
        moreBtn.title = "Folder options";
        appendButtonIcon(moreBtn, "more_vert");
        moreBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          const rect = moreBtn.getBoundingClientRect();
          openFolderMenu(folder, (rect.right || 40) - 8, (rect.bottom || 40) + 2);
        });
        actionGroup.appendChild(moreBtn);
        headerRight.appendChild(actionGroup);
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
        const nextOpen = !state.openFolders.has(folder.id);
        if (nextOpen) state.openFolders.add(folder.id);
        else state.openFolders.delete(folder.id);
        // Expand/collapse in place instead of rebuilding the list.
        body.style.display = nextOpen ? "" : "none";
        folderSlot.textContent = nextOpen ? "📂" : "📁";
        chevronSlot.innerHTML = "";
        chevronSlot.appendChild(createIcon(nextOpen ? "expand_more" : "chevron_right"));
        if (nextOpen) {
          if (isFavoritesFolder) renderFavoriteFolderCards();
          else renderCards();
        }
      });

      folderBox.appendChild(headerBtn);
      folderBox.appendChild(body);
      el.presetFolders.appendChild(folderBox);
    } catch (err) {
      console.error('TeksT: could not render folder "' + folder.id + '":', err);
    }
  }

  if (searching && filteredAll.length > 0) {
    const { body, renderCards } = buildFolderBody(token, filteredAll, favorites, "search-results");
    el.presetFolders.appendChild(body);
    renderCards();
  }

  const isEmptyResult = searching && filteredAll.length === 0;
  if (el.presetFolders) el.presetFolders.classList.toggle("hidden", isEmptyResult);
  const emptyState = document.getElementById("preset-empty-state");
  if (emptyState) emptyState.classList.toggle("hidden", !isEmptyResult);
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

  unobservePresetThumbnails(grid);
  grid.innerHTML = "";
  if (!state.openFolders.has(FAVORITES_FOLDER_ID)) return;
  const libraryToken = state.libraryRenderToken;
  const renderToken = ++state.favoriteRenderToken;
  const body = folderBox.querySelector(".folder-body");
  let index = 0;
  const step = () => {
    if (
      libraryToken !== state.libraryRenderToken ||
      renderToken !== state.favoriteRenderToken ||
      !body ||
      body.style.display === "none"
    ) return;
    const fragment = document.createDocumentFragment();
    const thumbnails = [];
    const batchSize = state.isUxp ? UXP_PRESET_CARD_RENDER_BATCH : PRESET_CARD_RENDER_BATCH;
    const end = Math.min(index + batchSize, items.length);
    for (; index < end; index += 1) {
      const preset = items[index];
      try {
        const cell = document.createElement("div");
        cell.className = "preset-cell";
        const card = buildPresetCard(preset, favorites, FAVORITES_FOLDER_ID);
        cell.appendChild(card);
        if (card._tekstThumbnail) thumbnails.push(card._tekstThumbnail);
        fragment.appendChild(cell);
      } catch (err) {
        console.error('TeksT: could not render favorite preset "' + (preset && preset.name) + '":', err);
      }
    }
    grid.appendChild(fragment);
    thumbnails.forEach(schedulePresetThumbnail);
    invalidatePanelScroll();
    return index < items.length;
  };
  schedulePresetCardRender(step);
}

function scheduleFavoriteFolderRender() {
  const token = ++state.favoriteRenderToken;
  cancelFrame(state.favoriteRenderFrame);
  state.favoriteRenderFrame = nextFrame(() => {
    state.favoriteRenderFrame = null;
    if (token !== state.favoriteRenderToken) return;
    renderFavoriteFolderCards();
  });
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
    el.fontStatusBanner.textContent = `Missing Font "${check.family}". This preset uses ${check.family || check.postScript}; it stays missing until that font is installed.`;
    if (el.fontStatusDot) el.fontStatusDot.className = "font-status-dot is-warn shrink-0";
  }

  updateFontPickerLabel();
  if (state.fontPickerOpen) renderFontPickerList();
}

// --- Font picker (TypeR-style) ---------------------------------------------
// A trigger that previews the current face, and a list where every font is
// drawn in its own face. The list is in flow, not a floating overlay, because
// UXP clips absolutely positioned popups inside the scrolling panel.
const FONT_PICKER_LIMIT = 150;

// The browser preview has no Photoshop font host. Show the faces the built-in
// presets use so the picker can still be inspected outside Photoshop.
const BROWSER_PREVIEW_FONTS = [
  "Permanent Marker",
  "Bangers",
  "Anton",
  "Bebas Neue",
  "Space Grotesk",
  "Caveat",
  "Black Ops One",
  "Reggae One"
].map((family) => ({ family, postScript: family, label: family }));

function fontFamilyCss(family) {
  return `"${String(family || "").replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

function getPickerFonts() {
  const q = (state.fontQuery || "").trim().toLowerCase();
  const source = state.deviceFonts.length
    ? state.deviceFonts
    : state.isUxp
      ? []
      : BROWSER_PREVIEW_FONTS;
  return source.filter(
    (font) =>
      !q ||
      font.label.toLowerCase().includes(q) ||
      font.family.toLowerCase().includes(q) ||
      font.postScript.toLowerCase().includes(q)
  );
}

function updateFontPickerLabel() {
  if (!el.fontPickerValue) return;
  const family =
    (state.activeConfig && state.activeConfig.typography.fontFamily) || "Choose font";
  el.fontPickerValue.textContent = family;
  el.fontPickerValue.style.fontFamily = fontFamilyCss(family);
  if (el.fontPickerSample) el.fontPickerSample.style.fontFamily = fontFamilyCss(family);
}

function renderFontPickerList() {
  if (!el.fontPickerList) return;
  const fonts = getPickerFonts();
  const shown = fonts.slice(0, FONT_PICKER_LIMIT);
  const activePs = state.activeConfig && state.activeConfig.typography.fontPostScript;
  const activeFam = state.activeConfig && state.activeConfig.typography.fontFamily;
  state.fontPickerActive = -1;

  const fragment = document.createDocumentFragment();
  shown.forEach((font, index) => {
    const selected =
      Boolean(activePs && font.postScript === activePs) ||
      Boolean(activeFam && font.family === activeFam);
    const option = document.createElement("div");
    option.className = "font-picker-option" + (selected ? " is-selected" : "");
    option.id = `font-picker-option-${index}`;
    option.setAttribute("role", "option");
    option.setAttribute("aria-selected", selected ? "true" : "false");
    option.setAttribute("data-postscript", font.postScript);
    option.title = font.label;

    const check = document.createElement("span");
    check.className = "font-picker-check";
    check.setAttribute("aria-hidden", "true");
    check.textContent = selected ? "\u2713" : "";

    const copy = document.createElement("span");
    copy.className = "font-picker-option-copy";
    const name = document.createElement("span");
    name.className = "font-picker-option-name";
    name.textContent = font.family;
    name.style.fontFamily = fontFamilyCss(font.family);
    const meta = document.createElement("span");
    meta.className = "font-picker-option-meta";
    const prefix = `${font.family} \u2014 `;
    const style = font.label.indexOf(prefix) === 0 ? font.label.slice(prefix.length) : "";
    meta.textContent = style ? `${style} \u00b7 ${font.postScript}` : font.postScript;

    copy.appendChild(name);
    copy.appendChild(meta);
    option.appendChild(check);
    option.appendChild(copy);
    fragment.appendChild(option);
  });

  if (shown.length === 0) {
    const empty = document.createElement("div");
    empty.className = "font-picker-empty";
    empty.textContent = state.isUxp
      ? "No installed font matches this search."
      : "No installed fonts found. Open this panel in Photoshop to list your fonts.";
    fragment.appendChild(empty);
  }

  el.fontPickerList.innerHTML = "";
  el.fontPickerList.appendChild(fragment);

  if (el.fontResultsMeta) {
    const total = fonts.length;
    let note;
    if (total === 0) note = "No installed fonts available.";
    else if (!state.deviceFonts.length) note = `${shown.length} preview fonts. Photoshop lists your installed fonts.`;
    else if (total > shown.length) note = `Showing ${shown.length} of ${total} fonts. Type to narrow the list.`;
    else note = `${total} installed font${total === 1 ? "" : "s"}.`;
    el.fontResultsMeta.textContent = note;
  }
}

function selectDeviceFont(font) {
  if (!font || !state.activeConfig) return;
  state.activeConfig.typography.fontPostScript = font.postScript;
  state.activeConfig.typography.fontFamily = font.family;
  if (el.fontStatusBanner) {
    el.fontStatusBanner.className = "font-status-text flex-1 min-w-0 text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant";
    el.fontStatusBanner.textContent = `Installed in Photoshop: ${font.family} (${font.postScript}).`;
  }
  if (el.fontStatusDot) el.fontStatusDot.className = "font-status-dot is-ready shrink-0";
  updateFontPickerLabel();
  schedulePreviewRefresh();
  syncUxpSelectLabels();
  invalidatePanelScroll();
}

function openFontPicker() {
  if (!el.fontPickerPanel || state.fontPickerOpen) return;
  closeAllUxpSelects();
  state.fontPickerOpen = true;
  el.fontPickerPanel.hidden = false;
  el.fontPickerPanel.classList.add("is-open");
  if (el.fontPicker) el.fontPicker.classList.add("is-open");
  if (el.fontPickerTrigger) el.fontPickerTrigger.setAttribute("aria-expanded", "true");
  if (el.fontSearchInput) {
    state.fontQuery = el.fontSearchInput.value || "";
    el.fontSearchInput.setAttribute("aria-expanded", "true");
  }
  renderFontPickerList();
  if (el.fontSearchInput) {
    try {
      el.fontSearchInput.focus();
    } catch (_) {}
  }
  invalidatePanelScroll();
}

function closeFontPicker() {
  if (!el.fontPickerPanel || !state.fontPickerOpen) return;
  state.fontPickerOpen = false;
  el.fontPickerPanel.hidden = true;
  el.fontPickerPanel.classList.remove("is-open");
  if (el.fontPicker) el.fontPicker.classList.remove("is-open");
  if (el.fontPickerTrigger) el.fontPickerTrigger.setAttribute("aria-expanded", "false");
  if (el.fontSearchInput) {
    el.fontSearchInput.setAttribute("aria-expanded", "false");
    el.fontSearchInput.removeAttribute("aria-activedescendant");
    // A leftover filter would hide fonts the next time the list opens.
    el.fontSearchInput.value = "";
    state.fontQuery = "";
  }
  invalidatePanelScroll();
}

function setFontPickerActive(index) {
  const options = el.fontPickerList
    ? el.fontPickerList.querySelectorAll(".font-picker-option")
    : [];
  if (!options.length) return;
  const next = Math.max(0, Math.min(options.length - 1, index));
  for (let i = 0; i < options.length; i += 1) {
    options[i].classList.toggle("is-active", i === next);
  }
  state.fontPickerActive = next;
  const option = options[next];
  if (option && el.fontSearchInput) {
    el.fontSearchInput.setAttribute("aria-activedescendant", option.id);
  }
  if (option && option.scrollIntoView) {
    try {
      option.scrollIntoView({ block: "nearest" });
    } catch (_) {
      try {
        option.scrollIntoView(false);
      } catch (_) {}
    }
  }
}

function chooseFontFromPickerList(index) {
  const options = el.fontPickerList
    ? el.fontPickerList.querySelectorAll(".font-picker-option")
    : [];
  const option = options[index];
  if (!option) return;
  const postScript = option.getAttribute("data-postscript");
  const font = getPickerFonts().find((item) => item.postScript === postScript);
  if (!font) return;
  selectDeviceFont(font);
  closeFontPicker();
  if (el.fontPickerTrigger) {
    try {
      el.fontPickerTrigger.focus();
    } catch (_) {}
  }
}

async function applyToLayers({ createCopy = false, multi = false } = {}) {
  const config = state.activeConfig;
  if (!config) {
    showToast("Select a preset first.", "error");
    return;
  }
  if (!hasHost()) {
    showToast("Photoshop bridge is unavailable. Reopen the panel.", "error");
    return;
  }

  state.isApplying = true;
  if (state.previewRefreshTimer) {
    if (state.previewRefreshTimer.raf) cancelFrame(state.previewRefreshTimer);
    else clearTimeout(state.previewRefreshTimer.id);
    state.previewRefreshTimer = null;
  }
  const endApply = perfMeasure("applyPreset");
  try {
    const result = await applyPresetOnHost({
      config,
      createCopy,
      multi,
      installedFonts: Array.from(state.installedFonts || [])
    });
    const alreadyApplied = (result && result.alreadyApplied) || [];
    const replaced = (result && result.replaced) || [];
    const skippedSteps = (result && result.skippedSteps) || [];
    const groupErrors = (result && result.groupErrors) || [];
    const fontFailures = (result && result.fontFailures) || [];
    const warpFallbacks = (result && result.warpFallbacks) || [];
    const appliedCount = (result && result.appliedCount) || 0;
    const groupedCount = (result && result.groupedCount) || 0;

    markPresetUsed(config.id);
    await refreshPhotoshopStatus();

    if (alreadyApplied.length > 0) {
      showToast('"' + config.name + '" is already applied to the selected layer(s).', "info");
      return;
    }

    if (fontFailures.length > 0) {
      showToast(
        'Applied "' +
          config.name +
          '" \u2014 font "' +
          fontFailures.join('", "') +
          '" is missing and was not applied. Install it and apply again.' +
          (skippedSteps.length > 0 ? " Skipped: " + skippedSteps.join(", ") + "." : ""),
        "info"
      );
      return;
    }

    if (warpFallbacks.length > 0) {
      showToast(
        'Applied "' +
          config.name +
          '" \u2014 Photoshop did not keep the custom warp mesh, so a fallback transform was used and the layer may differ from the preview.',
        "info"
      );
      return;
    }

    if (replaced.length > 0) {
      showToast('Replaced "' + replaced.join('", "') + '" with "' + config.name + '".', "success");
      if (skippedSteps.length > 0) {
        showToast('Applied "' + config.name + '" \u2014 skipped: ' + skippedSteps.join(", ") + ".", "info");
      }
      return;
    }

    if (skippedSteps.length > 0) {
      showToast('Applied "' + config.name + '" \u2014 skipped: ' + skippedSteps.join(", ") + ".", "info");
    } else if (groupErrors.length > 0) {
      const detail = groupErrors[0];
      showToast(
        'Applied "' +
          config.name +
          '" \u2014 grouped ' +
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
        'Applied "' + config.name + '" to ' + appliedCount + " layer(s) \u2014 " + groupedCount + " folder(s) created.",
        "success"
      );
    }
  } catch (err) {
    showToast(err.message || "Failed to apply TeksT style.", "error");
  } finally {
    state.isApplying = false;
    endApply();
    schedulePreviewRefresh();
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
  const width = el.folderMenu.offsetWidth || 200;
  const height = el.folderMenu.offsetHeight || 118;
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

function closeFooterMenu() {
  if (el.footerMenu) el.footerMenu.classList.add("hidden");
  if (el.footerMenuToggle) el.footerMenuToggle.setAttribute("aria-expanded", "false");
}

function openFooterMenu() {
  if (el.footerMenu) el.footerMenu.classList.remove("hidden");
  if (el.footerMenuToggle) el.footerMenuToggle.setAttribute("aria-expanded", "true");
}

function updateFooterModes() {
  if (el.modeAutoSync) {
    el.modeAutoSync.classList.toggle("is-active", state.autoSyncSelection);
    el.modeAutoSync.setAttribute("aria-pressed", state.autoSyncSelection ? "true" : "false");
    const dot = el.modeAutoSync.querySelector(".tekst-footer-mode-dot");
    if (dot) dot.classList.toggle("is-on", state.autoSyncSelection);
  }
  if (el.modeAutoApply) {
    el.modeAutoApply.classList.toggle("is-active", state.autoApplyPreset);
    el.modeAutoApply.setAttribute("aria-pressed", state.autoApplyPreset ? "true" : "false");
    el.modeAutoApply.title = state.autoApplyPreset
      ? "Auto-apply is on: selecting a preset applies it to the current Photoshop selection"
      : "Automatically apply a preset when selected";
    const dot = el.modeAutoApply.querySelector(".tekst-footer-mode-dot");
    if (dot) dot.classList.toggle("is-on", state.autoApplyPreset);
  }
  if (el.settingAutoSync) el.settingAutoSync.checked = state.autoSyncSelection;
  if (el.settingMultiSelect) el.settingMultiSelect.checked = state.multiSelectApply;
  if (el.settingAutoApply) el.settingAutoApply.checked = state.autoApplyPreset;
  updateApplyButtonLabel();
}

function applyFooterPreferences() {
  if (el.footer) el.footer.classList.toggle("is-compact", state.compactFooter);
  if (el.appShell) el.appShell.classList.toggle("is-preview-hidden", !state.showPreview);
  if (el.settingFooterCompact) el.settingFooterCompact.checked = state.compactFooter;
  if (el.settingPreviewVisible) el.settingPreviewVisible.checked = state.showPreview;
  updateFooterModes();
}

function applyAppearancePreferences() {
  const root = document.documentElement;
  root.dataset.tekstTheme = state.appearanceTheme;
  root.style.setProperty("--tekst-preview-height", `${state.previewHeight}px`);
  document.querySelectorAll("[data-setting-theme]").forEach((button) => {
    const active = button.dataset.settingTheme === state.appearanceTheme;
    button.classList.toggle("is-selected", active);
    button.setAttribute("aria-checked", active ? "true" : "false");
  });
  if (el.settingPreviewHeight) el.settingPreviewHeight.value = String(state.previewHeight);
  if (el.settingPreviewHeightValue) el.settingPreviewHeightValue.textContent = `${state.previewHeight} px`;
  if (el.previewResizeHandle) {
    el.previewResizeHandle.setAttribute("aria-valuenow", String(state.previewHeight));
    el.previewResizeHandle.setAttribute("aria-valuetext", `${state.previewHeight} pixels`);
  }
}

function normalizePreviewHeight(value) {
  const bounded = Math.max(PREVIEW_HEIGHT_MIN, Math.min(PREVIEW_HEIGHT_MAX, Math.round(value)));
  return PREVIEW_HEIGHT_MIN +
    Math.round((bounded - PREVIEW_HEIGHT_MIN) / PREVIEW_HEIGHT_STEP) * PREVIEW_HEIGHT_STEP;
}

function saveFooterPreference(key, value) {
  const preferences = loadPrefs();
  savePrefs({ ...preferences, [key]: value });
}

function getPortableSettings(source = loadPrefs()) {
  const result = {};
  PORTABLE_SETTING_KEYS.forEach((key) => {
    if (!Object.prototype.hasOwnProperty.call(source || {}, key)) return;
    const value = source[key];
    if (["autoSyncSelection", "multiSelectApply", "autoApplyPreset", "compactFooter", "showPreview", "copyByDefault"].includes(key)) {
      if (typeof value === "boolean") result[key] = value;
    } else if (key === "appearanceTheme" && SETTINGS_THEMES.includes(value)) {
      result.appearanceTheme = value;
    } else if (key === "previewHeight" && Number.isFinite(value)) {
      result.previewHeight = normalizePreviewHeight(value);
    } else if (key === "shortcuts" && value && typeof value === "object" && !Array.isArray(value)) {
      result.shortcuts = { ...DEFAULT_SETTINGS_SHORTCUTS };
      Object.keys(DEFAULT_SETTINGS_SHORTCUTS).forEach((action) => {
        if (typeof value[action] === "string" && value[action].length <= 32) {
          result.shortcuts[action] = value[action];
        }
      });
    } else if (key === "defaultSampleText" && typeof value === "string") {
      result.defaultSampleText = value.slice(0, 160);
    } else if (key === "defaultPresetTags" && Array.isArray(value)) {
      result.defaultPresetTags = value
        .filter((tag) => typeof tag === "string")
        .map((tag) => tag.trim().slice(0, 32))
        .filter(Boolean)
        .slice(0, 20);
    } else if (key === "defaultPresetId" && typeof value === "string") {
      result.defaultPresetId = value.slice(0, 120);
    }
  });
  if (!result.shortcuts) result.shortcuts = { ...DEFAULT_SETTINGS_SHORTCUTS };
  return result;
}

function getSettingsProfiles(source = loadPrefs()) {
  const profiles = source && source.settingsProfiles;
  if (!Array.isArray(profiles)) return [];
  return profiles.slice(0, 20).filter((profile) =>
    profile &&
    typeof profile.id === "string" &&
    typeof profile.name === "string" &&
    profile.name.trim() &&
    profile.settings &&
    typeof profile.settings === "object" &&
    !Array.isArray(profile.settings)
  ).map((profile) => ({
    id: profile.id.slice(0, 80),
    name: profile.name.trim().slice(0, 48),
    settings: getPortableSettings(profile.settings)
  }));
}

function updateApplyButtonLabel() {
  const applyButton = document.getElementById("btn-apply-selected");
  const applyLabel = applyButton && applyButton.querySelector("[data-design-text-token]");
  if (!applyLabel) return;
  const label = state.copyByDefault
    ? "Apply as Copy"
    : state.multiSelectApply ? "Apply to Multi-Select" : "Apply to Selected";
  applyLabel.textContent = label;
  applyButton.setAttribute("aria-label", label);
}

function applyPortableSettings(settings, { save = true } = {}) {
  const cleaned = getPortableSettings(settings || {});
  const current = loadPrefs();
  if (save) savePrefs({ ...current, ...cleaned });
  state.autoSyncSelection = cleaned.autoSyncSelection !== false;
  state.multiSelectApply = cleaned.multiSelectApply === true;
  state.autoApplyPreset = cleaned.autoApplyPreset === true;
  state.compactFooter = cleaned.compactFooter === true;
  state.showPreview = cleaned.showPreview !== false;
  state.appearanceTheme = cleaned.appearanceTheme || "photoshop";
  state.previewHeight = cleaned.previewHeight || PREVIEW_HEIGHT_DEFAULT;
  state.copyByDefault = cleaned.copyByDefault === true;
  applyFooterPreferences();
  applyAppearancePreferences();
  if (el.settingDefaultSample) el.settingDefaultSample.value = cleaned.defaultSampleText || "";
  if (el.settingDefaultTags) el.settingDefaultTags.value = (cleaned.defaultPresetTags || []).join(", ");
  if (el.settingCopyByDefault) el.settingCopyByDefault.checked = state.copyByDefault;
  updateShortcutInputs(cleaned.shortcuts);
  updateApplyButtonLabel();
}

function updateShortcutInputs(shortcuts = getPortableSettings().shortcuts) {
  document.querySelectorAll("[data-shortcut-capture]").forEach((input) => {
    const action = input.dataset.shortcutCapture;
    input.value = shortcuts[action] || "";
    input.placeholder = "Click and press keys";
    delete input.dataset.capturing;
  });
}

function populateSettingsPresetSelect() {
  if (!el.settingDefaultPreset) return;
  const selectedId = loadPrefs().defaultPresetId || "";
  el.settingDefaultPreset.replaceChildren();
  const activeOption = document.createElement("option");
  activeOption.value = "";
  activeOption.textContent = "Use active preset";
  el.settingDefaultPreset.appendChild(activeOption);
  (state.allPresets || []).forEach((preset) => {
    const option = document.createElement("option");
    option.value = preset.id;
    option.textContent = preset.name;
    el.settingDefaultPreset.appendChild(option);
  });
  el.settingDefaultPreset.value = selectedId;
}

function renderSettingsProfiles() {
  if (!el.settingProfileList) return;
  const profiles = getSettingsProfiles();
  el.settingProfileList.replaceChildren();
  if (!profiles.length) {
    const empty = document.createElement("option");
    empty.value = "";
    empty.textContent = "No saved profiles";
    el.settingProfileList.appendChild(empty);
    el.settingProfileList.disabled = true;
  } else {
    el.settingProfileList.disabled = false;
    profiles.forEach((profile) => {
      const option = document.createElement("option");
      option.value = profile.id;
      option.textContent = profile.name;
      el.settingProfileList.appendChild(option);
    });
  }
}

function renderSettingsFontViewer() {
  if (!el.settingsFontList || !el.settingsMissingFontList) return;
  const query = String(el.settingFontSearch ? el.settingFontSearch.value : "").trim().toLowerCase();
  const fonts = (state.deviceFonts || []).filter((font) =>
    `${font.label || ""} ${font.family || ""} ${font.postScript || ""}`.toLowerCase().includes(query)
  );
  el.settingsFontList.replaceChildren();
  if (!fonts.length) {
    const empty = document.createElement("p");
    empty.className = "settings-font-empty";
    empty.textContent = query ? "No installed fonts match this filter." : "No installed fonts are available.";
    el.settingsFontList.appendChild(empty);
  }
  fonts.slice(0, 250).forEach((font) => {
    const row = document.createElement("div");
    row.className = "settings-font-row";
    const label = document.createElement("strong");
    label.textContent = font.label || font.family || "Unknown font";
    const postScript = document.createElement("small");
    postScript.textContent = font.postScript || "";
    row.append(label, postScript);
    el.settingsFontList.appendChild(row);
  });
  const missing = (state.fontCheckResult && state.fontCheckResult.missing) || [];
  el.settingsMissingFontList.replaceChildren();
  if (!missing.length) {
    const empty = document.createElement("p");
    empty.className = "settings-font-empty";
    empty.textContent = state.fontCheckResult && state.fontCheckResult.error
      ? "Font status is unavailable until Photoshop can be reached."
      : "No missing preset fonts detected.";
    el.settingsMissingFontList.appendChild(empty);
  } else {
    missing.forEach((font) => {
      const row = document.createElement("div");
      row.className = "settings-font-row";
      const label = document.createElement("strong");
      label.textContent = font.family || font.postScript || "Unknown font";
      const postScript = document.createElement("small");
      postScript.textContent = font.postScript || "";
      row.append(label, postScript);
      el.settingsMissingFontList.appendChild(row);
    });
  }
  if (el.settingsFontStatus) {
    const error = state.fontCheckResult && state.fontCheckResult.error;
    el.settingsFontStatus.textContent = error
      ? `Font inventory unavailable: ${error}`
      : state.fontCheckDone
        ? `${state.deviceFonts.length} installed font face(s)${fonts.length > 250 ? `; showing 250 of ${fonts.length} matches` : ""}.`
        : hasHost()
          ? "Font inventory has not been checked yet."
          : "Open TeksT in Photoshop and refresh to read the installed font inventory.";
  }
}

function normalizeShortcutEvent(event) {
  const key = event.key;
  if (!key || ["Control", "Shift", "Alt", "Meta"].includes(key)) return "";
  const parts = [];
  if (event.ctrlKey) parts.push("Ctrl");
  if (event.altKey) parts.push("Alt");
  if (event.shiftKey) parts.push("Shift");
  if (event.metaKey) parts.push("Meta");
  const normalizedKey = key.length === 1 ? key.toUpperCase() : key;
  parts.push(normalizedKey);
  return parts.join("+");
}

function parsePresetTags(value) {
  const seen = new Set();
  return String(value || "")
    .split(/[,;\n]/)
    .map((tag) => tag.trim().slice(0, 32))
    .filter((tag) => {
      const key = tag.toLowerCase();
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 20);
}

function saveSettingsShortcut(action, shortcut) {
  const preferences = loadPrefs();
  const settings = getPortableSettings(preferences);
  const conflict = Object.keys(settings.shortcuts).find((key) =>
    key !== action && shortcut && settings.shortcuts[key] === shortcut
  );
  if (conflict) {
    updateShortcutInputs(settings.shortcuts);
    showToast("That shortcut is already assigned to another TeksT action.", "error");
    return;
  }
  settings.shortcuts[action] = shortcut;
  savePrefs({ ...preferences, ...settings });
  updateShortcutInputs(settings.shortcuts);
  showToast(shortcut ? `Shortcut saved: ${shortcut}` : "Shortcut cleared.", "success");
}

function runSettingsShortcut(action) {
  if (action === "focusSearch" && el.presetSearch) {
    el.presetSearch.focus();
  } else if (action === "openSettings") {
    openFooterInfo("settings");
  } else if (action === "sync") {
    refreshPhotoshopStatus();
  } else if (action === "apply") {
    applyToLayers({ createCopy: state.copyByDefault, multi: state.multiSelectApply });
  }
}

function applySettingsProfile() {
  const profile = getSettingsProfiles().find((item) => item.id === (el.settingProfileList && el.settingProfileList.value));
  if (!profile) {
    showToast("Choose a saved settings profile first.", "error");
    return;
  }
  applyPortableSettings(profile.settings);
  renderSettingsProfiles();
  showToast(`Applied "${profile.name}".`, "success");
}

function saveSettingsProfile() {
  const name = String(el.settingProfileName ? el.settingProfileName.value : "").trim();
  if (!name) {
    showToast("Enter a name for this settings profile.", "error");
    return;
  }
  const preferences = loadPrefs();
  const profiles = getSettingsProfiles(preferences);
  const existing = profiles.find((profile) => profile.name.toLowerCase() === name.toLowerCase());
  const profile = {
    id: existing ? existing.id : `profile-${Date.now()}`,
    name: name.slice(0, 48),
    settings: getPortableSettings(preferences)
  };
  const next = existing
    ? profiles.map((item) => item.id === existing.id ? profile : item)
    : [...profiles, profile];
  if (next.length > 20) {
    showToast("A maximum of 20 settings profiles can be saved.", "error");
    return;
  }
  savePrefs({ ...preferences, settingsProfiles: next });
  renderSettingsProfiles();
  if (el.settingProfileList) el.settingProfileList.value = profile.id;
  showToast(`Saved "${profile.name}".`, "success");
}

function deleteSettingsProfile() {
  const preferences = loadPrefs();
  const profiles = getSettingsProfiles(preferences);
  const selectedId = el.settingProfileList && el.settingProfileList.value;
  if (!selectedId || !profiles.some((profile) => profile.id === selectedId)) {
    showToast("Choose a settings profile to delete.", "error");
    return;
  }
  savePrefs({
    ...preferences,
    settingsProfiles: profiles.filter((profile) => profile.id !== selectedId)
  });
  renderSettingsProfiles();
  showToast("Settings profile deleted.", "success");
}

function buildSettingsBackup() {
  return {
    format: "tekst-settings",
    version: SETTINGS_BACKUP_VERSION,
    settings: getPortableSettings(),
    profiles: getSettingsProfiles()
  };
}

function validatePortableSettings(settings) {
  const booleanKeys = ["autoSyncSelection", "multiSelectApply", "autoApplyPreset", "compactFooter", "showPreview", "copyByDefault"];
  booleanKeys.forEach((key) => {
    if (Object.prototype.hasOwnProperty.call(settings, key) && typeof settings[key] !== "boolean") {
      throw new Error(`The settings backup contains an invalid "${key}" value.`);
    }
  });
  if (settings.appearanceTheme !== undefined && !SETTINGS_THEMES.includes(settings.appearanceTheme)) {
    throw new Error("The settings backup contains an invalid appearance theme.");
  }
  if (settings.previewHeight !== undefined &&
    (!Number.isInteger(settings.previewHeight) || settings.previewHeight < PREVIEW_HEIGHT_MIN ||
      settings.previewHeight > PREVIEW_HEIGHT_MAX ||
      (settings.previewHeight - PREVIEW_HEIGHT_MIN) % PREVIEW_HEIGHT_STEP !== 0)) {
    throw new Error("The settings backup contains an invalid preview height.");
  }
  if (settings.defaultSampleText !== undefined &&
    (typeof settings.defaultSampleText !== "string" || settings.defaultSampleText.length > 160)) {
    throw new Error("The settings backup has invalid default preview text.");
  }
  if (settings.defaultPresetTags !== undefined &&
    (!Array.isArray(settings.defaultPresetTags) || settings.defaultPresetTags.length > 20 ||
      settings.defaultPresetTags.some((tag) => typeof tag !== "string" || tag.length > 32))) {
    throw new Error("The settings backup has invalid preset tags.");
  }
  if (settings.defaultPresetId !== undefined &&
    (typeof settings.defaultPresetId !== "string" || settings.defaultPresetId.length > 120)) {
    throw new Error("The settings backup has an invalid default preset.");
  }
  if (settings.shortcuts !== undefined) {
    if (!settings.shortcuts || typeof settings.shortcuts !== "object" || Array.isArray(settings.shortcuts)) {
      throw new Error("The settings backup has invalid keyboard shortcuts.");
    }
    Object.keys(DEFAULT_SETTINGS_SHORTCUTS).forEach((action) => {
      const shortcut = settings.shortcuts[action];
      if (shortcut !== undefined && (typeof shortcut !== "string" || shortcut.length > 32)) {
        throw new Error("The settings backup has an invalid keyboard shortcut.");
      }
    });
  }
}

async function exportSettingsBackup() {
  try {
    const payload = JSON.stringify(buildSettingsBackup(), null, 2);
    if (getPresetShareByteSize(payload) > SETTINGS_BACKUP_MAX_BYTES) {
      throw new Error("Settings backup exceeds the 1 MB limit.");
    }
    if (hasHost()) {
      const saved = await savePresetFileOnHost(payload, "TeksT-Settings.json");
      if (!saved || !saved.saved) return;
      showToast(`Settings exported to "${saved.name}".`, "success");
      return;
    }
    const blob = new Blob([payload], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "TeksT-Settings.json";
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast("Settings backup downloaded.", "success");
  } catch (error) {
    showToast(error && error.message ? error.message : "Could not export settings.", "error");
  }
}

function importSettingsBackup(raw) {
  if (typeof raw !== "string" || getPresetShareByteSize(raw) > SETTINGS_BACKUP_MAX_BYTES) {
    throw new Error("Settings backup must be smaller than 1 MB.");
  }
  let backup;
  try {
    backup = JSON.parse(raw);
  } catch (_) {
    throw new Error("The selected file is not valid JSON.");
  }
  if (!backup || backup.format !== "tekst-settings" || backup.version !== SETTINGS_BACKUP_VERSION) {
    throw new Error("This is not a supported TeksT settings backup.");
  }
  if (!backup.settings || typeof backup.settings !== "object" || Array.isArray(backup.settings)) {
    throw new Error("The settings backup is missing its settings object.");
  }
  validatePortableSettings(backup.settings);
  if (backup.profiles !== undefined && !Array.isArray(backup.profiles)) {
    throw new Error("The settings backup has an invalid profiles list.");
  }
  if ((backup.profiles || []).length > 20) {
    throw new Error("Settings backups can contain at most 20 profiles.");
  }
  const profileIds = new Set();
  const profileNames = new Set();
  const profiles = (backup.profiles || []).map((profile) => {
    if (!profile || typeof profile.name !== "string" || !profile.name.trim() ||
      typeof profile.id !== "string" || !profile.settings || typeof profile.settings !== "object" ||
      Array.isArray(profile.settings)) {
      throw new Error("The settings backup contains an invalid profile.");
    }
    validatePortableSettings(profile.settings);
    const id = profile.id.slice(0, 80);
    const name = profile.name.trim().slice(0, 48);
    if (profileIds.has(id) || profileNames.has(name.toLowerCase())) {
      throw new Error("Settings profile names and IDs must be unique.");
    }
    profileIds.add(id);
    profileNames.add(name.toLowerCase());
    return {
      id,
      name,
      settings: getPortableSettings(profile.settings)
    };
  });
  const cleaned = getPortableSettings(backup.settings);
  const preferences = loadPrefs();
  savePrefs({ ...preferences, ...cleaned, settingsProfiles: profiles });
  applyPortableSettings(cleaned, { save: false });
  renderSettingsProfiles();
  populateSettingsPresetSelect();
  showToast("Settings imported successfully.", "success");
}

function readSettingsFile(file) {
  return new Promise((resolve, reject) => {
    if (!file || file.size > SETTINGS_BACKUP_MAX_BYTES) {
      reject(new Error("Settings backup must be smaller than 1 MB."));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Could not read the selected settings file."));
    reader.readAsText(file);
  });
}

async function importSettingsFromFile() {
  try {
    if (hasHost()) {
      const picked = await openPresetFileFromHost();
      if (!picked) return;
      importSettingsBackup(picked.raw);
      return;
    }
    if (el.settingsImportFile) el.settingsImportFile.click();
  } catch (error) {
    showToast(error && error.message ? error.message : "Could not import settings.", "error");
  }
}

function setFooterMode(mode, value) {
  if (mode === "autoSyncSelection") {
    state.autoSyncSelection = value;
    if (!value && state.statusRefreshTimer) {
      clearTimeout(state.statusRefreshTimer);
      state.statusRefreshTimer = null;
    }
    if (value) refreshPhotoshopStatus();
  } else if (mode === "multiSelectApply") {
    state.multiSelectApply = value;
  } else if (mode === "autoApplyPreset") {
    state.autoApplyPreset = value;
  }
  saveFooterPreference(mode, value);
  updateFooterModes();
}

function openFooterInfo(view) {
  if (!el.footerInfoModal) return;
  const isSettings = view === "settings";
  state.footerInfoReturnFocus = isSettings ? el.footerSettings : el.footerHelp;
  if (el.footerInfoTitle) el.footerInfoTitle.textContent = isSettings ? "TeksT Settings" : "TeksT Help";
  if (el.footerHelpContent) el.footerHelpContent.classList.toggle("hidden", isSettings);
  if (el.footerSettingsContent) el.footerSettingsContent.classList.toggle("hidden", !isSettings);
  if (el.footerSettingsSearchWrap) el.footerSettingsSearchWrap.classList.toggle("hidden", !isSettings);
  if (isSettings) {
    applyPortableSettings(getPortableSettings());
    populateSettingsPresetSelect();
    renderSettingsProfiles();
    renderSettingsFontViewer();
    if (el.footerSettingsSearch) el.footerSettingsSearch.value = "";
    const savedTab = loadPrefs().lastSettingsTab;
    setFooterSettingsTab(["shortcuts", "appearance", "fonts", "ai"].includes(savedTab) ? savedTab : "shortcuts");
  }
  el.footerInfoModal.classList.remove("hidden");
  if (el.footerInfoClose) el.footerInfoClose.focus();
}

function filterFooterSettings() {
  const activePanel = document.querySelector(`[data-footer-settings-panel="${state.footerSettingsTab}"]`);
  if (!activePanel) return;
  const query = String(el.footerSettingsSearch ? el.footerSettingsSearch.value : "").trim().toLowerCase();
  let visibleCount = 0;
  activePanel.querySelectorAll("[data-footer-setting]").forEach((row) => {
    const matches = !query || row.textContent.toLowerCase().includes(query);
    row.classList.toggle("hidden", !matches);
    if (matches) visibleCount += 1;
  });
  const empty = document.getElementById("footer-settings-empty");
  if (empty) empty.classList.toggle("hidden", !query || visibleCount > 0);
}

function setFooterSettingsTab(tab) {
  if (!document.querySelector(`[data-footer-settings-panel="${tab}"]`)) return;
  state.footerSettingsTab = tab;
  saveFooterPreference("lastSettingsTab", tab);
  if (el.footerSettingsSearchWrap) {
    el.footerSettingsSearchWrap.classList.toggle("hidden", tab === "fonts" || tab === "ai");
  }
  document.querySelectorAll("[data-footer-settings-tab]").forEach((button) => {
    const active = button.dataset.footerSettingsTab === tab;
    button.classList.toggle("settings-tab--active", active);
    button.setAttribute("aria-selected", active ? "true" : "false");
  });
  document.querySelectorAll("[data-footer-settings-panel]").forEach((panel) => {
    panel.classList.toggle("hidden", panel.dataset.footerSettingsPanel !== tab);
  });
  filterFooterSettings();
  if (tab === "fonts") {
    FontFinderUI.initFontFinderUI();
    FontFinderUI.loadFontFinder();
  }
}

function initAiStyleGenerator() {
  AiPromptUI.initAiPromptBuilder();
}

function closeFooterInfo() {
  if (!el.footerInfoModal || el.footerInfoModal.classList.contains("hidden")) return;
  el.footerInfoModal.classList.add("hidden");
  const returnFocus = state.footerInfoReturnFocus;
  state.footerInfoReturnFocus = null;
  if (returnFocus && typeof returnFocus.focus === "function") returnFocus.focus();
}

function getMenuFolder() {
  if (!state.menuFolderId) return null;
  return getFolderList().find((folder) => folder.id === state.menuFolderId) || null;
}

function openFolderModal() {
  if (!el.folderModal) return;
  if (state.viewMode !== "library") setViewMode("library");
  el.folderModal.classList.remove("hidden");
  if (el.folderNameInput) el.folderNameInput.value = "";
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
    const preferences = loadPrefs();
    const base = state.allPresets.find((preset) => preset.id === preferences.defaultPresetId)
      || state.activeConfig
      || state.allPresets[0];
    if (!base) {
      showToast("No preset available to duplicate.", "error");
      return;
    }
    const config = __clone(base);
    if (preferences.defaultSampleText) config.sampleText = preferences.defaultSampleText;
    if (Array.isArray(preferences.defaultPresetTags) && preferences.defaultPresetTags.length) {
      config.tags = preferences.defaultPresetTags.slice();
    }
    const created = saveNewPreset(`${base.name} Copy`, folder.id, config);
    clearThumbCache();
    state.allPresets = getAllPresets(state.builtInPresets);
    state.libraryDirty = true;
    state.openFolders.add(folder.id);
    selectPreset(created, { rerender: false });
    state.editorMode = "add";
    setViewMode("editor");
    showToast(`Preset added to "${folder.label}".`, "success");
    // A new preset starts as "<base> Copy": put the caret in the name field so
    // it can be renamed right away instead of hunting for the input.
    setTimeout(() => {
      try {
        if (el.editName) {
          el.editName.focus();
          el.editName.select();
        }
      } catch (_) {}
    }, 80);
  } catch (err) {
    showToast(err.message || "Could not add preset.", "error");
  }
}

function readPresetShareFile() {
  if (hasHost()) {
    return openPresetFileFromHost().then((picked) => {
      if (!picked) return null;
      if (getPresetShareByteSize(picked.raw) > MAX_PRESET_SHARE_BYTES) {
        throw new Error("Preset file exceeds the 5 MB import limit.");
      }
      return picked;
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
    const builtInFolder = FOLDER_DEFS.find((folder) => folderContainsCategory(folder, id));
    if (builtInFolder) {
      state.hiddenFolders.delete(builtInFolder.id);
      continue;
    }
    if (!known.has(id)) {
      known.add(id);
      additions.push({ id, label: id, isCustom: true });
    }
    if (state.hiddenFolders.has(id) && FOLDER_DEFS.some((folder) => folder.id === id)) {
      state.hiddenFolders.delete(id);
    }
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
    // Re-check font availability immediately after import so newly imported
    // presets are included in the Font Manager and missing faces are reported.
    state.fontDependencies = collectFontDependencies(state.allPresets);
    if (state.installedFonts && state.installedFonts.size) {
      const snapshot = Array.from(state.installedFonts).map((name) => ({
        family: name,
        name,
        postScriptName: name
      }));
      state.fontCheckResult = checkFontDependencies(state.fontDependencies, snapshot);
      state.fontCheckDone = true;
      const missingSet = new Set(
        (state.fontCheckResult.missing || []).map((dep) =>
          `${String(dep.family || "").toLowerCase()}|${String(dep.postScript || "").toLowerCase()}`
        )
      );
      for (const dep of state.fontDependencies) {
        dep.missing = missingSet.has(
          `${String(dep.family || "").toLowerCase()}|${String(dep.postScript || "").toLowerCase()}`
        );
      }
    }
    renderPresetFolders();
    const importedCount = changes.length;
    const skippedCount = pending.skippedCount;
    const missingCount = (state.fontCheckResult && state.fontCheckResult.missing)
      ? state.fontCheckResult.missing.length
      : 0;
    closePresetSharingModal();
    showToast(
      `Imported ${importedCount} preset(s)${skippedCount ? `; skipped ${skippedCount}` : ""}${missingCount ? `; ${missingCount} font(s) missing` : ""}.`,
      missingCount ? "info" : "success"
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
    if (hasHost()) {
      const saved = await savePresetFileOnHost(payload, suggestedName);
      if (!saved || !saved.saved) return;
      showToast(`Exported ${presets.length} preset(s) to "${saved.name}".`, "success");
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
  const items = state.allPresets.filter((preset) => folderContainsCategory(folder, preset.category));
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

function setupPreviewResize() {
  const handle = el.previewResizeHandle;
  if (!handle) return;

  let dragStartY = 0;
  let dragStartHeight = 0;
  let dragging = false;

  const updateHeight = (value) => {
    state.previewHeight = normalizePreviewHeight(value);
    applyAppearancePreferences();
    schedulePreviewRefresh();
  };
  const stopDragging = () => {
    if (!dragging) return;
    dragging = false;
    document.removeEventListener("mousemove", onMouseMove);
    document.removeEventListener("mouseup", stopDragging);
    saveFooterPreference("previewHeight", state.previewHeight);
  };
  const onMouseMove = (event) => {
    if (!dragging) return;
    updateHeight(dragStartHeight + event.clientY - dragStartY);
  };

  handle.addEventListener("mousedown", (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    dragging = true;
    dragStartY = event.clientY;
    dragStartHeight = state.previewHeight;
    document.addEventListener("mousemove", onMouseMove);
    document.addEventListener("mouseup", stopDragging);
  });
  handle.addEventListener("keydown", (event) => {
    let adjustment = 0;
    if (event.key === "ArrowDown" || event.key === "ArrowRight") adjustment = PREVIEW_HEIGHT_STEP;
    else if (event.key === "ArrowUp" || event.key === "ArrowLeft") adjustment = -PREVIEW_HEIGHT_STEP;
    else if (event.key === "PageDown") adjustment = PREVIEW_HEIGHT_STEP * 3;
    else if (event.key === "PageUp") adjustment = -PREVIEW_HEIGHT_STEP * 3;
    else if (event.key === "Home") adjustment = PREVIEW_HEIGHT_MIN - state.previewHeight;
    else if (event.key === "End") adjustment = PREVIEW_HEIGHT_MAX - state.previewHeight;
    else return;
    event.preventDefault();
    updateHeight(state.previewHeight + adjustment);
    saveFooterPreference("previewHeight", state.previewHeight);
  });
}

function bindEvents() {
  setupPreviewResize();
  document.addEventListener("contextmenu", (e) => {
    const target = e.target;
    const folderHeader =
      target &&
      typeof target.closest === "function" &&
      target.closest("#preset-folders [data-folder-id] > [role='button']");
    if (!folderHeader) e.preventDefault();
  });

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
      document.querySelectorAll("[data-subtab]").forEach((b) => {
        const selected = b === btn;
        b.classList.toggle("is-active", selected);
        b.setAttribute("aria-selected", selected ? "true" : "false");
        b.setAttribute("tabindex", selected ? "0" : "-1");
      });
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

  const clearSearchBtn = document.getElementById("btn-clear-search");
  if (clearSearchBtn) {
    clearSearchBtn.addEventListener("click", () => {
      if (!el.presetSearch) return;
      el.presetSearch.value = "";
      el.presetSearch.dispatchEvent(new Event("input", { bubbles: true }));
      el.presetSearch.focus();
    });
  }

  el.editName.addEventListener("input", (e) => {
    state.activeConfig.name = e.target.value;
    updateEditorHeader();
  });

  // Style sections open one at a time-ish: each header toggles its own body,
  // so the form stays short instead of showing every control at once.
  for (const head of document.querySelectorAll("[data-section-toggle]")) {
    head.addEventListener("click", () => {
      const section = head.closest(".preset-section");
      if (!section) return;
      const open = !section.classList.contains("is-open");
      section.classList.toggle("is-open", open);
      head.setAttribute("aria-expanded", open ? "true" : "false");
      const caret = head.querySelector("[data-section-caret]");
      if (caret) caret.textContent = open ? "\u25be" : "\u25b8";
      updatePresetSectionSummaries();
      invalidatePanelScroll();
    });
  }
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
  if (el.editTags) {
    el.editTags.addEventListener("input", (event) => {
      state.activeConfig.tags = parsePresetTags(event.target.value);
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

  if (el.btnImportPresets) {
    el.btnImportPresets.addEventListener("click", () => importPresetFile(null));
  }
  if (el.btnExportAllPresets) {
    el.btnExportAllPresets.addEventListener("click", exportAllPresets);
  }

  if (el.footerHelp) el.footerHelp.addEventListener("click", () => openFooterInfo("help"));
  if (el.footerSettings) el.footerSettings.addEventListener("click", () => openFooterInfo("settings"));
  if (el.footerInfoClose) el.footerInfoClose.addEventListener("click", closeFooterInfo);
  if (el.footerInfoModal) {
    el.footerInfoModal.addEventListener("click", (event) => {
      if (event.target && event.target.dataset && event.target.dataset.footerInfoDismiss) {
        closeFooterInfo();
      }
    });
  }
  if (el.footerSettingsContent) {
    el.footerSettingsContent.addEventListener("click", (event) => {
      const tab = event.target && event.target.closest
        ? event.target.closest("[data-footer-settings-tab]")
        : null;
      if (tab) {
        setFooterSettingsTab(tab.dataset.footerSettingsTab);
        return;
      }
      const themeChoice = event.target && event.target.closest
        ? event.target.closest("[data-setting-theme]")
        : null;
      if (themeChoice && SETTINGS_THEMES.includes(themeChoice.dataset.settingTheme)) {
        state.appearanceTheme = themeChoice.dataset.settingTheme;
        saveFooterPreference("appearanceTheme", state.appearanceTheme);
        applyAppearancePreferences();
      }
    });
    el.footerSettingsContent.addEventListener("keydown", (event) => {
      const current = event.target && event.target.closest
        ? event.target.closest("[data-footer-settings-tab]")
        : null;
      if (!current || (event.key !== "ArrowLeft" && event.key !== "ArrowRight" && event.key !== "Home" && event.key !== "End")) return;
      const tabs = Array.from(el.footerSettingsContent.querySelectorAll("[data-footer-settings-tab]"));
      const index = tabs.indexOf(current);
      const nextIndex = event.key === "Home" ? 0
        : event.key === "End" ? tabs.length - 1
          : (index + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
      event.preventDefault();
      tabs[nextIndex].focus();
      setFooterSettingsTab(tabs[nextIndex].dataset.footerSettingsTab);
    });
  }
  if (el.footerSettingsSearch) {
    el.footerSettingsSearch.addEventListener("input", filterFooterSettings);
  }
  if (el.settingAutoSync) {
    el.settingAutoSync.addEventListener("change", () => {
      setFooterMode("autoSyncSelection", el.settingAutoSync.checked);
    });
  }
  if (el.settingMultiSelect) {
    el.settingMultiSelect.addEventListener("change", () => {
      setFooterMode("multiSelectApply", el.settingMultiSelect.checked);
    });
  }
  if (el.settingAutoApply) {
    el.settingAutoApply.addEventListener("change", () => {
      setFooterMode("autoApplyPreset", el.settingAutoApply.checked);
    });
  }
  if (el.settingFooterCompact) {
    el.settingFooterCompact.addEventListener("change", () => {
      state.compactFooter = el.settingFooterCompact.checked;
      saveFooterPreference("compactFooter", state.compactFooter);
      applyFooterPreferences();
    });
  }
  if (el.settingPreviewVisible) {
    el.settingPreviewVisible.addEventListener("change", () => {
      state.showPreview = el.settingPreviewVisible.checked;
      saveFooterPreference("showPreview", state.showPreview);
      applyFooterPreferences();
    });
  }
  if (el.settingPreviewHeight) {
    el.settingPreviewHeight.addEventListener("input", () => {
      const value = Number(el.settingPreviewHeight.value);
      state.previewHeight = normalizePreviewHeight(value);
      saveFooterPreference("previewHeight", state.previewHeight);
      applyAppearancePreferences();
      schedulePreviewRefresh();
    });
  }
  if (el.settingDefaultSample) {
    el.settingDefaultSample.addEventListener("input", () => {
      saveFooterPreference("defaultSampleText", el.settingDefaultSample.value.slice(0, 160));
    });
  }
  if (el.settingDefaultTags) {
    el.settingDefaultTags.addEventListener("change", () => {
      saveFooterPreference("defaultPresetTags", parsePresetTags(el.settingDefaultTags.value));
      el.settingDefaultTags.value = parsePresetTags(el.settingDefaultTags.value).join(", ");
    });
  }
  if (el.settingDefaultPreset) {
    el.settingDefaultPreset.addEventListener("change", () => {
      saveFooterPreference("defaultPresetId", el.settingDefaultPreset.value);
    });
  }
  if (el.settingCopyByDefault) {
    el.settingCopyByDefault.addEventListener("change", () => {
      state.copyByDefault = el.settingCopyByDefault.checked;
      saveFooterPreference("copyByDefault", state.copyByDefault);
      updateApplyButtonLabel();
    });
  }
  const profileSave = document.getElementById("btn-settings-profile-save");
  const profileApply = document.getElementById("btn-settings-profile-apply");
  const profileDelete = document.getElementById("btn-settings-profile-delete");
  const settingsExport = document.getElementById("btn-settings-export");
  const settingsImport = document.getElementById("btn-settings-import");
  const settingsFontRefresh = document.getElementById("btn-settings-font-refresh");
  if (profileSave) profileSave.addEventListener("click", saveSettingsProfile);
  if (profileApply) profileApply.addEventListener("click", applySettingsProfile);
  if (profileDelete) profileDelete.addEventListener("click", deleteSettingsProfile);
  if (settingsExport) settingsExport.addEventListener("click", exportSettingsBackup);
  if (settingsImport) settingsImport.addEventListener("click", importSettingsFromFile);
  if (el.settingsImportFile) {
    el.settingsImportFile.addEventListener("change", async () => {
      const file = el.settingsImportFile.files && el.settingsImportFile.files[0];
      if (!file) return;
      try {
        importSettingsBackup(await readSettingsFile(file));
      } catch (error) {
        showToast(error && error.message ? error.message : "Could not import settings.", "error");
      } finally {
        el.settingsImportFile.value = "";
      }
    });
  }
  if (el.settingFontSearch) {
    el.settingFontSearch.addEventListener("input", renderSettingsFontViewer);
  }
  if (settingsFontRefresh) settingsFontRefresh.addEventListener("click", runFontCheckAgain);
  document.querySelectorAll("[data-shortcut-capture]").forEach((input) => {
    input.addEventListener("focus", () => {
      input.dataset.capturing = "true";
      input.placeholder = "Press a shortcut (Esc to cancel)";
    });
    input.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        updateShortcutInputs();
        input.blur();
        return;
      }
      if (event.key === "Backspace" || event.key === "Delete") {
        event.preventDefault();
        saveSettingsShortcut(input.dataset.shortcutCapture, "");
        input.blur();
        return;
      }
      const shortcut = normalizeShortcutEvent(event);
      if (!shortcut || !event.ctrlKey && !event.altKey && !event.metaKey) return;
      event.preventDefault();
      saveSettingsShortcut(input.dataset.shortcutCapture, shortcut);
      input.blur();
    });
  });
  document.addEventListener("keydown", (event) => {
    if (event.defaultPrevented || event.target && event.target.dataset && event.target.dataset.shortcutCapture) return;
    if (event.target && event.target.closest && event.target.closest("input, textarea, select, [contenteditable='true']")) return;
    const shortcut = normalizeShortcutEvent(event);
    if (!shortcut) return;
    const configured = getPortableSettings().shortcuts;
    const action = Object.keys(configured).find((key) => configured[key] && configured[key] === shortcut);
    if (!action) return;
    event.preventDefault();
    runSettingsShortcut(action);
  });
  if (el.modeAutoSync) {
    el.modeAutoSync.addEventListener("click", () => {
      setFooterMode("autoSyncSelection", !state.autoSyncSelection);
    });
  }
  if (el.modeAutoApply) {
    el.modeAutoApply.addEventListener("click", () => {
      setFooterMode("autoApplyPreset", !state.autoApplyPreset);
    });
  }

  if (el.footerMenuToggle && el.footerMenu) {
    el.footerMenuToggle.addEventListener("click", () => {
      if (el.footerMenu.classList.contains("hidden")) {
        openFooterMenu();
        const firstItem = el.footerMenu.querySelector('[role="menuitem"]');
        if (firstItem) firstItem.focus();
      } else {
        closeFooterMenu();
      }
    });
    el.footerMenuToggle.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowDown") return;
      event.preventDefault();
      openFooterMenu();
      const firstItem = el.footerMenu.querySelector('[role="menuitem"]');
      if (firstItem) firstItem.focus();
    });
    el.footerMenu.addEventListener("click", (event) => {
      const item = event.target && event.target.closest
        ? event.target.closest("[data-footer-action]")
        : null;
      if (!item || !el.footerMenu.contains(item)) return;
      const action = item.dataset.footerAction;
      closeFooterMenu();
      if (action === "add-folder") openFolderModal();
      else if (action === "import-presets" && el.btnImportPresets) el.btnImportPresets.click();
      else if (action === "export-all" && el.btnExportAllPresets) el.btnExportAllPresets.click();
    });
    el.footerMenu.addEventListener("keydown", (event) => {
      const items = Array.from(el.footerMenu.querySelectorAll('[role="menuitem"]'));
      const current = items.indexOf(document.activeElement);
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeFooterMenu();
        el.footerMenuToggle.focus();
        return;
      }
      if (event.key === "Enter" || event.key === " ") {
        const item = event.target && event.target.closest
          ? event.target.closest('[role="menuitem"]')
          : null;
        if (item) {
          event.preventDefault();
          item.click();
        }
        return;
      }
      let next = current;
      if (event.key === "ArrowDown") next = (current + 1) % items.length;
      else if (event.key === "ArrowUp") next = (current - 1 + items.length) % items.length;
      else if (event.key === "Home") next = 0;
      else if (event.key === "End") next = items.length - 1;
      else return;
      event.preventDefault();
      if (items[next]) items[next].focus();
    });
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
    el.folderMenu.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      let node = e.target;
      while (node && node !== el.folderMenu) {
        if (node.dataset && node.dataset.folderAction) {
          e.preventDefault();
          node.click();
          return;
        }
        node = node.parentNode;
      }
    });
  }

  document.addEventListener("click", (e) => {
    if (el.folderMenu && !el.folderMenu.classList.contains("hidden")) {
      let node = e.target;
      while (node) {
        if (node === el.folderMenu) break;
        node = node.parentNode;
      }
      if (!node) closeFolderMenu();
    }
    if (el.footerMenu && !el.footerMenu.classList.contains("hidden")) {
      const anchor = el.footerMenu.parentNode;
      if (anchor && !anchor.contains(e.target)) closeFooterMenu();
    }
  });

  // Icon buttons are div[role=button] (UXP drops child content inside native
  // buttons), so they need the keyboard activation a real button gives.
  document.addEventListener("keydown", (e) => {
    const target = e.target;
    if (!target || !target.classList || !target.classList.contains("uxp-btn")) return;
    if (target.getAttribute("aria-disabled") === "true") return;
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    target.click();
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closeFolderMenu();
      closeFooterMenu();
      closeFooterInfo();
      closeFolderModal();
      closePresetSharingModal();
      closeAllUxpSelects();
    }
  });

  function saveActivePreset() {
    const wasNew = state.editorMode === "add";
    try {
      const updated = updateExistingPreset(state.activeConfig);
      clearThumbCache();
      state.allPresets = getAllPresets(state.builtInPresets);
      state.libraryDirty = true;
      state.openFolders.add(updated.category);
      selectPreset(updated, { rerender: false, syncControls: false });
      if (wasNew) {
        state.editorMode = "edit";
        updateEditorHeader();
        setViewMode("library");
        showToast(`Created "${updated.name}".`, "success");
      } else {
        showToast(`Saved changes to "${updated.name}".`, "success");
      }
    } catch (err) {
      showToast(err.message, "error");
    }
  }

  document.getElementById("btn-save-preset").addEventListener("click", saveActivePreset);
  const saveBottom = document.getElementById("btn-save-preset-bottom");
  if (saveBottom) saveBottom.addEventListener("click", saveActivePreset);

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
    if (!hasHost()) return showToast("Photoshop bridge is unavailable.", "error");
    try {
      const res = await copyStyleFromHost(__clone(state.activeConfig));
      if (!res || (!res.parsed && res.characterStyleCount === 0)) {
        return showToast("The selected layer has no readable character style or Layer Effects.", "info");
      }
      state.activeConfig = res.config;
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
    state.activeConfig.warp = { style: "none", mode: "native", bend: 0, horizontalDistortion: 0, verticalDistortion: 0, direction: "horizontal", mesh: null };
    syncControlsFromConfig("warp");
    syncUxpSelectLabels();
    schedulePreviewRefresh();
  });
  if (el.warpMeshStage) {
    try {
      initWarpMeshEditor({
        stage: el.warpMeshStage,
        getWarp: () => (state.activeConfig && state.activeConfig.warp) || null,
        setMesh: (mesh) => {
          if (state.activeConfig && state.activeConfig.warp) state.activeConfig.warp.mesh = mesh;
        },
        onChange: schedulePreviewRefresh
      });
    } catch (err) {
      console.warn("TeksT: could not initialize the custom warp mesh editor:", err);
    }
  }
  if (el.btnResetMesh) {
    el.btnResetMesh.addEventListener("click", () => {
      state.activeConfig.warp.mesh = warpMeshRecord(createDefaultWarpMesh());
      syncControlsFromConfig("warp");
      schedulePreviewRefresh();
    });
  }
  document.getElementById("btn-apply-warp").addEventListener("click", async () => {
    if (!hasHost()) return showToast("Photoshop bridge is unavailable.", "error");
    try {
      const result = await applyWarpOnHost(state.activeConfig.warp);
      if (result && result.mesh === false) {
        showToast(
          "Warp applied, but Photoshop did not keep the custom mesh and a fallback transform was used. The result may differ from the preview.",
          "error"
        );
      } else {
        showToast("Warp applied non-destructively.", "success");
      }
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
    renderFontPickerList();
    invalidatePanelScroll();
  });
  el.fontSearchInput.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setFontPickerActive(state.fontPickerActive + 1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setFontPickerActive(state.fontPickerActive - 1);
    } else if (e.key === "Enter") {
      e.preventDefault();
      chooseFontFromPickerList(state.fontPickerActive >= 0 ? state.fontPickerActive : 0);
    } else if (e.key === "Escape") {
      e.preventDefault();
      closeFontPicker();
      if (el.fontPickerTrigger) el.fontPickerTrigger.focus();
    }
  });
  el.fontPickerTrigger.addEventListener("click", () => {
    if (state.fontPickerOpen) closeFontPicker();
    else openFontPicker();
  });
  el.fontPickerTrigger.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " " || e.key === "ArrowDown") {
      e.preventDefault();
      openFontPicker();
    } else if (e.key === "Escape") {
      closeFontPicker();
    }
  });
  el.fontPickerList.addEventListener("click", (e) => {
    const option = e.target && e.target.closest ? e.target.closest(".font-picker-option") : null;
    if (!option) return;
    const options = Array.prototype.slice.call(
      el.fontPickerList.querySelectorAll(".font-picker-option")
    );
    chooseFontFromPickerList(options.indexOf(option));
  });
  document.addEventListener("click", (event) => {
    if (!state.fontPickerOpen) return;
    const target = event.target;
    const inside =
      el.fontPicker &&
      (el.fontPicker === target || (target && target.closest && target.closest("#font-picker")));
    if (!inside) closeFontPicker();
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
      const picked = await pickFontFileFromHost();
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
    applyToLayers({ createCopy: state.copyByDefault, multi: state.multiSelectApply })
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
        const result = await downloadFontFromHost(pending[i], {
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
        // The host keeps the verified font bytes; the UI only tracks metadata.
        state.fontDownloads.set(fontDownloadKey(pending[i]), {
          size: result.size,
          checksum: result.checksum,
          license: result.license || pending[i].license,
          licenseFile: result.licenseFile || pending[i].licenseFile,
          sourceUrl: result.sourceUrl || pending[i].sourceUrl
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
        checksum: download && download.checksum,
        ...(download && download.license ? { license: download.license } : {}),
        ...(download && download.licenseFile ? { licenseFile: download.licenseFile } : {}),
        ...(download && download.sourceUrl ? { sourceUrl: download.sourceUrl } : {})
      };
    });
  if (!deps.length) {
    showToast("Download at least one missing font before exporting a package.", "error");
    return;
  }
  showToast("Exporting font package...");
  try {
    const res = await exportFontPackageOnHost(deps);
    if (res && res.cancelled) return;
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
  // Re-read installed fonts from Photoshop. Refresh can fail on some Photoshop
  // builds, so fall back to reading the current font list instead of aborting.
  let inventory;
  try {
    inventory = await getFontInventoryFromHost(true);
  } catch (err) {
    inventory = { error: err && err.message ? err.message : "Photoshop bridge unavailable." };
  }
  if (inventory.error) {
    try {
      inventory = await getFontInventoryFromHost(false);
    } catch (err) {
      inventory = { error: err && err.message ? err.message : "Photoshop bridge unavailable." };
    }
  }
  if (inventory.error) {
    state.deviceFonts = [];
    state.installedFonts = new Set();
    state.fontCheckResult = {
      dependencies: state.fontDependencies,
      installed: [],
      missing: [],
      allInstalled: false,
      error: inventory.error
    };
    state.fontCheckDone = true;
    updateFontStartupStatus();
    renderSettingsFontViewer();
    showToast("Could not read Photoshop's installed fonts: " + inventory.error, "error");
    return;
  }
  state.installedFonts = new Set(inventory.installedFonts || []);
  state.deviceFonts = inventory.deviceFonts || [];
  state.fontOptionsKey = null;
  refreshFontPanel();
  const snapshot = inventory.fontSnapshot;
  const snap = (snapshot && snapshot.length) ? snapshot : Array.from(state.installedFonts).map((f) => ({ family: f, postScriptName: f }));
  const result = checkFontDependencies(state.fontDependencies, snap);
  state.fontCheckResult = result;
  state.fontCheckDone = true;
  updateFontStartupStatus();
  renderSettingsFontViewer();
  const stillMissing = result.missing || [];
  if (result.allInstalled) {
    FontUI.showCheckState(true, result.installed, []);
    showToast("All required fonts are installed!", "success");
  } else {
    FontUI.showCheckState(false, result.installed, stillMissing);
    showToast(stillMissing.length + " font(s) still missing. If you just installed them, restart Photoshop and check again.", "info");
  }
}

// Run the heavy Photoshop font inventory after the UI is usable so it does not
// block panel startup / Photoshop launch. Missing fonts are still reported.
async function runStartupFontCheck() {
  let inventory;
  try {
    inventory = await getFontInventoryFromHost();
  } catch (err) {
    inventory = { error: err && err.message ? err.message : "Photoshop bridge unavailable." };
  }
  if (inventory.error) {
    state.deviceFonts = [];
    state.installedFonts = new Set();
    state.fontCheckResult = {
      dependencies: state.fontDependencies,
      installed: [],
      missing: [],
      allInstalled: false,
      error: inventory.error
    };
    state.fontCheckDone = true;
    updateFontStartupStatus();
    renderSettingsFontViewer();
    return;
  }
  state.installedFonts = new Set(inventory.installedFonts || []);
  state.deviceFonts = inventory.deviceFonts || [];
  state.fontOptionsKey = null;
  const snapshot = inventory.fontSnapshot;
  const snap = (snapshot && snapshot.length)
    ? snapshot
    : Array.from(state.installedFonts).map((f) => ({ family: f, postScriptName: f }));
  state.fontDependencies = collectFontDependencies(state.allPresets);
  state.fontCheckResult = checkFontDependencies(state.fontDependencies, snap);
  state.fontCheckDone = true;
  updateFontStartupStatus();
  renderSettingsFontViewer();
  const missing = (state.fontCheckResult.missing || []);
  if (missing.length > 0) {
    FontUI.showMissingState(missing, downloadedFontPostScripts());
    FontUI.openModal();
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
  // The UI runs in a Chromium webview: no UXP layout limits, no native panel
  // scroll quirks. Photoshop work happens in the host through the bridge.
  state.isUxp = false;
  state.isWebview = hasHost();
  if (state.isWebview) document.documentElement.classList.add("is-webview");
  cacheElements();
  bindEvents();
  if (state.isWebview) {
    const hostReady = await ensureHostReady();
    if (!hostReady) console.warn("TeksT host bridge did not answer; Photoshop features are unavailable.");
    try {
      await hydrateHostStorage();
    } catch (err) {
      console.warn("TeksT storage hydration failed:", err);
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

  state.installedFonts = new Set();
  state.deviceFonts = [];
  const endPresetLoad = perfMeasure("presetLoad");
  state.builtInPresets = await loadBuiltInPresets();
  endPresetLoad();
  clearThumbCache();
  state.allPresets = getAllPresets(state.builtInPresets);
  state.customFolders = loadCustomFolders();
  state.hiddenFolders = new Set(loadHiddenFolders());

  // Collect font dependencies now, but defer the heavy Photoshop font inventory
  // to runStartupFontCheck() after the UI is usable.
  try {
    state.fontDependencies = collectFontDependencies(state.allPresets);
    state.fontCheckResult = {
      dependencies: state.fontDependencies,
      installed: [],
      missing: [],
      allInstalled: false,
      error: null
    };
    state.fontCheckDone = false;
    updateFontStartupStatus();
  } catch (err) {
    console.error("TeksT font dependency collection failed:", err);
    state.fontDependencies = [];
    state.fontCheckResult = { dependencies: [], installed: [], missing: [], allInstalled: false, error: String(err && err.message ? err.message : err) };
    state.fontCheckDone = true;
    updateFontStartupStatus();
  }

  const prefs = loadPrefs();
  if (prefs.previewHeightLayoutVersion !== PREVIEW_HEIGHT_LAYOUT_VERSION) {
    const savedHeight = Number(prefs.previewHeight);
    // Migrate old compact preview sizes once; keep any already-large custom size.
    prefs.previewHeight = Number.isFinite(savedHeight) && savedHeight >= PREVIEW_HEIGHT_DEFAULT
      ? normalizePreviewHeight(savedHeight)
      : PREVIEW_HEIGHT_DEFAULT;
    prefs.previewHeightLayoutVersion = PREVIEW_HEIGHT_LAYOUT_VERSION;
    savePrefs(prefs);
  }
  applyPortableSettings(prefs, { save: false });
  renderSettingsProfiles();
  populateSettingsPresetSelect();
  renderSettingsFontViewer();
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
    state.selectionUnsubscribe = subscribeSelection(() => {
      try {
        if (!state.autoSyncSelection || state.isApplying) return;
        if (state.statusRefreshTimer) return;
        // Throttle Photoshop notifications, but keep a trailing refresh so a
        // quick text edit immediately after another refresh is not lost.
        const elapsed = Date.now() - (state.lastStatusRefresh || 0);
        const delay = Math.max(0, 400 - elapsed);
        state.statusRefreshTimer = setTimeout(() => {
          state.statusRefreshTimer = null;
          if (!state.autoSyncSelection) return;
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

  initAiStyleGenerator();
  // Defer the heavy Photoshop font inventory until after the UI is ready.
  setTimeout(() => { void runStartupFontCheck(); }, 5000);
  notifyUiReady();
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
  cancelFrame(state.favoriteRenderFrame);
  state.favoriteRenderFrame = null;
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
  cancelFrame(state.sampleGrowHandle);
  state.sampleGrowHandle = null;
  clearPresetCardRenderQueue();
  if (presetThumbObserver) {
    presetThumbObserver.disconnect();
    presetThumbObserver = null;
  }
  clearPresetThumbnailQueue();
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
