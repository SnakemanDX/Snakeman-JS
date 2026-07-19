// modules/sdx-export.ts
// CSV export of a list — promoted from the work repo's legacy supa-list.js
// (frontend-only, so it lives in the sdx lane).
//
// USAGE
//   <button data-sdx-export>Export CSV</button>                     nearest/only list
//   <button data-sdx-export data-sdx-target="dealer-grid">…</button> list by id or name
//   <button data-sdx-export="all" data-sdx-filename="dealers.csv">…</button>
//
//   data-sdx-export       "filtered" (default) exports the CURRENT view —
//                         filters + search applied; "all" exports everything.
//   data-sdx-target       id of the list element, or its data-supa-list name
//   data-sdx-filename     download name (default derived from the list)
//   (data-supa-export / data-supa-target / data-supa-filename accepted)
//
// Data resolution order: engine items (rawData, else extracted fields) →
// legacy `_supaData` stash. Works for fetch sources AND zero-backend DOM lists.

import { register } from '../core/registry.js';
import { logger } from '../core/logger.js';
import { readAttr } from '../core/attrs.js';
import { getListInstance } from '../list/index.js';

/* eslint-disable @typescript-eslint/no-explicit-any */

let delegated = false;

export function initExport(_root?: ParentNode): void {
  if (delegated) return;
  delegated = true;

  document.addEventListener('click', (e) => {
    const btn = (e.target as Element)?.closest?.('[data-sdx-export], [data-supa-export]');
    if (!btn) return;

    const scope = (readAttr(btn, 'export') || 'filtered').toLowerCase();
    if (scope === 'csv') {
      // Legacy work-site spelling: data-supa-export="csv" meant "export everything".
      exportList(btn, 'all');
      return;
    }
    exportList(btn, scope === 'all' ? 'all' : 'filtered');
  });
}

function exportList(btn: Element, scope: 'all' | 'filtered'): void {
  const listEl = resolveTarget(btn);
  if (!listEl) {
    logger.warn('export: no list found for', btn);
    return;
  }

  const rows = collectRows(listEl, scope);
  if (!rows.length) {
    logger.warn('export: no data to export on', listEl);
    return;
  }

  const filename = readAttr(btn, 'filename')
    || `${readAttr(listEl, 'list') || readAttr(listEl, 'endpoint') || readAttr(listEl, 'table') || 'export'}.csv`;

  downloadCsv(rows, filename.endsWith('.csv') ? filename : `${filename}.csv`);
  listEl.dispatchEvent(new CustomEvent('sdx-export:done', {
    bubbles: true,
    detail: { count: rows.length, filename, scope },
  }));
}

function resolveTarget(btn: Element): HTMLElement | null {
  const target = readAttr(btn, 'target');
  if (target) {
    const byId = document.getElementById(target);
    if (byId) return byId;
    const byName = document.querySelector<HTMLElement>(
      `[data-supa-list="${target}"], [data-sdx-list="${target}"]`);
    if (byName) return byName;
  }
  // Nearest list (button inside a list scope), else the page's only list.
  return (btn.closest<HTMLElement>('[data-supa-list], [data-sdx-list]'))
    || document.querySelector<HTMLElement>('[data-supa-list], [data-sdx-list]');
}

function collectRows(listEl: HTMLElement, scope: 'all' | 'filtered'): Record<string, unknown>[] {
  const instance = getListInstance(listEl);
  if (instance) {
    const items = scope === 'filtered'
      ? instance.pipeline.getResult('filter')
      : instance.pipeline.getResult('start');
    if (items.length) {
      return items.map(item =>
        item.rawData ??
        Object.fromEntries(Object.entries(item.fields).map(([k, f]) => [k, f.value]))
      );
    }
  }
  // Legacy stash (pre-engine pages).
  return ((listEl as any)._supaData as Record<string, unknown>[]) || [];
}

function downloadCsv(data: Record<string, unknown>[], filename: string): void {
  // Header union across all rows (rows can be sparse).
  const headers = Array.from(data.reduce((set, row) => {
    Object.keys(row).forEach(k => set.add(k));
    return set;
  }, new Set<string>()));

  const escape = (val: unknown): string => {
    if (val === null || val === undefined) return '';
    let s = typeof val === 'object' ? JSON.stringify(val) : String(val);
    if (s.includes(',') || s.includes('"') || s.includes('\n')) {
      s = `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };

  const csv = [
    headers.join(','),
    ...data.map(row => headers.map(h => escape(row[h])).join(',')),
  ].join('\n');

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.visibility = 'hidden';
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

// No selectors — the click handler is delegated once, document-wide.
register('export', initExport, []);
