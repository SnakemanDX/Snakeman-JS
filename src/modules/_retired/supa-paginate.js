// modules/supa-paginate.js
// STATUS: planned — Finsweet CMS Load equivalent.
//
// Two modes:
//   data-supa-paginate="cursor"  — opaque cursor returned by your endpoint
//   data-supa-paginate="offset"  — limit/offset on each request
//
// Two UX patterns:
//   data-supa-load-more         — button labeled "Load more", appends rows
//   data-supa-infinite          — IntersectionObserver on a sentinel triggers loads
//
// USAGE
//   <div data-supa-list data-supa-endpoint="blogs"
//        data-supa-paginate="cursor" data-supa-page-size="12">
//     <article data-supa-template>...</article>
//     <button data-supa-load-more>Load more</button>
//     <div data-supa-loading hidden>Loading…</div>
//     <div data-supa-end hidden>End of results</div>
//   </div>
//
// PORT NOTES
//   - Brand new — Finsweet's CMS Load is the spec to study but reimplement cleanly.
//   - Coordinate with supa-list: paginate triggers, list does the binding.

import { register } from '../core/registry.js';

export function initPaginate(_root) {
  // TODO
}

register('paginate', initPaginate, ['[data-supa-paginate]', '[data-supa-load-more]', '[data-supa-infinite]']);
