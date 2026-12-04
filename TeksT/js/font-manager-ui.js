/**
 * TeksT Font Manager UI
 * Controls the Font Manager modal dialog: missing-font list, download progress,
 * completion state, folder choice and re-check. All DOM lives in index.html.
 */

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

    const isDownloaded = downloadedPostScripts.has(String(dep.postScript || "").toLowerCase());
    const status = document.createElement("div");
    status.className = "font-card-status is-missing";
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

    card.appendChild(name);
    card.appendChild(meta);
    card.appendChild(status);
    card.appendChild(actions);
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
  hide("font-manager-downloading");
  hide("font-manager-complete");
  hide("font-manager-check");
  show("font-manager-missing");
  renderMissingList(missingDeps, downloadedPostScripts);
  const title = el("font-manager-subtitle");
  if (title) title.textContent = "Missing preset fonts will keep each layer's current font when applied.";
}

// Show the downloading progress state.
export function showDownloadingState() {
  hide("font-manager-missing");
  hide("font-manager-complete");
  hide("font-manager-check");
  show("font-manager-downloading");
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
