// core/fetch.js
// Thin fetch wrapper for the API tier (Supabase Edge Functions).
// Adapted from js-templates/api/crud.esm.js — same shape, same FormData detection,
// same error envelope handling, with better error types.
//
// Auth: if window.supa exists and has a session, the bearer token is attached
// automatically. Override via opts.headers to set your own.

import { getApiBase } from './config.js';
import { logger } from './logger.js';
import { ApiError } from './errors.js';

function buildUrl(endpoint) {
  // Absolute URLs pass through untouched (auth headers still attach).
  if (endpoint.startsWith('http://') || endpoint.startsWith('https://')) return endpoint;
  const base = getApiBase();
  const ep = endpoint.startsWith('/') ? endpoint.slice(1) : endpoint;
  return `${base}/${ep}`;
}

async function authHeader() {
  try {
    const supa = (typeof window !== 'undefined') && window.supa;
    if (!supa || !supa.auth) return {};
    const { data } = await supa.auth.getSession();
    const token = data?.session?.access_token;
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch { return {}; }
}

async function handleResponse(response, endpoint) {
  const ct = response.headers.get('content-type') || '';
  const isJson = ct.includes('application/json');

  if (!response.ok) {
    let message = `${response.status} ${response.statusText}`;
    let body;
    if (isJson) {
      try {
        body = await response.json();
        message = body?.error?.message || body?.message || message;
      } catch { /* fall through */ }
    } else {
      try { body = await response.text(); } catch { /* fall through */ }
    }
    throw new ApiError(message, { status: response.status, endpoint, body });
  }

  if (isJson) return response.json();
  return response.text();
}

async function request(method, endpoint, data, opts = {}) {
  const url = buildUrl(endpoint);
  const isFormData = data instanceof FormData;
  const headers = {
    Accept: 'application/json',
    ...(await authHeader()),
    ...(opts.headers || {}),
  };
  if (data != null && !isFormData && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  logger.debug(`${method} ${url}`, data);

  const response = await fetch(url, {
    method,
    headers,
    body: data == null ? null : isFormData ? data : JSON.stringify(data),
    ...stripUnknown(opts),
  });

  return handleResponse(response, endpoint);
}

function stripUnknown(opts) {
  const { headers, ...rest } = opts;
  return rest;
}

export const apiGet    = (endpoint, opts) => request('GET',    endpoint, null, opts);
export const apiPost   = (endpoint, data, opts) => request('POST',   endpoint, data, opts);
export const apiPut    = (endpoint, data, opts) => request('PUT',    endpoint, data, opts);
export const apiPatch  = (endpoint, data, opts) => request('PATCH',  endpoint, data, opts);
export const apiDelete = (endpoint, opts) => request('DELETE', endpoint, null, opts);
