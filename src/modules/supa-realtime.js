// modules/supa-realtime.js
// STATUS: planned — Supabase Realtime subscription that nobody else can offer.
//
// Subscribes to a Postgres channel via window.supa.channel(), and when an INSERT /
// UPDATE / DELETE comes through, finds matching elements bound by supa-list and
// updates them in place. New rows get the template clone treatment; updates rebind
// data-supa-text / data-supa-attr; deletes remove the matching element.
//
// USAGE
//   <div data-supa-list data-supa-endpoint="dealers"
//        data-supa-realtime="dealers"        <!-- table to subscribe to -->
//        data-supa-realtime-key="id">         <!-- column used to match rows -->
//     <article data-supa-template data-supa-key="id">
//       <h3 data-supa-text="name"></h3>
//     </article>
//   </div>
//
// PORT NOTES
//   - Brand new. Tight coupling with supa-list — should ship together.
//   - Subscription lifecycle: open on init, close on element removal (use a
//     MutationObserver on the list element to watch for its own removal).
//   - Must respect Row-Level Security; filter the channel to what the user can read.

import { register } from '../core/registry.js';

export function initRealtime(_root) {
  // TODO
}

register('realtime', initRealtime, ['[data-supa-realtime]']);
