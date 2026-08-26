// modules/supa-upload.ts
// File upload to Supabase Storage or a multipart endpoint (SCOPE.md Lane F).
// Composes with sdx-dropzone: a drop fills the inner file input and fires
// change — this module takes it from there.
//
// USAGE
//   <label class="dropzone" data-supa-upload
//          data-supa-bucket="public-assets"
//          data-supa-path="avatars/{user.id}/{ts}.{ext}"
//          data-supa-accept="image/*"
//          data-supa-max-size="5MB">
//     <input type="file" hidden>
//     <span>Drag a file or click to upload</span>
//     <progress hidden></progress>
//     <span data-supa-upload-result hidden></span>
//   </label>
//   <input type="hidden" name="avatar_url" data-supa-fills>
//
// MODES
//   data-supa-bucket    → supa.storage.from(bucket).upload(path, file) then
//                         getPublicUrl — requires window.supa + storage policies
//   data-supa-endpoint  → multipart POST via core/fetch (FormData {file}); the
//                         endpoint returns {url} (or {path})
//
// PATH TEMPLATE: {name} {ext} {ts} {rand} {user.id}   (default "{ts}-{name}")
// VALIDATION: data-supa-accept (type or .ext list), data-supa-max-size ("5MB",
//   "500KB", or MB number) — failures fire supa:upload-error + .is-error.
//
// RESULT: [data-supa-upload-result] inside gets src (img) or text (else) and
//   unhides; the nearest form's (else document's) [data-supa-fills] input gets
//   the URL — ready for "upload, then submit" flows.
// EVENTS (bubbling): supa:upload-start {file} · supa:upload-success
//   {url, path, size} · supa:upload-error {error, file}
// STATE: .is-uploading / .is-done / .is-error on the container; inner
//   <progress> unhidden (indeterminate) while uploading.

import { register } from '../core/registry.js';
import { logger } from '../core/logger.js';
import { readAttr, attrSelectors, eachNew } from '../core/attrs.js';
import { apiPost } from '../core/fetch.js';
import { getAuthState } from '../core/auth.js';

/* eslint-disable @typescript-eslint/no-explicit-any */

const SELECTORS = ['[data-supa-upload]', ...attrSelectors('upload')];

export function initUpload(root?: ParentNode): void {
  eachNew(root, SELECTORS.join(','), 'upload', (zone) => {
    const input = zone.querySelector<HTMLInputElement>('input[type="file"]');
    if (!input) {
      logger.warn('upload: no <input type="file"> inside', zone);
      return;
    }
    input.addEventListener('change', () => {
      const files = Array.from(input.files || []);
      if (files.length) uploadAll(zone, input, files);
    });
  });
}

async function uploadAll(zone: HTMLElement, input: HTMLInputElement, files: File[]): Promise<void> {
  for (const file of files) {
    const problem = validate(zone, file);
    if (problem) {
      fail(zone, file, new Error(problem));
      continue;
    }
    await uploadOne(zone, file);
  }
  input.value = ''; // same file can be re-picked
}

function validate(zone: HTMLElement, file: File): string | null {
  const accept = (readAttr(zone, 'accept') || '').trim();
  if (accept && !matchesAccept(file, accept)) {
    return `File type not accepted (${file.type || file.name})`;
  }
  const maxBytes = parseSize(readAttr(zone, 'max-size') || '');
  if (maxBytes > 0 && file.size > maxBytes) {
    return `File too large (${(file.size / 1048576).toFixed(1)}MB > ${(maxBytes / 1048576).toFixed(1)}MB)`;
  }
  return null;
}

function matchesAccept(file: File, accept: string): boolean {
  return accept.split(',').some((raw) => {
    const rule = raw.trim().toLowerCase();
    if (!rule) return false;
    if (rule.startsWith('.')) return file.name.toLowerCase().endsWith(rule);
    if (rule.endsWith('/*')) return file.type.toLowerCase().startsWith(rule.slice(0, -1));
    return file.type.toLowerCase() === rule;
  });
}

/** "5MB" | "500KB" | "5" (MB) → bytes; 0 = no limit */
function parseSize(raw: string): number {
  const m = raw.trim().match(/^(\d+(?:\.\d+)?)\s*(kb|mb|gb)?$/i);
  if (!m) return 0;
  const unit = { kb: 1024, mb: 1048576, gb: 1073741824 }[(m[2] || 'mb').toLowerCase()] || 1048576;
  return parseFloat(m[1]) * unit;
}

async function buildPath(zone: HTMLElement, file: File): Promise<string> {
  const template = readAttr(zone, 'path') || '{ts}-{name}';
  const ext = file.name.includes('.') ? file.name.split('.').pop()! : 'bin';
  let userId = 'anon';
  if (template.includes('{user.id}')) {
    const auth = await getAuthState();
    if (auth.user?.id) userId = auth.user.id;
  }
  return template
    .replace(/\{name\}/g, file.name.replace(/[^\w.-]/g, '_'))
    .replace(/\{ext\}/g, ext)
    .replace(/\{ts\}/g, String(Date.now()))
    .replace(/\{rand\}/g, Math.random().toString(36).slice(2, 8))
    .replace(/\{user\.id\}/g, userId);
}

async function uploadOne(zone: HTMLElement, file: File): Promise<void> {
  const progressEl = zone.querySelector<HTMLProgressElement>('progress');
  zone.classList.add('is-uploading');
  zone.classList.remove('is-done', 'is-error');
  if (progressEl) {
    progressEl.hidden = false;
    progressEl.removeAttribute('value'); // indeterminate
  }
  zone.dispatchEvent(new CustomEvent('supa:upload-start', { bubbles: true, detail: { file } }));

  try {
    const bucket = readAttr(zone, 'bucket');
    const endpoint = readAttr(zone, 'endpoint');
    let url: string;
    let path: string;

    if (bucket) {
      const supa = window.supa as any;
      if (!supa?.storage) throw new Error('window.supa with Storage is required for bucket uploads');
      path = await buildPath(zone, file);
      const { data, error } = await supa.storage.from(bucket).upload(path, file, { upsert: true });
      if (error) throw new Error(error.message || 'storage upload failed');
      path = data?.path || path;
      const { data: pub } = supa.storage.from(bucket).getPublicUrl(path);
      url = pub?.publicUrl || path;
    } else if (endpoint) {
      const fd = new FormData();
      fd.append('file', file, file.name);
      const res: any = await apiPost(endpoint, fd);
      url = res?.url || res?.publicUrl || res?.path || '';
      path = res?.path || url;
      if (!url) throw new Error('endpoint returned no url/path');
    } else {
      throw new Error('set data-supa-bucket or data-supa-endpoint');
    }

    applyResult(zone, url);
    zone.classList.add('is-done');
    zone.dispatchEvent(new CustomEvent('supa:upload-success', {
      bubbles: true,
      detail: { url, path, size: file.size, file },
    }));
    logger.debug('upload: done', url);
  } catch (error) {
    fail(zone, file, error);
  } finally {
    zone.classList.remove('is-uploading');
    if (progressEl) progressEl.hidden = true;
  }
}

function applyResult(zone: HTMLElement, url: string): void {
  const result = zone.querySelector<HTMLElement>('[data-supa-upload-result], [data-sdx-upload-result]');
  if (result) {
    if (result.tagName === 'IMG') (result as HTMLImageElement).src = url;
    else result.textContent = url;
    result.hidden = false;
  }
  const scope = zone.closest('form') || document;
  const fills = scope.querySelector<HTMLInputElement>('[data-supa-fills], [data-sdx-fills]');
  if (fills) {
    fills.value = url;
    fills.dispatchEvent(new Event('input', { bubbles: true }));
    fills.dispatchEvent(new Event('change', { bubbles: true }));
  }
}

function fail(zone: HTMLElement, file: File, error: unknown): void {
  zone.classList.add('is-error');
  zone.classList.remove('is-uploading', 'is-done');
  zone.dispatchEvent(new CustomEvent('supa:upload-error', {
    bubbles: true,
    detail: { error, file },
  }));
  const toast = (window.SDX as any)?.toast;
  if (typeof toast === 'function') {
    toast({ message: (error as Error)?.message || 'Upload failed', variant: 'danger' });
  }
  logger.warn('upload: failed', error);
}

register('upload', initUpload, SELECTORS);
