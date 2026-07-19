// modules/sdx-hscroll.ts
// Horizontal scroll with momentum — wheel, optional touch drag, keyboard.
// Port of the work repo's hscroll.ts, now the CANONICAL fork (SCOPE.md §3):
// the global-behaviors.js copy retires in Phase 3, the home stub is replaced.
//
// USAGE
//   <div data-hscroll data-hscroll-drag="true">…</div>
//   (data-sdx-hscroll / data-supa-hscroll spellings accepted)
//
// OPTIONS (bare or prefixed, e.g. data-hscroll-speed / data-sdx-hscroll-speed)
//   -speed        easing toward target        (default 0.12)
//   -decay        momentum friction           (default 0.92)
//   -min-v        stop threshold, velocity    (default 0.15)
//   -min-d        stop threshold, distance    (default 0.5)
//   -speed-lines  wheel deltaMode=1 multiplier (default 40)
//   -speed-px     wheel deltaMode=0 multiplier (default 2)
//   -drag         enable touch drag           (default false)
//
// Elements already wired by a live global-behaviors.js ([data-mtek-init]) are
// skipped so the two bundles can coexist during the migration window.
// Honors prefers-reduced-motion (direct jumps, no animation).

import { register } from '../core/registry.js';
import { readAttr, attrSelectors, eachNew } from '../core/attrs.js';

interface HScrollElement extends HTMLElement {
  _disposeHorizontalScroller?: () => void;
}

interface HScrollOptions {
  speed: number;
  decay: number;
  minV: number;
  minD: number;
  speedLines: number;
  speedPx: number;
  drag: boolean;
}

const SELECTORS = ['[data-hscroll]', ...attrSelectors('hscroll')]
  .map(s => `${s}:not([data-mtek-init])`);

export function initHscroll(root?: ParentNode): void {
  eachNew(root, SELECTORS.join(','), 'hscroll', el => {
    const num = (suffix: string, fallback: number): number => {
      const v = parseFloat(readAttr(el, suffix, { bare: true }) || '');
      return Number.isFinite(v) ? v : fallback;
    };
    const opts: HScrollOptions = {
      speed:      num('hscroll-speed', 0.12),
      decay:      num('hscroll-decay', 0.92),
      minV:       num('hscroll-min-v', 0.15),
      minD:       num('hscroll-min-d', 0.5),
      speedLines: num('hscroll-speed-lines', 40),
      speedPx:    num('hscroll-speed-px', 2),
      drag:       readAttr(el, 'hscroll-drag', { bare: true }) === 'true',
    };
    initMomentumScroll(el as HScrollElement, opts);
  });
}

function initMomentumScroll(el: HScrollElement, opts: HScrollOptions): void {
  const prefersReduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const k = opts.speed;
  const decay = opts.decay;
  const minV = opts.minV;
  const minD = opts.minD;
  const speedLines = opts.speedLines;
  const speedPx = opts.speedPx;

  let target = el.scrollLeft;
  let v = 0;
  let raf: number | null = null;
  let max = Math.max(0, el.scrollWidth - el.clientWidth);

  const ctrl = new AbortController();
  const { signal } = ctrl;

  const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
  const updateMax = () => {
    max = Math.max(0, el.scrollWidth - el.clientWidth);
    target = clamp(target, 0, max);
  };

  function animate(): void {
    const cur = el.scrollLeft;
    const d = target - cur;

    if (Math.abs(d) > minD) v += d * k;
    v *= decay;

    if (Math.abs(v) < minV && Math.abs(d) < minD) {
      el.scrollLeft = Math.round(target);
      raf = null;
      return;
    }

    let next = cur + v;
    if (next < 0 || next > max) {
      next = clamp(next, 0, max);
      v = 0;
      target = next;
    }
    el.scrollLeft = next;
    raf = requestAnimationFrame(animate);
  }

  function kick(dx: number): void {
    if (prefersReduced) {
      el.scrollLeft = clamp(el.scrollLeft + dx, 0, max);
      target = el.scrollLeft;
      return;
    }
    target = clamp(target + dx, 0, max);
    v += dx * 0.02;
    if (!raf) raf = requestAnimationFrame(animate);
  }

  el.addEventListener(
    'wheel',
    (e: WheelEvent) => {
      const hasDelta = e.deltaX || e.deltaY;
      if (!hasDelta) return;
      e.preventDefault();
      const raw = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      const dx = e.deltaMode === 1 ? raw * speedLines : raw * speedPx;
      kick(dx);
    },
    { passive: false, signal }
  );

  el.addEventListener('scroll', () => { target = el.scrollLeft; updateMax(); }, { signal });

  if (opts.drag) {
    let lastX: number | null = null;
    let lastT = 0;
    let lastDx = 0;

    el.addEventListener(
      'pointerdown',
      (e: PointerEvent) => {
        // pen accepted too — adopted from the global-behaviors.js fork
        if (e.pointerType !== 'touch' && e.pointerType !== 'pen') return;
        lastX = e.clientX;
        lastT = performance.now();
        lastDx = 0;
        el.setPointerCapture(e.pointerId);
      },
      { signal }
    );

    el.addEventListener(
      'pointermove',
      (e: PointerEvent) => {
        if ((e.pointerType !== 'touch' && e.pointerType !== 'pen') || lastX == null) return;
        const now = performance.now();
        const dx = lastX - e.clientX;
        el.scrollLeft = clamp(el.scrollLeft + dx, 0, max);
        target = el.scrollLeft;
        lastDx = dx / Math.max(1, now - lastT);
        lastX = e.clientX;
        lastT = now;
      },
      { signal }
    );

    const lift = () => {
      if (lastX == null) return;
      v = lastDx * 16;
      lastX = null;
      if (!prefersReduced && !raf) raf = requestAnimationFrame(animate);
    };
    el.addEventListener('pointerup', lift, { signal });
    el.addEventListener('pointercancel', lift, { signal });
  }

  el.tabIndex ??= 0;
  el.addEventListener(
    'keydown',
    (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') { e.preventDefault(); kick(80); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); kick(-80); }
      else if (e.key === 'Home') { e.preventDefault(); target = 0; if (!raf) raf = requestAnimationFrame(animate); }
      else if (e.key === 'End') { e.preventDefault(); target = max; if (!raf) raf = requestAnimationFrame(animate); }
    },
    { signal }
  );

  const ro = new ResizeObserver(updateMax);
  ro.observe(el);
  const mo = new MutationObserver(updateMax);
  mo.observe(el, { subtree: true, childList: true, attributes: true });

  updateMax();

  el._disposeHorizontalScroller = () => {
    ctrl.abort();
    ro.disconnect();
    mo.disconnect();
    if (raf) cancelAnimationFrame(raf);
  };
}

register('hscroll', initHscroll, SELECTORS);
