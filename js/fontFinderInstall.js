import { fontChecksum, isValidFontBytes, validateFontBytes, MAX_FONT_DOWNLOAD_BYTES } from "./font-dependencies.js";
import {
  hasUxpStorage,
  pickTargetFolder,
  WINDOWS_INSTALL_BAT,
  WINDOWS_INSTALL_POWERSHELL
} from "./font-package.js";
import { FONT_FINDER_API_BASE } from "./font-finder-api.js";
export {
  buildFontFinderQuery,
  getFontFinderFilters,
  getFontFinderStatus,
  searchFontFinderFamilies
} from "./font-finder-api.js";

const DOWNLOAD_CONCURRENCY = 3;
const MAX_FONT_COUNT = 24;
const MAX_BATCH_DOWNLOAD_BYTES = 64 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 60000;

const _uxpRequire = (name) => {
  try {
    const nativeRequire = typeof globalThis !== "undefined" ? globalThis.require : null;
    if (typeof nativeRequire === "function") return nativeRequire(name);
    if (typeof window !== "undefined" && typeof window.require === "function") return window.require(name);
  } catch (_) {}
  return {};
};

const { storage: uxpStorage } = _uxpRequire("uxp");

const safeFileName = (name, fallback = "font.otf") => {
  const clean = String(name || fallback)
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")
    .replace(/[. ]+$/g, "")
    .trim();
  const fileName = clean || fallback;
  const extension = /\.(ttf|otf)$/i.exec(fileName);
  if (/\.[a-z0-9]+$/i.test(fileName) && !extension) {
    throw new Error("Font FindeR returned an unsupported font file type.");
  }
  const suffix = extension ? extension[0] : ".otf";
  const stem = extension ? fileName.slice(0, -suffix.length) : fileName;
  return `${stem.slice(0, 110) || "font"}${suffix}`;
};

const getFontEntries = (families) => {
  const seen = new Set();
  const fonts = [];
  (families || []).forEach((family) => {
    if (!family || typeof family !== "object") return;
    ((family && family.fonts) || []).forEach((font) => {
      const id = Number(font && font.id);
      if (!Number.isSafeInteger(id) || id <= 0 || seen.has(id)) return;
      seen.add(id);
      fonts.push({
        id,
        family: String(family.family || font.family || ""),
        name: String(font.name || ""),
        fileName: safeFileName(font.file_name, `${font.name || id}.otf`)
      });
    });
  });
  if (fonts.length > MAX_FONT_COUNT) {
    throw new Error(`Select no more than ${MAX_FONT_COUNT} font files at a time.`);
  }
  return fonts;
};

const readFontBytes = async (response, maxBytes) => {
  const declaredSize = Number(response.headers && response.headers.get("content-length")) || 0;
  if (declaredSize > maxBytes) throw new Error("The font file exceeds the download size limit.");

  const reader = response.body && typeof response.body.getReader === "function"
    ? response.body.getReader()
    : null;
  if (!reader) {
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length > maxBytes) throw new Error("The font file exceeds the download size limit.");
    return bytes;
  }

  const chunks = [];
  let total = 0;
  while (true) {
    const part = await reader.read();
    if (part.done) break;
    const chunk = part.value instanceof Uint8Array ? part.value : new Uint8Array(part.value);
    total += chunk.byteLength;
    if (total > maxBytes) {
      try { await reader.cancel(); } catch (_) {}
      throw new Error("The font file exceeds the download size limit.");
    }
    chunks.push(chunk);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  chunks.forEach((chunk) => {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  });
  return bytes;
};

const fetchFontFile = async (font, options) => {
  const fetchImpl = options.fetchImpl || (typeof fetch === "function" ? fetch.bind(globalThis) : null);
  if (!fetchImpl) throw new Error("This UXP runtime does not provide network fetch.");

  const controller = typeof AbortController === "function" ? new AbortController() : null;
  const externalSignal = options.signal;
  let timedOut = false;
  let timer = null;
  const abortFromCaller = () => {
    if (controller) controller.abort();
  };
  if (externalSignal && externalSignal.aborted) abortFromCaller();
  else if (externalSignal) externalSignal.addEventListener("abort", abortFromCaller, { once: true });
  if (controller) {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, REQUEST_TIMEOUT_MS);
  }

  try {
    const response = await fetchImpl(
      `${FONT_FINDER_API_BASE}/fonts/${font.id}/file`,
      {
        headers: { Accept: "font/ttf, font/otf, application/octet-stream" },
        redirect: "error",
        signal: controller ? controller.signal : externalSignal
      }
    );
    if (!response || !response.ok) {
      throw new Error(`Font download failed for ${font.name || font.fileName} (HTTP ${response ? response.status : "unknown"}).`);
    }
    const bytes = await readFontBytes(response, MAX_FONT_DOWNLOAD_BYTES);
    if (!isValidFontBytes(bytes)) {
      throw new Error(`The downloaded file for ${font.name || font.fileName} is not a valid OpenType font.`);
    }
    return {
      id: font.id,
      family: font.family,
      name: font.name || font.fileName,
      fileName: font.fileName,
      sourceUrl: `${FONT_FINDER_API_BASE}/fonts/${font.id}/file`,
      checksum: fontChecksum(bytes),
      bytes
    };
  } catch (error) {
    if (timedOut) throw new Error(`Font download timed out for ${font.name || font.fileName}.`);
    if (externalSignal && externalSignal.aborted) {
      const cancelled = new Error("Font download was cancelled.");
      cancelled.name = "AbortError";
      throw cancelled;
    }
    throw error;
  } finally {
    if (timer) clearTimeout(timer);
    if (externalSignal) externalSignal.removeEventListener("abort", abortFromCaller);
  }
};

export const fetchFontFinderFiles = async (families, options = {}) => {
  const fonts = getFontEntries(families);
  if (!fonts.length) return [];

  const files = new Array(fonts.length);
  let nextIndex = 0;
  let totalBytes = 0;
  let completed = 0;
  const worker = async () => {
    while (nextIndex < fonts.length) {
      if (options.signal && options.signal.aborted) {
        const cancelled = new Error("Font download was cancelled.");
        cancelled.name = "AbortError";
        throw cancelled;
      }
      const index = nextIndex++;
      const file = await fetchFontFile(fonts[index], options);
      totalBytes += file.bytes.byteLength;
      if (totalBytes > MAX_BATCH_DOWNLOAD_BYTES) {
        throw new Error("The selected fonts exceed the 64 MB batch download limit.");
      }
      files[index] = file;
      completed += 1;
      if (typeof options.onProgress === "function") {
        options.onProgress(completed, fonts.length, file);
      }
    }
  };
  await Promise.all(
    new Array(Math.min(DOWNLOAD_CONCURRENCY, fonts.length)).fill(null).map(() => worker())
  );
  return files;
};

const normalizeFontName = (value) => String(value || "").replace(/[^a-z0-9]/gi, "").toLowerCase();

// Pick the family whose name is an exact match; a scoring pass prefers the
// family that actually contains the requested PostScript face.
const findExactOnlineFamily = (families, dependency) => {
  const familyKey = normalizeFontName(dependency && dependency.family);
  if (!familyKey) return null;
  const matches = (Array.isArray(families) ? families : []).filter(
    (family) => normalizeFontName(family && family.family) === familyKey
  );
  if (!matches.length) return null;
  const postKey = normalizeFontName(dependency && dependency.postScript);
  const hasFace = (family) =>
    Boolean(postKey) &&
    (family.fonts || []).some((font) =>
      [font && font.name, font && font.post_script_name, font && font.file_name]
        .some((value) => normalizeFontName(value) === postKey)
    );
  return matches.find(hasFace) || matches[0];
};

/**
 * Searches the online Font FindeR catalogue for the preset's exact family and
 * downloads its files, so missing fonts are not limited to Google Fonts.
 * Only a family whose name matches exactly is accepted; nothing is substituted.
 */
export const downloadFontFromFontFinder = async (dependency, options = {}) => {
  const familyName = String((dependency && dependency.family) || "").trim();
  if (!familyName) throw new Error("The preset does not name a font to search for.");
  const data = await searchFontFinderFamilies(
    { q: familyName, perPage: 50 },
    options.fetchImpl
  );
  const family = findExactOnlineFamily(data.families, dependency);
  if (!family) {
    throw new Error(`No exact online match found for "${familyName}".`);
  }
  if (!Array.isArray(family.fonts) || !family.fonts.length) {
    throw new Error(`The online entry for "${familyName}" has no downloadable font files.`);
  }

  const files = await fetchFontFinderFiles([family], {
    fetchImpl: options.fetchImpl,
    signal: options.signal,
    onProgress: options.onProgress
  });

  const postKey = normalizeFontName(dependency.postScript);
  let best = null;
  for (const file of files) {
    const validation = validateFontBytes(file.bytes, dependency);
    if (!validation.valid) continue;
    const faceMatch =
      normalizeFontName(file.name) === postKey ||
      normalizeFontName(file.fileName) === postKey;
    if (!best || faceMatch) {
      best = { file, validation };
      if (faceMatch) break;
    }
  }
  if (!best) {
    throw new Error(
      `The online copy of "${familyName}" does not contain the required face (${dependency.postScript || familyName}).`
    );
  }

  const bytes = best.file.bytes;
  const sourceUrl = best.file.sourceUrl || family.sourceUrl || "https://tools.carbonscans.com/fonts/";
  const licenseText = [
    "TeksT Font FindeR download",
    "",
    `Font: ${family.family || familyName}`,
    `Source: ${sourceUrl}`,
    "",
    "This file was downloaded from the online Font FindeR catalogue.",
    "TeksT could not verify a license file for this download.",
    "Check the font's license and usage terms on the source website before use."
  ].join("\n");

  return {
    bytes,
    size: bytes.length,
    checksum: fontChecksum(bytes),
    licenseText,
    license: "Verify terms on the source website",
    licenseFile: "Font-Finder-Source.txt",
    sourceUrl,
    metadata: best.validation.metadata
  };
};

const makeUniqueFileNames = (files) => {
  const used = new Set();
  return (files || []).map((file) => {
    const original = safeFileName(file.fileName, `${file.name || file.id}.otf`);
    const dot = original.lastIndexOf(".");
    const stem = dot > 0 ? original.slice(0, dot) : original;
    const extension = dot > 0 ? original.slice(dot) : ".otf";
    let fileName = original;
    for (let suffix = 2; used.has(fileName.toLowerCase()); suffix += 1) {
      fileName = `${stem}-${suffix}${extension}`;
    }
    used.add(fileName.toLowerCase());
    return { ...file, fileName };
  });
};

const createUniqueFolder = async (parent, baseName) => {
  for (let suffix = 1; suffix <= 100; suffix += 1) {
    const name = suffix === 1 ? baseName : `${baseName}_${suffix}`;
    if (typeof parent.getEntry === "function") {
      try {
        await parent.getEntry(name);
        continue;
      } catch (_) {}
    }
    try {
      return await parent.createFolder(name);
    } catch (error) {
      if (typeof parent.getEntry !== "function") throw error;
      try {
        await parent.getEntry(name);
      } catch (_) {
        throw error;
      }
    }
  }
  throw new Error("Could not find an unused Font FindeR download folder.");
};

const writeTextFile = async (folder, name, content) => {
  const file = await folder.createFile(name, { overwrite: false });
  await file.write(content);
};

const writeBinaryFile = async (folder, name, bytes, storage) => {
  const file = await folder.createFile(name, { overwrite: false });
  await file.write(bytes, { format: storage.formats.binary });
};

const buildReadme = (files) => [
  "TeksT Font FindeR downloads",
  "",
  "These font files were downloaded from Carbon Scans Font FindeR.",
  "Check the font's license and usage terms on the source website before use.",
  "Windows: run Installer/Install_Fonts.bat to install for the current user.",
  "Restart Photoshop, then refresh TeksT's installed-font list.",
  "macOS: install the files in Fonts/ with Font Book, then restart Photoshop.",
  "",
  "Files:",
  ...files.map((file) => `- ${file.fileName} — ${file.family || file.name}`),
  "",
  "Source: https://tools.carbonscans.com/fonts/"
].join("\n");

export const installFontFinderFamilies = async (families, options = {}) => {
  if (!hasUxpStorage()) throw new Error("UXP LocalFileSystem is unavailable.");
  const targetFolder = options.targetFolder || await pickTargetFolder();
  if (!targetFolder) return { ok: false, cancelled: true };

  const files = makeUniqueFileNames(await fetchFontFinderFiles(families, options));
  if (!files.length) return { ok: false, error: "No downloadable font files were selected." };

  const storage = options.storage || uxpStorage;
  if (!storage || !storage.formats) throw new Error("UXP binary file writing is unavailable.");

  const outputFolder = await createUniqueFolder(targetFolder, "TeksT_FontFindeR");
  const fontsFolder = await outputFolder.createFolder("Fonts");
  const installerFolder = await outputFolder.createFolder("Installer");
  for (const file of files) {
    await writeBinaryFile(fontsFolder, file.fileName, file.bytes, storage);
  }
  const manifest = {
    source: "Carbon Scans Font FindeR",
    sourceUrl: "https://tools.carbonscans.com/fonts/",
    createdAt: new Date().toISOString(),
    fonts: files.map(({ id, family, name, fileName, sourceUrl, checksum, bytes }) => ({
      id,
      family,
      name,
      filename: fileName,
      sourceUrl,
      checksum,
      size: bytes.byteLength,
      license: "Verify terms on the source website"
    }))
  };
  await writeTextFile(outputFolder, "Font_Manifest.json", JSON.stringify(manifest, null, 2));
  await writeTextFile(outputFolder, "README.txt", buildReadme(files));
  await writeTextFile(installerFolder, "Install_Fonts.bat", WINDOWS_INSTALL_BAT);
  await writeTextFile(installerFolder, "Install_Fonts.ps1", WINDOWS_INSTALL_POWERSHELL);

  return {
    ok: true,
    folderName: outputFolder.name || "TeksT_FontFindeR",
    files: manifest.fonts
  };
};

export { FONT_FINDER_API_BASE, makeUniqueFileNames, safeFileName };
