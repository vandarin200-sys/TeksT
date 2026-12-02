import { PhotoshopAdapter } from "../core/photoshop-adapter";

export interface TypographyConfig {
  font?: string;
  size?: number;
  tracking?: number;
  leading?: number;
  horizontalScale?: number;
  verticalScale?: number;
  fill?: string;
  stroke?: { enabled: boolean; color: string; width: number };
  shadow?: { enabled: boolean; color: string; distance: number; angle: number; blur: number; opacity: number };
}

export class TypographyEngine {
  constructor(private adapter: PhotoshopAdapter) {}

  normalize(config: TypographyConfig): TypographyConfig {
    return {
      font: config.font,
      size: config.size === undefined ? undefined : Math.max(0.01, Math.min(5400, config.size)),
      tracking: config.tracking === undefined ? undefined : Math.round(Math.max(-1000, Math.min(1000, config.tracking))),
      leading: config.leading === undefined ? undefined : Math.max(0, Math.min(4999.99, config.leading)),
      horizontalScale: config.horizontalScale === undefined ? undefined : Math.max(0, Math.min(1000, config.horizontalScale)),
      verticalScale: config.verticalScale === undefined ? undefined : Math.max(0, Math.min(1000, config.verticalScale)),
      fill: config.fill,
      stroke: config.stroke,
      shadow: config.shadow,
    };
  }

  apply(config: TypographyConfig) {
    return this.adapter.setSelectedTextStyle(this.normalize(config));
  }
}
