import {
  getFontFinderFiltersFromHost,
  getFontFinderStatusFromHost,
  hasHost,
  installFontFinderFamiliesOnHost,
  searchFontFinderFamiliesFromHost
} from "./host-client.js";
import {
  getFontFinderFilters,
  getFontFinderStatus,
  searchFontFinderFamilies
} from "./font-finder-api.js";
import { fetchFontFinderFiles } from "./fontFinderInstall.js";
import { downloadFontFinderZip } from "./font-finder-zip.js";

const PAGE_SIZE = 24;
const ALPHABET = ["#", ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];
const API_BASE = "https://tools.carbonscans.com/fonts/api";

const finder = {
  initialized: false,
  started: false,
  requestId: 0,
  queryTimer: null,
  query: "",
  page: 1,
  families: [],
  pagination: { total: 0, has_more: false },
  filters: { tags: [], genres: [], styles: [], collections: [] },
  filterData: null,
  loading: false,
  error: "",
  filtersOpen: false,
  sort: "name",
  uppercase: false,
  compact: false,
  previewText: "The only thing they fear is you.",
  downloading: new Set(),
  saved: new Set(),
  currentLetter: "",
  notice: "",
  noticeKind: "",
  previewObserver: null
};

const byId = (id) => document.getElementById(id);

function getPanel() {
  return byId("font-finder-browser");
}

function getVisibleFamilies() {
  const families = finder.families.slice();
  if (finder.sort === "recent") {
    families.sort((a, b) =>
      (Date.parse(b.newest_upload || "") || 0) - (Date.parse(a.newest_upload || "") || 0) ||
      String(a.family || "").localeCompare(String(b.family || ""))
    );
  } else if (finder.sort === "name") {
    families.sort((a, b) => String(a.family || "").localeCompare(String(b.family || "")));
  }
  return families;
}

function setStatus(message, kind = "") {
  const status = byId("font-finder-status");
  if (!status) return;
  status.textContent = message;
  status.className = `font-finder-status${kind ? ` is-${kind}` : ""}`;
}

function getSearchParams(page = 1) {
  return {
    page,
    perPage: PAGE_SIZE,
    q: finder.query,
    tags: finder.filters.tags,
    genres: finder.filters.genres,
    styles: finder.filters.styles,
    collections: finder.filters.collections
  };
}

function activeFilterCount() {
  return Object.values(finder.filters).reduce((total, values) => total + values.length, 0);
}

function updateControlState() {
  const filterButton = byId("font-finder-filter-toggle");
  const filterPanel = byId("font-finder-filter-panel");
  const clearFilters = byId("font-finder-clear-filters");
  const loadMore = byId("font-finder-load-more");
  const count = byId("font-finder-count");
  const search = byId("font-finder-search");
  const clearSearch = byId("font-finder-clear-search");
  const results = byId("font-finder-results");
  if (filterButton) {
    filterButton.setAttribute("aria-expanded", finder.filtersOpen ? "true" : "false");
    filterButton.classList.toggle("is-active", finder.filtersOpen);
    filterButton.textContent = `☷ Filters${activeFilterCount() ? ` · ${activeFilterCount()}` : ""}`;
  }
  if (filterPanel) filterPanel.classList.toggle("hidden", !finder.filtersOpen);
  if (clearFilters) clearFilters.classList.toggle("hidden", !activeFilterCount());
  if (loadMore) loadMore.classList.toggle("hidden", !finder.pagination.has_more || finder.loading);
  if (count) count.textContent = finder.pagination.total ? `${finder.pagination.total.toLocaleString()} families` : "";
  if (search && clearSearch) clearSearch.classList.toggle("hidden", !search.value);
  if (results) {
    results.classList.toggle("is-compact", finder.compact);
    results.setAttribute("aria-busy", finder.loading ? "true" : "false");
  }
  const sort = byId("font-finder-sort");
  if (sort) sort.value = finder.sort === "random" ? "name" : finder.sort;
  const density = byId("font-finder-density");
  if (density) density.setAttribute("aria-pressed", finder.compact ? "true" : "false");
}

function renderAlphabet() {
  const nav = byId("font-finder-alphabet");
  if (!nav) return;
  nav.replaceChildren();
  ALPHABET.forEach((letter) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = letter;
    button.dataset.fontLetter = letter;
    button.setAttribute("aria-label", letter === "#" ? "Other characters" : letter);
    button.setAttribute("aria-current", finder.currentLetter === letter ? "true" : "false");
    button.classList.toggle("is-current", finder.currentLetter === letter);
    button.disabled = finder.loading || !finder.pagination.total;
    nav.appendChild(button);
  });
}

function renderFilterPanel() {
  const container = document.querySelector(".font-finder-filter-groups");
  if (!container) return;
  container.replaceChildren();
  if (!finder.filterData) {
    const note = document.createElement("p");
    note.className = "font-finder-filter-note";
    note.textContent = "Loading filters…";
    container.appendChild(note);
    return;
  }
  [
    ["styles", "Styles"],
    ["tags", "Tags"],
    ["genres", "Genres"],
    ["collections", "Collections"]
  ].forEach(([key, title]) => {
    const values = finder.filterData[key] || [];
    if (!values.length) return;
    const group = document.createElement("details");
    group.className = "font-finder-filter-group";
    const summary = document.createElement("summary");
    summary.textContent = `${title}${finder.filters[key].length ? ` (${finder.filters[key].length})` : ""}`;
    group.appendChild(summary);
    const choices = document.createElement("div");
    choices.className = "font-finder-filter-choices";
    values.forEach((value) => {
      const choice = document.createElement("button");
      choice.type = "button";
      choice.className = "font-finder-filter-chip";
      choice.textContent = value;
      choice.dataset.fontFilterGroup = key;
      choice.dataset.fontFilterValue = value;
      choice.setAttribute("aria-pressed", finder.filters[key].includes(value) ? "true" : "false");
      choices.appendChild(choice);
    });
    group.appendChild(choices);
    container.appendChild(group);
  });
}

function getPreviewFont(family) {
  const fonts = Array.isArray(family.fonts) ? family.fonts : [];
  return fonts.find((font) => Number(font.id) === Number(family.default_font_id)) || fonts[0] || null;
}

function addLazyPreviewFont(card, font, preview) {
  const id = Number(font.id);
  if (!Number.isSafeInteger(id) || id <= 0) return;
  const fontFamily = `TeksTFontPreview${id}`;
  const applyFont = () => {
    const style = document.createElement("style");
    style.textContent = `@font-face{font-family:"${fontFamily}";src:url("${API_BASE}/fonts/${id}/file");font-display:swap;}`;
    card.appendChild(style);
    preview.style.fontFamily = `"${fontFamily}", sans-serif`;
  };
  if (typeof IntersectionObserver !== "function") {
    applyFont();
    return;
  }
  if (!finder.previewObserver) {
    finder.previewObserver = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        const target = entry.target;
        const fontId = Number(target.dataset.previewFontId);
        const fontFamilyName = `TeksTFontPreview${fontId}`;
        const style = document.createElement("style");
        style.textContent = `@font-face{font-family:"${fontFamilyName}";src:url("${API_BASE}/fonts/${fontId}/file");font-display:swap;}`;
        target.appendChild(style);
        const previewNode = target.querySelector(".font-finder-card-preview");
        if (previewNode) previewNode.style.fontFamily = `"${fontFamilyName}", sans-serif`;
        finder.previewObserver.unobserve(target);
      });
    }, { rootMargin: "160px" });
  }
  card.dataset.previewFontId = String(id);
  finder.previewObserver.observe(card);
}

function renderFamilies() {
  const results = byId("font-finder-results");
  if (!results) return;
  if (finder.previewObserver) finder.previewObserver.disconnect();
  results.replaceChildren();
  if (finder.error) {
    setStatus(finder.error, "error");
    return;
  }
  const families = getVisibleFamilies();
  if (!families.length) {
    if (!finder.loading) setStatus(finder.query || activeFilterCount() ? "No fonts match these filters." : "No fonts found.");
    return;
  }
  if (finder.loading) setStatus("Loading fonts…");
  else if (finder.notice) setStatus(finder.notice, finder.noticeKind);
  else setStatus(`Showing ${families.length} of ${finder.pagination.total.toLocaleString()} font families.`);
  families.forEach((family) => {
    const card = document.createElement("article");
    card.className = "font-finder-card";
    const font = getPreviewFont(family);
    const title = document.createElement("div");
    title.className = "font-finder-card-heading";
    const identity = document.createElement("div");
    identity.className = "font-finder-card-identity";
    const name = document.createElement("h4");
    name.textContent = family.family || "Untitled family";
    const style = document.createElement("small");
    style.textContent = (family.styles || []).join(" · ") || "Font family";
    identity.append(name, style);
    const download = document.createElement("button");
    download.type = "button";
    download.className = "font-finder-download";
    download.dataset.fontFamilyId = String(family.id);
    download.disabled = finder.downloading.has(String(family.id));
    download.textContent = finder.downloading.has(String(family.id))
      ? "Preparing…"
      : finder.saved.has(String(family.id)) ? "Saved" : hasHost() ? "↓ Download" : "↓ Download ZIP";
    download.setAttribute("aria-label", `Download ${family.family || "font family"}`);
    title.append(identity, download);

    const preview = document.createElement("div");
    preview.className = "font-finder-card-preview";
    preview.textContent = finder.uppercase ? finder.previewText.toUpperCase() : finder.previewText;
    if (font) addLazyPreviewFont(card, font, preview);

    const tags = document.createElement("div");
    tags.className = "font-finder-card-tags";
    [...(family.tags || []), ...(family.genres || [])].slice(0, 7).forEach((value) => {
      const chip = document.createElement("span");
      chip.textContent = value;
      tags.appendChild(chip);
    });

    const meta = document.createElement("div");
    meta.className = "font-finder-card-meta";
    const postScript = document.createElement("span");
    postScript.textContent = font ? font.name : "No font files listed";
    const variants = document.createElement("span");
    variants.textContent = `${(family.fonts || []).length} ${(family.fonts || []).length === 1 ? "variant" : "variants"}`;
    meta.append(postScript, variants);

    card.append(title, tags, preview, meta);
    results.appendChild(card);
  });
}

async function loadFamilies({ page = 1, append = false } = {}) {
  const requestId = ++finder.requestId;
  finder.loading = true;
  finder.error = "";
  if (!append) {
    finder.notice = "";
    finder.noticeKind = "";
  }
  if (!append) {
    finder.page = page;
    finder.families = [];
    renderFamilies();
  }
  updateControlState();
  renderAlphabet();
  setStatus(append ? "Loading more fonts…" : "Searching Font FindeR…");
  try {
    const params = getSearchParams(page);
    const data = hasHost()
      ? await searchFontFinderFamiliesFromHost(params)
      : await searchFontFinderFamilies(params);
    if (requestId !== finder.requestId) return;
    finder.families = append
      ? finder.families.concat(data.families || [])
      : data.families || [];
    finder.page = page;
    finder.pagination = data.pagination || { total: 0, has_more: false };
    finder.loading = false;
    finder.error = "";
    finder.notice = `Showing ${finder.families.length} of ${finder.pagination.total.toLocaleString()} font families.`;
    finder.noticeKind = "";
    renderFamilies();
    updateControlState();
    renderAlphabet();
  } catch (error) {
    if (requestId !== finder.requestId) return;
    finder.loading = false;
    finder.error = error && error.message ? error.message : "Could not load Font FindeR.";
    finder.started = false;
    setStatus(finder.error, "error");
    updateControlState();
    renderAlphabet();
  }
}

async function loadFontFinder() {
  if (finder.started) return;
  finder.started = true;
  setStatus("Connecting to Font FindeR…");
  try {
    const status = hasHost()
      ? await getFontFinderStatusFromHost()
      : await getFontFinderStatus();
    if (!status.enabled) {
      finder.started = false;
      finder.error = "Font FindeR is currently unavailable.";
      setStatus(finder.error, "error");
      return;
    }
    finder.filterData = hasHost()
      ? await getFontFinderFiltersFromHost()
      : await getFontFinderFilters();
    renderFilterPanel();
    await loadFamilies({ page: 1 });
  } catch (error) {
    finder.started = false;
    finder.error = error && error.message ? error.message : "Could not connect to Font FindeR.";
    setStatus(finder.error, "error");
  }
}

function toggleFilter(group, value) {
  if (!finder.filters[group]) return;
  const selected = finder.filters[group];
  finder.filters[group] = selected.includes(value)
    ? selected.filter((item) => item !== value)
    : selected.concat(value);
  renderFilterPanel();
  updateControlState();
  loadFamilies({ page: 1 });
}

function familyRank(family) {
  const first = String(family || "").trim().toUpperCase().charAt(0);
  return /^[A-Z]$/.test(first) ? first.charCodeAt(0) - 64 : 0;
}

async function goToLetter(letter) {
  if (finder.loading || !finder.pagination.total) return;
  finder.currentLetter = letter;
  if (letter === "#") {
    await loadFamilies({ page: 1 });
    return;
  }
  const targetRank = letter.charCodeAt(0) - 64;
  let low = 1;
  let high = Math.ceil(finder.pagination.total / PAGE_SIZE);
  let answer = 1;
  try {
    while (low <= high) {
      const middle = Math.floor((low + high) / 2);
      const data = await searchFontFinderFamiliesFromHost(getSearchParams(middle));
      const last = data.families && data.families.length
        ? familyRank(data.families[data.families.length - 1].family)
        : 0;
      if (last >= targetRank) {
        answer = middle;
        high = middle - 1;
      } else {
        low = middle + 1;
      }
    }
    await loadFamilies({ page: answer });
    const results = byId("font-finder-results");
    if (results) results.scrollIntoView({ block: "start" });
  } catch (error) {
    finder.error = error && error.message ? error.message : "Could not open that letter.";
    setStatus(finder.error, "error");
  }
}

async function downloadFamily(id) {
  const family = finder.families.find((item) => String(item.id) === String(id));
  if (!family || finder.downloading.has(String(id))) return;
  finder.downloading.add(String(id));
  updateControlState();
  renderFamilies();
  finder.notice = `Preparing ${family.family} for download…`;
  finder.noticeKind = "";
  setStatus(`Preparing ${family.family} for download…`);
  try {
    if (!hasHost()) {
      const files = await fetchFontFinderFiles([family]);
      if (!files.length) throw new Error("This font family has no downloadable font files.");
      const filename = downloadFontFinderZip(files, family.family);
      finder.notice = `Download started: ${filename} (${files.length} font ${files.length === 1 ? "file" : "files"}). Check your browser downloads.`;
      finder.noticeKind = "success";
      setStatus(finder.notice, "success");
      return;
    }

    const result = await installFontFinderFamiliesOnHost([family]);
    if (result && result.cancelled) {
      finder.notice = "Download cancelled.";
      finder.noticeKind = "";
      setStatus("Download cancelled.");
      return;
    }
    if (!result || !result.ok) throw new Error(result && result.error ? result.error : "Font download failed.");
    finder.saved.add(String(id));
    finder.notice = `${family.family} saved in ${result.folderName}. On Windows, run Installer/Install_Fonts.bat to install it.`;
    finder.noticeKind = "success";
    setStatus(finder.notice, "success");
  } catch (error) {
    finder.notice = error && error.message ? error.message : `Could not download ${family.family}.`;
    finder.noticeKind = "error";
    setStatus(finder.notice, "error");
  } finally {
    finder.downloading.delete(String(id));
    renderFamilies();
    updateControlState();
  }
}

function setLibraryView(view) {
  document.querySelectorAll("[data-font-library-view]").forEach((button) => {
    const active = button.dataset.fontLibraryView === view;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-selected", active ? "true" : "false");
  });
  document.querySelectorAll("[data-font-library-panel]").forEach((panel) => {
    panel.classList.toggle("hidden", panel.dataset.fontLibraryPanel !== view);
  });
  if (view === "finder") loadFontFinder();
}

function initFontFinderUI() {
  if (finder.initialized) return;
  const panel = getPanel();
  if (!panel) return;
  finder.initialized = true;
  renderAlphabet();
  renderFilterPanel();
  setLibraryView("finder");

  document.querySelectorAll("[data-font-library-view]").forEach((button) => {
    button.addEventListener("click", () => setLibraryView(button.dataset.fontLibraryView));
  });
  const search = byId("font-finder-search");
  if (search) {
    search.addEventListener("input", () => {
      finder.query = search.value.trim();
      finder.currentLetter = "";
      finder.requestId += 1;
      finder.loading = false;
      finder.notice = "";
      finder.noticeKind = "";
      updateControlState();
      clearTimeout(finder.queryTimer);
      finder.queryTimer = setTimeout(() => loadFamilies({ page: 1 }), 350);
    });
  }
  const clearSearch = byId("font-finder-clear-search");
  if (clearSearch) clearSearch.addEventListener("click", () => {
    if (search) {
      search.value = "";
      search.dispatchEvent(new Event("input", { bubbles: true }));
      search.focus();
    }
  });
  const previewText = byId("font-finder-preview-text");
  if (previewText) {
    finder.previewText = previewText.value || finder.previewText;
    previewText.addEventListener("input", () => {
      finder.previewText = previewText.value || "Aa";
      document.querySelectorAll(".font-finder-card-preview").forEach((node) => {
        node.textContent = finder.uppercase ? finder.previewText.toUpperCase() : finder.previewText;
      });
    });
  }
  const uppercase = byId("font-finder-uppercase");
  if (uppercase) uppercase.addEventListener("click", () => {
    finder.uppercase = !finder.uppercase;
    uppercase.setAttribute("aria-pressed", finder.uppercase ? "true" : "false");
    document.querySelectorAll(".font-finder-card-preview").forEach((node) => {
      node.textContent = finder.uppercase ? finder.previewText.toUpperCase() : finder.previewText;
    });
  });
  const filterToggle = byId("font-finder-filter-toggle");
  if (filterToggle) filterToggle.addEventListener("click", () => {
    finder.filtersOpen = !finder.filtersOpen;
    updateControlState();
  });
  const filterPanel = byId("font-finder-filter-panel");
  if (filterPanel) filterPanel.addEventListener("click", (event) => {
    const choice = event.target.closest("[data-font-filter-group]");
    if (choice) toggleFilter(choice.dataset.fontFilterGroup, choice.dataset.fontFilterValue);
  });
  const clearFilters = byId("font-finder-clear-filters");
  if (clearFilters) clearFilters.addEventListener("click", () => {
    finder.filters = { tags: [], genres: [], styles: [], collections: [] };
    renderFilterPanel();
    updateControlState();
    loadFamilies({ page: 1 });
  });
  const sort = byId("font-finder-sort");
  if (sort) sort.addEventListener("change", () => {
    finder.sort = sort.value;
    renderFamilies();
  });
  const random = byId("font-finder-random");
  if (random) random.addEventListener("click", () => {
    if (!finder.pagination.total || finder.loading) return;
    finder.sort = "random";
    const pages = Math.max(1, Math.ceil(finder.pagination.total / PAGE_SIZE));
    const page = 1 + Math.floor(Math.random() * pages);
    loadFamilies({ page }).then(() => {
      for (let index = finder.families.length - 1; index > 0; index -= 1) {
        const other = Math.floor(Math.random() * (index + 1));
        [finder.families[index], finder.families[other]] = [finder.families[other], finder.families[index]];
      }
      renderFamilies();
    });
  });
  const density = byId("font-finder-density");
  if (density) density.addEventListener("click", () => {
    finder.compact = !finder.compact;
    updateControlState();
  });
  const alphabet = byId("font-finder-alphabet");
  if (alphabet) alphabet.addEventListener("click", (event) => {
    const button = event.target.closest("[data-font-letter]");
    if (button && !button.disabled) goToLetter(button.dataset.fontLetter);
  });
  const results = byId("font-finder-results");
  if (results) results.addEventListener("click", (event) => {
    const button = event.target.closest("[data-font-family-id]");
    if (button) downloadFamily(button.dataset.fontFamilyId);
  });
  const loadMore = byId("font-finder-load-more");
  if (loadMore) loadMore.addEventListener("click", () => {
    if (finder.pagination.has_more && !finder.loading) loadFamilies({ page: finder.page + 1, append: true });
  });
}

export { initFontFinderUI, loadFontFinder };
