import { Preset } from "../presets/preset-validator";

export class PreviewEngine {
  renderPresetPreset(element: HTMLElement, preset: Preset, text = "BOOM!") {
    element.textContent = text;
    element.style.cssText = this.previewCss(preset);
  }

  previewCss(preset: Preset): string {
    const shadow = preset.shadow.enabled
      ? `${preset.shadow.distance}px ${preset.shadow.distance}px ${preset.shadow.blur}px ${preset.shadow.color}`
      : "none";
    const stroke = preset.stroke.enabled ? preset.stroke.width : 0;
    const warpTransforms: Record<string, string> = {
      none: "rotate(0deg)",
      arc: "rotate(-3deg) skewX(-3deg)",
      arch: "rotate(-2deg) skewY(-2deg)",
      arcLower: "rotate(2deg)",
      arcUpper: "rotate(-2deg)",
      squeeze: "scaleX(.82)",
      bulge: "scaleY(1.12)",
      wave: "rotate(-4deg) skewX(-6deg)",
      flag: "skewX(-10deg) rotate(-3deg)",
      fish: "skewX(8deg) scaleY(.86)",
      rise: "skewX(-8deg) translateY(-4px)",
      slant: "skewX(-14deg)",
      shellLow: "rotate(-5deg) scaleY(.88)",
      shellUpper: "rotate(5deg) scaleY(1.08)",
      inflate: "scale(1.06, 1.14)",
      twist: "skewX(-7deg) rotate(6deg)",
      fisheye: "scale(1.08, .92)",
    };
    return [
      `color:${preset.fill.color}`,
      `-webkit-text-stroke:${stroke}px ${preset.stroke.color}`,
      `text-shadow:${shadow}`,
      `font-family:${preset.font.family || "Impact"}, Impact, Arial, sans-serif`,
      `letter-spacing:${preset.typography.tracking / 100}px`,
      `transform:${warpTransforms[preset.warp.style] || "rotate(0deg)"}`,
    ].join(";");
  }
}
