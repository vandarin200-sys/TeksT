import test from "node:test";
import assert from "node:assert/strict";
import { validatePreset } from "../src/presets/preset-validator";
import { WarpEngine } from "../src/engines/warp-engine";
import { TypographyEngine } from "../src/engines/typography-engine";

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
