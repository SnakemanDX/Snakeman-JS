// modules/sdx-swap.ts
// ⭐ URL-param text personalization (SCOPE.md Lane E flagship) — the ad's
// keyword shows up in the landing-page headline. Zero backend, composes with
// sdx-attribution, and Finsweet can't do it.
//
// USAGE
//   <!-- ?utm_term=plumber → "Websites for plumber" -->
//   <h1>Websites for <span data-sdx-swap="utm_term" data-sdx-swap-default="local pros"></span></h1>
//
//   <!-- map raw values to display copy -->
//   <h2 data-sdx-swap="utm_campaign"
//       data-sdx-swap-map="spring-sale:Spring Sale — 20% off, launch:It's launch week"
//       data-sdx-swap-default="Welcome"></h2>
//
// SOURCE RESOLUTION (first hit wins)
//   1. URL query param of that name
//   2. SDX.attribution.get()[name]  — so the personalization SURVIVES
//      navigation: the visitor lands with ?utm_term once, and every page
//      keeps personalizing for 90 days.
//   3. data-sdx-swap-map lookup of the resolved value (if map present)
//   4. data-sdx-swap-default, else the element's original text
//
// The element gets data-sdx-swap-matched="param|attribution|default" for styling.

import { register } from '../core/registry.js';
import { readAttr, attrSelectors, eachNew } from '../core/attrs.js';

const SELECTORS = attrSelectors('swap');

function resolveRaw(name: string): { value: string; source: string } | null {
  try {
    const fromUrl = new URL(window.location.href).searchParams.get(name);
    if (fromUrl) return { value: fromUrl, source: 'param' };
  } catch (_) { /* noop */ }

  const attr = (window.SDX as any)?.attribution?.get?.();
  const fromAttr = attr && attr[name];
  if (fromAttr != null && fromAttr !== '') return { value: String(fromAttr), source: 'attribution' };

  return null;
}

function parseMap(raw: string | null): Map<string, string> {
  const map = new Map<string, string>();
  if (!raw) return map;
  for (const pair of raw.split(',')) {
    const idx = pair.indexOf(':');
    if (idx === -1) continue;
    const key = pair.slice(0, idx).trim().toLowerCase();
    const text = pair.slice(idx + 1).trim();
    if (key && text) map.set(key, text);
  }
  return map;
}

export function initSwap(root?: ParentNode): void {
  eachNew(root, SELECTORS.join(','), 'swap', (el) => {
    const name = readAttr(el, 'swap');
    if (!name) return;

    const map = parseMap(readAttr(el, 'swap-map'));
    const fallback = readAttr(el, 'swap-default');
    const resolved = resolveRaw(name.trim());

    if (resolved) {
      const mapped = map.get(resolved.value.toLowerCase());
      if (mapped) {
        el.textContent = mapped;
        el.setAttribute('data-sdx-swap-matched', resolved.source);
        return;
      }
      if (map.size === 0) {
        // No map: show the raw value, de-slugged and cleaned.
        el.textContent = resolved.value.replace(/[-_+]/g, ' ').trim();
        el.setAttribute('data-sdx-swap-matched', resolved.source);
        return;
      }
      // A map exists but the value isn't in it — fall through to default.
    }

    if (fallback !== null) el.textContent = fallback;
    el.setAttribute('data-sdx-swap-matched', 'default');
  });
}

register('swap', initSwap, SELECTORS);
