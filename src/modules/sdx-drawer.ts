// modules/sdx-drawer.ts
// Nav drawer toggle. Ported from global-behaviors.js — contract unchanged.
//
// USAGE
//   <button data-drawer-toggle="main-nav">☰</button>
//   <nav class="nav__drawer" data-drawer="main-nav">…</nav>
//
// Escape closes any open drawer whose toggle is resolvable by id.
// Stands down when the real global-behaviors.js owns the page.

import { register } from '../core/registry.js';
import { eachNew } from '../core/attrs.js';
import { mtekActive } from '../core/coexist.js';

export function toggleDrawer(
  drawer: HTMLElement,
  toggle?: HTMLElement | null,
  forceState?: boolean
): void {
  const isOpen = drawer.classList.contains('is-open');
  const willOpen = forceState !== undefined && forceState !== null ? !!forceState : !isOpen;

  drawer.classList.toggle('is-open', willOpen);
  drawer.setAttribute('aria-hidden', String(!willOpen));
  if (toggle) toggle.setAttribute('aria-expanded', String(willOpen));
}

let delegated = false;

export function initDrawer(root?: ParentNode): void {
  if (mtekActive()) return;

  if (!delegated) {
    delegated = true;

    document.addEventListener('click', (e) => {
      const toggle = (e.target as Element).closest?.<HTMLElement>('[data-drawer-toggle]');
      if (!toggle) return;
      e.preventDefault();
      const id = toggle.getAttribute('data-drawer-toggle');
      const drawer = document.querySelector<HTMLElement>(`[data-drawer="${id}"]`);
      if (drawer) toggleDrawer(drawer, toggle);
    });

    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      document.querySelectorAll<HTMLElement>('.nav__drawer.is-open').forEach((drawer) => {
        const id = drawer.getAttribute('data-drawer');
        const toggle = id
          ? document.querySelector<HTMLElement>(`[data-drawer-toggle="${id}"]`)
          : null;
        toggleDrawer(drawer, toggle, false);
      });
    });
  }

  eachNew(root, '.nav__drawer', 'drawer', (drawer) => {
    drawer.setAttribute('aria-hidden', 'true');
    drawer.setAttribute('data-mtek-init', 'sdx');
  });

  eachNew(root, '[data-drawer-toggle]', 'drawer-toggle', (toggle) => {
    toggle.setAttribute('aria-expanded', 'false');
    const id = toggle.getAttribute('data-drawer-toggle');
    if (id) toggle.setAttribute('aria-controls', id);
    toggle.setAttribute('data-mtek-init', 'sdx');
  });
}

register('drawer', initDrawer, ['.nav__drawer', '[data-drawer-toggle]']);
