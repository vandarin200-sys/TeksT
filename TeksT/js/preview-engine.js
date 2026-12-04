/**
 * TeksT Live Preview Engine
 * Renders the FULL multiline text of a Text Layer (including Enter / paragraph
 * breaks, empty lines, leading/trailing spaces) and applies the preset warp to
 * every line. UXP reliably renders positioned inline spans, so offsets replace
 * transforms for the main preview. Thumbnails stay compact for smooth scrolling.
 */

import { getWarpModeInfo } from "./warp-engine.js";
import { perfCount, perfMeasure } from "./perf.js";

function isUxpRuntime() {
  try {
    return (
      (typeof globalThis !== "undefined" && typeof globalThis.require === "function") ||
      (typeof window !== "undefined" && typeof window.require === "function")
    );
  } catch (_) {
    return false;
  }
}

function clamp(value, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

function midStopColor(stops, fallback) {
  if (!Array.isArray(stops) || stops.length === 0) return fallback;
  return stops[Math.floor(stops.length / 2)]?.color || stops[0].color || fallback;
}

function safeFamily(family) {
  return String(family || "Impact").replace(/["']/g, "").trim() || "Impact";
}

function clearContainer(containerEl) {
  try {
    containerEl.innerHTML = "";
  } catch (_) {
    // Leave existing content; the new stage still appends above it.
  }
}

/**
 * Split any text into lines while preserving empty lines, leading/trailing
 * spaces and all newline variants. Never collapse line breaks into spaces.
 */
function splitLines(text) {
  return String(text == null ? "" : text).split(/\r\n|\r|\n/);
}

/**
 * Per-character offsets derived from the preset warp. Computed per line so the
 * warp is applied to the whole multiline block, not just the first line.
 * Takes a prepared character array: the same line is rendered once per visual
 * layer (shadow / glow / stroke rings / fill), so the text is never re-split.
 */
function warpOffsetsForChars(chars, warp, fontSize) {
  const n = chars.length;
  const style = warp?.style || "none";
  const bend = clamp(warp?.bend ?? 0, -100, 100);
  const hDist = clamp(warp?.horizontalDistortion ?? 0, -100, 100);
  const vDist = clamp(warp?.verticalDistortion ?? 0, -100, 100);
  const k = Math.max(0.4, Math.min(2, fontSize / 72));
  const offsets = [];

  for (let index = 0; index < n; index += 1) {
    const t = n <= 1 ? 0.5 : index / (n - 1);
    const centered = t * 2 - 1;
    let dx = 0;
    let dy = 0;

    switch (style) {
      case "rise":
        dy = -bend * 0.5 * k * t;
        break;
      case "arc":
      case "arch":
      case "arcUpper":
      case "shellUpper":
        dy = -Math.sin(t * Math.PI) * bend * 0.5 * k;
        break;
      case "arcLower":
      case "shellLower":
        dy = Math.sin(t * Math.PI) * bend * 0.5 * k;
        break;
      case "wave":
      case "flag":
        dy = Math.sin(t * Math.PI * 2) * bend * 0.32 * k;
        break;
      case "bulge":
      case "inflate":
        dy = -Math.sin(t * Math.PI) * Math.abs(bend) * 0.45 * k;
        dx = centered * hDist * 0.18 * k;
        break;
      case "fisheye":
        dy = Math.cos(t * Math.PI) * Math.abs(bend) * 0.28 * k;
        break;
      case "squeeze":
        dx = centered * Math.abs(bend) * 0.35 * k;
        break;
      case "twist":
        dy = centered * centered * bend * 0.38 * k;
        break;
      case "fish":
        dx = centered * bend * 0.22 * k;
        break;
      case "slant":
        dx = t * bend * 0.5 * k;
        break;
      case "wedge":
        dx = centered * bend * 0.22 * k;
        break;
      default:
        break;
    }

    dy += centered * vDist * 0.22 * k;
    offsets.push({ dx, dy });
  }

  return offsets;
}

function makeWarpedLine(entry, color, fontSize, fontFamily, trackingPx, offsets, textStyle) {
  const lineEl = document.createElement("div");
  lineEl.style.display = "block";
  lineEl.style.whiteSpace = "pre";
  lineEl.style.lineHeight = String(textStyle.lineHeight);
  lineEl.style.letterSpacing = `${trackingPx.toFixed(2)}px`;
  lineEl.style.color = color;
  lineEl.style.textAlign = textStyle.alignment;
  lineEl.style.transformOrigin = "center center";
  lineEl.style.transform = `scale(${textStyle.horizontalScale / 100}, ${textStyle.verticalScale / 100})`;
  if (textStyle.textDecoration) lineEl.style.textDecorationLine = textStyle.textDecoration;

  const chars = entry.chars;
  if (chars.length === 0) {
    const spacer = document.createElement("span");
    spacer.textContent = "\u00A0";
    spacer.style.display = "inline-block";
    spacer.style.fontSize = `${fontSize * textStyle.fontScale}px`;
    spacer.style.fontWeight = textStyle.fontWeight;
    spacer.style.fontStyle = textStyle.fontStyle;
    lineEl.appendChild(spacer);
    return lineEl;
  }

  for (let index = 0; index < chars.length; index += 1) {
    const char = chars[index];
    const span = document.createElement("span");
    span.textContent = char === " " ? "\u00A0" : char;
    span.style.display = "inline-block";
    span.style.fontFamily = `'${fontFamily}', Impact, 'Arial Black', sans-serif`;
    span.style.fontSize = `${fontSize * textStyle.fontScale}px`;
    span.style.fontWeight = textStyle.fontWeight;
    span.style.fontStyle = textStyle.fontStyle;
    span.style.fontVariant = textStyle.fontVariant;
    span.style.lineHeight = String(textStyle.lineHeight);

    const offset = offsets[index] || { dx: 0, dy: 0 };
    if (offset.dx || offset.dy) {
      span.style.position = "relative";
      span.style.left = `${offset.dx.toFixed(1)}px`;
      span.style.top = `${offset.dy.toFixed(1)}px`;
    }

    lineEl.appendChild(span);
  }

  return lineEl;
}

function makePlainLine(entry, color, fontSize, fontFamily, trackingPx, textStyle) {
  const lineEl = document.createElement("div");
  lineEl.style.display = "block";
  lineEl.style.whiteSpace = "pre";
  lineEl.style.lineHeight = String(textStyle.lineHeight);
  lineEl.style.letterSpacing = `${trackingPx.toFixed(2)}px`;
  lineEl.style.color = color;
  lineEl.style.fontFamily = `'${fontFamily}', Impact, 'Arial Black', sans-serif`;
  lineEl.style.fontSize = `${fontSize * textStyle.fontScale}px`;
  lineEl.style.fontWeight = textStyle.fontWeight;
  lineEl.style.fontStyle = textStyle.fontStyle;
  lineEl.style.fontVariant = textStyle.fontVariant;
  lineEl.style.textAlign = textStyle.alignment;
  lineEl.style.transformOrigin = "center center";
  lineEl.style.transform = `scale(${textStyle.horizontalScale / 100}, ${textStyle.verticalScale / 100})`;
  if (textStyle.textDecoration) lineEl.style.textDecorationLine = textStyle.textDecoration;

  if (entry.line.length === 0) {
    lineEl.textContent = "\u00A0";
  } else {
    lineEl.textContent = entry.line;
  }
  return lineEl;
}

function getPreviewTextStyle(config, fontSize, renderSize) {
  const typography = config?.typography || {};
  const postScript = String(typography.fontPostScript || "");
  const styleSeparator = postScript.lastIndexOf("-");
  const faceStyle = styleSeparator > 0 ? postScript.slice(styleSeparator + 1) : "";
  let fontWeight = 400;
  if (/black|heavy|ultra/i.test(faceStyle)) fontWeight = 900;
  else if (/extra.?bold/i.test(faceStyle)) fontWeight = 800;
  else if (/semi.?bold|demi/i.test(faceStyle)) fontWeight = 600;
  else if (/bold/i.test(faceStyle)) fontWeight = 700;
  else if (/medium/i.test(faceStyle)) fontWeight = 500;
  else if (/light/i.test(faceStyle)) fontWeight = 300;
  const nativeItalic = /italic|oblique/i.test(faceStyle);
  const leading = Number(typography.leading);
  const sourceSize = Number(typography.fontSize) || fontSize;
  let lineHeight = 1.2;
  if (Number.isFinite(leading) && leading > 0 && sourceSize > 0 && typography.useAutoLeading !== true) {
    const ratio = leading / sourceSize;
    lineHeight = typography.useAutoLeading === false ? ratio : Math.max(1, ratio);
  }

  const alignmentValue = String(typography.previewAlignment || "center").toLowerCase();
  const alignment = alignmentValue.indexOf("left") >= 0
    ? "left"
    : alignmentValue.indexOf("right") >= 0
      ? "right"
      : "center";
  const baseline = String(typography.baseline || "NORMAL").toUpperCase();
  const baselineScale = baseline === "SUPERSCRIPT" || baseline === "SUBSCRIPT" ? 0.65 : 1;
  const baselineOffset = baseline === "SUPERSCRIPT"
    ? -renderSize * 0.25
    : baseline === "SUBSCRIPT"
      ? renderSize * 0.15
      : 0;
  const decorations = [];
  if (typography.underline && String(typography.underline).toUpperCase() !== "NONE") {
    decorations.push("underline");
  }
  if (typography.strikeThrough && String(typography.strikeThrough).toUpperCase() !== "STRIKEOFF") {
    decorations.push("line-through");
  }

  return {
    fontWeight: String(Math.max(fontWeight, typography.fauxBold ? 700 : 0)),
    fontStyle: typography.fauxItalic || nativeItalic ? "italic" : "normal",
    fontVariant: typography.capitalization === "SMALLCAPS" ? "small-caps" : "normal",
    fontScale: baselineScale,
    lineHeight: Number.isFinite(lineHeight) && lineHeight > 0 ? lineHeight : 1.2,
    alignment,
    textDecoration: decorations.join(" "),
    horizontalScale: Number(typography.horizontalScale) || 100,
    verticalScale: Number(typography.verticalScale) || 100,
    baselineShift: baselineOffset + (Number(typography.baselineShift) || 0) * renderSize / Math.max(1, sourceSize)
  };
}

/**
 * Builds one visual layer of the preview. `entries` is the prepared line model
 * (line text + character array) built once per render and shared by every
 * layer, so long multiline text is not split once per shadow / stroke ring.
 */
const DEFAULT_PREVIEW_TEXT_STYLE = {
  fontWeight: "400",
  fontStyle: "normal",
  fontVariant: "normal",
  fontScale: 1,
  lineHeight: 1.2,
  alignment: "center",
  textDecoration: "",
  horizontalScale: 100,
  verticalScale: 100,
  baselineShift: 0
};

function makeTextBlock(
  entries,
  color,
  fontSize,
  fontFamily,
  trackingPx,
  offsetsPerLine,
  useWarp,
  textStyle = DEFAULT_PREVIEW_TEXT_STYLE
) {
  const block = document.createElement("div");
  block.style.display = "inline-block";
  block.style.textAlign = textStyle.alignment;
  block.style.whiteSpace = "pre-wrap";
  block.style.lineHeight = String(textStyle.lineHeight);
  block.style.color = color;

  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    const offsets = useWarp ? (offsetsPerLine[i] || []) : null;
    const lineEl = offsets
      ? makeWarpedLine(entry, color, fontSize, fontFamily, trackingPx, offsets, textStyle)
      : makePlainLine(entry, color, fontSize, fontFamily, trackingPx, textStyle);
    block.appendChild(lineEl);
  }

  // Guarantee at least one line so empty text still occupies height.
  if (entries.length === 0) {
    const spacer = document.createElement("div");
    spacer.textContent = "\u00A0";
    spacer.style.lineHeight = String(textStyle.lineHeight);
    block.appendChild(spacer);
  }

  return block;
}

function renderPreviewInternal(containerEl, config, sampleTextOverride, fontSize, quality) {
  const uxp = isUxpRuntime();
  // While the user types or drags, long text renders without per-character warp
  // spans (the dominant cost). The settled pass restores the exact warp.
  const interactive = quality === "interactive";
  const rawText = sampleTextOverride != null ? sampleTextOverride : (config && config.sampleText) || "TeksT";
  const capitalization = config?.typography?.capitalization;
  const useAllCaps = capitalization !== undefined
    ? capitalization === "ALLCAPS"
    : config?.typography?.allCaps === true;
  const text = useAllCaps
    ? String(rawText).toUpperCase()
    : String(rawText);
  const fontFamily = safeFamily(config?.typography?.fontFamily);
  const tracking = Number(config?.typography?.tracking) || 0;

  const fill = config?.fill || {};
  const stops = Array.isArray(fill.stops) ? fill.stops : [];
  const hasGradient = fill.type === "gradient" && stops.length >= 2;
  const fillColor = hasGradient ? midStopColor(stops, fill.solidColor || "#FFE600") : fill.solidColor || "#FFE600";

  const stroke = config?.stroke || {};
  const drop = config?.shadow?.dropShadow || {};
  const glow = config?.effects?.outerGlow || {};

  const compact = fontSize <= 24;
  // Prepare the text model once: every visual layer below reuses it.
  const lines = splitLines(text);
  const entries = new Array(lines.length);
  let totalChars = 0;
  let maxLineLen = 1;
  for (let i = 0; i < lines.length; i += 1) {
    const chars = Array.from(lines[i]);
    entries[i] = { line: lines[i], chars };
    totalChars += chars.length;
    if (chars.length > maxLineLen) maxLineLen = chars.length;
  }
  const lineCount = Math.max(1, entries.length);

  // Auto-scaling so multiline / long text stays inside the preview without
  // shrinking the font more than necessary.
  let scale = 1;
  if (lineCount > 3) scale *= Math.max(0.7, 3 / lineCount);
  if (maxLineLen > 18) scale *= Math.max(0.7, 18 / maxLineLen);
  if (totalChars > 80) scale *= Math.max(0.65, 80 / totalChars);
  const renderSize = Math.max(10, Math.round(fontSize * scale));
  const scaled = scale < 0.985;
  const trackingPx = (tracking / 1000) * renderSize;
  const textStyle = getPreviewTextStyle(config, fontSize, renderSize);

  const useWarp = !compact && totalChars <= (interactive ? 40 : 120);
  const offsetsPerLine = useWarp
    ? entries.map((entry) => warpOffsetsForChars(entry.chars, config?.warp, renderSize))
    : null;

  const stage = document.createElement("div");
  stage.style.position = "relative";
  stage.style.display = "inline-block";
  stage.style.textAlign = textStyle.alignment;
  if (textStyle.baselineShift) stage.style.top = `${-textStyle.baselineShift.toFixed(1)}px`;

  const layers = [];

  if (drop.enabled) {
    const rad = (Number(drop.angle ?? 135) * Math.PI) / 180;
    const dist = clamp(Number(drop.distance ?? 8) * (compact ? 0.3 : 0.5), 1, compact ? 5 : 10);
    layers.push({
      color: drop.color || "#000000",
      dx: Math.cos(rad) * dist,
      dy: Math.sin(rad) * dist,
      opacity: clamp(Number(drop.opacity ?? 90) / 100, 0.25, 1)
    });
  }

  if (!compact && glow.enabled) {
    const glowSize = clamp(Number(glow.size ?? 8) * 0.4, 2, 7);
    const glowColor = glow.color || "#38BDF8";
    const alpha = clamp((Number(glow.opacity ?? 55) / 100) * 0.7, 0.15, 0.7);
    [[-glowSize, 0], [glowSize, 0], [0, -glowSize], [0, glowSize]].forEach(([dx, dy]) => {
      layers.push({ color: glowColor, dx, dy, opacity: alpha });
    });
  }

  const strokeWidth = stroke.enabled ? clamp(Number(stroke.width || 6) * (compact ? 0.35 : 0.45), 1, compact ? 4 : 6) : 0;
  const secondaryWidth =
    !compact && stroke.enabled && stroke.multiStroke
      ? clamp(Math.max(strokeWidth + 2, Number(stroke.secondaryWidth || 12) * 0.45), 2, 9)
      : 0;

  const addRing = (width, color) => {
    if (width <= 0) return;
    const d = Math.max(1, width);
    const points = compact
      ? [[-d, 0], [d, 0], [0, -d], [0, d]]
      : [
          [-d, 0], [d, 0], [0, -d], [0, d],
          [-d * 0.72, -d * 0.72], [d * 0.72, -d * 0.72],
          [-d * 0.72, d * 0.72], [d * 0.72, d * 0.72]
        ];
    points.forEach(([dx, dy]) => layers.push({ color, dx, dy, opacity: 1 }));
  };

  addRing(secondaryWidth, stroke.secondaryColor || "#FFFFFF");
  addRing(strokeWidth, stroke.color || "#000000");

  layers.forEach((layer) => {
    const block = makeTextBlock(entries, layer.color, renderSize, fontFamily, trackingPx, offsetsPerLine, useWarp, textStyle);
    block.style.position = "absolute";
    block.style.left = `${layer.dx.toFixed(1)}px`;
    block.style.top = `${layer.dy.toFixed(1)}px`;
    block.style.opacity = String(layer.opacity);
    stage.appendChild(block);
  });

  const main = makeTextBlock(entries, fillColor, renderSize, fontFamily, trackingPx, offsetsPerLine, useWarp, textStyle);
  main.style.position = "relative";

  if (hasGradient && !uxp) {
    try {
      const stopsCss = stops.map((stop) => `${stop.color} ${Number(stop.position) || 0}%`).join(", ");
      main.style.backgroundImage = `linear-gradient(${Number(fill.angle ?? -90) + 180}deg, ${stopsCss})`;
      main.style.webkitBackgroundClip = "text";
      main.style.backgroundClip = "text";
      main.style.color = "transparent";
    } catch (_) {
      // Keep the solid mid-stop colour.
    }
  }

  stage.appendChild(main);

  clearContainer(containerEl);
  containerEl.appendChild(stage);

  if (scaled) {
    const note = document.createElement("div");
    note.textContent = "Auto-scaled to fit preview";
    note.style.fontSize = "9px";
    note.style.opacity = "0.6";
    note.style.marginTop = "4px";
    note.style.textAlign = "center";
    containerEl.appendChild(note);
  }

  return stage;
}

// Last render per preview container. Sizes, shadow rings and warp offsets are
// rebuilt only when an input that actually affects the picture changes.
const renderCache = new WeakMap();

function previewCacheKey(config, text, fontSize, uxp, warpVariant) {
  try {
    return (
      fontSize +
      "|" +
      (uxp ? "u" : "b") +
      "|" +
      (warpVariant || "full") +
      "|" +
      text +
      "|" +
      JSON.stringify([
        config.typography,
        config.fill,
        config.stroke,
        config.shadow,
        config.effects,
        config.warp
      ])
    );
  } catch (_) {
    return "";
  }
}

export function renderLivePreview(containerEl, config, sampleTextOverride, fontSize = 44, options = {}) {
  if (!containerEl || !config) return;
  const quality = options && options.quality === "interactive" ? "interactive" : "full";
  const text = sampleTextOverride != null ? sampleTextOverride : (config && config.sampleText) || "TeksT";
  let key = "";
  // The cheap draft only differs for text long enough to drop warp, so texts
  // that render identically share one cache entry and the settled pass is a
  // no-op cache hit.
  const warpVariant =
    quality === "interactive" && fontSize > 24 && Array.from(text).length > 40
      ? "interactive"
      : "full";
  try {
    key = previewCacheKey(config, text, fontSize, isUxpRuntime(), warpVariant);
  } catch (_) {
    key = "";
  }
  // Nothing that affects the drawing changed: keep the existing nodes in place.
  const cached = key ? renderCache.get(containerEl) : null;
  if (cached && cached.key === key && cached.stage && cached.stage.parentNode === containerEl) {
    perfCount("previewCacheHit");
    return;
  }
  perfCount(quality === "interactive" ? "previewRenderInteractive" : "previewRender");
  const endRender = perfMeasure("previewRender");
  try {
    const stage = renderPreviewInternal(containerEl, config, sampleTextOverride, fontSize, quality);
    if (key && stage) renderCache.set(containerEl, { key, stage });
  } catch (err) {
    console.error("TeksT preview render fallback:", err);
    renderCache.delete(containerEl);
    try {
      containerEl.innerHTML = "";
      const fallback = document.createElement("div");
      fallback.style.whiteSpace = "pre-wrap";
      fallback.style.textAlign = "center";
      fallback.style.color = (config.fill && config.fill.solidColor) || "#FFE600";
      fallback.style.fontSize = `${Math.max(14, Math.min(Number(fontSize) || 28, 40))}px`;
      fallback.style.fontWeight = "700";
      fallback.style.lineHeight = "1.05";
      fallback.style.display = "inline-block";
      fallback.textContent = sampleTextOverride || config.sampleText || "TeksT";
      containerEl.appendChild(fallback);
    } catch (_) {
      // Leave whatever was already rendered.
    }
  } finally {
    endRender();
  }
}

export function getPreviewWarpLabel(warp) {
  const info = getWarpModeInfo(warp?.style || "none");
  const prefix = info.mode === "custom" ? "Custom Warp" : "Native Warp";
  return `${prefix}: ${warp?.style || "none"}`;
}