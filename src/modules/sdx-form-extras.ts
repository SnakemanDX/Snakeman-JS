// modules/sdx-form-extras.ts
// Small form delights, one module (SCOPE.md Lane C):
//
//   CHARACTER COUNTER
//     <textarea name="bio" maxlength="200" data-sdx-count></textarea>
//     <span data-count-for="bio"></span>        <!-- "0 / 200" -->
//     Adds .is-over-limit to the counter when over a soft limit
//     (data-sdx-count="150" overrides maxlength as the displayed cap).
//
//   AUTO-GROW TEXTAREA
//     <textarea data-sdx-autogrow></textarea>    height follows content
//
//   CONFIRM BEFORE SUBMIT
//     <form data-sdx-confirm="Delete your account — are you sure?">
//     Blocks submit until the user confirms (native confirm()).

import { register } from '../core/registry.js';
import { readAttr, attrSelectors, eachNew } from '../core/attrs.js';

const COUNT_SELECTORS = attrSelectors('count');
const GROW_SELECTORS = attrSelectors('autogrow');
const CONFIRM_SELECTORS = attrSelectors('confirm').map(s => `form${s}`);

export function initFormExtras(root?: ParentNode): void {
  // Character counter
  eachNew(root, COUNT_SELECTORS.join(','), 'count', (el) => {
    const field = el as HTMLInputElement | HTMLTextAreaElement;
    if (!field.name && !field.id) return;

    const cap = parseInt(readAttr(field, 'count') || field.getAttribute('maxlength') || '0', 10);
    const target = document.querySelector<HTMLElement>(
      `[data-count-for="${CSS.escape(field.name || field.id)}"]`
    );
    if (!target) return;

    const update = () => {
      const len = field.value.length;
      target.textContent = cap > 0 ? `${len} / ${cap}` : String(len);
      target.classList.toggle('is-over-limit', cap > 0 && len > cap);
    };
    field.addEventListener('input', update);
    update();
  });

  // Auto-grow textarea
  eachNew(root, GROW_SELECTORS.map(s => `textarea${s}`).join(','), 'autogrow', (el) => {
    const ta = el as HTMLTextAreaElement;
    const grow = () => {
      ta.style.height = 'auto';
      ta.style.height = `${ta.scrollHeight}px`;
    };
    ta.addEventListener('input', grow);
    ta.style.overflowY = 'hidden';
    ta.style.resize = 'none';
    grow();
  });

  // Confirm before submit
  eachNew(root, CONFIRM_SELECTORS.join(','), 'confirm', (form) => {
    form.addEventListener('submit', (e) => {
      const message = readAttr(form, 'confirm') || 'Are you sure?';
      // Capture-phase not needed: validation modules run first by listener
      // order; a cancelled event stays cancelled.
      if (e.defaultPrevented) return;
      if (!window.confirm(message)) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    });
  });
}

register('form-extras', initFormExtras, [...COUNT_SELECTORS, ...GROW_SELECTORS, ...CONFIRM_SELECTORS]);
