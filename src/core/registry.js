// core/registry.js
// Module registry + MutationObserver auto-reinit.
//
// Modules call register(name, init, selectors). The IIFE flavor calls initAll()
// on DOM ready, then starts a MutationObserver that re-runs init when matching
// nodes are added (debounced).
//
// Every module's init function MUST be idempotent — guard with a data-supa-init
// sentinel attribute so re-runs on mutations are free.

const modules = [];
let started = false;
let pendingRerun = null;
let observer = null;

import { logger } from './logger.js';

/**
 * Register a module.
 * @param {string} name           Short identifier (e.g. "validate", "auth").
 * @param {Function} init         Function that wires up matching elements. Receives an
 *                                optional root parameter for scoped re-init; defaults to document.
 * @param {string[]} [selectors]  CSS selectors this module cares about. Used by the
 *                                MutationObserver to decide when to re-run.
 */
export function register(name, init, selectors = []) {
  modules.push({ name, init, selectors });
}

/**
 * Run every registered module's init pass.
 * @param {Element|Document} [root]  Optional scope for re-init.
 */
export function initAll(root) {
  modules.forEach(({ name, init }) => {
    try {
      init(root);
    } catch (err) {
      logger.warn(`[snakeman-ux] ${name} init failed`, err);
    }
  });
}

/**
 * Start watching the DOM for nodes that match any registered module's selectors.
 * Re-runs initAll() (debounced 150ms) when matching nodes appear.
 *
 * Idempotent — safe to call more than once.
 */
export function startAutoReinit() {
  if (started) return;
  started = true;

  const allSelectors = modules
    .flatMap(m => m.selectors)
    .filter(Boolean)
    .join(',');

  if (!allSelectors) {
    logger.debug('[snakeman-ux] no selectors registered, skipping MutationObserver');
    return;
  }

  const target = document.body || document.documentElement;
  if (!target || typeof MutationObserver === 'undefined') return;

  observer = new MutationObserver(mutations => {
    let shouldRerun = false;
    for (const m of mutations) {
      for (const node of m.addedNodes) {
        if (node.nodeType !== 1) continue; // element nodes only
        if (
          (node.matches && node.matches(allSelectors)) ||
          (node.querySelector && node.querySelector(allSelectors))
        ) {
          shouldRerun = true;
          break;
        }
      }
      if (shouldRerun) break;
    }
    if (!shouldRerun) return;

    clearTimeout(pendingRerun);
    pendingRerun = setTimeout(() => {
      logger.debug('[snakeman-ux] DOM mutation detected — re-running init');
      initAll();
    }, 150);
  });

  observer.observe(target, { childList: true, subtree: true });
}

/**
 * Stop the MutationObserver. Mostly useful for tests / teardown.
 */
export function stopAutoReinit() {
  if (observer) {
    observer.disconnect();
    observer = null;
  }
  started = false;
}

/**
 * Read-only snapshot of registered modules, for debugging.
 */
export function getRegisteredModules() {
  return modules.map(({ name, selectors }) => ({ name, selectors }));
}
