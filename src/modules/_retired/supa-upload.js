// modules/supa-upload.js
// STATUS: planned — drag-and-drop file upload to a Supabase storage bucket
//                   (or any endpoint accepting multipart/form-data).
//
// USAGE
//   <label data-supa-upload
//          data-supa-endpoint="upload"
//          data-supa-bucket="public-assets"
//          data-supa-path="user/{user.id}/avatar.{ext}"
//          data-supa-accept="image/*"
//          data-supa-max-size="5MB">
//     <input type="file" hidden>
//     <span>Drag a file or click to upload</span>
//     <progress hidden></progress>
//     <span data-supa-upload-result hidden></span>
//   </label>
//
// PORT NOTES
//   - Builds on M-Tek's .dropzone CSS — should be visually consistent.
//   - data-supa-path supports {user.id}, {timestamp}, {ext} interpolation.
//   - On success: dispatches `supa:upload-success` with { url, path, size }.
//     Optional auto-fill of a sibling [data-supa-fills] input with the URL
//     (useful for "upload then submit form" flows).

import { register } from '../core/registry.js';

export function initUpload(_root) {
  // TODO
}

register('upload', initUpload, ['[data-supa-upload]']);
