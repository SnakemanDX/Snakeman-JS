// modules/sdx-icon.ts
// Sprite-based SVG icon system. Port of the work repo's icons.ts +
// icons-sprite-loader.ts, merged into one module (SCOPE.md Lane A).
//
// USAGE
//   <span data-icon="arrow-right"></span>
//   <span data-icon="close" data-icon-size="20" data-icon-title="Close"></span>
//   <span data-icon="check" data-icon-color="#10b981"></span>
//
// SPRITE LOCATION (first match wins):
//   1. data-icons-sprite-url on <body> or <html>
//   2. window.__CFG.iconsSpriteUrl
// The sprite is any static SVG of <symbol id="icon-<name>"> elements — host it
// anywhere (Supabase Storage, the same CDN as the bundle, /assets/…).
//
// ATTRIBUTES (data-sdx-icon* accepted everywhere data-icon* is shown)
//   data-icon         — icon name (required)
//   data-icon-size    — width/height (default "1em")
//   data-icon-title   — accessible title (omitted = aria-hidden)
//   data-icon-color   — sets color + --icon-color
//   data-icon-stroke  — sets stroke + --icon-stroke
//
// Unlike the work version (which polled setTimeout×50 for the sprite), the
// sprite fetch is a cached promise and rendering awaits it. Icons injected
// later (CMS, modals) are picked up by the registry MutationObserver.

import { register } from '../core/registry.js';
import { logger } from '../core/logger.js';
import { readAttr, attrSelectors, eachNew } from '../core/attrs.js';

const SPRITE_ID = 'icons-sprite';
const SVG_NS = 'http://www.w3.org/2000/svg';
const XLINK_NS = 'http://www.w3.org/1999/xlink';

let spritePromise: Promise<SVGSVGElement | null> | null = null;
let warnedNoUrl = false;

function spriteUrl(): string | null {
  return (
    document.body?.getAttribute('data-icons-sprite-url') ||
    document.documentElement?.getAttribute('data-icons-sprite-url') ||
    (typeof window !== 'undefined' ? (window.__CFG?.iconsSpriteUrl as string | undefined) : undefined) ||
    null
  );
}

function loadSprite(): Promise<SVGSVGElement | null> {
  if (spritePromise) return spritePromise;

  const existing = document.getElementById(SPRITE_ID);
  if (existing instanceof SVGSVGElement) {
    spritePromise = Promise.resolve(existing);
    return spritePromise;
  }

  const url = spriteUrl();
  if (!url) {
    if (!warnedNoUrl) {
      warnedNoUrl = true;
      logger.warn(
        'icon: elements found but no sprite configured — set __CFG.iconsSpriteUrl ' +
        'or data-icons-sprite-url on <body>'
      );
    }
    return Promise.resolve(null);
  }

  spritePromise = fetch(url)
    .then(res => {
      if (!res.ok) throw new Error(`sprite fetch failed: ${res.status}`);
      return res.text();
    })
    .then(svgText => {
      const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml');
      if (doc.querySelector('parsererror')) throw new Error('sprite is not valid SVG');
      const sprite = doc.querySelector('svg');
      if (!sprite) throw new Error('sprite file has no <svg> root');

      sprite.id = SPRITE_ID;
      sprite.style.display = 'none';
      sprite.setAttribute('aria-hidden', 'true');
      const target = document.body || document.head;
      target.insertBefore(sprite, target.firstChild);
      return sprite as unknown as SVGSVGElement;
    })
    .catch(err => {
      logger.warn('icon: could not load sprite', err);
      spritePromise = null; // allow a retry on the next init pass
      return null;
    });

  return spritePromise;
}

export function initIcon(root?: ParentNode): void {
  const selector = ['[data-icon]', ...attrSelectors('icon')].join(',');
  const pending: HTMLElement[] = [];

  eachNew(root, selector, 'icon', el => pending.push(el));
  if (!pending.length) return;

  loadSprite().then(sprite => {
    if (!sprite) return;
    pending.forEach(el => renderIcon(el, sprite));
  });
}

function renderIcon(el: HTMLElement, sprite: SVGSVGElement): void {
  const name = readAttr(el, 'icon', { bare: true });
  if (!name) return;

  const size   = readAttr(el, 'icon-size',   { bare: true }) || '1em';
  const title  = readAttr(el, 'icon-title',  { bare: true }) || '';
  const color  = readAttr(el, 'icon-color',  { bare: true }) || '';
  const stroke = readAttr(el, 'icon-stroke', { bare: true }) || '';

  const symbol = sprite.querySelector(`#icon-${cssEscape(name)}`);
  if (!symbol) logger.debug(`icon: #icon-${name} not found in sprite`);
  const viewBox = symbol?.getAttribute('viewBox') || '0 0 24 24';

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('aria-hidden', title ? 'false' : 'true');
  svg.setAttribute('role', 'img');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('class', `icon icon--${name}`);
  svg.setAttribute('viewBox', viewBox);

  if (title) {
    const titleEl = document.createElementNS(SVG_NS, 'title');
    titleEl.textContent = title;
    svg.appendChild(titleEl);
  }

  const use = document.createElementNS(SVG_NS, 'use');
  const href = `#icon-${name}`;
  use.setAttributeNS(XLINK_NS, 'href', href);
  use.setAttribute('href', href);
  svg.appendChild(use);

  if (color) {
    svg.style.setProperty('--icon-color', color);
    svg.style.color = color;
  }
  if (stroke) {
    svg.style.setProperty('--icon-stroke', stroke);
    svg.style.stroke = stroke;
  }

  el.innerHTML = '';
  el.appendChild(svg);
}

function cssEscape(s: string): string {
  return typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(s) : s.replace(/[^\w-]/g, '');
}

register('icon', initIcon, ['[data-icon]', ...attrSelectors('icon')]);
