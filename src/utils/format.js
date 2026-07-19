// utils/format.js
// Field-formatting helpers used by supa-list (data-supa-format="date:mm.dd.yy" etc.).
// Adapted from frontend/snakeman-ux/src/modules/supa-list.js with no behavior changes.

/**
 * Format a value based on a "type:options" string.
 * @param {*} value
 * @param {string} format e.g. "date:mm.dd.yy", "currency:USD", "number:2"
 */
export function formatValue(value, format) {
  if (value == null || value === '') return '';
  const [type, ...rest] = format.split(':');
  const options = rest.join(':'); // re-join in case options have colons
  switch (type) {
    case 'date':     return formatDate(value, options || 'short');
    case 'currency': return formatCurrency(value, options || 'USD');
    case 'number':   return formatNumber(value, options);
    default:         return String(value);
  }
}

const DATE_PRESETS = {
  short:        d => d.toLocaleDateString('en-US', { month: 'numeric', day: 'numeric', year: 'numeric' }),
  long:         d => d.toLocaleDateString('en-US', { month: 'long',    day: 'numeric', year: 'numeric' }),
  'time-only':  d => d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),
  datetime:     d => d.toLocaleString('en-US', { month: 'numeric', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }),
  'mm.dd.yy':   d => `${pad(d.getMonth() + 1)}.${pad(d.getDate())}.${String(d.getFullYear()).slice(-2)}`,
  'mm/dd/yyyy': d => `${pad(d.getMonth() + 1)}/${pad(d.getDate())}/${d.getFullYear()}`,
  'mm-dd-yyyy': d => `${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${d.getFullYear()}`,
  'yyyy-mm-dd': d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
};

export function formatDate(value, format = 'short') {
  const d = new Date(value);
  if (isNaN(d.getTime())) return String(value);
  const fn = DATE_PRESETS[format] || DATE_PRESETS.short;
  return fn(d);
}

export function formatCurrency(value, currency = 'USD') {
  const n = parseFloat(value);
  if (isNaN(n)) return String(value);
  return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(n);
}

export function formatNumber(value, options = '') {
  const n = parseFloat(value);
  if (isNaN(n)) return String(value);
  const decimals = parseInt(options, 10) || 0;
  return n.toFixed(decimals);
}

function pad(n) { return String(n).padStart(2, '0'); }
