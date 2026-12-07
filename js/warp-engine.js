/**
 * TeksT Native & Custom Envelope Warp Engine
 * Maps TeksT warp styles to Photoshop's native TextLayer warp descriptors
 * and transparently handles Custom Warp styles (Fan/Wedge, Slant) via non-destructive transforms.
 */

const _uxpRequire = (name) => {
  try {
    const nativeRequire = typeof globalThis !== "undefined" ? globalThis.require : null;
    if (typeof nativeRequire === "function") return nativeRequire(name);
    if (typeof window !== "undefined" && typeof window.require === "function") return window.require(name);
  } catch (_) {}
  return {};
};
const { action, app } = _uxpRequire("photoshop");
import { selectLayerById } from "./photoshop.js";
import { buildCustomWarpMesh, isCustomMeshStyle, normalizedMeshPoints } from "./warp-mesh.js";

export const NATIVE_WARP_MAP = {
  none: "warpNone",
  arc: "warpArc",
  arcLower: "warpArcLower",
  arcUpper: "warpArcUpper",
  arch: "warpArch",
  bulge: "warpBulge",
  shellLower: "warpShellLower",
  shellUpper: "warpShellUpper",
  flag: "warpFlag",
  wave: "warpWave",
  fish: "warpFish",
  rise: "warpRise",
  fisheye: "warpFisheye",
  inflate: "warpInflate",
  squeeze: "warpSqueeze",
  twist: "warpTwist"
};

export const CUSTOM_WARP_STYLES = new Set(["custom", "wedge", "slant"]);

export function getWarpModeInfo(styleKey) {
  if (CUSTOM_WARP_STYLES.has(styleKey)) {
    return {
      mode: "custom",
      label:
        styleKey === "custom"
          ? "Custom Warp (Editable 4×4 Mesh)"
          : "Custom Warp (4×4 Envelope Mesh)",
      nativeFallback: "warpNone"
    };
  }
  return {
    mode: "native",
    label: "Native Photoshop Warp",
    nativeValue: NATIVE_WARP_MAP[styleKey] || "warpNone"
  };
}

function clampPercent(val) {
  const num = Number(val);
  if (Number.isNaN(num)) return 0;
  return Math.max(-100, Math.min(100, num));
}

function warpStyleKey(value) {
  return String(value || "")
    .replace(/^warp/i, "")
    .replace(/[^a-z]/gi, "")
    .toLowerCase();
}

/**
 * Sends the warp through the descriptor API. The layer is targeted by ID so a
 * multi-selection can never warp a different layer.
 */
async function applyWarpDescriptor(layerId, psWarpStyle, bend, hDist, vDist, direction) {
  // Photoshop rejects the "set" command for TextItem.warpStyle on current
  // builds ("The command \"Set\" is not currently available"). The Transform
  // descriptor is the document-supported way to write a warp, and it also
  // works for clearing a warp with warpNone.
  await action.batchPlay(
    [
      {
        _obj: "transform",
        _target: [{ _ref: "layer", _id: layerId }],
        freeTransformCenterState: { _enum: "quadCenterState", _value: "QCSAverage" },
        offset: {
          _obj: "offset",
          horizontal: { _unit: "pixelsUnit", _value: 0 },
          vertical: { _unit: "pixelsUnit", _value: 0 }
        },
        warp: {
          _obj: "warp",
          warpStyle: { _enum: "warpStyle", _value: psWarpStyle },
          warpValue: psWarpStyle === "warpNone" ? 0 : bend,
          warpPerspective: hDist,
          warpPerspectiveOther: vDist,
          warpRotate: { _enum: "orientation", _value: direction }
        },
        _options: { dialogOptions: "dontDisplay" }
      }
    ],
    {}
  );
}

/**
 * Reads the warp back from the text layer. Returns "" when the host build does
 * not expose TextItem.warpStyle (Photoshop < 24.1).
 */
function readLayerBounds(layer) {
  try {
    const bounds = layer.boundsNoEffects || layer.bounds;
    if (!bounds) return null;
    const read = (value) => {
      if (value && typeof value === "object" && typeof value._value === "number") return value._value;
      const num = Number(value);
      return Number.isFinite(num) ? num : NaN;
    };
    const left = read(bounds.left);
    const top = read(bounds.top);
    const right = read(bounds.right);
    const bottom = read(bounds.bottom);
    if (![left, top, right, bottom].every(Number.isFinite)) return null;
    if (right <= left || bottom <= top) return null;
    return { left, top, right, bottom, width: right - left, height: bottom - top };
  } catch (_) {
    return null;
  }
}

async function applyCustomWarpMesh(layer, mesh) {
  const rectangle = {
    _obj: "rectangle",
    top: { _unit: "pixelsUnit", _value: mesh.bounds.top },
    left: { _unit: "pixelsUnit", _value: mesh.bounds.left },
    bottom: { _unit: "pixelsUnit", _value: mesh.bounds.bottom },
    right: { _unit: "pixelsUnit", _value: mesh.bounds.right }
  };
  // meshPoints must be an array of rationalPoint descriptors. The previous
  // _objList + parallel-array encoding was accepted as "warpCustom" but gave
  // Photoshop an empty mesh, which collapsed the text and left only its stroke
  // duplicates visible.
  const meshPoints = mesh.points.map((point) => ({
    _obj: "rationalPoint",
    horizontal: { _unit: "pixelsUnit", _value: point.x },
    vertical: { _unit: "pixelsUnit", _value: point.y }
  }));

  await action.batchPlay(
    [
      {
        _obj: "transform",
        _target: [{ _ref: "layer", _id: layer.id }],
        freeTransformCenterState: { _enum: "quadCenterState", _value: "QCSAverage" },
        offset: {
          _obj: "offset",
          horizontal: { _unit: "pixelsUnit", _value: 0 },
          vertical: { _unit: "pixelsUnit", _value: 0 }
        },
        warp: {
          _obj: "warp",
          warpStyle: { _enum: "warpStyle", _value: "warpCustom" },
          warpValue: 0,
          warpPerspective: 0,
          warpPerspectiveOther: 0,
          warpRotate: { _enum: "orientation", _value: "horizontal" },
          bounds: rectangle,
          uOrder: mesh.uOrder,
          vOrder: mesh.vOrder,
          customEnvelopeWarp: {
            _obj: "customEnvelopeWarp",
            meshPoints
          }
        }
      }
    ],
    {}
  );
}

async function applyLegacyCustomTransform(layer, style, bend, vDist) {
  const skewAngle = style === "slant" ? Math.round((bend / 100) * -18) : 0;
  const scaleY = style === "wedge" ? 100 + Math.round((vDist / 100) * 14) : 100;
  if (skewAngle === 0 && scaleY === 100) return false;
  try {
    await action.batchPlay(
      [
        {
          _obj: "transform",
          _target: [{ _ref: "layer", _id: layer.id }],
          freeTransformCenterState: { _enum: "quadCenterState", _value: "QCSAverage" },
          width: { _unit: "percentUnit", _value: 100 },
          height: { _unit: "percentUnit", _value: scaleY },
          skew: {
            _obj: "paint",
            horizontal: { _unit: "angleUnit", _value: skewAngle },
            vertical: { _unit: "angleUnit", _value: 0 }
          },
          _options: { dialogOptions: "dontDisplay" }
        }
      ],
      {}
    );
    return true;
  } catch (_) {
    return false;
  }
}

async function readFreshWarpStyle(layer) {
  // The layer object created before the descriptor write can keep a stale
  // TextItem. Re-select it and read the active layer instead.
  try {
    await selectLayerById(layer.id);
  } catch (_) {}
  try {
    const active = app && app.activeDocument && app.activeDocument.activeLayers
      ? app.activeDocument.activeLayers[0]
      : null;
    const warp = active && active.textItem && active.textItem.warpStyle;
    return warp ? String(warp.style || "") : "";
  } catch (_) {
    return "";
  }
}

function readWarpStyle(layer) {
  try {
    const textItem = layer.textItem;
    const warp = textItem && textItem.warpStyle;
    if (!warp) return "";
    return String(warp.style || "");
  } catch (_) {
    return "";
  }
}

/**
 * Applies the preset warp non-destructively.
 *
 * Photoshop 24.1+ exposes TextItem.warpStyle in the UXP DOM, which is the only
 * path that reliably changes Warp Text on current builds; the descriptor API is
 * kept as a fallback. The result is read back, and only a warp that Photoshop
 * confirms (or that was written without error) counts as applied, so the panel
 * can report a real failure instead of staying silent.
 */
export async function applyWarpToTextLayer(layer, warpConfig, options = {}) {
  const style = warpConfig?.style || "none";
  const bend = clampPercent(warpConfig?.bend ?? 0);
  const hDist = clampPercent(warpConfig?.horizontalDistortion ?? 0);
  const vDist = clampPercent(warpConfig?.verticalDistortion ?? 0);
  const direction = warpConfig?.direction === "vertical" ? "vertical" : "horizontal";

  // Callers that already selected this layer (Apply) skip the extra batchPlay.
  if (!options.skipSelect) await selectLayerById(layer.id);

  // Photoshop throws "the initial bounding rectangle is empty" when a
  // transform targets a text layer with no visible pixels. Report that before
  // sending any descriptor so the panel shows a clear message instead of a
  // native Photoshop error dialog.
  if (!readLayerBounds(layer)) {
    throw new Error("The selected text layer is empty, so there is nothing to warp.");
  }

  const modeInfo = getWarpModeInfo(style);

  if (isCustomMeshStyle(style)) {
    if (style === "custom" && !normalizedMeshPoints(warpConfig?.mesh)) {
      // A preset with the custom style but no stored mesh behaves like "none".
      try {
        await applyWarpDescriptor(layer.id, "warpNone", 0, 0, 0, "horizontal");
      } catch (_) {}
      return { ...modeInfo, confirmed: true, mesh: false };
    }
    // Clear any previous warp first so the measured bounds describe the
    // unwarped text; this keeps repeated Apply calls idempotent.
    let clearedViaDom = false;
    try {
      const textItem = layer.textItem;
      const warp = textItem && textItem.warpStyle;
      if (warp) {
        try {
          warp.style = "none";
          clearedViaDom = true;
        } catch (_) {}
        try {
          warp.bend = 0;
        } catch (_) {}
      }
    } catch (_) {}
    if (!clearedViaDom) {
      try {
        await applyWarpDescriptor(layer.id, "warpNone", 0, 0, 0, "horizontal");
      } catch (_) {}
    }

    const bounds = readLayerBounds(layer);
    if (!bounds) {
      throw new Error("Custom Warp needs the text layer's bounds; select the layer and try again.");
    }
    const mesh = buildCustomWarpMesh(style, warpConfig, bounds);
    if (!mesh) {
      throw new Error("Custom Warp could not build its envelope mesh for this layer.");
    }
    let lastError = null;
    let meshConfirmed = false;
    let meshCollapsed = false;
    try {
      await applyCustomWarpMesh(layer, mesh);
      const appliedStyle = await readFreshWarpStyle(layer);
      // An empty read means this build does not expose warpStyle; trust the
      // descriptor then. A reported built-in style means the mesh was rejected.
      if (!appliedStyle || warpStyleKey(appliedStyle) === "custom") {
        // A warp that wiped the layer's pixels is not a success; the text would
        // disappear from the document.
        const after = readLayerBounds(layer);
        const moved =
          after &&
          (Math.abs((after.left + after.right) / 2 - (bounds.left + bounds.right) / 2) > Math.max(bounds.width, bounds.height) ||
            Math.abs((after.top + after.bottom) / 2 - (bounds.top + bounds.bottom) / 2) > Math.max(bounds.width, bounds.height));
        if (after && after.width > 1 && after.height > 1 && !moved) meshConfirmed = true;
        else {
          meshCollapsed = true;
          lastError = new Error(
            moved
              ? "Photoshop moved the warped text away from its layer position."
              : "Photoshop collapsed the warped text layer (empty bounds)."
          );
        }
      }
    } catch (err) {
      lastError = err;
    }
    if (meshConfirmed) return { ...modeInfo, confirmed: true, mesh: true };
    if (meshCollapsed) {
      // Put the layer back so a rejected mesh cannot leave the user with an
      // empty (or off-canvas) text layer. Clearing the warp restores the
      // original glyph geometry.
      try {
        const textItem = layer.textItem;
        const warp = textItem && textItem.warpStyle;
        if (warp) warp.style = "none";
      } catch (_) {}
      try {
        await applyWarpDescriptor(layer.id, "warpNone", 0, 0, 0, "horizontal");
      } catch (_) {}
      throw lastError || new Error("Custom Warp collapsed the text layer.");
    }

    // Older or restricted builds may reject the custom envelope descriptor.
    // Fall back to the previous non-destructive transform so the control
    // still does something, and report that the mesh itself was not used.
    const usedFallback = await applyLegacyCustomTransform(layer, style, bend, vDist);
    if (usedFallback) return { ...modeInfo, confirmed: true, mesh: false };
    throw new Error(
      "Photoshop did not keep the custom envelope warp" +
        (lastError && lastError.message ? ": " + lastError.message : ".")
    );
  }

  const psWarpStyle = modeInfo.nativeValue;
  const domStyle = style;
  const domBend = psWarpStyle === "warpNone" ? 0 : bend;

  let domWrote = false;
  let domError = null;
  try {
    const textItem = layer.textItem;
    const warp = textItem && textItem.warpStyle;
    if (warp) {
      try {
        warp.style = domStyle;
        domWrote = true;
      } catch (err) {
        domError = err;
      }
      if (domWrote) {
        try {
          warp.bend = domBend;
        } catch (_) {}
        try {
          warp.horizontalDistortion = hDist;
        } catch (_) {}
        try {
          warp.verticalDistortion = vDist;
        } catch (_) {}
        try {
          warp.direction = direction;
        } catch (_) {}
      }
    }
  } catch (err) {
    domError = err;
  }

  // Only fall back to the descriptor when the DOM setter was unavailable.
  // Sending it after a successful DOM write made Photoshop show
  // "The command \"Set\" is not currently available" on some builds.
  let descriptorError = null;
  if (!domWrote) {
    try {
      await applyWarpDescriptor(layer.id, psWarpStyle, bend, hDist, vDist, direction);
    } catch (err) {
      descriptorError = err;
    }
  }

  if (!domWrote && descriptorError) {
    const reason =
      (descriptorError && descriptorError.message) ||
      (domError && domError.message) ||
      "warp is not supported by this Photoshop build";
    throw new Error(reason);
  }

  const confirmedStyle = readWarpStyle(layer);
  const confirmed = confirmedStyle
    ? warpStyleKey(confirmedStyle) === warpStyleKey(domStyle)
    : domWrote || !descriptorError;

  return { ...modeInfo, confirmed };
}
