// modules/supa-time-gate.js
// Cheap bot protection that pairs with supa-validate.
//
// Two techniques:
//   1. Time gate — a real human takes at least N ms to read + fill a form.
//      A bot fills it instantly. Block submissions faster than the threshold.
//   2. Honeypot — a hidden field that's invisible to humans but bots will fill in.
//      If it's non-empty at submit time, drop the request.
//
// Neither is bulletproof; both are 0-cost noise reducers and stack well with
// real protection (rate limiting + captcha) on the server side.
//
// USAGE
//   <form data-supa-time-gate="2000">     <!-- min 2 seconds since the form mounted -->
//     <!-- visible fields -->
//
//     <!-- Honeypot. Visually hidden, semantically a field. Bots will fill it. -->
//     <input type="text" name="website" tabindex="-1" autocomplete="off"
//            style="position:absolute; left:-10000px; opacity:0;"
//            data-honeypot>
//
//     <button type="submit">Send</button>
//   </form>
//
//   On a failed gate the form's submit is cancelled and the form fires a
//   `supa:gate-blocked` CustomEvent with `{ reason: 'too-fast' | 'honeypot' }`
//   so you can log it / show a message if you care.

import { register } from '../core/registry.js';
import { logger } from '../core/logger.js';
import { readAttr, eachNew } from '../core/attrs.js';

// data-sdx-time-gate is canonical; data-supa-time-gate stays as an alias.
const SELECTORS = ['form[data-sdx-time-gate]', 'form[data-supa-time-gate]'];

export function initTimeGate(root) {
  eachNew(root, SELECTORS.join(','), 'time-gate', setupForm);
}

function setupForm(form) {
  const minMs = parseInt(readAttr(form, 'time-gate'), 10) || 0;
  const mountedAt = Date.now();
  const honeypot = form.querySelector('[data-honeypot]');

  form.addEventListener('submit', e => {
    // Honeypot check first — it's the strongest signal.
    if (honeypot && honeypot.value.trim() !== '') {
      e.preventDefault();
      e.stopPropagation();
      logger.debug('time-gate: honeypot triggered', form);
      form.dispatchEvent(
        new CustomEvent('supa:gate-blocked', {
          bubbles: true,
          detail: { reason: 'honeypot' },
        })
      );
      return;
    }

    if (minMs > 0 && Date.now() - mountedAt < minMs) {
      e.preventDefault();
      e.stopPropagation();
      logger.debug(`time-gate: submission blocked, < ${minMs}ms since mount`, form);
      form.dispatchEvent(
        new CustomEvent('supa:gate-blocked', {
          bubbles: true,
          detail: { reason: 'too-fast', elapsedMs: Date.now() - mountedAt },
        })
      );
      return;
    }
  });
}

register('time-gate', initTimeGate, SELECTORS);
