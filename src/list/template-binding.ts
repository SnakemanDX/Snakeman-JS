// list/template-binding.ts
// Shared template clone + data binding logic — single source of truth, used by
// the initial load, pagination, and reloads.
//
// Binding vocabulary (home supa-list.js semantics, preserved verbatim):
//   data-supa-text="field"                    — textContent (dot-paths OK)
//   data-supa-attr="href:url,src:image.url"   — attribute bindings (.url auto-extracted from JSONB objects)
//   data-supa-class="active:isFeatured,published:!isDraft" — class toggles, ! inverts
//   data-supa-format="date:mm.dd.yy"          — built-in formatters (utils/format.js)
//   data-supa-format-fn="<name>"              — custom formatter at SDX.formatters[name], called (value, row)
// Rendered nodes get data-supa-row-id so edit/realtime/delete modules can find rows.

import type { ListItem, ListItemField } from "../core/types.js";
import { formatValue } from "../utils/format.js";

// ─── Resolve nested field value ─────────────────────────────────

function resolveValue(row: Record<string, unknown>, field: string): unknown {
  if (field.includes(".")) {
    let current: unknown = row;
    for (const part of field.split(".")) {
      if (current == null) return null;
      current = (current as Record<string, unknown>)[part];
    }
    return current;
  }
  return row[field];
}

// ─── Template binding ───────────────────────────────────────────

/**
 * Find the template element inside a list container.
 */
export function findTemplate(listEl: HTMLElement): HTMLElement | null {
  return listEl.querySelector("[data-supa-template], [data-sdx-template]");
}

/**
 * Find where to append cloned items (template's parent or listEl)
 */
export function getAppendTarget(listEl: HTMLElement, template: HTMLElement): HTMLElement {
  const parent = template.parentElement;
  return parent && listEl.contains(parent) ? parent : listEl;
}

/**
 * Clone a template and bind row data to it.
 * Returns the cloned, bound element.
 */
export function bindRow(template: HTMLElement, row: Record<string, unknown>): HTMLElement {
  const clone = template.cloneNode(true) as HTMLElement;
  clone.removeAttribute("data-supa-template");
  clone.removeAttribute("data-sdx-template");
  // The in-DOM template is hidden (renderRows sets template.hidden); clones must not inherit that.
  clone.hidden = false;
  clone.style.removeProperty("display");
  if (!clone.style.length) clone.removeAttribute("style");
  clone.removeAttribute("aria-hidden");

  // Bindings may sit on the template ROOT itself (e.g. data-supa-class on the
  // card element) — querySelectorAll never matches the root, so include it.
  const selfAnd = (selector: string): HTMLElement[] => {
    const list = Array.from(clone.querySelectorAll<HTMLElement>(selector));
    if (clone.matches(selector)) list.unshift(clone);
    return list;
  };

  // Text bindings: data-supa-text="field_name" (+ format / format-fn)
  selfAnd("[data-supa-text]").forEach((el) => {
    const field = el.getAttribute("data-supa-text");
    if (!field) return;
    const value = resolveValue(row, field);
    if (value == null) return;

    const fmtFn = el.getAttribute("data-supa-format-fn");
    const fmt = el.getAttribute("data-supa-format");
    if (fmtFn) {
      const fn = (typeof window !== "undefined") &&
        (window.SDX || window.SupaBind)?.formatters?.[fmtFn];
      el.textContent = typeof fn === "function" ? String(fn(value, row)) : String(value);
    } else if (fmt) {
      el.textContent = formatValue(value, fmt);
    } else {
      el.textContent = String(value);
    }
  });

  // Attribute bindings: data-supa-attr="href:file_url,src:image.url"
  selfAnd("[data-supa-attr]").forEach((el) => {
    const mapping = el.getAttribute("data-supa-attr");
    if (!mapping) return;

    for (const pair of mapping.split(",")) {
      const [attr, field] = pair.split(":").map((s) => s.trim());
      if (!attr || !field) continue;

      let value = resolveValue(row, field);
      if (value == null) continue;

      // Auto-extract .url from JSONB objects like { url: "...", alt: "..." }
      if (typeof value === "object" && (value as Record<string, unknown>).url) {
        value = (value as Record<string, unknown>).url;
      }

      el.setAttribute(attr, String(value));
    }
  });

  // Class toggle bindings: data-supa-class="active:isFeatured,published:!isDraft"
  selfAnd("[data-supa-class]").forEach((el) => {
    const mapping = el.getAttribute("data-supa-class");
    if (!mapping) return;
    for (const pair of mapping.split(",")) {
      const [cls, rawField] = pair.split(":").map((s) => s.trim());
      if (!cls || !rawField) continue;
      const invert = rawField.startsWith("!");
      const field = invert ? rawField.slice(1) : rawField;
      const truthy = !!resolveValue(row, field);
      el.classList.toggle(cls, invert ? !truthy : truthy);
    }
  });

  // Stash the row id so other modules (edit, delete, realtime) can find it.
  if (row.id != null) clone.setAttribute("data-supa-row-id", String(row.id));

  return clone;
}

/**
 * Render rows into a list container using its template.
 * @param replace If true, clear existing rows first (for page navigation).
 *                If false, append to existing rows (for load-more).
 */
export function renderRows(
  listEl: HTMLElement,
  rows: Record<string, unknown>[],
  replace = false
): void {
  const template = findTemplate(listEl);
  if (!template) return;

  const appendTarget = getAppendTarget(listEl, template);

  // Hide the in-DOM template (no CSS dependency); bindRow un-hides clones.
  template.hidden = true;

  if (replace) {
    // Remove all non-template children
    Array.from(appendTarget.children).forEach((child) => {
      if (child !== template &&
          !child.hasAttribute("data-supa-template") &&
          !child.hasAttribute("data-sdx-template")) {
        child.remove();
      }
    });
  }

  for (const row of rows) {
    appendTarget.appendChild(bindRow(template, row));
  }
}

// ─── ListItem extraction from DOM ───────────────────────────────

/**
 * Create a ListItem from a rendered DOM element by extracting
 * all [data-filter-category] / [data-filter-value] fields.
 */
export function extractListItem(element: HTMLElement, rawData?: Record<string, unknown>): ListItem {
  const fields: Record<string, ListItemField> = {};

  // Extract from filter-category fields
  element.querySelectorAll<HTMLElement>("[data-filter-category]").forEach((fieldEl) => {
    const category = fieldEl.getAttribute("data-filter-category");
    if (!category) return;
    const value = fieldEl.getAttribute("data-filter-value") || fieldEl.textContent?.trim() || "";
    fields[category] = { value, type: inferFieldType(value) };
  });

  // Also extract from supa-text fields (for search + sort)
  element.querySelectorAll<HTMLElement>("[data-supa-text]").forEach((fieldEl) => {
    const fieldName = fieldEl.getAttribute("data-supa-text");
    if (!fieldName || fields[fieldName]) return; // Don't overwrite filter-category fields
    const value = fieldEl.textContent?.trim() || "";
    fields[fieldName] = { value, type: inferFieldType(value) };
  });

  return {
    id: (typeof crypto !== "undefined" && crypto.randomUUID)
      ? crypto.randomUUID()
      : `item-${Math.random().toString(36).slice(2)}`,
    element,
    fields,
    rawData,
  };
}

function inferFieldType(value: string): "text" | "number" | "date" {
  if (!value) return "text";
  if (!isNaN(Number(value))) return "number";
  const date = new Date(value);
  if (!isNaN(date.getTime()) && value.length > 4) return "date";
  return "text";
}
