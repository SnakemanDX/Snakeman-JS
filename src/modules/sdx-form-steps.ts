// modules/sdx-form-steps.ts
// ⭐ Multi-step form wizard (SCOPE.md Lane C flagship): per-step validation,
// progress, URL step state, and DRAFT PERSISTENCE — a half-filled form
// survives a refresh, an accidental close, a "let me check something".
//
// USAGE
//   <form data-sdx-form-steps data-sdx-validate>
//     <fieldset data-step>… step 1 fields …</fieldset>
//     <fieldset data-step hidden>… step 2 fields …</fieldset>
//     <fieldset data-step hidden>… step 3 + submit …</fieldset>
//
//     <div class="row">
//       <button type="button" data-step-prev>Back</button>
//       <span data-step-progress></span>          <!-- "1 / 3" -->
//       <div data-step-progress-bar></div>        <!-- width: 33% -->
//       <button type="button" data-step-next>Next</button>
//       <button type="submit" data-step-submit hidden>Send</button>
//     </div>
//   </form>
//
// ATTRIBUTES (on the form)
//   data-sdx-form-steps="step"     optional URL param name (?step=2, linkable)
//   data-sdx-steps-persist="false" opt out of draft persistence
//   data-sdx-steps-draft-ttl="7d"  draft expiry (default 7d; s/m/h/d units)
//
// BEHAVIOR
//   • Next validates the CURRENT step's fields only (Constraint Validation API —
//     composes with sdx-validate's error rendering, works alone via native UI).
//   • prev/next/submit buttons + [data-step-progress] auto-manage visibility.
//   • Draft: field values save (debounced) to localStorage under
//     sdx-draft:<form id|name|path>, restore on load (password/file/hidden and
//     honeypot fields excluded), clear on successful submit.
//   • Events on the form: sdx-steps:change {step, total},
//     sdx-steps:draft-restored {fields}, all bubbling.
//   • The form element gets data-step-current="N" for styling.

import { register } from '../core/registry.js';
import { logger } from '../core/logger.js';
import { readAttr, attrSelectors, eachNew } from '../core/attrs.js';
import { debounce } from '../utils/debounce.js';

const SELECTORS = attrSelectors('form-steps').map(s => `form${s}`);

const SKIP_TYPES = ['password', 'file', 'hidden', 'submit', 'button'];

export function initFormSteps(root?: ParentNode): void {
  eachNew(root, SELECTORS.join(','), 'form-steps', (el) => setupWizard(el as HTMLFormElement));
}

function setupWizard(form: HTMLFormElement): void {
  const steps = Array.from(form.querySelectorAll<HTMLElement>('[data-step]'));
  if (steps.length < 2) return;

  const paramName = readAttr(form, 'form-steps') || '';
  const persist = readAttr(form, 'steps-persist') !== 'false';
  const draftKey = `sdx-draft:${form.id || form.getAttribute('name') || location.pathname}`;

  const prevBtns = Array.from(form.querySelectorAll<HTMLElement>('[data-step-prev]'));
  const nextBtns = Array.from(form.querySelectorAll<HTMLElement>('[data-step-next]'));
  const submitBtns = Array.from(form.querySelectorAll<HTMLElement>('[data-step-submit]'));
  const progressText = form.querySelector<HTMLElement>('[data-step-progress]');
  const progressBar = form.querySelector<HTMLElement>('[data-step-progress-bar]');

  let current = 0;

  // ─── Step rendering ───────────────────────────────────

  function show(index: number, focus = false): void {
    current = Math.max(0, Math.min(index, steps.length - 1));
    steps.forEach((step, i) => { step.hidden = i !== current; });

    const isFirst = current === 0;
    const isLast = current === steps.length - 1;
    prevBtns.forEach(b => { b.hidden = isFirst; });
    nextBtns.forEach(b => { b.hidden = isLast; });
    submitBtns.forEach(b => { b.hidden = !isLast; });

    if (progressText) progressText.textContent = `${current + 1} / ${steps.length}`;
    const pct = ((current + 1) / steps.length) * 100;
    if (progressBar) progressBar.style.width = `${pct}%`;
    form.style.setProperty('--step-progress', `${pct}%`);
    form.setAttribute('data-step-current', String(current + 1));

    if (paramName) {
      try {
        const url = new URL(window.location.href);
        url.searchParams.set(paramName, String(current + 1));
        history.replaceState(null, '', url);
      } catch (_) { /* noop */ }
    }

    if (focus) {
      const first = steps[current].querySelector<HTMLElement>('input, select, textarea');
      if (first) first.focus();
    }

    form.dispatchEvent(new CustomEvent('sdx-steps:change', {
      bubbles: true,
      detail: { step: current + 1, total: steps.length },
    }));
  }

  // ─── Per-step validation ──────────────────────────────
  // checkValidity() fires `invalid` per field, which sdx-validate's rendering
  // listens for — errors show in place without the native tooltip.

  function stepValid(index: number): boolean {
    const fields = Array.from(
      steps[index].querySelectorAll<HTMLInputElement>('input, select, textarea')
    ).filter(f => f.willValidate);

    let firstInvalid: HTMLInputElement | null = null;
    for (const field of fields) {
      if (!field.checkValidity() && !firstInvalid) firstInvalid = field;
    }
    if (firstInvalid) {
      firstInvalid.focus();
      return false;
    }
    return true;
  }

  // ─── Navigation ───────────────────────────────────────

  nextBtns.forEach(b => b.addEventListener('click', () => {
    if (stepValid(current)) show(current + 1, true);
  }));
  prevBtns.forEach(b => b.addEventListener('click', () => show(current - 1, true)));

  // Enter inside a non-final step advances instead of submitting.
  form.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || current === steps.length - 1) return;
    const t = e.target as HTMLElement;
    if (t.tagName === 'TEXTAREA' || t.tagName === 'BUTTON') return;
    e.preventDefault();
    if (stepValid(current)) show(current + 1, true);
  });

  // Guard direct submits (Enter on last step is fine; earlier steps blocked above).
  form.addEventListener('submit', () => {
    if (persist) clearDraft(draftKey);
  });

  // ─── Draft persistence ────────────────────────────────

  if (persist) {
    const restored = restoreDraft(form, draftKey);
    if (restored > 0) {
      form.dispatchEvent(new CustomEvent('sdx-steps:draft-restored', {
        bubbles: true,
        detail: { fields: restored },
      }));
      logger.debug(`form-steps: restored ${restored} drafted field(s)`);
    }

    const save = debounce(() => saveDraft(form, draftKey, readAttr(form, 'steps-draft-ttl') || '7d'), 400);
    form.addEventListener('input', save);
    form.addEventListener('change', save);
  }

  // ─── Boot ─────────────────────────────────────────────

  let startAt = 0;
  if (paramName) {
    const fromUrl = parseInt(new URL(window.location.href).searchParams.get(paramName) || '', 10);
    if (fromUrl >= 1 && fromUrl <= steps.length) startAt = fromUrl - 1;
  }
  show(startAt);
}

// ─── Draft storage ────────────────────────────────────────

function draftFields(form: HTMLFormElement): HTMLInputElement[] {
  return Array.from(form.elements).filter((el): el is HTMLInputElement => {
    const f = el as HTMLInputElement;
    if (!f.name || f.disabled) return false;
    if (SKIP_TYPES.includes(f.type)) return false;
    if (f.hasAttribute('data-honeypot') || f.closest('[data-supa-honeypot]')) return false;
    return true;
  });
}

function saveDraft(form: HTMLFormElement, key: string, ttl: string): void {
  const values: Record<string, string | boolean> = {};
  for (const f of draftFields(form)) {
    if (f.type === 'checkbox' || f.type === 'radio') {
      if (f.checked) values[`${f.name}::${f.value}`] = true;
    } else if (f.value !== '') {
      values[f.name] = f.value;
    }
  }
  try {
    localStorage.setItem(key, JSON.stringify({
      values,
      expires: Date.now() + parseTtl(ttl),
    }));
  } catch (_) { /* storage full/blocked */ }
}

function restoreDraft(form: HTMLFormElement, key: string): number {
  let draft: { values?: Record<string, string | boolean>; expires?: number } | null = null;
  try { draft = JSON.parse(localStorage.getItem(key) || 'null'); } catch (_) { /* corrupt */ }
  if (!draft || !draft.values) return 0;
  if (draft.expires && Date.now() > draft.expires) {
    clearDraft(key);
    return 0;
  }

  let restored = 0;
  for (const f of draftFields(form)) {
    if (f.type === 'checkbox' || f.type === 'radio') {
      if (draft.values[`${f.name}::${f.value}`] === true && !f.checked) {
        f.checked = true;
        restored++;
      }
    } else if (f.value === '' && typeof draft.values[f.name] === 'string') {
      f.value = draft.values[f.name] as string;
      restored++;
    }
  }
  return restored;
}

function clearDraft(key: string): void {
  try { localStorage.removeItem(key); } catch (_) { /* noop */ }
}

function parseTtl(ttl: string): number {
  const m = ttl.match(/^(\d+)(s|m|h|d)?$/);
  if (!m) return 7 * 864e5;
  const n = parseInt(m[1], 10);
  const unit = { s: 1e3, m: 6e4, h: 36e5, d: 864e5 }[m[2] || 'd'] || 864e5;
  return n * unit;
}

register('form-steps', initFormSteps, SELECTORS);
