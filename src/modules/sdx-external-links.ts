// modules/sdx-external-links.ts
// Outbound links open in a new tab with safe rel attributes — site-wide,
// one attribute.
//
// USAGE
//   <body data-sdx-external>            all outbound links in the page
//   <div data-sdx-external>…</div>      just within this container
//
// External = absolute http(s) link to a different hostname. Adds
// target="_blank" rel="noopener noreferrer" + .is-external. Opt out per
// link with data-sdx-external-skip.

import { register } from '../core/registry.js';
import { attrSelectors, eachNew } from '../core/attrs.js';

const SELECTORS = attrSelectors('external');

export function initExternalLinks(root?: ParentNode): void {
  eachNew(root, SELECTORS.join(','), 'external', (container) => {
    container.querySelectorAll<HTMLAnchorElement>('a[href^="http"]').forEach((a) => {
      if (a.hasAttribute('data-sdx-external-skip')) return;
      let host = '';
      try { host = new URL(a.href).hostname; } catch (_) { return; }
      if (!host || host === window.location.hostname) return;

      if (!a.target) a.target = '_blank';
      const rel = new Set((a.getAttribute('rel') || '').split(/\s+/).filter(Boolean));
      rel.add('noopener');
      rel.add('noreferrer');
      a.setAttribute('rel', [...rel].join(' '));
      a.classList.add('is-external');
    });
  });
}

register('external-links', initExternalLinks, SELECTORS);
