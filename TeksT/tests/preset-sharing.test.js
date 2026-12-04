import assert from "node:assert/strict";
import test from "node:test";
import {
  buildPresetSharePackage,
  createImportResolution,
  MAX_PRESET_SHARE_BYTES,
  parsePresetShareFile
} from "../js/preset-sharing.js";
import {
  applyImportedPresetChanges,
  getAllPresets,
  loadBuiltInPresets
} from "../js/preset-manager.js";

const storageData = new Map();
globalThis.window = {
  localStorage: {
    getItem: (key) => (storageData.has(key) ? storageData.get(key) : null),
    setItem: (key, value) => storageData.set(key, value)
  }
};

const samplePreset = (overrides = {}) => ({
  id: "shared-preset-1",
  name: "Shared Style",
  category: "comic",
  typography: { fontFamily: "Caveat", fontPostScript: "Caveat-Regular" },
  warp: { style: "arc", mode: "native" },
  fill: { type: "gradient", stops: [{ position: 0, color: "#123456" }] },
  stroke: { enabled: true, multiStroke: true, secondaryWidth: 12 },
  shadow: { dropShadow: { enabled: true, distance: 5 } },
  effects: { bevelEmboss: { enabled: true, size: 3 } },
  texture: { patternId: "paper-01" },
  futureConfig: { preserved: ["unknown", "settings"] },
  isCustom: true,
  ...overrides
});

test("sharing package preserves preset configuration and metadata without mutating source", () => {
  const preset = samplePreset();
  const result = parsePresetShareFile(JSON.stringify(buildPresetSharePackage([preset], {
    exportedAt: "2025-01-02T03:04:05.000Z",
    pluginVersion: "1.0.0",
    author: "Preset Curator"
  })));

  assert.equal(preset.isCustom, true);
  assert.equal(result.records[0].preset.isCustom, undefined);
  assert.deepEqual(result.records[0].preset.futureConfig, { preserved: ["unknown", "settings"] });
  assert.deepEqual(result.records[0].preset.texture, { patternId: "paper-01" });
  assert.equal(result.records[0].metadata.author, "Preset Curator");
  assert.equal(result.records[0].metadata.createdAt, "2025-01-02T03:04:05.000Z");
  assert.equal(result.records[0].metadata.createdAtEstimated, true);
  assert.equal(result.records[0].metadata.exportedAt, "2025-01-02T03:04:05.000Z");
  assert.equal(result.records[0].preset.id, preset.id);
});

test("legacy single and array exports remain importable; names do not define duplicates", () => {
  const first = samplePreset({ id: "first" });
  const second = samplePreset({ id: "second" });
  const result = parsePresetShareFile(JSON.stringify([first, second]));

  assert.equal(result.isLegacy, true);
  assert.equal(result.records.length, 2);
  assert.notEqual(result.records[0].preset.id, result.records[1].preset.id);
  assert.equal(parsePresetShareFile(JSON.stringify(first)).records.length, 1);
});

test("newer format and plugin versions are reported without dropping unknown fields", () => {
  const source = buildPresetSharePackage([samplePreset()]);
  source.formatVersion = 2;
  source.pluginVersion = "2.1.0";
  source.presets[0].preset.futureFlag = { enabled: true };
  const result = parsePresetShareFile(JSON.stringify(source));

  assert.equal(result.isNewerFormat, true);
  assert.equal(result.isNewerPlugin, true);
  assert.deepEqual(result.records[0].preset.futureFlag, { enabled: true });
});

test("malformed, unsafe, duplicate-identity and oversized files are rejected", () => {
  assert.throws(() => parsePresetShareFile("{broken"), /valid JSON/);
  assert.throws(() => parsePresetShareFile(JSON.stringify([
    samplePreset(),
    samplePreset({ name: "Different label" })
  ])), /duplicate preset identity/);
  assert.throws(() => parsePresetShareFile('{"__proto__":{"polluted":true}}'), /unsafe property/);
  assert.throws(() => parsePresetShareFile(" ".repeat(MAX_PRESET_SHARE_BYTES + 1)), /5 MB/);
});

test("duplicate resolution keeps replace identity and assigns new identity for copies", () => {
  const preset = samplePreset();
  const occupied = new Set([preset.id]);
  const replacement = createImportResolution(preset, "replace", "", occupied);
  const copy = createImportResolution(preset, "keep-both", "", occupied);
  const renamed = createImportResolution(preset, "rename", "Renamed Style", occupied);

  assert.equal(replacement.id, preset.id);
  assert.notEqual(copy.id, preset.id);
  assert.notEqual(renamed.id, preset.id);
  assert.equal(renamed.name, "Renamed Style");
  assert.equal(createImportResolution(preset, "skip", "", occupied), null);
});

test("import writes replace built-ins as overrides and add new presets to custom storage", async () => {
  const builtIns = await loadBuiltInPresets();
  const original = builtIns[0];
  const replacement = { ...original, name: "Imported Built-in", isCustom: true };
  applyImportedPresetChanges([{ preset: replacement, replace: true }], builtIns);
  assert.equal(getAllPresets(builtIns).find((item) => item.id === original.id).name, "Imported Built-in");

  const added = { ...original, id: "imported-custom-test", name: "Imported Custom" };
  applyImportedPresetChanges([{ preset: added, replace: false }], builtIns);
  assert.equal(getAllPresets(builtIns).find((item) => item.id === added.id).isCustom, true);

  const before = storageData.get("tekst.customPresets.v1");
  assert.throws(
    () => applyImportedPresetChanges([{ preset: added, replace: false }], builtIns),
    /already exists/
  );
  assert.equal(storageData.get("tekst.customPresets.v1"), before);
});
