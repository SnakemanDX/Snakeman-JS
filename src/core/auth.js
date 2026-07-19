// core/auth.js
// Auth state read from window.supa (the user's Supabase client).
// Exposes a uniform { isSignedIn, user, roles } shape regardless of where
// roles live (we look in app_metadata.roles, then user_metadata.roles, then
// a top-level role field — covers the most common patterns).

import { logger } from './logger.js';

/**
 * @typedef {Object} AuthState
 * @property {boolean} isSignedIn
 * @property {{ id: string, email?: string, [key: string]: any } | null} user
 * @property {string[]} roles
 */

/** @returns {Promise<AuthState>} */
export async function getAuthState() {
  const supa = getSupaClient();
  if (!supa) {
    return { isSignedIn: false, user: null, roles: [] };
  }
  try {
    const { data, error } = await supa.auth.getUser();
    if (error || !data?.user) {
      return { isSignedIn: false, user: null, roles: [] };
    }
    const user = data.user;
    return {
      isSignedIn: true,
      user,
      roles: extractRoles(user),
    };
  } catch (err) {
    logger.warn('getAuthState failed', err);
    return { isSignedIn: false, user: null, roles: [] };
  }
}

/**
 * Subscribe to auth state changes. Returns an unsubscribe function.
 * @param {(state: AuthState) => void} fn
 * @returns {() => void}
 */
export function onAuthChange(fn) {
  const supa = getSupaClient();
  if (!supa) return () => {};
  const { data } = supa.auth.onAuthStateChange(async () => {
    fn(await getAuthState());
  });
  return () => data?.subscription?.unsubscribe?.();
}

export async function signIn({ email, password }) {
  const supa = getSupaClient(true);
  return supa.auth.signInWithPassword({ email, password });
}

export async function signOut() {
  const supa = getSupaClient(true);
  return supa.auth.signOut();
}

// ----- internals -----

function getSupaClient(required = false) {
  const supa = (typeof window !== 'undefined') && window.supa;
  if (!supa && required) {
    throw new Error('window.supa is not initialized — set up your Supabase client first');
  }
  return supa || null;
}

function extractRoles(user) {
  // Try the most common locations in order. Always returns string[].
  const candidates = [
    user?.app_metadata?.roles,
    user?.user_metadata?.roles,
    user?.app_metadata?.role,
    user?.user_metadata?.role,
    user?.role,
  ];
  for (const c of candidates) {
    if (Array.isArray(c)) return c.map(String);
    if (typeof c === 'string') return [c];
  }
  return [];
}
