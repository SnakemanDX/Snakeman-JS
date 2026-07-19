// modules/supa-form.js
// Declarative form submission against the same three sources as supa-list:
//   • edge            — apiPost / apiPut / apiPatch to your edge function
//   • supabase-table  — supa.from(table).insert/upsert/update/delete()
//   • webflow         — POST/PATCH through the Webflow proxy with auto-shaped
//                       { items: [{ id?, fieldData, isDraft? }] } body
//
// Composes cleanly with supa-validate (gates on form.checkValidity) and
// supa-time-gate (cancels submit if blocked); both run before us regardless
// of registration order.
//
// USAGE
//   <form data-supa-form
//         data-supa-source="edge"
//         data-supa-endpoint="contact"
//         data-supa-validate
//         data-supa-time-gate="2000"
//         data-supa-success-toast="Thanks! We'll be in touch."
//         data-supa-success-action="hide:.contact-form,show:#thank-you"
//         data-supa-error-action="show:#error-banner"
//         data-supa-reset-on-success>
//
//     <input name="email" type="email" required>
//     <span data-error-for="email"></span>
//
//     <button type="submit" data-supa-submit-text="Sending…">Send</button>
//   </form>
//
// FIELD COERCION
//   Form fields are serialized with type coercion based on the input type:
//     <input type="checkbox">          → boolean (true if checked)
//     <input type="number">            → number  (NaN dropped)
//     <select multiple>                → array of selected values
//     <input data-supa-type="json">    → JSON.parse(value)
//     <input data-supa-type="number">  → forced numeric
//     <input data-supa-type="date">    → ISO 8601 string
//     <input data-supa-type="csv">     → comma-split → array
//   Empty optional fields are omitted from the payload.
//   Fields prefixed with data-supa-skip are not included.
//
// EDIT VS CREATE
//   Add data-supa-id="<row-id>" to switch from create (POST) to update (PATCH).
//   For Webflow source, this also wires the live/draft endpoint distinction
//   via data-supa-webflow-live="true|false".
//
// COMPOUND PAYLOADS
//   data-supa-collect-fn="<name>" calls window.SupaBind.formCollectors[name]
//   with (payload, form, formData) and replaces the payload with whatever
//   the function returns. Use this for rich-text editor content, FilePond
//   uploads, or anything that lives outside native form fields.
//
// SUCCESS / ERROR ACTIONS
//   data-supa-success-action / data-supa-error-action accept comma-separated
//   directives:
//     show:<sel>       — set hidden=false on matching elements
//     hide:<sel>       — set hidden=true on matching elements
//     redirect:<url>   — window.location = url after a short delay
//     reload-list:<sel>— call SupaBind.list.reload() on each matching element
//
// EVENTS
//   supa-form:submitting  detail: { source, payload }
//   supa-form:success     detail: { source, payload, response }
//   supa-form:error       detail: { source, payload, error }

import { register } from '../core/registry.js';
import { logger } from '../core/logger.js';
import { apiPost, apiPut, apiPatch, apiDelete, apiGet } from '../core/fetch.js';
import { ApiError, ConfigError } from '../core/errors.js';

const STATE_ATTR = 'data-supa-state'; // submitting | success | error

export function initForm(root) {
  (root || document)
    .querySelectorAll('form[data-supa-form]:not([data-mtek-init])')
    .forEach(setupForm);
}

function setupForm(form) {
  // Disable native submission so we can fully control the flow.
  form.setAttribute('novalidate', '');
  form.setAttribute('data-mtek-init', 'form');

  let submitting = false;

  // If supa-shield is also on this form, defer our submit work to AFTER
  // the shield's `supa-shield:passed` event fires. The shield runs in the
  // capture phase and either stops propagation (block) or re-submits the
  // form (preflight pass). We pick up the second submit and proceed.
  const usesShield = form.hasAttribute('data-supa-shield');

  form.addEventListener('submit', async (event) => {
    // Validate or time-gate may have already cancelled this. Bail.
    if (event.defaultPrevented) return;

    // If shield is wiring this form and hasn't passed yet, let it run first.
    // Shield's capture-phase listener will either block or trigger a re-submit
    // after passing — we'll see this same handler again with passed=true.
    if (usesShield) {
      const shieldPassed = form.dataset.supaShieldPassed === 'true';
      if (!shieldPassed) {
        // The shield will dispatch `supa-shield:passed` and then call requestSubmit.
        // Stash a one-shot listener so the second submit knows shield is done.
        form.addEventListener('supa-shield:passed', () => {
          form.dataset.supaShieldPassed = 'true';
        }, { once: true });
        // Don't preventDefault — let shield's capture-phase handler do its thing.
        return;
      }
      // Reset flag so a second submission of the same form re-runs shield.
      delete form.dataset.supaShieldPassed;
    }

    event.preventDefault();

    // Re-check validity if the form opted into validate. This is belt-and-
    // suspenders against handler-registration order.
    if (form.hasAttribute('data-supa-validate') && !form.checkValidity()) {
      // validate's invalid handler will render errors; just bail.
      return;
    }

    if (submitting) {
      logger.debug('form: submit ignored, already in flight');
      return;
    }

    const source = resolveSource(form);
    if (!source) {
      logger.warn('form: no source resolvable on', form);
      return;
    }

    submitting = true;
    const submitBtn = form.querySelector('button[type="submit"], input[type="submit"]');
    const restoreBtn = swapButtonLabel(submitBtn);
    setState(form, 'submitting');

    let payload;
    try {
      payload = collectPayload(form);
    } catch (err) {
      logger.warn('form: payload collection failed', err);
      submitting = false;
      restoreBtn();
      setState(form, 'error');
      runActions(form, form.getAttribute('data-supa-error-action'));
      form.dispatchEvent(new CustomEvent('supa-form:error', {
        bubbles: true,
        detail: { source, payload: null, error: err },
      }));
      return;
    }

    form.dispatchEvent(new CustomEvent('supa-form:submitting', {
      bubbles: true,
      detail: { source, payload },
    }));

    try {
      const response = await submitTo(source, form, payload);
      setState(form, 'success');
      restoreBtn();
      submitting = false;

      runActions(form, form.getAttribute('data-supa-success-action'));
      maybeFireToast(form.getAttribute('data-supa-success-toast'), 'success');
      if (form.hasAttribute('data-supa-reset-on-success')) form.reset();

      form.dispatchEvent(new CustomEvent('supa-form:success', {
        bubbles: true,
        detail: { source, payload, response },
      }));
    } catch (err) {
      logger.warn(`form: ${source} submit failed`, err);
      setState(form, 'error');
      restoreBtn();
      submitting = false;

      runActions(form, form.getAttribute('data-supa-error-action'));
      maybeFireToast(form.getAttribute('data-supa-error-toast'), 'danger');

      form.dispatchEvent(new CustomEvent('supa-form:error', {
        bubbles: true,
        detail: { source, payload, error: err },
      }));
    }
  });
}

// --- Source resolution (mirrors supa-list) ---

function resolveSource(form) {
  const explicit = form.getAttribute('data-supa-source');
  if (explicit === 'supabase-table' || explicit === 'edge' || explicit === 'webflow') {
    return explicit;
  }
  if (form.hasAttribute('data-supa-collection')) return 'webflow';
  if (form.hasAttribute('data-supa-endpoint'))    return 'edge';
  if (form.hasAttribute('data-supa-table'))       return 'supabase-table';
  return null;
}

async function submitTo(source, form, payload) {
  switch (source) {
    case 'edge':           return submitToEdge(form, payload);
    case 'supabase-table': return submitToSupabase(form, payload);
    case 'webflow':        return submitToWebflow(form, payload);
    default: throw new ConfigError(`unknown source: ${source}`);
  }
}

async function submitToEdge(form, payload) {
  const endpoint = form.getAttribute('data-supa-endpoint');
  if (!endpoint) throw new ConfigError('data-supa-endpoint is required for edge source');

  const id = form.getAttribute('data-supa-id');
  const method = (form.getAttribute('data-supa-method')
    || (id ? 'PATCH' : 'POST')).toUpperCase();

  // If editing, append id to endpoint unless the user provided a full path.
  const url = id && !endpoint.includes(id)
    ? (endpoint.endsWith('/') ? `${endpoint}${id}` : `${endpoint}/${id}`)
    : endpoint;

  switch (method) {
    case 'POST':   return apiPost(url, payload);
    case 'PUT':    return apiPut(url, payload);
    case 'PATCH':  return apiPatch(url, payload);
    case 'DELETE': return apiDelete(url);
    case 'GET':    return apiGet(url); // rare but supported (e.g. server-side validation hop)
    default: throw new ConfigError(`unsupported method: ${method}`);
  }
}

async function submitToSupabase(form, payload) {
  const supa = (typeof window !== 'undefined') && window.supa;
  if (!supa) throw new ConfigError('window.supa is not initialized');

  const table = form.getAttribute('data-supa-table');
  if (!table) throw new ConfigError('data-supa-table is required for supabase-table source');

  const id = form.getAttribute('data-supa-id');
  const method = (form.getAttribute('data-supa-method') ||
                  (id ? 'update' : 'insert')).toLowerCase();

  let query = supa.from(table);
  switch (method) {
    case 'insert': query = query.insert(payload); break;
    case 'upsert': query = query.upsert(payload); break;
    case 'update': {
      if (!id) throw new ConfigError('data-supa-id is required for update');
      query = query.update(payload).eq('id', id);
      break;
    }
    case 'delete': {
      if (!id) throw new ConfigError('data-supa-id is required for delete');
      query = query.delete().eq('id', id);
      break;
    }
    default: throw new ConfigError(`unsupported method: ${method}`);
  }
  const { data, error } = await query.select();
  if (error) throw new ApiError(error.message, { body: error });
  return data;
}

async function submitToWebflow(form, payload) {
  const collectionId = form.getAttribute('data-supa-collection');
  if (!collectionId) throw new ConfigError('data-supa-collection is required for webflow source');

  const proxy = form.getAttribute('data-supa-webflow-proxy')
    || (typeof window !== 'undefined' && window.__CFG?.webflowProxyEndpoint)
    || 'webflow/cms';

  const id = form.getAttribute('data-supa-id');
  const isLive = form.getAttribute('data-supa-webflow-live') === 'true';
  // Webflow draft state — defaults to draft on create unless the form opts into live.
  const isDraft = form.getAttribute('data-supa-webflow-is-draft') !== 'false';

  // Webflow API v2 body shape:
  //   POST  /collections/{id}/items         { items: [{ fieldData, isDraft }] }
  //   PATCH /collections/{id}/items/{item}  { items: [{ id, fieldData }] }    // draft
  //   PATCH /collections/{id}/items/{item}/live  same                          // live
  //   DELETE /collections/{id}/items/{item}                                    // either state
  const item = id ? { id, fieldData: payload } : { fieldData: payload, isDraft };

  // Body params for the proxy. The proxy is a thin pass-through that adds the
  // Webflow API token and forwards to the right Webflow endpoint. We tell it
  // exactly which Webflow endpoint to hit so it stays dumb.
  const body = {
    collectionId,
    items: [item],
    ...(id ? { itemId: id, isLive } : {}),
  };

  if (id) {
    return apiPatch(proxy, body);
  }
  return apiPost(proxy, body);
}

// --- Payload collection ---

/**
 * Build a typed payload from form fields. Honors data-supa-type overrides,
 * coerces checkboxes/numbers/multi-selects, drops empty optional fields,
 * skips fields with data-supa-skip. Then runs an optional collector function
 * that can replace the entire payload (for rich text, file inputs, etc.).
 */
function collectPayload(form) {
  const payload = {};

  Array.from(form.elements).forEach(field => {
    if (!field.name) return;
    if (field.disabled) return;
    if (field.hasAttribute('data-supa-skip')) return;
    if (['INPUT', 'SELECT', 'TEXTAREA'].indexOf(field.tagName) === -1) return;

    const explicitType = field.getAttribute('data-supa-type');
    const value = readField(field, explicitType);

    if (value === undefined) return; // skip empty optionals
    payload[field.name] = value;
  });

  // Auto-attach attribution if both:
  //   (a) the supa-attribution module is loaded (window.SupaBind.attribution exists)
  //   (b) the form opts in via data-supa-attach-attribution (default: false)
  //       OR the global default is on (window.SupaBind.attachAttributionToForms = true)
  // Attribution lives under payload._attribution to keep the namespace clean
  // and not collide with form fields.
  const formOptIn   = form.hasAttribute('data-supa-attach-attribution');
  const globalOptIn = (typeof window !== 'undefined') &&
                      window.SupaBind?.attachAttributionToForms === true;
  if (formOptIn || globalOptIn) {
    const attr = (typeof window !== 'undefined') &&
                 window.SupaBind?.attribution?.get?.();
    if (attr) payload._attribution = attr;
  }

  // Custom collector hook — receives the auto-collected payload and can
  // mutate or replace it (Quill content, FilePond serverIds, computed fields).
  const collectorName = form.getAttribute('data-supa-collect-fn');
  if (collectorName) {
    const fn = (typeof window !== 'undefined') &&
               window.SupaBind?.formCollectors?.[collectorName];
    if (typeof fn === 'function') {
      const formData = new FormData(form);
      const result = fn(payload, form, formData);
      if (result && typeof result === 'object') return result;
    } else {
      logger.warn(`form: collector "${collectorName}" not registered`);
    }
  }

  return payload;
}

function readField(field, explicitType) {
  // Explicit override beats native type detection.
  if (explicitType) {
    const raw = field.value;
    if (raw === '' || raw == null) return field.required ? '' : undefined;
    switch (explicitType) {
      case 'number': {
        const n = parseFloat(raw);
        return isNaN(n) ? undefined : n;
      }
      case 'json': {
        try { return JSON.parse(raw); }
        catch { return undefined; }
      }
      case 'csv':  return raw.split(',').map(s => s.trim()).filter(Boolean);
      case 'date': return new Date(raw).toISOString();
      case 'bool': return raw === 'true' || raw === '1';
      default:     return raw;
    }
  }

  // Native type-aware reads.
  if (field.type === 'checkbox') {
    if (!field.name) return undefined;
    return field.checked;
  }
  if (field.type === 'radio') {
    return field.checked ? field.value : undefined;
  }
  if (field.tagName === 'SELECT' && field.multiple) {
    return Array.from(field.selectedOptions).map(o => o.value);
  }
  if (field.type === 'number') {
    if (field.value === '') return field.required ? '' : undefined;
    const n = parseFloat(field.value);
    return isNaN(n) ? undefined : n;
  }
  if (field.type === 'file') {
    // Files are best handled via the supa-upload module first; supa-form
    // collects only file metadata if you've stashed a URL on data-uploaded-url.
    return field.dataset.uploadedUrl || undefined;
  }

  // Plain text / textarea / hidden / etc.
  if (field.value === '') {
    return field.required ? '' : undefined;
  }
  return field.value;
}

// --- UI side-effects ---

function swapButtonLabel(btn) {
  if (!btn) return () => {};
  const original = btn.innerHTML;
  const wasDisabled = btn.disabled;
  const newLabel = btn.getAttribute('data-supa-submit-text');
  if (newLabel) btn.innerHTML = newLabel;
  btn.disabled = true;
  return () => {
    btn.innerHTML = original;
    btn.disabled = wasDisabled;
  };
}

function setState(form, state) {
  form.setAttribute(STATE_ATTR, state);
}

/**
 * Parse a directive string and run each one.
 *   "hide:.contact-form,show:#thank-you,redirect:/thanks,reload-list:#blog-list"
 */
function runActions(form, directives) {
  if (!directives) return;
  directives.split(',').map(s => s.trim()).filter(Boolean).forEach(directive => {
    const [action, ...rest] = directive.split(':');
    const target = rest.join(':'); // re-join in case URLs contain colons
    switch (action) {
      case 'hide':
        document.querySelectorAll(target).forEach(el => el.hidden = true);
        break;
      case 'show':
        document.querySelectorAll(target).forEach(el => el.hidden = false);
        break;
      case 'redirect':
        // Small delay so the success toast/event has time to render.
        setTimeout(() => { window.location.href = target; }, 400);
        break;
      case 'reload-list': {
        const reload = window.SupaBind?.list?.reload;
        if (typeof reload !== 'function') {
          logger.warn('form: reload-list action requires SupaBind.list.reload');
          return;
        }
        document.querySelectorAll(target).forEach(el => reload(el));
        break;
      }
      default:
        logger.warn(`form: unknown action "${action}"`);
    }
  });
}

function maybeFireToast(message, variant) {
  if (!message) return;
  const toast = window.SupaBind?.toast || window.MTek?.toast;
  if (typeof toast === 'function') {
    toast({ message, variant, position: 'br' });
  }
}

register('form', initForm, ['form[data-supa-form]']);
