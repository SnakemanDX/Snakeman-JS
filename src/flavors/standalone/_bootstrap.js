// flavors/standalone/_bootstrap.js
// Shared bootstrap for per-module standalone IIFE builds.
// Each standalone entry imports its module (which self-registers via
// registry.register at the bottom of the module file), then calls boot().
// The all-in-one iife.js flavor uses the same helper so the two stay aligned.

import { initAll, startAutoReinit, register, getRegisteredModules } from '../../core/registry.js';
import { onReady } from '../../core/dom-ready.js';
import { logger } from '../../core/logger.js';
import { checkConfig } from '../../core/config.js';

export function boot() {
  onReady(() => {
    const cfg = checkConfig();
    if (!cfg.ok) {
      logger.debug(
        'not configured — missing window.__CFG fields: ' + cfg.missing.join(', ') +
        '. Modules that depend on the API tier will fail until set.'
      );
    }
    initAll();
    startAutoReinit();
    logger.debug('booted with modules:', getRegisteredModules().map(m => m.name).join(', '));
  });

  // Universal public API. Every bundle — all-in-one or standalone — exposes the
  // same object under both globals, so multiple standalones on one page compose.
  const G = (typeof window !== 'undefined' && (window.SDX || window.SupaBind)) || {};
  if (typeof window !== 'undefined' && window.SDX && window.SupaBind && window.SDX !== window.SupaBind) {
    Object.assign(G, window.SupaBind);
  }
  G.init           = initAll;
  G.register       = register;
  G.formatters     = G.formatters     || {};
  G.validators     = G.validators     || {};
  G.formCollectors = G.formCollectors || {};
  if (typeof window !== 'undefined') {
    window.SDX = G;
    window.SupaBind = G;
    // Alias window.MTek when the real global-behaviors.js isn't present, so
    // component standalones expose the same page-facing API it did.
    if (!window.MTek) {
      G.__sdx = true;
      window.MTek = G;
    }
  }
}
