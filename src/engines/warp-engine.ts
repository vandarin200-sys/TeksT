import { PhotoshopAdapter } from "../core/photoshop-adapter";

export type WarpKind =
  | "none" | "arc" | "arcLower" | "arcUpper" | "arch" | "squeeze" | "bulge"
  | "wave" | "flag" | "fish" | "rise" | "slant" | "shellLow" | "shellLower"
  | "shellUpper" | "inflate" | "twist" | "fisheye";

export interface WarpConfig {
  style: WarpKind;
  bend: number;
  horizontalDistortion: number;
  verticalDistortion: number;
  direction: "horizontal" | "vertical";
}

const SUPPORTED_NATIVE_STYLES = new Set([
  "none", "arc", "arcLower", "arcUpper", "arch", "squeeze", "bulge", "wave",
  "flag", "fish", "rise", "slant", "shellLow", "shellLower", "shellUpper",
  "inflate", "twist", "fisheye",
]);

export class WarpEngine {
  constructor(private adapter: PhotoshopAdapter) {}

  isNativeStyle(style: string): boolean {
    return SUPPORTED_NATIVE_STYLES.has(style);
  }

  normalize(config: WarpConfig): WarpConfig {
    const style = this.isNativeStyle(config.style) ? config.style : "none";
    return {
      style,
      bend: clampWarpValue(config.bend),
      horizontalDistortion: clampWarpValue(config.horizontalDistortion),
      verticalDistortion: clampWarpValue(config.verticalDistortion),
      direction: config.direction === "vertical" ? "vertical" : "horizontal",
    };
  }

  apply(config: WarpConfig) {
    if (!this.isNativeStyle(config.style)) {
      return Promise.reject(new Error(`Warp style "${String(config.style)}" is not supported in this Photoshop UXP version.`));
    }
    return this.adapter.setWarp(this.normalize(config));
  }

  reset() {
    return this.adapter.resetWarp();
  }
}

function clampWarpValue(value: number): number {
  return Number.isFinite(value) ? Math.max(-100, Math.min(100, value)) : 0;
}
