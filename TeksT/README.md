# TeksT — Adobe Photoshop UXP Typography & SFX Plugin

Non-destructive typography, Comic/Manga/Cartoon SFX, and native envelope warp plugin for Adobe Photoshop 2023+ (v24.0+) built on UXP Manifest V5.

## Installation via UXP Developer Tool
1. Open **Adobe Photoshop** (v24.0 or newer).
2. Open **Adobe UXP Developer Tool (UDT)**.
3. Click **Add Plugin** and select `TeksT/manifest.json`.
4. Click **Load** (or **Load & Watch** during development).
5. In Photoshop, open **Plugins > TeksT > TeksT**.

## Core Workflow
1. Create or select one or more **Text Layers** in your Photoshop document.
2. Browse **Presets** (Comic SFX, Manga SFX, Cartoon, Typography) or customize **Warp** and **Style** parameters.
3. Preview changes live in the panel without modifying your PSD.
4. Click **Apply to Selected**, **Styled Copy** (duplicates layer non-destructively), or **Apply to Multi-Select**.
5. Double-click the text layer on canvas anytime to edit wording, font size, or tracking—effects and native warp remain live and editable.

## Native Warp vs Custom Warp
- **Native Warp:** Uses Photoshop's native `TextItem` envelope warp (`warpArc`, `warpArch`, `warpBulge`, `warpFlag`, `warpWave`, `warpFish`, `warpRise`, `warpSqueeze`, `warpInflate`, `warpTwist`, `warpFisheye`, `warpArcLower`, `warpArcUpper`, `warpShellLower`, `warpShellUpper`).
- **Custom Warp:** Styles like `Fan / Wedge` and `Slant` are not natively present in Photoshop's warp enum. TeksT transparently labels these as **Custom Warp** and applies a non-destructive layer skew/scale transform combined with the closest native envelope curve.

## Font Dependency Manager
- On startup, TeksT checks the exact required PostScript faces reported by Photoshop without blocking the main panel. If faces are missing, a dialog appears after the preset list loads; you can skip it and continue, and presets with unavailable faces keep the selected layer's current font.
- Font downloads are user-initiated and come from the official Google Fonts repository. The files and their upstream licenses are validated before they are offered for export; downloaded files are not treated as installed.
- Export a package to a folder, then manually run `Installer/Install_Fonts.bat` on Windows. The installer targets the current user only. Restart Photoshop and use **Check Installed Fonts Again** to verify the faces through `app.fonts`.
- Network permission is limited to `raw.githubusercontent.com`; no account or internet access is needed for startup checks, preset use, or package import/export.

## Preset Sharing
- Use **Import Preset** to select a `.json` or `.tekSt` file, review its presets and metadata, and choose which presets to add. Earlier TeksT JSON exports are also supported.
- Export one preset from its card, a folder from its folder menu, or the whole library with **Export All**. Exports are versioned JSON files and include complete preset configuration and sharing metadata; the saved preset is not changed. The export dialog accepts a fallback author name, and dates not recorded by older presets are marked as estimated from export time.
- When a preset identity already exists, choose **Replace**, **Rename**, **Skip**, or **Keep Both**. Names alone do not trigger duplicate detection.
- Imports are offline and capped at 5 MB and 200 presets per file. Newer TeksT or sharing-format versions are warned about before import; unknown preset properties are retained.

## Troubleshooting
- **No Active Document / Not a Text Layer:** Ensure a PSD is open and at least one unlocked `Type` layer is selected.
- **Missing Font Alert:** Use the startup Font Manager to download and export the required files, or choose an installed font in the **Fonts** tab. After manual installation, restart Photoshop and click **Check Installed Fonts Again** or **Refresh Fonts**.
- **Multi-Stroke Layer Group:** When **Outer Double Stroke** is enabled, TeksT groups the primary editable text layer and an outer-stroke text copy inside `TeksT - [Preset Name]`.
