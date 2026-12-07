/**
 * Exports verified, downloaded font files and their licenses through UXP
 * LocalFileSystem. The Windows installer is written to disk and run manually.
 */

import { FONT_DEPENDENCY_VERSION, fontChecksum, validateFontBytes } from "./font-dependencies.js";

const _uxpRequire = (name) => {
  try {
    const nativeRequire = typeof globalThis !== "undefined" ? globalThis.require : null;
    if (typeof nativeRequire === "function") return nativeRequire(name);
    if (typeof window !== "undefined" && typeof window.require === "function") return window.require(name);
  } catch (_) {}
  return {};
};

const { storage } = _uxpRequire("uxp");

export const WINDOWS_INSTALL_BAT = `@echo off
setlocal
set "INSTALLER=%~dp0Install_Fonts.ps1"
if not exist "%INSTALLER%" (
  echo Installer script is missing: "%INSTALLER%"
  pause
  exit /b 1
)
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%INSTALLER%"
if errorlevel 1 (
  echo Font installation failed. See the error above.
  pause
  exit /b 1
)
pause
`;

export const WINDOWS_INSTALL_POWERSHELL = `$ErrorActionPreference = 'Stop'
$packageRoot = Split-Path -Parent $PSScriptRoot
$sourceDir = Join-Path $packageRoot 'Fonts'
$manifestPath = Join-Path $packageRoot 'Font_Manifest.json'
$fontDir = Join-Path $env:LOCALAPPDATA 'Microsoft\\Windows\\Fonts'
$registryPath = 'HKCU:\\Software\\Microsoft\\Windows NT\\CurrentVersion\\Fonts'

if (-not (Test-Path -LiteralPath $sourceDir)) {
  throw "Fonts folder was not found: $sourceDir"
}
if (-not (Test-Path -LiteralPath $manifestPath)) {
  throw "Font_Manifest.json was not found: $manifestPath"
}
$manifest = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
if (-not $manifest.fonts -or $manifest.fonts.Count -eq 0) {
  throw 'The font manifest contains no installable font files.'
}
New-Item -ItemType Directory -Path $fontDir -Force | Out-Null
New-Item -Path $registryPath -Force | Out-Null
Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class TeksTFontApi { [DllImport("gdi32.dll")] public static extern int AddFontResource(string path); [DllImport("user32.dll")] public static extern IntPtr SendMessageTimeout(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam, uint flags, uint timeout, out IntPtr result); }'
$fontFiles = @()
foreach ($font in $manifest.fonts) {
  $filename = [string]$font.filename
  if ([string]::IsNullOrWhiteSpace($filename) -or [IO.Path]::GetFileName($filename) -ne $filename) {
    throw "Unsafe font filename in manifest: $filename"
  }
  $extension = [IO.Path]::GetExtension($filename)
  if ($extension -notin '.ttf', '.otf') {
    throw "Unsupported font file in manifest: $filename"
  }
  $sourcePath = Join-Path $sourceDir $filename
  if (-not (Test-Path -LiteralPath $sourcePath -PathType Leaf)) {
    throw "Font file listed in the manifest is missing: $filename"
  }
  $fontFiles += Get-Item -LiteralPath $sourcePath
}

foreach ($font in $fontFiles) {
  $destination = Join-Path $fontDir $font.Name
  if (Test-Path -LiteralPath $destination -PathType Leaf) {
    $sourceHash = (Get-FileHash -LiteralPath $font.FullName -Algorithm SHA256).Hash
    $installedHash = (Get-FileHash -LiteralPath $destination -Algorithm SHA256).Hash
    if ($sourceHash -ne $installedHash) {
      throw "A different font file already exists at $destination; it was not overwritten."
    }
    Write-Host "$($font.Name) is already present; verifying its per-user registration."
  } else {
    Copy-Item -LiteralPath $font.FullName -Destination $destination
  }
  $kind = if ($font.Extension -ieq '.otf') { 'OpenType' } else { 'TrueType' }
  $displayName = "$($font.BaseName) ($kind)"
  Set-ItemProperty -Path $registryPath -Name $displayName -Value $destination
  [void][TeksTFontApi]::AddFontResource($destination)
  Write-Host "Installed $($font.Name) for the current Windows user."
}

$out = [IntPtr]::Zero
[void][TeksTFontApi]::SendMessageTimeout([IntPtr]0xffff, 0x1D, [IntPtr]::Zero, [IntPtr]::Zero, 2, 1000, [ref]$out)
Write-Host 'Installation finished. Restart Photoshop, then use Check Installed Fonts Again in TeksT.'
`;

export const README_TXT = `TeksT Font Package
==================

Fonts/                Verified TTF files for the missing preset faces.
Licenses/             License text required by the font authors.
Installer/            Windows per-user installer scripts.
Font_Manifest.json    Face names, source URLs, licenses, and checksums.

The selected destination contains a new TeksT_Font_Package folder. Existing
files and packages are not overwritten.

Windows installation
--------------------
1. Keep the Fonts, Licenses, and Installer folders together.
2. Double-click Installer/Install_Fonts.bat.
3. Restart Photoshop.
4. In TeksT, click Check Installed Fonts Again.

The installer uses the current Windows user's font folder and HKCU registry;
administrator access is not requested. TeksT never executes these scripts.

macOS installation
------------------
Install the files in Fonts/ with Font Book, then restart Photoshop.

License and source details for each file are included in Font_Manifest.json
and in Licenses/. Font files are downloaded from the listed Google Fonts
repository sources only after an explicit user action.
`;

export function hasUxpStorage() {
  try {
    return Boolean(storage && storage.localFileSystem);
  } catch (_) {
    return false;
  }
}

export function buildManifest(dependencies) {
  const fonts = (dependencies || []).map((dep) => ({
    family: dep.family,
    postScript: dep.postScript,
    style: dep.style || "Regular",
    weight: dep.weight || "400",
    filename: dep.filename,
    size: dep.downloadedBytes?.length || dep.bytes || 0,
    checksum: dep.checksum || "",
    checksumAlgorithm: "FNV-1a-32",
    license: dep.license || "Unknown",
    licenseFile: dep.licenseFile || "",
    licenseUrl: dep.licenseUrl || "",
    sourceUrl: dep.sourceUrl || "",
    downloadUrl: dep.downloadUrl || "",
    category: dep.category || "Typography",
    requiredBy: dep.presets || [],
    presetIds: dep.presetIds || []
  }));
  return {
    name: "TeksT Font Package",
    version: 1,
    dependencyCatalogVersion: FONT_DEPENDENCY_VERSION,
    generatedAt: new Date().toISOString(),
    fontCount: fonts.length,
    fonts
  };
}

export async function pickTargetFolder() {
  if (!hasUxpStorage()) throw new Error("UXP LocalFileSystem is unavailable.");
  return storage.localFileSystem.getFolder();
}

async function createUniquePackageFolder(parent) {
  for (let suffix = 1; suffix <= 100; suffix += 1) {
    const name = suffix === 1 ? "TeksT_Font_Package" : "TeksT_Font_Package_" + suffix;
    if (typeof parent.getEntry === "function") {
      try {
        await parent.getEntry(name);
        continue;
      } catch (_) {}
    }
    try {
      return await parent.createFolder(name);
    } catch (createError) {
      if (typeof parent.getEntry !== "function") throw createError;
      try {
        await parent.getEntry(name);
      } catch (_) {
        throw createError;
      }
    }
  }
  throw new Error("Could not find an unused TeksT_Font_Package folder name.");
}

async function writeFile(folder, name, content) {
  const file = await folder.createFile(name, { overwrite: true });
  await file.write(content);
  return file;
}

async function writeBinary(folder, name, bytes) {
  const file = await folder.createFile(name, { overwrite: true });
  await file.write(bytes, { format: storage.formats.binary });
  return file;
}

function safeFontFilename(filename) {
  return typeof filename === "string" &&
    /^[a-z0-9][a-z0-9._ -]*\.(ttf|otf)$/i.test(filename);
}

export async function exportFontPackage(dependencies, targetFolder) {
  if (!targetFolder) return { ok: false, error: "No target folder selected." };
  if (!hasUxpStorage()) return { ok: false, error: "UXP LocalFileSystem is unavailable." };

  const fonts = (dependencies || []).filter(Boolean);
  if (!fonts.length) return { ok: false, error: "There are no downloaded fonts to export." };

  let packageFolder;
  let fontsDir;
  let licensesDir;
  let installerDir;
  try {
    packageFolder = await createUniquePackageFolder(targetFolder);
    fontsDir = await packageFolder.createFolder("Fonts");
    licensesDir = await packageFolder.createFolder("Licenses");
    installerDir = await packageFolder.createFolder("Installer");
  } catch (err) {
    return { ok: false, error: "Could not create a new font package: " + (err?.message || err) };
  }

  const results = [];
  const errors = [];
  const licenseFiles = new Map();
  for (const dep of fonts) {
    try {
      const bytes = dep.downloadedBytes;
      if (!safeFontFilename(dep.filename)) throw new Error("Unsafe font filename.");
      const validation = validateFontBytes(bytes, dep);
      if (!validation.valid) throw new Error(validation.error);
      if (!dep.licenseText || !/^[a-z0-9][a-z0-9.-]*\.txt$/i.test(dep.licenseFile || "")) {
        throw new Error("The verified font license is unavailable.");
      }
      const checksum = fontChecksum(bytes);
      await writeBinary(fontsDir, dep.filename, bytes);
      dep.bytes = bytes.length;
      dep.checksum = checksum;
      licenseFiles.set(dep.licenseFile, dep.licenseText);
      results.push({ family: dep.family, ok: true, filename: dep.filename, checksum });
    } catch (err) {
      const reason = String(err?.message || err);
      errors.push(dep.family + ": " + reason);
      results.push({ family: dep.family, ok: false, reason });
    }
  }

  try {
    for (const [filename, text] of licenseFiles) await writeFile(licensesDir, filename, text);
    await writeFile(installerDir, "Install_Fonts.bat", WINDOWS_INSTALL_BAT);
    await writeFile(installerDir, "Install_Fonts.ps1", WINDOWS_INSTALL_POWERSHELL);
    await writeFile(packageFolder, "README.txt", README_TXT);
    const successfulFonts = fonts.filter((dep) => results.some((result) => result.family === dep.family && result.ok));
    await writeFile(packageFolder, "Font_Manifest.json", JSON.stringify(buildManifest(successfulFonts), null, 2));
  } catch (err) {
    errors.push("Package metadata or installer: " + String(err?.message || err));
  }

  const copied = results.filter((result) => result.ok).length;
  return {
    ok: errors.length === 0 && copied === fonts.length,
    copied,
    total: fonts.length,
    folderName: packageFolder.name || "TeksT_Font_Package",
    results,
    errors
  };
}
