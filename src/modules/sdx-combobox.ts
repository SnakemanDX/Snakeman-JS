// modules/sdx-combobox.ts
// Combobox / autocomplete with full ARIA wiring and keyboard support.
// Ported from global-behaviors.js — contract unchanged (pairs with M-Tek CSS:
// .combobox__input/__list/__option/__empty).
//
// USAGE
//   <div class="combobox" data-combobox>
//     <input class="combobox__input" placeholder="Pick a fruit…">
//     <div class="combobox__list" hidden>
//       <button class="combobox__option" data-value="apple">Apple</button>
//     </div>
//     <div class="combobox__empty" hidden>No matches.</div>
//   </div>
//
// Selection writes the option's label into the input, mirrors data-value
// onto the input, and fires a bubbling change event.
// Stands down when the real global-behaviors.js owns the page.

import { register } from '../core/registry.js';
import { eachNew } from '../core/attrs.js';
import { mtekActive } from '../core/coexist.js';

export function initCombobox(root?: ParentNode): void {
  if (mtekActive()) return;

  eachNew(root, '[data-combobox]', 'combobox', (cb) => {
    const input = cb.querySelector<HTMLInputElement>('.combobox__input');
    const list = cb.querySelector<HTMLElement>('.combobox__list');
    if (!input || !list) return;

    const options = list.querySelectorAll<HTMLElement>('.combobox__option');
    const empty = cb.querySelector<HTMLElement>('.combobox__empty');

    // ARIA wiring
    const listId = list.id || `cb-list-${Math.random().toString(36).slice(2, 8)}`;
    list.id = listId;
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-controls', listId);
    input.setAttribute('aria-expanded', 'false');
    input.setAttribute('aria-autocomplete', 'list');
    list.setAttribute('role', 'listbox');
    options.forEach((o) => o.setAttribute('role', 'option'));

    function open(): void {
      list!.hidden = false;
      input!.setAttribute('aria-expanded', 'true');
    }
    function close(): void {
      list!.hidden = true;
      input!.setAttribute('aria-expanded', 'false');
      options.forEach((o) => o.classList.remove('is-active'));
    }
    function setActive(option: HTMLElement | null): void {
      options.forEach((o) => o.classList.remove('is-active'));
      if (option) {
        option.classList.add('is-active');
        if (option.scrollIntoView) option.scrollIntoView({ block: 'nearest' });
      }
    }
    function visibleOptions(): HTMLElement[] {
      return Array.from(options).filter((o) => !o.hidden);
    }
    function moveActive(direction: number): void {
      const visible = visibleOptions();
      if (visible.length === 0) return;
      let currentIdx = -1;
      for (let i = 0; i < visible.length; i++) {
        if (visible[i].classList.contains('is-active')) { currentIdx = i; break; }
      }
      let nextIdx = currentIdx + direction;
      if (nextIdx < 0) nextIdx = visible.length - 1;
      if (nextIdx >= visible.length) nextIdx = 0;
      setActive(visible[nextIdx]);
    }
    function selectOption(option: HTMLElement): void {
      input!.value = (option.getAttribute('data-label') || option.textContent || '').trim();
      input!.setAttribute('data-value', option.getAttribute('data-value') || '');
      close();
      input!.dispatchEvent(new Event('change', { bubbles: true }));
    }
    function filterOptions(): void {
      const q = input!.value.trim().toLowerCase();
      let visibleCount = 0;
      options.forEach((o) => {
        const haystack = (o.getAttribute('data-value') || o.textContent || '').toLowerCase();
        const match = !q || haystack.indexOf(q) !== -1;
        o.hidden = !match;
        if (match) visibleCount++;
      });
      if (empty) empty.hidden = visibleCount > 0;
      const first = visibleOptions()[0];
      if (first) setActive(first);
    }

    input.addEventListener('focus', open);
    input.addEventListener('input', () => { open(); filterOptions(); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); open(); moveActive(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); open(); moveActive(-1); }
      else if (e.key === 'Enter') {
        const active = list!.querySelector<HTMLElement>('.combobox__option.is-active:not([hidden])');
        if (active) { e.preventDefault(); selectOption(active); }
      } else if (e.key === 'Escape') {
        if (!list!.hidden) { e.preventDefault(); close(); }
      }
    });

    options.forEach((option) => {
      option.addEventListener('mousedown', (e) => {
        e.preventDefault(); // prevent input blur before click fires
        selectOption(option);
      });
    });

    // Close on click outside
    document.addEventListener('mousedown', (e) => {
      if (!cb.contains(e.target as Node)) close();
    });

    cb.setAttribute('data-mtek-init', 'sdx');
  });
}

register('combobox', initCombobox, ['[data-combobox]']);
