// modules/sdx-dropzone.ts
// File dropzone: drag-over styling + dropped files forwarded to the wrapped
// file input (with a change event so form logic runs). Ported from
// global-behaviors.js — contract unchanged (pairs with M-Tek CSS: .dropzone).
//
// USAGE
//   <label class="dropzone">
//     <input type="file" multiple>
//     Drop files here or click to browse
//   </label>
//
// Purely frontend — supa-upload (Phase 5) builds storage upload on top.
// Stands down when the real global-behaviors.js owns the page.

import { register } from '../core/registry.js';
import { eachNew } from '../core/attrs.js';
import { mtekActive } from '../core/coexist.js';

export function initDropzone(root?: ParentNode): void {
  if (mtekActive()) return;

  eachNew(root, '.dropzone', 'dropzone', (zone) => {
    (['dragenter', 'dragover'] as const).forEach((evt) => {
      zone.addEventListener(evt, (e) => {
        e.preventDefault();
        zone.classList.add('is-dragover');
      });
    });
    (['dragleave', 'dragend', 'drop'] as const).forEach((evt) => {
      zone.addEventListener(evt, () => zone.classList.remove('is-dragover'));
    });
    zone.addEventListener('drop', (e) => {
      e.preventDefault();
      const fileInput = zone.querySelector<HTMLInputElement>('input[type="file"]');
      if (fileInput && e.dataTransfer && e.dataTransfer.files) {
        try { fileInput.files = e.dataTransfer.files; } catch (_) { /* readonly in some browsers */ }
        fileInput.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });

    zone.setAttribute('data-mtek-init', 'sdx');
  });
}

register('dropzone', initDropzone, ['.dropzone']);
