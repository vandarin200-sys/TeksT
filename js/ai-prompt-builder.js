import {
  PRESET_SHARE_PLUGIN_VERSION,
  buildPresetSharePackage
} from "./preset-sharing.js";

const PRESET_TEMPLATE = {
  id: "ai-custom-sfx",
  name: "Preset Name",
  category: "sample",
  sampleText: "SFX",
  description: "Short visual description of the text effect",
  typography: {
    fontFamily: "Anton",
    fontPostScript: "Anton-Regular",
    fontDownloadUrl: "https://raw.githubusercontent.com/google/fonts/main/ofl/anton/Anton-Regular.ttf",
    fontLicenseUrl: "https://raw.githubusercontent.com/google/fonts/main/ofl/anton/OFL.txt",
    fontLicense: "SIL Open Font License 1.1",
    fontSize: 84,
    tracking: 0,
    leading: 84,
    horizontalScale: 100,
    verticalScale: 100,
    allCaps: true
  },
  warp: {
    style: "none",
    mode: "native",
    bend: 0,
    horizontalDistortion: 0,
    verticalDistortion: 0,
    direction: "horizontal"
  },
  fill: {
    type: "solid",
    gradientType: "linear",
    angle: 0,
    solidColor: "#FFFFFF",
    stops: []
  },
  stroke: {
    enabled: true,
    color: "#111111",
    width: 6,
    position: "outside",
    multiStroke: false,
    secondaryColor: "#FFFFFF",
    secondaryWidth: 0
  },
  shadow: {
    dropShadow: {
      enabled: false,
      color: "#000000",
      opacity: 60,
      angle: 135,
      distance: 8,
      blur: 6,
      spread: 0
    },
    innerShadow: {
      enabled: false,
      color: "#000000",
      opacity: 35,
      angle: 135,
      distance: 3,
      blur: 4
    }
  },
  effects: {
    outerGlow: { enabled: false, color: "#FFFFFF", opacity: 50, size: 8 },
    innerGlow: { enabled: false, color: "#FFFFFF", opacity: 40, size: 4 },
    bevelEmboss: { enabled: false, depth: 100, size: 4, angle: 120 },
    satin: { enabled: false, color: "#000000", opacity: 25, distance: 6 }
  }
};

function buildPrompt() {
  const exportedAt = new Date().toISOString();
  const shareTemplate = buildPresetSharePackage([PRESET_TEMPLATE], {
    author: "TeksT User",
    exportedAt,
    pluginVersion: PRESET_SHARE_PLUGIN_VERSION
  });
  return [
    "You are a senior Photoshop type designer. Your job is to recreate the lettering in the attached reference image as one editable TeksT preset.",

    "STEP 1 - Analyze the image before writing JSON. Describe to yourself: the exact letterforms and weight, letter spacing and line height, horizontal/vertical stretch, uppercase or mixed case, fill color or gradient direction and stops, stroke color/width/position, drop shadow and inner shadow (color, opacity, angle, distance, blur), outer/inner glow, bevel, satin, and any warp (arch, bulge, flag, wave, rise, perspective, rotation).",

    "STEP 2 - Create exactly one preset that reproduces what is visible. Match the effect that is actually in the image rather than adding every effect TeksT supports, and leave unrelated features disabled.",

    "STEP 3 - Return the preset as an actual downloadable .json file attachment, created with your file/artifact tool and named tekst-preset-<preset-id>.json. The file must contain only the complete TeksT import/export package shown below, with your values substituted. Do not print the JSON in the chat and do not wrap the file content in Markdown code fences. If this chat cannot create downloadable files, say so clearly first and only then paste the complete raw JSON as a fallback. Never claim a file exists or invent a download link.",

    "STEP 4 - After the file, print a short plain-text \"Font source\" block containing: the font family and PostScript name used by the preset, the direct URL of the exact font file that gets downloaded (not a preview page, gallery or search result), and the license name with its license URL. Every address must be one you actually opened and verified for this font. If you cannot confirm a working direct file URL, replace the font with one whose file URL you can confirm and use that font in the preset instead.",

    "Package structure to preserve exactly (these are placeholder values; replace them with values for the reference image):",
    JSON.stringify(shareTemplate, null, 2),

    "Field rules:",
    "- Keep the package keys, format, formatVersion, pluginVersion, and metadata shape unchanged. presets must contain exactly one entry, with the generated preset at presets[0].preset.",
    "- Keep every preset property shown in the template, in the same nesting. Use finite numbers and 6-digit hex colors like #1A1A1A. Never use null, comments, or trailing commas.",
    "- id: unique lowercase kebab-case (letters, digits, hyphens), for example grunge-chrome-badge. category must stay \"sample\". name: short human title, max 200 characters. description: one factual sentence about the look.",
    "- sampleText: 1-10 characters that suit the effect (usually the word in the image if it is short, otherwise a short word such as SFX or SAMPLE). Do not put a long sentence here.",
    "- typography: exactly one font, and it must be a font that really exists and can be downloaded from the internet today, never an invented name or a lookalike you cannot source. fontFamily is the real published family name, exactly as that font is distributed, and fontPostScript is the PostScript name printed inside that font file (for example Anton / Anton-Regular); never guess either name, never add fallback or alternative families. The font may come from any source on the internet (Google Fonts, DaFont, Font Squirrel, Fontshare, a foundry, a GitHub repository, etc.); TeksT can download it automatically as long as you provide a working direct file URL. Put that URL in typography.fontDownloadUrl, the license URL in typography.fontLicenseUrl, and the license name in typography.fontLicense. If the exact face in the image is unavailable anywhere, choose the closest real, downloadable family and say so in description. fontSize is in points (20-600); tracking is Photoshop tracking in 1/1000 em (-200 to 400); leading is line height in points and should be 0.8-1.4 x fontSize; horizontalScale and verticalScale are percentages (50-150, 100 = normal); allCaps is a boolean.",
    "- font download address: put the URL in typography.fontDownloadUrl (and the license URL in typography.fontLicenseUrl). The URL must serve the actual font file for the family and face in the preset, from any host you can reach today. For a Google Fonts family that is the raw file in the Google Fonts repository: https://raw.githubusercontent.com/google/fonts/main/<ofl|apache|ufl>/<family-directory>/<FontFile>.ttf (or .otf), for example https://raw.githubusercontent.com/google/fonts/main/ofl/anton/Anton-Regular.ttf. For other sources use that host's direct file link. Use the real repository directory and file name, not a reconstruction from the family name. Never report a search page, a specimen or download page, a CSS stylesheet, a .zip archive, a temporary CDN link, or any address you did not open and confirm returns that font file.",
    "- font license: report the license of that exact file (SIL Open Font License 1.1, Apache License 2.0, or CC0 for free commercial use; do not pick a font whose license forbids embedding or commercial use) together with its license URL, which for Google Fonts is the OFL.txt or LICENSE.txt file in the same repository directory.",
    "- warp: style must be one of none, arc, arcLower, arcUpper, arch, bulge, shellLower, shellUpper, flag, wave, fish, rise, fisheye, inflate, squeeze, twist, wedge, slant. mode is \"native\" for all of these except wedge and slant, which must use \"custom\". bend is -100 to 100, horizontalDistortion and verticalDistortion are -100 to 100, direction is \"horizontal\" or \"vertical\". Use style \"none\" with all values 0 when the text is straight.",
    "- fill: type \"solid\" uses solidColor and an empty stops array; type \"gradient\" needs gradientType \"linear\" or \"radial\", angle -180 to 180, and 2-6 stops sorted by position with {\"position\": 0-100, \"color\": \"#RRGGBB\"}. Sample the real colors from the image.",
    "- stroke: width 1-100 px; position is \"outside\", \"center\", or \"inside\". For a double outline set multiStroke true and make secondaryWidth larger than width with a different secondaryColor. Set enabled false and width 0 when there is no outline.",
    "- shadow.dropShadow and shadow.innerShadow: enabled boolean, color hex, opacity 0-100, angle -180 to 180, distance 0-100 px, blur 0-100 px, spread 0-100 (drop shadow only). Use angle around 135 for light from the upper left and around -45 to -90 for inner shadows.",
    "- effects: outerGlow, innerGlow, bevelEmboss, satin each have enabled; colors are hex, opacity 0-100, size/distance 0-100 px, depth 0-300, angle -180 to 180. Enable only effects that are visible in the image.",
    "- exportedAt and metadata.exportedAt must be the same valid ISO 8601 UTC timestamp. Use it for metadata.createdAt too and keep createdAtEstimated true. metadata.author may be \"TeksT User\"; metadata.version may stay \"1.0.0\".",
    "- The only extra typography keys allowed are fontDownloadUrl, fontLicenseUrl and fontLicense; do not add any other keys, code, scripts, HTML, provider data, image URLs, base64 data, or Photoshop features TeksT does not expose.",

    "Before you finish, verify: the file is valid JSON, there is exactly one preset, every property from the template exists, all hex colors are 6 digits, every number is finite and inside the ranges above, the enabled effects genuinely match the reference image, the chosen font family exists online, the reported font file URL and license URL actually resolve to that family's file and license, and the PostScript name matches that font file."
  ].join("\n\n");
}

function updatePrompt() {
  const prompt = document.getElementById("ai-preset-prompt");
  if (prompt) prompt.value = buildPrompt();
}

async function copyText(text) {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (_) {}
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      await navigator.clipboard.writeText({ "text/plain": text });
      return true;
    }
  } catch (_) {}
  try {
    return document.execCommand("copy");
  } catch (_) {
    return false;
  }
}

export function initAiPromptBuilder() {
  const panel = document.querySelector('[data-footer-settings-panel="ai"]');
  if (!panel || panel.dataset.promptBuilderReady === "true") return;
  panel.dataset.promptBuilderReady = "true";
  const prompt = document.getElementById("ai-preset-prompt");
  const status = document.getElementById("ai-status");
  const copyButton = document.getElementById("ai-select-prompt");

  const copyPrompt = async () => {
    updatePrompt();
    prompt.focus();
    prompt.select();
    const copied = await copyText(prompt.value);
    if (copied) {
      status.textContent = "Prompt copied. Paste it with your reference image into a vision-capable AI, then download its .json attachment and import it into TeksT.";
    } else {
      status.textContent = "Prompt selected. Press Ctrl+C to copy it, then paste it with your reference image into a vision-capable AI and import the returned .json attachment.";
    }
  };

  copyButton.addEventListener("click", copyPrompt);
  copyButton.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      copyPrompt();
    }
  });
  updatePrompt();
}
