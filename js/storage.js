/**
 * TeksT Storage Module
 * Handles local persistence of added/edited presets, overrides, favorites, and
 * panel preferences. UXP builds may not expose a writable localStorage, so
 * every access is guarded and falls back to an in-memory store instead of
 * throwing during panel initialization.
 */

const STORAGE_KEYS = {
  CUSTOM_PRESETS: "tekst.customPresets.v1",
  PRESET_OVERRIDES: "tekst.presetOverrides.v1",
  DELETED_IDS: "tekst.deletedPresetIds.v1",
  FAVORITES: "tekst.favorites.v1",
  RECENTS: "tekst.recents.v1",
  PREFS: "tekst.prefs.v1",
  CUSTOM_FOLDERS: "tekst.customFolders.v1",
  HIDDEN_FOLDERS: "tekst.hiddenFolders.v1"
};

const memoryStore = {};

function readRaw(key) {
  // Webview: values are hydrated once from the UXP host before the UI starts.
  try {
    if (typeof window !== "undefined" && window.__tekstHostStorage && Object.prototype.hasOwnProperty.call(window.__tekstHostStorage, key)) {
      return window.__tekstHostStorage[key];
    }
  } catch (_) {}
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      const value = window.localStorage.getItem(key);
      if (value !== null && value !== undefined) return value;
    }
  } catch (_) {
    // localStorage missing or blocked; use the memory store.
  }
  return Object.prototype.hasOwnProperty.call(memoryStore, key) ? memoryStore[key] : null;
}

function writeRaw(key, value) {
  memoryStore[key] = value;
  // Webview: persist through the host bridge as well (fire and forget).
  try {
    if (typeof window !== "undefined" && window.__tekstHostStorage) {
      window.__tekstHostStorage[key] = value;
      if (typeof window.__tekstHostStorageSet === "function") window.__tekstHostStorageSet(key, value);
    }
  } catch (_) {}
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.setItem(key, value);
    }
  } catch (_) {
    // Keep the in-memory copy only.
  }
}

function safeParse(raw, fallback) {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw);
  } catch (_) {
    return fallback;
  }
}

export function loadCustomPresets() {
  return safeParse(readRaw(STORAGE_KEYS.CUSTOM_PRESETS), []);
}

export function saveCustomPresets(presets) {
  writeRaw(STORAGE_KEYS.CUSTOM_PRESETS, JSON.stringify(presets));
}

export function loadPresetOverrides() {
  return safeParse(readRaw(STORAGE_KEYS.PRESET_OVERRIDES), {});
}

export function savePresetOverrides(overrides) {
  writeRaw(STORAGE_KEYS.PRESET_OVERRIDES, JSON.stringify(overrides));
}

export function loadDeletedPresetIds() {
  return safeParse(readRaw(STORAGE_KEYS.DELETED_IDS), []);
}

export function saveDeletedPresetIds(ids) {
  writeRaw(STORAGE_KEYS.DELETED_IDS, JSON.stringify(ids));
}

export function loadFavorites() {
  return safeParse(readRaw(STORAGE_KEYS.FAVORITES), []);
}

export function saveFavorites(favoriteIds) {
  writeRaw(STORAGE_KEYS.FAVORITES, JSON.stringify(favoriteIds));
}

export function loadRecents() {
  return safeParse(readRaw(STORAGE_KEYS.RECENTS), []);
}

export function pushRecentPreset(presetId) {
  const current = loadRecents().filter((id) => id !== presetId);
  const next = [presetId, ...current].slice(0, 12);
  writeRaw(STORAGE_KEYS.RECENTS, JSON.stringify(next));
  return next;
}

export function loadPrefs() {
  return safeParse(readRaw(STORAGE_KEYS.PREFS), {
    lastPresetId: "comic-boom-outline"
  });
}

export function savePrefs(prefs) {
  writeRaw(STORAGE_KEYS.PREFS, JSON.stringify(prefs));
}

export function loadCustomFolders() {
  return safeParse(readRaw(STORAGE_KEYS.CUSTOM_FOLDERS), []);
}

export function saveCustomFolders(folders) {
  writeRaw(STORAGE_KEYS.CUSTOM_FOLDERS, JSON.stringify(folders));
}

/** Host side: every persisted TeksT value, for the webview storage hydration. */
export function getStorageSnapshot() {
  const snapshot = { ...memoryStore };
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      for (let index = 0; index < window.localStorage.length; index += 1) {
        const key = window.localStorage.key(index);
        if (key && key.indexOf("tekst.") === 0) snapshot[key] = window.localStorage.getItem(key);
      }
    }
  } catch (_) {}
  return snapshot;
}

/** Host side: write one value coming from the webview. */
export function setStorageValue(key, value) {
  if (typeof key !== "string" || key.indexOf("tekst.") !== 0) return false;
  writeRaw(key, String(value));
  return true;
}

export function loadHiddenFolders() {
  return safeParse(readRaw(STORAGE_KEYS.HIDDEN_FOLDERS), []);
}

export function saveHiddenFolders(ids) {
  writeRaw(STORAGE_KEYS.HIDDEN_FOLDERS, JSON.stringify(ids));
}
