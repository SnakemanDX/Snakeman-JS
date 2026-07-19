// modules/sdx-carousel.ts
// Scroll-snap carousel: prev/next, dots with progress fill, autoplay, loop,
// responsive slides-per-view. Ported from global-behaviors.js — contract
// unchanged (pairs with M-Tek CSS: .carousel__track/__slide/__dot).
//
// USAGE
//   <div class="carousel" data-carousel data-carousel-loop="true"
//        data-carousel-autoplay="true" data-carousel-autoplay-duration="5s"
//        data-slides-xs="1" data-slides-md="2" data-slides-lg="3">
//     <div class="carousel__track">
//       <div class="carousel__slide">…</div>
//     </div>
//     <button data-carousel-prev>‹</button>
//     <button data-carousel-next>›</button>
//     <div data-carousel-dots></div>
//   </div>
//
// Stands down when the real global-behaviors.js owns the page.

import { register } from '../core/registry.js';
import { eachNew } from '../core/attrs.js';
import { mtekActive } from '../core/coexist.js';

export function initCarousel(root?: ParentNode): void {
  if (mtekActive()) return;

  eachNew(root, '[data-carousel]', 'carousel', (carousel) => {
    const track = carousel.querySelector<HTMLElement>('.carousel__track');
    if (!track) return;

    // Responsive slides-per-view: copy data attributes to CSS vars
    ['xs', 'sm', 'md', 'lg'].forEach((bp) => {
      const v = carousel.getAttribute(`data-slides-${bp}`);
      if (v) carousel.style.setProperty(`--slides-${bp}`, v);
    });

    const prev = carousel.querySelector<HTMLButtonElement>('[data-carousel-prev]');
    const next = carousel.querySelector<HTMLButtonElement>('[data-carousel-next]');
    const dotsContainer = carousel.querySelector<HTMLElement>('[data-carousel-dots]');
    const slides = track.querySelectorAll<HTMLElement>('.carousel__slide');
    const loop = carousel.getAttribute('data-carousel-loop') === 'true';

    function slideStep(): number {
      if (slides.length === 0) return track!.clientWidth;
      const first = slides[0];
      const gap = parseFloat(getComputedStyle(track!).gap) || 0;
      return first.getBoundingClientRect().width + gap;
    }

    function scrollByStep(direction: number): void {
      const step = slideStep();
      const atEnd = track!.scrollLeft + track!.clientWidth >= track!.scrollWidth - 2;
      const atStart = track!.scrollLeft <= 2;
      if (direction > 0 && atEnd && loop) {
        track!.scrollTo({ left: 0, behavior: 'smooth' });
      } else if (direction < 0 && atStart && loop) {
        track!.scrollTo({ left: track!.scrollWidth, behavior: 'smooth' });
      } else {
        track!.scrollBy({ left: step * direction, behavior: 'smooth' });
      }
    }

    if (prev) prev.addEventListener('click', () => scrollByStep(-1));
    if (next) next.addEventListener('click', () => scrollByStep(1));

    // Dots
    const dots: HTMLButtonElement[] = [];
    if (dotsContainer && slides.length > 1) {
      dotsContainer.innerHTML = '';
      slides.forEach((_, i) => {
        const dot = document.createElement('button');
        dot.type = 'button';
        dot.className = 'carousel__dot';
        dot.setAttribute('aria-label', `Go to slide ${i + 1}`);
        dot.addEventListener('click', () => {
          track!.scrollTo({ left: slideStep() * i, behavior: 'smooth' });
        });
        dotsContainer.appendChild(dot);
        dots.push(dot);
      });
    }

    let lastActiveDot: HTMLButtonElement | null = null;

    function updateState(): void {
      const step = slideStep();
      const idx = Math.round(track!.scrollLeft / step);
      const newActive = dots[idx] || null;

      dots.forEach((d) => {
        if (d === newActive) return; // the new active is handled below
        d.classList.remove('is-active');
        d.setAttribute('aria-current', 'false');
      });

      // Restart the progress-fill animation only when the active dot actually
      // changed, so a scroll settling on the same dot doesn't interrupt mid-cycle.
      if (newActive) {
        if (newActive !== lastActiveDot) {
          newActive.classList.remove('is-active');
          void newActive.offsetWidth;
        }
        newActive.classList.add('is-active');
        newActive.setAttribute('aria-current', 'true');
        lastActiveDot = newActive;
      }

      if (prev) prev.disabled = !loop && track!.scrollLeft <= 2;
      if (next) next.disabled = !loop && track!.scrollLeft + track!.clientWidth >= track!.scrollWidth - 2;
    }

    let scrollTimer: ReturnType<typeof setTimeout>;
    track.addEventListener('scroll', () => {
      clearTimeout(scrollTimer);
      scrollTimer = setTimeout(updateState, 80);
    });

    // Autoplay
    if (carousel.getAttribute('data-carousel-autoplay') === 'true') {
      const durAttr = carousel.getAttribute('data-carousel-autoplay-duration') || '5s';
      // Expose the duration as a CSS var so the dot progress fill matches.
      carousel.style.setProperty('--carousel-autoplay-duration', durAttr);
      const duration = durAttr.indexOf('s') > -1 && durAttr.indexOf('ms') === -1
        ? parseFloat(durAttr) * 1000
        : parseFloat(durAttr);
      let playInterval: ReturnType<typeof setInterval> | null = null;
      const play = () => {
        carousel.classList.remove('is-paused');
        if (playInterval) clearInterval(playInterval);
        playInterval = setInterval(() => scrollByStep(1), duration);
      };
      const pause = () => {
        carousel.classList.add('is-paused');
        if (playInterval) { clearInterval(playInterval); playInterval = null; }
      };
      play();
      carousel.addEventListener('mouseenter', pause);
      carousel.addEventListener('mouseleave', play);
      carousel.addEventListener('focusin', pause);
      carousel.addEventListener('focusout', play);
    }

    if (window.ResizeObserver) {
      new ResizeObserver(updateState).observe(track);
    }
    updateState();

    carousel.setAttribute('data-mtek-init', 'sdx');
  });
}

register('carousel', initCarousel, ['[data-carousel]']);
