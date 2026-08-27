// modules/sdx-cmdk.ts
// Command palette (⌘K). Ported from global-behaviors.js — contract unchanged
// (pairs with M-Tek CSS: .cmdk, .cmdk__item, is-open/is-active).
//
// USAGE
//   <button data-cmdk-open="main">⌘K</button>
//   <div class="cmdk" data-cmdk="main" data-cmdk-close>
//     <input data-cmdk-input placeholder="Type a command…">
//     <div data-cmdk-group>
//       <button class="cmdk__item" data-cmdk-item data-cmdk-value="settings">Settings</button>
//     </div>
//     <div data-cmdk-empty hidden>No results.</div>
//   </div>
//
// ⌘K / Ctrl+K toggles the first palette on the page. Arrows move the
// highlight, Enter clicks it, Escape closes, Tab is trapped while open.
// Clicking an item closes the palette first so the item's own action
// (modal, toast, nav — handled by other modules) still runs.
//
// JS API: SDX.openCmdk(el) / SDX.closeCmdk(el)
// Stands down when the real global-behaviors.js owns the page.
// (Site-wide auto-indexing of nav + CMS into the palette is the Phase 4
// flagship — this module is the faithful behavior port it builds on.)

import { register } from '../core/registry.js';
import { eachNew } from '../core/attrs.js';
import { mtekActive } from '../core/coexist.js';
import { trapFocus } from '../core/focus.js';

export function openCmdk(cmdk: HTMLElement): void {
  cmdk.classList.add('is-open');
  cmdk.setAttribute('aria-hidden', 'false');
  const input = cmdk.querySelector<HTMLInputElement>('[data-cmdk-input]');
  if (input) {
    input.value = '';
    filterCmdk(cmdk, '');
    setTimeout(() => input.focus(), 0);
  }
  const first = cmdk.querySelector<HTMLElement>('.cmdk__item:not([hidden])');
  if (first) setCmdkActive(cmdk, first);
}

export function closeCmdk(cmdk: HTMLElement): void {
  cmdk.classList.remove('is-open');
  cmdk.setAttribute('aria-hidden', 'true');
}

function filterCmdk(cmdk: HTMLElement, query: string): void {
  const q = query.trim().toLowerCase();
  const items = cmdk.querySelectorAll<HTMLElement>('[data-cmdk-item]');
  let matchCount = 0;
  items.forEach((item) => {
    const haystack = (item.getAttribute('data-cmdk-value') || item.textContent || '').toLowerCase();
    const matches = !q || haystack.indexOf(q) !== -1;
    item.hidden = !matches;
    item.classList.remove('is-active');
    if (matches) matchCount++;
  });
  // Hide empty groups
  cmdk.querySelectorAll<HTMLElement>('[data-cmdk-group]').forEach((group) => {
    const visible = group.querySelector('[data-cmdk-item]:not([hidden])');
    group.hidden = !visible;
  });
  const empty = cmdk.querySelector<HTMLElement>('[data-cmdk-empty]');
  if (empty) empty.hidden = matchCount > 0;

  const firstVisible = cmdk.querySelector<HTMLElement>('.cmdk__item:not([hidden])');
  if (firstVisible) setCmdkActive(cmdk, firstVisible);
}

function setCmdkActive(cmdk: HTMLElement, item: HTMLElement | null): void {
  cmdk.querySelectorAll('.cmdk__item.is-active').forEach((el) => {
    el.classList.remove('is-active');
  });
  if (item) {
    item.classList.add('is-active');
    if (item.scrollIntoView) item.scrollIntoView({ block: 'nearest' });
  }
}

function moveCmdkHighlight(cmdk: HTMLElement, direction: number): void {
  const items = Array.from(cmdk.querySelectorAll<HTMLElement>('.cmdk__item'))
    .filter((el) => !el.hidden);
  if (items.length === 0) return;
  const currentIndex = items.findIndex((el) => el.classList.contains('is-active'));
  let nextIndex = currentIndex + direction;
  if (nextIndex < 0) nextIndex = items.length - 1;
  if (nextIndex >= items.length) nextIndex = 0;
  setCmdkActive(cmdk, items[nextIndex]);
}

let delegated = false;

export function initCmdk(root?: ParentNode): void {
  if (mtekActive()) return;

  if (!delegated) {
    delegated = true;

    document.addEventListener('click', (e) => {
      const target = e.target as Element;

      // Item clicked: close the palette first so the item's own behavior
      // (handled by other modules' listeners) still runs.
      const item = target.closest?.('[data-cmdk-item]');
      if (item) {
        const host = item.closest<HTMLElement>('.cmdk');
        if (host) closeCmdk(host);
        // fall through — do not return
      }

      const opener = target.closest?.<HTMLElement>('[data-cmdk-open]');
      if (opener) {
        e.preventDefault();
        const id = opener.getAttribute('data-cmdk-open');
        const cmdk = document.querySelector<HTMLElement>(`[data-cmdk="${id}"]`);
        if (cmdk) openCmdk(cmdk);
        return;
      }

      const closer = target.closest?.('[data-cmdk-close]');
      if (closer) {
        const cmdk = closer.closest<HTMLElement>('.cmdk');
        if (cmdk) closeCmdk(cmdk);
      }
    });

    document.addEventListener('keydown', (e) => {
      // Manual Tab trap — the palette isn't a native <dialog>.
      if (e.key === 'Tab') {
        const activeCmdk = document.querySelector<HTMLElement>('.cmdk.is-open');
        if (activeCmdk) trapFocus(e, activeCmdk);
      }

      // ⌘K / Ctrl+K toggles the first palette on the page.
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        const cmdk = document.querySelector<HTMLElement>('[data-cmdk]');
        if (cmdk) {
          e.preventDefault();
          if (cmdk.classList.contains('is-open')) closeCmdk(cmdk);
          else openCmdk(cmdk);
        }
        return;
      }

      const open = document.querySelector<HTMLElement>('.cmdk.is-open');
      if (!open) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        closeCmdk(open);
        return;
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        moveCmdkHighlight(open, e.key === 'ArrowDown' ? 1 : -1);
        return;
      }
      if (e.key === 'Enter') {
        const highlighted = open.querySelector<HTMLElement>('.cmdk__item.is-active:not([hidden])');
        if (highlighted) {
          e.preventDefault();
          highlighted.click();
        }
      }
    });
  }

  eachNew(root, '[data-cmdk]', 'cmdk', (cmdk) => {
    cmdk.setAttribute('role', 'dialog');
    cmdk.setAttribute('aria-modal', 'true');
    cmdk.setAttribute('aria-hidden', 'true');

    const input = cmdk.querySelector<HTMLInputElement>('[data-cmdk-input]');
    if (input) {
      input.addEventListener('input', () => filterCmdk(cmdk, input.value));
    }

    cmdk.querySelectorAll<HTMLElement>('[data-cmdk-item]').forEach(wireItemHover(cmdk));

    // ⭐ Site indexing (Phase 4): auto-populate the palette from the page.
    //   <div class="cmdk" data-cmdk="main" data-sdx-cmdk-index="nav, headings, cms">
    // nav      → header/nav links (label = link text, Enter navigates)
    // headings → h2/h3 elements with ids (Enter scrolls)
    // cms      → items inside any [data-supa-list]/[data-sdx-list]
    //            (rebuilt whenever a list finishes loading)
    const indexSpec = cmdk.getAttribute('data-sdx-cmdk-index');
    if (indexSpec) {
      const sources = indexSpec.split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
      buildIndex(cmdk, sources);
      if (sources.includes('cms')) {
        document.addEventListener('supa-list:loaded', () => buildIndex(cmdk, ['cms']));
      }
    }

    cmdk.setAttribute('data-mtek-init', 'sdx');
  });
}

// ─── Site indexing internals ────────────────────────────────────

function wireItemHover(cmdk: HTMLElement) {
  return (item: HTMLElement) => {
    item.addEventListener('mousemove', () => {
      if (!item.classList.contains('is-active')) setCmdkActive(cmdk, item);
    });
  };
}

interface IndexEntry { label: string; hint?: string; action: () => void }

function buildIndex(cmdk: HTMLElement, sources: string[]): void {
  for (const source of sources) {
    let entries: IndexEntry[] = [];
    let label = '';

    if (source === 'nav') {
      label = 'Pages';
      const seen = new Set<string>();
      document.querySelectorAll<HTMLAnchorElement>('header a[href], nav a[href], [data-sdx-cmdk-nav] a[href]')
        .forEach((a) => {
          const href = a.getAttribute('href') || '';
          const text = (a.textContent || '').trim();
          if (!text || !href || href.startsWith('#') || seen.has(href) || a.closest('.cmdk')) return;
          seen.add(href);
          entries.push({ label: text, action: () => { window.location.href = href; } });
        });

    } else if (source === 'headings') {
      label = 'On this page';
      document.querySelectorAll<HTMLElement>('h2[id], h3[id]').forEach((h) => {
        const text = (h.textContent || '').trim();
        if (!text) return;
        entries.push({
          label: text,
          action: () => {
            h.scrollIntoView({ behavior: 'smooth', block: 'start' });
            try { history.replaceState(null, '', `#${h.id}`); } catch (_) { /* noop */ }
          },
        });
      });

    } else if (source === 'cms') {
      label = 'Content';
      document.querySelectorAll<HTMLElement>('[data-supa-list] , [data-sdx-list]').forEach((list) => {
        list.querySelectorAll<HTMLElement>('.w-dyn-item, [data-filter-item], [data-supa-row-id]').forEach((item) => {
          const title = item.querySelector<HTMLElement>('h1, h2, h3, h4, [data-supa-text]');
          const text = (title?.textContent || '').trim();
          if (!text) return;
          const link = item.querySelector<HTMLAnchorElement>('a[href]');
          entries.push({
            label: text,
            action: link
              ? () => { window.location.href = link.getAttribute('href')!; }
              : () => { item.scrollIntoView({ behavior: 'smooth', block: 'center' }); },
          });
        });
      });
    }

    // Replace any previously generated group for this source.
    cmdk.querySelector(`[data-sdx-cmdk-generated="${source}"]`)?.remove();
    if (!entries.length) continue;

    const group = document.createElement('div');
    group.setAttribute('data-cmdk-group', '');
    group.setAttribute('data-sdx-cmdk-generated', source);
    const heading = document.createElement('div');
    heading.className = 'cmdk__group-label';
    heading.textContent = label;
    group.appendChild(heading);

    for (const entry of entries.slice(0, 50)) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cmdk__item';
      btn.setAttribute('data-cmdk-item', '');
      btn.setAttribute('data-cmdk-value', entry.label);
      btn.textContent = entry.label;
      btn.addEventListener('click', entry.action);
      wireItemHover(cmdk)(btn);
      group.appendChild(btn);
    }

    // Insert beside the empty state wherever it lives (markup may nest the
    // list inside a panel — never assume direct children of the cmdk root).
    const empty = cmdk.querySelector('[data-cmdk-empty]');
    if (empty && empty.parentElement) empty.parentElement.insertBefore(group, empty);
    else cmdk.appendChild(group);
  }
}

register('cmdk', initCmdk, ['[data-cmdk]']);

if (typeof window !== 'undefined') {
  window.SDX = window.SDX || {};
  (window.SDX as any).openCmdk = openCmdk;
  (window.SDX as any).closeCmdk = closeCmdk;
}
