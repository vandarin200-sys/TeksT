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

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

function toast(message: string, error = false) {
  const element = byId<HTMLDivElement>("toast");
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
  const category = byId<HTMLSelectElement>("preset-category").value;
  const search = byId<HTMLInputElement>("preset-search").value;
  const presets = presetManager.list(category, search);
  const grid = byId<HTMLDivElement>("preset-grid");
  grid.replaceChildren();
  for (const preset of presets) {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "preset-card";
    if (selectedPreset?.id === preset.id) card.classList.add("selected");
    card.innerHTML = `<div class="preset-card-preview"></div><div class="preset-card-name">${escapeHtml(preset.name)}</div>`;
    const previewText = card.querySelector<HTMLElement>(".preset-card-preview")!;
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
  const strip = byId<HTMLDivElement>("preview-strip");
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
      stroke: { color: preset.stroke.color, width: preset.stroke.width },
      shadow: preset.shadow.enabled ? {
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
  const term = byId<HTMLInputElement>("font-search").value;
  const filtered = names.filter((name) => name.toLowerCase().includes(term.toLowerCase()));
  const list = byId<HTMLDivElement>("font-list");
  list.replaceChildren();
  const select = byId<HTMLSelectElement>("font-family");
  select.replaceChildren(createOption("Document default", ""));
  for (const name of filtered) {
    const row = document.createElement("button");
    row.type = "button";
    row.className = "font-row";
    row.innerHTML = `<span class="font-preview" style="font-family:${escapeHtml(name)},sans-serif">TeksT 123</span><span>${escapeHtml(name)}</span>`;
    row.addEventListener("click", () => { byId<HTMLInputElement>("font-size").focus(); byId<HTMLSelectElement>("font-family").value = name; });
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
  customPresets = (await presetStorage.list()).map(validatePreset);
  for (const preset of customPresets) presetManager.add(preset);
  renderCustomPresets();
  renderPresets();
}

function renderCustomPresets() {
  const list = byId<HTMLDivElement>("custom-preset-list");
  list.replaceChildren();
  for (const preset of customPresets) {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "preset-card";
    card.innerHTML = `<div class="preset-card-preview"></div><div class="preset-card-name">${escapeHtml(preset.name)}</div>`;
    preview.renderPresetPreset(card.querySelector<HTMLElement>(".preset-card-preview")!, preset, "CUSTOM");
    card.addEventListener("dblclick", () => applyPreset(preset));
    list.appendChild(card);
  }
}

async function savePreset() {
  if (!selectedPreset) {
    toast("Select a preset first.", true);
    return;
  }
  const copy = validatePreset({ ...selectedPreset, id: `custom-${Date.now()}`, name: `${selectedPreset.name} Copy`, favorite: false });
  customPresets = await presetStorage.add(copy);
  presetManager.add(copy);
  renderCustomPresets();
  renderPresets();
  toast("Preset saved");
}

async function chooseAndImportPreset() {
  try {
    const uxp = require("uxp");
    const entry = await uxp.storage.localFileSystem.getFileForOpening({ types: ["json"], allowMultiple: true });
    const entries = Array.isArray(entry) ? entry : [entry];
    for (const file of entries) {
      if (!file) continue;
      const parsed = JSON.parse(await file.read());
      const values = Array.isArray(parsed) ? parsed : [parsed];
      for (const value of values) {
        const preset = validatePreset(value);
        customPresets = await presetStorage.add(preset);
        presetManager.add(preset);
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
    const entry = await uxp.storage.localFileSystem.getFileForSaving(`${selectedPreset.id}.json`);
    if (entry) {
      await entry.write(JSON.stringify(selectedPreset, null, 2));
      toast("Preset exported");
    }
  } catch (error: any) {
    toast(error?.message || "Unable to export preset.", true);
  }
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[character] || character);
}

document.querySelectorAll<HTMLButtonElement>(".tab").forEach((tab) => tab.addEventListener("click", () => switchPanel(tab.dataset.panel || "presets")));
byId<HTMLButtonElement>("refresh-selection").addEventListener("click", refreshSelection);
byId<HTMLInputElement>("preset-search").addEventListener("input", renderPresets);
byId<HTMLSelectElement>("preset-category").addEventListener("change", renderPresets);
byId<HTMLInputElement>("sfx-text").addEventListener("input", () => selectedPreset && renderSelectedPreview(selectedPreset));
byId<HTMLInputElement>("warp-bend").addEventListener("input", () => byId<HTMLElement>("bend-value").textContent = byId<HTMLInputElement>("warp-bend").value);
byId<HTMLButtonElement>("apply-warp").addEventListener("click", applyWarp);
byId<HTMLButtonElement>("reset-warp").addEventListener("click", async () => { try { await warp.reset(); toast("Warp reset"); } catch (error: any) { toast(error?.message || "Unable to reset warp.", true); } });
byId<HTMLButtonElement>("apply-style").addEventListener("click", applyStyle);
byId<HTMLButtonElement>("reset-style").addEventListener("click", () => typography.apply({ font: undefined, size: undefined, tracking: 0, fill: "#ffffff" }).then(() => toast("Basic style reset")).catch((error) => toast(error.message, true)));
byId<HTMLButtonElement>("refresh-fonts").addEventListener("click", refreshFonts);
byId<HTMLInputElement>("font-search").addEventListener("input", () => renderFonts(installedFontNames));
byId<HTMLButtonElement>("choose-font").addEventListener("click", async () => {
  try {
    const name = await fontManager.chooseFontFile();
    toast(name ? `${name} selected. Install it with the operating system font manager.` : "Font selection cancelled.", false);
  } catch (error: any) {
    toast(error?.message || "Unable to choose a font file.", true);
  }
});
byId<HTMLButtonElement>("save-preset").addEventListener("click", savePreset);
byId<HTMLButtonElement>("export-preset").addEventListener("click", exportSelectedPreset);
byId<HTMLButtonElement>("import-preset").addEventListener("click", chooseAndImportPreset);
byId<HTMLButtonElement>("apply-selected").addEventListener("click", () => selectedPreset ? applyPreset(selectedPreset) : toast("Select a preset first.", true));
byId<HTMLButtonElement>("generate-sfx").addEventListener("click", () => {
  if (!selectedPreset) return;
  const category = byId<HTMLSelectElement>("sfx-category").value;
  const text = byId<HTMLInputElement>("sfx-text").value || "BOOM!";
  const size = Number(byId<HTMLInputElement>("sfx-size").value);
  const generated = sfx.createPreset({ text, category, size }, selectedPreset);
  const matches = presetManager.list(category);
  const base = matches[0] || selectedPreset;
  const result = validatePreset({ ...base, ...generated, typography: { ...base.typography, size } });
  selectedPreset = result;
  renderSelectedPreview(result);
  applyPreset(result);
});
byId<HTMLButtonElement>("help-button").addEventListener("click", () => toast("Select a text layer, choose a preset, then apply."));

loadCustomPresets();
refreshSelection();
refreshFonts();
