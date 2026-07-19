// modules/sdx-range.ts
// Range slider enhancement: progress fill, live value output, optional
// floating bubble. Ported from global-behaviors.js — contract unchanged
// (pairs with M-Tek CSS: .range, .range__input/__value/__bubble).
//
// USAGE
//   <label class="range" data-bubble>
//     <input type="range" class="range__input" min="0" max="100">
//     <output class="range__value"></output>
//   </label>
//
// Per project convention: never set value= on range inputs in HTML (Webflow
// quirk) — the input's live value drives everything here.
// Stands down when the real global-behaviors.js owns the page.

import { register } from '../core/registry.js';
import { eachNew } from '../core/attrs.js';
import { mtekActive } from '../core/coexist.js';

export function initRange(root?: ParentNode): void {
  if (mtekActive()) return;

  eachNew(root, '.range', 'range', (range) => {
    const input = range.querySelector<HTMLInputElement>('.range__input');
    if (!input) return;
    const output = range.querySelector<HTMLElement>('.range__value');

    // Floating bubble (opt-in via data-bubble on .range)
    let bubble: HTMLElement | null = null;
    if (range.hasAttribute('data-bubble')) {
      bubble = range.querySelector<HTMLElement>('.range__bubble');
      if (!bubble) {
        bubble = document.createElement('span');
        bubble.className = 'range__bubble';
        bubble.setAttribute('aria-hidden', 'true');
        // Insert before input so it's a sibling positioned by absolute.
        range.insertBefore(bubble, input);
      }
    }

    function update(): void {
      const min = parseFloat(input!.min) || 0;
      const max = parseFloat(input!.max) || 100;
      const val = parseFloat(input!.value);
      const pct = max === min ? 0 : ((val - min) / (max - min)) * 100;
      input!.style.setProperty('--range-progress', `${pct}%`);
      if (output) output.textContent = input!.value;

      if (bubble) {
        bubble.textContent = input!.value;
        // Position the bubble above the thumb. The thumb's center moves from
        // (thumbWidth/2) at 0% to (trackWidth - thumbWidth/2) at 100% — not
        // a flat percentage, so we compute pixels.
        const rect = input!.getBoundingClientRect();
        const thumbW = 20; // matches the 1.25rem thumb in CSS
        if (rect.width > thumbW) {
          const pxPos = (pct / 100) * (rect.width - thumbW) + thumbW / 2;
          range.style.setProperty('--bubble-pos', `${pxPos}px`);
        }
      }
    }

    input.addEventListener('input', update);
    // Reposition on container resize so the bubble stays aligned.
    if (bubble && window.ResizeObserver) {
      new ResizeObserver(update).observe(input);
    }
    update();

    range.setAttribute('data-mtek-init', 'sdx');
  });
}

register('range', initRange, ['.range']);
