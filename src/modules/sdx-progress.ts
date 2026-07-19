// modules/sdx-progress.ts
// Reading-progress bar: how far down the page (or a specific article) the
// reader is, exposed as width + a CSS custom property.
//
// USAGE
//   <div class="read-progress" data-sdx-progress></div>          whole page
//   <div class="read-progress" data-sdx-progress="#post"></div>  just that element
//
// The element gets style.width = N% and --sdx-progress: N% (use either).
// Position/height/color are yours: e.g.
//   .read-progress { position: fixed; top: 0; left: 0; height: 3px; background: #f82929; }

import { register } from '../core/registry.js';
import { readAttr, attrSelectors, eachNew } from '../core/attrs.js';

const SELECTORS = attrSelectors('progress');

export function initProgress(root?: ParentNode): void {
  eachNew(root, SELECTORS.join(','), 'progress', (bar) => {
    const targetSel = readAttr(bar, 'progress');
    const target = targetSel ? document.querySelector<HTMLElement>(targetSel) : null;

    let ticking = false;
    const update = () => {
      ticking = false;
      let pct: number;
      if (target) {
        const rect = target.getBoundingClientRect();
        const total = rect.height - window.innerHeight;
        pct = total > 0 ? Math.min(1, Math.max(0, -rect.top / total)) : 1;
      } else {
        const max = document.documentElement.scrollHeight - window.innerHeight;
        pct = max > 0 ? window.scrollY / max : 0;
      }
      const v = `${(pct * 100).toFixed(2)}%`;
      bar.style.width = v;
      bar.style.setProperty('--sdx-progress', v);
    };

    window.addEventListener('scroll', () => {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(update);
      }
    }, { passive: true });
    window.addEventListener('resize', update);
    update();
  });
}

register('progress', initProgress, SELECTORS);
