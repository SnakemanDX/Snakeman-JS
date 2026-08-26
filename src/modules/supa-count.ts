// modules/supa-count.ts
// Live counters (SCOPE.md Lane F) — "1,284 members" straight from the
// database, optionally kept fresh over Realtime. Tiny module,
// disproportionately impressive on a marketing page.
//
// USAGE
//   <span data-supa-count="profiles">…</span>              table count (RLS applies)
//   <span data-supa-count="orders" data-supa-where="status:paid"></span>
//   <span data-supa-count data-supa-endpoint="stats/members"></span>
//                                                          edge fn → number or {count|total}
//   <span data-supa-count="profiles" data-supa-count-realtime></span>
//                                                          re-count on table changes
//   data-supa-count-format="plain"                         skip thousands grouping
//
// The element keeps its original text until the count arrives (write "…" or a
// static number as the fallback). Fires supa-count:loaded {count}; adds
// .is-loaded. Composes with data-sdx-countup: put both on the element and the
// number animates in when scrolled into view.

import { register } from '../core/registry.js';
import { logger } from '../core/logger.js';
import { readAttr, attrSelectors, eachNew } from '../core/attrs.js';
import { apiGet } from '../core/fetch.js';

/* eslint-disable @typescript-eslint/no-explicit-any */

const SELECTORS = ['[data-supa-count]', ...attrSelectors('count-from')];

export function initCount(root?: ParentNode): void {
  eachNew(root, SELECTORS.join(','), 'supa-count', (el) => {
    load(el);
    if (el.hasAttribute('data-supa-count-realtime') || el.hasAttribute('data-sdx-count-realtime')) {
      watch(el);
    }
  });
}

async function load(el: HTMLElement): Promise<void> {
  try {
    const count = await fetchCount(el);
    if (count == null) return;

    const plain = (readAttr(el, 'count-format') || '') === 'plain';
    el.textContent = plain ? String(count) : new Intl.NumberFormat().format(count);
    el.classList.add('is-loaded');
    el.dispatchEvent(new CustomEvent('supa-count:loaded', {
      bubbles: true,
      detail: { count, el },
    }));
  } catch (err) {
    logger.warn('count: fetch failed', err); // original text stays put
  }
}

async function fetchCount(el: HTMLElement): Promise<number | null> {
  const endpoint = readAttr(el, 'endpoint');
  if (endpoint) {
    const res: any = await apiGet(endpoint);
    const n = typeof res === 'number' ? res : res?.count ?? res?.total;
    return typeof n === 'number' ? n : null;
  }

  const table = el.getAttribute('data-supa-count') || readAttr(el, 'count-from');
  if (!table) return null;
  const supa = window.supa as any;
  if (!supa) throw new Error('window.supa is not initialized');

  let query = supa.from(table).select('*', { count: 'exact', head: true });
  const where = readAttr(el, 'where') || '';
  for (const pair of where.split(',').filter(Boolean)) {
    const [col, val] = pair.split(':').map((s: string) => s.trim());
    if (col && val) query = query.eq(col, val);
  }
  const { count, error } = await query;
  if (error) throw new Error(error.message || 'count query failed');
  return typeof count === 'number' ? count : null;
}

let channelSeq = 0;

function watch(el: HTMLElement): void {
  const table = el.getAttribute('data-supa-count') || readAttr(el, 'count-from');
  const supa = window.supa as any;
  if (!table || !supa || typeof supa.channel !== 'function') return;

  let pending: ReturnType<typeof setTimeout> | null = null;
  supa
    .channel(`sdx-count-${table}-${++channelSeq}`)
    .on('postgres_changes', { event: '*', schema: 'public', table }, () => {
      if (pending) clearTimeout(pending);
      pending = setTimeout(() => load(el), 400);
    })
    .subscribe();
}

register('supa-count', initCount, SELECTORS);
