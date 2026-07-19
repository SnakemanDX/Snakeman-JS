// core/dom-ready.js
// Run a callback once the DOM is ready. If it's already past that, runs synchronously.

export function onReady(fn) {
  if (typeof document === 'undefined') return;
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', fn, { once: true });
  } else {
    fn();
  }
}
