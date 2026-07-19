// modules/sdx-list.ts
// Module wrapper for the list engine (src/list/) — the merged supa-list.
// Trigger: data-supa-list (canonical for now — it spans both lanes) or
// data-sdx-list. See src/list/index.ts for sources, events, and config.
//
//   <div data-supa-list data-supa-endpoint="dealers">…</div>   fetch + render + engine
//   <div data-sdx-list>…existing .w-dyn-item elements…</div>   zero-backend DOM engine
//
// PROGRAMMATIC API
//   import { reloadList, getListInstance } from 'supa-bind';
//   SDX.list.reload(el)  — same function, global flavor

import { register } from '../core/registry.js';
import { eachNew } from '../core/attrs.js';
import { mountList, reloadList, getListInstance, initStandaloneFilter } from '../list/index.js';

const SELECTORS = ['[data-supa-list]', '[data-sdx-list]'];

export function initList(root?: ParentNode): void {
  eachNew(root, SELECTORS.join(','), 'list', el => {
    mountList(el);
  });
  // Filter UI with no list wrapper at all (work-site markup) still works.
  initStandaloneFilter();
}

export { reloadList, getListInstance };

register('list', initList, SELECTORS);

// Imperative API on the shared global (kept API-compatible with pre-merge
// supa-bind: supa-form's success action `reload-list:` calls SupaBind.list.reload).
if (typeof window !== 'undefined') {
  window.SDX = window.SDX || {};
  (window.SDX as any).list = (window.SDX as any).list || {};
  (window.SDX as any).list.reload = reloadList;
  (window.SDX as any).list.get = getListInstance;
}
