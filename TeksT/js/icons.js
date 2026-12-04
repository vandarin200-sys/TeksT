/**
 * TeksT Inline Icon Set
 * UXP's SVG renderer is unreliable (icons built from SVG silently disappear on
 * some Photoshop/UXP builds). The panel therefore uses single-glyph icons that
 * the host font renders natively, so every icon is always visible.
 */

const GLYPHS = {
  sync: "\u21BB",
  edit: "\u270E",
  content_copy: "\u2750",
  content_paste: "\u2750",
  add: "+",
  folder_add: "+",
  arrow_back: "\u2190",
  colorize: "\u25C9",
  download: "\u2193",
  search: "\u2315",
  star: "\u2605",
  expand_more: "\u25BE",
  chevron_right: "\u25B8",
  folder: "\u{1F4C1}",
  folder_favorite: "\u{1F4C2}",
  more_vert: "\u22EE"
};

export function createIcon(name, className = "") {
  const span = document.createElement("span");
  span.setAttribute("class", className ? `icon-glyph ${className}` : "icon-glyph");
  span.setAttribute("aria-hidden", "true");
  span.textContent = GLYPHS[name] || "\u2022";
  return span;
}

export function hydrateIcons(root) {
  const scope = root || document;
  const slots = scope.querySelectorAll("[data-icon]");
  for (const slot of slots) {
    try {
      if (!slot.dataset || !slot.dataset.icon) continue;
      slot.innerHTML = "";
      slot.appendChild(createIcon(slot.dataset.icon, slot.dataset.iconClass || ""));
    } catch (_) {
      // Never let one icon abort panel initialization.
    }
  }
}
