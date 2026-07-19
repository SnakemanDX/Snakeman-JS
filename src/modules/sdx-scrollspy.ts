// modules/sdx-scrollspy.ts
// Section-aware navigation: as the reader scrolls, the nav link whose section
// is on screen gets .is-active + aria-current. (This replaces the hand-rolled
// glue script pages like components.html carried.)
//
// USAGE
//   <nav data-sdx-scrollspy>
//     <a href="#intro">Intro</a>
//     <a href="#pricing">Pricing</a>
//   </nav>
//
//   data-sdx-scrollspy-margin="-20% 0px -70% 0px"   IO rootMargin (default shown —
//                                                   "active" = section in the upper
//                                                   third of the viewport)
//   data-sdx-scrollspy-class="is-current"           class override

import { register } from '../core/registry.js';
import { readAttr, attrSelectors, eachNew } from '../core/attrs.js';

const SELECTORS = attrSelectors('scrollspy');

export function initScrollspy(root?: ParentNode): void {
  eachNew(root, SELECTORS.join(','), 'scrollspy', (nav) => {
    const links = Array.from(nav.querySelectorAll<HTMLAnchorElement>('a[href^="#"]'));
    if (!links.length || typeof IntersectionObserver === 'undefined') return;

    const className = readAttr(nav, 'scrollspy-class') || 'is-active';
    const rootMargin = readAttr(nav, 'scrollspy-margin') || '-20% 0px -70% 0px';

    const sections = links
      .map((a) => document.getElementById(decodeURIComponent(a.hash.slice(1))))
      .filter((s): s is HTMLElement => !!s);
    if (!sections.length) return;

    const setActive = (id: string) => {
      links.forEach((a) => {
        const active = a.hash === `#${id}`;
        a.classList.toggle(className, active);
        if (active) a.setAttribute('aria-current', 'true');
        else a.removeAttribute('aria-current');
      });
    };

    const spy = new IntersectionObserver((entries) => {
      entries.forEach((e) => { if (e.isIntersecting) setActive(e.target.id); });
    }, { rootMargin });
    sections.forEach((s) => spy.observe(s));

    setActive((window.location.hash || `#${sections[0].id}`).slice(1));
  });
}

register('scrollspy', initScrollspy, SELECTORS);
