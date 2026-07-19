// list/data-source.ts
// Fetch abstraction — one DataSource contract, five sources behind it:
//   dom            — no fetch; items already rendered in the page (Webflow CMS
//                    collection lists, hand-written markup). THE zero-backend source.
//   edge           — Supabase Edge Function endpoint (via core/fetch, so auth
//                    headers + apiBase config apply). GET or POST.
//   supabase-table — direct Supabase client query on window.supa
//   webflow        — Webflow CMS Items API via your proxy edge function;
//                    items[].fieldData auto-flattened so bindings stay uniform
//   json           — plain GET of any static JSON URL (array or {rows|data|items})
//
// Merged from the work repo's data-source.ts (client/server modes, filter
// push-down, count handling) and home's supa-list.js fetchers (webflow proxy +
// flattening, POST bodies, data-supa-select, core/fetch integration).
// DataSource decides WHERE data comes from; template-binding decides HOW to
// render it; the orchestrator decides WHEN.

import type { DataSource, DataSourceMode, FetchPageParams, FetchPageResult, ListConfig } from "../core/types.js";
import { apiGet, apiPost } from "../core/fetch.js";
import { getApiBase } from "../core/config.js";
import { ConfigError } from "../core/errors.js";

/* eslint-disable @typescript-eslint/no-explicit-any */

// ─── Helpers ────────────────────────────────────────────────────

/** Edge functions return a bare array or wrap rows under a known key. */
function unwrapRows(data: any): Record<string, unknown>[] {
  if (Array.isArray(data)) return data;
  return data?.rows || data?.data || data?.items || data?.downloads || [];
}

function buildEdgeUrl(config: ListConfig): { baseUrl: string; isProxy: boolean } {
  const explicitUrl = config.url;

  if (explicitUrl) {
    if (explicitUrl.startsWith("http://") || explicitUrl.startsWith("https://")) {
      return { baseUrl: explicitUrl, isProxy: explicitUrl.includes("/cms-list") };
    }
    // Relative URL — resolve against the configured Supabase project.
    const base = getApiBase().replace(/\/functions\/v1\/?$/, "");
    const baseUrl = `${base}${explicitUrl.startsWith("/") ? "" : "/"}${explicitUrl}`;
    return { baseUrl, isProxy: baseUrl.includes("/cms-list") };
  }

  if (config.endpoint) {
    return { baseUrl: `${getApiBase()}/${config.endpoint}`, isProxy: false };
  }

  // Work-site convention: a generic cms-list proxy that takes ?endpoint=.
  return { baseUrl: `${getApiBase()}/cms-list`, isProxy: true };
}

/** Serialize FilterState into the flat "col:val,col2:val2" where format. */
function whereFromFilters(params: FetchPageParams): string | null {
  if (!params.filters || params.filters.groups.length === 0) return null;
  const parts: string[] = [];
  for (const group of params.filters.groups) {
    for (const condition of group.conditions) {
      if (!condition.value || (Array.isArray(condition.value) && !condition.value.length)) continue;
      const values = Array.isArray(condition.value) ? condition.value.join(",") : condition.value;
      parts.push(`${condition.fieldKey}:${values}`);
    }
  }
  return parts.length ? parts.join(",") : null;
}

// ─── Edge Function Data Source ──────────────────────────────────

function createEdgeSource(config: ListConfig): DataSource {
  async function fetchWithParams(params: FetchPageParams): Promise<FetchPageResult> {
    const { baseUrl, isProxy } = buildEdgeUrl(config);
    const method = (config.method || "GET").toUpperCase();

    const filterWhere = whereFromFilters(params);
    const where = [params.where, filterWhere].filter(Boolean).join(",") || undefined;
    const order = params.sort
      ? `${params.sort.field}.${params.sort.direction}`
      : config.order;

    let data: any;
    if (method === "POST") {
      const body: Record<string, unknown> = {};
      if (isProxy && config.endpoint) body.endpoint = config.endpoint;
      if (params.limit > 0) body.limit = params.limit;
      if (params.offset > 0) body.offset = params.offset;
      if (where) body.where = where;
      if (order) body.order = order;
      data = await apiPost(baseUrl, body);
    } else {
      const urlParams = new URLSearchParams();
      if (isProxy && config.endpoint) urlParams.set("endpoint", config.endpoint);
      if (params.limit > 0) urlParams.set("limit", String(params.limit));
      if (params.offset > 0) urlParams.set("offset", String(params.offset));
      if (where) urlParams.set("where", where);
      if (order) urlParams.set("order", order);
      const qs = urlParams.toString();
      data = await apiGet(qs ? `${baseUrl}?${qs}` : baseUrl);
    }

    const rows = unwrapRows(data);
    const total = data?.total || data?.count || rows.length;
    const tableTotal = data?.table_total ?? data?.total_count ?? undefined;
    return { rows, total, tableTotal };
  }

  return {
    mode: config.mode,
    async fetchAll(): Promise<FetchPageResult> {
      return fetchWithParams({
        offset: 0,
        limit: config.limit > 0 ? config.limit : 10000,
        where: config.where,
      });
    },
    async fetchPage(params: FetchPageParams): Promise<FetchPageResult> {
      return fetchWithParams({ ...params, where: params.where ?? config.where });
    },
  };
}

// ─── Supabase Client Data Source ────────────────────────────────

function createSupabaseSource(config: ListConfig): DataSource {
  async function fetchWithParams(params: FetchPageParams): Promise<FetchPageResult> {
    const supa = window.supa as any;
    if (!supa) throw new ConfigError("window.supa is not initialized (supabase-table source)");
    if (!config.table) throw new ConfigError("data-supa-table is required for the supabase-table source");

    let query = supa.from(config.table).select(config.select || "*", { count: "exact" });

    // Static where attr: "col:val,col2:val2" → chained .eq()
    const whereParts = (params.where || config.where || "").split(",").filter(Boolean);
    for (const pair of whereParts) {
      const [col, rawVal] = pair.split(":").map((s: string) => s.trim());
      if (col && rawVal) query = query.eq(col, rawVal);
    }

    // Active filter state → .eq() / .in()
    if (params.filters) {
      for (const group of params.filters.groups) {
        for (const condition of group.conditions) {
          if (!condition.value || (Array.isArray(condition.value) && !condition.value.length)) continue;
          const values = Array.isArray(condition.value) ? condition.value : [condition.value];
          query = values.length === 1
            ? query.eq(condition.fieldKey, values[0])
            : query.in(condition.fieldKey, values);
        }
      }
    }

    // Sort
    if (params.sort) {
      query = query.order(params.sort.field, { ascending: params.sort.direction !== "desc" });
    } else if (config.order) {
      const [col, dir] = config.order.split(".");
      if (col) query = query.order(col, { ascending: (dir || "asc") !== "desc" });
    }

    // Pagination. Plain .limit() at offset 0 (home-compatible — also what
    // simple client mocks implement); .range() only when actually offset.
    if (params.offset > 0) {
      query = query.range(params.offset, params.offset + (params.limit > 0 ? params.limit : 1000) - 1);
    } else if (params.limit > 0) {
      query = query.limit(params.limit);
    }

    const { data: rows, error, count } = await query;
    if (error) throw new Error(`supabase query error: ${error.message}`);

    return { rows: rows || [], total: count || (rows || []).length };
  }

  return {
    mode: config.mode,
    async fetchAll(): Promise<FetchPageResult> {
      return fetchWithParams({ offset: 0, limit: config.limit > 0 ? config.limit : 0 });
    },
    async fetchPage(params: FetchPageParams): Promise<FetchPageResult> {
      return fetchWithParams(params);
    },
  };
}

// ─── Webflow CMS Data Source (via proxy edge function) ──────────

function createWebflowSource(config: ListConfig): DataSource {
  async function fetchItems(offset: number, limit: number): Promise<FetchPageResult> {
    if (!config.collection) throw new ConfigError("data-supa-collection is required for the webflow source");

    // The proxy is one of your edge functions holding the Webflow API token
    // server-side — the browser never sees it.
    const proxy = config.webflowProxy
      || (typeof window !== "undefined" && (window.__CFG?.webflowProxyEndpoint as string | undefined))
      || "webflow/cms";

    const params = new URLSearchParams({
      collectionId: config.collection,
      limit: String(limit > 0 ? limit : 100),
      offset: String(offset),
    });
    if (config.webflowLive === false) params.set("staged", "true");

    const data: any = await apiGet(`${proxy}?${params.toString()}`);
    // Webflow API v2 shape: { items: [{ id, fieldData: {...}, isDraft, ... }], pagination }
    // Flatten so bindings address top-level names, same as every other source.
    const items = data?.items || data?.rows || data?.data || [];
    const rows = items.map((item: any) => ({
      id: item.id,
      isDraft: item.isDraft,
      isArchived: item.isArchived,
      createdOn: item.createdOn,
      lastUpdated: item.lastUpdated,
      ...(item.fieldData || {}),
    }));

    const total = data?.pagination?.total ?? rows.length;
    return { rows, total };
  }

  return {
    mode: config.mode,
    async fetchAll(): Promise<FetchPageResult> {
      return fetchItems(config.offset, config.limit);
    },
    async fetchPage(params: FetchPageParams): Promise<FetchPageResult> {
      // Webflow can't push arbitrary filters down — offset/limit only.
      // Filter/sort run client-side (webflow lists default to client mode).
      return fetchItems(params.offset, params.limit);
    },
  };
}

// ─── Static JSON Data Source ────────────────────────────────────

function createJsonSource(config: ListConfig): DataSource {
  async function fetchJson(): Promise<FetchPageResult> {
    if (!config.url) throw new ConfigError("data-sdx-url (or data-supa-url) is required for the json source");
    const res = await fetch(config.url);
    if (!res.ok) throw new Error(`json fetch failed: ${res.status} ${res.statusText}`);
    const rows = unwrapRows(await res.json());
    return { rows, total: rows.length };
  }

  return {
    mode: "client" as DataSourceMode, // static file — always filter/sort in browser
    fetchAll: fetchJson,
    fetchPage: fetchJson,
  };
}

// ─── Static DOM Data Source ─────────────────────────────────────

function createDomSource(): DataSource {
  return {
    mode: "client" as DataSourceMode,
    // Items are already in the DOM — the orchestrator collects them directly.
    async fetchAll(): Promise<FetchPageResult> {
      return { rows: [], total: 0 };
    },
    async fetchPage(): Promise<FetchPageResult> {
      return { rows: [], total: 0 };
    },
  };
}

// ─── Factory ────────────────────────────────────────────────────

export function createDataSource(config: ListConfig): DataSource {
  switch (config.source) {
    case "dom":            return createDomSource();
    case "json":           return createJsonSource(config);
    case "webflow":        return createWebflowSource(config);
    case "supabase-table": return createSupabaseSource(config);
    case "edge":           return createEdgeSource(config);
    default:               return createDomSource();
  }
}
