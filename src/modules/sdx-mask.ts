// modules/sdx-mask.ts
// Input masking via IMask (the library's only optional peer dependency).
// Port of the work repo's imask.ts (SCOPE.md Lane A) with two fixes:
//   1. `data-mask-preset` now works on its own — the work version only
//      selected `[data-mask]`, so a preset without a pattern attr never fired.
//   2. Idempotent: fields are sentinel-guarded so registry re-runs (CMS
//      injection) don't stack a second IMask instance on the same input.
//
// USAGE
//   <input data-mask="000-000-0000">
//   <input data-mask-preset="phone-us">
//   (data-sdx-mask / data-supa-mask spellings accepted too)
//
// PRESETS: phone-us, phone-us-optional-int, phone-int, date, time, zip,
//          zip-extended, ssn, credit-card
//
//   phone-us-optional-int — US format `(555) 123-4567` by default; switches to
//   `+1 (555) 123-4567` if the user types `+` or `1` first (1 is the US country
//   code; area codes start at 2).
//
// If window.IMask is absent, the module injects the CDN script once and
// finishes wiring when it loads.

import { register } from '../core/registry.js';
import { logger } from '../core/logger.js';
import { readAttr, attrSelectors, eachNew } from '../core/attrs.js';

/* eslint-disable @typescript-eslint/no-explicit-any */

const IMASK_CDN = 'https://cdn.jsdelivr.net/npm/imask';

const SELECTORS = [
  '[data-mask]',
  '[data-mask-preset]',
  ...attrSelectors('mask'),
  ...attrSelectors('mask-preset'),
];

const PRESETS: Record<string, { mask: string }> = {
  'phone-us':      { mask: '(000) 000-0000' },
  'phone-int':     { mask: '+{1}(000)000-00-00' },
  'date':          { mask: '00/00/0000' },
  'time':          { mask: '00:00' },
  'zip':           { mask: '00000' },
  'zip-extended':  { mask: '00000-0000' },
  'ssn':           { mask: '000-00-0000' },
  'credit-card':   { mask: '0000 0000 0000 0000' },
};

export function initMask(root?: ParentNode): void {
  const scope = root || document;
  if (!scope.querySelector(SELECTORS.join(','))) return;

  const IMask = (typeof window !== 'undefined' && window.IMask) as any;
  if (!IMask) {
    ensureImaskLoaded();
    return; // wiring resumes via initMask() once the script lands
  }

  eachNew(root, SELECTORS.join(','), 'mask', el => applyMask(el as HTMLInputElement, IMask));
}

let loading = false;
function ensureImaskLoaded(): void {
  if (loading || document.querySelector('script[data-dynamic-imask]')) return;
  loading = true;
  const script = document.createElement('script');
  script.src = IMASK_CDN;
  script.async = true;
  script.setAttribute('data-dynamic-imask', 'true');
  script.onload = () => initMask();
  script.onerror = () => logger.warn('mask: failed to load IMask from CDN');
  document.head.appendChild(script);
}

function applyMask(field: HTMLInputElement, IMask: any): void {
  const preset = readAttr(field, 'mask-preset', { bare: true });

  if (preset) {
    if (preset === 'phone-us-optional-int') {
      IMask(field, {
        mask: [
          { mask: '+{1} (000) 000-0000', lazy: false },
          { mask: '(000) 000-0000', lazy: false },
        ],
        dispatch: (appended: string, dynamicMasked: any) => {
          const full = ((dynamicMasked.value || '') + appended).trimStart();
          const digits = full.replace(/\D/g, '');
          if (full.startsWith('+') || (digits.length > 0 && digits[0] === '1')) {
            return dynamicMasked.compiledMasks[0];
          }
          return dynamicMasked.compiledMasks[1];
        },
      });
      return;
    }

    if (PRESETS[preset]) {
      IMask(field, PRESETS[preset]);
      return;
    }
    logger.warn(`mask: unknown preset "${preset}"`);
    // fall through to a pattern attr if one is also present
  }

  const pattern = readAttr(field, 'mask', { bare: true });
  if (!pattern) return;

  try {
    IMask(field, { mask: pattern });
  } catch (err) {
    logger.warn(`mask: failed to apply "${pattern}"`, err);
  }
}

register('mask', initMask, SELECTORS);
