// modules/supa-mask.js
// STATUS: stub — port from frontend/snakeman-ux/src/modules/imask.js
//
// USAGE
//   <input data-supa-mask="000-000-0000">
//   <input data-supa-mask-preset="phone-us">
//
// Presets: phone-us, phone-int, date, time, zip, zip-extended, ssn, credit-card.
//
// PORT NOTES
//   - Direct port. Add idempotency guard.
//   - Consider lazy-loading IMask only when [data-supa-mask] is present on the page.

import { register } from '../core/registry.js';

export function initMask(_root) {
  // TODO
}

register('mask', initMask, ['[data-supa-mask]', '[data-supa-mask-preset]']);
