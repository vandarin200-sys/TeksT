// Built-in SFX typography presets for TeksT. Each preset is a complete
// typography style (font, size, weight, tracking, color, stroke, warp) plus
// the display text it is meant for. Users can copy any preset into their own
// style library and edit it: the library only seeds the starting point.

export const SFX_CATEGORIES = [
  { id: "impact", label: "Impact" },
  { id: "explosion", label: "Explosion" },
  { id: "action", label: "Action" },
  { id: "motion", label: "Motion" },
  { id: "speed", label: "Speed" },
  { id: "energy", label: "Energy" },
  { id: "magic", label: "Magic" },
  { id: "horror", label: "Horror" },
  { id: "drama", label: "Drama" },
  { id: "environment", label: "Environment" },
  { id: "decorative", label: "Decorative" },
];

export const ENVELOPE_WARP_STYLES = [
  { id: "none", label: "None", photoshop: "warpNone" },
  { id: "arc", label: "Arc", photoshop: "warpArc" },
  { id: "arcLower", label: "Arc Lower", photoshop: "warpArcLower" },
  { id: "arcUpper", label: "Arc Upper", photoshop: "warpArcUpper" },
  { id: "arch", label: "Arch", photoshop: "warpArch" },
  { id: "bulge", label: "Bulge", photoshop: "warpBulge" },
  { id: "shellLower", label: "Shell Lower", photoshop: "warpShellLower" },
  { id: "shellUpper", label: "Shell Upper", photoshop: "warpShellUpper" },
  { id: "flag", label: "Flag", photoshop: "warpFlag" },
  { id: "wave", label: "Wave", photoshop: "warpWave" },
  { id: "fish", label: "Fish", photoshop: "warpFish" },
  { id: "rise", label: "Rise", photoshop: "warpRise" },
  { id: "fisheye", label: "Fisheye", photoshop: "warpFisheye" },
  { id: "inflate", label: "Inflate", photoshop: "warpInflate" },
  { id: "squeeze", label: "Squeeze", photoshop: "warpSqueeze" },
  { id: "twist", label: "Twist", photoshop: "warpTwist" },
];

export const normalizeEnvelopeWarp = (warp) => {
  if (!warp || typeof warp !== "object") return null;
  const mapped = ENVELOPE_WARP_STYLES.find((item) =>
    item.id === warp.warpStyle || item.photoshop === warp.warpStyle
  );
  return {
    ...warp,
    warpStyle: mapped ? mapped.photoshop : "warpNone",
  };
};

const BASE_TEXT_STYLE = {
  fontPostScriptName: "Arial Black",
  fontName: "Arial Black",
  fontStyleName: "Regular",
  fontScript: 0,
  fontTechnology: 1,
  fontAvailable: true,
  size: 120,
  impliedFontSize: 120,
  horizontalScale: 100,
  verticalScale: 100,
  autoLeading: true,
  tracking: 0,
  baselineShift: 0,
  impliedBaselineShift: 0,
  autoKern: "metricsKern",
  fontCaps: "normal",
  digitSet: "defaultDigits",
  diacXOffset: 0,
  markYDistFromBaseline: 100,
  otbaseline: "normal",
  ligature: true,
  altligature: false,
  connectionForms: false,
  contextualLigatures: true,
  baselineDirection: "withStream",
  color: { red: 0, green: 0, blue: 0 },
};

const BASE_PARAGRAPH = {
  burasagari: "burasagariNone",
  singleWordJustification: "justifyAll",
  justificationMethodType: "justifMethodAutomatic",
  textEveryLineComposer: false,
  alignment: "center",
  hangingRoman: true,
  hyphenate: true,
};

const BASE_LAYER_TEXT = {
  textGridding: "none",
  orientation: "horizontal",
  antiAlias: "antiAliasSmooth",
};

const BASE_STROKE = {
  enabled: false,
  size: 0,
  opacity: 100,
  position: "outer",
  color: { r: 255, g: 255, b: 255 },
};

const makeStyle = (options) => {
  const text = String(options.text || "");
  const textStyleOptions = { ...(options.textStyle || {}) };
  const nestedStroke = textStyleOptions.stroke;
  delete textStyleOptions.stroke;
  const textStyle = { ...BASE_TEXT_STYLE, ...textStyleOptions };
  const layerText = {
    ...BASE_LAYER_TEXT,
    textStyleRange: [{ from: 0, to: text.length, textStyle }],
    paragraphStyleRange: [{ from: 0, to: text.length, paragraphStyle: { ...BASE_PARAGRAPH, ...(options.paragraphStyle || {}) } }],
  };
  if (options.warp) layerText.warp = normalizeEnvelopeWarp(options.warp);
  return {
    textProps: { layerText, typeUnit: "pixelsUnit" },
    stroke: { ...BASE_STROKE, ...(nestedStroke || {}), ...(options.stroke || {}) },
  };
};

const preset = (id, name, category, text, textStyle, extra) => ({
  id,
  name,
  category,
  text: String(text || ""),
  style: makeStyle({
    text: String(text || ""),
    textStyle: { ...BASE_TEXT_STYLE, ...textStyle },
    paragraphStyle: { ...BASE_PARAGRAPH, ...(extra && extra.paragraphStyle) },
    stroke: extra && extra.stroke,
    warp: extra && extra.warp,
  }),
});

export const BUILT_IN_SFX_PRESETS = [
  preset("sfx-boom", "BOOM!", "impact", "BOOM!", { size: 180, color: { red: 0, green: 0, blue: 0 }, stroke: { enabled: true, size: 12, color: { r: 255, g: 255, b: 255 } } }, { warp: { warpStyle: "arch", warpValue: 40, warpPerspective: 0, warpPerspectiveOther: 0, xx: 0, xy: 0, yx: 0, yy: 0, tx: 0, ty: 0, bend: 0, distortHorizontal: 0, distortVertical: 0 } }),
  preset("sfx-crash", "CRASH!", "explosion", "CRASH!", { size: 160, color: { red: 0, green: 0, blue: 0 }, stroke: { enabled: true, size: 14, color: { r: 255, g: 255, b: 255 } } }, { warp: { warpStyle: "wave", warpValue: 60, warpPerspective: 0, warpPerspectiveOther: 0, xx: 0, xy: 0, yx: 0, yy: 0, tx: 0, ty: 0, bend: 0, distortHorizontal: 0, distortVertical: 0 } }),
  preset("sfx-pow", "POW!", "impact", "POW!", { size: 170, color: { red: 0, green: 0, blue: 0 }, stroke: { enabled: true, size: 12, color: { r: 255, g: 255, b: 255 } } }, { warp: { warpStyle: "fan", warpValue: 30, warpPerspective: 0, warpPerspectiveOther: 0, xx: 0, xy: 0, yx: 0, yy: 0, tx: 0, ty: 0, bend: 0, distortHorizontal: 0, distortVertical: 0 } }),
  preset("sfx-slash", "SLASH!", "action", "SLASH!", { size: 150, color: { red: 0, green: 0, blue: 0 }, stroke: { enabled: true, size: 10, color: { r: 255, g: 255, b: 255 } } }, { warp: { warpStyle: "squeeze", warpValue: 25, warpPerspective: 0, warpPerspectiveOther: 0, xx: 0, xy: 0, yx: 0, yy: 0, tx: 0, ty: 0, bend: 0, distortHorizontal: 0, distortVertical: 0 } }),
  preset("sfx-whoosh", "WHOOSH!", "motion", "WHOOSH!", { size: 140, color: { red: 0, green: 0, blue: 0 }, stroke: { enabled: true, size: 8, color: { r: 255, g: 255, b: 255 } } }, { warp: { warpStyle: "fish", warpValue: 20, warpPerspective: 0, warpPerspectiveOther: 0, xx: 0, xy: 0, yx: 0, yy: 0, tx: 0, ty: 0, bend: 0, distortHorizontal: 0, distortVertical: 0 } }),
  preset("sfx-bang", "BANG!", "impact", "BANG!", { size: 165, color: { red: 0, green: 0, blue: 0 }, stroke: { enabled: true, size: 11, color: { r: 255, g: 255, b: 255 } } }, { warp: { warpStyle: "twist", warpValue: 35, warpPerspective: 0, warpPerspectiveOther: 0, xx: 0, xy: 0, yx: 0, yy: 0, tx: 0, ty: 0, bend: 0, distortHorizontal: 0, distortVertical: 0 } }),
  preset("sfx-kaboom", "KABOOM!", "explosion", "KABOOM!", { size: 200, color: { red: 0, green: 0, blue: 0 }, stroke: { enabled: true, size: 16, color: { r: 255, g: 255, b: 255 } } }, { warp: { warpStyle: "inflate", warpValue: 70, warpPerspective: 0, warpPerspectiveOther: 0, xx: 0, xy: 0, yx: 0, yy: 0, tx: 0, ty: 0, bend: 0, distortHorizontal: 0, distortVertical: 0 } }),
  preset("sfx-zap", "ZAP!", "energy", "ZAP!", { size: 145, color: { red: 0, green: 0, blue: 0 }, stroke: { enabled: true, size: 6, color: { r: 255, g: 255, b: 255 } } }, { warp: { warpStyle: "wave", warpValue: 15, warpPerspective: 0, warpPerspectiveOther: 0, xx: 0, xy: 0, yx: 0, yy: 0, tx: 0, ty: 0, bend: 0, distortHorizontal: 0, distortVertical: 0 } }),
  preset("sfx-thud", "THUD!", "environment", "THUD!", { size: 155, color: { red: 0, green: 0, blue: 0 }, stroke: { enabled: true, size: 9, color: { r: 255, g: 255, b: 255 } } }, { warp: { warpStyle: "shellLower", warpValue: 10, warpPerspective: 0, warpPerspectiveOther: 0, xx: 0, xy: 0, yx: 0, yy: 0, tx: 0, ty: 0, bend: 0, distortHorizontal: 0, distortVertical: 0 } }),
  preset("sfx-smash", "SMASH!", "impact", "SMASH!", { size: 175, color: { red: 0, green: 0, blue: 0 }, stroke: { enabled: true, size: 13, color: { r: 255, g: 255, b: 255 } } }, { warp: { warpStyle: "bulge", warpValue: 45, warpPerspective: 0, warpPerspectiveOther: 0, xx: 0, xy: 0, yx: 0, yy: 0, tx: 0, ty: 0, bend: 0, distortHorizontal: 0, distortVertical: 0 } }),
];

export const getBuiltInSfxPresets = () => BUILT_IN_SFX_PRESETS;

export const getSfxPresetById = (id) => BUILT_IN_SFX_PRESETS.find((presetItem) => presetItem.id === id) || null;

export const getSfxPresetsByCategory = (categoryId) => BUILT_IN_SFX_PRESETS.filter((presetItem) => presetItem.category === categoryId);

export const buildSfxStyle = (presetItem) => presetItem ? presetItem.style : null;

export const buildBuiltInSfxLibrary = () => {
  const styles = BUILT_IN_SFX_PRESETS.map((presetItem) => ({
    id: presetItem.id,
    name: presetItem.name,
    folder: "tekst-sfx",
    category: "sfx",
    sfxPresetId: presetItem.id,
    prefixes: ["SFX: "],
    textProps: presetItem.style.textProps,
    stroke: presetItem.style.stroke,
    sizePresets: [Number(presetItem.style.textProps.layerText.textStyleRange[0].textStyle.size) || 120],
    autoSizeByPageWidth: false,
    sizePresetDefaultIndex: 0,
    sizePresetMinWidths: [null],
    punctuationOnlyScale: 1,
    bubbleType: "",
    edited: Date.now(),
  }));
  const folders = [{ id: "tekst-sfx", name: "SFX", parentId: null, order: 0 }];
  return { styles, folders, openFolders: ["tekst-sfx"] };
};
