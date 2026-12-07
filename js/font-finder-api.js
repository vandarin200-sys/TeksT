const FONT_FINDER_API_BASE = "https://tools.carbonscans.com/fonts/api";

const normalizeList = (values) =>
  Array.from(new Set((Array.isArray(values) ? values : [])
    .map((value) => String(value || "").trim())
    .filter(Boolean)))
    .sort((a, b) => a.localeCompare(b));

export const buildFontFinderQuery = ({
  page = 1,
  perPage = 24,
  q = "",
  tags = [],
  genres = [],
  styles = [],
  collections = []
} = {}) => {
  const params = [
    ["page", Math.max(1, Number(page) || 1)],
    ["per_page", Math.min(100, Math.max(1, Number(perPage) || 24))]
  ];
  const query = String(q || "").trim();
  if (query) params.push(["q", query]);
  [
    ["tag", tags],
    ["genre", genres],
    ["style", styles],
    ["collection", collections]
  ].forEach(([key, values]) => {
    const list = normalizeList(values);
    if (list.length) params.push([key, list.join(",")]);
  });
  return params
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
    .join("&");
};

const requestJson = async (url, fetchImpl) => {
  const fetcher = fetchImpl || (typeof fetch === "function" ? fetch.bind(globalThis) : null);
  if (!fetcher) throw new Error("This runtime does not provide network fetch.");
  const controller = typeof AbortController === "function" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), 20000) : null;
  try {
    const response = await fetcher(url, {
      headers: { Accept: "application/json" },
      redirect: "error",
      signal: controller ? controller.signal : undefined
    });
    if (!response || !response.ok) {
      const status = response ? ` (HTTP ${response.status})` : "";
      throw new Error(response && response.status === 429
        ? "Font FindeR is rate-limiting requests. Wait a moment and retry."
        : `Font FindeR request failed${status}.`);
    }
    const data = await response.json();
    if (!data || data.success === false) throw new Error("Font FindeR returned an invalid response.");
    return data;
  } finally {
    if (timer) clearTimeout(timer);
  }
};

export const getFontFinderStatus = async (fetchImpl) => {
  const data = await requestJson(`${FONT_FINDER_API_BASE}/status`, fetchImpl);
  if (typeof data.enabled !== "boolean") throw new Error("Font FindeR returned an invalid status.");
  return data;
};

export const getFontFinderFilters = async (fetchImpl) => {
  const data = await requestJson(`${FONT_FINDER_API_BASE}/filters`, fetchImpl);
  ["tags", "genres", "styles", "collections"].forEach((key) => {
    if (!Array.isArray(data[key])) throw new Error(`Font FindeR returned invalid ${key} filters.`);
  });
  return data;
};

export const searchFontFinderFamilies = async (params = {}, fetchImpl) => {
  const query = buildFontFinderQuery(params);
  const data = await requestJson(`${FONT_FINDER_API_BASE}/fonts?${query}`, fetchImpl);
  if (!Array.isArray(data.families) || !data.pagination) {
    throw new Error("Font FindeR returned an invalid font list.");
  }
  return data;
};

export { FONT_FINDER_API_BASE };
