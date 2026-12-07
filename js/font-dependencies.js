/**
 * TeksT Font Dependency Manager
 * Central database of the fonts every preset needs, plus matching helpers.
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

// Direct files and licenses are sourced from the Google Fonts repository.
export const FONT_CATALOG = {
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

export const FONT_DEPENDENCY_VERSION = 1;
export const MAX_FONT_DOWNLOAD_BYTES = 12 * 1024 * 1024;

function norm(value) {
  return String(value || "")
    .replace(/[^a-z0-9]/gi, "")
    .toLowerCase();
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
  // Fallback entry for a font not shipped with the plugin.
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

// Normalize installed font snapshot entry to a common shape.
function fontKey(font) {
  return {
    family: norm(font.family || font.name || ""),
    postScript: norm(font.postScriptName || font.postScript || font.name || ""),
    style: String(font.style || "").toLowerCase(),
    name: norm(font.name || "")
  };
}

export function fontMatchesDependency(font, dependency) {
  if (!font || !dependency) return false;
  const f = fontKey(font);
  const depFamily = norm(dependency.family);
  const depPost = norm(dependency.postScript);
  const depStyle = String(dependency.style || "Regular").toLowerCase();

  if (depPost && (f.postScript === depPost || f.name === depPost)) return true;
  if (depPost) return Boolean(dependency.variable && depFamily && f.family === depFamily);

  if (depFamily && (f.family === depFamily || f.name === depFamily)) {
    if (!depStyle || depStyle === "regular") return true;
    if (f.style && f.style.includes(depStyle)) return true;
    if (f.name.includes(depStyle)) return true;
  }
  if (!depPost && f.name === depFamily + depStyle.replace(/\s+/g, "")) return true;
  return false;
}

export function isVariableFontDependency(dependency) {
  return Boolean(
    catalogEntry(
      dependency?.family || dependency?.fontFamily,
      dependency?.postScript || dependency?.fontPostScript
    )?.variable
  );
}

export function readInstalledFontsSnapshot() {
  const list = [];
  try {
    const fonts = (app && app.fonts) || [];
    for (const font of fonts) {
      try {
        list.push({
          family: font.family || font.name || "",
          name: font.name || "",
          postScriptName: font.postScriptName || font.postScript || "",
          style: font.style || ""
        });
      } catch (_) {}
    }
  } catch (_) {}
  return list;
}

export function collectFontDependencies(presets) {
  const map = new Map();
  for (const preset of presets || []) {
    const family = preset?.typography?.fontFamily;
    if (!family) continue;
    const requestedPostScript = preset?.typography?.fontPostScript;
    const meta = catalogEntry(family, requestedPostScript || family);
    const postScript = requestedPostScript || meta?.postScript || family;
    // Allow fonts to be sourced from anywhere: a preset may carry its own
    // verified download/license URLs (e.g. from the AI "Font source" block).
    const presetDownloadUrl = String(preset?.typography?.fontDownloadUrl || "").trim();
    const presetLicenseUrl = String(preset?.typography?.fontLicenseUrl || "").trim();
    const downloadUrl = presetDownloadUrl || meta?.downloadUrl || "";
    const licenseUrl = presetLicenseUrl || meta?.licenseUrl || "";
    const key = norm(family) + "|" + norm(postScript);
    if (!map.has(key)) {
      const styleSeparator = postScript.lastIndexOf("-");
      map.set(key, {
        family,
        postScript,
        style: styleSeparator > 0 ? postScript.slice(styleSeparator + 1) : meta?.style || "Regular",
        weight: meta?.weight || "400",
        filename: meta?.filename || postScript + ".ttf",
        downloadUrl,
        licenseUrl,
        licenseFile: meta?.licenseFile || "",
        variable: Boolean(meta?.variable),
        groups: meta?.groups || [],
        note: meta?.note || "",
        downloadable: Boolean(downloadUrl),
        license: String(preset?.typography?.fontLicense || meta?.license || "Unknown").trim() || "Unknown",
        sourceUrl: meta?.sourceUrl || "",
        category: meta?.category || preset.category || "Typography",
        presets: [],
        presetIds: []
      });
    }
    const dep = map.get(key);
    if (dep.presets.indexOf(preset.name) === -1) dep.presets.push(preset.name);
    if (dep.presetIds.indexOf(preset.id) === -1) dep.presetIds.push(preset.id);
    if (!dep.category && preset.category) dep.category = preset.category;
  }
  const items = Array.from(map.values()).sort((a, b) => {
    if (a.category !== b.category) return a.category.localeCompare(b.category);
    return a.family.localeCompare(b.family);
  });
  return items;
}

export function isDependencyInstalled(dependency, snapshot) {
  return (snapshot || []).some((font) => fontMatchesDependency(font, dependency));
}

export function checkFontDependencies(dependencies, snapshot) {
  const installed = [];
  const missing = [];
  for (const dep of dependencies || []) {
    if (isDependencyInstalled(dep, snapshot)) installed.push(dep);
    else missing.push(dep);
  }
  return {
    dependencies: dependencies || [],
    installed,
    missing,
    allInstalled: missing.length === 0
  };
}

export function getDependencySignature(dependencies) {
  return (dependencies || []).map((d) => d.family + "|" + d.postScript).join(";");
}

export function isPresetFontAvailable(preset, snapshot) {
  if (!preset?.typography?.fontFamily) return true;
  const dep = {
    family: preset.typography.fontFamily,
    postScript: preset.typography.fontPostScript || preset.typography.fontFamily,
    style: "Regular"
  };
  // Use catalog style if known.
  const meta = catalogEntry(dep.family, dep.postScript);
  if (meta) {
    dep.style = meta.style || dep.style;
    dep.postScript = meta.postScript || dep.postScript;
  }
  return isDependencyInstalled(dep, snapshot);
}

export function missingFamiliesForPreset(preset) {
  if (!preset?.typography?.fontFamily) return [];
  return [preset.typography.fontFamily];
}

function toFontBytes(value) {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  return null;
}

function decodeFontName(bytes, platform) {
  if (platform === 0 || platform === 3) {
    let value = "";
    for (let i = 0; i + 1 < bytes.length; i += 2) {
      value += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
    }
    return value.replace(/\0/g, "").trim();
  }
  let value = "";
  for (let i = 0; i < bytes.length; i += 1) value += String.fromCharCode(bytes[i]);
  return value.replace(/\0/g, "").trim();
}

export function inspectFontBytes(value) {
  const bytes = toFontBytes(value);
  if (!bytes || bytes.length < 1024) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const signature = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  if (signature !== "OTTO" && signature !== "true" &&
      !(bytes[0] === 0 && bytes[1] === 1 && bytes[2] === 0 && bytes[3] === 0)) return null;

  const tableCount = view.getUint16(4, false);
  if (!tableCount || tableCount > 256 || 12 + tableCount * 16 > bytes.length) return null;
  const tables = new Map();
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
  if (!head || head.length < 54 || !maxp || maxp.length < 6 ||
      !cmap || cmap.length < 4 || (!hasTrueTypeOutlines && !hasCffOutlines)) return null;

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

export function validateFontBytes(value, dependency) {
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
    dependency.variable &&
    metadata.weightRange &&
    expectedWeight >= metadata.weightRange.min &&
    expectedWeight <= metadata.weightRange.max
  );
  if (!exactFaceMatches && !variableFaceMatches) {
    return { valid: false, error: "The downloaded font does not contain the requested PostScript face or variable weight." };
  }
  return { valid: true, metadata };
}

export function isValidFontBytes(bytes) {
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

function isSafeDownloadUrl(url) {
  // Fonts may now be sourced from anywhere on the internet, so we only enforce
  // a basic safety check (https, no dangerous schemes) instead of a single host.
  return typeof url === "string" && /^https:\/\//i.test(url.trim()) &&
    !/^https:\/\/[^/]*\.(exe|bat|cmd|sh|js)$/i.test(url.trim());
}

async function readFontResponse(response, declaredSize, options) {
  const reader = response.body && typeof response.body.getReader === "function"
    ? response.body.getReader()
    : null;
  if (!reader) {
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (typeof options.onProgress === "function") options.onProgress(bytes.length, declaredSize || bytes.length);
    return bytes;
  }

  const chunks = [];
  let total = 0;
  while (true) {
    if (options.signal && options.signal.aborted) {
      try { await reader.cancel(); } catch (_) {}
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
      try { await reader.cancel(); } catch (_) {}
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

export async function downloadFontDependency(dependency, options = {}) {
  if (!dependency || !dependency.downloadUrl) {
    throw new Error("No verified download source is available for " + (dependency?.family || "this font") + ".");
  }
  if (!isSafeDownloadUrl(dependency.downloadUrl)) {
    throw new Error("The font download URL is not a safe https address.");
  }
  const fetchImpl = options.fetchImpl || (typeof fetch === "function" ? fetch.bind(globalThis) : null);
  const signal = options.signal;
  const response = await fetchResponse(
    dependency.downloadUrl,
    { signal, headers: { Accept: "font/ttf,application/octet-stream;q=0.9,*/*;q=0.1" } },
    fetchImpl
  );
  // GitHub and other hosts redirect to a CDN/raw host; verify the final URL
  // after redirects instead of rejecting every redirect outright.
  if (!isSafeDownloadUrl(response.url || dependency.downloadUrl)) {
    throw new Error("The font download was redirected to an unsafe address.");
  }
  const declaredSize = Number(response.headers?.get?.("content-length") || 0);
  if (declaredSize > MAX_FONT_DOWNLOAD_BYTES) throw new Error("The font file exceeds the 12 MB safety limit.");
  const bytes = await readFontResponse(response, declaredSize, options);
  if (bytes.length > MAX_FONT_DOWNLOAD_BYTES) throw new Error("The font file exceeds the 12 MB safety limit.");
  const validation = validateFontBytes(bytes, dependency);
  if (!validation.valid) throw new Error(validation.error);

  // License file is optional for fonts sourced from arbitrary locations: fetch it
  // when a URL is provided, otherwise record that it must be checked manually.
  let licenseText = "";
  if (dependency.licenseUrl && isSafeDownloadUrl(dependency.licenseUrl)) {
    try {
      const licenseResponse = await fetchResponse(
        dependency.licenseUrl,
        { signal, headers: { Accept: "text/plain" } },
        fetchImpl
      );
      if (!isSafeDownloadUrl(licenseResponse.url || dependency.licenseUrl)) {
        throw new Error("The license download was redirected to an unsafe address.");
      }
      const licenseSize = Number(licenseResponse.headers?.get?.("content-length") || 0);
      if (licenseSize <= 100 * 1024) {
        const text = await licenseResponse.text();
        if (text && text.length <= 100 * 1024) licenseText = text;
      }
    } catch (_) {
      licenseText = "";
    }
  }
  if (!licenseText) {
    licenseText = [
      "TeksT font download",
      "",
      "Font: " + (dependency.family || ""),
      "Source: " + dependency.downloadUrl,
      "",
      "No separate license file was downloaded for this font.",
      "Check the font's license and usage terms on the source website before use."
    ].join("\n");
  }
  return {
    bytes,
    size: bytes.length,
    checksum: fontChecksum(bytes),
    licenseText,
    licenseFile: dependency.licenseFile || "LICENSE.txt",
    metadata: validation.metadata
  };
}

export function fontChecksum(bytes) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i += 1) {
    hash ^= bytes[i];
    hash = Math.imul(hash, 0x01000193);
  }
  return ("00000000" + (hash >>> 0).toString(16)).slice(-8);
}

export function formatFileSize(bytes) {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return Math.round(bytes / 1024) + " KB";
  return (bytes / (1024 * 1024)).toFixed(1) + " MB";
}
