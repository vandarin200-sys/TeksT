const __clone = (v) => { try { return JSON.parse(JSON.stringify(v)); } catch (_) { return v; } };
/**
 * TeksT Preset Manager
 * Loads built-in JSON libraries, validates preset schemas, and manages
 * adding, editing, deleting, searching, and favoriting presets inside folders.
 */

import comicPresets from "../presets/comic.js";
import mangaPresets from "../presets/manga.js";
import cartoonPresets from "../presets/cartoon.js";
import typographyPresets from "../presets/typography.js";

import {
  loadCustomPresets,
  saveCustomPresets,
  loadPresetOverrides,
  savePresetOverrides,
  loadDeletedPresetIds,
  saveDeletedPresetIds,
  loadFavorites,
  saveFavorites,
  loadRecents,
  pushRecentPreset
} from "./storage.js";

export function validatePresetSchema(preset) {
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

export async function loadBuiltInPresets() {
  const loaded = [];
  const modules = [comicPresets, mangaPresets, cartoonPresets, typographyPresets];
  for (const mod of modules) {
    const list = (mod && mod.default) ? mod.default : mod;
    for (const item of list) {
      validatePresetSchema(item);
      loaded.push({ ...item, isCustom: false });
    }
  }
  return loaded;
}

export function getAllPresets(builtInPresets) {
  const overrides = loadPresetOverrides();
  const deletedSet = new Set(loadDeletedPresetIds());

  const mergedBuiltIn = builtInPresets
    .filter((p) => !deletedSet.has(p.id))
    .map((p) => (overrides[p.id] ? { ...overrides[p.id], isCustom: false } : p));

  const custom = loadCustomPresets()
    .filter((p) => !deletedSet.has(p.id))
    .map((item) => ({ ...item, isCustom: true }));

  return [...mergedBuiltIn, ...custom];
}

export function filterAndSortPresets(presets, { query = "", category = "all", sort = "default" }) {
  const favorites = new Set(loadFavorites());
  const recents = loadRecents();
  const q = query.trim().toLowerCase();

  const filtered = presets.filter((preset) => {
    const catMatch = category === "all" || preset.category === category;
    if (!catMatch) return false;
    if (!q) return true;
    return (
      preset.name.toLowerCase().includes(q) ||
      (preset.sampleText || "").toLowerCase().includes(q) ||
      (preset.description || "").toLowerCase().includes(q) ||
      (preset.typography?.fontFamily || "").toLowerCase().includes(q)
    );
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
      if (ia === -1 && ib === -1) return 0;
      if (ia === -1) return 1;
      if (ib === -1) return -1;
      return ia - ib;
    });
  }
  return filtered;
}

export function toggleFavoritePreset(presetId) {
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

export function markPresetUsed(presetId) {
  return pushRecentPreset(presetId);
}

export function updateExistingPreset(presetConfig) {
  validatePresetSchema(presetConfig);
  const customList = loadCustomPresets();
  const customIdx = customList.findIndex((p) => p.id === presetConfig.id);

  if (customIdx >= 0) {
    customList[customIdx] = { ...__clone(presetConfig), isCustom: true };
    saveCustomPresets(customList);
    return customList[customIdx];
  }

  const overrides = loadPresetOverrides();
  overrides[presetConfig.id] = { ...__clone(presetConfig), isCustom: false };
  savePresetOverrides(overrides);
  return overrides[presetConfig.id];
}

export function applyImportedPresetChanges(changes, builtInPresets) {
  const customList = loadCustomPresets();
  const overrides = loadPresetOverrides();
  const deletedIds = new Set(loadDeletedPresetIds());
  const builtInIds = new Set((builtInPresets || []).map((preset) => preset.id));
  const changedIds = new Set();
  const nextCustom = __clone(customList);
  const nextOverrides = __clone(overrides);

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
      nextCustom[customIndex] = { ...__clone(preset), isCustom: true };
    } else if (builtInIds.has(preset.id)) {
      nextOverrides[preset.id] = { ...__clone(preset), isCustom: false };
    } else {
      nextCustom.unshift({ ...__clone(preset), isCustom: true });
    }
    deletedIds.delete(preset.id);
  }

  saveCustomPresets(nextCustom);
  savePresetOverrides(nextOverrides);
  saveDeletedPresetIds(Array.from(deletedIds));
  return Array.from(changedIds);
}

export function saveNewPreset(name, category, activeConfig) {
  const cleanName = String(name || "").trim();
  if (!cleanName) {
    throw new Error("Please enter a preset name.");
  }

  const id = `custom-${Date.now()}`;
  const newPreset = {
    ...__clone(activeConfig),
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

export function deletePresetById(presetId) {
  const nextCustom = loadCustomPresets().filter((p) => p.id !== presetId);
  saveCustomPresets(nextCustom);

  const deleted = new Set(loadDeletedPresetIds());
  deleted.add(presetId);
  saveDeletedPresetIds(Array.from(deleted));
}
