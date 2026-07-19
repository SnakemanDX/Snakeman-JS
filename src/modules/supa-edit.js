// modules/supa-edit.js
// STATUS: planned — click-to-edit on a bound element, PATCHes the row inline.
//
// Pairs with supa-list. The element shows the bound value; on click (or double-click,
// configurable), it swaps to an <input>; on blur or Enter, PATCHes the endpoint and
// goes back to display mode. Esc cancels.
//
// USAGE
//   <div data-supa-list data-supa-endpoint="dealers" data-supa-realtime-key="id">
//     <article data-supa-template data-supa-key="id">
//       <h3 data-supa-text="name"
//           data-supa-edit="name"
//           data-supa-edit-trigger="dblclick"></h3>
//     </article>
//   </div>
//
// PORT NOTES
//   - Brand new.
//   - Requires the row to expose its primary key via data-supa-key on the template.
//   - PATCH endpoint convention: /<endpoint>/<id> with { field: newValue }.
//   - Permission: respect data-supa-role on the editable element so non-admins
//     don't get the click affordance at all (auth-gate handles the visibility,
//     edit module just doesn't bind if the element is hidden).

import { register } from '../core/registry.js';

export function initEdit(_root) {
  // TODO
}

register('edit', initEdit, ['[data-supa-edit]']);
