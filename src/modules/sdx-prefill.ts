// modules/sdx-prefill.ts
// Prefill inputs from the URL or captured attribution — closes the loop with
// sdx-attribution (the ad click's data lands in the visible form, not just
// hidden fields).
//
// USAGE
//   <input name="company" data-sdx-prefill="company">              ?company=…
//   <input name="campaign" data-sdx-prefill="attribution:utm_campaign">
//   <input name="ref" data-sdx-prefill="referrer">                 document.referrer
//
// Sources, in the order tried:
//   <param>               URL query param of that name
//   attribution:<key>     SDX.attribution.get()[key] (flat keys: utm_*, gclid,
//                         first_landing_url, …)
//   referrer              document.referrer
//
// Only fills EMPTY fields (never clobbers user input or server-rendered
// values). Fires input + change so show-when / validation react.

import { register } from '../core/registry.js';
import { readAttr, attrSelectors, eachNew } from '../core/attrs.js';

const SELECTORS = attrSelectors('prefill');

function resolve(source: string): string | null {
  if (source === 'referrer') return document.referrer || null;

  if (source.startsWith('attribution:')) {
    const key = source.slice('attribution:'.length);
    const attr = (window.SDX as any)?.attribution?.get?.();
    const v = attr && attr[key];
    return v != null && v !== '' ? String(v) : null;
  }

  try {
    return new URL(window.location.href).searchParams.get(source);
  } catch (_) {
    return null;
  }
}

export function initPrefill(root?: ParentNode): void {
  eachNew(root, SELECTORS.join(','), 'prefill', (el) => {
    const field = el as HTMLInputElement;
    const source = readAttr(field, 'prefill');
    if (!source || field.value !== '') return;

    const value = resolve(source.trim());
    if (value == null) return;

    field.value = value;
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

register('prefill', initPrefill, SELECTORS);
