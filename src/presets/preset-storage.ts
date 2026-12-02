const STORAGE_KEY = "tekst.presets.v2";

export class PresetStorage {
  async list(): Promise<any[]> {
    const value = localStorage.getItem(STORAGE_KEY);
    if (!value) return [];
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  async save(presets: any[]): Promise<void> {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(presets));
  }

  async add(preset: any): Promise<any[]> {
    const presets = await this.list();
    const existing = presets.findIndex((item) => item.id === preset.id);
    if (existing >= 0) presets[existing] = preset;
    else presets.push(preset);
    await this.save(presets);
    return presets;
  }

  async remove(id: string): Promise<any[]> {
    const presets = (await this.list()).filter((item) => item.id !== id);
    await this.save(presets);
    return presets;
  }
}
