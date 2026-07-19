// src/list/filter/elements.ts
// Filter DOM element handlers — checkboxes, buttons, selects, search, tags, suggestions
// Reads filter UI from the DOM, updates FilterState on interaction
// Supports scoping to a root container (for multiple lists on one page)

import type { FilterState, FilterGroup, FilterCondition, FilterMatch, ListItem } from "../../core/types.js";
import { Emitter } from "../../core/state.js";
import { debounce } from "../../utils/debounce.js";

// ─── Configuration (attribute selectors) ────────────────────────

const SEL = {
  filterItem: "[data-filter-item]",
  filterButton: "[data-filter-button]",
  filterCheckbox: "[data-filter-checkbox]",
  filterLabel: "[data-filter-label]",
  filterParent: "[data-filter-option]",
  filterGroup: "[data-filter-group]",
  filterSelect: "select[data-filter-select]",
  selectAll: "[data-select-all]",
  clearAll: "[data-clear-all]",
  clearCategory: "[data-clear-category]",
  searchInput: "[data-search-input]",
  searchButton: "[data-search-button]",
  searchClear: "[data-search-clear]",
  searchWrapper: "[data-search-wrapper]",
  noResults: "[data-no-results]",
  totalResults: "[data-total-results]",
  visibleResults: "[data-visible-results]",
  tagTemplate: "[data-tag-template]",
  tagContainer: "[data-tag-container]",
  tagText: "[data-tag-text]",
  tagRemove: "[data-tag-remove]",
  scrollAnchor: "[data-scroll-anchor]",
  suggestionsWrapper: "[data-suggestions-wrapper]",
  suggestionItem: "[data-suggestion-item]",
} as const;

const ATTR = {
  filterValue: "data-filter-value",
  filterCategory: "data-filter-category",
} as const;

// ─── Events emitted by the filter elements system ───────────────

export interface FilterElementEvents {
  "filter:change": FilterState;
  "search:change": string;
  "clear:all": void;
  "clear:category": string;
}

// ─── Internal group tracking ────────────────────────────────────

interface GroupInfo {
  category: string;
  elements: Set<HTMLElement>;
  activeValues: Set<string>;
  selectAll: HTMLInputElement | null;
}

// ─── Suggestion types ───────────────────────────────────────────

interface SuggestionMatch {
  displayText: string;
  matchedCategory: string;
  matchedText: string;
}

// ─── FilterElements class ───────────────────────────────────────

/**
 * Manages filter UI elements in the DOM.
 * Scans for checkboxes, buttons, selects, search, tags, and suggestions.
 * Emits events when the user interacts with filters.
 *
 * Scoping: Pass a root element to the constructor to limit queries
 * to a specific container. Useful for multiple lists on one page.
 * If no root is provided, queries the entire document.
 */
export class FilterElements {
  public events = new Emitter<FilterElementEvents>();
  private root: ParentNode;
  private groups = new Map<string, GroupInfo>();
  private searchInput: HTMLInputElement | null;
  private cleanupFns: (() => void)[] = [];

  // Tag state
  private tagTemplate: HTMLElement | null = null;
  private tagContainer: HTMLElement | null = null;
  private tagElements = new Map<string, HTMLElement>();

  // Suggestions state
  private suggestionsWrapper: HTMLElement | null = null;
  private suggestionsVisible = false;
  private recentSearches: string[] = [];
  private itemsRef: ListItem[] = []; // reference to current items for suggestions
  private suggestionsConfig = {
    maxSuggestions: 5,
    maxRecentSearches: 5,
    minCharsForSuggestions: 2,
    localStorageKey: "recentSearches",
    primaryDisplayCategory: "title",
    showCategoryType: true,
    categoryLabels: {} as Record<string, string>,
  };

  constructor(root?: Element | null) {
    this.root = root || document;
    this.searchInput = this.q<HTMLInputElement>(SEL.searchInput);
    this.tagTemplate = this.q<HTMLElement>(SEL.tagTemplate);
    this.tagContainer = this.q<HTMLElement>(SEL.tagContainer);
    this.suggestionsWrapper = this.q<HTMLElement>(SEL.suggestionsWrapper);
  }

  /** Scoped querySelector helper */
  private q<T extends Element>(selector: string): T | null {
    return this.root.querySelector<T>(selector);
  }

  /** Scoped querySelectorAll helper */
  private qa<T extends Element>(selector: string): T[] {
    return Array.from(this.root.querySelectorAll<T>(selector));
  }

  /**
   * Initialize all filter elements from the DOM.
   * Returns the initial FilterState based on pre-selected values.
   */
  init(): FilterState {
    this.initCheckboxes();
    this.initButtons();
    this.initSelects();
    this.initSelectAlls();
    this.initClearButtons();
    this.initSearch();
    this.initSuggestions();

    // Hide tag template
    if (this.tagTemplate) {
      this.tagTemplate.style.display = "none";
    }

    return this.buildFilterState();
  }

  /** Update the items reference (for suggestions) */
  setItems(items: ListItem[]): void {
    this.itemsRef = items;
  }

  /** Configure suggestions (called from list orchestrator if needed) */
  configureSuggestions(config: Partial<typeof this.suggestionsConfig>): void {
    Object.assign(this.suggestionsConfig, config);
  }

  /** Get current search term */
  getSearchTerm(): string {
    return this.searchInput?.value.trim() || "";
  }

  /** Set search term programmatically */
  setSearchTerm(value: string): void {
    if (this.searchInput) {
      this.searchInput.value = value;
      this.updateSearchWrapper();
    }
  }

  /** Clear all filters and search */
  clearAll(): void {
    this.groups.forEach((group) => {
      group.activeValues.clear();
      group.elements.forEach((el) => this.deactivateElement(el));
      if (group.selectAll) {
        group.selectAll.checked = false;
        group.selectAll.indeterminate = false;
      }
      this.updateGroupState(group.category);
    });

    // Reset selects
    this.qa<HTMLSelectElement>(SEL.filterSelect).forEach((select) => {
      if (select.options[0]) select.value = select.options[0].value;
    });

    if (this.searchInput) {
      this.searchInput.value = "";
      this.updateSearchWrapper();
    }

    this.clearAllTags();
    this.events.emit("clear:all", undefined as never);
    this.events.emit("filter:change", this.buildFilterState());
    this.events.emit("search:change", "");
  }

  /** Clear filters for a specific category */
  clearCategory(category: string): void {
    const group = this.groups.get(category);
    if (!group) return;

    group.activeValues.clear();
    group.elements.forEach((el) => this.deactivateElement(el));

    if (group.selectAll) {
      group.selectAll.checked = false;
      group.selectAll.indeterminate = false;
    }

    this.updateGroupState(category);
    this.clearCategoryTags(category);
    this.events.emit("clear:category", category);
    this.events.emit("filter:change", this.buildFilterState());
  }

  /** Programmatically activate a filter value */
  activateFilter(category: string, value: string): void {
    const group = this.getGroup(category);

    // Match case-insensitively — URL restore hands us slugified (lowercased)
    // values, but the UI elements carry canonical casing ("Vintage"). Adopt
    // the element's canonical value so the checkbox, tag, and facet-exemption
    // all line up.
    let canonical = value;
    for (const el of group.elements) {
      const elValue = this.getElementValue(el);
      if (elValue.toLowerCase() === value.toLowerCase()) {
        canonical = elValue;
        this.activateElement(el);
        break;
      }
    }

    group.activeValues.add(canonical);
    this.createTag(canonical, category);
    this.updateGroupState(category);
    // Don't emit here — caller handles that
  }

  /** Build FilterState from current DOM state */
  buildFilterState(): FilterState {
    const groups: FilterGroup[] = [];

    this.groups.forEach((groupInfo, category) => {
      if (groupInfo.activeValues.size === 0) return;

      const conditions: FilterCondition[] = [{
        id: category,
        fieldKey: category,
        op: "equal",
        value: Array.from(groupInfo.activeValues),
        filterMatch: "or" as FilterMatch,
        fieldMatch: "or" as FilterMatch,
        interacted: true,
      }];

      groups.push({
        id: category,
        conditionsMatch: "and",
        conditions,
      });
    });

    return { groupsMatch: "and", groups };
  }

  /** Update display elements (counts, no-results) */
  updateDisplay(visibleCount: number, totalCount: number): void {
    this.qa<HTMLElement>(SEL.totalResults).forEach((el) => {
      el.textContent = String(totalCount);
    });
    this.qa<HTMLElement>(SEL.visibleResults).forEach((el) => {
      el.textContent = String(visibleCount);
    });

    const noResults = this.q<HTMLElement>(SEL.noResults);
    if (noResults) {
      noResults.style.display = totalCount > 0 && visibleCount === 0 ? "block" : "none";
    }

    // Show/hide clear-all buttons
    const hasActive = Array.from(this.groups.values()).some((g) => g.activeValues.size > 0);
    const hasSearch = !!this.searchInput?.value;
    this.qa<HTMLElement>(SEL.clearAll).forEach((btn) => {
      btn.style.display = hasActive || hasSearch ? "" : "none";
    });
  }

  /** All known filter categories (from registered UI elements). */
  getCategories(): string[] {
    return Array.from(this.groups.keys());
  }

  /**
   * Facet counts (SCOPE.md Lane D): render per-option match counts and flag
   * zero-result options. `counts` maps category → (lowercased value → count),
   * computed by the orchestrator against every OTHER category's filters.
   *
   * Markup hooks:
   *   <span data-filter-count></span>   inside an option — receives the number
   *   .is-zero-results                  toggled on the option wrapper
   *   data-filter-zero="disable|hide"   on any ancestor — opt-in behavior for
   *                                     zero-count options (active ones exempt)
   */
  updateFacetCounts(counts: Map<string, Map<string, number>>): void {
    this.groups.forEach((group, category) => {
      const perValue = counts.get(category);
      group.elements.forEach((el) => {
        const value = this.getElementValue(el);
        const count = perValue?.get(value.toLowerCase()) ?? 0;
        const wrap = el.closest<HTMLElement>(SEL.filterParent) || el;

        const countEl = wrap.querySelector<HTMLElement>("[data-filter-count]");
        if (countEl) countEl.textContent = String(count);
        wrap.classList.toggle("is-zero-results", count === 0);

        const zeroMode = wrap.closest("[data-filter-zero]")?.getAttribute("data-filter-zero");
        if (!zeroMode) return;

        const isActive = group.activeValues.has(value);
        const zero = count === 0 && !isActive;
        if (zeroMode === "disable") {
          if (el instanceof HTMLInputElement || el instanceof HTMLButtonElement) el.disabled = zero;
          wrap.classList.toggle("is-disabled", zero);
        } else if (zeroMode === "hide") {
          wrap.hidden = zero;
        }
      });
    });
  }

  /** Clean up all event listeners */
  destroy(): void {
    this.cleanupFns.forEach((fn) => fn());
    this.cleanupFns = [];
    this.events.removeAll();
  }

  // ═══════════════════════════════════════════════════════════════
  //  PRIVATE METHODS
  // ═══════════════════════════════════════════════════════════════

  private getGroup(category: string): GroupInfo {
    if (!this.groups.has(category)) {
      this.groups.set(category, {
        category,
        elements: new Set(),
        activeValues: new Set(),
        selectAll: null,
      });
    }
    return this.groups.get(category)!;
  }

  private getElementValue(el: HTMLElement): string {
    if (el.tagName === "INPUT") {
      const parent = el.closest(SEL.filterParent);
      const label = parent?.querySelector<HTMLElement>(SEL.filterLabel);
      return label?.getAttribute(ATTR.filterValue) || label?.textContent?.trim() || "";
    }
    return el.getAttribute(ATTR.filterValue) || el.textContent?.trim() || "";
  }

  private getElementCategory(el: HTMLElement): string | null {
    // For buttons: category is on the button itself
    const directCat = el.getAttribute(ATTR.filterCategory);
    if (directCat) return directCat;
    // For checkboxes: category is on the label
    const parent = el.closest(SEL.filterParent);
    const label = parent?.querySelector<HTMLElement>(SEL.filterLabel);
    return label?.getAttribute(ATTR.filterCategory) || null;
  }

  private activateElement(el: HTMLElement): void {
    const parent = el.closest<HTMLElement>(SEL.filterParent);
    if (parent) {
      parent.setAttribute("data-state", "active");
      parent.classList.add("is-active-filter");
    }
    if (el.tagName === "INPUT") (el as HTMLInputElement).checked = true;
    if (el.tagName === "BUTTON") el.setAttribute("aria-pressed", "true");
  }

  private deactivateElement(el: HTMLElement): void {
    const parent = el.closest<HTMLElement>(SEL.filterParent);
    if (parent) {
      parent.removeAttribute("data-state");
      parent.classList.remove("is-active-filter");
    }
    if (el.tagName === "INPUT") (el as HTMLInputElement).checked = false;
    if (el.tagName === "BUTTON") el.setAttribute("aria-pressed", "false");
  }

  private handleToggle(el: HTMLElement, category: string, value: string, active: boolean): void {
    const group = this.getGroup(category);

    if (active) {
      group.activeValues.add(value);
      this.activateElement(el);
      this.createTag(value, category);
    } else {
      group.activeValues.delete(value);
      this.deactivateElement(el);
      this.removeTag(value, category);
    }

    this.updateGroupState(category);
    this.events.emit("filter:change", this.buildFilterState());
  }

  private updateGroupState(category: string): void {
    const group = this.groups.get(category);
    if (!group) return;

    const groupEl = this.q<HTMLElement>(`${SEL.filterGroup}[data-filter-group="${category}"]`);
    const groupParent = groupEl?.closest<HTMLElement>(".filter-group");
    if (groupParent) {
      if (group.activeValues.size > 0) {
        groupParent.setAttribute("data-state", "has-active");
        groupParent.classList.add("has-active-filter");
      } else {
        groupParent.removeAttribute("data-state");
        groupParent.classList.remove("has-active-filter");
      }
    }

    if (group.selectAll) {
      const total = group.elements.size;
      const active = group.activeValues.size;
      group.selectAll.checked = active > 0;
      group.selectAll.indeterminate = active > 0 && active < total;
    }
  }

  // ─── Init methods ─────────────────────────────────────────────

  private initCheckboxes(): void {
    this.qa<HTMLInputElement>(SEL.filterCheckbox).forEach((checkbox) => {
      const parent = checkbox.closest<HTMLElement>(SEL.filterParent);
      const label = parent?.querySelector<HTMLElement>(SEL.filterLabel);
      if (!label) return;

      const category = label.getAttribute(ATTR.filterCategory);
      if (!category) return;

      const value = label.getAttribute(ATTR.filterValue) || label.textContent?.trim() || "";
      const group = this.getGroup(category);
      group.elements.add(checkbox);

      if (checkbox.checked) {
        group.activeValues.add(value);
        this.activateElement(checkbox);
        this.createTag(value, category);
      }

      const handler = () => this.handleToggle(checkbox, category, value, checkbox.checked);
      checkbox.addEventListener("change", handler);
      this.cleanupFns.push(() => checkbox.removeEventListener("change", handler));
    });
  }

  private initButtons(): void {
    this.qa<HTMLElement>(SEL.filterButton).forEach((button) => {
      const category = button.getAttribute(ATTR.filterCategory);
      if (!category) return;

      const value = button.getAttribute(ATTR.filterValue) || button.textContent?.trim() || "";
      const group = this.getGroup(category);
      group.elements.add(button);

      // Check initial active state
      const parent = button.closest<HTMLElement>(SEL.filterParent);
      if (parent?.hasAttribute("data-state")) {
        group.activeValues.add(value);
        this.createTag(value, category);
      }

      const handler = (e: Event) => {
        e.preventDefault();
        const isActive = button.closest<HTMLElement>(SEL.filterParent)?.hasAttribute("data-state") ?? false;
        this.handleToggle(button, category, value, !isActive);
      };
      button.addEventListener("click", handler);
      this.cleanupFns.push(() => button.removeEventListener("click", handler));
    });
  }

  private initSelects(): void {
    this.qa<HTMLSelectElement>(SEL.filterSelect).forEach((select) => {
      const category = select.getAttribute(ATTR.filterCategory);
      if (!category) return;

      const group = this.getGroup(category);

      const handler = () => {
        group.activeValues.clear();
        this.clearCategoryTags(category);
        const value = select.value;
        if (value && value !== "all") {
          group.activeValues.add(value);
          this.createTag(value, category);
        }
        this.updateGroupState(category);
        this.events.emit("filter:change", this.buildFilterState());
      };

      select.addEventListener("change", handler);
      this.cleanupFns.push(() => select.removeEventListener("change", handler));
    });
  }

  private initSelectAlls(): void {
    this.qa<HTMLInputElement>(SEL.selectAll).forEach((selectAll) => {
      const category = selectAll.getAttribute("data-select-all");
      if (!category) return;

      const group = this.getGroup(category);
      group.selectAll = selectAll;

      const handler = () => {
        const checked = selectAll.checked;
        group.elements.forEach((el) => {
          const value = this.getElementValue(el);
          if (value) this.handleToggle(el, category, value, checked);
        });
      };

      selectAll.addEventListener("change", handler);
      this.cleanupFns.push(() => selectAll.removeEventListener("change", handler));
    });
  }

  private initClearButtons(): void {
    this.qa<HTMLElement>(SEL.clearAll).forEach((btn) => {
      const handler = (e: Event) => { e.preventDefault(); this.clearAll(); };
      btn.addEventListener("click", handler);
      this.cleanupFns.push(() => btn.removeEventListener("click", handler));
    });

    this.qa<HTMLElement>(SEL.clearCategory).forEach((btn) => {
      const category = btn.getAttribute(ATTR.filterCategory);
      if (!category) return;
      const handler = (e: Event) => { e.preventDefault(); this.clearCategory(category); };
      btn.addEventListener("click", handler);
      this.cleanupFns.push(() => btn.removeEventListener("click", handler));
    });
  }

  private initSearch(): void {
    if (!this.searchInput) return;

    this.updateSearchWrapper();

    const inputHandler = () => {
      this.updateSearchWrapper();
      this.updateSuggestions();
      this.events.emit("search:change", this.searchInput!.value.trim());
    };
    this.searchInput.addEventListener("input", inputHandler);
    this.cleanupFns.push(() => this.searchInput?.removeEventListener("input", inputHandler));

    // Search button (manual search)
    const searchBtn = this.q<HTMLElement>(SEL.searchButton);
    if (searchBtn) {
      const handler = (e: Event) => {
        e.preventDefault();
        this.hideSuggestions();
        this.saveRecentSearch(this.searchInput!.value.trim());
        this.events.emit("search:change", this.searchInput!.value.trim());
      };
      searchBtn.addEventListener("click", handler);
      this.cleanupFns.push(() => searchBtn.removeEventListener("click", handler));
    }

    // Enter key
    const keyHandler = (e: KeyboardEvent) => {
      if (e.key === "Enter") {
        e.preventDefault();
        this.hideSuggestions();
        this.saveRecentSearch(this.searchInput!.value.trim());
        this.events.emit("search:change", this.searchInput!.value.trim());
      }
      // Keyboard navigation for suggestions
      this.handleSuggestionsKeyboard(e);
    };
    this.searchInput.addEventListener("keydown", keyHandler);
    this.cleanupFns.push(() => this.searchInput?.removeEventListener("keydown", keyHandler));

    // Focus: show suggestions
    const focusHandler = () => this.updateSuggestions();
    this.searchInput.addEventListener("focus", focusHandler);
    this.cleanupFns.push(() => this.searchInput?.removeEventListener("focus", focusHandler));

    // Clear button
    const clearBtn = this.q<HTMLElement>(SEL.searchClear);
    if (clearBtn) {
      const handler = (e: Event) => {
        e.preventDefault();
        this.searchInput!.value = "";
        this.updateSearchWrapper();
        this.hideSuggestions();
        this.events.emit("search:change", "");
      };
      clearBtn.addEventListener("click", handler);
      this.cleanupFns.push(() => clearBtn.removeEventListener("click", handler));
    }
  }

  private updateSearchWrapper(): void {
    const wrapper = this.q<HTMLElement>(SEL.searchWrapper);
    if (!wrapper || !this.searchInput) return;
    const hasValue = this.searchInput.value.length > 0;
    if (hasValue) {
      wrapper.setAttribute("data-state", "has-value");
      wrapper.classList.add("has-value");
    } else {
      wrapper.removeAttribute("data-state");
      wrapper.classList.remove("has-value");
    }
  }

  // ═══════════════════════════════════════════════════════════════
  //  TAGS UI
  // ═══════════════════════════════════════════════════════════════

  private createTag(value: string, category: string): void {
    if (!this.tagTemplate || !this.tagContainer) return;
    const key = `${category}-${value}`;
    if (this.tagElements.has(key)) return; // Already exists

    const tag = this.tagTemplate.cloneNode(true) as HTMLElement;
    tag.style.display = "flex";
    tag.removeAttribute("data-tag-template");
    tag.setAttribute("data-tag", "");
    tag.setAttribute("data-tag-category", category);
    tag.setAttribute("data-tag-value", value);

    const tagText = tag.querySelector<HTMLElement>(SEL.tagText);
    if (tagText) tagText.textContent = value;

    const tagRemove = tag.querySelector<HTMLElement>(SEL.tagRemove);
    if (tagRemove) {
      const handler = () => this.removeFilter(value, category);
      tagRemove.addEventListener("click", handler);
      this.cleanupFns.push(() => tagRemove.removeEventListener("click", handler));
    }

    this.tagContainer.appendChild(tag);
    this.tagElements.set(key, tag);
  }

  private removeTag(value: string, category: string): void {
    const key = `${category}-${value}`;
    const tag = this.tagElements.get(key);
    if (tag) {
      tag.remove();
      this.tagElements.delete(key);
    }
  }

  /** Remove a filter by clicking a tag's remove button */
  private removeFilter(value: string, category: string): void {
    const group = this.groups.get(category);
    if (!group) return;

    // Find and deactivate the matching DOM element
    for (const el of group.elements) {
      const elValue = this.getElementValue(el);
      if (elValue === value) {
        if (el.tagName === "INPUT") (el as HTMLInputElement).checked = false;
        this.handleToggle(el, category, value, false);
        return;
      }
    }

    // Fallback: just remove from state directly (e.g., select-based filters)
    group.activeValues.delete(value);
    this.removeTag(value, category);
    this.updateGroupState(category);
    this.events.emit("filter:change", this.buildFilterState());
  }

  private clearAllTags(): void {
    if (this.tagContainer) {
      this.tagContainer.querySelectorAll("[data-tag]").forEach((tag) => tag.remove());
    }
    this.tagElements.clear();
  }

  private clearCategoryTags(category: string): void {
    this.tagElements.forEach((tag, key) => {
      if (key.startsWith(`${category}-`)) {
        tag.remove();
        this.tagElements.delete(key);
      }
    });
  }

  // ═══════════════════════════════════════════════════════════════
  //  SUGGESTIONS / AUTOCOMPLETE
  // ═══════════════════════════════════════════════════════════════

  private initSuggestions(): void {
    if (!this.suggestionsWrapper || !this.searchInput) return;

    // Load recent searches from localStorage
    this.loadRecentSearches();

    // Click handler for suggestion items
    const clickHandler = (e: Event) => {
      const item = (e.target as HTMLElement).closest<HTMLElement>(SEL.suggestionItem);
      if (!item) return;
      const value = item.getAttribute("data-value");
      if (value && this.searchInput) {
        this.searchInput.value = value;
        this.hideSuggestions();
        this.saveRecentSearch(value);
        this.events.emit("search:change", value);
      }
    };
    this.suggestionsWrapper.addEventListener("click", clickHandler);
    this.cleanupFns.push(() => this.suggestionsWrapper?.removeEventListener("click", clickHandler));

    // Close suggestions on outside click
    const outsideClickHandler = (e: Event) => {
      if (
        this.suggestionsWrapper &&
        this.searchInput &&
        !this.searchInput.contains(e.target as Node) &&
        !this.suggestionsWrapper.contains(e.target as Node)
      ) {
        this.hideSuggestions();
      }
    };
    document.addEventListener("click", outsideClickHandler);
    this.cleanupFns.push(() => document.removeEventListener("click", outsideClickHandler));
  }

  private loadRecentSearches(): void {
    try {
      const stored = localStorage.getItem(this.suggestionsConfig.localStorageKey);
      this.recentSearches = stored ? JSON.parse(stored) : [];
    } catch {
      this.recentSearches = [];
    }
  }

  private saveRecentSearch(term: string): void {
    if (!term) return;
    this.recentSearches = [
      term,
      ...this.recentSearches.filter((t) => t !== term),
    ].slice(0, this.suggestionsConfig.maxRecentSearches);

    try {
      localStorage.setItem(
        this.suggestionsConfig.localStorageKey,
        JSON.stringify(this.recentSearches)
      );
    } catch {
      // localStorage may be unavailable
    }
  }

  private updateSuggestions(): void {
    if (!this.suggestionsWrapper || !this.searchInput) return;

    const value = this.searchInput.value.trim();
    const cfg = this.suggestionsConfig;

    // Show recent searches when input is empty, suggestions when typing
    if (value.length === 0 || value.length >= cfg.minCharsForSuggestions) {
      this.suggestionsWrapper.innerHTML = this.buildSuggestionsHTML(value);
      this.showSuggestions();
    } else {
      this.hideSuggestions();
    }
  }

  private buildSuggestionsHTML(input: string): string {
    const cfg = this.suggestionsConfig;
    let html = "";

    // Recent searches (when input is short)
    if (this.recentSearches.length > 0 && input.length < cfg.minCharsForSuggestions) {
      html += `<div data-recent-searches-label class="recent-searches-label">Recent Searches</div>`;
      html += this.recentSearches
        .map(
          (term) =>
            `<div data-suggestion-item="recent" data-value="${escapeAttr(term)}" class="search-suggestion-item">
              <svg class="recent-icon" width="14" height="14" viewBox="0 0 24 24">
                <path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10 10-4.5 10-10S17.5 2 12 2zm0 18c-4.4 0-8-3.6-8-8s3.6-8 8-8 8 3.6 8 8-3.6 8-8 8zm.5-13H11v6l5.2 3.2.8-1.3-4.5-2.7V7z"/>
              </svg>
              ${escapeHtml(term)}
            </div>`
        )
        .join("");
    }

    // Matching suggestions (when input is long enough)
    if (input.length >= cfg.minCharsForSuggestions) {
      const matches = this.getMatchingSuggestions(input);
      if (matches.length > 0) {
        if (html) html += '<div class="suggestions-divider"></div>';
        html += `<div data-suggestions-label class="suggestions-label">Suggestions</div>`;
        html += matches
          .map((match) => {
            const categoryLabel = cfg.showCategoryType
              ? cfg.categoryLabels[match.matchedCategory] || match.matchedCategory
              : null;
            const categoryHtml = categoryLabel
              ? `<span class="suggestion-category">${escapeHtml(categoryLabel)}: ${escapeHtml(match.matchedText)}</span>`
              : "";
            return `<div data-suggestion-item data-value="${escapeAttr(match.matchedText)}" class="search-suggestion-item">
              <svg class="search-icon" width="14" height="14" viewBox="0 0 24 24">
                <path d="M15.5 14h-.8l-.3-.3c1-1.1 1.6-2.6 1.6-4.2C16 5.9 13.1 3 9.5 3S3 5.9 3 9.5 5.9 16 9.5 16c1.6 0 3.1-.6 4.2-1.6l.3.3v.8l5 5 1.5-1.5-5-5zm-6 0C7 14 5 12 5 9.5S7 5 9.5 5 14 7 14 9.5 12 14 9.5 14z"/>
              </svg>
              ${this.highlightMatch(match.displayText, input)} ${categoryHtml}
            </div>`;
          })
          .join("");
      }
    }

    return html;
  }

  private getMatchingSuggestions(input: string): SuggestionMatch[] {
    const inputLower = input.toLowerCase();
    const matchingItems = new Map<HTMLElement, SuggestionMatch>();
    const cfg = this.suggestionsConfig;

    for (const item of this.itemsRef) {
      for (const [category, field] of Object.entries(item.fields)) {
        if (field.value.toLowerCase().includes(inputLower)) {
          if (!matchingItems.has(item.element)) {
            // Get primary display text
            const primaryField = item.fields[cfg.primaryDisplayCategory];
            const displayText = primaryField?.value || field.value;
            matchingItems.set(item.element, {
              displayText,
              matchedCategory: category,
              matchedText: field.value,
            });
          }
          break; // One match per item is enough
        }
      }
      if (matchingItems.size >= cfg.maxSuggestions) break;
    }

    return Array.from(matchingItems.values());
  }

  private highlightMatch(text: string, input: string): string {
    const index = text.toLowerCase().indexOf(input.toLowerCase());
    if (index === -1) return escapeHtml(text);
    return (
      escapeHtml(text.slice(0, index)) +
      "<strong>" +
      escapeHtml(text.slice(index, index + input.length)) +
      "</strong>" +
      escapeHtml(text.slice(index + input.length))
    );
  }

  private showSuggestions(): void {
    if (!this.suggestionsWrapper) return;
    this.suggestionsWrapper.style.display = "block";
    this.suggestionsVisible = true;
  }

  private hideSuggestions(): void {
    if (!this.suggestionsWrapper) return;
    this.suggestionsWrapper.style.display = "none";
    this.suggestionsVisible = false;
  }

  private handleSuggestionsKeyboard(e: KeyboardEvent): void {
    if (!this.suggestionsVisible || !this.suggestionsWrapper) return;

    const items = this.suggestionsWrapper.querySelectorAll<HTMLElement>(SEL.suggestionItem);
    const current = this.suggestionsWrapper.querySelector<HTMLElement>(
      '[data-suggestion-item][data-state="active"]'
    );
    const currentIndex = current ? Array.from(items).indexOf(current) : -1;

    switch (e.key) {
      case "ArrowDown": {
        e.preventDefault();
        const nextIndex = currentIndex + 1 < items.length ? currentIndex + 1 : 0;
        if (current) {
          current.removeAttribute("data-state");
          current.classList.remove("is-active");
        }
        items[nextIndex].setAttribute("data-state", "active");
        items[nextIndex].classList.add("is-active");
        break;
      }
      case "ArrowUp": {
        e.preventDefault();
        const prevIndex = currentIndex - 1 >= 0 ? currentIndex - 1 : items.length - 1;
        if (current) {
          current.removeAttribute("data-state");
          current.classList.remove("is-active");
        }
        items[prevIndex].setAttribute("data-state", "active");
        items[prevIndex].classList.add("is-active");
        break;
      }
      case "Enter": {
        if (current) {
          e.preventDefault();
          const value = current.getAttribute("data-value");
          if (value && this.searchInput) {
            this.searchInput.value = value;
            this.hideSuggestions();
            this.saveRecentSearch(value);
            this.events.emit("search:change", value);
          }
        }
        break;
      }
      case "Escape": {
        e.preventDefault();
        this.hideSuggestions();
        break;
      }
    }
  }
}

// ─── HTML escaping helpers ──────────────────────────────────────

function escapeHtml(text: string): string {
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML;
}

function escapeAttr(text: string): string {
  return text.replace(/"/g, "&quot;").replace(/'/g, "&#39;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
