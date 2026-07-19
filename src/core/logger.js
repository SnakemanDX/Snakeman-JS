// core/logger.js
// Debug-flag-aware logger. debug() is silent unless window.__CFG.debug is true.
// warn/error always pass through. Prefixes everything with [snakeman-ux].

import { getDebug } from './config.js';

const PREFIX = '[snakeman-ux]';

export const logger = {
  debug(...args) {
    if (safeGetDebug()) console.log(PREFIX, ...args);
  },
  info(...args) {
    console.info(PREFIX, ...args);
  },
  warn(...args) {
    console.warn(PREFIX, ...args);
  },
  error(...args) {
    console.error(PREFIX, ...args);
  },
};

function safeGetDebug() {
  try { return getDebug(); }
  catch { return false; }
}
