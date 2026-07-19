// modules/sdx-popover.ts
// Popover / dropdown menu with viewport-aware placement flipping.
// Ported from global-behaviors.js — contract unchanged (pairs with M-Tek CSS:
// .popover, .popover__panel, .popover__item, is-open, data-placement).
//
// USAGE
//   <div class="popover">
//     <button data-popover-trigger="menu-1">Options</button>
//     <div class="popover__panel" data-popover-panel data-placement="bottom-start">
//       <button class="popover__item">…</button>
//     </div>
//   </div>
//
// Click outside closes; clicking a .popover__item closes its host popover
// first so the item's own action (modal, toast, nav) still runs.
// JS API: SDX.togglePopover(el)
// Stands down when the real global-behaviors.js owns the page.

import { register } from '../core/registry.js';
import { eachNew } from '../core/attrs.js';
import { mtekActive } from '../core/coexist.js';

export function togglePopover(popover: HTMLElement): void {
  const willOpen = !popover.classList.contains('is-open');
  document.querySelectorAll<HTMLElement>('.popover.is-open').forEach((p) => {
    if (p !== popover) p.classList.remove('is-open');
  });

  if (willOpen) {
    // Pick the final placement BEFORE adding .is-open so the panel animates
    // in at the correct position instead of jumping after measurement.
    flipPopoverIfNeeded(popover);
    popover.classList.add('is-open');
  } else {
    popover.classList.remove('is-open');
  }

  const trigger = popover.querySelector<HTMLElement>('[data-popover-trigger]');
  if (trigger) trigger.setAttribute('aria-expanded', String(willOpen));
}

// Measure the panel and flip placement if it would overflow the viewport.
// Persists the chosen placement on data-placement so CSS handles positioning.
function flipPopoverIfNeeded(popover: HTMLElement): void {
  const panel = popover.querySelector<HTMLElement & { _originalPlacement?: string }>('.popover__panel');
  if (!panel) return;

  if (!('_originalPlacement' in panel)) {
    panel._originalPlacement = panel.getAttribute('data-placement') || 'bottom-start';
  }
  // Reset to baseline and force layout so the measurement reflects it.
  panel.setAttribute('data-placement', panel._originalPlacement!);
  void panel.offsetHeight;

  const rect = panel.getBoundingClientRect();
  const triggerRect = popover.getBoundingClientRect();
  const vw = document.documentElement.clientWidth;
  const vh = document.documentElement.clientHeight;
  const pad = 8;

  const parts = panel._originalPlacement!.split('-'); // ['bottom','start']
  let vertical = parts[0];
  let horizontal = parts[1] || 'start';

  if (vertical === 'bottom' && rect.bottom > vh - pad &&
      triggerRect.top - rect.height - pad >= 0) {
    vertical = 'top';
  } else if (vertical === 'top' && rect.top < pad &&
             triggerRect.bottom + rect.height + pad <= vh) {
    vertical = 'bottom';
  }

  if (horizontal === 'start' && rect.right > vw - pad) {
    horizontal = 'end';
  } else if (horizontal === 'end' && rect.left < pad) {
    horizontal = 'start';
  }

  panel.setAttribute('data-placement', `${vertical}-${horizontal}`);
}

let delegated = false;

export function initPopover(root?: ParentNode): void {
  if (mtekActive()) return;

  if (!delegated) {
    delegated = true;

    document.addEventListener('click', (e) => {
      const target = e.target as Element;

      // Item clicked: close its host first so the item's own behavior
      // (handled by other modules' listeners) still runs.
      const item = target.closest?.('.popover__item');
      if (item) {
        const host = item.closest<HTMLElement>('.popover');
        if (host) host.classList.remove('is-open');
        // fall through — do not return
      }

      const trigger = target.closest?.<HTMLElement>('[data-popover-trigger]');
      if (trigger) {
        e.preventDefault();
        e.stopPropagation();
        const popover = trigger.closest<HTMLElement>('.popover');
        if (popover) togglePopover(popover);
        return;
      }

      // Click outside closes all open popovers.
      if (!target.closest?.('.popover')) {
        document.querySelectorAll<HTMLElement>('.popover.is-open').forEach((p) => {
          p.classList.remove('is-open');
        });
      }
    });
  }

  eachNew(root, '.popover', 'popover', (popover) => {
    const trigger = popover.querySelector<HTMLElement>('[data-popover-trigger]');
    const panel = popover.querySelector<HTMLElement>('[data-popover-panel]');
    if (trigger) {
      trigger.setAttribute('aria-expanded', 'false');
      trigger.setAttribute('aria-haspopup', 'menu');
    }
    if (panel && trigger) {
      const id = panel.id || trigger.getAttribute('data-popover-trigger') || '';
      if (!panel.id && id) panel.id = id;
      if (id) trigger.setAttribute('aria-controls', id);
    }
    popover.setAttribute('data-mtek-init', 'sdx');
  });
}

register('popover', initPopover, ['.popover']);

if (typeof window !== 'undefined') {
  window.SDX = window.SDX || {};
  (window.SDX as any).togglePopover = togglePopover;
}
