export interface StrokeConfig {
  enabled: boolean;
  color: string;
  width: number;
  position: "inside" | "center" | "outside";
  multiple: number[];
}

export interface ShadowConfig {
  enabled: boolean;
  distance: number;
  angle: number;
  blur: number;
  opacity: number;
  color: string;
}

export interface StyleConfig {
  fill: { type: "solid" | "linear" | "radial"; color: string };
  stroke: StrokeConfig;
  shadow: ShadowConfig;
  effects: Record<string, unknown>;
}

export class StyleEngine {
  normalize(config: StyleConfig): StyleConfig {
    return {
      fill: {
        type: config.fill?.type === "radial" || config.fill?.type === "linear" ? config.fill.type : "solid",
        color: /^#[0-9a-f]{6}$/i.test(config.fill?.color || "") ? config.fill.color : "#ffffff",
      },
      stroke: {
        enabled: Boolean(config.stroke?.enabled),
        color: /^#[0-9a-f]{6}$/i.test(config.stroke?.color || "") ? config.stroke.color : "#000000",
        width: Math.max(0, Math.min(30, config.stroke?.width || 0)),
        position: config.stroke?.position || "outside",
        multiple: (config.stroke?.multiple || []).filter((item) => item >= 0 && item <= 30),
      },
      shadow: {
        enabled: Boolean(config.shadow?.enabled),
        distance: Math.max(-300, Math.min(300, config.shadow?.distance || 0)),
        angle: Math.max(-180, Math.min(180, config.shadow?.angle || 120)),
        blur: Math.max(0, Math.min(250, config.shadow?.blur || 0)),
        opacity: Math.max(0, Math.min(100, config.shadow?.opacity || 75)),
        color: /^#[0-9a-f]{6}$/i.test(config.shadow?.color || "") ? config.shadow.color : "#000000",
      },
      effects: config.effects || {},
    };
  }

  previewCss(config: StyleConfig): string {
    const style = this.normalize(config);
    const shadow = style.shadow.enabled
      ? `${style.shadow.distance}px ${style.shadow.distance}px ${style.shadow.blur}px ${style.shadow.color}`
      : "none";
    return `color:${style.fill.color};-webkit-text-stroke:${style.stroke.enabled ? style.stroke.width : 0}px ${style.stroke.color};text-shadow:${shadow}`;
  }
}
