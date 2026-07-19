// modules/sdx-share.ts
// Native share button (Web Share API) with a copy-link fallback on desktop.
//
// USAGE
//   <button data-sdx-share>Share</button>                        current page
//   <button data-sdx-share="https://site.com/post"
//           data-sdx-share-title="Read this">Share post</button>
//
// Fallback (no navigator.share): the URL is copied and the button briefly
// shows data-sdx-share-copied text (default "Link copied!") with
// data-copy-state="success" for styling.

import { register } from '../core/registry.js';
import { readAttr, attrSelectors } from '../core/attrs.js';

const SELECTORS = attrSelectors('share');

let delegated = false;

export function initShare(_root?: ParentNode): void {
  if (delegated) return;
  delegated = true;

  document.addEventListener('click', async (e) => {
    const btn = (e.target as Element).closest?.<HTMLElement>(SELECTORS.join(','));
    if (!btn) return;
    e.preventDefault();

    const url = readAttr(btn, 'share') || window.location.href;
    const title = readAttr(btn, 'share-title') || document.title;

    if (navigator.share) {
      try {
        await navigator.share({ title, url });
        return;
      } catch (err) {
        // AbortError = the user closed the share sheet — done. Anything else
        // (denied, unsupported payload, headless) falls through to copy.
        if ((err as DOMException)?.name === 'AbortError') return;
      }
    }

    // Fallback: copy the link.
    try {
      await navigator.clipboard.writeText(url);
      const original = btn.innerHTML;
      btn.innerHTML = readAttr(btn, 'share-copied') || 'Link copied!';
      btn.setAttribute('data-copy-state', 'success');
      setTimeout(() => {
        btn.innerHTML = original;
        btn.removeAttribute('data-copy-state');
      }, 1500);
    } catch (_) { /* clipboard blocked — nothing sensible left to do */ }
  });
}

register('share', initShare, []);
