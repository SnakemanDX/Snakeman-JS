// modules/sdx-accordion.ts
// Accordion on native <details>/<summary>. Ported from global-behaviors.js —
// contract unchanged. The browser does the toggling, keyboard, and
// aria-expanded; this module adds single-open enforcement and ARIA
// region/labelledby wiring so screen readers announce panels cleanly.
//
// USAGE
//   <div class="accordion" data-accordion="single">   <!-- or "multiple" -->
//     <details class="accordion__item">
//       <summary class="accordion__header">…</summary>
//       <div class="accordion__panel"><div class="accordion__panel-inner">…</div></div>
//     </details>
//   </div>
//
// Stands down when the real global-behaviors.js owns the page.
//
// PHASE 4 UPGRADES
//   Deep links — /faq#that-item opens the matching item (by id on the
//   <details>, its summary, or its panel) and scrolls to it. Works for links
//   clicked after load too.
//   FAQ search — <input data-accordion-search> inside the .accordion filters
//   items by text (matching items open; non-matching hide);
//   [data-accordion-no-results] child toggles.

import { register } from '../core/registry.js';
import { eachNew } from '../core/attrs.js';
import { mtekActive } from '../core/coexist.js';
import { debounce } from '../utils/debounce.js';

function itemForHash(accordion: HTMLElement, hash: string): HTMLDetailsElement | null {
  if (!hash) return null;
  const id = decodeURIComponent(hash.slice(1));
  if (!id) return null;
  const el = accordion.querySelector<HTMLElement>(`#${CSS.escape(id)}`);
  if (!el) return null;
  return el.closest<HTMLDetailsElement>('details.accordion__item');
}

function openFromHash(accordion: HTMLElement): void {
  const item = itemForHash(accordion, window.location.hash);
  if (!item) return;
  item.open = true;
  setTimeout(() => item.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
}

export function initAccordion(root?: ParentNode): void {
  if (mtekActive()) return;

  eachNew(root, '.accordion', 'accordion', (accordion) => {
    const uniqueId = accordion.id || `acc-${Math.random().toString(36).slice(2, 8)}`;
    const mode = accordion.getAttribute('data-accordion'); // 'single' | 'multiple'

    // FAQ search
    const search = accordion.querySelector<HTMLInputElement>('[data-accordion-search]');
    if (search) {
      const items = Array.from(accordion.querySelectorAll<HTMLDetailsElement>('details.accordion__item'));
      const noResults = accordion.querySelector<HTMLElement>('[data-accordion-no-results]');
      const filter = debounce(() => {
        const q = search.value.trim().toLowerCase();
        let visible = 0;
        items.forEach((item) => {
          const match = !q || (item.textContent || '').toLowerCase().includes(q);
          item.hidden = !match;
          if (match) visible++;
          if (q && match) item.open = true;
        });
        if (noResults) noResults.hidden = visible > 0;
      }, 120);
      search.addEventListener('input', filter);
    }

    // Deep link: on load + on later hash changes
    openFromHash(accordion);
    window.addEventListener('hashchange', () => openFromHash(accordion));

    accordion.querySelectorAll<HTMLDetailsElement>('details.accordion__item').forEach((item, i) => {
      const summary = item.querySelector<HTMLElement>('summary.accordion__header');
      const panelInner = item.querySelector<HTMLElement>('.accordion__panel-inner');

      const summaryId = (summary && summary.id) || `${uniqueId}-summary-${i}`;
      if (summary) summary.id = summaryId;

      if (panelInner) {
        const panelId = panelInner.id || `${uniqueId}-panel-${i}`;
        panelInner.id = panelId;
        panelInner.setAttribute('role', 'region');
        panelInner.setAttribute('aria-labelledby', summaryId);
        if (summary) summary.setAttribute('aria-controls', panelId);
      }

      if (mode === 'single') {
        item.addEventListener('toggle', () => {
          if (!item.open) return;
          accordion.querySelectorAll<HTMLDetailsElement>('details.accordion__item[open]').forEach((other) => {
            if (other !== item) other.open = false;
          });
        });
      }
    });

    accordion.setAttribute('data-mtek-init', 'sdx');
  });
}

register('accordion', initAccordion, ['.accordion']);
