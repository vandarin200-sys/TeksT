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
  if (!isPlainObject(value)) throw new Error("Preset must be a JSON object.");
  const preset = value as Record<string, unknown>;
  if (typeof preset.id !== "string" || !preset.id.trim()) throw new Error("Preset id is required.");
  if (typeof preset.name !== "string" || !preset.name.trim()) throw new Error("Preset name is required.");
  if (typeof preset.category !== "string" || !preset.category.trim()) throw new Error("Preset category is required.");
  if (!isPlainObject(preset.font) || typeof preset.font.family !== "string" || !preset.font.family.trim()) {
    throw new Error("Preset font.family is required.");
  }
  if (!isPlainObject(preset.warp) || typeof preset.warp.style !== "string" || !preset.warp.style.trim()) {
    throw new Error("Preset warp.style is required.");
  }
  const font = preset.font as Record<string, unknown>;
  const warp = preset.warp as Record<string, unknown>;
  const typography = isPlainObject(preset.typography) ? preset.typography : {};
  const fill = isPlainObject(preset.fill) ? preset.fill : {};
  const stroke = isPlainObject(preset.stroke) ? preset.stroke : {};
  const shadow = isPlainObject(preset.shadow) ? preset.shadow : {};

  return {
    id: safeText(preset.id, 100),
    name: safeText(preset.name, 120),
    category: safeText(preset.category, 80),
    favorite: Boolean(preset.favorite),
    font: {
      family: safeText(font.family, 160),
      style: typeof font.style === "string" ? safeText(font.style, 80, "Regular") : "Regular",
    },
    typography: {
      size: clampNumber(typography.size, 1, 5400, 120),
      tracking: clampNumber(typography.tracking, -1000, 1000, 0),
      leading: clampNumber(typography.leading, 0, 4999.99, 144),
      horizontalScale: clampNumber(typography.horizontalScale, 0, 1000, 100),
      verticalScale: clampNumber(typography.verticalScale, 0, 1000, 100),
    },
    warp: {
      type: warp.type === "custom" ? "custom" : "native",
      style: safeText(warp.style, 40, "none"),
      bend: clampNumber(warp.bend, -100, 100, 0),
      horizontalDistortion: clampNumber(warp.horizontalDistortion, -100, 100, 0),
      verticalDistortion: clampNumber(warp.verticalDistortion, -100, 100, 0),
      direction: warp.direction === "vertical" ? "vertical" : "horizontal",
    },
    fill: {
      type: fill.type === "linear" || fill.type === "radial" ? fill.type : "solid",
      color: validHex(fill.color) ? fill.color : "#ffffff",
      stops: Array.isArray(fill.stops) ? sanitizeStops(fill.stops) : undefined,
    },
    stroke: {
      enabled: Boolean(stroke.enabled),
      color: validHex(stroke.color) ? stroke.color : "#000000",
      width: clampNumber(stroke.width, 0, 30, 0),
      position: stroke.position === "inside" || stroke.position === "center" ? stroke.position : "outside",
      multiple: Array.isArray(stroke.multiple)
        ? stroke.multiple.slice(0, 20).map((n) => clampNumber(n, 0, 30, 0))
        : [],
    },
    shadow: {
      enabled: Boolean(shadow.enabled),
      distance: clampNumber(shadow.distance, -300, 300, 0),
      angle: clampNumber(shadow.angle, -180, 180, 120),
      blur: clampNumber(shadow.blur, 0, 250, 0),
      opacity: clampNumber(shadow.opacity, 0, 100, 75),
      color: validHex(shadow.color) ? shadow.color : "#000000",
    },
    effects: sanitizeEffects(preset.effects),
  };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype;
}

function safeText(value: unknown, maxLength: number, fallback = ""): string {
  if (typeof value !== "string") return fallback;
  const text = value.replace(/[\u0000-\u001F\u007F]/g, "").trim();
  return text ? text.slice(0, maxLength) : fallback;
}

function sanitizeEffects(value: unknown): Record<string, unknown> {
  if (!isPlainObject(value)) return {};
  const allowed = ["outerGlow", "gradientOverlay"];
  const result: Record<string, unknown> = {};
  for (const key of allowed) {
    if (typeof value[key] === "boolean" || typeof value[key] === "string" || typeof value[key] === "number") {
      result[key] = value[key];
    }
  }
  return result;
}

function sanitizeStops(value: unknown[]): Array<{ offset: number; color: string }> | undefined {
  const stops = value.slice(0, 20).flatMap((item) => {
    if (!isPlainObject(item)) return [];
    if (!validHex(item.color)) return [];
    return [{ offset: clampNumber(item.offset, 0, 100, 0), color: item.color }];
  });
  return stops.length ? stops : undefined;
}

function validHex(value: unknown): value is string {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
}
