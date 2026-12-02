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

export class PhotoshopAdapter {
  private get photoshop() {
    return require("photoshop");
  }

  async getSelectedTextLayers(): Promise<any[]> {
    return executeModal(() => {
      const app = this.photoshop.app;
      if (!app.activeDocument) return [];
      return app.activeDocument.activeLayers.filter(
        (layer: any) => layer.kind === "text" || layer.kind === this.photoshop.constants.LayerKind.TEXT
      );
    }, { commandName: "TeksT detect selected text layers" });
  }

  async inspectSelectedText(): Promise<TextLayerSnapshot | null> {
    const layers = await this.getSelectedTextLayers();
    if (!layers.length) return null;
    const layer = layers[0];
    const text = layer.textItem;
    const character = text.characterStyle;
    const warp = text.warpStyle;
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
      const copies: any[] = [];
      for (const layer of app.activeDocument.activeLayers) {
        if (layer.kind === "text" || layer.kind === this.photoshop.constants.LayerKind.TEXT) {
          copies.push(layer.duplicate());
        }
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
    stroke?: { color: string; width: number };
    shadow?: { color: string; distance: number; angle: number; blur: number; opacity: number };
  }): Promise<number> {
    return executeModal(() => {
      const app = this.photoshop.app;
      if (!app.activeDocument) throw new Error("Open a Photoshop document first.");
      let count = 0;
      for (const layer of app.activeDocument.activeLayers) {
        const text = layer.textItem;
        if (!text) continue;
        if (config.font) text.characterStyle.font = config.font;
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
        if (config.stroke && config.stroke.width > 0) {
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
        if (config.shadow && config.shadow.distance > 0) {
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
      for (const layer of app.activeDocument.activeLayers) {
        const text = layer.textItem;
        if (!text) continue;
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
      for (const layer of app.activeDocument.activeLayers) {
        if (!layer.textItem) continue;
        await layer.textItem.warpStyle.reset();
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
      return Array.from(new Set(fonts.map((font: any) => font.postScriptName || font.name).filter(Boolean)));
    }, { commandName: "TeksT refresh fonts" });
  }
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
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
