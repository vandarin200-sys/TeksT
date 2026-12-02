const assert = require('assert');
const fs = require('fs');
const path = require('path');
const babel = require('@babel/core');

const loadSourceModule = (relativePath) => {
  const filename = path.resolve(__dirname, '..', relativePath);
  const code = babel.transformSync(fs.readFileSync(filename, 'utf8'), {
    filename,
    babelrc: false,
    configFile: false,
    presets: ['@babel/preset-react'],
    plugins: ['@babel/plugin-transform-modules-commonjs'],
  }).code;
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', code)(require, mod, mod.exports);
  return mod.exports;
};

const sfx = loadSourceModule('app_src/sfxPresets.js');
const presets = sfx.getBuiltInSfxPresets();

assert.strictEqual(presets.length, 10);
assert.strictEqual(sfx.SFX_CATEGORIES.length, 11);

presets.forEach((item) => {
  assert.strictEqual(item.style.stroke.enabled, true);
  assert.strictEqual(item.style.stroke.size > 0, true);
  assert.strictEqual(item.style.textProps.layerText.warp.warpStyle.startsWith('warp'), true);
});

const boom = sfx.getSfxPresetById('sfx-boom');
assert.strictEqual(boom.style.textProps.layerText.warp.warpStyle, 'warpArch');

const library = sfx.buildBuiltInSfxLibrary();
assert.strictEqual(library.styles.length, presets.length);
assert.strictEqual(library.folders[0].id, 'tekst-sfx');
assert.strictEqual(library.styles.every((style) => style.category === 'sfx'), true);

const serialized = loadSourceModule('app_src/librarySerialization.js');
const roundTrip = serialized.serializeStyle(library.styles[0]);
assert.strictEqual(roundTrip.category, 'sfx');
assert.strictEqual(roundTrip.sfxPresetId, 'sfx-boom');

console.log('SFX preset tests passed');
