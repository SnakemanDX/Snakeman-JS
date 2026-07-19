// modules/sdx-tabs.ts
// Tabs — BOTH dialects, one module (SCOPE.md §3 fork table, completed Phase 3).
//
// DIALECT A — M-Tek components (ported from global-behaviors.js):
//   <div class="tabs" data-tabs data-tabs-sync="view" data-tabs-autoplay="true"
//        data-tabs-autoplay-duration="5s">
//     <div class="tabs__list">
//       <button class="tabs__tab" data-tab-target="one">One</button>
//     </div>
//     <div class="tabs__panel" data-tab-panel="one">…</div>
//   </div>
//   Panels are matched by data-tab-panel VALUE. Gets tablist/tab/tabpanel
//   roles, aria-selected, roving tabindex, optional autoplay with injected
//   .tabs__progress bars (pause on hover/focus), and URL sync (?view=one)
//   read on load + written on switch.
//
// DIALECT B — snakeman-ux work repo (URL-sync tabs, Phase 1 port):
//   <div data-tabs-sync="product">
//     <button data-tab-id="details" data-tab-panel="#tab-details">Details</button>
//   </div>
//   Panels are matched by data-tab-panel SELECTOR; hidden attr toggling.
//
// A container with [data-tabs] is dialect A; [data-tabs-sync] alone is B.
// Dialect A stands down when the real global-behaviors.js owns the page;
// dialect B always runs (global-behaviors never handled it).

import { register } from '../core/registry.js';
import { readAttr, attrSelectors, eachNew } from '../core/attrs.js';
import { mtekActive } from '../core/coexist.js';

// ─── Dialect A: M-Tek [data-tabs] ───────────────────────────────

export function switchTab(tabsContainer: HTMLElement, targetId: string | null): void {
  if (!targetId) return;

  tabsContainer.querySelectorAll<HTMLElement>('[data-tab-target]').forEach((tab) => {
    const isActive = tab.getAttribute('data-tab-target') === targetId;
    tab.classList.toggle('is-active', isActive);
    tab.setAttribute('aria-selected', String(isActive));
    tab.setAttribute('tabindex', isActive ? '0' : '-1');
  });
  tabsContainer.querySelectorAll<HTMLElement>('[data-tab-panel]').forEach((panel) => {
    const isActive = panel.getAttribute('data-tab-panel') === targetId;
    panel.classList.toggle('is-active', isActive);
    panel.setAttribute('aria-hidden', String(!isActive));
  });

  // URL sync: if the container declares data-tabs-sync, write ?key=targetId.
  const syncKey = tabsContainer.getAttribute('data-tabs-sync');
  if (syncKey && window.history && window.location) {
    try {
      const url = new URL(window.location.href);
      url.searchParams.set(syncKey, targetId);
      history.replaceState(null, '', url);
    } catch (_) { /* older browsers, ignore */ }
  }

  // Autoplay: restart the progress-bar animation on the new active tab.
  if (tabsContainer.getAttribute('data-tabs-autoplay') === 'true') {
    const bar = tabsContainer.querySelector<HTMLElement>('.tabs__tab.is-active .tabs__progress');
    if (bar) {
      bar.style.animation = 'none';
      void bar.offsetWidth; // reflow
      bar.style.animation = '';
    }
  }
}

function advanceNextTab(tabsContainer: HTMLElement): void {
  const tabs = Array.from(tabsContainer.querySelectorAll<HTMLElement>('[data-tab-target]'));
  if (tabs.length === 0) return;
  let activeIndex = 0;
  for (let i = 0; i < tabs.length; i++) {
    if (tabs[i].classList.contains('is-active')) { activeIndex = i; break; }
  }
  const next = tabs[(activeIndex + 1) % tabs.length];
  if (next) switchTab(tabsContainer, next.getAttribute('data-tab-target'));
}

let mtekDelegated = false;

function initMtekDialect(root?: ParentNode): void {
  if (mtekActive()) return;

  if (!mtekDelegated) {
    mtekDelegated = true;
    document.addEventListener('click', (e) => {
      const tab = (e.target as Element).closest?.<HTMLElement>('[data-tab-target]');
      if (!tab) return;
      const container = tab.closest<HTMLElement>('[data-tabs]');
      if (!container) return;
      e.preventDefault();
      switchTab(container, tab.getAttribute('data-tab-target'));
    });
  }

  eachNew(root, '[data-tabs]', 'tabs-mtek', (tabsContainer) => {
    const list = tabsContainer.querySelector<HTMLElement>('.tabs__list');
    if (list) list.setAttribute('role', 'tablist');

    tabsContainer.querySelectorAll<HTMLElement>('[data-tab-target]').forEach((tab) => {
      tab.setAttribute('role', 'tab');
      const targetId = tab.getAttribute('data-tab-target');
      if (targetId) tab.setAttribute('aria-controls', targetId);
    });
    tabsContainer.querySelectorAll<HTMLElement>('[data-tab-panel]').forEach((panel) => {
      panel.setAttribute('role', 'tabpanel');
    });

    // Autoplay: inject progress bars, set duration, pause on hover/focus,
    // advance on animationend.
    if (tabsContainer.getAttribute('data-tabs-autoplay') === 'true') {
      const duration = tabsContainer.getAttribute('data-tabs-autoplay-duration') || '5s';
      tabsContainer.style.setProperty('--tabs-autoplay-duration', duration);

      tabsContainer.querySelectorAll<HTMLElement>('[data-tab-target]').forEach((tab) => {
        if (!tab.querySelector('.tabs__progress')) {
          const bar = document.createElement('span');
          bar.className = 'tabs__progress';
          bar.setAttribute('aria-hidden', 'true');
          tab.appendChild(bar);
        }
      });

      tabsContainer.addEventListener('animationend', (e) => {
        const t = e.target as HTMLElement;
        if (t && t.classList.contains('tabs__progress')) {
          advanceNextTab(tabsContainer);
        }
      });

      const pause = () => tabsContainer.classList.add('is-paused');
      const resume = () => tabsContainer.classList.remove('is-paused');
      tabsContainer.addEventListener('mouseenter', pause);
      tabsContainer.addEventListener('mouseleave', resume);
      tabsContainer.addEventListener('focusin', pause);
      tabsContainer.addEventListener('focusout', resume);
    }

    // URL sync: if ?key=value matches a tab, activate it on load.
    const syncKey = tabsContainer.getAttribute('data-tabs-sync');
    let urlTarget: string | null = null;
    if (syncKey && window.location) {
      try {
        urlTarget = new URL(window.location.href).searchParams.get(syncKey);
      } catch (_) { /* noop */ }
    }

    const active = (urlTarget && tabsContainer.querySelector<HTMLElement>(`[data-tab-target="${urlTarget}"]`))
      || tabsContainer.querySelector<HTMLElement>('[data-tab-target].is-active');
    const first = active || tabsContainer.querySelector<HTMLElement>('[data-tab-target]');
    if (first) switchTab(tabsContainer, first.getAttribute('data-tab-target'));

    tabsContainer.setAttribute('data-mtek-init', 'sdx');
  });
}

// ─── Dialect B: work-repo URL-sync tabs ─────────────────────────

// [data-tabs] containers belong to dialect A — exclude them here.
const WORK_SELECTORS = ['[data-tabs-sync]', ...attrSelectors('tabs-sync')]
  .map(s => `${s}:not([data-tabs])`);

function initWorkDialect(root?: ParentNode): void {
  eachNew(root, WORK_SELECTORS.join(','), 'tabs', (group) => {
    const paramName = readAttr(group, 'tabs-sync', { bare: true }) || 'tab';
    const tabs = Array.from(group.querySelectorAll<HTMLElement>('[data-tab-id]'));
    if (!tabs.length) return;

    const activeClass = readAttr(group, 'tabs-active-class', { bare: true }) || 'is-active';

    const setActive = (id: string): void => {
      tabs.forEach(tab => {
        const isActive = tab.getAttribute('data-tab-id') === id;
        tab.classList.toggle(activeClass, isActive);

        const panelSelector = tab.getAttribute('data-tab-panel');
        if (panelSelector) {
          const panel = document.querySelector<HTMLElement>(panelSelector);
          if (panel) {
            panel.hidden = !isActive;
            panel.classList.toggle(activeClass, isActive);
          }
        }
      });
    };

    const fromUrl = new URL(window.location.href).searchParams.get(paramName);
    if (fromUrl) setActive(fromUrl);

    tabs.forEach(tab => {
      tab.addEventListener('click', () => {
        const id = tab.getAttribute('data-tab-id');
        if (!id) return;
        setActive(id);
        const newUrl = new URL(window.location.href);
        newUrl.searchParams.set(paramName, id);
        window.history.replaceState({}, '', newUrl.toString());
      });
    });
  });
}

// ─── Module ─────────────────────────────────────────────────────

export function initTabs(root?: ParentNode): void {
  initMtekDialect(root);
  initWorkDialect(root);
}

register('tabs', initTabs, ['[data-tabs]', ...WORK_SELECTORS]);
