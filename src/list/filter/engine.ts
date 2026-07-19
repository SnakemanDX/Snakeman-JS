// src/list/filter/engine.ts
// Pure filter logic — operates on ListItem[] and FilterState
// No DOM dependencies; could run in a Web Worker in the future

import type { ListItem, FilterState, FilterGroup, FilterCondition, FilterOperator, FilterMatch } from "../../core/types.js";

/**
 * Filter items based on the current filter state.
 * Returns a new array containing only matching items.
 */
export function filterItems(items: ListItem[], state: FilterState): ListItem[] {
  // Strip empty/invalid groups
  const validGroups = state.groups
    .map((g) => ({
      ...g,
      conditions: g.conditions.filter((c) => isValidCondition(c)),
    }))
    .filter((g) => g.conditions.length > 0);

  if (validGroups.length === 0) return items;

  return items.filter((item) => matchesGroups(item, validGroups, state.groupsMatch));
}

function isValidCondition(c: FilterCondition): boolean {
  if (!c.fieldKey || !c.op) return false;
  // "empty" / "not-empty" operators don't need a value
  if (c.op === "empty" || c.op === "not-empty") return true;
  // Otherwise need a non-empty value
  if (Array.isArray(c.value)) return c.value.length > 0;
  return c.value !== "";
}

// ─── Group / Condition matching ─────────────────────────────────

function matchesGroups(item: ListItem, groups: FilterGroup[], groupsMatch: FilterMatch): boolean {
  if (groupsMatch === "or") {
    return groups.some((g) => matchesGroup(item, g));
  }
  return groups.every((g) => matchesGroup(item, g));
}

function matchesGroup(item: ListItem, group: FilterGroup): boolean {
  if (group.conditionsMatch === "or") {
    return group.conditions.some((c) => matchesCondition(item, c));
  }
  return group.conditions.every((c) => matchesCondition(item, c));
}

function matchesCondition(item: ListItem, condition: FilterCondition): boolean {
  // Resolve which fields to check
  const fieldKeys = resolveFieldKeys(item, condition.fieldKey);
  if (fieldKeys.length === 0) {
    // No matching fields on this item
    return condition.op === "empty" || condition.op === "not-empty"
      ? condition.op === "empty"
      : false;
  }

  // Get field values
  const fieldValues = fieldKeys
    .map((key) => item.fields[key]?.value ?? "")
    .filter((v) => v !== "" || condition.op === "empty" || condition.op === "not-empty");

  // Get filter values
  const filterValues = Array.isArray(condition.value)
    ? condition.value
    : [condition.value];

  // Handle empty/not-empty
  if (condition.op === "empty") {
    return fieldValues.every((v) => v === "");
  }
  if (condition.op === "not-empty") {
    return fieldValues.some((v) => v !== "");
  }

  // Evaluate: do any/all filter values match any/all field values?
  const fieldMatchFn = condition.fieldMatch === "and" ? "every" : "some";
  const filterMatchFn = condition.filterMatch === "and" ? "every" : "some";

  return filterValues[filterMatchFn]((filterVal) =>
    fieldValues[fieldMatchFn]((fieldVal) =>
      compare(fieldVal, filterVal, condition.op)
    )
  );
}

function resolveFieldKeys(item: ListItem, fieldKey: string): string[] {
  if (fieldKey === "*") return Object.keys(item.fields);
  if (fieldKey.includes(",")) {
    return fieldKey.split(",").map((k) => k.trim()).filter((k) => k in item.fields);
  }
  return fieldKey in item.fields ? [fieldKey] : [];
}

// ─── Comparison ─────────────────────────────────────────────────

function compare(fieldValue: string, filterValue: string, op: FilterOperator): boolean {
  const fv = fieldValue.toLowerCase();
  const cv = filterValue.toLowerCase();

  switch (op) {
    case "equal":
      return fv === cv;
    case "not-equal":
      return fv !== cv;
    case "contain":
      return fv.includes(cv);
    case "not-contain":
      return !fv.includes(cv);
    case "start":
      return fv.startsWith(cv);
    case "end":
      return fv.endsWith(cv);
    case "greater":
      return numericCompare(fieldValue, filterValue) > 0;
    case "less":
      return numericCompare(fieldValue, filterValue) < 0;
    case "greater-equal":
      return numericCompare(fieldValue, filterValue) >= 0;
    case "less-equal":
      return numericCompare(fieldValue, filterValue) <= 0;
    default:
      return fv === cv;
  }
}

function numericCompare(a: string, b: string): number {
  // Try numeric first
  const numA = parseFloat(a);
  const numB = parseFloat(b);
  if (!isNaN(numA) && !isNaN(numB)) return numA - numB;

  // Try date
  const dateA = new Date(a).getTime();
  const dateB = new Date(b).getTime();
  if (!isNaN(dateA) && !isNaN(dateB)) return dateA - dateB;

  // Fallback to string compare
  return a.localeCompare(b);
}

// ─── Text search ────────────────────────────────────────────────

/**
 * Filter items by a text search term across all fields.
 */
export function searchItems(items: ListItem[], searchTerm: string): ListItem[] {
  if (!searchTerm) return items;
  const term = searchTerm.toLowerCase();

  return items.filter((item) => {
    // Check all field values
    for (const field of Object.values(item.fields)) {
      if (field.value.toLowerCase().includes(term)) return true;
    }
    // Also check full element text as fallback
    return item.element.textContent?.toLowerCase().includes(term) ?? false;
  });
}

/**
 * Advanced search with quotes, exclusions, and OR conditions.
 * Syntax: "exact phrase" -excluded term1|term2
 */
export function advancedSearchItems(items: ListItem[], searchText: string): ListItem[] {
  if (!searchText) return items;

  const terms = parseAdvancedSearch(searchText);
  return items.filter((item) => {
    const text = item.element.textContent?.toLowerCase() ?? "";
    return matchesAdvancedSearch(text, terms);
  });
}

interface SearchTerms {
  must: string[];
  mustNot: string[];
  should: string[][];
}

function parseAdvancedSearch(searchText: string): SearchTerms {
  const terms: SearchTerms = { must: [], mustNot: [], should: [] };
  let remaining = searchText;

  // Extract exact matches "..."
  remaining = remaining.replace(/"(.*?)"/g, (_match, group: string) => {
    terms.must.push(group);
    return "";
  });

  // Extract exclusions -term
  remaining = remaining.replace(/-([\S]+)/g, (_match, group: string) => {
    terms.mustNot.push(group);
    return "";
  });

  // Extract OR conditions term1|term2
  remaining = remaining.replace(/([\S]+)\|([\S]+)/g, (_match, g1: string, g2: string) => {
    terms.should.push([g1, g2]);
    return "";
  });

  // Remaining terms are must-match
  const rest = remaining.trim().split(/\s+/).filter(Boolean);
  terms.must.push(...rest);

  return terms;
}

function matchesAdvancedSearch(text: string, terms: SearchTerms): boolean {
  if (terms.mustNot.some((t) => text.includes(t.toLowerCase()))) return false;
  if (!terms.must.every((t) => text.includes(t.toLowerCase()))) return false;
  if (
    terms.should.length > 0 &&
    !terms.should.some(([t1, t2]) => text.includes(t1.toLowerCase()) || text.includes(t2.toLowerCase()))
  ) {
    return false;
  }
  return true;
}
