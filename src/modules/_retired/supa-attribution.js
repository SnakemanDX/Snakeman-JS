// modules/supa-attribution.js
// Marketing attribution capture. First-touch + last-touch model with cookie +
// sessionStorage fallback. Generalized port of AGAttribution from the work repo.
//
// Captures from URL on every page load:
//   • UTM params: utm_source, utm_medium, utm_campaign, utm_term, utm_content
//   • Click IDs:  gclid (Google Ads), fbclid (Facebook), msclkid (Microsoft Ads),
//                 ttclid (TikTok), li_fat_id (LinkedIn)
//
// Two-tier model:
//   • First-touch — captured ONCE on the user's first visit, never overwritten.
//                   This is the original referral that brought them in.
//   • Last-touch  — updated on every new ad click. The most recent attribution
//                   signal at the moment they convert.
//
// Storage: 90-day first-party cookie (SameSite=Lax) with sessionStorage fallback
// for cookie-blocking browsers.
//
// AUTO-INIT
//   Just including this module in the IIFE bundle is enough — it captures on
//   load. No attribute required.
//
// PUBLIC API
//   SupaBind.attribution.get()      → merged object: utm_data, click IDs, first-touch,
//                                     current page URL
//   SupaBind.attribution.refresh()  → re-capture from URL (use after pushState)
//   SupaBind.attribution.clear()    → wipe storage (testing)
//   SupaBind.attribution.debug()    → log current state
//
// INTEGRATION
//   supa-form auto-merges attribution into payloads when this module is loaded.
//   supa-shield auto-includes it in preflight payloads.
//   No manual wiring required.

import { register } from '../core/registry.js';
import { logger } from '../core/logger.js';

const COOKIE_NAME       = '_supa_attr';
const FIRST_TOUCH_NAME  = '_supa_attr_ft';
const STORAGE_KEY       = '_supa_attr';
const FIRST_TOUCH_KEY   = '_supa_attr_ft';
const COOKIE_DAYS       = 90;

const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'];
const CLICK_IDS = ['gclid', 'fbclid', 'msclkid', 'ttclid', 'li_fat_id'];

let initialized = false;

export function initAttribution(_root) {
  // Idempotent — only ever run the capture once per page load. (The
  // MutationObserver in registry.js will call this again on DOM mutations
  // but we don't need to re-capture; URL hasn't changed.)
  if (initialized) return;
  initialized = true;
  capture();
}

// ─── Capture ─────────────────────────────────────────────

function capture() {
  const params = readUrlParams();
  const lastTouch = readStore(COOKIE_NAME, STORAGE_KEY) || {};
  const hasNewSignals = UTM_KEYS.some(k => params[k]) || CLICK_IDS.some(k => params[k]);

  if (hasNewSignals) {
    // Build the new last-touch record.
    const next = {
      ...UTM_KEYS.reduce((o, k) => (params[k] ? (o[k] = params[k], o) : o), {}),
      ...CLICK_IDS.reduce((o, k) => (params[k] ? (o[k] = params[k], o) : o), {}),
      captured_at: new Date().toISOString(),
      landing_url: window.location.href,
    };
    writeStore(COOKIE_NAME, STORAGE_KEY, next);
    logger.debug('attribution: last-touch updated', next);
  }

  // First-touch only ever written once.
  if (!readStore(FIRST_TOUCH_NAME, FIRST_TOUCH_KEY)) {
    const ft = {
      first_landing_url: window.location.href,
      first_landing_at:  new Date().toISOString(),
      first_referrer:    document.referrer || null,
      ...UTM_KEYS.reduce((o, k) => (params[k] ? (o[`first_${k}`] = params[k], o) : o), {}),
    };
    writeStore(FIRST_TOUCH_NAME, FIRST_TOUCH_KEY, ft);
    logger.debug('attribution: first-touch captured', ft);
  }
}

// ─── Read accessor ───────────────────────────────────────

function get() {
  const lastTouch = readStore(COOKIE_NAME, STORAGE_KEY) || {};
  const firstTouch = readStore(FIRST_TOUCH_NAME, FIRST_TOUCH_KEY) || {};
  // Pull current UTM/click IDs straight off the URL too (covers the case where
  // the form submits on the same pageview that brought the user in).
  const fromUrl = readUrlParams();
  const currentUtm = UTM_KEYS.reduce((o, k) => (fromUrl[k] ? (o[k] = fromUrl[k], o) : o), {});
  const currentClickIds = CLICK_IDS.reduce((o, k) => (fromUrl[k] ? (o[k] = fromUrl[k], o) : o), {});

  return {
    ...firstTouch,
    ...lastTouch,
    ...currentUtm,
    ...currentClickIds,
    source_url: window.location.href,
    referrer: document.referrer || null,
  };
}

function refresh() { capture(); }

function clear() {
  deleteCookie(COOKIE_NAME);
  deleteCookie(FIRST_TOUCH_NAME);
  try { sessionStorage.removeItem(STORAGE_KEY); } catch (_) {}
  try { sessionStorage.removeItem(FIRST_TOUCH_KEY); } catch (_) {}
}

function debug() {
  console.log('[supa-attribution]', {
    last_touch:  readStore(COOKIE_NAME, STORAGE_KEY),
    first_touch: readStore(FIRST_TOUCH_NAME, FIRST_TOUCH_KEY),
    merged:      get(),
  });
}

// ─── Storage helpers ─────────────────────────────────────

function setCookie(name, value, days) {
  try {
    const expires = new Date(Date.now() + days * 864e5).toUTCString();
    document.cookie = `${name}=${encodeURIComponent(value)}; expires=${expires}; path=/; SameSite=Lax`;
  } catch (e) { /* swallow */ }
}
function getCookie(name) {
  try {
    const m = document.cookie.match(new RegExp('(^|; )' + name + '=([^;]*)'));
    return m ? decodeURIComponent(m[2]) : null;
  } catch (_) { return null; }
}
function deleteCookie(name) {
  try { document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`; } catch (_) {}
}

function readStore(cookieName, storageKey) {
  const raw = getCookie(cookieName);
  if (raw) {
    try { return JSON.parse(raw); } catch (_) {}
  }
  try {
    const s = sessionStorage.getItem(storageKey);
    if (s) return JSON.parse(s);
  } catch (_) {}
  return null;
}
function writeStore(cookieName, storageKey, value) {
  const json = JSON.stringify(value);
  setCookie(cookieName, json, COOKIE_DAYS);
  try { sessionStorage.setItem(storageKey, json); } catch (_) {}
}

function readUrlParams() {
  const out = {};
  try {
    const sp = new URL(window.location.href).searchParams;
    [...UTM_KEYS, ...CLICK_IDS].forEach(k => {
      const v = sp.get(k);
      if (v) out[k] = v;
    });
  } catch (_) {}
  return out;
}

// Public API binding — expose via window.SupaBind.attribution so other modules
// (and userland code) can pull attribution data without importing this file.
if (typeof window !== 'undefined') {
  window.SupaBind = window.SupaBind || {};
  window.SupaBind.attribution = { get, refresh, clear, debug };
}

// Register with no selector — this module always wants to run regardless of
// whether matching elements exist.
register('attribution', initAttribution, []);
