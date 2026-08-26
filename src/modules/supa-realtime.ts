// modules/supa-realtime.ts
// Live lists (SCOPE.md Lane F): subscribe a list to Supabase Realtime and
// re-render when rows change — the feature an attributes library without a
// backend can't offer.
//
// USAGE
//   <div data-supa-list data-supa-source="supabase-table" data-supa-table="dealers"
//        data-supa-realtime>                 <!-- table inferred from the list -->
//     …template…
//   </div>
//
//   data-supa-realtime="other_table"         subscribe to a different table
//   data-supa-realtime-filter="region=eq.west"   Postgres changes filter
//   data-supa-realtime-debounce="250"        reload debounce in ms
//
// BEHAVIOR
//   On INSERT / UPDATE / DELETE the element fires a bubbling
//   `supa-realtime:change` {eventType, new, old, table}, then — when the
//   element is an engine list — reloads it (debounced). Listen to the event
//   and call preventDefault() to take over with your own surgical update.
//   Subscriptions honor RLS (the channel sees only what the user can see) and
//   close automatically when the element leaves the DOM.
//
// Requires window.supa (supabase-js v2). Silently inert without it.

import { register } from '../core/registry.js';
import { logger } from '../core/logger.js';
import { readAttr, attrSelectors, eachNew } from '../core/attrs.js';
import { getListInstance } from '../list/index.js';

/* eslint-disable @typescript-eslint/no-explicit-any */

const SELECTORS = ['[data-supa-realtime]', ...attrSelectors('realtime')];

interface Sub { el: HTMLElement; channel: any }
const subs: Sub[] = [];
let removalObserver: MutationObserver | null = null;
let channelSeq = 0;
let warnedNoClient = false;

export function initRealtime(root?: ParentNode): void {
  eachNew(root, SELECTORS.join(','), 'realtime', (el) => subscribe(el));
}

function subscribe(el: HTMLElement): void {
  const supa = window.supa as any;
  if (!supa || typeof supa.channel !== 'function') {
    if (!warnedNoClient) {
      warnedNoClient = true;
      logger.warn('realtime: window.supa with Realtime support is required — module inert');
    }
    return;
  }

  const table = readAttr(el, 'realtime') || readAttr(el, 'table');
  if (!table) {
    logger.warn('realtime: no table resolvable (set data-supa-realtime="table" or data-supa-table)', el);
    return;
  }

  const filter = readAttr(el, 'realtime-filter') || undefined;
  const debounceMs = parseInt(readAttr(el, 'realtime-debounce') || '250', 10);

  let pending: ReturnType<typeof setTimeout> | null = null;
  const scheduleReload = () => {
    if (pending) clearTimeout(pending);
    pending = setTimeout(() => {
      const instance = getListInstance(el);
      if (instance) instance.reload();
    }, debounceMs);
  };

  const params: Record<string, unknown> = { event: '*', schema: 'public', table };
  if (filter) params.filter = filter;

  const channel = supa
    .channel(`sdx-realtime-${table}-${++channelSeq}`)
    .on('postgres_changes', params, (payload: any) => {
      const event = new CustomEvent('supa-realtime:change', {
        bubbles: true,
        cancelable: true,
        detail: {
          eventType: payload.eventType || payload.event,
          new: payload.new ?? null,
          old: payload.old ?? null,
          table,
          el,
        },
      });
      const proceed = el.dispatchEvent(event); // false when preventDefault()ed
      if (proceed) scheduleReload();
    })
    .subscribe();

  subs.push({ el, channel });
  watchRemovals();
  logger.debug(`realtime: subscribed to ${table}`, el);
}

// One shared observer closes channels whose elements left the DOM.
function watchRemovals(): void {
  if (removalObserver || typeof MutationObserver === 'undefined') return;
  let pending: ReturnType<typeof setTimeout> | null = null;
  removalObserver = new MutationObserver(() => {
    if (pending) return;
    pending = setTimeout(() => {
      pending = null;
      for (let i = subs.length - 1; i >= 0; i--) {
        if (!subs[i].el.isConnected) {
          try { subs[i].channel.unsubscribe?.(); } catch (_) { /* noop */ }
          logger.debug('realtime: unsubscribed (element removed)');
          subs.splice(i, 1);
        }
      }
    }, 500);
  });
  removalObserver.observe(document.body || document.documentElement, { childList: true, subtree: true });
}

register('realtime', initRealtime, SELECTORS);
