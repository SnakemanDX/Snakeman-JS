// src/list/sort/engine.ts
// Pure sort logic — operates on ListItem[] and SortState

import type { ListItem, SortState } from "../../core/types.js";

/**
 * Sort items based on the current sort state.
 * Returns a new sorted array (does not mutate the input).
 */
export function sortItems(items: ListItem[], state: SortState | null): ListItem[] {
  if (!state || !state.field) return items;

  const { field, direction } = state;
  const multiplier = direction === "desc" ? -1 : 1;

  return [...items].sort((a, b) => {
    const aField = a.fields[field];
    const bField = b.fields[field];

    // Missing values sort to the end
    if (!aField && !bField) return 0;
    if (!aField) return 1;
    if (!bField) return -1;

    const aVal = aField.value;
    const bVal = bField.value;

    // Number comparison
    if (aField.type === "number" || bField.type === "number") {
      const aNum = parseFloat(aVal);
      const bNum = parseFloat(bVal);
      if (!isNaN(aNum) && !isNaN(bNum)) return (aNum - bNum) * multiplier;
    }

    // Date comparison
    if (aField.type === "date" || bField.type === "date") {
      const aDate = new Date(aVal).getTime();
      const bDate = new Date(bVal).getTime();
      if (!isNaN(aDate) && !isNaN(bDate)) return (aDate - bDate) * multiplier;
    }

    // String comparison
    return aVal.localeCompare(bVal) * multiplier;
  });
}

/**
 * Parse a sort string like "name.asc" into a SortState
 */
export function parseSortString(sort: string): SortState | null {
  if (!sort) return null;
  const [field, dir] = sort.split(".");
  if (!field) return null;
  return {
    field,
    direction: dir === "desc" ? "desc" : "asc",
  };
}
