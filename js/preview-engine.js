/**
 * TeksT Live Preview Engine
 * Renders the FULL multiline text of a Text Layer (including Enter / paragraph
 * breaks, empty lines, leading/trailing spaces) and applies the preset warp to
 * every line. UXP reliably renders positioned inline spans, so offsets replace
 * transforms for the main preview. Thumbnails stay compact for smooth scrolling.
 */

import { getWarpModeInfo } from "./warp-engine.js";
import {
  isCustomMeshStyle,
  meshDisplacementAt,
  meshJacobianAt,
  normalizedMeshPoints,
  proceduralMeshNormalized
} from "./warp-mesh.js";
import { perfCount, perfMeasure } from "./perf.js";
import { isPhotoshopRuntime } from "./photoshop.js";

function isUxpRuntime() {
  return isPhotoshopRuntime();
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

function supportsTextGradient(uxp) {
  if (!uxp) return true;
  try {
    return typeof CSS !== "undefined" &&
      (CSS.supports("background-clip", "text") || CSS.supports("-webkit-background-clip", "text")) &&
      CSS.supports("-webkit-text-fill-color", "transparent");
  } catch (_) {
    return false;
  }
}

function getPreviewAreaSize(containerEl, options) {
  const fallbackWidth = Math.max(0, Number(options?.previewWidth) || 0);
  const fallbackHeight = Math.max(0, Number(options?.previewHeight) || 0);
  const parent = containerEl?.parentElement;
  if (!parent) {
    return {
      width: Number(containerEl?.clientWidth || containerEl?.offsetWidth || fallbackWidth),
      height: Number(containerEl?.clientHeight || containerEl?.offsetHeight || fallbackHeight)
    };
  }

  const parentStyle = getComputedStyle(parent);
  const width = parent.clientWidth -
    (parseFloat(parentStyle.paddingLeft) || 0) -
    (parseFloat(parentStyle.paddingRight) || 0);
  const height = parent.clientHeight -
    (parseFloat(parentStyle.paddingTop) || 0) -
    (parseFloat(parentStyle.paddingBottom) || 0);
  const measuredWidth = Number(containerEl.clientWidth || width);
  const measuredHeight = Number(containerEl.clientHeight || height);
  return {
    width: Math.max(0, Math.min(measuredWidth || fallbackWidth, width || fallbackWidth)),
    height: Math.max(0, Math.min(measuredHeight || fallbackHeight, height || fallbackHeight))
  };
}

// Only short text gets per-character spans for warp and gradient rendering.
// Longer paragraphs stay as whole text runs to keep the UXP panel responsive.
const WARP_CHAR_BUDGET_UXP = 96;
const WARP_CHAR_BUDGET_BROWSER = 48;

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
function warpOffsetsForChars(chars, warp, fontSize, lineRatio = 0.5) {
  const n = chars.length;
  const style = warp?.style || "none";

  if (isCustomMeshStyle(style)) {
    const estimateWidth = Math.max(fontSize, fontSize * 0.62 * Math.max(1, n));
    const estimateHeight = Math.max(fontSize, fontSize * 1.2);
    const aspect = estimateWidth / estimateHeight;
    const points =
      style === "custom"
        ? normalizedMeshPoints(warp?.mesh)
        : proceduralMeshNormalized(style, warp, aspect);
    const offsets = [];
    if (!points) {
      for (let index = 0; index < n; index += 1) offsets.push({ dx: 0, dy: 0 });
      return offsets;
    }
    for (let index = 0; index < n; index += 1) {
      const t = n <= 1 ? 0.5 : index / (n - 1);
      const shift = meshDisplacementAt(points, t, lineRatio);
      const jacobian = meshJacobianAt(points, t, lineRatio);
      offsets.push({
        dx: shift.dx * estimateWidth,
        dy: shift.dy * estimateHeight,
        matrix: [
          1 + jacobian.dxdu,
          jacobian.dydu * (estimateHeight / estimateWidth),
          jacobian.dxdv * (estimateWidth / estimateHeight),
          1 + jacobian.dydv
        ]
      });
    }
    return offsets;
  }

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
      case "wedge":
        // The envelope taper is applied to the whole block; bend bows the middle.
        dy = -Math.sin(t * Math.PI) * bend * 0.5 * k;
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
    if (char === " " && trackingPx < 0) {
      span.style.marginRight = `${(-trackingPx * 2).toFixed(2)}px`;
    }
    span.style.fontFamily = `'${fontFamily}', Impact, 'Arial Black', sans-serif`;
    span.style.fontSize = `${fontSize * textStyle.fontScale}px`;
    span.style.fontWeight = textStyle.fontWeight;
    span.style.fontStyle = textStyle.fontStyle;
    span.style.fontVariant = textStyle.fontVariant;
    span.style.lineHeight = String(textStyle.lineHeight);

    const offset = offsets[index] || { dx: 0, dy: 0 };
    if (offset.matrix) {
      const [a, b, c, d] = offset.matrix;
      span.style.transformOrigin = "0 0";
      span.style.transform = `matrix(${a.toFixed(4)}, ${b.toFixed(4)}, ${c.toFixed(4)}, ${d.toFixed(4)}, ${offset.dx.toFixed(1)}, ${offset.dy.toFixed(1)})`;
    } else if (offset.dx || offset.dy) {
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
  lineEl.style.wordSpacing = `${Math.max(0, -trackingPx * 2).toFixed(2)}px`;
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
  const stroke = config?.stroke || {};
  const previewScale = Math.max(0.02, renderSize / Math.max(1, sourceSize));
  const strokeWidth = stroke.enabled
    ? Math.max(0, Number(stroke.width || 6) * previewScale)
    : 0;
  const secondaryWidth = stroke.enabled && stroke.multiStroke
    ? Math.max(strokeWidth, Number(stroke.secondaryWidth || 12) * previewScale)
    : 0;
  const outerStrokeWidth = Math.max(strokeWidth, secondaryWidth);
  if (outerStrokeWidth > 0 && renderSize > 0) {
    const verticalScale = Math.max(1, Number(typography.verticalScale) || 100) / 100;
    const glyphSize = renderSize * baselineScale;
    lineHeight = Math.max(lineHeight, verticalScale + (outerStrokeWidth * 2) / glyphSize);
  }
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

function createTextMeasurer(containerEl, fontFamily) {
  const probe = document.createElement("span");
  probe.style.position = "absolute";
  probe.style.left = "0";
  probe.style.top = "0";
  probe.style.display = "inline-block";
  probe.style.visibility = "hidden";
  probe.style.pointerEvents = "none";
  probe.style.zIndex = "-1";
  probe.style.whiteSpace = "pre";
  containerEl.appendChild(probe);
  let measuredFontSize = 16;
  let measuredTrackingPx = 0;
  let measuredHorizontalScale = 1;
  let measuredFontScale = 1;

  return {
    setStyle(fontSize, trackingPx, textStyle) {
      measuredFontSize = fontSize;
      measuredTrackingPx = trackingPx;
      measuredHorizontalScale = textStyle.horizontalScale / 100;
      measuredFontScale = textStyle.fontScale;
      probe.style.fontFamily = `'${fontFamily}', Impact, 'Arial Black', sans-serif`;
      probe.style.fontSize = `${fontSize * textStyle.fontScale}px`;
      probe.style.fontWeight = textStyle.fontWeight;
      probe.style.fontStyle = textStyle.fontStyle;
      probe.style.fontVariant = textStyle.fontVariant;
      probe.style.letterSpacing = `${trackingPx.toFixed(2)}px`;
      probe.style.transform = `scaleX(${textStyle.horizontalScale / 100})`;
      probe.style.transformOrigin = "left top";
    },
    measure(text) {
      probe.textContent = text;
      const rectWidth = probe.getBoundingClientRect().width;
      const width = rectWidth || probe.offsetWidth || probe.scrollWidth;
      if (width > 0) return width;

      let estimatedEm = 0;
      for (const char of String(text)) {
        if (/\s/.test(char)) estimatedEm += 0.28;
        else if (/[ilI.,'`:;!|]/.test(char)) estimatedEm += 0.3;
        else if (/[MW@#%&]/.test(char)) estimatedEm += 0.85;
        else if (char.codePointAt(0) > 0x2fff) estimatedEm += 1;
        else estimatedEm += 0.54;
      }
      const contentWidth = estimatedEm * measuredFontSize * measuredFontScale;
      const spacingWidth = Math.max(0, String(text).length - 1) * measuredTrackingPx;
      return Math.max(0, (contentWidth + spacingWidth) * measuredHorizontalScale);
    },
    dispose() {
      if (probe.parentNode) probe.parentNode.removeChild(probe);
    }
  };
}

function wrapParagraphLines(lines, maxWidth, measure) {
  const wrapped = [];
  for (const line of lines) {
    if (!line || measure(line) <= maxWidth) {
      wrapped.push(line);
      continue;
    }

    const leadingWhitespace = (line.match(/^\s*/) || [""])[0];
    const content = line.slice(leadingWhitespace.length);
    const words = content.match(/\S+\s*/g) || [content];
    let current = leadingWhitespace;
    for (const word of words) {
      const candidate = current + word;
      if (current.trim() && measure(candidate.trimEnd()) > maxWidth) {
        wrapped.push(current.trimEnd());
        current = word.trimStart();
      } else {
        current = candidate;
      }
    }
    wrapped.push(current);
  }
  return wrapped;
}

/**
 * Builds one visual layer of the preview. `entries` is the prepared line model
 * (line text + character array) built once per render.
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

function getTextCharacterSpans(block) {
  for (const line of block.children) {
    let characters = line.querySelectorAll("span");
    if (characters.length === 0) {
      const text = line.textContent || "";
      line.textContent = "";
      for (const character of Array.from(text)) {
        const span = document.createElement("span");
        span.style.display = "inline-block";
        span.textContent = character === " " ? "\u00A0" : character;
        line.appendChild(span);
      }
      characters = line.querySelectorAll("span");
    }
  }

  return block.querySelectorAll("span");
}

function parseGradientColor(color) {
  const value = String(color || "").trim();
  const hex = value.match(/^#([0-9a-f]{3,8})$/i);
  if (hex) {
    let digits = hex[1];
    if (digits.length === 3 || digits.length === 4) {
      digits = digits.split("").map((digit) => digit + digit).join("");
    }
    if (digits.length === 6 || digits.length === 8) {
      return {
        red: parseInt(digits.slice(0, 2), 16),
        green: parseInt(digits.slice(2, 4), 16),
        blue: parseInt(digits.slice(4, 6), 16),
        alpha: digits.length === 8 ? parseInt(digits.slice(6, 8), 16) / 255 : 1
      };
    }
  }

  const rgb = value.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i);
  if (!rgb) return null;
  return {
    red: clamp(Number(rgb[1]), 0, 255),
    green: clamp(Number(rgb[2]), 0, 255),
    blue: clamp(Number(rgb[3]), 0, 255),
    alpha: rgb[4] == null ? 1 : clamp(Number(rgb[4]), 0, 1)
  };
}

function colorAtGradient(stops, position, fallback) {
  const orderedStops = stops
    .map((stop, index) => ({
      position: Number.isFinite(Number(stop.position))
        ? clamp(Number(stop.position), 0, 100)
        : (index / Math.max(1, stops.length - 1)) * 100,
      color: stop.color
    }))
    .sort((a, b) => a.position - b.position);
  const percent = clamp(position * 100, 0, 100);
  let rightIndex = orderedStops.findIndex((stop) => stop.position >= percent);
  if (rightIndex < 0) rightIndex = orderedStops.length - 1;
  const right = orderedStops[rightIndex];
  const left = orderedStops[Math.max(0, rightIndex - 1)];
  if (rightIndex === 0 || left.position === right.position) return right.color || fallback;

  const start = parseGradientColor(left.color);
  const end = parseGradientColor(right.color);
  if (!start || !end) return fallback;

  const ratio = clamp((percent - left.position) / (right.position - left.position), 0, 1);
  const channel = (key) => Math.round(start[key] + (end[key] - start[key]) * ratio);
  const alpha = start.alpha + (end.alpha - start.alpha) * ratio;
  const red = channel("red");
  const green = channel("green");
  const blue = channel("blue");
  return alpha >= 1
    ? `rgb(${red}, ${green}, ${blue})`
    : `rgba(${red}, ${green}, ${blue}, ${alpha.toFixed(3)})`;
}

function applySampledGradientToTextBlock(block, stops, angle, fallback) {
  // UXP can report text clipping support while still painting the glyph's box.
  const characters = Array.from(getTextCharacterSpans(block));
  const lines = Array.from(block.children);
  const fallbackPositions = new Map();
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const lineCharacters = Array.from(lines[lineIndex].querySelectorAll("span"));
    for (let charIndex = 0; charIndex < lineCharacters.length; charIndex += 1) {
      fallbackPositions.set(lineCharacters[charIndex], {
        x: (charIndex + 0.5) / Math.max(1, lineCharacters.length),
        y: (lineIndex + 0.5) / Math.max(1, lines.length)
      });
    }
  }
  const rect = block.getBoundingClientRect();
  const width = Math.max(1, rect.width);
  const height = Math.max(1, rect.height);
  const gradientAngle = Number.isFinite(Number(angle)) ? Number(angle) : -90;
  // Photoshop measures the gradient angle counter-clockwise from "right";
  // CSS 0deg points up, so 90 - angle matches the layer's direction.
  const radians = (90 - gradientAngle) * Math.PI / 180;
  const directionX = Math.sin(radians);
  const directionY = -Math.cos(radians);
  const projections = [
    0,
    directionX,
    directionY,
    directionX + directionY
  ];
  const minProjection = Math.min(...projections);
  const projectionRange = Math.max(0.0001, Math.max(...projections) - minProjection);

  for (const character of characters) {
    const characterRect = character.getBoundingClientRect();
    const hasLayout = rect.width > 0 && rect.height > 0;
    const fallbackPosition = fallbackPositions.get(character) || { x: 0.5, y: 0.5 };
    const x = hasLayout
      ? (characterRect.left + characterRect.width / 2 - rect.left) / width
      : fallbackPosition.x;
    const y = hasLayout
      ? (characterRect.top + characterRect.height / 2 - rect.top) / height
      : fallbackPosition.y;
    const projected = x * directionX + y * directionY;
    const position = (projected - minProjection) / projectionRange;
    character.style.backgroundImage = "";
    character.style.webkitTextFillColor = "";
    character.style.color = colorAtGradient(stops, position, fallback);
  }
}

function applyGradientToTextBlock(block, gradientImage) {
  const characters = getTextCharacterSpans(block);
  const blockRect = block.getBoundingClientRect();
  const hasLayout = blockRect.width > 0 && blockRect.height > 0;
  for (const character of characters) {
    const characterRect = character.getBoundingClientRect();
    character.style.backgroundRepeat = "no-repeat";
    character.style.backgroundSize = hasLayout ? `${blockRect.width}px ${blockRect.height}px` : "100% 100%";
    character.style.backgroundPosition = hasLayout
      ? `${(blockRect.left - characterRect.left).toFixed(2)}px ${(blockRect.top - characterRect.top).toFixed(2)}px`
      : "center center";
    character.style.backgroundImage = gradientImage;
    character.style.webkitBackgroundClip = "text";
    character.style.backgroundClip = "text";
    character.style.webkitTextFillColor = "transparent";
  }
}

function makeTextStrokeBlock(entries, stroke, fontSize, fontFamily, trackingPx, offsetsPerLine, useWarp, textStyle) {
  const block = makeTextBlock(
    entries,
    "transparent",
    fontSize,
    fontFamily,
    trackingPx,
    offsetsPerLine,
    useWarp,
    textStyle
  );
  block.style.position = "absolute";
  block.style.left = "0";
  block.style.top = "0";
  block.style.color = "transparent";

  for (let lineIndex = 0; lineIndex < block.children.length; lineIndex += 1) {
    const line = block.children[lineIndex];
    line.style.color = "transparent";
    // CSS text-stroke is centered. An outside stroke of width W needs 2W so
    // W lands outside the glyph; inside/center strokes use W.
    const strokeFactor = stroke.position === "inside" || stroke.position === "center" ? 1 : 2;
    const strokePx = `${(stroke.width * strokeFactor).toFixed(2)}px ${stroke.color}`;
    if (useWarp) {
      for (let charIndex = 0; charIndex < line.children.length; charIndex += 1) {
        const character = line.children[charIndex];
        character.style.color = "transparent";
        character.style.webkitTextStroke = strokePx;
      }
    } else {
      line.style.webkitTextStroke = strokePx;
    }
  }

  return block;
}

function makeTextShadowBlock(entries, shadowEffect, fontSize, fontFamily, trackingPx, offsetsPerLine, useWarp, textStyle) {
  const block = makeTextBlock(
    entries,
    "transparent",
    fontSize,
    fontFamily,
    trackingPx,
    offsetsPerLine,
    useWarp,
    textStyle
  );
  const shadow = `${shadowEffect.dx}px ${shadowEffect.dy}px ${shadowEffect.blur}px ${shadowEffect.color}`;
  block.style.position = "absolute";
  block.style.left = "0";
  block.style.top = "0";
  block.style.opacity = String(shadowEffect.opacity);
  block.style.color = "transparent";

  for (let lineIndex = 0; lineIndex < block.children.length; lineIndex += 1) {
    const line = block.children[lineIndex];
    line.style.color = "transparent";
    if (useWarp) {
      for (let charIndex = 0; charIndex < line.children.length; charIndex += 1) {
        const character = line.children[charIndex];
        character.style.color = "transparent";
        character.style.textShadow = shadow;
      }
    } else {
      line.style.textShadow = shadow;
    }
  }

  return block;
}

function renderPreviewInternal(containerEl, config, sampleTextOverride, fontSize, quality, options) {
  const uxp = isUxpRuntime();
  // Interactive Photoshop drafts omit per-character warp; the settled pass
  // restores it after input stops.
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

  const compact = options?.preserveWarp !== true && fontSize <= 24;
  // Prepare the text model once for the single composed preview layer.
  const paragraphText = String(options?.textKind || "").toLowerCase().indexOf("paragraph") >= 0;
  const sourceLines = splitLines(text);
  const previewArea = getPreviewAreaSize(containerEl, options);
  let lines = sourceLines;
  const initialSize = Math.max(10, Math.round(fontSize));
  let paragraphRenderSize = null;
  if (paragraphText) {
    const containerWidth = previewArea.width;
    const containerHeight = previewArea.height;
    // Layer bounds describe rendered glyphs, not the paragraph box width.
    const widthRatio = clamp(Number(options?.paragraphWidthRatio ?? 0.78), 0.2, 0.78);
    if (containerWidth > 60) {
      const measurer = createTextMeasurer(containerEl, fontFamily);
      try {
        const maxWidth = containerWidth * widthRatio;
        const wrapAtSize = (size) => {
          const textStyle = getPreviewTextStyle(config, fontSize, size);
          measurer.setStyle(size, (tracking / 1000) * size, textStyle);
          return wrapParagraphLines(sourceLines, maxWidth, measurer.measure);
        };
        const heightLimit = containerHeight > 30 ? containerHeight * 0.82 : 0;
        let bestSize = initialSize;
        let bestLines = wrapAtSize(bestSize);
        const heightAtSize = (size, wrappedLines) => {
          const textStyle = getPreviewTextStyle(config, fontSize, size);
          return wrappedLines.length * size * textStyle.fontScale *
            textStyle.lineHeight * (Number(textStyle.verticalScale) / 100);
        };
        if (heightLimit && heightAtSize(bestSize, bestLines) > heightLimit) {
          let low = 8;
          let high = initialSize;
          bestSize = low;
          bestLines = wrapAtSize(bestSize);
          for (let attempt = 0; attempt < 5; attempt += 1) {
            const candidateSize = (low + high) / 2;
            const candidateLines = wrapAtSize(candidateSize);
            if (heightAtSize(candidateSize, candidateLines) <= heightLimit) {
              low = candidateSize;
              bestSize = candidateSize;
              bestLines = candidateLines;
            } else {
              high = candidateSize;
            }
          }
        }
        paragraphRenderSize = bestSize;
        lines = bestLines;
      } finally {
        measurer.dispose();
      }
    }
  }
  const entries = new Array(lines.length);
  let totalChars = 0;
  let maxLineLen = 1;
  for (let i = 0; i < lines.length; i += 1) {
    let lineLength = 0;
    for (const _char of lines[i]) lineLength += 1;
    entries[i] = { line: lines[i], chars: null };
    totalChars += lineLength;
    if (lineLength > maxLineLen) maxLineLen = lineLength;
  }
  const lineCount = Math.max(1, entries.length);

  let renderSize = paragraphRenderSize == null
    ? Math.max(10, Math.round(fontSize))
    : paragraphRenderSize;
  if (!paragraphText) {
    const availableWidth = previewArea.width * 0.74;
    const availableHeight = previewArea.height * 0.74;
    const textStyle = getPreviewTextStyle(config, fontSize, renderSize);
    const estimatedHeight = lineCount * renderSize * textStyle.fontScale *
      textStyle.lineHeight * (Number(textStyle.verticalScale) / 100);
    let fitScale = availableHeight > 30 && estimatedHeight > availableHeight
      ? availableHeight / estimatedHeight
      : 1;

    if (availableWidth > 0 && maxLineLen > 0) {
      const measurer = createTextMeasurer(containerEl, fontFamily);
      try {
        measurer.setStyle(renderSize, (tracking / 1000) * renderSize, textStyle);
        let widestLine = 0;
        for (const entry of entries) {
          widestLine = Math.max(widestLine, measurer.measure(entry.line));
        }
        if (widestLine > availableWidth) {
          fitScale = Math.min(fitScale, availableWidth / widestLine);
        }
      } finally {
        measurer.dispose();
      }
    }

    if (fitScale < 1) {
      const minimumRenderSize = Math.max(4, Number(options?.minimumRenderSize) || 8);
      renderSize = Math.max(minimumRenderSize, Math.floor(renderSize * fitScale));
    }
  }

  const trackingPx = (tracking / 1000) * renderSize;
  const textStyle = getPreviewTextStyle(config, fontSize, renderSize);

  // Longer text also drops the extra effect nodes (glow arms, 8-point rings) so
  // the settled render stays cheap.
  const lightweight = compact || interactive || lineCount > 2 || totalChars > 40;

  const warpCharBudget = uxp ? WARP_CHAR_BUDGET_UXP : WARP_CHAR_BUDGET_BROWSER;
  const useWarp =
    !compact &&
    (!interactive || !uxp) &&
    lineCount <= warpCharBudget &&
    totalChars <= warpCharBudget;
  if (useWarp) {
    for (let i = 0; i < entries.length; i += 1) {
      entries[i].chars = Array.from(entries[i].line);
    }
  }
  const offsetsPerLine = useWarp
    ? entries.map((entry, index) =>
        warpOffsetsForChars(
          entry.chars,
          config?.warp,
          renderSize,
          entries.length <= 1 ? 0.5 : index / (entries.length - 1)
        )
      )
    : null;

  const stage = document.createElement("div");
  stage.style.position = "relative";
  stage.style.display = "inline-block";
  stage.style.textAlign = textStyle.alignment;
  if (textStyle.baselineShift) stage.style.top = `${-textStyle.baselineShift.toFixed(1)}px`;

  const shadowLayers = [];
  const glowLayers = [];
  const strokeLayers = [];

  // Photoshop applies these values in pixels at the preset's own font size.
  // Scale them by the same ratio the preview uses for the glyphs so the
  // stroke / shadow / glow weight matches the applied layer.
  const sourceFontSize = Math.max(1, Number(config?.typography?.fontSize) || fontSize);
  const effectScale = Math.max(0.02, renderSize / sourceFontSize);

  if (drop.enabled) {
    const rad = (Number(drop.angle ?? 135) * Math.PI) / 180;
    const dist = Math.max(0, Number(drop.distance ?? 8) * effectScale);
    shadowLayers.push({
      color: drop.color || "#000000",
      // Photoshop angles run counter-clockwise from "right"; the screen Y axis
      // is flipped, so the horizontal offset is negated.
      dx: -Math.cos(rad) * dist,
      dy: Math.sin(rad) * dist,
      blur: Math.max(0, Number(drop.blur ?? 2) * effectScale),
      opacity: clamp(Number(drop.opacity ?? 90) / 100, 0, 1)
    });
  }

  if (!compact && glow.enabled && !(interactive && uxp)) {
    const glowSize = Math.max(0, Number(glow.size ?? 8) * effectScale);
    const glowColor = glow.color || "#38BDF8";
    const alpha = clamp(Number(glow.opacity ?? 55) / 100, 0, 1);
    glowLayers.push({ color: glowColor, opacity: alpha, size: glowSize });
  }

  const strokeWidth = stroke.enabled
    ? Math.max(0, Number(stroke.width || 6) * effectScale)
    : 0;
  const secondaryWidth =
    !compact && stroke.enabled && stroke.multiStroke
      ? Math.max(strokeWidth, Number(stroke.secondaryWidth || 12) * effectScale)
      : 0;

  if (secondaryWidth > 0) {
    strokeLayers.push({
      color: stroke.secondaryColor || "#FFFFFF",
      width: secondaryWidth,
      position: "outside"
    });
  }
  if (strokeWidth > 0) {
    strokeLayers.push({
      color: stroke.color || "#000000",
      width: strokeWidth,
      position: stroke.position || "outside"
    });
  }

  shadowLayers.forEach((shadowLayer) => {
    stage.appendChild(makeTextShadowBlock(
      entries,
      shadowLayer,
      renderSize,
      fontFamily,
      trackingPx,
      offsetsPerLine,
      useWarp,
      textStyle
    ));
  });

  glowLayers.forEach((glowLayer) => {
    stage.appendChild(makeTextShadowBlock(
      entries,
      { ...glowLayer, dx: 0, dy: 0, blur: glowLayer.size },
      renderSize,
      fontFamily,
      trackingPx,
      offsetsPerLine,
      useWarp,
      textStyle
    ));
  });

  strokeLayers.forEach((strokeLayer) => {
    stage.appendChild(makeTextStrokeBlock(
      entries,
      strokeLayer,
      renderSize,
      fontFamily,
      trackingPx,
      offsetsPerLine,
      useWarp,
      textStyle
    ));
  });

  const main = makeTextBlock(entries, fillColor, renderSize, fontFamily, trackingPx, offsetsPerLine, useWarp, textStyle);
  main.style.position = "relative";

  let gradientImage = "";
  if (hasGradient && !uxp && supportsTextGradient(uxp)) {
    const stopsCss = stops.map((stop) => `${stop.color} ${Number(stop.position) || 0}%`).join(", ");
    gradientImage = `linear-gradient(${90 - Number(fill.angle ?? -90)}deg, ${stopsCss})`;
  }

  stage.appendChild(main);

  clearContainer(containerEl);
  containerEl.appendChild(stage);
  if (hasGradient && uxp) {
    applySampledGradientToTextBlock(main, stops, fill.angle, fillColor);
  } else if (gradientImage) {
    try {
      applyGradientToTextBlock(main, gradientImage);
    } catch (err) {
      console.warn("TeksT preview gradient could not be applied; using solid fill.", err);
      for (const character of main.querySelectorAll("span")) {
        character.style.backgroundImage = "";
        character.style.webkitTextFillColor = "";
      }
    }
  }

  return stage;
}

// Last render per preview container. Sizes, shadow rings and warp offsets are
// rebuilt only when an input that actually affects the picture changes.
const renderCache = new WeakMap();

function previewCacheKey(config, text, fontSize, uxp, renderVariant, options) {
  try {
    return (
      fontSize +
      "|" +
      (uxp ? "u" : "b") +
      "|" +
      renderVariant +
      "|" +
      text +
      "|" +
      JSON.stringify([
        options?.textKind || "",
        options?.paragraphWidthRatio ?? null,
        options?.preserveWarp === true
      ]) +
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
  // Interactive drafts use fewer effect layers, so keep their cache separate
  // from the full-quality render that follows once input settles.
  const renderVariant = quality === "interactive" ? "interactive" : "full";
  try {
    key = previewCacheKey(config, text, fontSize, isUxpRuntime(), renderVariant, options);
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
    const stage = renderPreviewInternal(
      containerEl,
      config,
      sampleTextOverride,
      fontSize,
      quality,
      options
    );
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