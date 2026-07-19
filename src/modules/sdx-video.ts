// modules/sdx-video.ts
// ⭐ Lazy video facade (SCOPE.md Lane A flagship). YouTube/Vimeo embeds are
// the single heaviest thing no-code devs put on a page (~1MB+ of iframe JS
// each, at parse time). This renders a poster + play button and only builds
// the real iframe on click — the "your Lighthouse score just went up" module.
//
// USAGE
//   <div data-sdx-video="dQw4w9WgXcQ"></div>                       YouTube id
//   <div data-sdx-video="https://youtu.be/dQw4w9WgXcQ"></div>      any YT url
//   <div data-sdx-video="https://vimeo.com/123456789"
//        data-sdx-video-poster="/img/poster.jpg"></div>            Vimeo (poster
//                                                                  attr recommended)
//   data-sdx-video-title="Product tour"   accessible name (default "Play video")
//
// YouTube posters come free from i.ytimg.com. The facade is a real <button>
// (keyboard + AT friendly); the click that builds the iframe carries the user
// activation, so autoplay=1 starts playback immediately. Fires sdx-video:play.

import { register } from '../core/registry.js';
import { logger } from '../core/logger.js';
import { readAttr, attrSelectors, eachNew } from '../core/attrs.js';

const SELECTORS = attrSelectors('video');

interface VideoRef { provider: 'youtube' | 'vimeo'; id: string }

function parseRef(raw: string): VideoRef | null {
  const s = raw.trim();
  // Bare YouTube id
  if (/^[\w-]{11}$/.test(s)) return { provider: 'youtube', id: s };

  let url: URL;
  try { url = new URL(s); } catch (_) { return null; }

  const host = url.hostname.replace(/^www\./, '');
  if (host === 'youtu.be') {
    return { provider: 'youtube', id: url.pathname.slice(1) };
  }
  if (host.endsWith('youtube.com') || host.endsWith('youtube-nocookie.com')) {
    const v = url.searchParams.get('v');
    if (v) return { provider: 'youtube', id: v };
    const m = url.pathname.match(/\/(embed|shorts)\/([\w-]{11})/);
    if (m) return { provider: 'youtube', id: m[2] };
  }
  if (host.endsWith('vimeo.com')) {
    const m = url.pathname.match(/(\d{6,})/);
    if (m) return { provider: 'vimeo', id: m[1] };
  }
  return null;
}

function embedUrl(ref: VideoRef): string {
  return ref.provider === 'youtube'
    ? `https://www.youtube-nocookie.com/embed/${ref.id}?autoplay=1&rel=0`
    : `https://player.vimeo.com/video/${ref.id}?autoplay=1`;
}

export function initVideo(root?: ParentNode): void {
  eachNew(root, SELECTORS.join(','), 'video', (el) => {
    const raw = readAttr(el, 'video');
    const ref = raw && parseRef(raw);
    if (!ref) {
      logger.warn('video: unrecognized video reference', raw, el);
      return;
    }

    const title = readAttr(el, 'video-title') || 'Play video';
    const poster = readAttr(el, 'video-poster')
      || (ref.provider === 'youtube' ? `https://i.ytimg.com/vi/${ref.id}/hqdefault.jpg` : '');

    // Layout guarantees without requiring any site CSS.
    const cs = getComputedStyle(el);
    if (cs.position === 'static') el.style.position = 'relative';
    if (!el.style.aspectRatio && cs.aspectRatio === 'auto' && !el.clientHeight) {
      el.style.aspectRatio = '16 / 9';
    }
    el.style.overflow = 'hidden';

    const facade = document.createElement('button');
    facade.type = 'button';
    facade.className = 'sdx-video-facade';
    facade.setAttribute('aria-label', title);
    facade.style.cssText =
      'position:absolute;inset:0;width:100%;height:100%;display:grid;place-items:center;' +
      'padding:0;border:0;cursor:pointer;background:#000 center/cover no-repeat;' +
      (poster ? `background-image:url("${poster}");` : '');
    facade.innerHTML =
      '<span class="sdx-video-play" aria-hidden="true" style="' +
      'width:68px;height:48px;border-radius:12px;background:rgba(0,0,0,.72);' +
      'display:grid;place-items:center;">' +
      '<svg width="24" height="24" viewBox="0 0 24 24" fill="#fff"><path d="M8 5.5v13l11-6.5z"/></svg>' +
      '</span>';

    el.appendChild(facade);

    facade.addEventListener('click', () => {
      const iframe = document.createElement('iframe');
      iframe.src = embedUrl(ref);
      iframe.title = title;
      iframe.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';
      iframe.allowFullscreen = true;
      iframe.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;border:0;';
      facade.replaceWith(iframe);
      el.dispatchEvent(new CustomEvent('sdx-video:play', {
        bubbles: true,
        detail: { provider: ref.provider, id: ref.id },
      }));
    }, { once: true });
  });
}

register('video', initVideo, SELECTORS);
