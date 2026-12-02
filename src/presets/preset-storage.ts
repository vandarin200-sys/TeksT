import { validatePreset } from "./preset-validator";

const STORAGE_KEY = "tekst.presets.v2";

export class PresetStorage {
  async list(): Promise<any[]> {
    try {
      const value = localStorage.getItem(STORAGE_KEY);
      if (!value) return [];
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  async save(presets: any[]): Promise<void> {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(presets));
    } catch (error) {
      throw new Error("Preset storage is unavailable in this Photoshop session.");
    }
  }

  async add(preset: any): Promise<any[]> {
    const valid = validatePreset(preset);
    const presets = (await this.list()).map((value) => {
      try {
        return validatePreset(value);
      } catch {
        return null;
      }
    }).filter((value): value is any => value !== null);
    const existing = presets.findIndex((item) => item.id === valid.id);
    if (existing >= 0) presets[existing] = valid;
    else presets.push(valid);
    await this.save(presets);
    return presets;
  }

  async remove(id: string): Promise<any[]> {
    const presets = (await this.list()).filter((item) => item.id !== id);
    await this.save(presets);
    return presets;
  }
}
