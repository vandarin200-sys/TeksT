import { Preset } from "./preset-validator";

function preset(
  id: string,
  name: string,
  category: string,
  family: string,
  color: string,
  warp: string,
  bend: number,
  stroke: string,
  strokeWidth: number,
  shadowColor: string,
  shadowDistance: number,
  effects: Record<string, unknown> = {}
): Preset {
  return {
    id, name, category,
    font: { family, style: "Regular" },
    typography: { size: 120, tracking: category === "Comic SFX" ? 20 : 0, leading: 144, horizontalScale: 100, verticalScale: 100 },
    warp: { type: "native", style: warp, bend, horizontalDistortion: 0, verticalDistortion: 0, direction: "horizontal" },
    fill: { type: "solid", color },
    stroke: { enabled: strokeWidth > 0, color: stroke, width: strokeWidth, position: "outside", multiple: strokeWidth > 5 ? [strokeWidth * 0.5, strokeWidth] : [] },
    shadow: { enabled: shadowDistance > 0, distance: shadowDistance, angle: 135, blur: shadowDistance > 12 ? 8 : 3, opacity: 85, color: shadowColor },
    effects,
  };
}

export const builtInPresets: Preset[] = [
  preset("comic-impact", "Comic Impact", "Comic SFX", "Bangers", "#ffcf33", "arch", 32, "#20130a", 7, "#d94a45", 10),
  preset("comic-boom", "BOOM Burst", "Comic SFX", "Impact", "#ff6a32", "bulge", 42, "#4a1010", 8, "#8d1d35", 14),
  preset("comic-pow", "POW Pop", "Comic SFX", "Arial Black", "#f4f09a", "squeeze", -18, "#e84a45", 6, "#6b1c4d", 9),
  preset("comic-bang", "BANG Flash", "Comic SFX", "Impact", "#ffffff", "slant", 18, "#171717", 7, "#ffb000", 12),
  preset("comic-crash", "Crash Jagged", "Comic SFX", "Bangers", "#cbe8ff", "fish", 24, "#17263d", 8, "#4a6da7", 13),
  preset("comic-slash", "Slash Motion", "Comic SFX", "Impact", "#efefef", "flag", 38, "#151515", 5, "#9b9b9b", 16),

  preset("manga-brush", "Organic Brush", "Manga SFX", "Serif", "#f5eee0", "rise", 24, "#171717", 4, "#313131", 7),
  preset("manga-ink", "Sharp Ink", "Manga SFX", "Serif", "#151515", "twist", -12, "#151515", 2, "#777777", 5),
  preset("manga-wave", "Manga Wave", "Manga SFX", "Serif", "#d7e6ff", "wave", 48, "#2b3b58", 5, "#8398bd", 8),
  preset("manga-brush-red", "Red Brush", "Manga SFX", "Serif", "#e21d2f", "fisheye", 20, "#16090a", 5, "#6c1117", 9),

  preset("cartoon-bubble", "Bubble Pop", "Cartoon", "Arial Rounded MT Bold", "#72d4ff", "bulge", 28, "#1a5a78", 7, "#1a3b73", 10),
  preset("cartoon-puffy", "Puffy Bounce", "Cartoon", "Arial Rounded MT Bold", "#ff9ed8", "inflate", 22, "#7c2857", 7, "#67236d", 12),
  preset("cartoon-elastic", "Elastic Stretch", "Cartoon", "Arial Rounded MT Bold", "#7ae6ac", "squeeze", -24, "#21563d", 6, "#31503d", 9),
  preset("cartoon-bouncy", "Bouncy Letters", "Cartoon", "Arial Rounded MT Bold", "#ffb84d", "arch", 44, "#8c4e16", 6, "#bd7422", 8),

  preset("dynamic-speed", "Speed Burst", "Dynamic Typography", "Impact", "#dff8ff", "slant", 30, "#28627a", 6, "#6eb1c8", 18),
  preset("dynamic-explosion", "Explosion", "Dynamic Typography", "Impact", "#ffed5c", "inflate", 46, "#b52b20", 8, "#e56b23", 14),
  preset("dynamic-impact", "Extreme Impact", "Dynamic Typography", "Arial Black", "#ff4f45", "squeeze", -36, "#2a1010", 9, "#731c20", 13),

  preset("display-retro", "Retro Sunset", "Display Typography", "Impact", "#ff8e4f", "arc", 30, "#59275f", 6, "#3d1d52", 12),
  preset("display-vintage", "Vintage Press", "Display Typography", "Georgia", "#d7bd86", "none", 0, "#4a3924", 3, "#806947", 5),
  preset("display-metallic", "Metallic Chrome", "Display Typography", "Arial Black", "#d8dde5", "arc", 12, "#3f4650", 4, "#11151b", 11),
  preset("display-neon", "Neon Glow", "Display Typography", "Arial", "#78efff", "rise", 18, "#117e8e", 3, "#00aeca", 10, { outerGlow: true }),
  preset("display-gradient", "Gradient Energy", "Display Typography", "Impact", "#9d6cff", "bulge", 35, "#351a63", 6, "#2a1a52", 10, { gradientOverlay: true }),
];
