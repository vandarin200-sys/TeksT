export const PRESET_SHARE_FORMAT = "tekSt-preset-share";
export const PRESET_SHARE_FORMAT_VERSION = 1;
export const PRESET_SHARE_PLUGIN_VERSION = "1.0.0";
export const MAX_PRESET_SHARE_BYTES = 5 * 1024 * 1024;
export const MAX_SHARED_PRESETS = 200;

const FORBIDDEN_KEYS = new Set(["__proto__", "prototype", "constructor"]);
const ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/;
const CATEGORY_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;

function isRecord(value) {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function safeString(value, fallback) {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

export function getPresetShareByteSize(text) {
  let bytes = 0;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code <= 0x7f) {
      bytes += 1;
    } else if (code <= 0x7ff) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff && index + 1 < text.length) {
      const next = text.charCodeAt(index + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        index += 1;
      } else {
        bytes += 3;
      }
    } else {
      bytes += 3;
    }
    if (bytes > MAX_PRESET_SHARE_BYTES) return bytes;
  }
  return bytes;
}

function assertSafeJsonTree(root) {
  const stack = [{ value: root, depth: 0 }];
  let nodeCount = 0;
  while (stack.length) {
    const current = stack.pop();
    nodeCount += 1;
    if (nodeCount > 100000) throw new Error("Preset file contains too much data.");
    if (current.depth > 40) throw new Error("Preset file nesting is too deep.");

    const value = current.value;
    if (typeof value === "number" && !Number.isFinite(value)) {
      throw new Error("Preset file contains an invalid number.");
    }
    if (typeof value === "string" && value.length > 500000) {
      throw new Error("Preset file contains an oversized text value.");
    }
    if (Array.isArray(value)) {
      if (value.length > 10000) throw new Error("Preset file contains an oversized list.");
      for (let index = 0; index < value.length; index += 1) {
        stack.push({ value: value[index], depth: current.depth + 1 });
      }
    } else if (isRecord(value)) {
      const keys = Object.keys(value);
      if (keys.length > 10000) throw new Error("Preset file contains too many properties.");
      for (const key of keys) {
        if (FORBIDDEN_KEYS.has(key)) throw new Error("Preset file contains an unsafe property.");
        if (key.length > 128) throw new Error("Preset file contains an oversized property name.");
        stack.push({ value: value[key], depth: current.depth + 1 });
      }
    }
  }
}

function validatePortablePreset(preset, index) {
  if (!isRecord(preset)) throw new Error(`Preset ${index + 1} is not a JSON object.`);
  if (typeof preset.id !== "string" || !ID_PATTERN.test(preset.id)) {
    throw new Error(`Preset ${index + 1} has an invalid identity.`);
  }
  if (typeof preset.name !== "string" || !preset.name.trim() || preset.name.length > 200) {
    throw new Error(`Preset ${index + 1} has an invalid name.`);
  }
  if (
    typeof preset.category !== "string" ||
    !CATEGORY_PATTERN.test(preset.category) ||
    preset.category === "favorites"
  ) {
    throw new Error(`Preset "${preset.name}" has an invalid folder identifier.`);
  }
  for (const key of ["typography", "warp", "fill"]) {
    if (!isRecord(preset[key])) {
      throw new Error(`Preset "${preset.name}" is missing valid ${key} configuration.`);
    }
  }
}

function compareVersions(left, right) {
  const parse = (version) => {
    if (typeof version !== "string" || !/^\d+(?:\.\d+){0,3}$/.test(version)) return null;
    return version.split(".").map((part) => Number(part));
  };
  const a = parse(left);
  const b = parse(right);
  if (!a || !b) return null;
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    const av = a[index] || 0;
    const bv = b[index] || 0;
    if (av !== bv) return av > bv ? 1 : -1;
  }
  return 0;
}

export function buildPresetSharePackage(presets, options = {}) {
  if (!Array.isArray(presets) || presets.length === 0) {
    throw new Error("Select at least one preset to export.");
  }
  if (presets.length > MAX_SHARED_PRESETS) {
    throw new Error(`A share file can contain at most ${MAX_SHARED_PRESETS} presets.`);
  }

  const exportedAt = options.exportedAt || new Date().toISOString();
  const pluginVersion = options.pluginVersion || PRESET_SHARE_PLUGIN_VERSION;
  const defaultAuthor = safeString(options.author, "TeksT User");
  const ids = new Set();
  const entries = presets.map((preset, index) => {
    validatePortablePreset(preset, index);
    if (ids.has(preset.id)) throw new Error(`Preset identity "${preset.id}" appears more than once.`);
    ids.add(preset.id);
    const copy = JSON.parse(JSON.stringify(preset));
    delete copy.isCustom;
    assertSafeJsonTree(copy);
    const previous = isRecord(copy.tekStSharing) ? copy.tekStSharing : {};
    const storedCreatedAt = previous.createdAt || copy.createdAt;
    const hasRecordedCreationDate = Boolean(storedCreatedAt && storedCreatedAt !== "Date not recorded");
    return {
      preset: copy,
      metadata: {
        author: safeString(previous.author || copy.author, defaultAuthor),
        version: safeString(previous.version || copy.version, pluginVersion),
        createdAt: safeString(hasRecordedCreationDate ? storedCreatedAt : "", exportedAt),
        createdAtEstimated: !hasRecordedCreationDate || previous.createdAtEstimated === true,
        exportedAt
      }
    };
  });

  return {
    format: PRESET_SHARE_FORMAT,
    formatVersion: PRESET_SHARE_FORMAT_VERSION,
    pluginVersion,
    exportedAt,
    presets: entries
  };
}

export function parsePresetShareFile(raw) {
  if (typeof raw !== "string" || raw.length === 0) {
    throw new Error("The selected preset file is empty.");
  }
  if (getPresetShareByteSize(raw) > MAX_PRESET_SHARE_BYTES) {
    throw new Error("Preset file exceeds the 5 MB import limit.");
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (_) {
    throw new Error("This file is not valid JSON.");
  }
  assertSafeJsonTree(parsed);

  let records;
  let formatVersion = 0;
  let pluginVersion = "";
  let exportedAt = "";
  let isLegacy = false;

  if (Array.isArray(parsed)) {
    records = parsed.map((preset) => ({ preset, metadata: {} }));
    isLegacy = true;
  } else if (isRecord(parsed) && parsed.format === PRESET_SHARE_FORMAT) {
    if (!Number.isInteger(parsed.formatVersion) || parsed.formatVersion < 1) {
      throw new Error("The preset sharing format version is invalid.");
    }
    if (!Array.isArray(parsed.presets)) throw new Error("The preset file has no preset list.");
    formatVersion = parsed.formatVersion;
    pluginVersion = typeof parsed.pluginVersion === "string" ? parsed.pluginVersion : "";
    exportedAt = typeof parsed.exportedAt === "string" ? parsed.exportedAt : "";
    records = parsed.presets.map((entry) => {
      if (!isRecord(entry) || !isRecord(entry.preset)) {
        throw new Error("The preset file contains a malformed entry.");
      }
      return {
        preset: entry.preset,
        metadata: isRecord(entry.metadata) ? entry.metadata : {}
      };
    });
  } else if (isRecord(parsed) && typeof parsed.id === "string") {
    records = [{ preset: parsed, metadata: {} }];
    isLegacy = true;
  } else {
    throw new Error("This is not a TeksT preset or preset sharing file.");
  }

  if (records.length === 0) throw new Error("No presets were found in this file.");
  if (records.length > MAX_SHARED_PRESETS) {
    throw new Error(`A share file can contain at most ${MAX_SHARED_PRESETS} presets.`);
  }

  const ids = new Set();
  records.forEach((record, index) => {
    validatePortablePreset(record.preset, index);
    if (ids.has(record.preset.id)) {
      throw new Error(`The file contains duplicate preset identity "${record.preset.id}".`);
    }
    ids.add(record.preset.id);
    const meta = record.metadata;
    const hasCreatedAt = typeof meta.createdAt === "string" && Boolean(meta.createdAt.trim());
    record.metadata = {
      author: safeString(meta.author, "Unknown author"),
      version: safeString(meta.version, pluginVersion || "Legacy"),
      createdAt: safeString(meta.createdAt, exportedAt || "Date not recorded"),
      createdAtEstimated: meta.createdAtEstimated === true || !hasCreatedAt,
      exportedAt: safeString(meta.exportedAt, exportedAt || "Date not recorded")
    };
  });

  const versionComparison = pluginVersion
    ? compareVersions(pluginVersion, PRESET_SHARE_PLUGIN_VERSION)
    : null;
  return {
    records,
    formatVersion,
    pluginVersion,
    exportedAt,
    isLegacy,
    isNewerFormat: formatVersion > PRESET_SHARE_FORMAT_VERSION,
    isNewerPlugin: versionComparison === 1,
    hasUnrecognizedVersion: Boolean(pluginVersion && versionComparison === null)
  };
}

export function createImportResolution(preset, resolution, name, usedIds) {
  if (resolution === "skip") return null;
  if (resolution !== "replace" && resolution !== "rename" && resolution !== "keep-both") {
    throw new Error("Choose a valid duplicate handling option.");
  }
  if (resolution === "rename" && (!String(name || "").trim() || String(name).trim().length > 200)) {
    throw new Error("Enter a new preset name (up to 200 characters).");
  }

  const copy = JSON.parse(JSON.stringify(preset));
  if (resolution === "replace") return copy;
  if (resolution === "rename") copy.name = String(name).trim();

  const occupied = usedIds instanceof Set ? usedIds : new Set(usedIds || []);
  let newId = "";
  for (let attempt = 0; attempt < 20; attempt += 1) {
    newId = `import-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}-${attempt}`;
    if (!occupied.has(newId)) break;
    newId = "";
  }
  if (!newId) throw new Error("Could not generate a unique preset identity.");
  copy.id = newId;
  return copy;
}
