// modules/supa-validate.js
// Wraps the browser's Constraint Validation API with accessible error rendering.
// Doesn't reimplement validation — relies on HTML5 attributes (required, pattern,
// minlength, type=email, etc.) plus optional async custom validators.
//
// The point isn't to *do* validation (anyone can bypass client-side anyway).
// The point is to make the validation the browser already does behave well:
// suppress the default tooltip, render messages in your layout, set ARIA
// correctly, focus the first invalid field on submit.
//
// USAGE
//   <form data-supa-validate>
//     <input name="email" type="email" required>
//     <span data-error-for="email"></span>
//     <button>Submit</button>
//   </form>
//
//   data-supa-validate="live"   — validate on input (debounced) instead of waiting for submit
//   data-validate-fn="<name>"   — async server-side check; register the function via:
//                                 SupaBind.validators.usernameAvailable = async (value) => '...' | null
//                                 (return string = error message; return null/undefined = ok)
//
// The error target is <span data-error-for="<field-name>">. Empty by default,
// gets the validation message text + becomes visible when invalid.

import { register } from '../core/registry.js';
import { logger } from '../core/logger.js';
import { readAttr, eachNew } from '../core/attrs.js';

const LIVE_DEBOUNCE_MS = 250;

// data-sdx-validate is canonical; data-supa-validate stays as an alias (SCOPE.md §6).
const SELECTORS = ['form[data-sdx-validate]', 'form[data-supa-validate]'];

export function initValidate(root) {
  eachNew(root, SELECTORS.join(','), 'validate', setupForm);
}

function setupForm(form) {
  const live = readAttr(form, 'validate') === 'live';

  // Map field name → error display element.
  const errorEls = new Map();
  form.querySelectorAll('[data-error-for]').forEach(el => {
    errorEls.set(el.getAttribute('data-error-for'), el);
    if (!el.id) el.id = `err-${el.getAttribute('data-error-for')}-${randId()}`;
    el.hidden = true;
    el.setAttribute('aria-live', 'polite');
  });

  // Disable the browser's default tooltip; we render our own.
  form.setAttribute('novalidate', '');

  const fields = validatableFields(form);

  fields.forEach(field => {
    // Custom async validator wiring (runs on blur to avoid spamming the server)
    const customName = field.getAttribute('data-validate-fn');
    if (customName) wireCustomValidator(field, customName);

    field.addEventListener('invalid', e => {
      // Keep the validity state; suppress the native UI and render our own.
      e.preventDefault();
      showError(field, errorEls);
    });

    if (live) {
      field.addEventListener('input', debounce(() => {
        if (field.validity.valid) clearError(field, errorEls);
        else showError(field, errorEls);
      }, LIVE_DEBOUNCE_MS));
    } else {
      // Without live mode we still clear errors as the user fixes the field.
      field.addEventListener('input', () => {
        if (field.validity.valid) clearError(field, errorEls);
      });
    }

    field.addEventListener('blur', async () => {
      if (customName) await runCustomValidator(field, customName);
      if (field.validity.valid) clearError(field, errorEls);
      else if (live || field.dataset.touched) showError(field, errorEls);
      field.dataset.touched = '1';
    });
  });

  form.addEventListener('submit', async e => {
    // Run any async custom validators first.
    await Promise.all(
      fields.map(f => {
        const name = f.getAttribute('data-validate-fn');
        return name ? runCustomValidator(f, name) : null;
      })
    );

    if (!form.checkValidity()) {
      e.preventDefault();
      const firstInvalid = fields.find(f => !f.validity.valid);
      if (firstInvalid) firstInvalid.focus();
    }
  });

  logger.debug('validate: wired form', form);
}

// ----- helpers -----

function validatableFields(form) {
  return Array.from(form.elements).filter(el =>
    ['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName) &&
    el.willValidate && el.name
  );
}

function showError(field, errorEls) {
  const target = errorEls.get(field.name);
  field.setAttribute('aria-invalid', 'true');

  if (!target) return; // No display element = silent fail (browser tooltip already suppressed)

  target.textContent = field.validationMessage;
  target.hidden = false;
  field.setAttribute('aria-describedby', target.id);
}

function clearError(field, errorEls) {
  const target = errorEls.get(field.name);
  field.removeAttribute('aria-invalid');
  field.removeAttribute('aria-describedby');
  if (target) {
    target.textContent = '';
    target.hidden = true;
  }
}

function wireCustomValidator(field, name) {
  // Reset custom error so the field is valid until the validator runs.
  field.setCustomValidity('');
}

async function runCustomValidator(field, name) {
  const fn = (typeof window !== 'undefined' &&
              (window.SDX || window.SupaBind)?.validators?.[name]);
  if (typeof fn !== 'function') {
    logger.warn(`validate: custom validator "${name}" not registered`);
    return;
  }
  try {
    const result = await fn(field.value, field, field.form);
    field.setCustomValidity(result || '');
  } catch (err) {
    field.setCustomValidity('Validation failed. Please try again.');
    logger.warn(`validate: custom validator "${name}" threw`, err);
  }
}

function debounce(fn, ms) {
  let t = null;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

function randId() {
  return Math.random().toString(36).slice(2, 8);
}

// Self-register so the IIFE flavor picks this up automatically.
register('validate', initValidate, SELECTORS);
