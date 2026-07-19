// modules/sdx-load.ts
// ⭐ The 100-item breaker (SCOPE.md Lane D). Webflow renders at most 100 CMS
// items per list and paginates the rest server-side. This module fetches the
// remaining pagination pages in the background, merges their items into the
// live list, and hands the full set to the list engine — so filter, search,
// sort, and client-side pagination operate on EVERYTHING.
//
// USAGE (on a Webflow CMS list — pagination enabled in the Designer)
//   <div data-sdx-list data-sdx-load="all">
//     …first 100 .w-dyn-item elements + .w-pagination-wrapper…
//   </div>
//
// ATTRIBUTES
//   data-sdx-load="all"            fetch every page on init
//   data-sdx-load-max-pages="25"   safety cap on background fetches (default 25)
//   data-sdx-load-next="<sel>"     next-link selector (default Webflow's
//                                  a.w-pagination-next, falling back to
//                                  [data-load-next])
//   data-sdx-load-keep-pagination  don't hide the native pagination UI when done
//
// EVENTS (bubbling, on the list element)
//   sdx-load:page  { page, added }        after each merged page
//   sdx-load:done  { pages, total }       all pages merged (engine reloaded)
//   sdx-load:error { error }
//
// HOW MATCHING WORKS: each fetched page is parsed with DOMParser; the same
// list is located by its index among [data-sdx-load] elements (the fetched
// page carries identical markup), its items are imported and appended next to
// the live items, and the NEXT link is read from the fetched page — repeat
// until there's no next link or the cap is hit.

import { register } from '../core/registry.js';
import { logger } from '../core/logger.js';
import { readAttr, attrSelectors, eachNew } from '../core/attrs.js';
import { getListInstance } from '../list/index.js';

const SELECTORS = attrSelectors('load'); // [data-sdx-load], [data-supa-load]
const DEFAULT_NEXT = 'a.w-pagination-next, [data-load-next]';
const ITEM_SELECTOR = '.w-dyn-item, [data-filter-item]';

export function initLoad(root?: ParentNode): void {
  eachNew(root, SELECTORS.join(','), 'load', el => {
    const mode = (readAttr(el, 'load') || 'all').toLowerCase();
    if (mode !== 'all') {
      logger.warn(`load: mode "${mode}" not supported yet — use data-sdx-load="all"`);
      return;
    }
    loadAllPages(el).catch(err => {
      logger.warn('load: failed', err);
      dispatch(el, 'sdx-load:error', { error: err });
    });
  });
}

async function loadAllPages(listEl: HTMLElement): Promise<void> {
  const nextSelector = readAttr(listEl, 'load-next') || DEFAULT_NEXT;
  const maxPages = parseInt(readAttr(listEl, 'load-max-pages') || '25', 10);

  // Which [data-sdx-load] list on the page is this one? The fetched pages
  // carry the same markup, so the same index locates our list there.
  const allLoadLists = Array.from(document.querySelectorAll(SELECTORS.join(',')));
  const listIndex = allLoadLists.indexOf(listEl);

  // Where live items sit (Webflow: the .w-dyn-items wrapper).
  const firstItem = listEl.querySelector<HTMLElement>(ITEM_SELECTOR);
  const itemTarget = firstItem?.parentElement || listEl;

  let nextLink = listEl.querySelector<HTMLAnchorElement>(nextSelector);
  let pages = 0;

  while (nextLink?.getAttribute('href') && pages < maxPages) {
    const url = new URL(nextLink.getAttribute('href')!, window.location.href);
    const res = await fetch(url.toString(), { credentials: 'same-origin' });
    if (!res.ok) throw new Error(`page fetch failed: ${res.status} ${res.statusText}`);

    const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
    const remoteLists = doc.querySelectorAll(SELECTORS.join(','));
    const remoteList = remoteLists[listIndex];
    if (!remoteList) {
      logger.warn('load: matching list not found on fetched page', url.toString());
      break;
    }

    const remoteItems = Array.from(remoteList.querySelectorAll<HTMLElement>(ITEM_SELECTOR));
    for (const item of remoteItems) {
      itemTarget.appendChild(document.importNode(item, true));
    }

    pages++;
    dispatch(listEl, 'sdx-load:page', { page: pages, added: remoteItems.length });

    // The fetched page knows whether there's more.
    nextLink = remoteList.querySelector<HTMLAnchorElement>(nextSelector);
  }

  if (pages >= maxPages && nextLink) {
    logger.warn(`load: stopped at the ${maxPages}-page cap — raise data-sdx-load-max-pages if intentional`);
  }

  // Retire the native pagination UI — everything is on the page now.
  if (!readAttr(listEl, 'load-keep-pagination')) {
    listEl.querySelectorAll<HTMLElement>('.w-pagination-wrapper, [data-load-pagination]')
      .forEach(el => { el.hidden = true; });
  }

  // Hand the full set to the engine (re-collects DOM items, re-runs pipeline).
  const instance = getListInstance(listEl);
  if (instance) await instance.reload();

  const total = listEl.querySelectorAll(ITEM_SELECTOR).length;
  dispatch(listEl, 'sdx-load:done', { pages, total });
  logger.debug(`load: merged ${pages} page(s), ${total} items total`);
}

function dispatch(el: HTMLElement, name: string, detail: Record<string, unknown>): void {
  el.dispatchEvent(new CustomEvent(name, { bubbles: true, detail }));
}

register('load', initLoad, SELECTORS);
