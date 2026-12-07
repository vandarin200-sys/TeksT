# TeksT — Adobe Photoshop UXP Typography & SFX Plugin

Non-destructive typography, Comic/Manga/Cartoon SFX, and native envelope warp plugin for Adobe Photoshop (v25.0+, UXP 8+) built on UXP Manifest V5.

## Architecture (WebView UI + UXP host)
- `index.html` is a thin UXP shell. It embeds `app.html` in a Chromium `<webview>` and loads the host script.
- `app.html` is the real UI (same markup/styles). `js/app.js` is the bundled UI entry (built from `js/main.js`) and runs inside the webview, so Grid, `gap`, sticky and normal Chromium scrolling work.
- `js/host.js` (built from `js/host-entry.js` and loaded by `index.html`) runs in the UXP panel document. It owns Photoshop (`photoshop` module), the local file system and persistence, and serves commands over the message bridge.
- `js/host-client.js` is the webview-side RPC client. UI code never touches layer objects; it asks the host to read the selection, apply a preset, apply warp, copy a layer style, read fonts, download/export fonts, and open/save preset files.
- Settings > TeksT AI builds a copyable prompt for an external AI service. TeksT does not upload images or make AI-provider requests; import the returned preset JSON with the normal preset importer.
- Settings > Font Viewer opens the Carbon Scans Font FindeR browser. Font previews and search use its online API; downloads are saved as a package after choosing a destination. Windows users can run `Installer/Install_Fonts.bat` from the saved package; TeksT never runs the installer itself. Check each font's license on the source site before use.
- Build both bundles after editing sources:
  ```bash
  bun build js/host-entry.js --outfile=js/host.js --format=iife --target=browser
  bun build js/main.js --outfile=js/app.js --format=iife --target=browser
  ```
- The browser preview (`app.html`) can browse and edit presets without a host, and Font FindeR downloads families as ZIP files. Photoshop document actions and saving the installer package require the UXP host in Photoshop.

## Icons and License
- UI icons are custom PNG assets; Photoshop theme icons and the header wordmark are generated from `assets/icons/TeksT-source.png`. Regenerate them on Windows with `powershell -File tools\generate-icons.ps1`.
- This project is licensed under the MIT License; see `LICENSE`.

## Installation via UXP Developer Tool
1. Open **Adobe Photoshop** (v25.0 or newer, for WebView local rendering).
2. Open **Adobe UXP Developer Tool (UDT)**.
3. Click **Add Plugin** and select `TeksT/manifest.json`.
4. Click **Load** (or **Load & Watch** during development).
5. In Photoshop, open **Plugins > TeksT > TeksT**.

When changing `requiredPermissions` in `manifest.json`, unload and remove the plugin from UDT, add it again using the updated manifest, and load it so UXP refreshes the granted permissions. Confirm the selected manifest is from this project folder.

## Core Workflow
1. Create or select one or more **Text Layers** in your Photoshop document.
2. Browse the built-in presets in the **Sample** folder or customize **Warp** and **Style** parameters.
3. Preview changes live in the panel without modifying your PSD.
4. Click **Apply to Selected** below the preview, or enable **Auto Apply** in the footer to apply a preset as soon as its card is selected. Enable **Apply to multiple layers** in Settings > General to target every selected text layer.
5. Double-click the text layer on canvas anytime to edit wording, font size, or tracking—effects and native warp remain live and editable.

The footer's **Auto-sync** mode refreshes Photoshop selection state automatically and is on by default; the **Sync** button remains available when it is off. **Auto Apply** applies a preset immediately when its card is selected. **Help** opens a quick in-panel guide. **Settings** includes General, Script, Styles, Shortcuts, Appearance, Data, Font Viewer and TeksT AI tabs; the standard settings tabs are searchable. Configure defaults for new presets and non-destructive apply, enable multi-layer apply or Auto Apply, edit panel shortcuts, choose a Photoshop, Dark+, or Light+ theme, adjust preview height and visibility, compact the footer, save settings profiles, import/export a settings-only backup, inspect Photoshop's installed fonts, and copy a prompt for an external AI service. Settings preferences are included in profiles and backups. Preset tags are searchable in the library. TeksT runs inside Photoshop, so it has no separate Studio launcher.

## TeksT AI Prompt
- Enter a short visual direction in **TeksT AI Prompt**, then select and copy the generated prompt.
- Paste it into a vision-capable AI service such as ChatGPT/GPT and upload the reference image there. The prompt requests a complete TeksT import/export package, including its format/version fields, one preset entry, and sharing metadata.
- The prompt asks the external AI to create a downloadable `.json` file attachment in TeksT's import/export format, not just display code. Download that file and use **Import Preset** in TeksT. Review the preset before applying it; TeksT does not receive the image, call an AI provider, or execute model-generated code.

## Live Preview Performance
- The live preview renders in the panel instead of creating temporary Photoshop documents, avoiding modal command conflicts. Applying a preset still uses Photoshop's native operations.
- Slider and text input updates are coalesced into scheduled preview renders.
- Preview effect layers reuse cloned text markup, and long unwarped text avoids allocating per-character arrays. These are internal rendering changes; the preview appearance and controls are unchanged.
- Preset cards are not built at startup or while their folder is closed. Search filters folder contents but does not auto-open closed folders; cards are created in batches after a folder is opened, and effect-heavy thumbnails are built near the scroll viewport.
- The redundant layer-status row is removed from both interfaces while its hidden status fields remain available to the panel logic. Photoshop uses a shorter preview stage. Buttons, folder rows, and folder actions use the same local PNG icon assets in the browser preview and Photoshop, avoiding host-specific SVG rendering. Folder actions retain a left-aligned icon/text row.
- The Photoshop-specific layout and lighter preview are activated from the loaded Photoshop host APIs, not from a global `require` check.
- Hover feedback on buttons, folder rows, and preset cards is immediate rather than animated over multiple frames.
- Scrolling is handled by the webview's Chromium engine, so the old UXP wheel workaround (and its `TEKST_SMOOTH_SCROLL` switch) is no longer used by the panel.
- The webview renders UI only. Photoshop operations still run in the UXP host and remain asynchronous/modal where required; the bridge never bypasses `executeAsModal`.
- The browser preview is a visual reference, not a Photoshop host simulation: UXP applies responsive sizing for the docked panel and uses native Photoshop controls, so exact pixel parity depends on panel width and host runtime.

## Native Warp vs Custom Warp
- **Native Warp:** Uses Photoshop's native `TextItem` envelope warp (`warpArc`, `warpArch`, `warpBulge`, `warpFlag`, `warpWave`, `warpFish`, `warpRise`, `warpSqueeze`, `warpInflate`, `warpTwist`, `warpFisheye`, `warpArcLower`, `warpArcUpper`, `warpShellLower`, `warpShellUpper`).
- **Custom Warp:** Styles like `Fan / Wedge` and `Slant` are not natively present in Photoshop's warp enum. TeksT transparently labels these as **Custom Warp** and applies a non-destructive layer skew/scale transform combined with the closest native envelope curve.

## Font Dependency Manager
- On startup, TeksT checks the exact required PostScript faces reported by Photoshop without blocking the main panel. If faces are missing, a dialog appears after the preset list loads; you can skip it and continue. Presets always use their single primary font: a face that is not installed is reported as missing and is never replaced by an alternative font.
- Missing fonts are searched online for the exact family instead of being limited to Google Fonts: the verified Google Fonts catalog is tried first, then the Carbon Scans Font FindeR catalogue. Each downloaded file is validated against the preset's family and PostScript face before it is kept; only an exact match is accepted, and a font that neither source has stays missing. Downloads are user-initiated and are not treated as installed.
- Each missing font also links to **DaFont**, **Font Squirrel**, **Fontshare** and a general **web search** in your default browser. Those sites prohibit automated scraping/downloading in their terms and serve fonts as archives, so TeksT opens the search page for a manual download instead of fetching from them.
- Export a package to a folder, then manually run `Installer/Install_Fonts.bat` on Windows. The installer targets the current user only and notifies running applications about font changes. Use **Check Installed Fonts Again** to refresh Photoshop's font list and verify the faces through `app.fonts`; restart Photoshop if the host cannot refresh fonts.
- Font dependency downloads use `raw.githubusercontent.com`; Font FindeR uses its configured service. No AI provider is contacted by the TeksT AI prompt builder.

## Preset Sharing
- Use **Import Preset** to select a `.json` or `.tekSt` file, review its presets and metadata, and choose which presets to add. Earlier TeksT JSON exports are also supported.
- Export one preset from its card, a folder from its folder menu, or the whole library with **Export All**. Exports are versioned JSON files and include complete preset configuration and sharing metadata; the saved preset is not changed. The export dialog accepts a fallback author name, and dates not recorded by older presets are marked as estimated from export time.
- When a preset identity already exists, choose **Replace**, **Rename**, **Skip**, or **Keep Both**. Names alone do not trigger duplicate detection.
- Imports are offline and capped at 5 MB and 200 presets per file. Newer TeksT or sharing-format versions are warned about before import; unknown preset properties are retained.

## Troubleshooting
- **No Active Document / Not a Text Layer:** Ensure a PSD is open and at least one unlocked `Type` layer is selected.
- **Missing Font Alert:** Use the startup Font Manager to download and export the required files, or choose an installed font in the **Fonts** tab. After manual installation, restart Photoshop and click **Check Installed Fonts Again** or **Refresh Fonts**.
- **Multi-Stroke Layer Group:** When **Outer Double Stroke** is enabled, TeksT groups the primary editable text layer and an outer-stroke text copy inside `TeksT - [Preset Name]`.
