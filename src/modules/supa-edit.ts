// modules/supa-edit.ts
// Inline click-to-edit on bound list fields (SCOPE.md Lane F). The element
// shows the value; the trigger gesture makes it editable in place; Enter or
// blur PATCHes the row; Escape cancels.
//
// USAGE
//   <div data-supa-list data-supa-source="supabase-table" data-supa-table="dealers">
//     <article data-supa-template>
//       <h3 data-supa-text="name" data-supa-edit="name"></h3>
//     </article>
//   </div>
//
//   data-supa-edit="field"                the column to update
//   data-supa-edit-trigger="dblclick"     or "click" (default dblclick)
//   data-supa-realtime-key="id"           id column, read from the LIST element
//                                         (default "id")
//
// SAVE PATH by list source:
//   supabase-table → supa.from(table).update({field: value}).eq(idCol, rowId)
//   edge           → apiPatch("<endpoint>/<rowId>", {field: value})
// Rows are identified by the data-supa-row-id the renderer stamps.
//
// EVENTS (bubbling): supa-edit:commit {field, value, rowId, el} — cancelable;
// preventDefault() to take over saving yourself. Then supa-edit:saved or
// supa-edit:error {error} (text reverts + .is-edit-error on error).
// Permissions are the backend's job (RLS / your edge function) — pair with
// data-supa-auth to hide the affordance from the wrong roles.

import { register } from '../core/registry.js';
import { logger } from '../core/logger.js';
import { readAttr } from '../core/attrs.js';
import { apiPatch } from '../core/fetch.js';

/* eslint-disable @typescript-eslint/no-explicit-any */

const SELECTORS = ['[data-supa-edit]', '[data-sdx-edit]'];

let delegated = false;
let active: { el: HTMLElement; original: string } | null = null;

export function initEdit(_root?: ParentNode): void {
  if (delegated) return;
  delegated = true;

  // Delegated — rendered rows are clones, so per-element wiring would be lost
  // on every re-render. One listener pair covers all lists forever.
  document.addEventListener('click', (e) => maybeStart(e, 'click'));
  document.addEventListener('dblclick', (e) => maybeStart(e, 'dblclick'));

  document.addEventListener('keydown', (e) => {
    if (!active) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      commit(active.el);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      cancel();
    }
  });

  document.addEventListener('focusout', (e) => {
    if (active && e.target === active.el) commit(active.el);
  });
}

function maybeStart(e: Event, gesture: string): void {
  const el = (e.target as Element).closest?.<HTMLElement>(SELECTORS.join(','));
  if (!el || el === active?.el) return;
  const trigger = readAttr(el, 'edit-trigger') || 'dblclick';
  if (trigger !== gesture) return;
  if (!el.closest('[data-supa-row-id]')) return; // only rendered rows are editable

  if (active) commit(active.el); // one edit at a time

  active = { el, original: el.textContent || '' };
  el.setAttribute('contenteditable', 'true');
  el.classList.add('is-editing');
  el.classList.remove('is-edit-error');
  el.focus();
  // Select the current value for instant overtype.
  try {
    const range = document.createRange();
    range.selectNodeContents(el);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
  } catch (_) { /* noop */ }
}

function teardown(el: HTMLElement): void {
  el.removeAttribute('contenteditable');
  el.classList.remove('is-editing');
  active = null;
}

function cancel(): void {
  if (!active) return;
  active.el.textContent = active.original;
  teardown(active.el);
}

async function commit(el: HTMLElement): Promise<void> {
  if (!active || active.el !== el) return;
  const original = active.original;
  const value = (el.textContent || '').trim();
  teardown(el);

  if (value === original.trim()) return; // nothing changed

  const field = readAttr(el, 'edit');
  const row = el.closest<HTMLElement>('[data-supa-row-id]');
  const listEl = el.closest<HTMLElement>('[data-supa-list], [data-sdx-list]');
  const rowId = row?.getAttribute('data-supa-row-id');
  if (!field || !rowId || !listEl) {
    el.textContent = original;
    return;
  }

  const proceed = el.dispatchEvent(new CustomEvent('supa-edit:commit', {
    bubbles: true,
    cancelable: true,
    detail: { field, value, rowId, el },
  }));
  if (!proceed) return; // a handler took over saving

  try {
    await save(listEl, field, value, rowId);
    el.dispatchEvent(new CustomEvent('supa-edit:saved', {
      bubbles: true,
      detail: { field, value, rowId, el },
    }));
    logger.debug(`edit: saved ${field}=${value} for row ${rowId}`);
  } catch (error) {
    el.textContent = original; // revert optimistic text
    el.classList.add('is-edit-error');
    el.dispatchEvent(new CustomEvent('supa-edit:error', {
      bubbles: true,
      detail: { field, value, rowId, el, error },
    }));
    logger.warn('edit: save failed', error);
  }
}

async function save(listEl: HTMLElement, field: string, value: string, rowId: string): Promise<void> {
  const table = readAttr(listEl, 'table');
  const endpoint = readAttr(listEl, 'endpoint');
  const idCol = readAttr(listEl, 'realtime-key') || 'id';

  if (table) {
    const supa = window.supa as any;
    if (!supa) throw new Error('window.supa is not initialized');
    const { error } = await supa.from(table).update({ [field]: value }).eq(idCol, rowId);
    if (error) throw new Error(error.message || 'update failed');
    return;
  }

  if (endpoint) {
    await apiPatch(`${endpoint}/${rowId}`, { [field]: value });
    return;
  }

  throw new Error('edit: list has neither data-supa-table nor data-supa-endpoint');
}

register('edit', initEdit, []);
