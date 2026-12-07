/**
 * Browser and Photoshop UXP share the same local PNG icon assets.
 */

const ICON_NAMES = new Set([
  "sync", "content_copy", "add", "folder_add", "arrow_back",
  "download", "upload", "search", "star", "expand_more",
  "chevron_right", "folder", "folder_favorite", "edit", "more_vert",
  "import", "delete", "close", "help", "settings", "layers"
]);
const SVG_ICON_NAMES = new Set(["help", "settings", "layers"]);

function getIconName(name) {
  return ICON_NAMES.has(name) ? name : "more_vert";
}

export function createIcon(name, className = "") {
  const iconName = getIconName(name);
  const span = document.createElement("span");
  span.setAttribute("class", ["icon-glyph", `icon-glyph-${iconName}`, className].filter(Boolean).join(" "));
  span.setAttribute("aria-hidden", "true");
  const extension = SVG_ICON_NAMES.has(iconName) ? "svg" : "png";
  span.style.backgroundImage = `url("assets/icons/ui/${iconName}.${extension}")`;
  return span;
}

export function appendButtonIcon(button, name) {
  // UXP native <button> shows only its text and lays child icons out at 0x0
  // (same finding as TypeR's UXP port), so every icon button in the panel is a
  // div[role=button]. The glyph span renders normally inside a div, and there
  // is no second copy painted on the surface to cover the label.
  button.appendChild(createIcon(getIconName(name)));
}

export function hydrateIcons(root) {
  const scope = root || document;
  const slots = scope.querySelectorAll("[data-icon]");
  for (const slot of slots) {
    try {
      if (!slot.dataset || !slot.dataset.icon) continue;
      slot.innerHTML = "";
      const iconName = getIconName(slot.dataset.icon);
      slot.appendChild(createIcon(iconName, slot.dataset.iconClass || ""));
    } catch (_) {
      // Never let one icon abort panel initialization.
    }
  }
}
