// core/attrs.ts
// Attribute alias resolution for the data-sdx-* migration (SCOPE.md §2, §6).
//
// Canonical prefix is `data-sdx-`. Legacy spellings stay working:
//   • `data-supa-<suffix>`  — pre-unification supa-bind attributes
//   • `data-<suffix>`       — bare attributes inherited from the work-repo
//                             snakeman-ux modules (data-mask, data-icon, …),
//                             only honored when a module opts in via {bare:true}
//
// Also owns the init-sentinel convention. Sentinels are PER MODULE
// (`data-sdx-init-<name>`) so multiple modules can wire the same element —
// e.g. one <form> carrying validate + time-gate + shield. (The old shared
// `data-supa-init` sentinel made stacked modules mutually exclusive.)

export interface AttrOptions {
  /** Also accept the bare `data-<suffix>` spelling. */
  bare?: boolean;
}

/**
 * Read an aliased attribute. Tries `data-sdx-<suffix>`, then
 * `data-supa-<suffix>`, then (if opted in) bare `data-<suffix>`.
 */
export function readAttr(el: Element, suffix: string, opts: AttrOptions = {}): string | null {
  const sdx = el.getAttribute(`data-sdx-${suffix}`);
  if (sdx !== null) return sdx;
  const supa = el.getAttribute(`data-supa-${suffix}`);
  if (supa !== null) return supa;
  if (opts.bare) {
    const bare = el.getAttribute(`data-${suffix}`);
    if (bare !== null) return bare;
  }
  return null;
}

/** Presence check across the same alias chain as readAttr. */
export function hasAttr(el: Element, suffix: string, opts: AttrOptions = {}): boolean {
  return readAttr(el, suffix, opts) !== null;
}

/**
 * Selector list covering every accepted spelling of a trigger attribute.
 * Feed the result to register() so the MutationObserver watches all of them.
 */
export function attrSelectors(suffix: string, opts: AttrOptions = {}): string[] {
  const out = [`[data-sdx-${suffix}]`, `[data-supa-${suffix}]`];
  if (opts.bare) out.push(`[data-${suffix}]`);
  return out;
}

/**
 * Query `selector` under `root`, skipping elements this module already
 * initialized, run `fn` on each, then mark them. `selector` may be a
 * comma-separated list — the :not() guard is applied to every part.
 *
 * Marking happens AFTER `fn` so a throwing element is retried on the next
 * MutationObserver pass instead of being silently lost.
 */
export function eachNew(
  root: ParentNode | null | undefined,
  selector: string,
  name: string,
  fn: (el: HTMLElement) => void
): void {
  const sentinel = `data-sdx-init-${name}`;
  const guarded = selector
    .split(',')
    .map(part => `${part.trim()}:not([${sentinel}])`)
    .join(',');

  (root || document).querySelectorAll<HTMLElement>(guarded).forEach(el => {
    // Elements stamped data-mtek-init by a live global-behaviors.js are
    // foreign-owned — skip them so wiring is single-owner in any load order
    // (coexistence, SCOPE.md Phase 3). Our own component lane stamps the
    // value "sdx", which must NOT block sibling sdx modules from wiring the
    // same element (e.g. supa-upload on an sdx-dropzone) — so the check is
    // value-aware and lives here rather than in the selector.
    const mtek = el.getAttribute('data-mtek-init');
    if (mtek !== null && mtek !== 'sdx') return;
    fn(el);
    el.setAttribute(sentinel, '');
  });
}
