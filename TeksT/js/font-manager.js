import { FONT_CATALOG, collectFontDependencies, fontMatchesDependency } from "./font-dependencies.js";

/**
 * TeksT Font Manager
 * Queries installed Photoshop fonts, detects missing preset fonts across all folders,
 * and recommends alternatives from the shared, verified font catalog.
 */

const _uxpRequire = (name) => {
  try {
    const nativeRequire = typeof globalThis !== "undefined" ? globalThis.require : null;
    if (typeof nativeRequire === "function") return nativeRequire(name);
    if (typeof window !== "undefined" && typeof window.require === "function") return window.require(name);
  } catch (_) {}
  return {};
};
const { app } = _uxpRequire("photoshop");
const { storage } = _uxpRequire("uxp");

export function getInstalledFontSet() {
  const set = new Set();
  try {
    const psFonts = app.fonts || [];
    for (const font of psFonts) {
      if (font.postScriptName) set.add(font.postScriptName);
      if (font.name) set.add(font.name);
      if (font.family) set.add(font.family);
    }
  } catch {
    // app.fonts may be empty during host startup
  }
  return set;
}

export function getAllDeviceFontsList() {
  const list = [];
  const seen = new Set();
  try {
    const psFonts = app.fonts || [];
    for (const font of psFonts) {
      const postScript = font.postScriptName || font.name || font.family;
      const family = font.family || font.name || postScript;
      if (!postScript || seen.has(postScript)) continue;
      seen.add(postScript);
      const label = font.style ? `${family} — ${font.style}` : family;
      list.push({ family, postScript, label });
    }
  } catch {
    // Ignore if host fonts are unavailable
  }
  return list.sort((a, b) => a.label.localeCompare(b.label));
}

export function getFontInventory() {
  const installedFonts = new Set();
  const deviceFonts = [];
  const fontSnapshot = [];
  const seen = new Set();
  let error = null;

  try {
    for (const font of app.fonts || []) {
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

export function checkPresetFontAvailability(preset, installedFontSet) {
  const family = preset?.typography?.fontFamily || "";
  const postScript = preset?.typography?.fontPostScript || family;
  const available = preset?.typography?.fontPostScript
    ? installedFontSet.has(postScript)
    : installedFontSet.has(family);

  return {
    available,
    family,
    postScript,
    alternatives: findGoogleFontAlternatives(preset?.category || "comic", preset?.fontAlternatives || [])
  };
}

export function getMissingPresetFonts(allPresets, installedFontSet) {
  const dependencies = collectFontDependencies(allPresets);
  const snapshot = Array.from(installedFontSet || []).map((name) => ({
    family: name,
    name,
    postScriptName: name
  }));
  return dependencies
    .filter((dependency) => dependency.downloadable && !snapshot.some((font) => fontMatchesDependency(font, dependency)))
    .map((dependency) => ({
      ...dependency,
      fileName: dependency.filename
    }));
}

export function findGoogleFontAlternatives(category, explicitNames = []) {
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

  for (const item of (pool.length ? pool : allEntries)) {
    if (!prioritized.includes(item)) {
      prioritized.push(item);
    }
  }

  return prioritized;
}

export async function pickLocalFontFile() {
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
