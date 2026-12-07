/**
 * TeksT Font Manager UI
 * Controls the Font Manager modal dialog: missing-font list, download progress,
 * completion state, folder choice and re-check. All DOM lives in index.html.
 */

import { hasHost, openExternalOnHost } from "./host-client.js";

const _uxpRequire = (name) => {
  try {
    const nativeRequire = typeof globalThis !== "undefined" ? globalThis.require : null;
    if (typeof nativeRequire === "function") return nativeRequire(name);
    if (typeof window !== "undefined" && typeof window.require === "function") return window.require(name);
  } catch (_) {}
  return {};
};

export function el(id) {
  return document.getElementById(id);
}

export function show(id) {
  const node = el(id);
  if (node) node.classList.remove("hidden");
}

export function hide(id) {
  const node = el(id);
  if (node) node.classList.add("hidden");
}

export function isOpen() {
  const m = el("font-manager-modal");
  return Boolean(m && !m.classList.contains("hidden"));
}

export function openModal() {
  if (document.body) document.body.classList.add("font-manager-open");
  show("font-manager-modal");
}

export function closeModal() {
  hide("font-manager-modal");
  if (document.body) document.body.classList.remove("font-manager-open");
}

function setManagerState(step, tone) {
  const status = el("font-manager-status");
  if (status) {
    status.classList.remove("is-warning", "is-progress", "is-success");
    status.classList.add("is-" + tone);
  }
  const steps = ["missing", "progress", "complete", "check"];
  const activeIndex = steps.indexOf(step);
  document.querySelectorAll(".font-manager-step").forEach((item) => {
    const itemIndex = steps.indexOf(item.getAttribute("data-font-step"));
    const active = itemIndex === activeIndex;
    item.classList.toggle("is-active", active);
    item.classList.toggle("is-complete", itemIndex < activeIndex);
    if (active) item.setAttribute("aria-current", "step");
    else item.removeAttribute("aria-current");
  });
}

// Other font libraries searched in the user's browser. Their terms do not
// allow TeksT to download from them automatically, so these open a search.
const FONT_SITE_SEARCHES = {
  dafont: {
    label: "DaFont",
    url: (family) => "https://www.dafont.com/search.php?q=" + encodeURIComponent(family)
  },
  fontsquirrel: {
    label: "Font Squirrel",
    url: (family) => "https://www.fontsquirrel.com/fonts/list/search?q=" + encodeURIComponent(family)
  },
  fontshare: {
    label: "Fontshare",
    url: (family) => "https://www.fontshare.com/search?q=" + encodeURIComponent(family)
  },
  web: {
    label: "Web search",
    url: (family) => "https://www.google.com/search?q=" + encodeURIComponent('"' + family + '" font download')
  }
};

function setSiteStatus(node, text, isError) {
  if (!node) return;
  node.textContent = text || "";
  node.classList.toggle("is-error", Boolean(isError));
}

async function openFontSite(siteKey, family, statusNode) {
  const site = FONT_SITE_SEARCHES[siteKey];
  if (!site) return;
  const url = site.url(family || "");
  setSiteStatus(statusNode, "Opening " + site.label + "\u2026", false);
  try {
    if (hasHost()) {
      const result = await openExternalOnHost(url);
      if (result && result.copied) {
        setSiteStatus(
          statusNode,
          "Browser could not be opened (" +
            (result.reason || "permission denied") +
            "). Link copied to the clipboard \u2014 paste it into your browser: " +
            url,
          true
        );
        return;
      }
      setSiteStatus(statusNode, "Opened " + site.label + " in your browser.", false);
      return;
    }
    const opened = window.open(url, "_blank");
    if (!opened) throw new Error("the browser blocked the new window");
    setSiteStatus(statusNode, "Opened " + site.label + " in your browser.", false);
  } catch (err) {
    const reason = err && err.message ? err.message : String(err);
    setSiteStatus(
      statusNode,
      "Could not open " + site.label + ": " + reason + " \u2014 copy this link: " + url,
      true
    );
    console.warn("TeksT could not open " + site.label + ":", err);
  }
}

// Render the list of missing fonts into #font-manager-list.
export function renderMissingList(missingDeps, downloadedPostScripts = new Set()) {
  const container = el("font-manager-list");
  if (!container) return;
  container.innerHTML = "";
  if (!missingDeps || missingDeps.length === 0) {
    const empty = document.createElement("div");
    empty.className = "font-manager-empty";
    empty.textContent = "All required fonts are already installed.";
    container.appendChild(empty);
    return;
  }
  for (const dep of missingDeps) {
    const card = document.createElement("div");
    card.className = "font-card";
    card.setAttribute("data-font-family", dep.family);

    const info = document.createElement("div");
    info.className = "font-card-info";
    const name = document.createElement("div");
    name.className = "font-card-name";
    name.textContent = (dep.family || "").toUpperCase();

    const meta = document.createElement("div");
    meta.className = "font-card-meta";
    const cat = document.createElement("span");
    cat.className = "font-card-category";
    cat.textContent = dep.category || "Typography";
    const req = document.createElement("span");
    req.className = "font-card-required";
    req.textContent = "Required by: " + (dep.presets || []).join(", ");
    const license = document.createElement("span");
    license.className = "font-card-license";
    license.textContent = (dep.style || "Regular") + " (" + (dep.postScript || "") + ") \u00b7 " +
      (dep.license || "License unavailable");
    meta.appendChild(cat);
    meta.appendChild(req);
    meta.appendChild(license);
    if (dep.downloadUrl) {
      const source = document.createElement("span");
      source.className = "font-card-source";
      source.textContent = "Source: " + dep.downloadUrl;
      source.title = dep.downloadUrl;
      meta.appendChild(source);
    }
    info.appendChild(name);
    info.appendChild(meta);

    const isDownloaded = downloadedPostScripts.has(String(dep.postScript || "").toLowerCase());
    const status = document.createElement("div");
    status.className = "font-card-status " + (isDownloaded ? "is-downloaded" : "is-missing");
    status.textContent = isDownloaded
      ? "Downloaded, not installed. Restart Photoshop after installing."
      : "Status: Missing" + (dep.bytes ? "  \u00b7  " + formatSize(dep.bytes) : "");

    const actions = document.createElement("div");
    actions.className = "font-card-actions";
    const dl = document.createElement("button");
    dl.type = "button";
    dl.className = "font-card-download";
    dl.textContent = isDownloaded ? "Downloaded" : dep.downloadable ? "Download" : "Unavailable";
    dl.setAttribute("data-font-family", dep.family);
    dl.disabled = isDownloaded || !dep.downloadable;
    actions.appendChild(dl);

    const siteStatus = document.createElement("div");
    siteStatus.className = "font-card-site-status";

    const sites = document.createElement("div");
    sites.className = "font-card-sites";
    for (const siteKey of Object.keys(FONT_SITE_SEARCHES)) {
      const siteButton = document.createElement("button");
      siteButton.type = "button";
      siteButton.className = "font-site-chip";
      siteButton.textContent = FONT_SITE_SEARCHES[siteKey].label;
      siteButton.title = "Search " + FONT_SITE_SEARCHES[siteKey].label + " for " + (dep.family || "this font");
      siteButton.addEventListener("click", () => openFontSite(siteKey, dep.family, siteStatus));
      sites.appendChild(siteButton);
    }

    card.appendChild(info);
    card.appendChild(status);
    card.appendChild(actions);
    card.appendChild(sites);
    card.appendChild(siteStatus);
    container.appendChild(card);
  }
}

function formatSize(bytes) {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return Math.round(bytes / 1024) + " KB";
  return (bytes / (1024 * 1024)).toFixed(1) + " MB";
}

// Show the initial missing-fonts state.
export function showMissingState(missingDeps, downloadedPostScripts = new Set()) {
  setManagerState("missing", "warning");
  hide("font-manager-downloading");
  hide("font-manager-complete");
  hide("font-manager-check");
  show("font-manager-missing");
  renderMissingList(missingDeps, downloadedPostScripts);
  const title = el("font-manager-subtitle");
  if (title) title.textContent = "Missing fonts are searched online for an exact match. DaFont, Font Squirrel and Fontshare open in your browser for manual download; their terms do not allow TeksT to download from them automatically.";
}

// Show the downloading progress state.
export function showDownloadingState() {
  setManagerState("progress", "progress");
  hide("font-manager-missing");
  hide("font-manager-complete");
  hide("font-manager-check");
  show("font-manager-downloading");
  const subtitle = el("font-manager-subtitle");
  if (subtitle) subtitle.textContent = "Downloading the font files required by your presets.";
}

// Update the per-font progress rows.
export function updateProgress(rows, done, total, currentProgress = 0) {
  const list = el("font-manager-progress-list");
  if (list) {
    list.innerHTML = "";
    for (const row of rows) {
      const div = document.createElement("div");
      div.className = "font-progress-row " + (row.status || "");
      const name = document.createElement("span");
      name.className = "font-progress-name";
      name.textContent = row.filename || row.family;
      const status = document.createElement("span");
      status.className = "font-progress-status";
      status.textContent = row.status === "done"
        ? "\u2713 Downloaded (not installed)"
        : row.status === "downloading"
          ? "Downloading" + (row.progressPct ? " " + row.progressPct + "%" : "") + "..."
          : row.status === "error"
            ? (row.error || "Failed")
            : row.status === "cancelled"
              ? "Cancelled"
              : "Waiting...";
      div.appendChild(name);
      div.appendChild(status);
      list.appendChild(div);
    }
  }
  const label = el("font-manager-progress-label");
  if (label) label.textContent = "Downloading fonts...";
  const count = el("font-manager-progress-count");
  if (count) count.textContent = "Progress: " + done + "/" + total;
  const bar = el("font-manager-progress-bar");
  if (bar) {
    const pct = total > 0 ? Math.round(((done + currentProgress) / total) * 100) : 0;
    bar.style.width = pct + "%";
  }
  const pctLabel = el("font-manager-progress-pct");
  if (pctLabel) {
    const pct = total > 0 ? Math.round(((done + currentProgress) / total) * 100) : 0;
    pctLabel.textContent = pct + "%";
  }
}

// Show the completion state (downloaded successfully).
export function showCompleteState(message) {
  setManagerState("complete", "success");
  hide("font-manager-missing");
  hide("font-manager-downloading");
  hide("font-manager-check");
  show("font-manager-complete");
  const title = el("font-manager-subtitle");
  if (title) title.textContent = message || "Font files downloaded and verified.";
  const messageNode = el("font-manager-complete-message");
  if (messageNode) messageNode.textContent = message || "Font files downloaded and verified.";
  const sub = el("font-manager-complete-sub");
  if (sub) sub.textContent = "The files are not installed yet. Export the package, run its installer manually, restart Photoshop, then check again.";
}

// Show the check-result state.
export function showCheckState(allInstalled, installed, stillMissing) {
  setManagerState("check", allInstalled ? "success" : "warning");
  hide("font-manager-missing");
  hide("font-manager-downloading");
  hide("font-manager-complete");
  show("font-manager-check");
  const title = el("font-manager-subtitle");
  const body = el("font-manager-check-body");
  const list = el("font-manager-check-list");
  if (list) {
    list.innerHTML = "";
    for (const dep of installed || []) {
      const row = document.createElement("div");
      row.className = "font-check-row is-installed";
      row.textContent = (dep.family || "") + " (" + (dep.postScript || "") + ")  \u2713 Installed";
      list.appendChild(row);
    }
    for (const dep of stillMissing || []) {
      const row = document.createElement("div");
      row.className = "font-check-row is-missing";
      row.textContent = (dep.family || "") + " (" + (dep.postScript || "") + ")  \u2717 Missing";
      list.appendChild(row);
    }
  }
  if (allInstalled) {
    if (title) title.textContent = "All required fonts are installed!";
    if (body) body.textContent = "Photoshop detected every required preset face.";
  } else {
    if (title) title.textContent = "Some fonts are still missing.";
    if (body) body.textContent = "Install the downloaded files and restart Photoshop before checking again.";
  }
  const downloadButton = el("btn-font-download-missing");
  if (downloadButton) {
    if (allInstalled) downloadButton.classList.add("hidden");
    else downloadButton.classList.remove("hidden");
  }
}

export function setCancelEnabled(enabled) {
  const btn = el("btn-font-cancel");
  if (btn) btn.disabled = !enabled;
}
