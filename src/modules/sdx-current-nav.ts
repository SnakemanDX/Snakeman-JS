// modules/sdx-current-nav.ts
// Correct "current page" marking on nav links — Webflow's .w--current
// famously misses collection pages and folder parents.
//
// USAGE
//   <nav data-sdx-current-nav>…</nav>            exact path match
//   <nav data-sdx-current-nav="partial">…</nav>  also mark section parents
//                                                (/blog matches /blog/my-post)
//
// Matching links get aria-current="page" + .is-current (parents matched in
// partial mode get .is-current-parent instead).

import { register } from '../core/registry.js';
import { readAttr, attrSelectors, eachNew } from '../core/attrs.js';

const SELECTORS = attrSelectors('current-nav');

const normalize = (path: string) => path.replace(/\/+$/, '') || '/';

export function initCurrentNav(root?: ParentNode): void {
  eachNew(root, SELECTORS.join(','), 'current-nav', (nav) => {
    const partial = readAttr(nav, 'current-nav') === 'partial';
    const here = normalize(window.location.pathname);

    nav.querySelectorAll<HTMLAnchorElement>('a[href]').forEach((a) => {
      let url: URL;
      try { url = new URL(a.href, window.location.href); } catch (_) { return; }
      if (url.hostname !== window.location.hostname) return;
      // A same-page fragment link points at a SECTION, not a page — marking it
      // aria-current="page" would be wrong (that's scrollspy's job).
      const path = normalize(url.pathname);
      if (url.hash && path === here) return;

      if (path === here) {
        a.setAttribute('aria-current', 'page');
        a.classList.add('is-current');
      } else if (partial && path !== '/' && here.startsWith(`${path}/`)) {
        a.classList.add('is-current-parent');
      }
    });
  });
}

register('current-nav', initCurrentNav, SELECTORS);
