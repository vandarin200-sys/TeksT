import { Preset } from "../presets/preset-validator";

export interface SfxOptions {
  text: string;
  category: string;
  size: number;
}

export class SfxEngine {
  presets: Record<string, Preset[]> = {};

  createPreset(options: SfxOptions, preset: Preset): Preset {
    return {
      ...preset,
      id: `sfx-generated-${Date.now()}`,
      name: `${options.text} Custom`,
      category: options.category,
      typography: { ...preset.typography, size: options.size },
    };
  }
}
