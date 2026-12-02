export interface Preset {
  id: string;
  name: string;
  category: string;
  favorite?: boolean;
  font: { family: string; style: string };
  typography: { size: number; tracking: number; leading: number; horizontalScale: number; verticalScale: number };
  warp: { type: "native" | "custom"; style: string; bend: number; horizontalDistortion: number; verticalDistortion: number; direction: "horizontal" | "vertical" };
  fill: { type: "solid" | "linear" | "radial"; color: string; stops?: Array<{ offset: number; color: string }> };
  stroke: { enabled: boolean; color: string; width: number; position: "inside" | "center" | "outside"; multiple: number[] };
  shadow: { enabled: boolean; distance: number; angle: number; blur: number; opacity: number; color: string };
  effects: Record<string, unknown>;
}

export function validatePreset(value: unknown): Preset {
  if (!value || typeof value !== "object") throw new Error("Preset must be a JSON object.");
  const preset = value as Record<string, any>;
  if (!preset.id || typeof preset.id !== "string") throw new Error("Preset id is required.");
  if (!preset.name || typeof preset.name !== "string") throw new Error("Preset name is required.");
  if (!preset.category || typeof preset.category !== "string") throw new Error("Preset category is required.");
  if (!preset.font || typeof preset.font.family !== "string") throw new Error("Preset font.family is required.");
  if (!preset.warp || typeof preset.warp.style !== "string") throw new Error("Preset warp.style is required.");

  return {
    id: preset.id,
    name: preset.name,
    category: preset.category,
    favorite: Boolean(preset.favorite),
    font: { family: preset.font.family, style: typeof preset.font.style === "string" ? preset.font.style : "Regular" },
    typography: {
      size: clampNumber(preset.typography?.size, 1, 5400, 120),
      tracking: clampNumber(preset.typography?.tracking, -1000, 1000, 0),
      leading: clampNumber(preset.typography?.leading, 0, 4999.99, 144),
      horizontalScale: clampNumber(preset.typography?.horizontalScale, 0, 1000, 100),
      verticalScale: clampNumber(preset.typography?.verticalScale, 0, 1000, 100),
    },
    warp: {
      type: preset.warp.type === "custom" ? "custom" : "native",
      style: preset.warp.style,
      bend: clampNumber(preset.warp.bend, -100, 100, 0),
      horizontalDistortion: clampNumber(preset.warp.horizontalDistortion, -100, 100, 0),
      verticalDistortion: clampNumber(preset.warp.verticalDistortion, -100, 100, 0),
      direction: preset.warp.direction === "vertical" ? "vertical" : "horizontal",
    },
    fill: {
      type: preset.fill?.type === "linear" || preset.fill?.type === "radial" ? preset.fill.type : "solid",
      color: validHex(preset.fill?.color) ? preset.fill.color : "#ffffff",
      stops: Array.isArray(preset.fill?.stops) ? preset.fill.stops : undefined,
    },
    stroke: {
      enabled: Boolean(preset.stroke?.enabled),
      color: validHex(preset.stroke?.color) ? preset.stroke.color : "#000000",
      width: clampNumber(preset.stroke?.width, 0, 30, 0),
      position: preset.stroke?.position === "inside" || preset.stroke?.position === "center" ? preset.stroke.position : "outside",
      multiple: Array.isArray(preset.stroke?.multiple) ? preset.stroke.multiple.map((n: number) => clampNumber(n, 0, 30, 0)) : [],
    },
    shadow: {
      enabled: Boolean(preset.shadow?.enabled),
      distance: clampNumber(preset.shadow?.distance, -300, 300, 0),
      angle: clampNumber(preset.shadow?.angle, -180, 180, 120),
      blur: clampNumber(preset.shadow?.blur, 0, 250, 0),
      opacity: clampNumber(preset.shadow?.opacity, 0, 100, 75),
      color: validHex(preset.shadow?.color) ? preset.shadow.color : "#000000",
    },
    effects: preset.effects && typeof preset.effects === "object" ? preset.effects : {},
  };
}

function validHex(value: unknown): value is string {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
}
