// src/list/pagination/index.ts
// Pagination module — handles load-more, page numbers, and infinite scroll
// Works with both client-side (slice items) and server-side (re-fetch) modes

import type { ListItem, PaginationState, DataSourceMode } from "../../core/types.js";
import { Emitter, ref, type Ref } from "../../core/state.js";

export interface PaginationEvents {
  /** Fired when the user changes page (for server mode to re-fetch) */
  "page:request": { offset: number; limit: number; page: number };
}

export interface PaginationConfig {
  mode: "load-more" | "pages" | "infinite";
  /** Items per page */
  limit: number;
  /** Data source mode — determines if pagination slices locally or requests from server */
  dataMode: DataSourceMode;
}

/**
 * Pagination controller.
 * In client mode: slices the items array.
 * In server mode: emits page:request events for the data source to handle.
 */
export class Pagination {
  public events = new Emitter<PaginationEvents>();
  public state: Ref<PaginationState>;

  private config: PaginationConfig;
  private paginationEl: HTMLElement | null = null;
  private cleanupFns: (() => void)[] = [];

  constructor(config: PaginationConfig) {
    this.config = config;
    this.state = ref<PaginationState>({
      currentPage: 1,
      itemsPerPage: config.limit,
      totalItems: 0,
      totalPages: 0,
    });
  }

  /**
   * Attach to a pagination container element.
   */
  attachTo(paginationEl: HTMLElement): void {
    this.paginationEl = paginationEl;

    if (this.config.mode === "load-more") {
      this.initLoadMore();
    } else if (this.config.mode === "pages") {
      this.initPageNumbers();
    }
  }

  /**
   * Client-side pagination: slice items for current page.
   * In "load-more" mode, shows items 0..currentPage*limit.
   * In "pages" mode, shows items for the current page only.
   */
  paginateItems(items: ListItem[]): ListItem[] {
    const s = this.state.value;
    s.totalItems = items.length;
    s.totalPages = Math.max(1, Math.ceil(items.length / s.itemsPerPage));
    s.currentPage = Math.min(s.currentPage, s.totalPages);

    // IMPORTANT: no state.notify() here. This method runs INSIDE the pipeline's
    // paginate hook, and the orchestrator re-triggers the pipeline on state
    // notifications — notifying from in here is an infinite trigger→paginate→
    // notify→trigger loop (latent bug inherited from the work repo). notify()
    // is reserved for user-driven changes (goToPage / resetPage / setTotal);
    // the UI is refreshed directly instead.
    this.updateUI();

    if (this.config.mode === "load-more" || this.config.mode === "infinite") {
      // Show everything up to current page
      const end = s.currentPage * s.itemsPerPage;
      return items.slice(0, end);
    }

    // Pages mode: show only current page
    const start = (s.currentPage - 1) * s.itemsPerPage;
    const end = start + s.itemsPerPage;
    return items.slice(start, end);
  }

  /**
   * Update total when server provides it (server mode).
   */
  setTotal(total: number): void {
    const s = this.state.value;
    s.totalItems = total;
    s.totalPages = Math.max(1, Math.ceil(total / s.itemsPerPage));
    this.state.notify();
    this.updateUI();
  }

  /**
   * Reset to page 1
   */
  resetPage(): void {
    this.state.value.currentPage = 1;
    this.state.notify();
  }

  /**
   * Go to a specific page
   */
  goToPage(page: number): void {
    const s = this.state.value;
    const target = Math.max(1, Math.min(page, s.totalPages));
    if (target === s.currentPage) return;
    s.currentPage = target;
    this.state.notify();

    if (this.config.dataMode === "server") {
      this.events.emit("page:request", {
        offset: (target - 1) * s.itemsPerPage,
        limit: s.itemsPerPage,
        page: target,
      });
    }
  }

  destroy(): void {
    this.cleanupFns.forEach((fn) => fn());
    this.cleanupFns = [];
    this.events.removeAll();
  }

  // ─── Load More ──────────────────────────────────────────────

  private initLoadMore(): void {
    if (!this.paginationEl) return;

    const loadMoreBtn = this.paginationEl.querySelector<HTMLElement>("[data-supa-pagination-load-more]");
    const loadAllBtn = this.paginationEl.querySelector<HTMLElement>("[data-supa-pagination-load-all]");

    if (loadMoreBtn) {
      const handler = () => {
        const s = this.state.value;
        if (s.currentPage < s.totalPages) {
          this.goToPage(s.currentPage + 1);
        }
      };
      loadMoreBtn.addEventListener("click", handler);
      this.cleanupFns.push(() => loadMoreBtn.removeEventListener("click", handler));
    }

    if (loadAllBtn) {
      const handler = () => {
        const s = this.state.value;
        s.currentPage = s.totalPages;
        s.itemsPerPage = s.totalItems;
        this.state.notify();
        if (this.config.dataMode === "server") {
          this.events.emit("page:request", { offset: 0, limit: s.totalItems, page: 1 });
        }
      };
      loadAllBtn.addEventListener("click", handler);
      this.cleanupFns.push(() => loadAllBtn.removeEventListener("click", handler));
    }
  }

  // ─── Page Numbers ───────────────────────────────────────────

  private initPageNumbers(): void {
    if (!this.paginationEl) return;

    const prevBtn = this.paginationEl.querySelector<HTMLElement>("[data-supa-pagination-prev]");
    const nextBtn = this.paginationEl.querySelector<HTMLElement>("[data-supa-pagination-next]");

    if (prevBtn) {
      const handler = (e: Event) => {
        e.preventDefault();
        if (prevBtn.getAttribute("aria-disabled") === "true") return;
        this.goToPage(this.state.value.currentPage - 1);
      };
      prevBtn.addEventListener("click", handler);
      this.cleanupFns.push(() => prevBtn.removeEventListener("click", handler));
    }

    if (nextBtn) {
      const handler = (e: Event) => {
        e.preventDefault();
        if (nextBtn.getAttribute("aria-disabled") === "true") return;
        this.goToPage(this.state.value.currentPage + 1);
      };
      nextBtn.addEventListener("click", handler);
      this.cleanupFns.push(() => nextBtn.removeEventListener("click", handler));
    }
  }

  // ─── UI Updates ─────────────────────────────────────────────

  private updateUI(): void {
    if (!this.paginationEl) return;
    const s = this.state.value;

    if (this.config.mode === "load-more" || this.config.mode === "infinite") {
      this.updateLoadMoreUI(s);
    } else {
      this.updatePageNumbersUI(s);
    }
  }

  private updateLoadMoreUI(s: PaginationState): void {
    if (!this.paginationEl) return;

    const loadMoreBtn = this.paginationEl.querySelector<HTMLElement>("[data-supa-pagination-load-more]");
    const loadAllBtn = this.paginationEl.querySelector<HTMLElement>("[data-supa-pagination-load-all]");
    const hasMore = s.currentPage < s.totalPages;

    if (loadMoreBtn) {
      loadMoreBtn.style.display = hasMore ? "" : "none";
      const countEl = loadMoreBtn.querySelector<HTMLElement>("[data-supa-pagination-count]");
      if (countEl) {
        const shown = Math.min(s.currentPage * s.itemsPerPage, s.totalItems);
        const remaining = s.totalItems - shown;
        countEl.textContent = remaining > 0 ? `${remaining} more` : "";
      }
    }

    if (loadAllBtn) {
      loadAllBtn.style.display = hasMore ? "" : "none";
    }
  }

  private updatePageNumbersUI(s: PaginationState): void {
    if (!this.paginationEl) return;
    const DISABLED = "supa-pagination-disabled";

    // Prev/Next buttons
    const prevBtn = this.paginationEl.querySelector<HTMLElement>("[data-supa-pagination-prev]");
    const nextBtn = this.paginationEl.querySelector<HTMLElement>("[data-supa-pagination-next]");

    if (prevBtn) this.setDisabledState(prevBtn, s.currentPage <= 1, DISABLED);
    if (nextBtn) this.setDisabledState(nextBtn, s.currentPage >= s.totalPages, DISABLED);

    // Page number links
    const pagesContainer = this.paginationEl.querySelector<HTMLElement>("[data-supa-pagination-pages]");
    const pageTemplate = this.paginationEl.querySelector<HTMLElement>("[data-supa-pagination-page-template]");
    const ellipsisTemplate = this.paginationEl.querySelector<HTMLElement>("[data-supa-pagination-ellipsis-template]");

    if (!pagesContainer || !pageTemplate) return;

    // Remove generated links
    Array.from(pagesContainer.children).forEach((c) => {
      const el = c as HTMLElement;
      if (
        !el.hasAttribute("data-supa-pagination-page-template") &&
        !el.hasAttribute("data-supa-pagination-ellipsis-template")
      ) {
        el.remove();
      }
    });

    const pages = buildPageList(s.currentPage, s.totalPages);
    for (const entry of pages) {
      if (entry === "...") {
        const el = ellipsisTemplate
          ? ellipsisTemplate.cloneNode(true) as HTMLElement
          : document.createElement("span");
        if (!ellipsisTemplate) {
          el.textContent = "\u2026";
          el.setAttribute("aria-hidden", "true");
        } else {
          el.removeAttribute("data-supa-pagination-ellipsis-template");
        }
        el.classList.add("supa-pagination-ellipsis");
        pagesContainer.appendChild(el);
      } else {
        const clone = pageTemplate.cloneNode(true) as HTMLElement;
        clone.removeAttribute("data-supa-pagination-page-template");
        const linkOrBtn = clone.querySelector<HTMLElement>("[data-supa-pagination-page-num]") || clone;
        linkOrBtn.textContent = String(entry);

        if (entry === s.currentPage) {
          clone.setAttribute("aria-current", "page");
          clone.classList.add("supa-pagination-current");
        }

        clone.dataset.page = String(entry);
        const page = entry;
        clone.addEventListener("click", (e) => { e.preventDefault(); this.goToPage(page); });
        pagesContainer.appendChild(clone);
      }
    }
  }

  private setDisabledState(el: HTMLElement, disabled: boolean, className: string): void {
    el.setAttribute("aria-disabled", String(disabled));
    el.classList.toggle(className, disabled);
    if (el.tagName === "BUTTON") (el as HTMLButtonElement).disabled = disabled;
    if (disabled && el.hasAttribute("data-supa-pagination-hide-when-disabled")) {
      el.style.display = "none";
    } else {
      el.style.display = "";
    }
  }
}

// ─── Page list builder ────────────────────────────────────────

function buildPageList(current: number, total: number, maxVisible = 7): (number | "...")[] {
  if (total <= maxVisible) return Array.from({ length: total }, (_, i) => i + 1);

  const list: (number | "...")[] = [];
  const left = Math.max(1, current - 2);
  const right = Math.min(total, current + 2);

  if (left > 1) {
    list.push(1);
    if (left > 2) list.push("...");
  }
  for (let i = left; i <= right; i++) list.push(i);
  if (right < total) {
    if (right < total - 1) list.push("...");
    list.push(total);
  }

  return list;
}
