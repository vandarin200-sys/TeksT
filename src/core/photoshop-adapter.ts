import { executeModal } from "./modal-executor";

export interface TextLayerSnapshot {
  id: number;
  name: string;
  contents: string;
  font: string;
  fontSize: number;
  tracking: number;
  leading: number | null;
  horizontalScale: number;
  verticalScale: number;
  warpStyle: string;
  bend: number;
  horizontalDistortion: number;
  verticalDistortion: number;
  direction: string;
}

const SUPPORTED_WARP_STYLES = new Set([
  "none", "arc", "arcLower", "arcUpper", "arch", "squeeze", "bulge", "wave",
  "flag", "fish", "rise", "slant", "shellLow", "shellLower", "shellUpper",
  "inflate", "twist", "fisheye",
]);

export function isTextLayer(layer: any, photoshop?: any): boolean {
  if (!layer || typeof layer !== "object") return false;
  if (layer.textItem) return true;
  const textKind = photoshop?.constants?.LayerKind?.TEXT;
  return layer.kind === "text" || (textKind !== undefined && layer.kind === textKind);
}

export function filterTextLayers(layers: unknown[], photoshop?: any): any[] {
  return Array.isArray(layers) ? layers.filter((layer) => isTextLayer(layer, photoshop)) : [];
}

export function createTextLayerDuplicates(layers: unknown[], photoshop?: any): any[] {
  const copies: any[] = [];
  for (const layer of filterTextLayers(layers, photoshop)) {
    if (typeof (layer as any)?.duplicate === "function") {
      const copy = (layer as any).duplicate();
      if (copy?.textItem) copies.push(copy);
    }
  }
  return copies;
}

export class PhotoshopAdapter {
  private get photoshop() {
    return require("photoshop");
  }

  async getSelectedTextLayers(): Promise<any[]> {
    return executeModal(() => {
      const app = this.photoshop.app;
      if (!app.activeDocument) return [];
      return filterTextLayers(app.activeDocument.activeLayers, this.photoshop);
    }, { commandName: "TeksT detect selected text layers" });
  }

  async inspectSelectedText(): Promise<TextLayerSnapshot | null> {
    const layers = await this.getSelectedTextLayers();
    if (!layers.length) return null;
    const layer = layers[0];
    const text = layer.textItem;
    if (!text) return null;
    const character = text.characterStyle || {};
    const warp = text.warpStyle || {};
    return {
      id: layer.id,
      name: layer.name,
      contents: text.contents,
      font: character.font || "",
      fontSize: character.size || 0,
      tracking: character.tracking || 0,
      leading: character.leading ?? null,
      horizontalScale: character.horizontalScale || 100,
      verticalScale: character.verticalScale || 100,
      warpStyle: String(warp.style || "none").toLowerCase(),
      bend: warp.bend || 0,
      horizontalDistortion: warp.horizontalDistortion || 0,
      verticalDistortion: warp.verticalDistortion || 0,
      direction: String(warp.direction || "horizontal").toLowerCase(),
    };
  }

  async duplicateSelectedLayers(): Promise<any[]> {
    return executeModal(() => {
      const app = this.photoshop.app;
      if (!app.activeDocument) throw new Error("Open a Photoshop document first.");
      const selected = filterTextLayers(app.activeDocument.activeLayers, this.photoshop);
      if (!selected.length) throw new Error("Select at least one text layer.");
      const copies = createTextLayerDuplicates(selected, this.photoshop);
      if (!copies.length) throw new Error("Select at least one text layer.");
      if (app.activeDocument.activeLayers === undefined) {
        throw new Error("Photoshop cannot set duplicate selection in this API version.");
      }
      try {
        app.activeDocument.activeLayers = copies;
      } catch (error) {
        throw new Error("Could not select the duplicated text layers. Original layers were not changed.");
      }
      return copies;
    }, { commandName: "TeksT duplicate selected text" });
  }

  async setSelectedTextStyle(config: {
    font?: string;
    size?: number;
    tracking?: number;
    leading?: number;
    horizontalScale?: number;
    verticalScale?: number;
    fill?: string;
    stroke?: { enabled: boolean; color: string; width: number };
    shadow?: { enabled: boolean; color: string; distance: number; angle: number; blur: number; opacity: number };
  }): Promise<number> {
    return executeModal(() => {
      const app = this.photoshop.app;
      if (!app.activeDocument) throw new Error("Open a Photoshop document first.");
      let count = 0;
      for (const layer of filterTextLayers(app.activeDocument.activeLayers, this.photoshop)) {
        const text = layer.textItem;
        if (!text?.characterStyle) continue;
        if (config.font) text.characterStyle.font = safeFontName(config.font);
        if (config.size !== undefined) text.characterStyle.size = config.size;
        if (config.tracking !== undefined) text.characterStyle.tracking = config.tracking;
        if (config.leading !== undefined) text.characterStyle.leading = config.leading;
        if (config.horizontalScale !== undefined) text.characterStyle.horizontalScale = config.horizontalScale;
        if (config.verticalScale !== undefined) text.characterStyle.verticalScale = config.verticalScale;
        if (config.fill) {
          const rgb = this.hexToRgb(config.fill);
          const solid = awaitSolidColor(this.photoshop, rgb);
          text.characterStyle.color = solid;
        }
        if (config.stroke?.enabled && config.stroke.width > 0) {
          const outline = layer.duplicate();
          outline.name = `${layer.name} - TeksT Outline`;
          const outlineText = outline.textItem;
          const rgb = this.hexToRgb(config.stroke.color);
          outlineText.characterStyle.color = awaitSolidColor(this.photoshop, rgb);
          if (config.size !== undefined) {
            outlineText.characterStyle.size = config.size + config.stroke.width * 2;
          } else if (text.characterStyle.size) {
            outlineText.characterStyle.size = text.characterStyle.size + config.stroke.width * 2;
          }
          if (typeof (outline as any).moveBelow === "function") {
            (outline as any).moveBelow(layer);
          }
        }
        if (config.shadow?.enabled && config.shadow.distance !== 0) {
          const shadow = layer.duplicate();
          shadow.name = `${layer.name} - TeksT Shadow`;
          const shadowText = shadow.textItem;
          const rgb = this.hexToRgb(config.shadow.color);
          shadowText.characterStyle.color = awaitSolidColor(this.photoshop, rgb);
          shadow.opacity = Math.max(1, Math.min(100, config.shadow.opacity));
          const angle = (config.shadow.angle * Math.PI) / 180;
          const point = shadowText.textClickPoint;
          shadowText.textClickPoint = {
            x: point.x + Math.cos(angle) * config.shadow.distance,
            y: point.y + Math.sin(angle) * config.shadow.distance,
          };
          if (typeof (shadow as any).moveBelow === "function") {
            (shadow as any).moveBelow(layer);
          }
        }
        count++;
      }
      if (!count) throw new Error("Select at least one text layer.");
      return count;
    }, { commandName: "TeksT apply typography style" });
  }

  async setWarp(config: {
    style: string;
    bend: number;
    horizontalDistortion: number;
    verticalDistortion: number;
    direction: "horizontal" | "vertical";
  }): Promise<number> {
    return executeModal(() => {
      const app = this.photoshop.app;
      if (!app.activeDocument) throw new Error("Open a Photoshop document first.");
      let count = 0;
      for (const layer of filterTextLayers(app.activeDocument.activeLayers, this.photoshop)) {
        const text = layer.textItem;
        if (!text?.warpStyle) continue;
        if (!SUPPORTED_WARP_STYLES.has(config.style)) {
          throw new Error(`Warp style "${config.style}" is not supported in this Photoshop UXP version.`);
        }
        const warp = text.warpStyle;
        warp.style = config.style;
        warp.bend = clamp(config.bend, -100, 100);
        warp.horizontalDistortion = clamp(config.horizontalDistortion, -100, 100);
        warp.verticalDistortion = clamp(config.verticalDistortion, -100, 100);
        warp.direction = config.direction === "vertical" ? "vertical" : "horizontal";
        count++;
      }
      if (!count) throw new Error("Select at least one text layer.");
      return count;
    }, { commandName: "TeksT apply native text warp" });
  }

  async resetWarp(): Promise<number> {
    return executeModal(async () => {
      const app = this.photoshop.app;
      if (!app.activeDocument) throw new Error("Open a Photoshop document first.");
      let count = 0;
      for (const layer of filterTextLayers(app.activeDocument.activeLayers, this.photoshop)) {
        const warp = layer.textItem?.warpStyle;
        if (!warp) continue;
        if (warp && typeof warp.reset === "function") {
          await warp.reset();
        } else if (warp) {
          warp.style = "none";
          warp.bend = 0;
          warp.horizontalDistortion = 0;
          warp.verticalDistortion = 0;
        }
        count++;
      }
      if (!count) throw new Error("Select at least one text layer.");
      return count;
    }, { commandName: "TeksT reset text warp" });
  }

  private hexToRgb(hex: string) {
    const value = hex.replace("#", "");
    return {
      red: parseInt(value.slice(0, 2), 16),
      green: parseInt(value.slice(2, 4), 16),
      blue: parseInt(value.slice(4, 6), 16),
    };
  }

  async getInstalledFonts(): Promise<string[]> {
    return executeModal(() => {
      const fonts = this.photoshop.app.fonts || [];
      const values = Array.isArray(fonts) ? fonts : Array.from(fonts);
      return Array.from(new Set(values.map((font: any) => typeof font === "string" ? font : font.postScriptName || font.name).filter(Boolean)));
    }, { commandName: "TeksT refresh fonts" });
  }
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function safeFontName(value: string): string {
  return value.replace(/[\u0000-\u001F\u007F]/g, "").trim().slice(0, 160);
}

function awaitSolidColor(photoshop: any, rgb: { red: number; green: number; blue: number }) {
  const SolidColor = photoshop.app.SolidColor;
  if (!SolidColor) throw new Error("Solid text color is unavailable in this Photoshop version.");
  const color = new SolidColor();
  color.rgb.red = rgb.red;
  color.rgb.green = rgb.green;
  color.rgb.blue = rgb.blue;
  return color;
}
