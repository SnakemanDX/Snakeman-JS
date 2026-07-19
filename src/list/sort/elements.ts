// src/list/sort/elements.ts
// Sort trigger DOM handlers
// Reads sort buttons/selects from the DOM, emits sort state changes
//
// Usage (buttons):
//   <button data-sort-trigger data-sort-field="title" data-sort-direction="asc">
//     Title A-Z
//   </button>
//
// Usage (toggle button — cycles asc → desc → off):
//   <button data-sort-trigger data-sort-field="date" data-sort-toggle>
//     Date
//   </button>
//
// Usage (select):
//   <select data-sort-select>
//     <option value="">Default</option>
//     <option value="title.asc">Title A-Z</option>
//     <option value="created_at.desc">Newest</option>
//   </select>
//
// All elements can optionally be scoped with data-sort-scope="<selector>"
// to tie them to a specific list.

import type { SortState, SortDirection } from "../../core/types.js";
import { Emitter } from "../../core/state.js";

// ─── Selectors ──────────────────────────────────────────────────

const SEL = {
  sortTrigger: "[data-sort-trigger]",
  sortSelect: "[data-sort-select]",
} as const;

const ATTR = {
  field: "data-sort-field",
  direction: "data-sort-direction",
  toggle: "data-sort-toggle",
} as const;

const ACTIVE_CLASS = "is-active-sort";

// ─── Types ──────────────────────────────────────────────────────

export interface SortElementEvents {
  "sort:change": SortState | null;
}

// ─── SortElements class ─────────────────────────────────────────

/**
 * Manages sort trigger UI elements.
 * Supports buttons (one-shot or toggle) and select dropdowns.
 * Scoping: pass a root element to constructor to limit queries.
 */
export class SortElements {
  public events = new Emitter<SortElementEvents>();

  private root: ParentNode;
  private currentSort: SortState | null = null;
  private triggers: HTMLElement[] = [];
  private selects: HTMLSelectElement[] = [];
  private cleanupFns: (() => void)[] = [];

  constructor(root?: Element | null) {
    this.root = root || document;
  }

  /**
   * Initialize sort elements from the DOM.
   * Returns the initial SortState (null if nothing pre-selected).
   */
  init(): SortState | null {
    this.initTriggers();
    this.initSelects();
    return this.currentSort;
  }

  /** Get current sort state */
  getSort(): SortState | null {
    return this.currentSort;
  }

  /** Set sort programmatically (e.g., from URL restore) */
  setSort(sort: SortState | null): void {
    this.currentSort = sort;
    this.syncUI();
    this.events.emit("sort:change", sort);
  }

  /** Clear sort */
  clear(): void {
    this.setSort(null);
  }

  destroy(): void {
    this.cleanupFns.forEach((fn) => fn());
    this.cleanupFns = [];
    this.events.removeAll();
  }

  // ─── Trigger buttons ────────────────────────────────────────

  private initTriggers(): void {
    const triggers = this.root.querySelectorAll<HTMLElement>(SEL.sortTrigger);
    this.triggers = Array.from(triggers);

    for (const trigger of this.triggers) {
      const field = trigger.getAttribute(ATTR.field);
      if (!field) continue;

      const isToggle = trigger.hasAttribute(ATTR.toggle);

      // Check for initial active state
      const initialDir = trigger.getAttribute(ATTR.direction) as SortDirection | null;
      if (trigger.classList.contains(ACTIVE_CLASS) || trigger.hasAttribute("data-state")) {
        this.currentSort = { field, direction: initialDir || "asc" };
      }

      const handler = (e: Event) => {
        e.preventDefault();

        if (isToggle) {
          this.handleToggleTrigger(trigger, field);
        } else {
          const direction = (trigger.getAttribute(ATTR.direction) as SortDirection) || "asc";
          this.handleStaticTrigger(field, direction);
        }
      };

      trigger.addEventListener("click", handler);
      this.cleanupFns.push(() => trigger.removeEventListener("click", handler));
    }
  }

  /**
   * Static trigger: clicking activates this specific field+direction.
   * Clicking again when already active clears the sort.
   */
  private handleStaticTrigger(field: string, direction: SortDirection): void {
    if (this.currentSort?.field === field && this.currentSort?.direction === direction) {
      // Already active — clear
      this.currentSort = null;
    } else {
      this.currentSort = { field, direction };
    }
    this.syncUI();
    this.events.emit("sort:change", this.currentSort);
  }

  /**
   * Toggle trigger: cycles through asc → desc → off.
   * The button's data-sort-direction updates to reflect current state.
   */
  private handleToggleTrigger(trigger: HTMLElement, field: string): void {
    if (this.currentSort?.field !== field) {
      // Different field — start with asc
      this.currentSort = { field, direction: "asc" };
    } else if (this.currentSort.direction === "asc") {
      // Same field, was asc → switch to desc
      this.currentSort = { field, direction: "desc" };
    } else {
      // Was desc → clear sort
      this.currentSort = null;
    }

    // Update the trigger's direction attribute for CSS/visual feedback
    if (this.currentSort) {
      trigger.setAttribute(ATTR.direction, this.currentSort.direction);
    } else {
      trigger.removeAttribute(ATTR.direction);
    }

    this.syncUI();
    this.events.emit("sort:change", this.currentSort);
  }

  // ─── Sort selects ──────────────────────────────────────────

  private initSelects(): void {
    const selects = this.root.querySelectorAll<HTMLSelectElement>(SEL.sortSelect);
    this.selects = Array.from(selects);

    for (const select of this.selects) {
      // Check initial value
      if (select.value) {
        const parsed = parseSortValue(select.value);
        if (parsed) this.currentSort = parsed;
      }

      const handler = () => {
        const val = select.value;
        if (!val) {
          this.currentSort = null;
        } else {
          this.currentSort = parseSortValue(val);
        }
        this.syncUI();
        this.events.emit("sort:change", this.currentSort);
      };

      select.addEventListener("change", handler);
      this.cleanupFns.push(() => select.removeEventListener("change", handler));
    }
  }

  // ─── UI sync ──────────────────────────────────────────────

  /**
   * Sync all trigger elements to reflect current sort state.
   * Active trigger gets ACTIVE_CLASS + data-state="active".
   * Inactive triggers get cleaned up.
   */
  private syncUI(): void {
    // Update triggers
    for (const trigger of this.triggers) {
      const field = trigger.getAttribute(ATTR.field);
      if (!field) continue;

      const isToggle = trigger.hasAttribute(ATTR.toggle);
      let isActive = false;

      if (this.currentSort?.field === field) {
        if (isToggle) {
          isActive = true; // Toggle buttons are active regardless of direction
        } else {
          const dir = (trigger.getAttribute(ATTR.direction) as SortDirection) || "asc";
          isActive = this.currentSort.direction === dir;
        }
      }

      trigger.classList.toggle(ACTIVE_CLASS, isActive);
      if (isActive) {
        trigger.setAttribute("data-state", "active");
        trigger.setAttribute("aria-pressed", "true");
        if (this.currentSort) {
          trigger.setAttribute("data-current-direction", this.currentSort.direction);
        }
      } else {
        trigger.removeAttribute("data-state");
        trigger.setAttribute("aria-pressed", "false");
        trigger.removeAttribute("data-current-direction");
      }
    }

    // Update selects
    for (const select of this.selects) {
      if (!this.currentSort) {
        select.value = "";
        continue;
      }
      // Try to find matching option
      const target = `${this.currentSort.field}.${this.currentSort.direction}`;
      const option = select.querySelector<HTMLOptionElement>(`option[value="${target}"]`);
      if (option) {
        select.value = target;
      }
    }
  }
}

// ─── Helpers ────────────────────────────────────────────────────

/** Parse "field.direction" string into SortState */
function parseSortValue(value: string): SortState | null {
  if (!value) return null;
  const dotIdx = value.lastIndexOf(".");
  if (dotIdx <= 0) return { field: value, direction: "asc" };
  const field = value.substring(0, dotIdx);
  const dir = value.substring(dotIdx + 1);
  return {
    field,
    direction: dir === "desc" ? "desc" : "asc",
  };
}
