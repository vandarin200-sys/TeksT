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

  async chooseFontFile(): Promise<{ status: "selected" | "cancelled" | "invalid"; name: string | null }> {
    let uxp: any;
    try {
      uxp = require("uxp");
    } catch {
      return { status: "invalid", name: null };
    }
    const fs = uxp?.storage?.localFileSystem;
    if (!fs?.getFileForOpening) return { status: "invalid", name: null };
    try {
      const entry = await fs.getFileForOpening({
        types: ["ttf", "otf"],
        allowMultiple: false,
      });
      if (!entry) return { status: "cancelled", name: null };
      const name = typeof entry.name === "string" ? entry.name : "";
      if (!/\.(ttf|otf)$/i.test(name)) return { status: "invalid", name: null };
      const safeName = name.replace(/[\u0000-\u001F\u007F]/g, "").trim();
      return safeName ? { status: "selected", name: safeName } : { status: "invalid", name: null };
    } catch (error: any) {
      if (error?.name === "AbortError" || error?.code === "USER_CANCELLED") {
        return { status: "cancelled", name: null };
      }
      throw error;
    }
  }
}
