// modules/sdx-ab.ts
// A/B testing, deliberately lite (SCOPE.md Lane E): random variant assignment
// persisted per visitor, attribute-driven variant visibility, and conversion
// events with attribution attached. Bring your own analytics sink.
//
// USAGE
//   <section data-sdx-ab="hero" data-sdx-ab-variant="a">…control…</section>
//   <section data-sdx-ab="hero" data-sdx-ab-variant="b" hidden>…challenger…</section>
//
//   <button data-sdx-ab-goal="hero">Start free trial</button>
//
// BEHAVIOR
//   • First visit: a variant is picked uniformly from the variants present in
//     the DOM and stored (localStorage sdx-ab:<test>). Every later page load
//     shows the same variant.
//   • <body> gets `ab-<test>-<variant>` so CSS can join in.
//   • Clicking a goal fires `sdx-ab:conversion` on document with
//     {test, variant, goal, attribution} — and pushes to window.dataLayer
//     when one exists (GTM just works).
//   • Force a variant for QA with ?ab-<test>=b (also persisted).
//   • JS: SDX.ab.get('hero') → 'a' | 'b' | null, SDX.ab.reset('hero')

import { register } from '../core/registry.js';
import { readAttr, attrSelectors, eachNew } from '../core/attrs.js';

const SELECTORS = attrSelectors('ab');
const GOAL_SELECTORS = attrSelectors('ab-goal');

const storageKey = (test: string) => `sdx-ab:${test}`;

function getAssignment(test: string): string | null {
  try { return localStorage.getItem(storageKey(test)); } catch (_) { return null; }
}

function setAssignment(test: string, variant: string): void {
  try { localStorage.setItem(storageKey(test), variant); } catch (_) { /* blocked */ }
}

function assign(test: string): string | null {
  // QA override: ?ab-hero=b
  try {
    const forced = new URL(window.location.href).searchParams.get(`ab-${test}`);
    if (forced) {
      setAssignment(test, forced);
      return forced;
    }
  } catch (_) { /* noop */ }

  const existing = getAssignment(test);
  if (existing) return existing;

  const variants = [...new Set(
    Array.from(document.querySelectorAll<HTMLElement>(
      `[data-sdx-ab="${CSS.escape(test)}"], [data-supa-ab="${CSS.escape(test)}"]`
    ))
      .map(el => readAttr(el, 'ab-variant'))
      .filter((v): v is string => !!v)
  )];
  if (!variants.length) return null;

  const pick = variants[Math.floor(Math.random() * variants.length)];
  setAssignment(test, pick);
  return pick;
}

function applyTest(test: string): void {
  const variant = assign(test);
  if (!variant) return;

  document.querySelectorAll<HTMLElement>(
    `[data-sdx-ab="${CSS.escape(test)}"], [data-supa-ab="${CSS.escape(test)}"]`
  ).forEach((el) => {
    el.hidden = readAttr(el, 'ab-variant') !== variant;
  });

  document.body.classList.add(`ab-${test}-${variant}`);
}

let delegated = false;

export function initAb(root?: ParentNode): void {
  if (!delegated) {
    delegated = true;
    document.addEventListener('click', (e) => {
      const goalEl = (e.target as Element).closest?.<HTMLElement>(GOAL_SELECTORS.join(','));
      if (!goalEl) return;
      const test = readAttr(goalEl, 'ab-goal');
      if (!test) return;
      const variant = getAssignment(test);
      if (!variant) return;

      const attribution = (window.SDX as any)?.attribution?.get?.() || null;
      const detail = { test, variant, goal: goalEl.textContent?.trim() || test, attribution };

      document.dispatchEvent(new CustomEvent('sdx-ab:conversion', { detail }));
      const dl = (window as any).dataLayer;
      if (Array.isArray(dl)) {
        dl.push({ event: 'sdx-ab-conversion', abTest: test, abVariant: variant });
      }
    });
  }

  const tests = new Set<string>();
  eachNew(root, SELECTORS.join(','), 'ab', (el) => {
    const test = readAttr(el, 'ab');
    if (test) tests.add(test);
  });
  tests.forEach(applyTest);
}

register('ab', initAb, [...SELECTORS, ...GOAL_SELECTORS]);

if (typeof window !== 'undefined') {
  window.SDX = window.SDX || {};
  (window.SDX as any).ab = {
    get: getAssignment,
    reset: (test: string) => { try { localStorage.removeItem(storageKey(test)); } catch (_) { /* noop */ } },
  };
}
