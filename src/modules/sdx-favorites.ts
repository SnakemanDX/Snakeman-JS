// modules/sdx-favorites.ts
// ⭐ Favorites / wishlist (SCOPE.md Lane D flagship). localStorage-backed —
// zero backend — with the cleanest sdx→supa upgrade path in the library:
// when Supabase auth lands on a page, syncing this set server-side is one
// Phase 5 module away.
//
// USAGE
//   <!-- on each card (works inside engine-rendered lists too) -->
//   <button data-sdx-favorite="prod-42" aria-label="Save">♥</button>
//
//   <!-- anywhere -->
//   <span data-sdx-favorites-count>0</span>
//
//   <!-- a "my saved items" view: children carrying favorite buttons are
//        shown/hidden by membership -->
//   <div data-sdx-favorites-list>
//     <article>…<button data-sdx-favorite="prod-42">♥</button></article>
//     <div data-favorites-empty hidden>Nothing saved yet.</div>
//   </div>
//
// Buttons get .is-favorited + aria-pressed. Every change fires a bubbling
// `sdx-favorites:change` {ids} on document and re-syncs all counts, buttons,
// and favorites-lists. JS API: SDX.favorites.{list,has,toggle,add,remove,clear}.

import { register } from '../core/registry.js';
import { attrSelectors, eachNew, readAttr } from '../core/attrs.js';

const STORAGE_KEY = 'sdx-favorites';
const BTN_SELECTORS = attrSelectors('favorite');
const LIST_SELECTORS = attrSelectors('favorites-list');
const COUNT_SELECTORS = attrSelectors('favorites-count');

function load(): Set<string> {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    return new Set(Array.isArray(raw) ? raw.map(String) : []);
  } catch (_) { return new Set(); }
}

function save(ids: Set<string>): void {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify([...ids])); } catch (_) { /* blocked */ }
}

function list(): string[] { return [...load()]; }
function has(id: string): boolean { return load().has(String(id)); }

function setMembership(id: string, on: boolean): void {
  const ids = load();
  if (on) ids.add(String(id)); else ids.delete(String(id));
  save(ids);
  syncDom();
  document.dispatchEvent(new CustomEvent('sdx-favorites:change', {
    detail: { ids: [...ids] },
  }));
}

function toggle(id: string): boolean {
  const next = !has(id);
  setMembership(id, next);
  return next;
}

function clear(): void {
  save(new Set());
  syncDom();
  document.dispatchEvent(new CustomEvent('sdx-favorites:change', { detail: { ids: [] } }));
}

// ─── DOM sync ─────────────────────────────────────────────

function syncDom(): void {
  const ids = load();

  document.querySelectorAll<HTMLElement>(BTN_SELECTORS.join(',')).forEach((btn) => {
    const id = readAttr(btn, 'favorite');
    if (!id) return;
    const on = ids.has(id);
    btn.classList.toggle('is-favorited', on);
    btn.setAttribute('aria-pressed', String(on));
  });

  document.querySelectorAll<HTMLElement>(COUNT_SELECTORS.join(',')).forEach((el) => {
    el.textContent = String(ids.size);
  });

  document.querySelectorAll<HTMLElement>(LIST_SELECTORS.join(',')).forEach((listEl) => {
    let visible = 0;
    Array.from(listEl.children).forEach((child) => {
      const el = child as HTMLElement;
      if (el.hasAttribute('data-favorites-empty')) return;
      const btn = el.querySelector<HTMLElement>(BTN_SELECTORS.join(','));
      const id = btn && readAttr(btn, 'favorite');
      if (!id) return; // not a favoritable item (headings etc.) — leave alone
      const show = ids.has(id);
      el.hidden = !show;
      if (show) visible++;
    });
    const empty = listEl.querySelector<HTMLElement>('[data-favorites-empty]');
    if (empty) empty.hidden = visible > 0;
  });
}

let delegated = false;

export function initFavorites(root?: ParentNode): void {
  if (!delegated) {
    delegated = true;
    document.addEventListener('click', (e) => {
      const btn = (e.target as Element).closest?.<HTMLElement>(BTN_SELECTORS.join(','));
      if (!btn) return;
      const id = readAttr(btn, 'favorite');
      if (!id) return;
      e.preventDefault();
      toggle(id);
    });
  }

  // Sentinel pass exists so the registry re-syncs when new buttons appear
  // (engine-rendered rows, sdx-load merges).
  let sawNew = false;
  eachNew(root, [...BTN_SELECTORS, ...LIST_SELECTORS, ...COUNT_SELECTORS].join(','), 'favorites', () => {
    sawNew = true;
  });
  if (sawNew) syncDom();
}

register('favorites', initFavorites, [...BTN_SELECTORS, ...LIST_SELECTORS, ...COUNT_SELECTORS]);

if (typeof window !== 'undefined') {
  window.SDX = window.SDX || {};
  (window.SDX as any).favorites = { list, has, toggle, add: (id: string) => setMembership(id, true), remove: (id: string) => setMembership(id, false), clear };
}
