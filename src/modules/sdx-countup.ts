// modules/sdx-countup.ts
// Numbers that count up when scrolled into view — stat sections come alive
// (pairs with the M-Tek stat card). Keeps any prefix/suffix and thousands
// separators from the original text.
//
// USAGE
//   <span data-sdx-countup>1,284</span>
//   <span data-sdx-countup>$4.9M</span>          ($ and M preserved, 4.9 animates)
//   <span data-sdx-countup="2000">1500</span>    duration override (ms)
//
// Respects prefers-reduced-motion (value appears instantly). Fires nothing —
// it's decoration. Runs once per element.

import { register } from '../core/registry.js';
import { readAttr, attrSelectors, eachNew } from '../core/attrs.js';

const SELECTORS = attrSelectors('countup');

interface Parsed { prefix: string; value: number; suffix: string; decimals: number; grouped: boolean }

function parseTarget(text: string): Parsed | null {
  const m = text.trim().match(/^([^\d-]*)(-?[\d,]+(?:\.\d+)?)(.*)$/);
  if (!m) return null;
  const numStr = m[2];
  const value = parseFloat(numStr.replace(/,/g, ''));
  if (isNaN(value)) return null;
  return {
    prefix: m[1],
    value,
    suffix: m[3],
    decimals: (numStr.split('.')[1] || '').length,
    grouped: numStr.includes(','),
  };
}

function formatValue(p: Parsed, v: number): string {
  const fixed = v.toFixed(p.decimals);
  const display = p.grouped
    ? Number(fixed).toLocaleString('en-US', {
        minimumFractionDigits: p.decimals,
        maximumFractionDigits: p.decimals,
      })
    : fixed;
  return `${p.prefix}${display}${p.suffix}`;
}

function animate(el: HTMLElement, p: Parsed, duration: number): void {
  const start = performance.now();
  const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);
  let done = false;

  const tick = (now: number) => {
    if (done) return;
    const t = Math.min(1, (now - start) / duration);
    el.textContent = formatValue(p, p.value * easeOutCubic(t));
    if (t < 1) requestAnimationFrame(tick);
    else done = true;
  };
  requestAnimationFrame(tick);

  // rAF stalls in background tabs (and headless virtual time) — guarantee the
  // final value lands regardless.
  setTimeout(() => {
    if (!done) {
      done = true;
      el.textContent = formatValue(p, p.value);
    }
  }, duration + 150);
}

export function initCountup(root?: ParentNode): void {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  eachNew(root, SELECTORS.join(','), 'countup', (el) => {
    const parsed = parseTarget(el.textContent || '');
    if (!parsed) return;

    const duration = parseInt(readAttr(el, 'countup') || '1200', 10) || 1200;
    const final = formatValue(parsed, parsed.value);

    if (reduced || typeof IntersectionObserver === 'undefined') {
      el.textContent = final;
      return;
    }

    // Keep the real number until the animation actually begins — if rAF or IO
    // ever stalls (background tab, exotic embeds), the element shows the
    // correct value instead of a zero.
    const io = new IntersectionObserver((entriesList) => {
      for (const entry of entriesList) {
        if (!entry.isIntersecting) continue;
        io.disconnect();
        el.textContent = formatValue(parsed, 0);
        animate(el, parsed, duration);
      }
    }, { threshold: 0.4 });
    io.observe(el);
  });
}

register('countup', initCountup, SELECTORS);
