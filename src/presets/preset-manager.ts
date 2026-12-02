import { Preset, validatePreset } from "./preset-validator";

export class PresetManager {
  private presets: Preset[];

  constructor(presets: unknown[] = []) {
    this.presets = presets.map(validatePreset);
  }

  list(category = "All", search = "", favoritesOnly = false): Preset[] {
    const term = search.trim().toLowerCase();
    return this.presets.filter((preset) =>
      (category === "All" || preset.category === category) &&
      (!favoritesOnly || preset.favorite) &&
      (!term || preset.name.toLowerCase().includes(term) || preset.category.toLowerCase().includes(term))
    );
  }

  get(id: string): Preset | undefined {
    return this.presets.find((preset) => preset.id === id);
  }

  add(preset: unknown): Preset {
    const valid = validatePreset(preset);
    const index = this.presets.findIndex((item) => item.id === valid.id);
    if (index >= 0) this.presets[index] = valid;
    else this.presets.push(valid);
    return valid;
  }

  remove(id: string): void {
    this.presets = this.presets.filter((preset) => preset.id !== id);
  }

  all(): Preset[] {
    return [...this.presets];
  }
}
