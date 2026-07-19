// modules/sdx-anchor.ts
// Smooth anchor scrolling with a fixed-header offset — every Webflow site
// with a sticky nav has anchors that land underneath it. One attribute fixes
// the whole page.
//
// USAGE (on <body> or any container — applies to a[href^="#"] inside it)
//   <body data-sdx-anchor-offset="80">          fixed offset in px
//   <body data-sdx-anchor-offset="auto:.nav">   measure that element live
//
// Handles clicks AND the initial #hash on page load. Respects
// prefers-reduced-motion (instant jump). Sets scroll-margin-top on targets as
// a belt-and-braces so browser-native jumps (find-in-page etc.) offset too.

import { register } from '../core/registry.js';
import { readAttr, attrSelectors, eachNew } from '../core/attrs.js';

const SELECTORS = attrSelectors('anchor-offset');

function resolveOffset(container: HTMLElement): number {
  const spec = (readAttr(container, 'anchor-offset') || '').trim();
  if (spec.startsWith('auto:')) {
    const el = document.querySelector<HTMLElement>(spec.slice(5).trim());
    return el ? el.offsetHeight + 12 : 0;
  }
  return parseFloat(spec) || 0;
}

function scrollToTarget(container: HTMLElement, target: HTMLElement, smooth: boolean): void {
  const offset = resolveOffset(container);
  const top = target.getBoundingClientRect().top + window.scrollY - offset;
  window.scrollTo({
    top,
    behavior: smooth && !matchMedia('(prefers-reduced-motion: reduce)').matches
      ? 'smooth'
      : 'auto',
  });
}

export function initAnchor(root?: ParentNode): void {
  eachNew(root, SELECTORS.join(','), 'anchor', (container) => {
    container.addEventListener('click', (e) => {
      const link = (e.target as Element).closest?.<HTMLAnchorElement>('a[href^="#"]');
      if (!link || link.getAttribute('href') === '#') return;
      const target = document.getElementById(decodeURIComponent(link.hash.slice(1)));
      if (!target) return;
      e.preventDefault();
      scrollToTarget(container, target, true);
      try { history.replaceState(null, '', link.hash); } catch (_) { /* noop */ }
    });

    // Native jumps (find-in-page, back/forward to a hash) offset too.
    const offset = resolveOffset(container);
    if (offset > 0) {
      container.querySelectorAll<HTMLElement>('[id]').forEach((el) => {
        el.style.scrollMarginTop = `${offset}px`;
      });
    }

    // Landing directly on /page#section
    if (window.location.hash) {
      const target = document.getElementById(decodeURIComponent(window.location.hash.slice(1)));
      if (target) setTimeout(() => scrollToTarget(container, target, false), 0);
    }
  });
}

register('anchor', initAnchor, SELECTORS);
