// modules/sdx-attribution.ts
// Marketing attribution capture — THE merged module (SCOPE.md §3 fork table).
// Reconciles the two forks that drifted apart:
//   • home supa-attribution.js — first/last-touch model, 5 click IDs,
//     first_referrer, first_utm_* snapshot, registry integration
//   • work attribution.ts      — hidden-field injection into native Webflow
//     forms (attribution travels through Webflow's own form handler → storage,
//     email, webhook), config via __CFG.attribution
//
// Captures from URL on every page load:
//   • UTM params: utm_source, utm_medium, utm_campaign, utm_term, utm_content
//   • Click IDs:  gclid (Google), fbclid (Facebook), msclkid (Microsoft),
//                 ttclid (TikTok), li_fat_id (LinkedIn)
//
// Two-tier model:
//   • First-touch — captured ONCE on the user's first visit, never overwritten.
//   • Last-touch  — updated on every new ad click.
//
// Storage: 90-day first-party cookie (SameSite=Lax, Secure on https) with
// sessionStorage fallback. Legacy cookies from either fork (`_sdxattr`,
// `_supa_attr`) are read and migrated to the new names on first load, so
// existing visitors keep their first-touch history across the upgrade.
//
// FORM INJECTION (from the work fork — on by default)
//   Flat hidden fields (utm_source, gclid, first_landing_url, source_url, …)
//   are injected into every matching form so attribution flows through
//   Webflow's native handler with zero backend. Re-injection for forms added
//   later (modals, CMS) rides the shared registry MutationObserver.
//
//   window.__CFG = {
//     attribution: {
//       injectForms: true,                             // default: true
//       formSelectors: ['form[id^="wf-form-"]', ...],  // default targets Webflow forms
//     }
//   };
//
// PUBLIC API (window.SDX.attribution / window.SupaBind.attribution)
//   .get()         → merged flat object + nested utm_data view
//   .refresh()     → re-capture from URL (after pushState)
//   .clear()       → wipe storage (testing)
//   .debug()       → log current state
//   .injectForms() → re-run hidden-field injection
//
// INTEGRATION
//   supa-form auto-merges attribution into payloads when opted in.
//   supa-shield auto-includes it in preflight payloads.

import { register } from '../core/registry.js';
import { logger } from '../core/logger.js';

const COOKIE_NAME      = '_sdx_attr';
const FIRST_TOUCH_NAME = '_sdx_attr_ft';
const COOKIE_DAYS      = 90;

// Read-only fallbacks from the pre-merge forks (work repo, then home repo).
const LEGACY_LAST  = ['_sdxattr', '_supa_attr'];
const LEGACY_FIRST = ['_sdxattr_ft', '_supa_attr_ft'];

const UTM_KEYS  = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'];
const CLICK_IDS = ['gclid', 'fbclid', 'msclkid', 'ttclid', 'li_fat_id'];

const DEFAULT_FORM_SELECTORS = [
  'form[id^="wf-form-"]',
  '.w-form form',
  'form[data-name]',
];

type Rec = Record<string, unknown>;

function attributionCfg(): { injectForms: boolean; formSelectors: string[] } {
  const cfg = (typeof window !== 'undefined' && window.__CFG?.attribution) || {};
  return {
    injectForms: cfg.injectForms !== false, // default: true
    formSelectors:
      Array.isArray(cfg.formSelectors) && cfg.formSelectors.length
        ? cfg.formSelectors
        : DEFAULT_FORM_SELECTORS,
  };
}

let captured = false;

export function initAttribution(root?: ParentNode): void {
  // Capture once per page load. The registry re-calls this on DOM mutations
  // (that's how late-added forms get injected) but the URL hasn't changed,
  // so re-capturing would be a no-op anyway.
  if (!captured) {
    captured = true;
    migrateLegacyStores();
    capture();
  }
  injectForms(root);
}

// ─── Capture ─────────────────────────────────────────────

function capture(): void {
  const params = readUrlParams();
  const hasNewSignals = UTM_KEYS.some(k => params[k]) || CLICK_IDS.some(k => params[k]);

  if (hasNewSignals) {
    const next: Rec = {
      ...pick(params, UTM_KEYS),
      ...pick(params, CLICK_IDS),
      last_touch_at:  new Date().toISOString(),
      last_touch_url: window.location.href,
    };
    writeStore(COOKIE_NAME, next);
    logger.debug('attribution: last-touch updated', next);
  }

  // First-touch only ever written once.
  if (!readStore(FIRST_TOUCH_NAME)) {
    const ft: Rec = {
      first_landing_url: window.location.href,
      first_landing_at:  new Date().toISOString(),
      first_referrer:    document.referrer || null,
    };
    UTM_KEYS.forEach(k => { if (params[k]) ft[`first_${k}`] = params[k]; });
    CLICK_IDS.forEach(k => { if (params[k]) ft[`first_${k}`] = params[k]; });
    writeStore(FIRST_TOUCH_NAME, ft);
    logger.debug('attribution: first-touch captured', ft);
  }
}

/**
 * One-time upgrade path: if a visitor carries cookies written by either
 * pre-merge fork and the new names are empty, copy the old data over so
 * first-touch history survives the bundle swap.
 */
function migrateLegacyStores(): void {
  if (!readStore(COOKIE_NAME)) {
    for (const legacy of LEGACY_LAST) {
      const old = readStore(legacy);
      if (old) {
        // Work fork nested UTMs under utm_data — flatten on the way in.
        const flat: Rec = { ...(old.utm_data as Rec || {}), ...old };
        delete flat.utm_data;
        writeStore(COOKIE_NAME, flat);
        logger.debug(`attribution: migrated last-touch from ${legacy}`);
        break;
      }
    }
  }
  if (!readStore(FIRST_TOUCH_NAME)) {
    for (const legacy of LEGACY_FIRST) {
      const old = readStore(legacy);
      if (old) {
        writeStore(FIRST_TOUCH_NAME, old);
        logger.debug(`attribution: migrated first-touch from ${legacy}`);
        break;
      }
    }
  }
}

// ─── Read accessor ───────────────────────────────────────

function get(): Rec {
  const lastTouch  = readStore(COOKIE_NAME) || {};
  const firstTouch = readStore(FIRST_TOUCH_NAME) || {};
  // Pull current UTM/click IDs straight off the URL too (covers the case where
  // the form submits on the same pageview that brought the user in).
  const fromUrl = readUrlParams();

  const merged: Rec = {
    ...firstTouch,
    ...lastTouch,
    ...pick(fromUrl, UTM_KEYS),
    ...pick(fromUrl, CLICK_IDS),
    source_url: window.location.href,
    referrer: document.referrer || null,
  };

  // Nested view for consumers of the work fork's shape (result.utm_data).
  const utm = pick(merged as Record<string, string>, UTM_KEYS);
  if (Object.keys(utm).length) merged.utm_data = utm;

  return merged;
}

function refresh(): void { capture(); }

function clear(): void {
  [COOKIE_NAME, FIRST_TOUCH_NAME, ...LEGACY_LAST, ...LEGACY_FIRST].forEach(name => {
    deleteCookie(name);
    try { sessionStorage.removeItem(name); } catch (_) { /* blocked */ }
  });
  logger.debug('attribution: cleared');
}

function debug(): void {
  console.group('[sdx-attribution] current state');
  console.log('URL params:', readUrlParams());
  console.log('last-touch store:', readStore(COOKIE_NAME));
  console.log('first-touch store:', readStore(FIRST_TOUCH_NAME));
  console.log('get() returns:', get());
  console.groupEnd();
}

// ─── Form injection (work-fork feature) ──────────────────

function injectHiddenField(form: HTMLFormElement, name: string, value: unknown): void {
  if (value === null || value === undefined || value === '') return;
  // Skip if a field with this name already exists (hard-coded hidden input,
  // or our own earlier pass) — this is what makes re-runs free.
  if (form.querySelector(`input[name="${name}"]`)) return;

  const input = document.createElement('input');
  input.type = 'hidden';
  input.name = name;
  input.value = String(value);
  input.setAttribute('data-attr-injected', '1');
  form.appendChild(input);
}

function armForm(form: HTMLFormElement): void {
  const attr = get();

  UTM_KEYS.forEach(k => injectHiddenField(form, k, attr[k]));
  CLICK_IDS.forEach(k => injectHiddenField(form, k, attr[k]));

  injectHiddenField(form, 'first_landing_url', attr.first_landing_url);
  injectHiddenField(form, 'first_landing_at',  attr.first_landing_at);
  injectHiddenField(form, 'source_url', window.location.href);
}

function injectForms(root?: ParentNode): void {
  const cfg = attributionCfg();
  if (!cfg.injectForms) return;

  const scope = root || document;
  const seen = new Set<HTMLFormElement>();
  let count = 0;

  for (const selector of cfg.formSelectors) {
    scope.querySelectorAll<HTMLFormElement>(selector).forEach(form => {
      if (seen.has(form)) return;
      seen.add(form);
      armForm(form);
      count++;
    });
  }
  if (count) logger.debug(`attribution: armed ${count} form(s)`);
}

// ─── Storage helpers ─────────────────────────────────────

function setCookie(name: string, value: string, days: number): void {
  try {
    const expires = new Date(Date.now() + days * 864e5).toUTCString();
    const secure = window.location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `${name}=${encodeURIComponent(value)}; expires=${expires}; path=/; SameSite=Lax${secure}`;
  } catch (_) { /* swallow */ }
}

function getCookie(name: string): string | null {
  try {
    const m = document.cookie.match(new RegExp('(^|; )' + name + '=([^;]*)'));
    return m ? decodeURIComponent(m[2]) : null;
  } catch (_) { return null; }
}

function deleteCookie(name: string): void {
  try { document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`; } catch (_) { /* noop */ }
}

/** Cookie first, sessionStorage fallback. Same key for both tiers. */
function readStore(name: string): Rec | null {
  if (!name) return null;
  const raw = getCookie(name);
  if (raw) {
    try { return JSON.parse(raw); } catch (_) { /* fall through */ }
  }
  try {
    const s = sessionStorage.getItem(name);
    if (s) return JSON.parse(s);
  } catch (_) { /* blocked */ }
  return null;
}

function writeStore(name: string, value: Rec): void {
  const json = JSON.stringify(value);
  setCookie(name, json, COOKIE_DAYS);
  try { sessionStorage.setItem(name, json); } catch (_) { /* blocked */ }
}

function readUrlParams(): Record<string, string> {
  const out: Record<string, string> = {};
  try {
    const sp = new URL(window.location.href).searchParams;
    [...UTM_KEYS, ...CLICK_IDS].forEach(k => {
      const v = sp.get(k);
      if (v) out[k] = v;
    });
  } catch (_) { /* noop */ }
  return out;
}

function pick(src: Record<string, unknown>, keys: string[]): Rec {
  const out: Rec = {};
  keys.forEach(k => { if (src[k] !== undefined && src[k] !== null && src[k] !== '') out[k] = src[k]; });
  return out;
}

// ─── Public API binding ──────────────────────────────────
// Exposed on window.SDX; the bundle entries alias window.SupaBind to the same
// object, so both spellings reach this API.
if (typeof window !== 'undefined') {
  window.SDX = window.SDX || {};
  window.SDX.attribution = { get, refresh, clear, debug, injectForms: () => injectForms() };
}

// Registered WITH the form selectors: the shared MutationObserver re-runs
// initAttribution when new forms appear (modal forms, CMS-injected content),
// replacing the private observer the work fork carried.
register('attribution', initAttribution, DEFAULT_FORM_SELECTORS);
