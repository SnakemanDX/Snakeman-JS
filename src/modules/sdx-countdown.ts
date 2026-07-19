// modules/sdx-countdown.ts
// Countdown to a date — the thing marketing sites keep pasting janky embeds
// for. Slot-based (style each unit) or plain-text.
//
// USAGE
//   <!-- slots -->
//   <div data-sdx-countdown="2026-08-01T10:00:00">
//     <b data-countdown-days></b>d
//     <b data-countdown-hours></b>:<b data-countdown-minutes></b>:<b data-countdown-seconds></b>
//   </div>
//
//   <!-- no slots → "3d 04:12:09" written as text -->
//   <span data-sdx-countdown="2026-08-01"></span>
//
// At zero: .is-ended + a bubbling `sdx-countdown:end`, and an optional
// [data-countdown-ended] child is unhidden while the running display hides
// ([data-countdown-running] if you need a wrapper). One shared 1s timer.

import { register } from '../core/registry.js';
import { readAttr, attrSelectors, eachNew } from '../core/attrs.js';

const SELECTORS = attrSelectors('countdown');

interface Entry { el: HTMLElement; target: number; ended: boolean }
const entries = new Set<Entry>();
let timer: ReturnType<typeof setInterval> | null = null;

const pad = (n: number) => String(n).padStart(2, '0');

function render(entry: Entry): void {
  const { el, target } = entry;
  const left = Math.max(0, target - Date.now());

  const days = Math.floor(left / 864e5);
  const hours = Math.floor((left % 864e5) / 36e5);
  const minutes = Math.floor((left % 36e5) / 6e4);
  const seconds = Math.floor((left % 6e4) / 1e3);

  const slots: [string, number][] = [
    ['days', days], ['hours', hours], ['minutes', minutes], ['seconds', seconds],
  ];
  let hasSlots = false;
  for (const [name, value] of slots) {
    const slot = el.querySelector<HTMLElement>(`[data-countdown-${name}]`);
    if (slot) {
      hasSlots = true;
      slot.textContent = name === 'days' ? String(value) : pad(value);
    }
  }
  if (!hasSlots) {
    el.textContent = days > 0
      ? `${days}d ${pad(hours)}:${pad(minutes)}:${pad(seconds)}`
      : `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
  }

  if (left === 0 && !entry.ended) {
    entry.ended = true;
    el.classList.add('is-ended');
    const running = el.querySelector<HTMLElement>('[data-countdown-running]');
    const endedSlot = el.querySelector<HTMLElement>('[data-countdown-ended]');
    if (running) running.hidden = true;
    if (endedSlot) endedSlot.hidden = false;
    el.dispatchEvent(new CustomEvent('sdx-countdown:end', { bubbles: true }));
  }
}

export function initCountdown(root?: ParentNode): void {
  eachNew(root, SELECTORS.join(','), 'countdown', (el) => {
    const raw = readAttr(el, 'countdown');
    const target = raw ? new Date(raw).getTime() : NaN;
    if (isNaN(target)) return;

    const entry: Entry = { el, target, ended: false };
    entries.add(entry);
    render(entry);

    if (!timer) {
      timer = setInterval(() => {
        entries.forEach((e) => {
          if (!e.el.isConnected) { entries.delete(e); return; }
          if (!e.ended) render(e);
        });
      }, 1000);
    }
  });
}

register('countdown', initCountdown, SELECTORS);
