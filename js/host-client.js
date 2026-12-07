/**
 * TeksT host client (webview side).
 *
 * The panel document is a UXP shell that owns Photoshop, the local file system
 * and persistent storage. The UI runs in a Chromium webview and talks to that
 * shell through window.uxpHost.postMessage (same mechanism TypeR uses).
 */

const bridge =
  typeof window !== "undefined" &&
  window.uxpHost &&
  typeof window.uxpHost.postMessage === "function"
    ? window.uxpHost
    : null;

let sequence = 0;
const pending = new Map();
const listeners = new Map();
let readyResolve = null;
let readyPromise = null;
let hydrated = false;

export function hasHost() {
  return Boolean(bridge);
}

function dispatch(event, data) {
  const handlers = listeners.get(event);
  if (!handlers) return;
  for (const handler of Array.from(handlers)) {
    try {
      handler(data);
    } catch (err) {
      console.warn("TeksT host event handler failed:", err);
    }
  }
}

if (bridge) {
  window.addEventListener("message", (event) => {
    let message = event && event.data;
    // UXP stringifies messages with JSON; some builds wrap the payload twice.
    for (let depth = 0; depth < 3 && typeof message === "string"; depth += 1) {
      try {
        message = JSON.parse(message);
      } catch (_) {
        return;
      }
    }
    if (!message || typeof message !== "object") return;
    if (message.event) {
      dispatch(message.event, message.data);
      return;
    }
    if (!message.id) return;
    const entry = pending.get(message.id);
    if (!entry) return;
    pending.delete(message.id);
    if (entry.timer) clearTimeout(entry.timer);
    if (message.error) {
      const error = new Error(message.error.message || String(message.error));
      error.host = true;
      error.code = message.error.code;
      entry.reject(error);
    } else {
      entry.resolve(message.result);
    }
  });
}

export function call(method, args = [], timeoutMs = 120000) {
  if (!bridge) return Promise.reject(new Error("TeksT host bridge is unavailable."));
  const id = "tekst-" + (++sequence);
  return new Promise((resolve, reject) => {
    const entry = { resolve, reject, timer: null };
    pending.set(id, entry);
    if (timeoutMs > 0) {
      entry.timer = setTimeout(() => {
        if (!pending.has(id)) return;
        pending.delete(id);
        reject(new Error("TeksT host did not answer " + method + " in time."));
      }, timeoutMs);
    }
    try {
      bridge.postMessage(JSON.stringify({ id, method, args }));
    } catch (err) {
      pending.delete(id);
      if (entry.timer) clearTimeout(entry.timer);
      reject(err);
    }
  });
}

export function onHostEvent(event, handler) {
  if (!listeners.has(event)) listeners.set(event, new Set());
  listeners.get(event).add(handler);
  return () => {
    const handlers = listeners.get(event);
    if (handlers) handlers.delete(handler);
  };
}

export function ensureHostReady() {
  if (!bridge) return Promise.resolve(false);
  if (readyPromise) return readyPromise;
  readyPromise = new Promise((resolve) => {
    readyResolve = resolve;
    let attempts = 0;
    const ping = () => {
      attempts += 1;
      call("hello", [], 4000)
        .then(() => {
          if (readyResolve) readyResolve(true);
          readyResolve = null;
        })
        .catch(() => {
          if (attempts >= 40) {
            if (readyResolve) readyResolve(false);
            readyResolve = null;
            return;
          }
          setTimeout(ping, 250);
        });
    };
    ping();
  });
  return readyPromise;
}

/** Pull the host's persisted TeksT values into a synchronous cache. */
export async function hydrateHostStorage() {
  if (!bridge || hydrated) return;
  const snapshot = await call("storageHydrate", [], 8000);
  const cache = {};
  if (snapshot && typeof snapshot === "object") {
    for (const key of Object.keys(snapshot)) {
      if (typeof key === "string" && key.indexOf("tekst.") === 0) cache[key] = snapshot[key];
    }
  }
  window.__tekstHostStorage = cache;
  window.__tekstHostStorageSet = (key, value) => {
    call("storageSet", [key, value], 5000).catch(() => {});
  };
  hydrated = true;
}

// ---- Photoshop commands ----------------------------------------------------

export function refreshPhotoshopContext() {
  return call("getContext", [], 15000);
}

export function applyPresetOnHost(payload) {
  return call("applyPreset", [payload], 180000);
}

export function applyWarpOnHost(warp) {
  return call("applyWarp", [warp], 120000);
}

export function renderPreviewOnHost(payload) {
  // Preview may create a temp doc + capture; allow generous timeout.
  return call("renderPreview", [payload], 30000);
}

export function copyStyleFromHost(currentConfig) {
  return call("copyStyle", [currentConfig], 120000);
}

export function getFontInventoryFromHost(refresh = false) {
  return call("getFonts", [Boolean(refresh)], 15000);
}

export function getFontFinderStatusFromHost() {
  return call("fontFinderStatus", [], 25000);
}

export function getFontFinderFiltersFromHost() {
  return call("fontFinderFilters", [], 25000);
}

export function searchFontFinderFamiliesFromHost(params) {
  return call("fontFinderSearch", [params || {}], 25000);
}

export function installFontFinderFamiliesOnHost(families) {
  return call("installFontFinderFamilies", [families || []], 600000);
}

export function pickFontFileFromHost() {
  return call("pickFontFile", []);
}

export function openExternalOnHost(url) {
  return call("openExternal", [String(url || "")], 15000);
}

export function downloadFontFromHost(dependency, options = {}) {
  const requestId = "font-" + (++sequence);
  const unsubscribe = onHostEvent("fontProgress", (data) => {
    if (!data || data.requestId !== requestId) return;
    if (typeof options.onProgress === "function") options.onProgress(data.loaded, data.total);
  });
  const onAbort = () => {
    call("cancelFont", [requestId], 5000).catch(() => {});
  };
  try {
    if (options.signal) options.signal.addEventListener("abort", onAbort);
  } catch (_) {}
  return call("downloadFont", [dependency, requestId], 180000).finally(() => {
    unsubscribe();
    try {
      if (options.signal) options.signal.removeEventListener("abort", onAbort);
    } catch (_) {}
  });
}

export function pickFolderFromHost() {
  return call("pickTargetFolder", []);
}

export function exportFontPackageOnHost(dependencies) {
  return call("exportFontPackage", [dependencies], 120000);
}

export function openPresetFileFromHost() {
  return call("openPresetFile", []);
}

export function savePresetFileOnHost(payload, suggestedName) {
  return call("savePresetFile", [payload, suggestedName], 60000);
}

export function notifyUiReady() {
  if (!bridge) return;
  call("uiReady", [], 5000).catch(() => {});
}

export function subscribeSelection(onSelection) {
  const unsubscribe = onHostEvent("selection", onSelection);
  call("watchSelection", []).catch(() => {});
  return unsubscribe;
}
