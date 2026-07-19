// utils/debounce.js
// Tiny debounce + throttle. Both return a wrapped fn with a .cancel() method
// that clears any pending invocation — useful for module teardown.

export function debounce(fn, ms) {
  let t = null;
  const wrapped = (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
  wrapped.cancel = () => { clearTimeout(t); t = null; };
  return wrapped;
}

export function throttle(fn, ms) {
  let last = 0;
  let pending = null;
  let lastArgs = null;
  const wrapped = (...args) => {
    const now = Date.now();
    const remaining = ms - (now - last);
    lastArgs = args;
    if (remaining <= 0) {
      last = now;
      fn(...args);
    } else if (!pending) {
      pending = setTimeout(() => {
        last = Date.now();
        pending = null;
        fn(...lastArgs);
      }, remaining);
    }
  };
  wrapped.cancel = () => { clearTimeout(pending); pending = null; };
  return wrapped;
}
