// list/index.ts
// List orchestrator — the merged engine (SCOPE.md Phase 2).
//
// Work repo contributed: the hook pipeline (filter → sort → paginate → render),
// filter/sort element systems, pagination, URL sync, client/server modes,
// standalone Webflow-CMS filtering.
// Home supa-list.js contributed: the five-source model (dom / edge /
// supabase-table / webflow / json), state slots (loading/empty/error +
// data-supa-state), the supa-list:loading/transform/loaded/error event
// contract, and reloadList().
//
// SOURCES (data-sdx-source / data-supa-source, or inferred):
//   data-supa-collection → webflow      data-supa-endpoint → edge
//   data-supa-table      → supabase-table   data-supa-url → edge (or "json")
//   none of the above    → dom (items already in the page — zero backend)
//
// EVENTS (bubbling, on the list element)
//   supa-list:loading    { source, el }
//   supa-list:transform  { source, el, rows }   — mutate/replace rows before render
//   supa-list:loaded     { source, el, count, rows, total }
//   supa-list:error      { source, el, error }
//   supa-list:render     { visible, total }     — after every pipeline pass
//   supa-list:reload     (inbound) — re-fetch / re-collect this list

import type {
  ListConfig, ListItem, DataSourceMode, ListSource, FilterState, SortState,
  FetchPageParams, PaginationMode, UrlSyncConfig,
} from "../core/types.js";
import { Pipeline } from "../core/pipeline.js";
import { Emitter, ref } from "../core/state.js";
import { debounce } from "../utils/debounce.js";
import { defaultUrlSyncConfig, readUrlState, writeUrlState, deslugify } from "../core/url-sync.js";
import { logger } from "../core/logger.js";
import { readAttr } from "../core/attrs.js";
import { createDataSource } from "./data-source.js";
import { renderRows, extractListItem, findTemplate, getAppendTarget } from "./template-binding.js";
import { filterItems, searchItems } from "./filter/engine.js";
import { FilterElements } from "./filter/elements.js";
import { sortItems } from "./sort/engine.js";
import { SortElements } from "./sort/elements.js";
import { Pagination } from "./pagination/index.js";

/* eslint-disable @typescript-eslint/no-explicit-any */

// Instance registry so reloadList() and other modules can reach a list's engine.
const INSTANCES = new WeakMap<HTMLElement, SupaList>();

// ─── List Instance ──────────────────────────────────────────────

interface ListEvents {
  "loaded": { rows: Record<string, unknown>[]; total: number };
  "render": { visible: number; total: number };
}

export class SupaList {
  public config: ListConfig;
  public pipeline: Pipeline;
  public filterElements: FilterElements;
  public sortElements: SortElements;
  public pagination: Pagination | null = null;
  public events = new Emitter<ListEvents>();

  private dataSource;
  private allItems: ListItem[] = [];
  private filterState = ref<FilterState>({ groupsMatch: "and", groups: [] });
  private sortState = ref<SortState | null>(null);
  private searchTerm = ref<string>("");
  private destroyed = false;

  constructor(listEl: HTMLElement) {
    this.config = readListConfig(listEl);
    this.pipeline = new Pipeline();

    // Scope filter/sort elements to the list's parent or a data-filter-scope container
    const scopeRoot = listEl.closest<HTMLElement>("[data-filter-scope]")
      || listEl.parentElement
      || undefined;

    this.filterElements = new FilterElements(scopeRoot);
    this.sortElements = new SortElements(scopeRoot);
    this.dataSource = createDataSource(this.config);

    this.setupPipeline();
    this.setupFilterElements();
    this.setupSortElements();
    this.setupPagination();
    this.setupUrlSync();

    INSTANCES.set(listEl, this);
  }

  async init(): Promise<void> {
    if (this.destroyed) return;

    if (this.config.mode === "client") {
      // Client mode: get all items (fetch or DOM), then filter/sort/paginate in browser
      await this.loadAllItems();
    } else {
      // Server mode: fetch first page with current filters
      await this.loadServerPage();
    }
  }

  destroy(): void {
    this.destroyed = true;
    this.pipeline.destroy();
    this.filterElements.destroy();
    this.sortElements.destroy();
    this.pagination?.destroy();
    this.events.removeAll();
    INSTANCES.delete(this.config.element);
  }

  /** Re-fetch (fetch sources) or re-collect (dom source) and re-run the pipeline. */
  async reload(): Promise<void> {
    if (this.config.mode === "server") {
      await this.loadServerPage();
    } else {
      await this.loadAllItems();
    }
  }

  // ─── Pipeline setup ─────────────────────────────────────────

  private setupPipeline(): void {
    // Filter hook: apply filters + search to items
    this.pipeline.addHook("filter", (items) => {
      let result = items;

      const fs = this.filterState.value;
      if (fs.groups.length > 0) {
        result = filterItems(result, fs);
      }

      const term = this.searchTerm.value;
      if (term) {
        result = searchItems(result, term);
      }

      return result;
    });

    // Sort hook
    this.pipeline.addHook("sort", (items) => {
      return sortItems(items, this.sortState.value);
    });

    // Paginate hook (client mode only — server mode skips this)
    if (this.config.mode === "client") {
      this.pipeline.addHook("paginate", (items) => {
        return this.pagination ? this.pagination.paginateItems(items) : items;
      });
    }

    // Render hook: update DOM visibility
    this.pipeline.addHook("render", (items) => {
      this.renderItems(items);
      return items;
    });

    // Reset page when pipeline says to
    this.pipeline.events.on("pipeline:reset-page", () => {
      this.pagination?.resetPage();
    });
  }

  // ─── Filter elements wiring ─────────────────────────────────

  private setupFilterElements(): void {
    const initialState = this.filterElements.init();
    this.filterState.value = initialState;

    const debouncedTrigger = debounce(() => {
      if (this.config.mode === "client") {
        this.pipeline.trigger("filter", { resetCurrentPage: true, scrollToAnchor: true });
      } else {
        this.loadServerPage();
      }
      this.updateUrlState();
      this.maybeScrollToAnchor();
    }, 50);

    this.filterElements.events.on("filter:change", (state) => {
      this.filterState.value = state;
      debouncedTrigger();
    });

    const debouncedSearch = debounce(() => {
      if (this.config.mode === "client") {
        this.pipeline.trigger("filter", { resetCurrentPage: true });
      } else {
        this.loadServerPage();
      }
      this.updateUrlState();
    }, 300);

    this.filterElements.events.on("search:change", (term) => {
      this.searchTerm.value = term;
      debouncedSearch();
    });
  }

  // ─── Sort elements wiring ──────────────────────────────────

  private setupSortElements(): void {
    const initialSort = this.sortElements.init();
    if (initialSort) {
      this.sortState.value = initialSort;
    }

    this.sortElements.events.on("sort:change", (sort) => {
      this.sortState.value = sort;
      if (this.config.mode === "client") {
        this.pipeline.trigger("sort", { resetCurrentPage: true, scrollToAnchor: true });
      } else {
        this.loadServerPage();
      }
      this.updateUrlState();
      this.maybeScrollToAnchor();
    });
  }

  /**
   * data-scroll-on-filter (restored legacy filter.js behavior): after a filter
   * or sort change, scroll back to [data-scroll-anchor] (else the list) minus
   * data-scroll-offset — so the user sees the top of the fresh results instead
   * of a random mid-list position. Search deliberately does not scroll.
   */
  private maybeScrollToAnchor(): void {
    if (!this.config.scrollOnFilter) return;
    const listEl = this.config.element;
    const scope = listEl.closest("[data-filter-scope]") || document;
    const anchor = scope.querySelector<HTMLElement>("[data-scroll-anchor]") || listEl;
    const top = anchor.getBoundingClientRect().top + window.scrollY - this.config.scrollOffset;
    window.scrollTo({
      top: Math.max(0, top),
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });
  }

  // ─── Pagination setup ───────────────────────────────────────

  private setupPagination(): void {
    if (!this.config.paginationMode) return;

    this.pagination = new Pagination({
      mode: this.config.paginationMode,
      limit: this.config.limit || 20,
      dataMode: this.config.mode,
    });

    const paginationEl = findPaginationEl(this.config.element);
    if (paginationEl) {
      this.pagination.attachTo(paginationEl);
    }

    // Server mode: handle page requests
    if (this.config.mode === "server") {
      this.pagination.events.on("page:request", async ({ offset, limit }: { offset: number; limit: number }) => {
        this.config.offset = offset;
        this.config.limit = limit;
        await this.loadServerPage();
      });
    }

    // Client mode: page changes trigger pipeline from paginate stage
    if (this.config.mode === "client") {
      this.pagination.state.subscribe(() => {
        this.pipeline.trigger("paginate");
      });
    }
  }

  // ─── URL sync ───────────────────────────────────────────────

  private setupUrlSync(): void {
    const urlState = readUrlState(this.config.urlSync);

    for (const [categorySlug, valueSlugs] of Object.entries(urlState.filters)) {
      for (const valueSlug of valueSlugs) {
        this.filterElements.activateFilter(categorySlug, deslugify(valueSlug));
      }
    }

    if (urlState.search) {
      this.filterElements.setSearchTerm(urlState.search);
      this.searchTerm.value = urlState.search;
    }

    if (urlState.sort) {
      const restoredSort: SortState = {
        field: urlState.sort.field,
        direction: urlState.sort.direction === "desc" ? "desc" : "asc",
      };
      this.sortState.value = restoredSort;
      this.sortElements.setSort(restoredSort);
    }

    if (urlState.page && this.pagination) {
      this.pagination.state.value.currentPage = urlState.page;
      this.pagination.state.notify();
    }

    // Rebuild filter state from whatever URL restore activated
    this.filterState.value = this.filterElements.buildFilterState();

    // Server mode: re-fetch on external URL changes
    if (this.config.mode === "server") {
      window.addEventListener("hashchange", () => {
        const newState = readUrlState(this.config.urlSync);
        this.filterElements.clearAll();
        for (const [cat, vals] of Object.entries(newState.filters)) {
          for (const v of vals) {
            this.filterElements.activateFilter(cat, deslugify(v));
          }
        }
        if (newState.search) {
          this.filterElements.setSearchTerm(newState.search);
          this.searchTerm.value = newState.search;
        }
        this.filterState.value = this.filterElements.buildFilterState();
        this.pagination?.resetPage();
        this.loadServerPage();
      });
    }
  }

  private updateUrlState(): void {
    const filters: Record<string, string[]> = {};
    for (const group of this.filterState.value.groups) {
      for (const cond of group.conditions) {
        const values = Array.isArray(cond.value) ? cond.value : [cond.value];
        if (values.length > 0) {
          filters[cond.fieldKey] = values;
        }
      }
    }

    writeUrlState(this.config.urlSync, {
      filters,
      search: this.searchTerm.value || undefined,
      sort: this.sortState.value,
      page: this.pagination?.state.value.currentPage,
    });
  }

  // ─── Data loading ───────────────────────────────────────────

  private async loadAllItems(): Promise<void> {
    const listEl = this.config.element;
    const source = this.config.source;

    if (source === "dom") {
      // Zero-backend path: items are already rendered in the page.
      this.allItems = this.collectDomItems();
    } else {
      setListState(listEl, "loading");
      dispatch(listEl, "supa-list:loading", { source, el: listEl });

      let rows: Record<string, unknown>[];
      let total: number;
      try {
        const result = await this.dataSource.fetchAll();
        rows = result.rows;
        total = result.total;
      } catch (err) {
        logger.warn("list: fetch failed", err);
        setListState(listEl, "error");
        dispatch(listEl, "supa-list:error", { source, el: listEl, error: err });
        return;
      }

      // Transform hook — after fetch, before render. Handlers may mutate rows
      // in place or replace e.detail.rows wholesale. Runs for empty sets too.
      rows = dispatchTransform(listEl, source, rows);

      renderRows(listEl, rows, true);
      (listEl as any)._supaData = rows; // CSV export + debugging

      this.allItems = this.collectDomItems();
      this.allItems.forEach((item, i) => { item.rawData = rows[i]; });
      this.pagination?.setTotal(total);

      setListState(listEl, rows.length === 0 ? "empty" : "loaded");
      dispatch(listEl, "supa-list:loaded", {
        source, el: listEl, count: rows.length, rows, total,
      });
    }

    if (source === "dom") {
      dispatch(listEl, "supa-list:loaded", {
        source, el: listEl, count: this.allItems.length,
        rows: this.allItems.map(i => i.rawData ?? i.fields),
        total: this.allItems.length,
      });
    }

    // Pass items to filter elements (suggestions) and run the full chain.
    this.filterElements.setItems(this.allItems);
    this.pipeline.setItems(this.allItems);
    await this.pipeline.trigger("start");
  }

  private async loadServerPage(): Promise<void> {
    const listEl = this.config.element;
    const source = this.config.source;

    const params: FetchPageParams = {
      filters: this.filterState.value,
      sort: this.sortState.value ?? undefined,
      offset: this.config.offset,
      limit: this.config.limit,
      where: this.config.where,
    };

    setListState(listEl, "loading");
    dispatch(listEl, "supa-list:loading", { source, el: listEl });

    try {
      const { rows: fetched, total, tableTotal } = await this.dataSource.fetchPage(params);
      const rows = dispatchTransform(listEl, source, fetched);

      renderRows(listEl, rows, true);
      (listEl as any)._supaData = rows;

      this.allItems = this.collectDomItems();
      this.allItems.forEach((item, i) => { item.rawData = rows[i]; });
      this.filterElements.setItems(this.allItems);

      // Server already filtered/sorted — pipeline only renders.
      this.pipeline.setItems(this.allItems);
      await this.pipeline.trigger("render");

      this.pagination?.setTotal(total);
      this.filterElements.updateDisplay(rows.length, total);

      // Result count elements
      const scope = listEl.closest("[data-results-scope]") || document;
      const totalEl = scope.querySelector<HTMLElement>("[data-total-results]");
      const visibleEl = scope.querySelector<HTMLElement>("[data-visible-results]");
      const tableTotalEl = scope.querySelector<HTMLElement>("[data-table-total]");
      if (totalEl) totalEl.textContent = String(total);
      if (visibleEl) visibleEl.textContent = String(rows.length);
      if (tableTotalEl && tableTotal !== undefined) tableTotalEl.textContent = String(tableTotal);

      setListState(listEl, rows.length === 0 ? "empty" : "loaded");
      dispatch(listEl, "supa-list:loaded", {
        source, el: listEl, count: rows.length, rows, total,
        limit: this.config.limit, offset: this.config.offset,
      });
      dispatch(listEl, "supa-list:filter-ready", { total, visible: rows.length, tableTotal });
    } catch (err) {
      logger.warn("list: server page load failed", err);
      setListState(listEl, "error");
      dispatch(listEl, "supa-list:error", { source, el: listEl, error: err });
    }
  }

  // ─── DOM helpers ────────────────────────────────────────────

  private collectDomItems(): ListItem[] {
    const listEl = this.config.element;

    // 1. Explicitly tagged items
    let elements = Array.from(listEl.querySelectorAll<HTMLElement>("[data-filter-item]"))
      .filter((el) => !el.hasAttribute("data-supa-template") && !el.hasAttribute("data-sdx-template"));

    // 2. Webflow CMS items (the untagged zero-config case)
    if (elements.length === 0) {
      elements = Array.from(listEl.querySelectorAll<HTMLElement>(".w-dyn-item"));
    }

    // 3. Fallback: direct non-template children of the append target
    if (elements.length === 0) {
      const template = findTemplate(listEl);
      const appendTarget = template ? getAppendTarget(listEl, template) : listEl;
      elements = Array.from(appendTarget.children)
        .filter((c): c is HTMLElement =>
          c instanceof HTMLElement &&
          !c.hasAttribute("data-supa-template") &&
          !c.hasAttribute("data-sdx-template") &&
          !c.hasAttribute("data-supa-loading") &&
          !c.hasAttribute("data-supa-empty") &&
          !c.hasAttribute("data-supa-error")
        );
    }

    return elements.map((el) => extractListItem(el));
  }

  private renderItems(items: ListItem[]): void {
    const visibleIds = new Set(items.map((i) => i.id));

    for (const item of this.allItems) {
      const show = visibleIds.has(item.id);
      const el = item.element;
      const displayValue = (el.tagName === "TR" || el.tagName === "TBODY") ? "table-row" : "";
      el.style.display = show ? displayValue : "none";
    }

    // Reorder the DOM to match pipeline order — sort is meaningless otherwise.
    // (The work engine only toggled visibility, so client-side sort silently
    // never reordered; server mode masked it by re-rendering fetched rows.)
    // IMPORTANT: reorder by the full SORT-stage result, not the paginated
    // slice — appending only the visible page pushes page-1 items behind
    // hidden ones and permanently shuffles the collection a little more on
    // every render (pagination then slices inconsistent positions).
    const ordered = this.pipeline.getResult("sort");
    if (ordered.length > 1) {
      const parent = ordered[0].element.parentElement;
      if (parent && ordered.every((i) => i.element.parentElement === parent)) {
        for (const item of ordered) parent.appendChild(item.element);
      }
    }

    const total = this.config.mode === "server"
      ? (this.pagination?.state.value.totalItems ?? this.allItems.length)
      : this.allItems.length;
    this.filterElements.updateDisplay(items.length, total);

    // Facet counts: per category, count items that pass search + every OTHER
    // category's filters (client mode only — server mode can't know).
    if (this.config.mode === "client") {
      this.filterElements.updateFacetCounts(this.computeFacetCounts());
    }

    this.events.emit("render", { visible: items.length, total });
    dispatch(this.config.element, "supa-list:render", { visible: items.length, total });
  }

  private computeFacetCounts(): Map<string, Map<string, number>> {
    const counts = new Map<string, Map<string, number>>();
    const state = this.filterState.value;
    const term = this.searchTerm.value;

    for (const category of this.filterElements.getCategories()) {
      // State minus this category's own group — standard faceting.
      const reduced: FilterState = {
        groupsMatch: state.groupsMatch,
        groups: state.groups.filter((g) => g.id !== category),
      };
      let candidates = reduced.groups.length ? filterItems(this.allItems, reduced) : this.allItems;
      if (term) candidates = searchItems(candidates, term);

      const perValue = new Map<string, number>();
      for (const item of candidates) {
        const raw = item.fields[category]?.value;
        if (!raw) continue;
        const key = raw.toLowerCase();
        perValue.set(key, (perValue.get(key) || 0) + 1);
      }
      counts.set(category, perValue);
    }

    return counts;
  }
}

// ─── Event helpers ──────────────────────────────────────────────

function dispatch(el: HTMLElement, name: string, detail: Record<string, unknown>): void {
  el.dispatchEvent(new CustomEvent(name, { bubbles: true, detail }));
}

function dispatchTransform(
  el: HTMLElement,
  source: ListSource,
  rows: Record<string, unknown>[]
): Record<string, unknown>[] {
  const event = new CustomEvent("supa-list:transform", {
    bubbles: true,
    detail: { source, el, rows },
  });
  el.dispatchEvent(event);
  return Array.isArray((event.detail as any).rows) ? (event.detail as any).rows : rows;
}

const STATE_ATTR = "data-supa-state"; // idle | loading | loaded | empty | error

function setListState(el: HTMLElement, state: string): void {
  el.setAttribute(STATE_ATTR, state);
  toggleSlot(el.querySelector(":scope > [data-supa-loading]"), state === "loading");
  toggleSlot(el.querySelector(":scope > [data-supa-empty]"), state === "empty");
  toggleSlot(el.querySelector(":scope > [data-supa-error]"), state === "error");
}

function toggleSlot(el: Element | null, on: boolean): void {
  if (el) (el as HTMLElement).hidden = !on;
}

// ─── Config parser ──────────────────────────────────────────────

function resolveSource(listEl: HTMLElement): ListSource {
  const explicit = (readAttr(listEl, "source") || "").toLowerCase();
  if (explicit === "dom" || explicit === "static") return "dom";
  if (explicit === "json") return "json";
  if (explicit === "webflow") return "webflow";
  if (explicit === "edge") return "edge";
  if (explicit === "supabase-table" || explicit === "supabase") return "supabase-table";
  // Work-repo spelling: data-supa-mode="edge" | "supabase"
  const legacyMode = (listEl.getAttribute("data-supa-mode") || "").toLowerCase();
  if (legacyMode === "edge") return "edge";
  if (legacyMode === "supabase") return "supabase-table";

  if (listEl.hasAttribute("data-supa-collection")) return "webflow";
  if (listEl.hasAttribute("data-supa-endpoint")) return "edge";
  if (listEl.hasAttribute("data-supa-table")) return "supabase-table";
  if (readAttr(listEl, "url")) return "edge"; // explicit URL still hits the edge path
  return "dom";
}

function findPaginationEl(listEl: HTMLElement): HTMLElement | null {
  const name = readAttr(listEl, "list") || "";
  const all = Array.from(document.querySelectorAll<HTMLElement>("[data-supa-pagination], [data-sdx-pagination]"));
  if (!all.length) return null;
  // Prefer a pagination element whose value names this list.
  if (name) {
    const named = all.find((el) =>
      (el.getAttribute("data-supa-pagination") || el.getAttribute("data-sdx-pagination")) === name);
    if (named) return named;
  }
  // Otherwise only bind an unnamed pagination when this is the only list.
  const listCount = document.querySelectorAll("[data-supa-list], [data-sdx-list]").length;
  return listCount === 1 ? all[0] : null;
}

function readListConfig(listEl: HTMLElement): ListConfig {
  const source = resolveSource(listEl);
  const filterMode = readAttr(listEl, "filter"); // "client" | "server" hint

  // Mode: dom/json/webflow are always client (filters can't push down);
  // edge/supabase-table honor the hint, else client for small limits.
  let mode: DataSourceMode;
  if (source === "dom" || source === "json" || source === "webflow") {
    mode = "client";
  } else if (filterMode === "server") {
    mode = "server";
  } else if (filterMode === "client") {
    mode = "client";
  } else {
    const limit = parseInt(readAttr(listEl, "limit") || "0", 10);
    mode = limit > 0 && limit <= 200 ? "client" : "server";
  }

  // Pagination mode comes from the paired pagination element.
  let paginationMode: PaginationMode | undefined;
  const paginationEl = findPaginationEl(listEl);
  if (paginationEl) {
    paginationMode = (
      paginationEl.getAttribute("data-supa-pagination-mode") ||
      paginationEl.getAttribute("data-sdx-pagination-mode") ||
      "load-more"
    ) as PaginationMode;
  }

  const urlSync: UrlSyncConfig = defaultUrlSyncConfig({
    strategy: (listEl.getAttribute("data-url-strategy") as "hash" | "query") || "hash",
    prefix: listEl.getAttribute("data-url-prefix") || "",
  });

  return {
    element: listEl,
    source,
    mode,
    endpoint: readAttr(listEl, "endpoint") || undefined,
    url: readAttr(listEl, "url") || undefined,
    table: readAttr(listEl, "table") || undefined,
    collection: readAttr(listEl, "collection") || undefined,
    webflowProxy: readAttr(listEl, "webflow-proxy") || undefined,
    webflowLive: readAttr(listEl, "webflow-live") !== "false",
    method: readAttr(listEl, "method") || undefined,
    select: readAttr(listEl, "select") || undefined,
    limit: parseInt(readAttr(listEl, "limit") || (source === "webflow" ? "100" : "20"), 10),
    offset: parseInt(readAttr(listEl, "offset") || "0", 10),
    order: readAttr(listEl, "order") || undefined,
    where: readAttr(listEl, "where") || undefined,
    urlSync,
    paginationMode,
    scrollOnFilter: listEl.hasAttribute("data-scroll-on-filter"),
    scrollOffset: parseInt(listEl.getAttribute("data-scroll-offset") || "50", 10),
  };
}

// ─── Public API ─────────────────────────────────────────────────

/** Engine instance for a list element (or null if not initialized). */
export function getListInstance(el: HTMLElement): SupaList | null {
  return INSTANCES.get(el) || null;
}

/**
 * Re-fetch (fetch sources) or re-collect (dom) a list and re-run the pipeline.
 * Kept API-compatible with the pre-merge supa-list.js reloadList().
 */
export async function reloadList(el: HTMLElement): Promise<void> {
  const instance = el && INSTANCES.get(el);
  if (instance) return instance.reload();
}

/** Wire one list element (idempotency handled by the module wrapper). */
export function mountList(listEl: HTMLElement): SupaList {
  const list = new SupaList(listEl);
  list.init().catch((err) => logger.warn("list: init failed", err));

  listEl.addEventListener("supa-list:reload", () => {
    list.reload();
  });

  return list;
}

// ─── Standalone filter (no list wrapper at all) ─────────────────
// Work-site markup sometimes has filter UI + [data-filter-item]s with no
// [data-supa-list] container. Give those pages filter/search anyway.

let standaloneRan = false;

export function initStandaloneFilter(): void {
  if (standaloneRan) return;
  const hasFilterUI = document.querySelector("[data-filter-button], [data-filter-checkbox], [data-filter-select], [data-search-input]");
  const hasList = document.querySelector("[data-supa-list], [data-sdx-list]");
  if (!hasFilterUI || hasList) return;

  const items = Array.from(document.querySelectorAll<HTMLElement>("[data-filter-item]"))
    .map((el) => extractListItem(el));
  if (items.length === 0) return;

  standaloneRan = true;

  const filterElements = new FilterElements();
  filterElements.init();
  filterElements.setItems(items);

  const pipeline = new Pipeline();
  pipeline.setItems(items);

  pipeline.addHook("filter", (allItems) => {
    const state = filterElements.buildFilterState();
    let result = allItems;
    if (state.groups.length > 0) result = filterItems(result, state);
    const search = filterElements.getSearchTerm();
    if (search) result = searchItems(result, search);
    return result;
  });

  pipeline.addHook("render", (visible) => {
    const visibleIds = new Set(visible.map((i) => i.id));
    for (const item of items) {
      const el = item.element;
      const show = visibleIds.has(item.id);
      el.style.display = show ? ((el.tagName === "TR" || el.tagName === "TBODY") ? "table-row" : "") : "none";
    }
    filterElements.updateDisplay(visible.length, items.length);
    return visible;
  });

  const triggerFilter = debounce(() => { pipeline.trigger("filter"); }, 50);
  filterElements.events.on("filter:change", triggerFilter);
  filterElements.events.on("search:change", triggerFilter);

  pipeline.trigger("start");
}
