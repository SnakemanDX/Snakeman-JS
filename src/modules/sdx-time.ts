// modules/sdx-time.ts
// Human dates on any element — fixes Webflow's stiff CMS date rendering
// without touching the CMS.
//
// USAGE
//   <time datetime="2026-07-01" data-sdx-time="ago">…</time>       "2 weeks ago"
//   <span data-sdx-time="date:long">2026-07-01</span>              "July 1, 2026"
//   <span data-sdx-time="date:mm.dd.yy">2026-07-01T09:30:00Z</span>
//
// Source value: the datetime attribute, else data-sdx-time-value, else the
// element's own text. "ago" elements re-render every 60s (one shared timer)
// and set title= to the absolute date. Formats come from utils/format.js —
// the same presets the list engine uses.

import { register } from '../core/registry.js';
import { readAttr, attrSelectors, eachNew } from '../core/attrs.js';
import { formatDate } from '../utils/format.js';

const SELECTORS = attrSelectors('time');

const agoElements = new Set<HTMLElement>();
let agoTimer: ReturnType<typeof setInterval> | null = null;

function sourceDate(el: HTMLElement): Date | null {
  const raw = el.getAttribute('datetime')
    || readAttr(el, 'time-value')
    || el.textContent?.trim()
    || '';
  if (!raw) return null;
  const d = new Date(raw);
  return isNaN(d.getTime()) ? null : d;
}

function renderAgo(el: HTMLElement, date: Date): void {
  const diffMs = date.getTime() - Date.now();
  const abs = Math.abs(diffMs);

  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ['year', 365 * 864e5], ['month', 30 * 864e5], ['week', 7 * 864e5],
    ['day', 864e5], ['hour', 36e5], ['minute', 6e4],
  ];

  let text = 'just now';
  for (const [unit, size] of units) {
    if (abs >= size) {
      const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
      text = rtf.format(Math.round(diffMs / size), unit);
      break;
    }
  }

  el.textContent = text;
  el.title = date.toLocaleString();
}

export function initTime(root?: ParentNode): void {
  eachNew(root, SELECTORS.join(','), 'time', (el) => {
    const mode = (readAttr(el, 'time') || 'ago').trim();
    const date = sourceDate(el);
    if (!date) return;

    // Preserve the machine-readable value for re-renders + semantics.
    if (!el.getAttribute('datetime') && el.tagName === 'TIME') {
      el.setAttribute('datetime', date.toISOString());
    }
    if (!readAttr(el, 'time-value')) {
      el.setAttribute('data-sdx-time-value', date.toISOString());
    }

    if (mode === 'ago') {
      renderAgo(el, date);
      agoElements.add(el);
      if (!agoTimer) {
        agoTimer = setInterval(() => {
          agoElements.forEach((e) => {
            if (!e.isConnected) { agoElements.delete(e); return; }
            const d = sourceDate(e);
            if (d) renderAgo(e, d);
          });
        }, 60_000);
      }
    } else if (mode.startsWith('date')) {
      const preset = mode.includes(':') ? mode.slice(mode.indexOf(':') + 1) : 'short';
      el.textContent = formatDate(date.toISOString(), preset);
    }
  });
}

register('time', initTime, SELECTORS);
