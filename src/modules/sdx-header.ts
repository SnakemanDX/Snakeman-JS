// modules/sdx-header.ts
// Scroll-direction-aware header: hide it on the way down, bring it back on
// the way up (or shrink it past a threshold). CSS owns the animation.
//
// USAGE
//   <nav class="nav" data-sdx-header="hide">…</nav>    gets .is-hidden scrolling down
//   <nav class="nav" data-sdx-header="shrink">…</nav>  gets .is-shrunk past threshold
//   data-sdx-header-threshold="120"                    px before it engages (default 80)
//
// Suggested CSS:
//   .nav { transition: translate .3s; }
//   .nav.is-hidden { translate: 0 -100%; }

import { register } from '../core/registry.js';
import { readAttr, attrSelectors, eachNew } from '../core/attrs.js';

const SELECTORS = attrSelectors('header');

export function initHeader(root?: ParentNode): void {
  eachNew(root, SELECTORS.join(','), 'header', (el) => {
    const mode = (readAttr(el, 'header') || 'hide').toLowerCase();
    const threshold = parseFloat(readAttr(el, 'header-threshold') || '80');

    let lastY = window.scrollY;
    let ticking = false;

    const update = () => {
      ticking = false;
      const y = window.scrollY;

      if (mode === 'shrink') {
        el.classList.toggle('is-shrunk', y > threshold);
      } else {
        const goingDown = y > lastY;
        if (y <= threshold) {
          el.classList.remove('is-hidden');
        } else if (goingDown && y - lastY > 2) {
          el.classList.add('is-hidden');
        } else if (!goingDown && lastY - y > 2) {
          el.classList.remove('is-hidden');
        }
      }
      lastY = y;
    };

    window.addEventListener('scroll', () => {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(update);
      }
    }, { passive: true });
    update();
  });
}

register('header', initHeader, SELECTORS);
