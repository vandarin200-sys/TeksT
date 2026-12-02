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
      bend: Math.max(-100, Math.min(100, config.bend)),
      horizontalDistortion: Math.max(-100, Math.min(100, config.horizontalDistortion)),
      verticalDistortion: Math.max(-100, Math.min(100, config.verticalDistortion)),
      direction: config.direction === "vertical" ? "vertical" : "horizontal",
    };
  }

  apply(config: WarpConfig) {
    return this.adapter.setWarp(this.normalize(config));
  }

  reset() {
    return this.adapter.resetWarp();
  }
}
