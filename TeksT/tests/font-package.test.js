import assert from "node:assert/strict";
import test from "node:test";
import { collectFontDependencies } from "../js/font-dependencies.js";
import { createFontFixture } from "./font-fixture.js";

const written = (value) => typeof value === "string" ? value : new Uint8Array(value);

class FakeFolder {
  constructor(name = "Package") {
    this.name = name;
    this.entries = new Map();
  }

  async createFolder(name) {
    if (this.entries.has(name)) throw new Error("Entry already exists");
    const folder = new FakeFolder(name);
    this.entries.set(name, folder);
    return folder;
  }

  async getEntry(name) {
    const entry = this.entries.get(name);
    if (!entry) throw new Error("Entry not found");
    return entry;
  }

  async createFile(name, options = {}) {
    if (!options.overwrite && this.entries.has(name)) throw new Error("File already exists");
    const entry = {
      name,
      content: null,
      async write(content) {
        this.content = written(content);
      }
    };
    this.entries.set(name, entry);
    return entry;
  }
}

globalThis.require = (name) => {
  if (name === "uxp") return { storage: { localFileSystem: {}, formats: { binary: "binary" } } };
  return {};
};

const { exportFontPackage, WINDOWS_INSTALL_BAT, WINDOWS_INSTALL_POWERSHELL } =
  await import("../js/font-package.js");

function downloadedAnton() {
  const bytes = createFontFixture({ family: "Anton", postScript: "Anton-Regular" });
  const dependency = collectFontDependencies([
    { id: "anton", name: "Impact", category: "comic", typography: { fontFamily: "Anton", fontPostScript: "Anton-Regular" } }
  ])[0];
  return {
    ...dependency,
    downloadedBytes: bytes,
    licenseText: "This Font Software is licensed under the SIL Open Font License, Version 1.1.",
    checksum: "placeholder"
  };
}

test("exports downloaded fonts, required license, manifest, and a per-user Windows installer", async () => {
  const destination = new FakeFolder("TeksT_Font_Package");
  const result = await exportFontPackage([downloadedAnton()], destination);

  assert.equal(result.ok, true);
  assert.equal(result.copied, 1);
  assert.equal(result.folderName, "TeksT_Font_Package");
  const packageFolder = destination.entries.get("TeksT_Font_Package");
  assert.equal(packageFolder.entries.get("Fonts").entries.has("Anton-Regular.ttf"), true);
  assert.equal(packageFolder.entries.get("Licenses").entries.has("OFL-1.1.txt"), true);
  assert.ok(packageFolder.entries.get("Installer").entries.has("Install_Fonts.bat"));
  assert.ok(packageFolder.entries.get("Installer").entries.has("Install_Fonts.ps1"));
  const manifest = JSON.parse(packageFolder.entries.get("Font_Manifest.json").content);
  assert.equal(manifest.version, 1);
  assert.equal(manifest.dependencyCatalogVersion, 1);
  assert.equal(manifest.fonts[0].postScript, "Anton-Regular");
  assert.equal(manifest.fonts[0].licenseFile, "OFL-1.1.txt");
  assert.equal(manifest.fonts[0].checksumAlgorithm, "FNV-1a-32");
  assert.match(WINDOWS_INSTALL_BAT, /Install_Fonts\.ps1/);
  assert.match(WINDOWS_INSTALL_POWERSHELL, /\$env:LOCALAPPDATA/);
  assert.match(WINDOWS_INSTALL_POWERSHELL, /Join-Path \$packageRoot 'Fonts'/);
  assert.match(WINDOWS_INSTALL_POWERSHELL, /Get-FileHash -LiteralPath .* -Algorithm SHA256/);
  assert.match(WINDOWS_INSTALL_POWERSHELL, /it was not overwritten/);

  const next = await exportFontPackage([downloadedAnton()], destination);
  assert.equal(next.folderName, "TeksT_Font_Package_2");
  assert.equal(packageFolder.entries.get("Fonts").entries.has("Anton-Regular.ttf"), true);
});

test("invalid files fail the package result instead of returning success", async () => {
  const destination = new FakeFolder();
  const dependency = downloadedAnton();
  dependency.downloadedBytes = new Uint8Array([0, 1, 0, 0]);
  const result = await exportFontPackage([dependency], destination);
  assert.equal(result.ok, false);
  assert.equal(result.copied, 0);
  assert.match(result.errors[0], /complete, readable/);
});
