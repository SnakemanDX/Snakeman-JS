// modules/supa-filter.js
// STATUS: stub — port from filter.js (the 1,369-line standalone IIFE at the repo root).
//
// Client-side filter that pairs with supa-list. Reads filter category/value from
// hidden spans inside each list item, shows/hides items based on active filters.
//
// USAGE
//   <div data-supa-list data-supa-endpoint="documents">
//     <article data-supa-template>
//       <h3 data-supa-text="title"></h3>
//       <span hidden data-filter-category="type"     data-supa-text="type"></span>
//       <span hidden data-filter-category="platform" data-supa-text="platform"></span>
//     </article>
//   </div>
//
//   <div data-supa-filter>
//     <input data-search-input placeholder="Search">
//     <fieldset data-filter-group="type">
//       <label><input type="checkbox" data-filter-button data-filter-value="pdf">PDF</label>
//       <label><input type="checkbox" data-filter-button data-filter-value="docx">DOCX</label>
//     </fieldset>
//     <button data-clear-all>Clear all</button>
//     <div data-tag-container></div>
//     <div data-no-results hidden>No matches.</div>
//   </div>
//
// PORT NOTES
//   - filter.js is solid feature-wise but is one giant IIFE with a 100-line
//     config object. Split into: config builder, filter state, search engine
//     (with debounced suggestions + recent searches), URL state sync, tag UI,
//     visibility updater. Each module under 250 lines.
//   - Replace the polling pattern (setInterval until items exist) with a listener
//     for the `supa-list:loaded` event that supa-list will dispatch.
//   - Keep the `defaultsMode: 'snapshot'` behavior — that's a nice touch most
//     filter libraries don't do.
//   - Keep URL strategy options ('hash' | 'query' | 'acceptBoth').

import { register } from '../core/registry.js';

export function initFilter(_root) {
  // TODO: port from /filter.js
}

register('filter', initFilter, ['[data-supa-filter]', '[data-filter-item]']);
