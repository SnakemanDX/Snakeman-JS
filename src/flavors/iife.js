// flavors/iife.js
// Sitewide <script> entry. Importing each module file triggers its self-registration
// (each module calls register(...) at the bottom of the file). Then we boot.
//
// Output: dist/supa-bind.iife.min.js
// Globals: window.SDX (canonical) and window.SupaBind (alias — same object).

import { initAll, startAutoReinit, register, getRegisteredModules } from '../core/registry.js';
import { onReady } from '../core/dom-ready.js';
import { logger } from '../core/logger.js';
import { checkConfig } from '../core/config.js';

// --- Self-registering modules ---
// Just importing them triggers the register() call at the bottom of each file.
// Comment any module out to drop it from this build.

// Frontend lane (data-sdx-*, legacy spellings aliased)
import '../modules/supa-validate.js';
import '../modules/supa-time-gate.js';
import '../modules/supa-shield.js';
import '../modules/sdx-attribution.js';
import '../modules/sdx-icon.js';
import '../modules/sdx-mask.js';
import '../modules/sdx-select-placeholder.js';
import '../modules/sdx-tabs.js';
import '../modules/sdx-hscroll.js';

// List engine (Phase 2 — filter/sort/paginate/search/URL sync live inside;
// sources: dom / edge / supabase-table / webflow / json)
import '../modules/sdx-list.js';
import '../modules/sdx-load.js';
import '../modules/sdx-export.js';

// Component lane (Phase 3 — ported from global-behaviors.js; each module
// stands down when the real global-behaviors.js owns the page)
import '../modules/sdx-modal.js';
import '../modules/sdx-toast.js';
import '../modules/sdx-copy.js';
import '../modules/sdx-popover.js';
import '../modules/sdx-cmdk.js';
import '../modules/sdx-drawer.js';
import '../modules/sdx-accordion.js';
import '../modules/sdx-carousel.js';
import '../modules/sdx-range.js';
import '../modules/sdx-combobox.js';
import '../modules/sdx-stepper.js';
import '../modules/sdx-otp.js';
import '../modules/sdx-dropzone.js';
import '../modules/sdx-date-picker.js';

// Flagships + QoL (Phase 4)
import '../modules/sdx-form-steps.js';
import '../modules/sdx-show-when.js';
import '../modules/sdx-prefill.js';
import '../modules/sdx-form-extras.js';
import '../modules/sdx-hotkey.js';
import '../modules/sdx-favorites.js';
import '../modules/sdx-swap.js';
import '../modules/sdx-ab.js';
import '../modules/sdx-video.js';
import '../modules/sdx-inview.js';
import '../modules/sdx-lightbox.js';
import '../modules/sdx-anchor.js';
import '../modules/sdx-scrollspy.js';
import '../modules/sdx-header.js';
import '../modules/sdx-progress.js';
import '../modules/sdx-time.js';
import '../modules/sdx-countdown.js';
import '../modules/sdx-countup.js';
import '../modules/sdx-share.js';
import '../modules/sdx-external-links.js';
import '../modules/sdx-current-nav.js';

// Backend lane (data-supa-* — Phase 5 complete)
import '../modules/supa-auth.js';
import '../modules/supa-form.js';
import '../modules/supa-realtime.js';
import '../modules/supa-edit.js';
import '../modules/supa-upload.js';
import '../modules/supa-count.js';
import '../modules/supa-favorites-sync.js';

// --- Boot ---

onReady(() => {
  const cfg = checkConfig();
  if (!cfg.ok) {
    logger.warn(
      `not configured — missing window.__CFG fields: ${cfg.missing.join(', ')}. ` +
      `Modules that depend on the API tier will fail until set.`
    );
  }
  initAll();
  startAutoReinit();
  logger.debug('booted with modules:', getRegisteredModules().map(m => m.name).join(', '));
});

// --- Public API ---
// One object, two names: window.SDX is canonical (SCOPE.md §2), window.SupaBind
// stays as a compatibility alias until 1.0. Modules that ran before this entry
// (sdx-attribution binds its API at import time) may have created either global;
// merge whatever exists so nothing is lost.
const G = (typeof window !== 'undefined' && (window.SDX || window.SupaBind)) || {};
if (typeof window !== 'undefined' && window.SDX && window.SupaBind && window.SDX !== window.SupaBind) {
  Object.assign(G, window.SupaBind);
}

G.init = initAll;
G.register = register;
G.modules = getRegisteredModules;

// Slot for user-defined custom validators (used by supa-validate's data-validate-fn).
G.validators = G.validators || {};

// Slot for user-defined formatters (used by supa-list's data-supa-format-fn).
G.formatters = G.formatters || {};

// Slot for user-defined form collectors (used by supa-form's
// data-supa-collect-fn; lets you inject Quill content, FilePond serverIds,
// or any computed field that doesn't live in the form natively).
G.formCollectors = G.formCollectors || {};

// Per-module imperative APIs.
import { reloadList, getListInstance } from '../modules/sdx-list.js';
G.list = G.list || {};
G.list.reload = reloadList;
G.list.get = getListInstance;

if (typeof window !== 'undefined') {
  window.SDX = G;
  window.SupaBind = G;
  // When the real global-behaviors.js isn't on the page, our component modules
  // own the components — alias window.MTek so page code calling MTek.toast(),
  // MTek.openCmdk(), etc. keeps working after the script swap. The __sdx stamp
  // is what core/coexist.js checks to tell the alias from the genuine article.
  if (!window.MTek) {
    G.__sdx = true;
    window.MTek = G;
  }
}
