// core/config.js
// Read configuration from window.__CFG. Fail loud when required values are missing
// rather than silently falling back to a dev URL — saves a ton of "why is this
// hitting the wrong project" debugging.
//
// Recommended setup in Webflow Project Settings → Custom Code → Head:
//
//   <script>
//     window.__CFG = {
//       supabaseUrl: 'https://YOUR-PROJECT.supabase.co',
//       supabaseAnonKey: 'eyJ…',
//       apiBase: 'https://YOUR-PROJECT.supabase.co/functions/v1',
//       debug: false
//     };
//   </script>

import { ConfigError } from './errors.js';

function cfg() {
  return (typeof window !== 'undefined' && window.__CFG) || {};
}

export function getSupabaseUrl() {
  const v = cfg().supabaseUrl;
  if (!v) throw new ConfigError('window.__CFG.supabaseUrl is required');
  return v.replace(/\/$/, '');
}

export function getSupabaseAnonKey() {
  const v = cfg().supabaseAnonKey;
  if (!v) throw new ConfigError('window.__CFG.supabaseAnonKey is required');
  return v;
}

export function getApiBase() {
  const v = cfg().apiBase;
  if (v) return v.replace(/\/$/, '');
  // Fall back to deriving from supabaseUrl if not set explicitly.
  try {
    return `${getSupabaseUrl()}/functions/v1`;
  } catch {
    throw new ConfigError(
      'Either window.__CFG.apiBase or window.__CFG.supabaseUrl must be set'
    );
  }
}

export function getDebug() {
  return Boolean(cfg().debug);
}

/**
 * Check the config without throwing. Returns { ok, missing }.
 */
export function checkConfig() {
  const c = cfg();
  const missing = [];
  if (!c.supabaseUrl) missing.push('supabaseUrl');
  if (!c.supabaseAnonKey) missing.push('supabaseAnonKey');
  return { ok: missing.length === 0, missing };
}
