// modules/sdx-select-placeholder.ts
// Hides the placeholder <option> once the dropdown opens — the first option
// with an empty value renders as the closed-state label but can't be
// re-selected from the list. Port of the work repo's select-placeholder.ts.
//
// USAGE
//   <select data-hide-placeholder>
//     <option value="">choose a thing…</option>
//     <option value="one">one</option>
//   </select>
//   (data-sdx-hide-placeholder / data-supa-hide-placeholder accepted)

import { register } from '../core/registry.js';
import { attrSelectors, eachNew } from '../core/attrs.js';

const SELECTORS = ['select[data-hide-placeholder]', ...attrSelectors('hide-placeholder').map(s => `select${s}`)];

export function initSelectPlaceholder(root?: ParentNode): void {
  eachNew(root, SELECTORS.join(','), 'select-placeholder', el => {
    const sel = el as HTMLSelectElement;
    const first = sel.querySelector('option');
    if (!first) return;

    if (first.value === '') {
      first.disabled = true;
      first.hidden = true;
      if (!sel.value) sel.value = '';
    }
  });
}

register('select-placeholder', initSelectPlaceholder, SELECTORS);
