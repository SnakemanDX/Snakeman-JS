// modules/supa-list.js
// Declarative list rendering with three swappable data sources:
//   • supabase-table  — direct Supabase client query (window.supa)
//   • edge            — Supabase Edge Function endpoint (via apiGet)
//   • webflow         — Webflow CMS Items API (via a proxy endpoint that adds
//                       the Webflow API token server-side; auto-unwraps items[].fieldData)
//
// The same data-supa-text / data-supa-attr / data-supa-format markup binds
// rows regardless of which source produced them. This is the win — your
// templates don't care if the data came from Supabase or Webflow.
//
// USAGE
//   <div data-supa-list
//        data-supa-source="edge"
//        data-supa-endpoint="dealers"
//        data-supa-limit="20"
//        data-supa-order="name.asc"
//        data-supa-where="region:west,status:active">
//     <article data-supa-template>
//       <h3 data-supa-text="name"></h3>
//       <p  data-supa-text="city"></p>
//       <a  data-supa-attr="href:website_url" data-supa-text="website_label"></a>
//       <time data-supa-text="created_at" data-supa-format="date:mm.dd.yy"></time>
//     </article>
//     <div data-supa-empty hidden>No results.</div>
//     <div data-supa-loading hidden>Loading…</div>
//     <div data-supa-error   hidden>Couldn't load. Please retry.</div>
//   </div>
//
// SOURCES
//   data-supa-source="supabase-table"
//     data-supa-table="dealers"
//     data-supa-where="col:val,col2:val2"   // simple eq filters
//     data-supa-order="name.asc"
//     data-supa-limit="20"
//
//   data-supa-source="edge"
//     data-supa-endpoint="dealers/list"     // POST'd to apiBase
//     data-supa-method="POST"               // optional, defaults to GET
//     data-supa-where / data-supa-order / data-supa-limit forwarded as query params (GET)
//                                          or body (POST)
//
//   data-supa-source="webflow"
//     data-supa-collection="<collection_id>"
//     data-supa-webflow-proxy="webflow/cms"   // edge function that proxies Webflow API
//                                             // (defaults to __CFG.webflowProxyEndpoint)
//     data-supa-limit="100" data-supa-offset="0"
//
// Auto-detect: if the element omits data-supa-source we try in order:
//   webflow if data-supa-collection present
//   edge    if data-supa-endpoint present
//   supabase-table if data-supa-table present
//
// EVENTS
//   supa-list:loading  detail: { source, el }
//   supa-list:loaded   detail: { source, el, count, rows }
//   supa-list:error    detail: { source, el, error }
//
// PROGRAMMATIC API
//   import { reloadList } from 'supa-bind';
//   await reloadList(el);

import { register } from '../core/registry.js';
import { logger } from '../core/logger.js';
import { apiGet, apiPost } from '../core/fetch.js';
import { ApiError, ConfigError } from '../core/errors.js';
import { formatValue } from '../utils/format.js';

const STATE_ATTR = 'data-supa-state'; // current state on the list element: idle | loading | loaded | error | empty

export function initList(root) {
  (root || document)
    .querySelectorAll('[data-supa-list]:not([data-mtek-init])')
    .forEach(el => {
      // Mark before kicking off the async fetch so the MutationObserver
      // doesn't try to wire it twice.
      el.setAttribute('data-mtek-init', 'list');
      load(el).catch(err => logger.warn('list: load failed', err));
    });
}

/**
 * Public: trigger a fresh load on a previously-rendered list. Existing rendered
 * rows are removed; the original template is restored from cache and re-cloned.
 */
export async function reloadList(el) {
  if (!el || !el.matches('[data-supa-list]')) return;
  return load(el, { force: true });
}

// --- Internal state stash on the element ---
// We squirrel a tiny object onto the element so reload() can find the original
// template and dispose of any rendered rows.
const STATE = new WeakMap();

async function load(el, { force = false } = {}) {
  const source = resolveSource(el);
  if (!source) {
    logger.warn('list: no source resolvable on', el);
    setState(el, 'error');
    return;
  }

  // Cache the template the first time we see this list. force=true wipes any
  // previously-rendered rows so we can clone fresh from the cached template.
  let stash = STATE.get(el);
  if (!stash || force) {
    if (force && stash) clearRenderedRows(el, stash);
    stash = stash && force
      ? stash // keep the cached template but wipe rows
      : grabTemplate(el);
    STATE.set(el, stash);
  }

  if (!stash.template) {
    logger.warn('list: no [data-supa-template] inside', el);
    setState(el, 'error');
    return;
  }

  setState(el, 'loading');
  el.dispatchEvent(new CustomEvent('supa-list:loading', {
    bubbles: true,
    detail: { source, el },
  }));

  let rows = [];
  try {
    rows = await fetchRows(el, source);
  } catch (err) {
    logger.warn(`list: ${source} fetch failed`, err);
    setState(el, 'error');
    el.dispatchEvent(new CustomEvent('supa-list:error', {
      bubbles: true,
      detail: { source, el, error: err },
    }));
    return;
  }

  // Transform hook — fires after fetch, before render. Handlers can either
  // mutate rows in place (row.computed = ...) or replace the array
  // wholesale (e.detail.rows = rows.map(...)). Whatever ends up on
  // event.detail.rows after dispatch is what gets rendered.
  //
  // Also runs for empty result sets, in case a handler wants to inject
  // placeholder rows or log the empty state.
  const transformEvent = new CustomEvent('supa-list:transform', {
    bubbles: true,
    detail: { source, el, rows },
  });
  el.dispatchEvent(transformEvent);
  rows = Array.isArray(transformEvent.detail.rows) ? transformEvent.detail.rows : rows;

  if (!rows || rows.length === 0) {
    setState(el, 'empty');
    el.dispatchEvent(new CustomEvent('supa-list:loaded', {
      bubbles: true,
      detail: { source, el, count: 0, rows: [] },
    }));
    return;
  }

  renderRows(el, stash, rows);
  setState(el, 'loaded');
  el.dispatchEvent(new CustomEvent('supa-list:loaded', {
    bubbles: true,
    detail: { source, el, count: rows.length, rows },
  }));
}

// --- Source resolution ---

function resolveSource(el) {
  const explicit = el.getAttribute('data-supa-source');
  if (explicit === 'supabase-table' || explicit === 'edge' || explicit === 'webflow') {
    return explicit;
  }
  if (el.hasAttribute('data-supa-collection')) return 'webflow';
  if (el.hasAttribute('data-supa-endpoint'))    return 'edge';
  if (el.hasAttribute('data-supa-table'))       return 'supabase-table';
  return null;
}

async function fetchRows(el, source) {
  switch (source) {
    case 'supabase-table': return fetchFromSupabaseTable(el);
    case 'edge':           return fetchFromEdge(el);
    case 'webflow':        return fetchFromWebflow(el);
    default: throw new ConfigError(`unknown source: ${source}`);
  }
}

async function fetchFromSupabaseTable(el) {
  const supa = (typeof window !== 'undefined') && window.supa;
  if (!supa) throw new ConfigError('window.supa is not initialized');

  const table = el.getAttribute('data-supa-table');
  if (!table) throw new ConfigError('data-supa-table is required for supabase-table source');

  const limit = parseInt(el.getAttribute('data-supa-limit'), 10);
  const order = el.getAttribute('data-supa-order'); // "col.asc" or "col.desc"
  const where = el.getAttribute('data-supa-where'); // "col:val,col2:val2"

  let query = supa.from(table).select(el.getAttribute('data-supa-select') || '*');

  if (where) {
    parseWhere(where).forEach(([col, val]) => { query = query.eq(col, val); });
  }
  if (order) {
    const [col, dir] = order.split('.');
    if (col) query = query.order(col, { ascending: (dir || 'asc') !== 'desc' });
  }
  if (limit > 0) query = query.limit(limit);

  const { data, error } = await query;
  if (error) throw new ApiError(error.message, { body: error });
  return data || [];
}

async function fetchFromEdge(el) {
  const endpoint = el.getAttribute('data-supa-endpoint');
  if (!endpoint) throw new ConfigError('data-supa-endpoint is required for edge source');

  const method = (el.getAttribute('data-supa-method') || 'GET').toUpperCase();
  const limit = el.getAttribute('data-supa-limit');
  const order = el.getAttribute('data-supa-order');
  const where = el.getAttribute('data-supa-where');

  if (method === 'POST') {
    const body = {};
    if (limit) body.limit = parseInt(limit, 10);
    if (order) body.order = order;
    if (where) body.where = parseWhere(where).reduce((o, [k, v]) => (o[k] = v, o), {});
    const data = await apiPost(endpoint, body);
    return unwrapRows(data);
  }

  // GET with query string
  const params = new URLSearchParams();
  if (limit) params.set('limit', limit);
  if (order) params.set('order', order);
  if (where) params.set('where', where);
  const qs = params.toString();
  const data = await apiGet(qs ? `${endpoint}?${qs}` : endpoint);
  return unwrapRows(data);
}

async function fetchFromWebflow(el) {
  const collectionId = el.getAttribute('data-supa-collection');
  if (!collectionId) throw new ConfigError('data-supa-collection is required for webflow source');

  // Proxy endpoint that adds the Webflow API token server-side. Browser-side
  // cannot hold the token directly, so we go through your edge function.
  const proxy = el.getAttribute('data-supa-webflow-proxy')
    || (typeof window !== 'undefined' && window.__CFG?.webflowProxyEndpoint)
    || 'webflow/cms';

  const limit  = el.getAttribute('data-supa-limit') || '100';
  const offset = el.getAttribute('data-supa-offset') || '0';
  const live   = el.getAttribute('data-supa-webflow-live') !== 'false'; // default to live items

  const params = new URLSearchParams({ collectionId, limit, offset });
  if (!live) params.set('staged', 'true');

  const data = await apiGet(`${proxy}?${params.toString()}`);
  // Webflow API v2 returns { items: [{ id, fieldData: {...}, isDraft, ... }], pagination: {...} }
  // Flatten so our binding can use top-level field names.
  const items = data?.items || data?.rows || data?.data || [];
  return items.map(item => ({
    id: item.id,
    isDraft: item.isDraft,
    isArchived: item.isArchived,
    createdOn: item.createdOn,
    lastUpdated: item.lastUpdated,
    ...(item.fieldData || {}),
  }));
}

// --- Template + render ---

function grabTemplate(el) {
  const template = el.querySelector('[data-supa-template]');
  if (!template) return { template: null };
  // Clone the template node and detach. We keep the original in the DOM so
  // the user can see their template in the Designer; we render alongside it.
  const cached = template.cloneNode(true);
  cached.removeAttribute('data-supa-template');
  // Where to append rendered rows: same parent as the template by default.
  const target = template.parentElement && el.contains(template.parentElement)
    ? template.parentElement
    : el;
  // Hide the template itself so it doesn't render as an empty row at runtime.
  template.hidden = true;
  return { template: cached, target, rendered: [] };
}

function clearRenderedRows(el, stash) {
  if (!stash.rendered) return;
  stash.rendered.forEach(node => node.remove());
  stash.rendered = [];
}

function renderRows(el, stash, rows) {
  // Wipe any previously-rendered rows (e.g. from a reload). We track them
  // in stash.rendered so we don't accidentally remove sibling content the
  // page author put in the same parent.
  clearRenderedRows(el, stash);

  rows.forEach(row => {
    const node = stash.template.cloneNode(true);
    bindNode(node, row);
    stash.target.appendChild(node);
    stash.rendered.push(node);
  });
}

function bindNode(node, row) {
  // Text bindings: data-supa-text="field" + optional data-supa-format="date:mm.dd.yy"
  node.querySelectorAll('[data-supa-text]').forEach(el => {
    const field = el.getAttribute('data-supa-text');
    if (!field) return;
    const value = pluck(row, field);
    if (value == null) return;
    const fmt = el.getAttribute('data-supa-format');
    const fmtFn = el.getAttribute('data-supa-format-fn');
    if (fmtFn) {
      const fn = window.SupaBind?.formatters?.[fmtFn];
      el.textContent = (typeof fn === 'function') ? fn(value, row) : String(value);
    } else if (fmt) {
      el.textContent = formatValue(value, fmt);
    } else {
      el.textContent = String(value);
    }
  });

  // Attribute bindings: data-supa-attr="href:website_url,src:logo_url"
  node.querySelectorAll('[data-supa-attr]').forEach(el => {
    const mapping = el.getAttribute('data-supa-attr');
    if (!mapping) return;
    mapping.split(',').forEach(pair => {
      const [attr, field] = pair.split(':').map(s => s && s.trim());
      if (!attr || !field) return;
      const value = pluck(row, field);
      if (value == null) return;
      el.setAttribute(attr, String(value));
    });
  });

  // Class toggle bindings: data-supa-class="active:isFeatured,published:!isDraft"
  // Adds the class when the field is truthy, removes it when falsy.
  // Prefix the field with "!" to invert.
  node.querySelectorAll('[data-supa-class]').forEach(el => {
    const mapping = el.getAttribute('data-supa-class');
    if (!mapping) return;
    mapping.split(',').forEach(pair => {
      const [cls, rawField] = pair.split(':').map(s => s && s.trim());
      if (!cls || !rawField) return;
      const invert = rawField.startsWith('!');
      const field = invert ? rawField.slice(1) : rawField;
      const value = pluck(row, field);
      const truthy = !!value;
      el.classList.toggle(cls, invert ? !truthy : truthy);
    });
  });

  // Stash the row id on the rendered node so other modules (edit, delete,
  // realtime) can find it.
  if (row.id != null) node.setAttribute('data-supa-row-id', String(row.id));
}

/**
 * Pluck a (possibly nested) field from a row.
 *   pluck({ a: { b: 1 }}, 'a.b') === 1
 */
function pluck(row, path) {
  if (!path.includes('.')) return row[path];
  return path.split('.').reduce((acc, key) => (acc == null ? acc : acc[key]), row);
}

/**
 * "col:val,col2:val2" → [["col","val"], ["col2","val2"]]
 */
function parseWhere(s) {
  return s.split(',')
    .map(pair => pair.split(':').map(p => p && p.trim()))
    .filter(([k, v]) => k && v != null);
}

/** Edge functions sometimes return { rows: [...] } or { data: [...] }. Unwrap. */
function unwrapRows(data) {
  if (Array.isArray(data)) return data;
  return data?.rows || data?.data || data?.items || [];
}

function setState(el, state) {
  el.setAttribute(STATE_ATTR, state);
  // Toggle visibility of the empty/loading/error slots if present.
  toggle(el.querySelector(':scope > [data-supa-loading]'), state === 'loading');
  toggle(el.querySelector(':scope > [data-supa-empty]'),   state === 'empty');
  toggle(el.querySelector(':scope > [data-supa-error]'),   state === 'error');
}

function toggle(el, on) {
  if (!el) return;
  el.hidden = !on;
}

// Self-register so the IIFE flavor picks this up automatically.
register('list', initList, ['[data-supa-list]']);

// Expose imperative API on window.SupaBind.list so both standalone and
// all-in-one bundles share the same public surface.
if (typeof window !== 'undefined') {
  window.SupaBind = window.SupaBind || {};
  window.SupaBind.list = window.SupaBind.list || {};
  window.SupaBind.list.reload = reloadList;
}
