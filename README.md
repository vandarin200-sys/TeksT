# TeksT V2

TeksT is an Adobe Photoshop UXP panel for editing selected text layers with typography, native Warp Text, SFX presets, preview controls, font discovery, and reversible styling.

## Requirements

- Adobe Photoshop 24.2 or newer
- Adobe UXP Developer Tool
- Node.js 18 or newer for builds

## Build

```powershell
npm install
npm run build
```

The build creates `dist/main.js`. The plugin entrypoint is `index.html`.

## Load in Photoshop

1. Open the UXP Developer Tool.
2. Choose **Add Plugin**.
3. Select `manifest.json` in this project folder.
4. Choose **Load**.
5. Open a document in Photoshop and load the TeksT panel from Plugins.

When updating an older TeksT installation, remove the old entry from UXP Developer Tool and add this folder's `manifest.json` again. Confirm the loaded plugin version is **2.0.1**; older packaged copies may still contain inline scripts that UXP refuses to execute.

## Usage

1. Select one or more text layers.
2. Choose a preset or use the Warp, Style, SFX, or Fonts panels.
3. Enable **Duplicate before apply** if you want the original layer preserved as an untouched copy.
4. Choose **Apply to selected**.

The direct Photoshop text adapter preserves the selected text content and edits editable text properties. It does not rasterize text.

## Native Warp support

Native Warp uses `TextItem.warpStyle` and supports Photoshop-native styles exposed by the installed Photoshop/UXP version. The preset layer declares whether a warp is native or custom; unsupported preset styles fall back to `none` rather than being falsely represented as native.

For Photoshop versions that expose fewer warp enums, unrecognized values are left unchanged by the DOM API where possible and reported by the Photoshop operation.

## Outline and shadow fallback

Photoshop UXP versions differ in direct layer-effect APIs. TeksT creates editable text duplicates for outline and shadow fallback effects. This keeps text editable and isolates the extra visual layers, but it is not a native Photoshop layer effect. Users who require native Layer Effects should apply or inspect the fallback in Photoshop and can undo the operation.

## Font handling

UXP does not silently install fonts or download font files. TeksT discovers installed fonts and lets the user choose a local TTF/OTF file. The user must install that file using Windows/macOS font management, then refresh Fonts.

## Presets

Presets are validated before use and stored in UXP local storage. Use **Import** and **Export** in Library to exchange JSON files.

Preset format example:

```json
{
  "id": "sfx-impact-001",
  "name": "Comic Impact",
  "category": "Comic SFX",
  "font": { "family": "Bangers", "style": "Regular" },
  "typography": { "size": 120, "tracking": 20, "leading": 144, "horizontalScale": 100, "verticalScale": 100 },
  "warp": { "type": "native", "style": "arch", "bend": 32, "horizontalDistortion": 0, "verticalDistortion": 0, "direction": "horizontal" },
  "fill": { "type": "solid", "color": "#ffcf33" },
  "stroke": { "enabled": true, "color": "#20130a", "width": 7, "position": "outside", "multiple": [] },
  "shadow": { "enabled": true, "distance": 10, "angle": 135, "blur": 8, "opacity": 85, "color": "#d94a45" },
  "effects": {}
}
```

## Tests

```powershell
npm test
```

## Photoshop visual testing

Test in Photoshop 24.2+ with:

- a point-text layer and a paragraph-text layer
- multiple selected text layers
- missing fonts
- duplicate-before-apply enabled
- all warp styles supported by the target host
- reset warp
- imported/exported presets

No automated headless test can verify final Photoshop rendering. Visual and editability checks must be performed in a real Photoshop session.

## CCX packaging

Use Adobe UXP Developer Tool to package the loaded plugin for distribution. Verify the manifest host range, generated `dist/main.js`, `index.html`, stylesheet, and manifest before packaging.
