// modules/supa-auth.js
// Show / hide elements based on auth state and role membership.
// Uses your Supabase client at window.supa via core/auth.js.
//
// USAGE
//   <div data-supa-auth="signed-in">Hello, signed-in user.</div>
//   <div data-supa-auth="signed-out">Please <a href="/login">sign in</a>.</div>
//
//   <button data-supa-role="admin">Admin only</button>
//   <button data-supa-role="admin,editor">Admin OR editor</button>
//   <button data-supa-role="admin" data-supa-role-mode="all">Must have admin AND every other listed role</button>
//
//   data-supa-auth and data-supa-role can combine on the same element. An element
//   stays hidden if EITHER condition fails.
//
// The element is toggled via the `hidden` attribute, so it disappears completely
// from layout (better than just visibility:hidden which still takes space).
//
// Re-evaluates automatically when auth state changes (sign in / sign out).

import { getAuthState, onAuthChange } from '../core/auth.js';
import { register, initAll } from '../core/registry.js';
import { logger } from '../core/logger.js';

const SELECTORS = '[data-supa-auth], [data-supa-role]';

let authStateCache = null;
let subscribed = false;

export function initAuthGate(root) {
  // First pass: hide all gated elements until we know the auth state. Avoids
  // a flash of admin-only UI for signed-out users.
  (root || document)
    .querySelectorAll(`${SELECTORS}:not([data-supa-init])`)
    .forEach(el => {
      el.hidden = true;
      el.setAttribute('data-supa-init', 'auth');
    });

  // Subscribe to auth changes once. Each change re-evaluates every gated element.
  if (!subscribed) {
    subscribed = true;
    onAuthChange(state => {
      authStateCache = state;
      reevaluateAll();
    });
  }

  // Kick off initial evaluation.
  evaluate(root);
}

async function evaluate(root) {
  try {
    authStateCache = authStateCache || (await getAuthState());
  } catch (err) {
    logger.warn('auth: failed to read state', err);
    return;
  }

  (root || document).querySelectorAll(SELECTORS).forEach(el => {
    el.hidden = !shouldShow(el, authStateCache);
  });
}

function reevaluateAll() {
  document.querySelectorAll(SELECTORS).forEach(el => {
    el.hidden = !shouldShow(el, authStateCache);
  });
}

function shouldShow(el, state) {
  const authReq = el.getAttribute('data-supa-auth');
  const roleReq = el.getAttribute('data-supa-role');
  const mode = el.getAttribute('data-supa-role-mode') || 'any'; // 'any' | 'all'

  if (authReq === 'signed-in' && !state.isSignedIn) return false;
  if (authReq === 'signed-out' && state.isSignedIn) return false;

  if (roleReq) {
    const required = roleReq.split(',').map(r => r.trim()).filter(Boolean);
    const userRoles = state.roles || [];
    const hasMatch = mode === 'all'
      ? required.every(r => userRoles.includes(r))
      : required.some(r => userRoles.includes(r));
    if (!hasMatch) return false;
  }

  return true;
}

register('auth-gate', initAuthGate, [
  '[data-supa-auth]',
  '[data-supa-role]',
]);
