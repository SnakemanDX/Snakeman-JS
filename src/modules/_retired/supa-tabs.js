// modules/supa-tabs.js
// STATUS: stub — port from frontend/snakeman-ux/src/modules/tabs-url-sync.js
//
// USAGE
//   <div data-supa-tabs-sync="product" data-supa-tabs-active-class="is-active">
//     <button data-tab-id="details" data-tab-panel="#tab-details">Details</button>
//     <button data-tab-id="pricing" data-tab-panel="#tab-pricing">Pricing</button>
//   </div>
//   <div id="tab-details">…</div>
//   <div id="tab-pricing" hidden>…</div>
//
// URL becomes ?product=details / ?product=pricing.
//
// PORT NOTES
//   - Direct port. Already simple and correct.
//   - Add idempotency guard via data-supa-init.

import { register } from '../core/registry.js';

export function initTabs(_root) {
  // TODO: port from frontend/snakeman-ux/src/modules/tabs-url-sync.js
}

register('tabs', initTabs, ['[data-supa-tabs-sync]']);
