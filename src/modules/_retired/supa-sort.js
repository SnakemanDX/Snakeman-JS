// modules/supa-sort.js
// STATUS: stub — port from cmsSort.js
//
// Client-side sort by category. Reads sort value from hidden spans, reorders
// items in the DOM. Supports text / number / date type detection.
//
// USAGE
//   <div data-supa-list data-supa-endpoint="documents">
//     <article data-supa-template>
//       <h3 data-supa-text="title"></h3>
//       <span hidden data-sort-category="title" data-sort-type="text"   data-supa-text="title"></span>
//       <span hidden data-sort-category="date"  data-sort-type="date"   data-supa-text="created_at"></span>
//       <span hidden data-sort-category="size"  data-sort-type="number" data-supa-text="size_bytes"></span>
//     </article>
//   </div>
//
//   <div data-supa-sort>
//     <button data-sort-button data-sort-category="title" data-sort-direction="asc">Title ↑</button>
//     <button data-sort-button data-sort-category="date"  data-sort-direction="desc">Newest</button>
//   </div>
//
// PORT NOTES
//   - Cleaner than filter.js to begin with (199 lines).
//   - Same polling-removal task: listen for supa-list:loaded.
//   - Keep the type-aware compare (text/number/date).

import { register } from '../core/registry.js';

export function initSort(_root) {
  // TODO: port from /cmsSort.js
}

register('sort', initSort, ['[data-supa-sort]', '[data-sort-item]']);
