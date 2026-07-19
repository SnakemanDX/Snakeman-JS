// modules/sdx-modal.ts
// Modal on native <dialog class="modal"> (class-only fallback for divs).
// Ported from global-behaviors.js — contract unchanged (pairs with M-Tek CSS).
//
// USAGE
//   <button data-modal-open="signup">Sign up</button>
//   <dialog class="modal" data-modal="signup">
//     …<button data-modal-close>Close</button>
//   </dialog>
//
// Native showModal() gives focus trap + inert outside content for free.
// Backdrop click closes; Escape animates out (cancel intercepted); focus
// returns to the opening trigger on close.
//
// JS API: SDX.openModal(el) / SDX.closeModal(el)
// Stands down when the real global-behaviors.js owns the page.

import { register } from '../core/registry.js';
import { eachNew } from '../core/attrs.js';
import { mtekActive } from '../core/coexist.js';
import { FOCUSABLE_SELECTOR } from '../core/focus.js';

type DialogLike = HTMLElement & { showModal?: () => void; close?: () => void };

// Track the element that opened the modal so we can restore focus on close.
// Scroll lock is handled in CSS via `body:has(dialog.modal[open])`.
let lastTrigger: HTMLElement | null = null;

export function openModal(modal: DialogLike): void {
  if (modal.classList.contains('is-open')) return;

  if (typeof modal.showModal === 'function') {
    try { modal.showModal(); }
    catch (_) { /* already open or detached */ }
  } else {
    modal.setAttribute('open', '');
    modal.setAttribute('aria-hidden', 'false');
  }

  // Flip to the animated-in state on the next frame so CSS can transition.
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      modal.classList.add('is-open');
    });
  });

  // Refine the focus landing spot to our intended first element.
  const first = modal.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
  if (first) first.focus();
}

export function closeModal(modal: DialogLike): void {
  if (modal.classList.contains('is-closing')) return;
  if (!modal.classList.contains('is-open') && !modal.hasAttribute('open')) return;

  modal.classList.remove('is-open');
  modal.classList.add('is-closing');

  const finalize = () => {
    modal.classList.remove('is-closing');
    if (typeof modal.close === 'function') {
      try { modal.close(); } catch (_) { /* noop */ }
    } else {
      modal.removeAttribute('open');
      modal.setAttribute('aria-hidden', 'true');
    }
    if (lastTrigger && typeof lastTrigger.focus === 'function') {
      lastTrigger.focus();
      lastTrigger = null;
    }
  };

  let done = false;
  const onEnd = (e: TransitionEvent) => {
    if (done) return;
    if (e && e.target !== modal && !modal.contains(e.target as Node)) return;
    done = true;
    modal.removeEventListener('transitionend', onEnd);
    finalize();
  };
  modal.addEventListener('transitionend', onEnd);
  // Safety net in case transitionend never fires (reduced motion, etc.)
  setTimeout(() => { if (!done) { done = true; finalize(); } }, 320);
}

let delegated = false;

export function initModal(root?: ParentNode): void {
  if (mtekActive()) return;

  if (!delegated) {
    delegated = true;

    document.addEventListener('click', (e) => {
      const target = e.target as Element;

      const opener = target.closest?.<HTMLElement>('[data-modal-open]');
      if (opener) {
        e.preventDefault();
        const id = opener.getAttribute('data-modal-open');
        const modal = document.querySelector<HTMLElement>(`[data-modal="${id}"]`);
        if (modal) {
          lastTrigger = opener;
          openModal(modal);
        }
        return;
      }

      const closer = target.closest?.('[data-modal-close]');
      if (closer) {
        e.preventDefault();
        const modal = closer.closest<HTMLElement>('.modal');
        if (modal) closeModal(modal);
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        // Match [open] dialogs too — .is-open lags two rAFs behind showModal(),
        // so an immediate Escape (or a synthetic one, which never triggers the
        // native cancel path) would otherwise slip through.
        document.querySelectorAll<HTMLElement>('.modal.is-open, dialog.modal[open]')
          .forEach(closeModal);
      }
    });
  }

  // ⭐ Trigger engine (Phase 4): auto-open on exit-intent / scroll-depth /
  // delay, with frequency capping. A marketing-popup tool in four attributes.
  //
  //   <dialog class="modal" data-modal="newsletter"
  //           data-sdx-modal-trigger="exit, scroll:60, delay:20s"
  //           data-sdx-modal-frequency="7d">   <!-- or "once" | "session" -->
  //
  // Any listed trigger fires first-wins; the others disarm. Frequency records
  // only on auto-open — manual data-modal-open clicks always work. Events:
  // sdx-modal:auto-open {trigger} on the modal.
  eachNew(root, '[data-sdx-modal-trigger]', 'modal-trigger', (modal) => {
    armTriggers(modal);
  });

  // Per-element wiring (backdrop click, cancel intercept, ARIA fallback).
  eachNew(root, '.modal', 'modal', (modal) => {
    // Native <dialog> sets role/aria-modal itself; the div fallback needs both.
    if (modal.tagName !== 'DIALOG') {
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      modal.setAttribute('aria-hidden', 'true');
    }

    // Close on backdrop (the dialog element itself, not its children).
    modal.addEventListener('click', (event) => {
      if (event.target === modal) closeModal(modal);
    });

    // Intercept Esc's native cancel so we can animate out instead of snapping.
    modal.addEventListener('cancel', (event) => {
      event.preventDefault();
      closeModal(modal);
    });

    // Late-loading global-behaviors.js must skip elements we already wired.
    modal.setAttribute('data-mtek-init', 'sdx');
  });
}

// ─── Trigger engine internals ───────────────────────────────────

function armTriggers(modal: HTMLElement): void {
  const spec = modal.getAttribute('data-sdx-modal-trigger') || '';
  const frequency = modal.getAttribute('data-sdx-modal-frequency') || '';
  const id = modal.getAttribute('data-modal') || modal.id || 'anon';
  const seenKey = `sdx-modal-seen:${id}`;

  if (frequencyBlocked(seenKey, frequency)) return;

  const disarmers: (() => void)[] = [];
  let fired = false;

  const fire = (trigger: string) => {
    if (fired) return;
    fired = true;
    disarmers.forEach(fn => fn());
    recordSeen(seenKey, frequency);
    openModal(modal);
    modal.dispatchEvent(new CustomEvent('sdx-modal:auto-open', {
      bubbles: true,
      detail: { trigger },
    }));
  };

  for (const raw of spec.split(',')) {
    const part = raw.trim().toLowerCase();
    if (!part) continue;

    if (part === 'exit') {
      // Desktop exit intent: pointer leaves through the top of the viewport.
      const onOut = (e: MouseEvent) => {
        if (!e.relatedTarget && e.clientY <= 0) fire('exit');
      };
      document.addEventListener('mouseout', onOut);
      disarmers.push(() => document.removeEventListener('mouseout', onOut));

    } else if (part.startsWith('scroll:')) {
      const pct = parseFloat(part.slice(7)) || 50;
      const onScroll = () => {
        const max = document.documentElement.scrollHeight - window.innerHeight;
        if (max <= 0) return;
        if ((window.scrollY / max) * 100 >= pct) fire(`scroll:${pct}`);
      };
      window.addEventListener('scroll', onScroll, { passive: true });
      disarmers.push(() => window.removeEventListener('scroll', onScroll));
      onScroll(); // already past the depth on load

    } else if (part.startsWith('delay:')) {
      const t = setTimeout(() => fire(part), parseDuration(part.slice(6)));
      disarmers.push(() => clearTimeout(t));
    }
  }
}

function frequencyBlocked(key: string, frequency: string): boolean {
  if (!frequency) return false;
  try {
    if (frequency === 'session') return sessionStorage.getItem(key) === '1';
    const until = parseInt(localStorage.getItem(key) || '0', 10);
    return until > 0 && Date.now() < until;
  } catch (_) { return false; }
}

function recordSeen(key: string, frequency: string): void {
  if (!frequency) return;
  try {
    if (frequency === 'session') {
      sessionStorage.setItem(key, '1');
    } else if (frequency === 'once') {
      localStorage.setItem(key, String(Date.now() + 100 * 365 * 864e5));
    } else {
      localStorage.setItem(key, String(Date.now() + parseDuration(frequency)));
    }
  } catch (_) { /* blocked */ }
}

/** "8s" | "500ms" | "20m" | "12h" | "7d" | bare ms number */
function parseDuration(s: string): number {
  const m = s.trim().match(/^(\d+(?:\.\d+)?)(ms|s|m|h|d)?$/);
  if (!m) return 0;
  const n = parseFloat(m[1]);
  const unit = { ms: 1, s: 1e3, m: 6e4, h: 36e5, d: 864e5 }[m[2] || 'ms'] || 1;
  return n * unit;
}

register('modal', initModal, ['.modal', '[data-sdx-modal-trigger]']);

if (typeof window !== 'undefined') {
  window.SDX = window.SDX || {};
  (window.SDX as any).openModal = openModal;
  (window.SDX as any).closeModal = closeModal;
}
