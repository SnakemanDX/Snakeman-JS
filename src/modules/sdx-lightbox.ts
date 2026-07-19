// modules/sdx-lightbox.ts
// Image lightbox on native <dialog> — Webflow's own lightbox + CMS is
// notoriously fiddly; this one is an attribute on the image.
//
// USAGE
//   <img src="thumb1.jpg" data-sdx-lightbox="gallery">
//   <img src="thumb2.jpg" data-sdx-lightbox="gallery" data-sdx-lightbox-full="full2.jpg">
//   <a href="full3.jpg" data-sdx-lightbox="gallery"><img src="thumb3.jpg"></a>
//
// Same attribute value = same gallery: prev/next arrows + ← → keys cycle it.
// Full-size source: data-sdx-lightbox-full, else the <a href>, else the img src.
// Escape / backdrop click / × closes. The dialog is built once, styled inline
// (no CSS dependency — works on any Webflow site). Fires sdx-lightbox:open.

import { register } from '../core/registry.js';
import { readAttr, attrSelectors, eachNew } from '../core/attrs.js';

const SELECTORS = attrSelectors('lightbox');

interface Slide { src: string; alt: string }

let dialog: HTMLDialogElement | null = null;
let img: HTMLImageElement;
let counter: HTMLElement;
let slides: Slide[] = [];
let index = 0;

function ensureDialog(): HTMLDialogElement {
  if (dialog) return dialog;

  dialog = document.createElement('dialog');
  dialog.className = 'sdx-lightbox';
  dialog.style.cssText =
    'padding:0;border:0;background:transparent;max-width:92vw;max-height:92vh;overflow:visible;';
  dialog.innerHTML =
    '<img style="display:block;max-width:92vw;max-height:86vh;border-radius:8px;object-fit:contain;" alt="">' +
    '<div style="display:flex;justify-content:space-between;align-items:center;gap:1rem;padding:.6rem .2rem;color:#fff;font:14px/1 system-ui,sans-serif;">' +
      '<button data-lb-prev aria-label="Previous" style="all:unset;cursor:pointer;padding:.4rem .8rem;font-size:1.2rem;">‹</button>' +
      '<span data-lb-counter></span>' +
      '<button data-lb-next aria-label="Next" style="all:unset;cursor:pointer;padding:.4rem .8rem;font-size:1.2rem;">›</button>' +
      '<button data-lb-close aria-label="Close" style="all:unset;cursor:pointer;padding:.4rem .8rem;font-size:1.2rem;">×</button>' +
    '</div>';

  // Backdrop dimming without a stylesheet.
  const style = document.createElement('style');
  style.textContent = '.sdx-lightbox::backdrop{background:rgba(0,0,0,.82)}';
  document.head.appendChild(style);
  document.body.appendChild(dialog);

  img = dialog.querySelector('img')!;
  counter = dialog.querySelector('[data-lb-counter]')!;

  dialog.querySelector('[data-lb-prev]')!.addEventListener('click', () => step(-1));
  dialog.querySelector('[data-lb-next]')!.addEventListener('click', () => step(1));
  dialog.querySelector('[data-lb-close]')!.addEventListener('click', () => dialog!.close());
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) dialog!.close(); // backdrop
  });
  dialog.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
  });

  return dialog;
}

function render(): void {
  const slide = slides[index];
  if (!slide) return;
  img.src = slide.src;
  img.alt = slide.alt;
  counter.textContent = slides.length > 1 ? `${index + 1} / ${slides.length}` : '';
  const nav = slides.length > 1 ? '' : 'none';
  (dialog!.querySelector('[data-lb-prev]') as HTMLElement).style.display = nav;
  (dialog!.querySelector('[data-lb-next]') as HTMLElement).style.display = nav;
}

function step(dir: number): void {
  index = (index + dir + slides.length) % slides.length;
  render();
}

function slideFor(el: HTMLElement): Slide {
  const explicit = readAttr(el, 'lightbox-full');
  const href = el.tagName === 'A' ? el.getAttribute('href') : null;
  const innerImg = el.tagName === 'IMG' ? (el as HTMLImageElement) : el.querySelector('img');
  return {
    src: explicit || href || innerImg?.currentSrc || innerImg?.src || '',
    alt: innerImg?.alt || '',
  };
}

function openGallery(trigger: HTMLElement): void {
  const group = readAttr(trigger, 'lightbox') || '';
  const members = Array.from(document.querySelectorAll<HTMLElement>(SELECTORS.join(',')))
    .filter(el => (readAttr(el, 'lightbox') || '') === group);

  slides = members.map(slideFor).filter(s => s.src);
  index = Math.max(0, members.indexOf(trigger));

  const d = ensureDialog();
  render();
  if (!d.open) d.showModal();

  trigger.dispatchEvent(new CustomEvent('sdx-lightbox:open', {
    bubbles: true,
    detail: { group, index, total: slides.length },
  }));
}

let delegated = false;

export function initLightbox(root?: ParentNode): void {
  if (!delegated) {
    delegated = true;
    document.addEventListener('click', (e) => {
      const trigger = (e.target as Element).closest?.<HTMLElement>(SELECTORS.join(','));
      if (!trigger) return;
      e.preventDefault();
      openGallery(trigger);
    });
  }

  // Cursor affordance on triggers (sentinel pass keeps it cheap).
  eachNew(root, SELECTORS.join(','), 'lightbox', (el) => {
    el.style.cursor = 'zoom-in';
  });
}

register('lightbox', initLightbox, SELECTORS);
