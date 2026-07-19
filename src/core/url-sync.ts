// core/url-sync.ts
// Unified URL state management for filter, sort, and pagination.
// Supports hash (#) and query (?) strategies with cross-format reading.
// Ported from the work-repo snakeman-ux `src/lib/url-sync.ts` (SCOPE.md Phase 1).
// sdx-tabs uses the simple per-param flavor directly; the full read/write state
// machinery drives the Phase 2 filter/sort/paginate modules.

import type { UrlSyncConfig, SortState } from "./types.js";

/** Slug a string for URL use */
export function slugify(text: string, preserveCase = false): string {
  if (!text) return "";
  let result = preserveCase ? text : text.toLowerCase();
  result = result.replace(/\s+/g, "-");
  result = result.replace(/[^\w-]+/g, "");
  result = result.replace(/--+/g, "-");
  result = result.replace(/^-+/, "").replace(/-+$/, "");
  return result;
}

/** Reverse a slug back to a display value, matching against known values */
export function deslugify(slug: string, possibleValues: string[] = []): string {
  if (possibleValues.length > 0) {
    // Exact slug match
    const exact = possibleValues.find(
      (val) => slugify(val).toLowerCase() === slug.toLowerCase()
    );
    if (exact) return exact;
    // Partial match
    const partial = possibleValues.find(
      (val) =>
        slugify(val).toLowerCase().includes(slug.toLowerCase()) ||
        slug.toLowerCase().includes(slugify(val).toLowerCase())
    );
    if (partial) return partial;
  }
  return slug.replace(/-/g, " ");
}

/** Default URL sync config */
export function defaultUrlSyncConfig(overrides?: Partial<UrlSyncConfig>): UrlSyncConfig {
  return {
    strategy: "hash",
    acceptBoth: true,
    filterSeparator: "_",
    valueSeparator: "+",
    encodeValues: true,
    preserveCase: false,
    prefix: "",
    ...overrides,
  };
}

// ─── Read from URL ──────────────────────────────────────────────

export interface UrlFilterState {
  filters: Record<string, string[]>; // category → values
  search: string;
  sort: { field: string; direction: string } | null;
  page: number | null;
}

/** Parse filters/sort/search/page from the URL hash */
function readHash(config: UrlSyncConfig): UrlFilterState | null {
  const hash = window.location.hash.substring(1);
  if (!hash) return null;

  const parts = hash.split("&");
  const result: UrlFilterState = { filters: {}, search: "", sort: null, page: null };
  let found = false;

  for (const part of parts) {
    const prefixed = config.prefix ? part.startsWith(config.prefix) : true;
    const segment = config.prefix ? part.slice(config.prefix.length) : part;

    if (!prefixed) continue;

    // Search
    if (segment.startsWith("q-")) {
      let searchValue = segment.substring(2);
      if (searchValue.includes("%20") || searchValue.includes("+")) {
        searchValue = decodeURIComponent(searchValue);
      } else if (searchValue.includes("-")) {
        searchValue = searchValue.replace(/-/g, " ");
      }
      result.search = searchValue;
      found = true;
      continue;
    }

    // Sort
    if (segment.startsWith("sort-")) {
      const rest = segment.substring(5);
      const dashIdx = rest.lastIndexOf("-");
      if (dashIdx > 0) {
        result.sort = {
          field: rest.substring(0, dashIdx),
          direction: rest.substring(dashIdx + 1),
        };
        found = true;
      }
      continue;
    }

    // Page
    if (segment.startsWith("page-")) {
      const pageNum = parseInt(segment.substring(5), 10);
      if (!isNaN(pageNum)) {
        result.page = pageNum;
        found = true;
      }
      continue;
    }

    // Filter: use lastIndexOf to handle categories with separators in their name
    if (segment.includes(config.filterSeparator)) {
      const sepIdx = segment.lastIndexOf(config.filterSeparator);
      const category = segment.substring(0, sepIdx);
      const valuesStr = segment.substring(sepIdx + 1);
      if (category && valuesStr) {
        result.filters[category] = valuesStr.split(config.valueSeparator);
        found = true;
      }
    }
  }

  return found ? result : null;
}

/** Parse filters/sort/search/page from URL query params */
function readQuery(config: UrlSyncConfig): UrlFilterState | null {
  const params = new URLSearchParams(window.location.search);
  const result: UrlFilterState = { filters: {}, search: "", sort: null, page: null };
  let found = false;

  const prefix = config.prefix ? `${config.prefix}-` : "filter-";

  params.forEach((value, key) => {
    if (key.startsWith(prefix)) {
      const category = key.substring(prefix.length);
      result.filters[category] = value.split(",");
      found = true;
    }
    if (key === (config.prefix ? `${config.prefix}-search` : "search")) {
      result.search = value;
      found = true;
    }
    if (key === (config.prefix ? `${config.prefix}-sort` : "sort")) {
      const [field, direction] = value.split(".");
      if (field) {
        result.sort = { field, direction: direction || "asc" };
        found = true;
      }
    }
    if (key === (config.prefix ? `${config.prefix}-page` : "page")) {
      const num = parseInt(value, 10);
      if (!isNaN(num)) {
        result.page = num;
        found = true;
      }
    }
  });

  return found ? result : null;
}

/** Read URL state with fallback between strategies */
export function readUrlState(config: UrlSyncConfig): UrlFilterState {
  const empty: UrlFilterState = { filters: {}, search: "", sort: null, page: null };
  const preferHash = config.strategy === "hash";

  let result: UrlFilterState | null = null;

  if (preferHash) result = readHash(config);
  if (!result && (config.acceptBoth || !preferHash)) result = readQuery(config);
  if (!result && !preferHash) result = readHash(config);

  return result ?? empty;
}

// ─── Write to URL ───────────────────────────────────────────────

export interface WriteUrlParams {
  filters: Record<string, string[]>;
  search?: string;
  sort?: SortState | null;
  page?: number | null;
}

/** Write state to URL hash using history.replaceState (no scroll jump) */
function writeHash(config: UrlSyncConfig, params: WriteUrlParams): void {
  const currentHash = window.location.hash.substring(1);
  const existingParts = currentHash ? currentHash.split("&") : [];

  // Preserve parts that don't belong to us
  const prefix = config.prefix || "";
  const preserved = existingParts.filter((part) => {
    const segment = prefix ? (part.startsWith(prefix) ? part.slice(prefix.length) : null) : part;
    if (segment === null) return true; // Not our prefix, preserve
    const isSearch = segment.startsWith("q-");
    const isSort = segment.startsWith("sort-");
    const isPage = segment.startsWith("page-");
    const isFilter = segment.includes(config.filterSeparator);
    return !(isSearch || isSort || isPage || isFilter);
  });

  const newParts = [...preserved];

  // Filters
  for (const [category, values] of Object.entries(params.filters)) {
    if (values.length === 0) continue;
    const catSlug = slugify(category, config.preserveCase);
    const valStr = values
      .map((v) => (config.encodeValues ? slugify(v, config.preserveCase) : v))
      .join(config.valueSeparator);
    newParts.push(`${prefix}${catSlug}${config.filterSeparator}${valStr}`);
  }

  // Search
  if (params.search) {
    newParts.push(`${prefix}q-${slugify(params.search, config.preserveCase)}`);
  }

  // Sort
  if (params.sort) {
    newParts.push(`${prefix}sort-${params.sort.field}-${params.sort.direction}`);
  }

  // Page
  if (params.page && params.page > 1) {
    newParts.push(`${prefix}page-${params.page}`);
  }

  const newHash = newParts.join("&");
  const newUrl = `${window.location.pathname}${window.location.search}${newHash ? "#" + newHash : ""}`;
  window.history.replaceState({}, "", newUrl);
}

/** Write state to URL query params */
function writeQuery(config: UrlSyncConfig, params: WriteUrlParams): void {
  const url = new URL(window.location.href);
  const prefix = config.prefix ? `${config.prefix}-` : "filter-";

  // Remove existing filter/sort/search/page params
  const toDelete: string[] = [];
  url.searchParams.forEach((_, key) => {
    if (
      key.startsWith(prefix) ||
      key === "search" ||
      key === "sort" ||
      key === "page"
    ) {
      toDelete.push(key);
    }
  });
  toDelete.forEach((k) => url.searchParams.delete(k));

  // Write filters
  for (const [category, values] of Object.entries(params.filters)) {
    if (values.length === 0) continue;
    url.searchParams.set(`${prefix}${category}`, values.join(","));
  }

  // Search
  if (params.search) {
    url.searchParams.set(config.prefix ? `${config.prefix}-search` : "search", params.search);
  }

  // Sort
  if (params.sort) {
    url.searchParams.set(
      config.prefix ? `${config.prefix}-sort` : "sort",
      `${params.sort.field}.${params.sort.direction}`
    );
  }

  // Page
  if (params.page && params.page > 1) {
    url.searchParams.set(config.prefix ? `${config.prefix}-page` : "page", String(params.page));
  }

  window.history.replaceState({}, "", url.toString());
}

/** Write URL state using the configured strategy */
export function writeUrlState(config: UrlSyncConfig, params: WriteUrlParams): void {
  if (config.strategy === "hash") {
    writeHash(config, params);
  } else {
    writeQuery(config, params);
  }
}
