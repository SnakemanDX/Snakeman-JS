// modules/sdx-inview.ts
// Scroll-into-view reveals via IntersectionObserver — replaces the tedium of
// hand-building Webflow Interactions for the 90% case. CSS owns the actual
// animation; this module only flips classes at the right time.
//
// USAGE
//   <div data-sdx-inview>…</div>                       gets .is-inview when visible
//   <div data-sdx-inview="fade-up">…</div>             custom class instead
//   <ul data-sdx-inview data-sdx-inview-stagger="80">  children get incremental
//     <li>…</li><li>…</li>                             transition-delay (80ms steps)
//   </ul>
//
//   data-sdx-inview-threshold="0.3"   how much must be visible (default 0.15)
//   data-sdx-inview-repeat            re-trigger every time (default: once)
//
// Suggested CSS (yours to own):
//   [data-sdx-inview] { opacity: 0; translate: 0 14px; transition: .5s; }
//   [data-sdx-inview].is-inview { opacity: 1; translate: 0; }
// prefers-reduced-motion: the class is applied immediately on init.

import { register } from '../core/registry.js';
import { readAttr, attrSelectors, eachNew } from '../core/attrs.js';

const SELECTORS = attrSelectors('inview');

export function initInview(root?: ParentNode): void {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  eachNew(root, SELECTORS.join(','), 'inview', (el) => {
    const className = readAttr(el, 'inview') || 'is-inview';
    const stagger = parseInt(readAttr(el, 'inview-stagger') || '0', 10);
    const threshold = parseFloat(readAttr(el, 'inview-threshold') || '0.15');
    const repeat = el.hasAttribute('data-sdx-inview-repeat');

    if (stagger > 0) {
      Array.from(el.children).forEach((child, i) => {
        (child as HTMLElement).style.transitionDelay = `${i * stagger}ms`;
      });
    }

    if (reduced || typeof IntersectionObserver === 'undefined') {
      el.classList.add(className);
      return;
    }

    const io = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          el.classList.add(className);
          if (!repeat) io.disconnect();
        } else if (repeat) {
          el.classList.remove(className);
        }
      }
    }, { threshold });

    io.observe(el);
  });
}

register('inview', initInview, SELECTORS);
