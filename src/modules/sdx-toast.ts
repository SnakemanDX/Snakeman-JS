// modules/sdx-toast.ts
// Toast notifications + the animated dismiss family (alert, banner).
// Ported from global-behaviors.js — markup contract unchanged (pairs with
// M-Tek CSS: .toast-stack, .toast, .toast__icon/__body/__close, .alert, .banner).
//
// USAGE (attribute)
//   <button data-toast="Saved!" data-toast-variant="success"
//           data-toast-duration="4000" data-toast-position="tr">Save</button>
//   .toast__close / .alert__close / .banner__close buttons dismiss (delegated).
//
// USAGE (JS)
//   SDX.toast({ message, variant: 'success|warning|danger|info', duration, position: 'tr|tl|br|bl', icon })
//   SDX.dismissToast(el) / SDX.dismissAlert(el) / SDX.dismissBanner(el)
//
// Stands down when the real global-behaviors.js owns the page (see core/coexist).

import { register } from '../core/registry.js';
import { mtekActive } from '../core/coexist.js';

/* eslint-disable @typescript-eslint/no-explicit-any */

export interface ToastOptions {
  message: string;
  variant?: 'success' | 'warning' | 'danger' | 'info' | string;
  duration?: number;
  position?: string;
  icon?: string;
}

const TOAST_ICONS: Record<string, string> = {
  success: '✓',
  warning: '!',
  danger: '✕',
  info: 'i',
};

function ensureToastStack(position?: string): HTMLElement {
  const pos = position || 'tr';
  let stack = document.querySelector<HTMLElement>(`.toast-stack[data-position="${pos}"]`);
  if (stack) return stack;
  stack = document.createElement('div');
  stack.className = 'toast-stack';
  stack.setAttribute('data-position', pos);
  stack.setAttribute('role', 'region');
  stack.setAttribute('aria-label', 'Notifications');
  stack.setAttribute('aria-live', 'polite');
  document.body.appendChild(stack);
  return stack;
}

export function showToast(opts: ToastOptions): HTMLElement | null {
  if (!opts || !opts.message) return null;
  const stack = ensureToastStack(opts.position);

  const toast = document.createElement('div');
  toast.className = 'toast';
  if (opts.variant) toast.setAttribute('data-variant', opts.variant);
  toast.setAttribute('role', opts.variant === 'danger' ? 'alert' : 'status');

  const iconChar = opts.icon || TOAST_ICONS[opts.variant || ''] || '';
  toast.innerHTML =
    `<span class="toast__icon" aria-hidden="true">${iconChar}</span>` +
    `<span class="toast__body"></span>` +
    `<button class="toast__close" aria-label="Dismiss">×</button>`;
  toast.querySelector('.toast__body')!.textContent = opts.message;

  stack.appendChild(toast);

  const duration = opts.duration != null ? opts.duration : 4000;
  if (duration > 0) {
    (toast as any)._timeout = setTimeout(() => dismissToast(toast), duration);
  }
  return toast;
}

export function dismissToast(toast: HTMLElement): void {
  if ((toast as any)._timeout) clearTimeout((toast as any)._timeout);
  toast.classList.add('is-closing');
  const remove = () => toast.remove();
  toast.addEventListener('animationend', remove, { once: true });
  setTimeout(remove, 400); // fallback if animation is disabled
}

/** Animated dismissal for .alert (same family, shorter fallback). */
export function dismissAlert(alertEl: HTMLElement): void {
  if (alertEl.classList.contains('is-closing')) return;
  alertEl.classList.add('is-closing');
  const remove = () => alertEl.remove();
  alertEl.addEventListener('animationend', remove, { once: true });
  setTimeout(remove, 300);
}

/** Animated dismissal for .banner. */
export function dismissBanner(banner: HTMLElement): void {
  if (banner.classList.contains('is-closing')) return;
  banner.classList.add('is-closing');
  const remove = () => banner.remove();
  banner.addEventListener('animationend', remove, { once: true });
  setTimeout(remove, 300);
}

let delegated = false;

export function initToast(_root?: ParentNode): void {
  if (delegated || mtekActive()) return;
  delegated = true;

  document.addEventListener('click', (e) => {
    const target = e.target as Element;

    const trigger = target.closest?.('[data-toast]');
    if (trigger) {
      showToast({
        message: trigger.getAttribute('data-toast') || '',
        variant: trigger.getAttribute('data-toast-variant') || undefined,
        duration: parseInt(trigger.getAttribute('data-toast-duration') || '', 10) || 4000,
        position: trigger.getAttribute('data-toast-position') || undefined,
      });
      return;
    }

    const toastClose = target.closest?.('.toast__close');
    if (toastClose) {
      const toast = toastClose.closest<HTMLElement>('.toast');
      if (toast) dismissToast(toast);
      return;
    }

    const alertClose = target.closest?.('.alert__close');
    if (alertClose) {
      const alertEl = alertClose.closest<HTMLElement>('.alert');
      if (alertEl) dismissAlert(alertEl);
      return;
    }

    const bannerClose = target.closest?.('.banner__close');
    if (bannerClose) {
      const bannerEl = bannerClose.closest<HTMLElement>('.banner');
      if (bannerEl) dismissBanner(bannerEl);
    }
  });
}

register('toast', initToast, []);

// API on the shared global — supa-form's success/error toast attrs route here
// automatically (it checks SupaBind.toast, which is this same object).
if (typeof window !== 'undefined') {
  window.SDX = window.SDX || {};
  (window.SDX as any).toast = showToast;
  (window.SDX as any).dismissToast = dismissToast;
  (window.SDX as any).dismissAlert = dismissAlert;
  (window.SDX as any).dismissBanner = dismissBanner;
}
