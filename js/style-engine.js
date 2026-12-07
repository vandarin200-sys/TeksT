const __clone = (v)=>{try{return structuredClone(v);}catch(_){try{return JSON.parse(JSON.stringify(v));}catch(__){return v;}}}
/**
 * TeksT Style Engine
 * Applies non-destructive typography attributes and Layer Effects (Gradient Overlay,
 * Color Overlay, Stroke, Drop Shadow, Inner Shadow, Outer Glow, Inner Glow, Bevel & Emboss, Satin)
 * while keeping the Photoshop text layer 100% editable.
 */

const _uxpRequire = (name) => {
  try {
    const nativeRequire = typeof globalThis !== "undefined" ? globalThis.require : null;
    if (typeof nativeRequire === "function") return nativeRequire(name);
    if (typeof window !== "undefined" && typeof window.require === "function") return window.require(name);
  } catch (_) {}
  return {};
};
const { action, constants, app } = _uxpRequire("photoshop");
import { selectLayerById, duplicateTextLayerNonDestructive } from "./photoshop.js";
import { isVariableFontDependency } from "./font-dependencies.js";

function hexToRgb(hex) {
  const clean = String(hex || "#FFFFFF").replace("#", "");
  const full = clean.length === 3
    ? clean.split("").map((c) => c + c).join("")
    : clean.padEnd(6, "0").slice(0, 6);
  const num = parseInt(full, 16);
  return {
    red: (num >> 16) & 255,
    green: (num >> 8) & 255,
    blue: num & 255
  };
}

function psColor(hex) {
  const { red, green, blue } = hexToRgb(hex);
  return { _obj: "RGBColor", red, green, blue };
}

function buildGradientDescriptor(fill) {
  const stops = Array.isArray(fill?.stops) && fill.stops.length >= 2
    ? fill.stops
    : [
        { position: 0, color: "#FFF23B" },
        { position: 100, color: "#E51919" }
      ];

  return {
    _obj: "gradientClassEvent",
    name: "TeksT Gradient",
    gradientForm: { _enum: "gradientForm", _value: "customStops" },
    interfaceIconFrameDimmed: 4096,
    colors: stops.map((stop) => ({
      _obj: "colorStop",
      color: psColor(stop.color),
      type: { _enum: "colorStopType", _value: "userStop" },
      location: Math.round((stop.position / 100) * 4096),
      midpoint: 50
    })),
    transparency: [
      { _obj: "transferSpec", opacity: { _unit: "percentUnit", _value: 100 }, location: 0, midpoint: 50 },
      { _obj: "transferSpec", opacity: { _unit: "percentUnit", _value: 100 }, location: 4096, midpoint: 50 }
    ]
  };
}

function normalizeFontName(name) {
  return String(name || "")
    .replace(/[^a-z0-9]/gi, "")
    .toLowerCase();
}

function fontsReadBackMatch(applied, expected) {
  const a = normalizeFontName(applied);
  const b = normalizeFontName(expected);
  if (!a || !b) return false;
  return a === b || a.indexOf(b) === 0 || b.indexOf(a) === 0;
}

/**
 * Finds the real Photoshop font entry behind a preset font name, so the font
 * can be set with the exact PostScript + family + style triple Photoshop
 * expects. Older builds only accept one of the two names.
 */
function resolveFontDescriptor(postScriptOrFamily, familyHint, availableFontsSet, requireExactPostScript, preferredStyle) {
  const wanted = String(postScriptOrFamily || familyHint || "").trim();
  if (!wanted) return null;

  let installedFonts = [];
  try {
    installedFonts = (app && app.fonts) || [];
  } catch (_) {
    installedFonts = [];
  }

  const lower = wanted.toLowerCase();
  const norm = normalizeFontName(wanted);
  const find = (test) => {
    for (const font of installedFonts) {
      try {
        if (test(font)) return font;
      } catch (_) {}
    }
    return null;
  };

  const exactPostScriptMatch = find(
    (font) => normalizeFontName(font.postScriptName || font.postScript) === norm
  );
  const familyMatch = (font) =>
    String(font.family || font.name || "").toLowerCase() === String(familyHint || "").toLowerCase() ||
    normalizeFontName(font.family || font.name) === normalizeFontName(familyHint);
  const preferredStyleMatch = preferredStyle
    ? find((font) => familyMatch(font) && normalizeFontName(font.style) === normalizeFontName(preferredStyle))
    : null;
  const match = exactPostScriptMatch || (!requireExactPostScript
    ? preferredStyleMatch ||
      find((font) => String(font.family || font.name || "").toLowerCase() === lower) ||
      find((font) => normalizeFontName(font.family || font.name) === norm) ||
      find(familyMatch)
    : null);

  if (match) {
    return {
      postScript: match.postScriptName || match.postScript || wanted,
      family: match.family || match.name || familyHint || wanted,
      style: preferredStyle || match.style || "Regular",
      installed: true
    };
  }

  const knownInSet = Boolean(
    availableFontsSet &&
      [...availableFontsSet].some((value) =>
        normalizeFontName(value) === norm ||
        (!requireExactPostScript && normalizeFontName(value) === normalizeFontName(familyHint))
      )
  );
  const styleSeparator = wanted.lastIndexOf("-");
  const style = styleSeparator > 0 ? wanted.slice(styleSeparator + 1) : "Regular";

  return {
    postScript: wanted,
    family: familyHint || wanted,
    style,
    installed: knownInSet
  };
}

/**
 * Descriptor fallback used when the DOM setters do not reach Photoshop.
 * Setting the "textStyle" property with only the changed members keeps the
 * rest of the text style (and the warp) intact.
 */
async function setTextStyleProperty(properties) {
  await action.batchPlay(
    [
      {
        _obj: "set",
        _target: [
          { _ref: "property", _property: "textStyle" },
          { _ref: "textLayer", _enum: "ordinal", _value: "targetEnum" }
        ],
        to: { _obj: "textStyle", styleSheetHasParent: true, ...properties },
        _options: { dialogOptions: "dontDisplay" }
      }
    ],
    {}
  );
}

/**
 * Applies typography while keeping the text editable.
 *
 * Font/size live on textItem.characterStyle in the UXP DOM (the legacy
 * textItem.font / textItem.size aliases are no-ops on current builds), so both
 * are written and then verified by reading the value back. If Photoshop did
 * not take the change, the same values are sent through a textStyle
 * descriptor. A font is never silently skipped: when it cannot be applied the
 * result says so and the caller reports it.
 */
export async function applyTypographyToLayer(layer, typography, availableFontsSet) {
  if (!typography) return { fontMissing: false, fontApplied: false, scale: 1 };

  let textItem = null;
  try {
    textItem = layer.textItem || null;
  } catch (_) {
    textItem = null;
  }
  if (!textItem) return { fontMissing: false, fontApplied: false, scale: 1 };

  const character = textItem.characterStyle || null;
  const paragraph = textItem.paragraphStyle || null;

  const readNumber = (target, key) => {
    if (!target) return 0;
    try {
      const value = Number(target[key]);
      return Number.isFinite(value) ? value : 0;
    } catch (_) {
      return 0;
    }
  };

  let currentSize = readNumber(character, "size") || readNumber(textItem, "size");
  const presetSize = Number(typography.fontSize || 72) || 72;
  const documentResolution = Number(app && app.activeDocument && app.activeDocument.resolution);
  const resolutionScale = documentResolution > 0 ? documentResolution / 72 : 1;
  const appliedSize = presetSize > 0 ? presetSize * resolutionScale : currentSize || 72;
  const scale = Math.max(0.25, Math.min(3, appliedSize / (presetSize * resolutionScale)));

  const setOn = (target, key, value) => {
    if (!target) return false;
    try {
      target[key] = value;
      return true;
    } catch (_) {
      return false;
    }
  };

  const requestedFont = typography.fontPostScript || typography.fontFamily;
  const variableDependency = isVariableFontDependency(typography);
  const requestedStyle = String(typography.fontPostScript || "").split("-").pop();
  const descriptor = resolveFontDescriptor(
    requestedFont,
    typography.fontFamily,
    availableFontsSet,
    Boolean(typography.fontPostScript) && !variableDependency,
    variableDependency ? requestedStyle : ""
  );

  const readFont = () => {
    try {
      return String((character && character.font) || textItem.font || "");
    } catch (_) {
      return "";
    }
  };

  let appliedFont = readFont();
  let fontApplied = false;

  const expectsPostScript = Boolean(typography.fontPostScript);
  const matchesRequestedFont = (font) => {
    if (!font) return false;
    return expectsPostScript && !variableDependency
      ? normalizeFontName(font) === normalizeFontName(descriptor.postScript)
      : fontsReadBackMatch(font, descriptor.postScript) || fontsReadBackMatch(font, descriptor.family);
  };

  if (descriptor && descriptor.installed) {
    const candidates = [descriptor.postScript];
    if (descriptor.family && normalizeFontName(descriptor.family) !== normalizeFontName(descriptor.postScript)) {
      candidates.push(descriptor.family);
    }

    for (const candidate of candidates) {
      if (fontApplied) break;
      setOn(character, "font", candidate);
      setOn(textItem, "font", candidate);
      appliedFont = readFont();
      fontApplied = matchesRequestedFont(appliedFont);
    }

    // Always send the descriptor as well. On some builds the characterStyle
    // setter accepts the value without committing it to the document, and this
    // descriptor is the method Photoshop documents for changing a text font.
    try {
      await setTextStyleProperty({
        fontPostScriptName: descriptor.postScript,
        fontName: descriptor.family,
        fontStyleName: descriptor.style,
        fontAvailable: true
      });
    } catch (_) {
      // DOM write above may still have taken effect.
    }

    const readAfter = readFont();
    if (readAfter) appliedFont = readAfter;
    fontApplied = fontApplied || matchesRequestedFont(appliedFont);
  }

  // Metrics: write the character style first (current API), then the legacy
  // textItem aliases for older builds.
  setOn(character, "size", appliedSize);
  setOn(textItem, "size", appliedSize);
  if (typeof typography.tracking === "number") {
    setOn(character, "tracking", typography.tracking);
    setOn(textItem, "tracking", typography.tracking);
  }
  if (typeof typography.horizontalScale === "number") {
    setOn(character, "horizontalScale", typography.horizontalScale);
    setOn(textItem, "horizontalScale", typography.horizontalScale);
  }
  if (typeof typography.verticalScale === "number") {
    setOn(character, "verticalScale", typography.verticalScale);
    setOn(textItem, "verticalScale", typography.verticalScale);
  }
  const enumProperties = {
    autoKerning: constants && constants.AutoKernType,
    capitalization: constants && constants.TextCase,
    baseline: constants && constants.Baseline,
    antiAliasMethod: constants && constants.AntiAlias,
    underline: constants && constants.Underline,
    strikeThrough: constants && constants.StrikeThrough
  };
  for (const key of Object.keys(enumProperties)) {
    const value = key === "capitalization" && typography.capitalization === undefined &&
      typeof typography.allCaps === "boolean"
      ? (typography.allCaps ? "ALLCAPS" : "NORMAL")
      : typography[key];
    if (value === undefined) continue;
    const enumValue = enumProperties[key] && enumProperties[key][String(value).toUpperCase()];
    setOn(character, key, enumValue !== undefined ? enumValue : value);
  }
  for (const key of ["fauxBold", "fauxItalic", "ligatures"]) {
    if (typography[key] !== undefined) setOn(character, key, typography[key]);
  }
  if (typeof typography.baselineShift === "number") {
    setOn(character, "baselineShift", typography.baselineShift * resolutionScale);
  }
  if (typeof typography.useAutoLeading === "boolean") {
    setOn(character, "useAutoLeading", typography.useAutoLeading);
    setOn(paragraph, "autoLeading", typography.useAutoLeading);
    setOn(textItem, "autoLeading", typography.useAutoLeading);
  }
  if (typeof typography.leading === "number" && typography.leading > 0) {
    if (typography.useAutoLeading !== true) {
      const leading = typography.useAutoLeading === false
        ? typography.leading * resolutionScale
        : Math.max(appliedSize, typography.leading * scale * resolutionScale);
      setOn(character, "leading", leading);
      setOn(paragraph, "autoLeading", false);
      setOn(paragraph, "leading", leading);
      setOn(textItem, "autoLeading", false);
      setOn(textItem, "leading", leading);
    }
  }

  // Verify the size landed; if not, send a textStyle descriptor as fallback.
  const readSize = () => readNumber(character, "size") || readNumber(textItem, "size");
  if (Math.abs(readSize() - appliedSize) > 0.5) {
    try {
      await setTextStyleProperty({ size: { _unit: "pointsUnit", _value: presetSize } });
    } catch (_) {
      // Size stays as it was; the preset still applies its other effects.
    }
  }

  return {
    fontMissing: Boolean(requestedFont) && !fontApplied,
    fontApplied,
    requestedFont,
    appliedFont,
    descriptor,
    appliedSize,
    scale
  };
}

export async function applyLayerEffectsToLayer(layer, config, scale = 1, options = {}) {
  // The effects descriptor targets "targetEnum", so the layer must be the
  // current selection. Apply already selects it; skip the extra round trip.
  if (!options.skipSelect) await selectLayerById(layer.id);
  const sizeScale = Number.isFinite(scale) && scale > 0 ? scale : 1;
  const scalePx = (value, fallback = 0, min = 0) => {
    const n = Number(value ?? fallback);
    const safe = Number.isFinite(n) ? n : fallback;
    return Math.max(min, Math.round(safe * sizeScale));
  };

  const fill = config.fill || { type: "solid", solidColor: "#FFFFFF" };
  const stroke = config.stroke || { enabled: false };
  const drop = config.shadow?.dropShadow || { enabled: false };
  const innerShadow = config.shadow?.innerShadow || { enabled: false };
  const fx = config.effects || {};

  const layerEffectsPayload = {
    _obj: "layerEffects",
    scale: { _unit: "percentUnit", _value: 100 }
  };

  if (fill.type === "gradient") {
    layerEffectsPayload.gradientFill = {
      _obj: "gradientFill",
      enabled: true,
      mode: { _enum: "blendMode", _value: "normal" },
      opacity: { _unit: "percentUnit", _value: 100 },
      gradient: buildGradientDescriptor(fill),
      angle: { _unit: "angleUnit", _value: Number(fill.angle ?? -90) },
      type: { _enum: "gradientType", _value: fill.gradientType === "radial" ? "radial" : "linear" },
      reverse: false,
      align: true,
      scale: { _unit: "percentUnit", _value: 100 }
    };
  } else {
    layerEffectsPayload.solidFill = {
      _obj: "solidFill",
      enabled: true,
      mode: { _enum: "blendMode", _value: "normal" },
      opacity: { _unit: "percentUnit", _value: 100 },
      color: psColor(fill.solidColor || "#FFFFFF")
    };
  }

  if (stroke.enabled) {
    const strokePos =
      stroke.position === "inside"
        ? "insetFrame"
        : stroke.position === "center"
        ? "centeredFrame"
        : "outsetFrame";

    layerEffectsPayload.frameFX = {
      _obj: "frameFX",
      enabled: true,
      style: { _enum: "frameStyle", _value: strokePos },
      paintType: { _enum: "frameFill", _value: "solidColor" },
      mode: { _enum: "blendMode", _value: "normal" },
      opacity: { _unit: "percentUnit", _value: 100 },
      size: { _unit: "pixelsUnit", _value: scalePx(stroke.width, 6, 1) },
      color: psColor(stroke.color || "#000000")
    };
  }

  if (drop.enabled) {
    layerEffectsPayload.dropShadow = {
      _obj: "dropShadow",
      enabled: true,
      mode: { _enum: "blendMode", _value: "multiply" },
      color: psColor(drop.color || "#000000"),
      opacity: { _unit: "percentUnit", _value: Number(drop.opacity ?? 90) },
      useGlobalAngle: false,
      localLightingAngle: { _unit: "angleUnit", _value: Number(drop.angle ?? 135) },
      distance: { _unit: "pixelsUnit", _value: scalePx(drop.distance, 10, 0) },
      chokeMatte: { _unit: "pixelsUnit", _value: scalePx((Number(drop.spread ?? 0) / 100) * 15, 0, 0) },
      blur: { _unit: "pixelsUnit", _value: scalePx(drop.blur, 4, 0) },
      noise: { _unit: "percentUnit", _value: 0 }
    };
  }

  if (innerShadow.enabled) {
    layerEffectsPayload.innerShadow = {
      _obj: "innerShadow",
      enabled: true,
      mode: { _enum: "blendMode", _value: "normal" },
      color: psColor(innerShadow.color || "#FFFFFF"),
      opacity: { _unit: "percentUnit", _value: Number(innerShadow.opacity ?? 45) },
      useGlobalAngle: false,
      localLightingAngle: { _unit: "angleUnit", _value: Number(innerShadow.angle ?? -90) },
      distance: { _unit: "pixelsUnit", _value: scalePx(innerShadow.distance, 3, 0) },
      chokeMatte: { _unit: "pixelsUnit", _value: 0 },
      blur: { _unit: "pixelsUnit", _value: scalePx(innerShadow.blur, 2, 0) }
    };
  }

  if (fx.outerGlow?.enabled) {
    layerEffectsPayload.outerGlow = {
      _obj: "outerGlow",
      enabled: true,
      mode: { _enum: "blendMode", _value: "screen" },
      color: psColor(fx.outerGlow.color || "#38BDF8"),
      opacity: { _unit: "percentUnit", _value: Number(fx.outerGlow.opacity ?? 65) },
      blur: { _unit: "pixelsUnit", _value: scalePx(fx.outerGlow.size, 14, 1) }
    };
  }

  if (fx.innerGlow?.enabled) {
    layerEffectsPayload.innerGlow = {
      _obj: "innerGlow",
      enabled: true,
      mode: { _enum: "blendMode", _value: "screen" },
      color: psColor(fx.innerGlow.color || "#FFFFFF"),
      opacity: { _unit: "percentUnit", _value: Number(fx.innerGlow.opacity ?? 45) },
      blur: { _unit: "pixelsUnit", _value: scalePx(fx.innerGlow.size, 4, 1) }
    };
  }

  if (fx.bevelEmboss?.enabled) {
    layerEffectsPayload.bevelEmboss = {
      _obj: "bevelEmboss",
      enabled: true,
      bevelStyle: { _enum: "bevelEmbossStyle", _value: "innerBevel" },
      bevelTechnique: { _enum: "bevelTechnique", _value: "smooth" },
      strengthRatio: { _unit: "percentUnit", _value: Number(fx.bevelEmboss.depth ?? 130) },
      blur: { _unit: "pixelsUnit", _value: scalePx(fx.bevelEmboss.size, 5, 1) },
      localLightingAngle: { _unit: "angleUnit", _value: Number(fx.bevelEmboss.angle ?? 120) },
      localLightingAltitude: { _unit: "angleUnit", _value: 30 }
    };
  }

  if (fx.satin?.enabled) {
    layerEffectsPayload.chromeFX = {
      _obj: "chromeFX",
      enabled: true,
      mode: { _enum: "blendMode", _value: "multiply" },
      color: psColor(fx.satin.color || "#000000"),
      opacity: { _unit: "percentUnit", _value: Number(fx.satin.opacity ?? 30) },
      distance: { _unit: "pixelsUnit", _value: scalePx(fx.satin.distance, 6, 0) },
      blur: { _unit: "pixelsUnit", _value: scalePx(8, 8, 0) }
    };
  }

  await action.batchPlay(
    [
      {
        _obj: "set",
        _target: [
          { _ref: "property", _property: "layerEffects" },
          { _ref: "layer", _enum: "ordinal", _value: "targetEnum" }
        ],
        to: layerEffectsPayload,
        _options: { dialogOptions: "dontDisplay" }
      }
    ],
    {}
  );
}

/**
 * When multiStroke is enabled Photoshop's single-layer Stroke effect only
 * supports one frameFX. We keep everything editable by duplicating the text
 * layer and giving the copy the wide outer stroke. The caller groups this
 * extra layer together with the main text layer afterwards.
 */
export async function createMultiStrokeLayer(doc, baseLayer, config, scale = 1) {
  if (!config?.stroke?.enabled || !config?.stroke?.multiStroke) {
    return null;
  }
  const sizeScale = Number.isFinite(scale) && scale > 0 ? scale : 1;

  let outerLayer = null;
  try {
    outerLayer = await duplicateTextLayerNonDestructive(baseLayer, " [Outer Stroke]");
  } catch (_) {
    return null;
  }
  if (!outerLayer) return null;
  try {
    await outerLayer.move(baseLayer, constants.ElementPlacement.PLACEAFTER);
  } catch (error) {
    try {
      await outerLayer.delete();
    } catch (cleanupError) {
      console.warn("TeksT could not remove the unused outer-stroke layer:", cleanupError);
    }
    throw new Error(
      "Could not place the outer-stroke layer: " +
        (error && error.message ? error.message : String(error))
    );
  }

  await selectLayerById(outerLayer.id);
  try {
    await action.batchPlay(
    [
      {
        _obj: "set",
        _target: [
          { _ref: "property", _property: "layerEffects" },
          { _ref: "layer", _enum: "ordinal", _value: "targetEnum" }
        ],
        to: {
          _obj: "layerEffects",
          scale: { _unit: "percentUnit", _value: 100 },
          frameFX: {
            _obj: "frameFX",
            enabled: true,
            style: { _enum: "frameStyle", _value: "outsetFrame" },
            paintType: { _enum: "frameFill", _value: "solidColor" },
            mode: { _enum: "blendMode", _value: "normal" },
            opacity: { _unit: "percentUnit", _value: 100 },
            size: { _unit: "pixelsUnit", _value: Math.max(1, Math.round(Number(config.stroke.secondaryWidth || 14) * sizeScale)) },
            color: psColor(config.stroke.secondaryColor || "#FFFFFF")
          }
        },
        _options: { dialogOptions: "dontDisplay" }
      }
    ],
    {}
  );
  } catch (_) {
    // Layer effects are best-effort; the outer stroke layer still exists.
  }

  return outerLayer;
}

function rgbDescriptorToHex(colorObj, fallback = "#FFFFFF") {
  if (!colorObj) return fallback;
  const r = Math.max(0, Math.min(255, Math.round(colorObj.red ?? 255)));
  const g = Math.max(0, Math.min(255, Math.round(colorObj.grain ?? colorObj.green ?? 255)));
  const b = Math.max(0, Math.min(255, Math.round(colorObj.blue ?? 255)));
  return `#${[r, g, b].map((n) => n.toString(16).padStart(2, "0")).join("").toUpperCase()}`;
}

export function parseLayerEffectsDescriptorToStyle(layerEffects, baseConfig) {
  if (!layerEffects) return null;
  const next = __clone(baseConfig);

  if (layerEffects.gradientFill?.enabled) {
    const gf = layerEffects.gradientFill;
    const rawStops = gf.gradient?.colors || [];
    const stops = rawStops.length >= 2
      ? rawStops.map((s) => ({
          position: Math.round(((s.location ?? 0) / 4096) * 100),
          color: rgbDescriptorToHex(s.color, "#FFFFFF")
        }))
      : next.fill.stops;
    next.fill = {
      ...next.fill,
      type: "gradient",
      gradientType: gf.type?._value === "radial" ? "radial" : "linear",
      angle: Math.round(gf.angle?._value ?? -90),
      stops
    };
  } else if (layerEffects.solidFill?.enabled) {
    next.fill = {
      ...next.fill,
      type: "solid",
      solidColor: rgbDescriptorToHex(layerEffects.solidFill.color, next.fill.solidColor)
    };
  }

  if (layerEffects.frameFX) {
    next.stroke = {
      ...next.stroke,
      enabled: Boolean(layerEffects.frameFX.enabled),
      width: Math.round(layerEffects.frameFX.size?._value ?? next.stroke.width),
      color: rgbDescriptorToHex(layerEffects.frameFX.color, next.stroke.color),
      position:
        layerEffects.frameFX.style?._value === "insetFrame"
          ? "inside"
          : layerEffects.frameFX.style?._value === "centeredFrame"
          ? "center"
          : "outside"
    };
  }

  if (layerEffects.dropShadow) {
    next.shadow = {
      ...next.shadow,
      dropShadow: {
        ...next.shadow.dropShadow,
        enabled: Boolean(layerEffects.dropShadow.enabled),
        color: rgbDescriptorToHex(layerEffects.dropShadow.color, "#000000"),
        opacity: Math.round(layerEffects.dropShadow.opacity?._value ?? 90),
        angle: Math.round(layerEffects.dropShadow.localLightingAngle?._value ?? 135),
        distance: Math.round(layerEffects.dropShadow.distance?._value ?? 10),
        blur: Math.round(layerEffects.dropShadow.blur?._value ?? 4)
      }
    };
  }

  if (layerEffects.outerGlow) {
    next.effects.outerGlow = {
      ...next.effects.outerGlow,
      enabled: Boolean(layerEffects.outerGlow.enabled),
      color: rgbDescriptorToHex(layerEffects.outerGlow.color, "#38BDF8"),
      opacity: Math.round(layerEffects.outerGlow.opacity?._value ?? 65),
      size: Math.round(layerEffects.outerGlow.blur?._value ?? 14)
    };
  }

  if (layerEffects.innerGlow) {
    next.effects.innerGlow = {
      ...next.effects.innerGlow,
      enabled: Boolean(layerEffects.innerGlow.enabled),
      color: rgbDescriptorToHex(layerEffects.innerGlow.color, "#FFFFFF"),
      opacity: Math.round(layerEffects.innerGlow.opacity?._value ?? 45),
      size: Math.round(layerEffects.innerGlow.blur?._value ?? 4)
    };
  }

  if (layerEffects.bevelEmboss) {
    next.effects.bevelEmboss = {
      ...next.effects.bevelEmboss,
      enabled: Boolean(layerEffects.bevelEmboss.enabled),
      depth: Math.round(layerEffects.bevelEmboss.strengthRatio?._value ?? 130),
      size: Math.round(layerEffects.bevelEmboss.blur?._value ?? 5)
    };
  }

  if (layerEffects.chromeFX) {
    next.effects.satin = {
      ...next.effects.satin,
      enabled: Boolean(layerEffects.chromeFX.enabled),
      color: rgbDescriptorToHex(layerEffects.chromeFX.color, "#000000"),
      opacity: Math.round(layerEffects.chromeFX.opacity?._value ?? 30),
      distance: Math.round(layerEffects.chromeFX.distance?._value ?? 6)
    };
  }

  return next;
}
