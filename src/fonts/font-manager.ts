import { PhotoshopAdapter } from "../core/photoshop-adapter";
import { FontDetector, DetectedFont } from "./font-detector";

export class FontManager {
  private detector = new FontDetector();
  private fonts: DetectedFont[] = [];

  constructor(private adapter: PhotoshopAdapter) {}

  async refresh(): Promise<DetectedFont[]> {
    const values = await this.adapter.getInstalledFonts();
    this.fonts = this.detector.detect(values);
    return this.fonts;
  }

  search(term: string): DetectedFont[] {
    const needle = term.trim().toLowerCase();
    return needle
      ? this.fonts.filter((font) => font.name.toLowerCase().includes(needle) || font.postScriptName.toLowerCase().includes(needle))
      : this.fonts;
  }

  findAlternative(missingFamily: string): DetectedFont | null {
    if (!this.fonts.length) return null;
    const lower = missingFamily.toLowerCase();
    return this.fonts.find((font) => font.name.toLowerCase().includes(lower.slice(0, 4))) || this.fonts[0];
  }

  async chooseFontFile(): Promise<string | null> {
    const uxp = require("uxp");
    const fs = uxp.storage.localFileSystem;
    try {
      const entry = await fs.getFileForOpening({
        types: ["ttf", "otf"],
        allowMultiple: false,
      });
      return entry?.name || null;
    } catch (error: any) {
      if (error?.name === "AbortError") return null;
      throw error;
    }
  }
}
