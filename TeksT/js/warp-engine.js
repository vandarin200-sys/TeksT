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
const { action } = _uxpRequire("photoshop");
import { selectLayerById } from "./photoshop.js";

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

export const CUSTOM_WARP_STYLES = new Set(["wedge", "slant"]);

export function getWarpModeInfo(styleKey) {
  if (CUSTOM_WARP_STYLES.has(styleKey)) {
    return {
      mode: "custom",
      label: "Custom Warp (Transform + Closest Envelope)",
      nativeFallback: styleKey === "wedge" ? "warpRise" : "warpNone"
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
  await action.batchPlay(
    [
      {
        _obj: "set",
        _target: [{ _ref: "textLayer", _id: layerId }],
        to: {
          _obj: "textLayer",
          warp: {
            _obj: "warp",
            warpStyle: { _enum: "warpStyle", _value: psWarpStyle },
            warpValue: psWarpStyle === "warpNone" ? 0 : bend,
            warpPerspective: hDist,
            warpPerspectiveOther: vDist,
            warpRotate: { _enum: "orientation", _value: direction }
          }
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

  const modeInfo = getWarpModeInfo(style);
  const psWarpStyle = modeInfo.mode === "native" ? modeInfo.nativeValue : modeInfo.nativeFallback;
  const domStyle = modeInfo.mode === "native" ? style : style === "wedge" ? "rise" : "none";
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

  // Send the descriptor as well, even when the DOM write reported success:
  // on some builds the DOM accepts the value without committing it. The
  // descriptor is the same warp, so whichever path lands produces this result.
  let descriptorError = null;
  try {
    await applyWarpDescriptor(layer.id, psWarpStyle, bend, hDist, vDist, direction);
  } catch (err) {
    descriptorError = err;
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

  // If Custom Warp is selected, apply non-destructive vector/text layer skew or taper transform
  if (modeInfo.mode === "custom") {
    const skewAngle = style === "slant" ? Math.round((bend / 100) * -18) : 0;
    const scaleY = style === "wedge" ? 100 + Math.round((vDist / 100) * 14) : 100;

    if (skewAngle !== 0 || scaleY !== 100) {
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
      } catch (_) {
        // Transform is best-effort for custom warps.
      }
    }
  }

  return { ...modeInfo, confirmed };
}
