// modules/sdx-copy.ts
// Copy-to-clipboard. Ported from global-behaviors.js — contract unchanged.
//
// USAGE
//   <button data-copy="npm i snakeman-ux" data-copy-feedback="Copied!">
//     npm i snakeman-ux
//   </button>
//
// On success the trigger's content swaps to the feedback text for 1.5s and
// gets data-copy-state="success" (style it). Clipboard API with an
// execCommand fallback; failure raises a danger toast when sdx-toast is loaded.
//
// Stands down when the real global-behaviors.js owns the page.

import { register } from '../core/registry.js';
import { mtekActive } from '../core/coexist.js';

function copyToClipboard(trigger: HTMLElement): void {
  const text = trigger.getAttribute('data-copy') || '';
  const feedback = trigger.getAttribute('data-copy-feedback') || 'Copied';
  const originalHTML = trigger.innerHTML;

  let writePromise: Promise<void>;
  if (navigator.clipboard && navigator.clipboard.writeText) {
    writePromise = navigator.clipboard.writeText(text);
  } else {
    // Legacy fallback
    writePromise = new Promise((resolve, reject) => {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
        resolve();
      } catch (e) { reject(e); }
    });
  }

  writePromise.then(() => {
    trigger.innerHTML = feedback;
    trigger.setAttribute('data-copy-state', 'success');
    setTimeout(() => {
      trigger.innerHTML = originalHTML;
      trigger.removeAttribute('data-copy-state');
    }, 1500);
  }).catch(() => {
    const toast = (window.SDX as any)?.toast;
    if (typeof toast === 'function') toast({ message: 'Copy failed', variant: 'danger' });
  });
}

let delegated = false;

export function initCopy(_root?: ParentNode): void {
  if (delegated || mtekActive()) return;
  delegated = true;

  document.addEventListener('click', (e) => {
    const trigger = (e.target as Element).closest?.<HTMLElement>('[data-copy]');
    if (!trigger) return;
    e.preventDefault();
    copyToClipboard(trigger);
  });
}

register('copy', initCopy, []);
