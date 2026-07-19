// modules/supa-hscroll.js
// STATUS: stub — port from frontend/snakeman-ux/src/modules/hscroll.js
//
// (Note: M-Tek already ports this as data-hscroll. If a project uses both
// M-Tek and supa-bind, only one should wire it. Decision: supa-bind defers
// to M-Tek when data-hscroll is present without the supa- prefix; otherwise
// supports both attribute names for projects that use supa-bind alone.)
//
// USAGE
//   <div data-supa-hscroll data-supa-hscroll-drag="true">…</div>

import { register } from '../core/registry.js';

export function initHscroll(_root) {
  // TODO
}

register('hscroll', initHscroll, ['[data-supa-hscroll]']);
