// modules/supa-shield.js
// Three-layer bot defense for forms. Generalized port of form-shield + contact-shield
// from the work repo. Composes with supa-form (form submit gates on this) and
// supa-validate (shield runs after validate passes). Works on any <form>, not
// just contact forms.
//
// LAYERS (each independently controllable):
//   1. Honeypot   — hidden field, off-screen + tabindex=-1. Bots fill it; humans don't.
//   2. Time gate  — block submission < N ms after page load.
//   3. Behavior   — track interactions (mouse, keys, touch, scroll, focus, paste, typed
//                   chars, focus changes). Headless browsers fail this fingerprint.
//   4. Preflight  — optional server-side scoring + signed token before submit goes through.
//
// USAGE (basic — client-side only):
//   <form data-supa-shield>
//     <input name="email" required>
//     <button type="submit">Send</button>
//   </form>
//
// USAGE (with server preflight):
//   <form data-supa-shield
//         data-supa-shield-preflight="https://your-project.supabase.co/functions/v1/preflight"
//         data-supa-shield-token-field="ursa_token">
//     ...
//   </form>
//
// CONFIG (all attributes optional):
//   data-supa-shield                  — enables the module on this form
//   data-supa-shield-min-ms="3000"    — minimum ms before submit allowed
//   data-supa-shield-min-interactions — minimum total interactions (default 2)
//   data-supa-shield-honeypot-name    — name of injected honeypot field
//   data-supa-shield-preflight        — URL of server preflight endpoint
//   data-supa-shield-token-field      — hidden field name for server-issued token
//   data-supa-shield-fail-mode        — 'block' (default) | 'fake-success' (Webflow .w-form-done)
//
// EVENTS:
//   supa:gate-blocked   detail: { reason, form, signals }
//   supa-shield:passed  detail: { form, signals, token? }
//
// COMPOSITION:
//   - supa-form sees data-supa-shield on the form and lets shield gate.
//   - supa-validate runs first; if invalid, shield never runs.
//   - supa-attribution data is auto-merged into preflight payload if loaded.

import { register } from '../core/registry.js';
import { logger } from '../core/logger.js';
import { readAttr, eachNew } from '../core/attrs.js';

// Per-form state, keyed off the form element so multiple forms on the page
// don't collide.
const STATE = new WeakMap();

// data-sdx-shield is canonical; data-supa-shield stays as an alias.
const SELECTORS = ['form[data-sdx-shield]', 'form[data-supa-shield]'];

export function initShield(root) {
  eachNew(root, SELECTORS.join(','), 'shield', setupForm);
}

function setupForm(form) {
  const cfg = readConfig(form);
  const state = {
    cfg,
    loadedAt: Date.now(),
    mouse: 0,
    keys: 0,
    touch: 0,
    scrolls: 0,
    typedChars: 0,
    pasteCount: 0,
    focusChanges: 0,
    passed: false,
    token: null,
    jsToken: genToken(),
  };
  STATE.set(form, state);

  injectHoneypot(form, cfg.honeypotName);
  if (cfg.preflightUrl && cfg.tokenField) ensureHiddenField(form, cfg.tokenField);
  attachInteractionTrackers(form, state);

  // Capture-phase submit listener so we run BEFORE other handlers (Webflow's,
  // supa-form's). On block we stopImmediatePropagation so nothing else fires.
  // On preflight pass we re-submit the form, and the second pass sees passed=true.
  form.addEventListener('submit', (event) => onSubmit(event, form, state), true);

  logger.debug('shield: wired form', form);
}

async function onSubmit(event, form, state) {
  // supa-validate may have already cancelled. Don't second-guess it.
  if (event.defaultPrevented) return;

  // Second-pass after preflight: shield already passed, let it through.
  if (state.passed) return;

  const reason = clientCheck(form, state);
  if (reason) return blockSubmit(event, form, state, reason);

  if (state.cfg.preflightUrl) {
    event.preventDefault();
    event.stopImmediatePropagation();
    const result = await runPreflight(form, state);
    if (!result.ok) return blockSubmit(event, form, state, result.reason || 'preflight_failed');

    if (result.token && state.cfg.tokenField) {
      const tokenField = form.querySelector(`[name="${state.cfg.tokenField}"]`);
      if (tokenField) tokenField.value = result.token;
    }
    state.passed = true;
    state.token = result.token || null;
    form.dispatchEvent(new CustomEvent('supa-shield:passed', {
      bubbles: true,
      detail: { form, signals: snapshotSignals(state), token: state.token },
    }));
    // Re-submit. The capture-phase listener will see passed=true and let it through.
    form.requestSubmit();
    return;
  }

  // No preflight configured: client-side checks passed, let the form submit.
  state.passed = true;
  form.dispatchEvent(new CustomEvent('supa-shield:passed', {
    bubbles: true,
    detail: { form, signals: snapshotSignals(state) },
  }));
}

// ─── Config ──────────────────────────────────────────────

function readConfig(form) {
  // readAttr resolves data-sdx-shield-* first, then data-supa-shield-*.
  return {
    minMs:           parseInt(readAttr(form, 'shield-min-ms'), 10) || 3000,
    minInteractions: parseInt(readAttr(form, 'shield-min-interactions'), 10) || 2,
    honeypotName:    readAttr(form, 'shield-honeypot-name') || 'website_url',
    preflightUrl:    readAttr(form, 'shield-preflight') || null,
    tokenField:      readAttr(form, 'shield-token-field') || 'ursa_token',
    failMode:        readAttr(form, 'shield-fail-mode') || 'block',
  };
}

// ─── Honeypot ────────────────────────────────────────────

function injectHoneypot(form, name) {
  if (form.querySelector('[data-supa-honeypot]')) return;
  const wrap = document.createElement('label');
  wrap.setAttribute('data-supa-honeypot', '');
  wrap.setAttribute('aria-hidden', 'true');
  wrap.style.cssText = 'position:absolute;left:-10000px;top:auto;width:1px;height:1px;overflow:hidden;opacity:0';
  wrap.innerHTML = `<span>${name}</span><input type="text" name="${name}" tabindex="-1" autocomplete="off">`;
  form.appendChild(wrap);
}

function ensureHiddenField(form, name) {
  if (form.querySelector(`[name="${name}"]`)) return;
  const f = document.createElement('input');
  f.type = 'hidden';
  f.name = name;
  form.appendChild(f);
}

// ─── Interaction trackers ────────────────────────────────

function attachInteractionTrackers(form, state) {
  const throttledMove = throttle(() => { state.mouse++; }, 200);
  const throttledScroll = throttle(() => { state.scrolls++; }, 250);

  form.addEventListener('mousemove', throttledMove, { passive: true });
  form.addEventListener('keydown',  () => { state.keys++; }, { passive: true });
  form.addEventListener('touchstart', () => { state.touch++; }, { passive: true });
  form.addEventListener('scroll', throttledScroll, { passive: true, capture: true });

  form.addEventListener('input', (e) => {
    if (e.target && e.target.matches('input, textarea')) state.typedChars++;
  }, { passive: true });

  form.addEventListener('paste',   () => { state.pasteCount++; },   { passive: true });
  form.addEventListener('focusin', () => { state.focusChanges++; }, { passive: true });
}

// ─── Client-side checks ──────────────────────────────────

function clientCheck(form, state) {
  // Honeypot first — strongest single signal.
  const hp = form.querySelector('[data-supa-honeypot] input');
  if (hp && hp.value && hp.value.trim() !== '') return 'honeypot';

  // Time gate.
  if (Date.now() - state.loadedAt < state.cfg.minMs) return 'too_fast';

  // Interaction floor.
  const total = state.mouse + state.keys + state.touch;
  if (total < state.cfg.minInteractions) return 'no_interactions';

  return null;
}

// ─── Server preflight ────────────────────────────────────

async function runPreflight(form, state) {
  const payload = {
    js_token: state.jsToken,
    signals:  snapshotSignals(state),
    form_data: collectFormSnapshot(form),
  };

  // Auto-attach attribution if the module is loaded.
  const attr = (typeof window !== 'undefined') &&
               (window.SDX || window.SupaBind)?.attribution?.get?.();
  if (attr) payload.attribution = attr;

  try {
    const res = await fetch(state.cfg.preflightUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      logger.warn('shield: preflight returned', res.status);
      return { ok: false, reason: `preflight_${res.status}` };
    }
    const body = await res.json();
    if (body && body.ok) return { ok: true, token: body.token };
    return { ok: false, reason: body?.reason || 'preflight_rejected' };
  } catch (err) {
    logger.warn('shield: preflight exception', err);
    // Network errors fail OPEN by default — don't block real users when our
    // backend is unreachable. To fail closed, the operator can wrap this with
    // their own catch in a customized fork.
    return { ok: true, token: null, _failOpen: true };
  }
}

function snapshotSignals(state) {
  return {
    elapsed_ms:    Date.now() - state.loadedAt,
    mouse:         state.mouse,
    keys:          state.keys,
    touch:         state.touch,
    scrolls:       state.scrolls,
    typed_chars:   state.typedChars,
    paste_count:   state.pasteCount,
    focus_changes: state.focusChanges,
  };
}

function collectFormSnapshot(form) {
  const out = {};
  Array.from(form.elements).forEach(el => {
    if (!el.name || el.disabled) return;
    if (el.hasAttribute('data-supa-honeypot') || el.closest('[data-supa-honeypot]')) return;
    if (el.type === 'password') return; // never send passwords to a scoring endpoint
    if (el.tagName === 'BUTTON') return;
    out[el.name] = el.value;
  });
  return out;
}

// ─── Blocking ────────────────────────────────────────────

function blockSubmit(event, form, state, reason) {
  event.preventDefault();
  event.stopImmediatePropagation();
  logger.debug(`shield: blocked, reason=${reason}`, form);

  form.dispatchEvent(new CustomEvent('supa:gate-blocked', {
    bubbles: true,
    detail: { reason, form, signals: snapshotSignals(state) },
  }));

  if (state.cfg.failMode === 'fake-success') {
    // Bot-decoy: show a Webflow-style success state so bots don't iterate to evade.
    const wrap = form.closest('.w-form') || form.parentElement;
    if (wrap) {
      const done = wrap.querySelector('.w-form-done');
      const fail = wrap.querySelector('.w-form-fail');
      form.style.display = 'none';
      if (done) done.style.display = 'block';
      if (fail) fail.style.display = 'none';
    }
  }
}

// ─── Utilities ───────────────────────────────────────────

function genToken() {
  const ts = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 8);
  const raw = ts + rand;
  let h = 0;
  for (let i = 0; i < raw.length; i++) h = ((h << 5) - h + raw.charCodeAt(i)) | 0;
  return ts + '-' + Math.abs(h).toString(36);
}

function throttle(fn, ms) {
  let last = 0;
  return (...args) => {
    const now = Date.now();
    if (now - last >= ms) { last = now; fn(...args); }
  };
}

register('shield', initShield, SELECTORS);
