// modules/sdx-stepper.ts
// Number input with +/- stepper buttons. Ported from global-behaviors.js —
// contract unchanged (pairs with M-Tek CSS: .number-input).
//
// USAGE
//   <div class="number-input">
//     <button data-number-step="-1" aria-label="Decrease">−</button>
//     <input class="number-input__input" type="number" min="0" max="10" step="1">
//     <button data-number-step="1" aria-label="Increase">+</button>
//   </div>
//
// Respects min/max/step, rounds to step precision (no float drift), disables
// buttons at the bounds, and fires input + change events on step.
// Stands down when the real global-behaviors.js owns the page.

import { register } from '../core/registry.js';
import { eachNew } from '../core/attrs.js';
import { mtekActive } from '../core/coexist.js';

export function initStepper(root?: ParentNode): void {
  if (mtekActive()) return;

  eachNew(root, '.number-input', 'stepper', (wrap) => {
    const input = wrap.querySelector<HTMLInputElement>('.number-input__input');
    const minus = wrap.querySelector<HTMLButtonElement>('[data-number-step="-1"]');
    const plus = wrap.querySelector<HTMLButtonElement>('[data-number-step="1"]');
    if (!input) return;

    function bounds() {
      return {
        min: input!.min !== '' ? parseFloat(input!.min) : -Infinity,
        max: input!.max !== '' ? parseFloat(input!.max) : Infinity,
        step: parseFloat(input!.step) || 1,
      };
    }

    function step(direction: number): void {
      const b = bounds();
      let current = parseFloat(input!.value);
      if (isNaN(current)) current = b.min === -Infinity ? 0 : b.min;
      let next = current + b.step * direction;
      next = Math.max(b.min, Math.min(b.max, next));
      // Round to step precision to avoid float drift
      const precision = (input!.step.toString().split('.')[1] || '').length;
      if (precision) next = parseFloat(next.toFixed(precision));
      input!.value = String(next);
      input!.dispatchEvent(new Event('input', { bubbles: true }));
      input!.dispatchEvent(new Event('change', { bubbles: true }));
      updateButtons();
    }

    function updateButtons(): void {
      const b = bounds();
      const current = parseFloat(input!.value);
      if (isNaN(current)) return;
      if (minus) minus.disabled = current <= b.min;
      if (plus) plus.disabled = current >= b.max;
    }

    if (minus) minus.addEventListener('click', () => step(-1));
    if (plus) plus.addEventListener('click', () => step(1));
    input.addEventListener('input', updateButtons);

    updateButtons();
    wrap.setAttribute('data-mtek-init', 'sdx');
  });
}

register('stepper', initStepper, ['.number-input']);
