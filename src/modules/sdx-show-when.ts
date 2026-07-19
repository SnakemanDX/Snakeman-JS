// modules/sdx-show-when.ts
// Conditional visibility driven by form values — Webflow still can't do this.
//
// USAGE
//   <select name="plan"><option>free</option><option>pro</option></select>
//
//   <div data-sdx-show-when="plan:pro">Pro-only billing fields…</div>
//   <div data-sdx-show-when="plan:pro|team">Paid plans…</div>   (any-of)
//   <div data-sdx-show-when="!plan:free">Everything except free…</div>
//   <div data-sdx-show-when="newsletter">Shown while checked/non-empty…</div>
//
// The controlling field is found by [name] anywhere on the page (nearest form
// first). Values compare case-insensitively; checkboxes with no value clause
// mean "checked", radios/selects/inputs mean "non-empty". Hidden state uses
// the `hidden` attribute + `is-condition-met` class (style either).
// Fields inside a hidden block are disabled so they don't submit.

import { register } from '../core/registry.js';
import { readAttr, attrSelectors, eachNew } from '../core/attrs.js';

const SELECTORS = attrSelectors('show-when');

interface Condition {
  field: string;
  values: string[] | null; // null = truthy check
  negate: boolean;
}

function parseCondition(raw: string): Condition | null {
  let s = raw.trim();
  if (!s) return null;
  const negate = s.startsWith('!');
  if (negate) s = s.slice(1);
  const idx = s.indexOf(':');
  if (idx === -1) return { field: s, values: null, negate };
  return {
    field: s.slice(0, idx).trim(),
    values: s.slice(idx + 1).split('|').map(v => v.trim().toLowerCase()).filter(Boolean),
    negate,
  };
}

function fieldValue(el: HTMLElement, name: string): string {
  const scope = el.closest('form') || document;
  const fields = scope.querySelectorAll<HTMLInputElement>(`[name="${CSS.escape(name)}"]`);
  if (!fields.length) return '';

  const first = fields[0];
  if (first.type === 'radio') {
    for (const f of Array.from(fields)) if (f.checked) return f.value;
    return '';
  }
  if (first.type === 'checkbox') {
    const checked = Array.from(fields).filter(f => f.checked);
    return checked.map(f => f.value || 'on').join(',');
  }
  return first.value;
}

function evaluate(el: HTMLElement): void {
  const raw = readAttr(el, 'show-when');
  const cond = raw && parseCondition(raw);
  if (!cond) return;

  const value = fieldValue(el, cond.field);
  let met: boolean;
  if (cond.values === null) {
    met = value !== '';
  } else {
    const parts = value.toLowerCase().split(',');
    met = cond.values.some(v => parts.includes(v));
  }
  if (cond.negate) met = !met;

  el.hidden = !met;
  el.classList.toggle('is-condition-met', met);
  // Don't submit fields the user can't see.
  el.querySelectorAll<HTMLInputElement>('input, select, textarea').forEach(f => {
    f.disabled = !met;
  });
}

let delegated = false;

export function initShowWhen(root?: ParentNode): void {
  if (!delegated) {
    delegated = true;
    const reevaluateAll = () => {
      document.querySelectorAll<HTMLElement>(SELECTORS.join(',')).forEach(evaluate);
    };
    document.addEventListener('input', reevaluateAll);
    document.addEventListener('change', reevaluateAll);
  }

  eachNew(root, SELECTORS.join(','), 'show-when', evaluate);
}

register('show-when', initShowWhen, SELECTORS);
