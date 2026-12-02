import test from "node:test";
import assert from "node:assert/strict";
import { validatePreset } from "../src/presets/preset-validator";
import { WarpEngine } from "../src/engines/warp-engine";
import { TypographyEngine } from "../src/engines/typography-engine";
import { filterTextLayers, createTextLayerDuplicates } from "../src/core/photoshop-adapter";
import fs from "node:fs";
import path from "node:path";

test("preset validator rejects missing required fields", () => {
  assert.throws(() => validatePreset({}), /Preset must be a JSON object|Preset id is required/);
});

test("preset validator normalizes numeric warp and style values", () => {
  const preset = validatePreset({
    id: "test",
    name: "Test",
    category: "Comic SFX",
    font: { family: "Impact" },
    warp: { style: "arch", bend: 999, horizontalDistortion: -999, verticalDistortion: 12 },
  });
  assert.equal(preset.warp.bend, 100);
  assert.equal(preset.warp.horizontalDistortion, -100);
  assert.equal(preset.typography.size, 120);
});

test("warp engine clamps values and rejects unknown native styles", () => {
  class AdapterStub {
    setWarp = () => Promise.resolve(1);
  }
  const engine = new WarpEngine(new AdapterStub() as any);
  assert.equal(engine.normalize({ style: "unknown" as any, bend: 140, horizontalDistortion: -140, verticalDistortion: 60, direction: "horizontal" }).style, "none");
  assert.equal(engine.normalize({ style: "arc", bend: 140, horizontalDistortion: -140, verticalDistortion: 60, direction: "horizontal" }).bend, 100);
});

test("typography engine clamps size and tracking", () => {
  class AdapterStub {
    setSelectedTextStyle = () => Promise.resolve(1);
  }
  const engine = new TypographyEngine(new AdapterStub() as any);
  assert.deepEqual(engine.normalize({ size: 999999, tracking: -5000 }), { font: undefined, size: 5400, tracking: -1000, leading: undefined, horizontalScale: undefined, verticalScale: undefined, fill: undefined, stroke: undefined, shadow: undefined });
});

test("typography engine preserves stroke and shadow enabled flags", () => {
  class AdapterStub {
    setSelectedTextStyle = (config: any) => Promise.resolve(config);
  }
  const engine = new TypographyEngine(new AdapterStub() as any);
  const stroke = { enabled: false, color: "#000000", width: 7 };
  const shadow = { enabled: true, color: "#ff0000", distance: 10, angle: 135, blur: 8, opacity: 85 };
  const normalized = engine.normalize({ stroke, shadow });
  assert.deepEqual(normalized.stroke, stroke);
  assert.deepEqual(normalized.shadow, shadow);
});

test("all DOM IDs referenced by src/main.ts exist in index.html", () => {
  const root = path.resolve(__dirname, "..");
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  const main = fs.readFileSync(path.join(root, "src", "main.ts"), "utf8");
  const htmlIds = new Set(Array.from(html.matchAll(/\bid="([^"]+)"/g), (match) => match[1]));
  const referencedIds = new Set<string>();
  for (const match of main.matchAll(/(?:getRequiredElement|getOptionalElement|byId)<[^>]*>\("([^"]+)"\)|(?:getRequiredElement|getOptionalElement|byId)\("([^"]+)"\)/g)) {
    referencedIds.add(match[1] || match[2]);
  }
  for (const match of main.matchAll(/bind(?:Click|Input)\("([^"]+)"/g)) referencedIds.add(match[1]);
  for (const id of referencedIds) assert.ok(htmlIds.has(id), `Missing HTML element #${id}`);
});

test("manifest is valid for Photoshop UXP 24.2+", () => {
  const root = path.resolve(__dirname, "..");
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
  const html = fs.readFileSync(path.join(root, manifest.main), "utf8");
  assert.equal(manifest.main, "index.html");
  assert.equal(manifest.manifestVersion, 5);
  assert.equal(manifest.host.app, "PS");
  assert.equal(manifest.host.minVersion, "24.2");
  assert.ok(manifest.entrypoints.some((entry: any) => entry.type === "panel" && entry.id === "tekstPanel"));
  assert.equal(manifest.requiredPermissions.localFileSystem, "request");
  const scriptTags = Array.from(html.matchAll(/<script\b([^>]*)>/gi));
  assert.ok(scriptTags.length > 0, "HTML must load the plugin bundle");
  for (const [, attributes] of scriptTags) {
    assert.match(attributes, /\bsrc\s*=\s*["'][^"']+["']/i, "UXP HTML must not contain inline scripts");
  }
});

test("preset validator rejects prototype objects and unsafe deserialization", () => {
  const safe = Object.create(null);
  safe.id = "prototype-safe";
  safe.name = "Safe";
  safe.category = "Comic SFX";
  safe.font = { family: "Impact" };
  safe.warp = { style: "arch" };
  assert.throws(() => validatePreset(safe), /Preset must be a JSON object/);

  const preset = validatePreset({
    id: "x",
    name: "X",
    category: "Comic SFX",
    font: { family: "Impact" },
    warp: { style: "arch", bend: Number.NaN },
  });
  assert.equal(preset.warp.bend, 0);
});

test("filterTextLayers handles empty and mixed selections", () => {
  assert.deepEqual(filterTextLayers([]), []);
  const text = { kind: "text", textItem: {} };
  const image = { kind: "image", textItem: null };
  assert.deepEqual(filterTextLayers([text, image]), [text]);
});

test("duplicate-before-apply creates copies only for text layers", () => {
  const text = { kind: "text", textItem: {}, duplicate: () => ({ kind: "text", textItem: {} }) };
  const image = { kind: "image", duplicate: () => ({ kind: "image" }) };
  assert.equal(createTextLayerDuplicates([text, image]).length, 1);
});

test("unsupported warp style is rejected and numeric values are clamped", () => {
  class AdapterStub {
    setWarp = () => Promise.resolve(1);
  }
  const engine = new WarpEngine(new AdapterStub() as any);
  assert.equal(engine.normalize({ style: "unknown" as any, bend: Number.POSITIVE_INFINITY, horizontalDistortion: -999, verticalDistortion: 999, direction: "horizontal" }).bend, 0);
  assert.equal(engine.normalize({ style: "arc", bend: 140, horizontalDistortion: -140, verticalDistortion: 60, direction: "horizontal" }).bend, 100);
});

test("preset import/export JSON roundtrip remains valid", () => {
  const preset = validatePreset({
    id: "roundtrip",
    name: "Round Trip",
    category: "Comic SFX",
    font: { family: "Impact" },
    warp: { style: "arch", bend: 32 },
  });
  const exported = JSON.stringify(preset);
  const imported = validatePreset(JSON.parse(exported));
  assert.equal(imported.id, "roundtrip");
  assert.equal(imported.warp.bend, 32);
});
