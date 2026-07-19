// core/coexist.ts
// Coexistence guard for the component lane (SCOPE.md Phase 3).
//
// global-behaviors.js stays a shippable standalone at the M-Tek root, and some
// pages load BOTH it and this bundle (data.html does today). When the real
// global-behaviors.js is live it owns the components — our Lane B modules
// stand down entirely so clicks aren't double-handled.
//
// Detection: global-behaviors.js sets window.MTek with an init() function.
// When THIS bundle owns the components, the entry aliases window.MTek to the
// shared SDX object and stamps `__sdx` on it — so the check below only matches
// the genuine article.
//
// Load-order note: this works when global-behaviors.js loads BEFORE the bundle
// (the existing convention on every M-Tek page). Loading it after would
// double-bind the delegated handlers — don't do that.

export function mtekActive(): boolean {
  if (typeof window === 'undefined') return false;
  const M = (window as any).MTek;
  return !!(M && typeof M.init === 'function' && !M.__sdx);
}
