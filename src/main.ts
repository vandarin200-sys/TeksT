import { PhotoshopAdapter } from "./core/photoshop-adapter";
import { TypographyEngine } from "./engines/typography-engine";
import { WarpEngine, WarpConfig, WarpKind } from "./engines/warp-engine";
import { SfxEngine } from "./engines/sfx-engine";
import { PreviewEngine } from "./engines/preview-engine";
import { PresetManager } from "./presets/preset-manager";
import { PresetStorage } from "./presets/preset-storage";
import { builtInPresets } from "./presets/built-in-presets";
import { Preset, validatePreset } from "./presets/preset-validator";
import { FontManager } from "./fonts/font-manager";

try {
  const { entrypoints } = require("uxp");
  if (entrypoints?.setup) {
    entrypoints.setup({
      panels: {
        tekstPanel: {
          show() {},
          hide() {},
        },
      },
    });
  }
} catch (error) {
  console.warn("TeksT UXP entrypoint setup failed.", error);
}

const adapter = new PhotoshopAdapter();
const typography = new TypographyEngine(adapter);
const warp = new WarpEngine(adapter);
const sfx = new SfxEngine();
const preview = new PreviewEngine();
const presetStorage = new PresetStorage();
const fontManager = new FontManager(adapter);
const presetManager = new PresetManager(builtInPresets);

let customPresets: Preset[] = [];
let selectedPreset: Preset | null = builtInPresets[0];
let installedFontNames: string[] = [];

function showBootstrapError(message: string) {
  const element = document.getElementById("bootstrap-error");
  if (!element) return;
  element.textContent = message;
  element.style.display = "block";
}

window.addEventListener("error", (event) => {
  showBootstrapError(`TeksT failed to start: ${event.message || "unknown JavaScript error"}`);
});
window.addEventListener("unhandledrejection", (event) => {
  const reason = event.reason as { message?: string } | string | undefined;
  const message = typeof reason === "string" ? reason : reason?.message || "unknown promise error";
  showBootstrapError(`TeksT error: ${message}`);
});

function getRequiredElement<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`TeksT UI element "#${id}" is missing.`);
  return element as T;
}

function getOptionalElement<T extends HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

const byId = getRequiredElement;

function toast(message: string, error = false) {
  const element = getOptionalElement<HTMLDivElement>("toast");
  if (!element) {
    console.error(message);
    return;
  }
  element.textContent = message;
  element.style.borderColor = error ? "#b84b4b" : "#393d46";
  element.classList.add("visible");
  window.setTimeout(() => element.classList.remove("visible"), 2600);
}

function switchPanel(name: string) {
  document.querySelectorAll<HTMLElement>(".panel").forEach((panel) => panel.classList.toggle("active", panel.id === `panel-${name}`));
  document.querySelectorAll<HTMLButtonElement>(".tab").forEach((tab) => tab.classList.toggle("active", tab.dataset.panel === name));
}

async function refreshSelection() {
  try {
    const snapshot = await adapter.inspectSelectedText();
    const status = byId<HTMLSpanElement>("selection-status");
    status.classList.toggle("ready", Boolean(snapshot));
    status.textContent = snapshot ? `Selected: ${snapshot.name}` : "No text layer selected";
    if (snapshot) {
      byId<HTMLInputElement>("font-size").value = String(Math.round(snapshot.fontSize || 120));
      byId<HTMLInputElement>("tracking").value = String(snapshot.tracking);
      if (snapshot.leading) byId<HTMLInputElement>("leading").value = String(snapshot.leading);
      byId<HTMLSelectElement>("warp-style").value = normalizeWarpName(snapshot.warpStyle);
      byId<HTMLInputElement>("warp-bend").value = String(snapshot.bend);
      byId<HTMLInputElement>("warp-horizontal").value = String(snapshot.horizontalDistortion);
      byId<HTMLInputElement>("warp-vertical").value = String(snapshot.verticalDistortion);
      byId<HTMLSelectElement>("warp-direction").value = snapshot.direction;
    }
  } catch (error: any) {
    toast(error?.message || "Unable to inspect the active layer.", true);
  }
}

function normalizeWarpName(value: string): WarpKind {
  const name = value.toLowerCase();
  if (name === "shelllow" || name === "shelllower") return "shellLower";
  if (name === "shellupper") return "shellUpper";
  if (name === "arclower") return "arcLower";
  if (name === "arcupper") return "arcUpper";
  if (["none","arc","arch","squeeze","bulge","wave","flag","fish","rise","slant","inflate","twist","fisheye"].includes(name)) return name as WarpKind;
  return "none";
}

function renderPresets() {
  const categoryElement = getOptionalElement<HTMLSelectElement>("preset-category");
  const searchElement = getOptionalElement<HTMLInputElement>("preset-search");
  const grid = getOptionalElement<HTMLDivElement>("preset-grid");
  if (!categoryElement || !searchElement || !grid) return;
  const category = categoryElement.value;
  const search = searchElement.value;
  const presets = presetManager.list(category, search);
  grid.replaceChildren();
  for (const preset of presets) {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "preset-card";
    if (selectedPreset?.id === preset.id) card.classList.add("selected");
    card.setAttribute("aria-label", `Apply preset ${preset.name}`);
    const previewText = document.createElement("div");
    previewText.className = "preset-card-preview";
    const name = document.createElement("div");
    name.className = "preset-card-name";
    name.textContent = preset.name;
    card.append(previewText, name);
    preview.renderPresetPreset(previewText, preset, preset.category === "Comic SFX" ? "POW!" : "TeksT");
    card.addEventListener("click", () => {
      selectedPreset = preset;
      renderPresets();
      renderSelectedPreview(preset);
    });
    card.addEventListener("dblclick", () => applyPreset(preset));
    grid.appendChild(card);
  }
  renderSelectedPreview(selectedPreset);
}

function renderSelectedPreview(preset: Preset | null) {
  const strip = getOptionalElement<HTMLDivElement>("preview-strip");
  if (!strip) return;
  strip.replaceChildren();
  if (!preset) return;
  const text = document.createElement("div");
  text.className = "preview-text";
  preview.renderPresetPreset(text, preset, byId<HTMLInputElement>("sfx-text").value || "BOOM!");
  strip.appendChild(text);
}

async function applyPreset(preset: Preset) {
  try {
    if (byId<HTMLInputElement>("duplicate-before").checked) await adapter.duplicateSelectedLayers();
    await typography.apply({
      font: preset.font.family,
      size: preset.typography.size,
      tracking: preset.typography.tracking,
      leading: preset.typography.leading,
      horizontalScale: preset.typography.horizontalScale,
      verticalScale: preset.typography.verticalScale,
      fill: preset.fill.color,
      stroke: {
        enabled: preset.stroke.enabled,
        color: preset.stroke.color,
        width: preset.stroke.width,
      },
      shadow: preset.shadow.enabled ? {
        enabled: true,
        color: preset.shadow.color,
        distance: preset.shadow.distance,
        angle: preset.shadow.angle,
        blur: preset.shadow.blur,
        opacity: preset.shadow.opacity,
      } : undefined,
    });
    await warp.apply({
      style: preset.warp.style as WarpKind,
      bend: preset.warp.bend,
      horizontalDistortion: preset.warp.horizontalDistortion,
      verticalDistortion: preset.warp.verticalDistortion,
      direction: preset.warp.direction,
    });
    toast(`Applied "${preset.name}"`);
    await refreshSelection();
  } catch (error: any) {
    toast(error?.message || "Unable to apply preset.", true);
  }
}

async function applyWarp() {
  try {
    await warp.apply({
      style: byId<HTMLSelectElement>("warp-style").value as WarpKind,
      bend: Number(byId<HTMLInputElement>("warp-bend").value),
      horizontalDistortion: Number(byId<HTMLInputElement>("warp-horizontal").value),
      verticalDistortion: Number(byId<HTMLInputElement>("warp-vertical").value),
      direction: byId<HTMLSelectElement>("warp-direction").value as "horizontal" | "vertical",
    });
    toast("Warp applied");
  } catch (error: any) {
    toast(error?.message || "Unable to apply warp.", true);
  }
}

async function applyStyle() {
  try {
    await typography.apply({
      font: byId<HTMLSelectElement>("font-family").value || undefined,
      size: Number(byId<HTMLInputElement>("font-size").value),
      tracking: Number(byId<HTMLInputElement>("tracking").value),
      leading: Number(byId<HTMLInputElement>("leading").value),
      fill: byId<HTMLInputElement>("fill-color").value,
      stroke: {
        enabled: Number(byId<HTMLInputElement>("stroke-width").value) > 0,
        color: byId<HTMLInputElement>("stroke-color").value,
        width: Number(byId<HTMLInputElement>("stroke-width").value),
      },
    });
    toast("Typography style applied");
  } catch (error: any) {
    toast(error?.message || "Unable to apply style.", true);
  }
}

async function refreshFonts() {
  try {
    const fonts = await fontManager.refresh();
    installedFontNames = fonts.map((font) => font.name);
    renderFonts(installedFontNames);
  } catch (error: any) {
    toast(error?.message || "Unable to read installed fonts.", true);
  }
}

function renderFonts(names: string[] = []) {
  const search = getOptionalElement<HTMLInputElement>("font-search");
  const list = getOptionalElement<HTMLDivElement>("font-list");
  const select = getOptionalElement<HTMLSelectElement>("font-family");
  if (!search || !list || !select) return;
  const term = search.value;
  const filtered = names.filter((name) => name.toLowerCase().includes(term.toLowerCase()));
  list.replaceChildren();
  select.replaceChildren(createOption("Document default", ""));
  for (const name of filtered) {
    const row = document.createElement("button");
    row.type = "button";
    row.className = "font-row";
    row.setAttribute("aria-label", `Use font ${name}`);
    const preview = document.createElement("span");
    preview.className = "font-preview";
    preview.textContent = "TeksT 123";
    (preview.style as CSSStyleDeclaration).fontFamily = `"${name.replace(/["]/g, "")}", sans-serif`;
    const label = document.createElement("span");
    label.textContent = name;
    row.append(preview, label);
    row.addEventListener("click", () => {
      getOptionalElement<HTMLInputElement>("font-size")?.focus();
      if (select) select.value = name;
    });
    list.appendChild(row);
    select.appendChild(createOption(name, name));
  }
}

function createOption(label: string, value: string): HTMLOptionElement {
  const option = document.createElement("option");
  option.textContent = label;
  option.value = value;
  return option;
}

async function loadCustomPresets() {
  const storedPresets = await presetStorage.list();
  customPresets = [];
  for (const value of storedPresets) {
    try {
      const preset = validatePreset(value);
      customPresets.push(preset);
      presetManager.add(preset);
    } catch (error) {
      console.warn("Skipping invalid saved preset.", error);
    }
  }
  renderCustomPresets();
  renderPresets();
}

function renderCustomPresets() {
  const list = getOptionalElement<HTMLDivElement>("custom-preset-list");
  if (!list) return;
  list.replaceChildren();
  for (const preset of customPresets) {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "preset-card";
    card.setAttribute("aria-label", `Apply custom preset ${preset.name}`);
    const previewText = document.createElement("div");
    previewText.className = "preset-card-preview";
    const name = document.createElement("div");
    name.className = "preset-card-name";
    name.textContent = preset.name;
    card.append(previewText, name);
    preview.renderPresetPreset(previewText, preset, "CUSTOM");
    card.addEventListener("dblclick", () => applyPreset(preset));
    list.appendChild(card);
  }
}

async function savePreset() {
  if (!selectedPreset) {
    toast("Select a preset first.", true);
    return;
  }
  try {
    const copy = validatePreset({
      ...selectedPreset,
      id: createCustomPresetId(),
      name: `${selectedPreset.name} Copy`,
      favorite: false,
    });
    customPresets = await presetStorage.add(copy);
    presetManager.add(copy);
    renderCustomPresets();
    renderPresets();
    toast("Preset saved");
  } catch (error: any) {
    toast(error?.message || "Unable to save preset.", true);
  }
}

async function chooseAndImportPreset() {
  try {
    const uxp = require("uxp");
    const fs = uxp?.storage?.localFileSystem;
    if (!fs?.getFileForOpening) throw new Error("Local file access is unavailable in this Photoshop UXP version.");
    const entry = await fs.getFileForOpening({ types: ["json"], allowMultiple: true });
    if (!entry) {
      toast("Preset import cancelled.", false);
      return;
    }
    const entries = Array.isArray(entry) ? entry : [entry];
    for (const file of entries) {
      if (!file) continue;
      if (typeof file.name === "string" && !/\.json$/i.test(file.name)) {
        toast(`Skipped invalid preset file: ${file.name}`, true);
        continue;
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(await file.read());
      } catch {
        toast("Preset import failed: the selected file is not valid JSON.", true);
        continue;
      }
      const values = Array.isArray(parsed) ? parsed : [parsed];
      for (const value of values) {
        try {
          const preset = validatePreset(value);
          customPresets = await presetStorage.add(preset);
          presetManager.add(preset);
        } catch (error: any) {
          console.warn("Skipping invalid imported preset.", error);
          toast(error?.message || "An imported preset is invalid.", true);
        }
      }
    }
    renderCustomPresets();
    renderPresets();
    toast("Preset imported");
  } catch (error: any) {
    toast(error?.message || "Unable to import preset.", true);
  }
}

async function exportSelectedPreset() {
  if (!selectedPreset) {
    toast("Select a preset first.", true);
    return;
  }
  try {
    const uxp = require("uxp");
    const fs = uxp?.storage?.localFileSystem;
    if (!fs?.getFileForSaving) throw new Error("Local file access is unavailable in this Photoshop UXP version.");
    const entry = await fs.getFileForSaving(`${sanitizeFileName(selectedPreset.id)}.json`);
    if (entry) {
      await entry.write(JSON.stringify(selectedPreset, null, 2));
      toast("Preset exported");
    }
  } catch (error: any) {
    toast(error?.message || "Unable to export preset.", true);
  }
}

function createCustomPresetId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `custom-${crypto.randomUUID()}`;
  }
  return `custom-${Date.now()}-${Math.floor(Math.random() * 0xffffffff).toString(16)}`;
}

function sanitizeFileName(value: string): string {
  return value.replace(/[^a-z0-9_-]/gi, "-").slice(0, 80) || "tekst-preset";
}

function bindClick(id: string, handler: (event: MouseEvent) => void | Promise<void>): void {
  const element = getOptionalElement<HTMLButtonElement>(id);
  element?.addEventListener("click", (event) => {
    void Promise.resolve(handler(event)).catch((error: any) => {
      toast(error?.message || "The operation could not be completed.", true);
    });
  });
}

function bindInput(id: string, handler: (event: Event) => void): void {
  const element = getOptionalElement<HTMLInputElement>(id);
  element?.addEventListener("input", handler);
}

document.querySelectorAll<HTMLButtonElement>(".tab").forEach((tab) => {
  tab.setAttribute("role", "tab");
  tab.setAttribute("aria-selected", tab.classList.contains("active") ? "true" : "false");
  tab.addEventListener("click", () => {
    const name = tab.dataset.panel || "presets";
    switchPanel(name);
    document.querySelectorAll<HTMLButtonElement>(".tab").forEach((item) => {
      item.setAttribute("aria-selected", item === tab ? "true" : "false");
    });
  });
  tab.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      tab.click();
    }
  });
});
bindClick("refresh-selection", () => refreshSelection());
bindInput("preset-search", () => renderPresets());
const presetCategory = getOptionalElement<HTMLSelectElement>("preset-category");
presetCategory?.addEventListener("change", renderPresets);
bindInput("sfx-text", () => { if (selectedPreset) renderSelectedPreview(selectedPreset); });
bindInput("warp-bend", () => {
  const bendValue = getOptionalElement<HTMLElement>("bend-value");
  const warpBend = getOptionalElement<HTMLInputElement>("warp-bend");
  if (bendValue && warpBend) bendValue.textContent = warpBend.value;
});
bindClick("apply-warp", () => applyWarp());
bindClick("reset-warp", () => warp.reset().then(() => toast("Warp reset")));
bindClick("apply-style", () => applyStyle());
bindClick("reset-style", () => typography.apply({ font: undefined, size: undefined, tracking: 0, fill: "#ffffff" }).then(() => toast("Basic style reset")));
bindClick("refresh-fonts", () => refreshFonts());
bindInput("font-search", () => renderFonts(installedFontNames));
bindClick("choose-font", async () => {
  const result = await fontManager.chooseFontFile();
  if (result.status === "cancelled") {
    toast("Font selection cancelled.", false);
  } else if (result.status === "invalid") {
    toast("Choose a valid local TTF or OTF file.", true);
  } else {
    toast(`${result.name} was selected. Install it with the operating system font manager before using it.`, false);
  }
});
bindClick("save-preset", () => savePreset());
bindClick("export-preset", () => exportSelectedPreset());
bindClick("import-preset", () => chooseAndImportPreset());
bindClick("apply-selected", () => selectedPreset ? applyPreset(selectedPreset) : Promise.resolve(toast("Select a preset first.", true)));
bindClick("generate-sfx", () => {
  if (!selectedPreset) return;
  const categoryElement = getOptionalElement<HTMLSelectElement>("sfx-category");
  const textElement = getOptionalElement<HTMLInputElement>("sfx-text");
  const sizeElement = getOptionalElement<HTMLInputElement>("sfx-size");
  if (!categoryElement || !textElement || !sizeElement) return;
  const category = categoryElement.value;
  const text = textElement.value || "BOOM!";
  const size = Number(sizeElement.value);
  const generated = sfx.createPreset({ text, category, size }, selectedPreset);
  const matches = presetManager.list(category);
  const base = matches[0] || selectedPreset;
  const result = validatePreset({ ...base, ...generated, typography: { ...base.typography, size } });
  selectedPreset = result;
  renderSelectedPreview(result);
  void applyPreset(result);
});
bindClick("help-button", () => { toast("Select a text layer, choose a preset, then apply."); });

async function boot() {
  await Promise.resolve(loadCustomPresets()).catch((error: any) =>
    toast(error?.message || "Unable to load saved presets.", true)
  );
  await Promise.resolve(refreshSelection()).catch(() => {});
  await Promise.resolve(refreshFonts()).catch(() => {});
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => void boot(), { once: true });
} else {
  void boot();
}
