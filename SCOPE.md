# Snakeman-JS — Unified Scope & Module Catalog

> **Status:** working scope doc, July 2026. NAME RESOLVED 2026-07-13: **Snakeman-JS**,
> repo moved to `D:ProgrammingSnakeman-JS`, package/dist renamed `snakeman-js`.
> Prefix decision made 2026-07-13:
> **`data-sdx-*`** for frontend modules, `window.SDX` as the canonical global (the work
> repo's existing namespace). This is the merge plan for the "final push":
> one attribute-driven library for no-code / Webflow devs, unifying four codebases that
> grew separately at home and at work.
>
> Positioning in one line: **Finsweet-shape attributes, with a component layer and a
> backend you actually own.** Everything works on a plain Webflow site with zero backend;
> the `supa-*` lane is the upgrade path, not the identity.

---

## 1. The pitch

A single `<script>` in the site head. Features activate via `data-*` attributes on the
elements the designer already owns. No per-page scripts, no "did I remember to add that
embed" — and a handful of features that make a no-code dev say *"I didn't know I could
do that on Webflow."*

Non-negotiables (carried from both codebases, now written down):

1. **Attribute-driven.** All config lives in HTML. Designers use it without touching JS.
2. **Works without a backend.** Every `sdx-*` module is fully functional on a static
   Webflow site. Supabase is additive.
3. **Native first.** `<dialog>`, `<details>`, Constraint Validation API,
   IntersectionObserver, MutationObserver, AbortController. No re-implementing the platform.
4. **Idempotent init.** Every module guards with an init sentinel; the MutationObserver
   re-run (Webflow CMS injection, tabs, sliders) is free.
5. **Two flavors, one source.** Sitewide IIFE + named ESM exports + per-module
   standalone IIFEs, all from the same modules.
6. **Composability over configuration.** Modules talk through DOM events
   (`supa-list:loaded`, etc.), never by importing each other.

---

## 2. Naming & namespace  ⚠️ decision required

Proposal (final product name still open — see §9):

| Thing | Canonical | Migration aliases kept until 1.0 |
|---|---|---|
| Library / package | `snakeman-js` (SDX) | `supa-bind` stays as the npm/dist name until rename ships |
| Frontend-only attributes | `data-sdx-*` | `data-supa-validate`, `data-mask`, `data-tabs-sync`, `data-modal-open`, … (see §6) |
| Backend-flavored attributes | `data-supa-*` (unchanged) | — |
| Global | `window.SDX` (work repo's existing namespace — its API surface grows, nothing breaks) | `window.SupaBind`, `window.MTek` as thin aliases |
| Config | `window.__CFG` (both sides already use this — no change) | — |
| Init sentinel | `data-sdx-init` | `data-supa-init`, `data-mtek-init` accepted |
| Events | keep existing names (`supa-list:*` etc.) — renaming events is churn with no payoff | — |

**Why two prefixes:** it makes the tiering legible in markup and answers "don't let
Supabase overshadow the library" structurally. Four of supa-bind's seven shipped modules
(validate, shield, time-gate, attribution) never touch Supabase — under this split the
shipped catalog is majority-frontend on day one.

**Attribute grammar** (both repos already converge on this — formalize it):

- Top-level module triggers are prefixed: `data-sdx-filter`, `data-supa-form`.
- Child/part attributes stay bare: `data-filter-value`, `data-search-input`,
  `data-tag-container`, `data-tab-panel`. They only mean something inside a module's scope.
- Config rides as suffixes on the trigger element: `data-sdx-hscroll-speed="0.2"`.

---

## 3. Source inventory — the four codebases

| # | Codebase | Where | State | What it contributes |
|---|---|---|---|---|
| 1 | **supa-bind** | `supa-bind/` (this repo) | ✅ editable, the merge target | Best core (named registry + selector-scoped MutationObserver + idempotent init), 7 shipped modules, per-module standalone builds, examples/, preflight edge function |
| 2 | **snakeman-js** (work) | `I:\Webflow Scripts\frontend\snakeman-js` | 🔒 reference-only — port, never edit | The TS list engine (`src/lib/` + `src/list/`, ~3,600 lines: hook pipeline, url-sync, filter/sort/pagination elements, CSV export, client+server modes), plus icons, imask, tabs-url-sync, hscroll, select-placeholder, the bigger attribution fork |
| 3 | **M-Tek global-behaviors.js** | repo root, 1,821 lines | ✅ editable, live on M-Tek demo pages | Component behaviors already written: modal (native dialog + focus restore), toast (variants/position/duration), cmdk palette, copy-to-clipboard, drawer, popover, tabs (+autoplay), accordion, carousel, date picker (single/range), OTP input, number stepper, combobox — currently one IIFE, needs modularizing |
| 4 | **js-templates/** | repo root | 📦 empty scaffold (subfolders have no files) | Retire. Mine its README/EXAMPLES for docs-site prose, then delete |

Also feeding in: root `filter.js` (1,369 lines — the original filter with recent
searches, suggestions, tags, select-all, URL strategies, defaults snapshot) and
`cmsSort.js`. The work repo's TS filter/sort are their structured descendants; port
notes live in the supa-bind stubs.

### Fork reconciliation (same feature, multiple implementations)

| Feature | Forks that exist | Winner | Notes |
|---|---|---|---|
| Core registry / observer | supa-bind `registry.js` · work `core.ts` · global-behaviors' inline observer | **supa-bind** | Named modules + per-module selectors beat work's anonymous fns + hardcoded attr list. Type it in TS during port. |
| List engine | work TS engine · work legacy JS supa-list family · home `supa-list.js` (417) | **work TS engine** | Home keeps its binding vocabulary + `supa-list:transform` event + state slots; internals swap to the pipeline. |
| Attribution | work `attribution.ts` (336: `injectForms`, debug, clear/refresh) · home `supa-attribution.js` (184: first/last-touch, 5 click IDs, cookie+sessionStorage) | **merge** | Home's touch model + work's form injection. One module, `sdx-attribution`. |
| hscroll | work `hscroll.ts` (176) · global-behaviors fork · home stub | **work** | Retire the other two. |
| Tabs | global-behaviors (`data-tab-target`, autoplay) · work `tabs-url-sync.ts` (`data-tab-id`, URL param) · home stub | **merge** | One module: autoplay + URL sync + both attr spellings as aliases. |
| Toast | `MTek.toast` (full) · supa-form's inline success/error toast | **MTek's** | Becomes `sdx-toast`; supa-form calls it through the registry instead of its own. |
| Copy | global-behaviors `data-copy` + `data-copy-feedback` | keep | Already done — promote to module, document it. |
| Loading state | work `ui-helpers.ts` globals · supa-form's button-label swap | **supa-form's pattern** | Keep `setLoadingState`/`showMessage` globals as deprecated aliases. |

---

## 4. Module catalog

Legend: ✅ shipped (in supa-bind) · 🧩 modularize (exists in global-behaviors.js) ·
🔀 port (from work repo / root scripts) · 🆕 new build · 🔭 backlog · ⭐ flagship bet

### Lane 0 — Core (no attributes)

| Module | Status | Source |
|---|---|---|
| registry (register/initAll/auto-reinit) | ✅ + TS-ify | `src/core/registry.js`, absorb work's watcher + global-behaviors' observer |
| config (`__CFG` reader) | ✅ | `src/core/config.js` |
| pipeline (start→filter→sort→paginate→render) | 🔀 | work `lib/pipeline.ts` (154) |
| state (Emitter, ref, debounce) | 🔀 | work `lib/state.ts` (155) |
| url-sync (shared URL state lib) | 🔀 | work `lib/url-sync.ts` (289) |
| fetch / auth / logger / errors | ✅ | `src/core/*` |
| formatters registry | ✅ | `SDX.formatters` (alias `SupaBind.formatters`) |
| debug module (`?sdx-debug=1` + `__CFG.debug`) | 🔀 | work `debug.ts` |

### Lane A — Site-wide QoL (`data-sdx-*`, zero backend)

| Module | Trigger | Status | Source / scope |
|---|---|---|---|
| sdx-icon | `data-icon` | 🔀 | work `icons.ts` + sprite loader (115). SVG sprite from any static host |
| sdx-mask | `data-mask`, `data-mask-preset` | 🔀 | work `imask.ts` (82). IMask stays the only optional peer dep |
| sdx-select-placeholder | `data-hide-placeholder` | 🔀 | work (19 lines) |
| sdx-anchor | `data-sdx-anchor-offset` | 🆕 | smooth anchor scroll with fixed-header offset — every sticky-nav Webflow site has this bug |
| sdx-scrollspy | `data-sdx-scrollspy` | 🆕 | `aria-current` + active class on section nav |
| sdx-progress | `data-sdx-progress` | 🆕 | reading-progress bar (tiny) |
| sdx-header | `data-sdx-header="hide\|shrink"` | 🆕 | hide-on-scroll-down navbar |
| sdx-inview | `data-sdx-inview`, `-stagger` | 🆕 | IntersectionObserver reveal; replaces 90% of Webflow Interactions tedium |
| sdx-video ⭐ | `data-sdx-video` | 🆕 | lazy YouTube/Vimeo facade — click-to-load poster. The "Lighthouse +20" module |
| sdx-time | `data-sdx-time="ago\|date:fmt"` | 🆕 | relative time + locale date on any element (fixes Webflow CMS date rendering) |
| sdx-countdown | `data-sdx-countdown="ISO"` | 🆕 | d/h/m/s slots |
| sdx-countup | `data-sdx-countup` | 🆕 | animate stats on scroll-into-view (pairs with M-Tek stat card) |
| sdx-external-links | `data-sdx-external` (on body) | 🆕 | auto `target=_blank rel=noopener` (tiny) |
| sdx-current-nav | `data-sdx-current-nav` | 🆕 | `aria-current` fix for collection pages (tiny) |

### Lane B — Component behaviors (gives M-Tek's CSS catalog its brains)

| Module | Trigger | Status | Source / scope |
|---|---|---|---|
| sdx-modal ⭐ | `data-modal`, `-open`, `-close` + 🆕 `data-sdx-modal-trigger="exit\|scroll:60\|delay:8s"`, `-frequency="7d"` | 🧩+🆕 | global-behaviors modal (native dialog, focus restore) + trigger engine + frequency capping. A Jetboost/ConvertFlow popup replacement |
| sdx-toast | `data-toast`, `-variant`, `-position`, `-duration` | 🧩 | `MTek.toast` promoted; attribute-triggerable + JS API |
| sdx-tabs | `data-tabs`, `data-tab-target` / `data-tab-id`, `data-tabs-sync`, `-autoplay` | 🧩+🔀 | three forks merged (see §3) |
| sdx-drawer | `data-drawer`, `-toggle` | 🧩 | |
| sdx-popover | `data-popover-trigger`, `-panel`, `data-placement` | 🧩 | |
| sdx-cmdk ⭐ | `data-cmdk`, `-open`, `-input`, `-item` + 🆕 `data-sdx-cmdk-index="nav,cms"` | 🧩+🆕 | palette UI exists; the new part is auto-indexing nav links + CMS items into fuzzy search. "⌘K on a Webflow site" |
| sdx-hotkey | `data-sdx-hotkey="mod+k:#target"` | 🆕 | tiny; cmdk's sibling |
| sdx-copy | `data-copy`, `-feedback` | 🧩 | already written — document + standalone build |
| sdx-share | `data-sdx-share` | 🆕 | Web Share API w/ clipboard fallback (tiny) |
| sdx-accordion | `data-accordion` + 🆕 deep-link, one-open groups, FAQ search | 🧩+🆕 | |
| sdx-carousel | `data-carousel`, `-autoplay`, `-loop`, `-dots` | 🧩 | |
| sdx-date-picker | `data-date-picker`, `-mode="single\|range"`, `-min/max`, `-format` | 🧩 | already built in global-behaviors (~400 lines) — a genuine differentiator, Webflow has nothing native |
| sdx-otp | `data-otp` | 🧩 | |
| sdx-stepper | `data-number-step` | 🧩 | |
| sdx-combobox | `data-combobox` | 🧩 | |
| sdx-hscroll | `data-hscroll` + speed/decay/drag opts | 🔀 | work `hscroll.ts` canonical |
| sdx-lightbox | `data-sdx-lightbox="group"` | 🆕 | CMS image galleries; Webflow's native lightbox+CMS is fiddly |
| sdx-marquee | — | — | stays CSS-only in M-Tek; no JS module |

### Lane C — Forms

| Module | Trigger | Status | Source / scope |
|---|---|---|---|
| sdx-validate | `data-sdx-validate` (alias `data-supa-validate`) | ✅ rename | frontend-only; Constraint Validation API + a11y errors |
| sdx-shield | `data-sdx-shield` (alias kept) | ✅ rename | honeypot + time gate + behavior fingerprint standalone; server preflight stays an optional `supa-*` hook |
| sdx-time-gate | `data-sdx-time-gate` | ✅ rename | keep standalone (also embedded in shield) |
| sdx-attribution | JS API + auto form injection | ✅+🔀 merge | see §3 fork table. Analytics stub (work `analytics.ts`) folds in as `trackEvent` forwarding to dataLayer/gtag when present |
| sdx-form-steps ⭐ | `data-sdx-form-steps`, `data-step`, `-progress` | 🆕 | multi-step wizard: per-step validation, URL state, **localStorage draft persistence** ("never lose a half-filled form") |
| sdx-show-when | `data-sdx-show-when="field:value"` | 🆕 | conditional visibility for fields *and* anything else |
| sdx-prefill | `data-sdx-prefill="param\|attribution:utm_campaign"` | 🆕 | closes the loop with sdx-attribution |
| sdx-form-extras | `data-sdx-count`, `-autogrow`, `-confirm` | 🆕 | char counter, auto-grow textarea, confirm-before-submit (grab-bag, all tiny) |

### Lane D — List engine (`data-sdx-list` umbrella) — the Finsweet lane

| Module | Trigger | Status | Source / scope |
|---|---|---|---|
| sdx-list core | `data-sdx-list` (alias `data-supa-list`) + existing binding vocab (`data-supa-text/attr/class/format/format-fn`, template, state slots, `supa-list:*` events) | 🔀 | work TS engine replaces home internals; home's binding attrs + transform event + state slots are the public API and stay |
| **source: dom** ⭐⭐ | `data-sdx-source="dom"` | 🆕 | scrape existing `.w-dyn-item`s into the pipeline — filter/sort/paginate/search a plain Webflow CMS list with **zero** backend. The single most important new build |
| source: json | `data-sdx-source="json" data-sdx-url` | 🆕 | any static JSON URL (tiny) |
| sdx-filter | `data-sdx-filter` + bare part attrs (`data-filter-group/-button/-value`, `data-search-input`, tags, suggestions, recent searches, select-all) | 🔀 | work `filter/` (1,117) + root `filter.js` features per stub port notes; keep URL strategies + defaults-snapshot. 🆕 inside: facet counts + auto-disable zero-result options |
| sdx-sort | `data-sdx-sort` + `data-sort-*` parts | 🔀 | work `sort/` (333) |
| sdx-paginate | `data-sdx-paginate`, modes `pages\|load-more\|load-all\|infinite` | 🔀 | work `pagination/` (TS 320 + legacy 552 as reference) |
| sdx-load ⭐ | `data-sdx-load="all\|more"` | 🆕 | **break Webflow's 100-item limit**: fetch `/page/N` HTML in background, merge items into the pipeline. Finsweet CMS Load's marquee trick |
| sdx-combine / sdx-nest | `data-sdx-combine`, `data-sdx-nest` | 🆕 | merge multiple collection lists; fetch nested collections past Webflow's 1-level limit |
| sdx-export | `data-sdx-export`, `-filename` | 🔀 | CSV export of the current (filtered) list — already built at work as `data-supa-export`; frontend-only, promote to `sdx-` |
| sdx-favorites ⭐ | `data-sdx-favorite`, `data-sdx-favorites-list` | 🆕 | localStorage wishlist + "my saved items" view; **syncs to Supabase when signed in** — the cleanest sm→supa bridge in the library |
| sdx-compare | `data-sdx-compare` | 🔭 | check 2–3 items → side-by-side table |

### Lane E — Marketing (frontend-only, the "Finsweet can't do this" cluster)

| Module | Trigger | Status | Scope |
|---|---|---|---|
| sdx-swap ⭐ | `data-sdx-swap="utm_term"`, `-map`, `-default` | 🆕 | URL-param text personalization — ad keyword appears in the landing-page headline. Zero backend, composes with sdx-attribution |
| sdx-ab | `data-sdx-ab="test-name:a,b"`, `-goal` | 🆕 | localStorage-persisted variant assignment + conversion event with attribution attached. Deliberately "lite" |

### Lane F — Supabase (`data-supa-*`, the backend lane)

| Module | Trigger | Status | Scope |
|---|---|---|---|
| supa list sources | `data-supa-source="edge\|supabase-table\|webflow"` | ✅ refactor | become source adapters into the sdx-list pipeline |
| supa-form | `data-supa-form` | ✅ | three sources, coercion, success/error actions — unchanged |
| supa-auth | `data-supa-auth`, `data-supa-role` | ✅ | |
| preflight edge fn | — | ✅ | `edge-functions/preflight/` |
| supa-realtime | `data-supa-realtime`, `-key` | 🔭 stub | channel subscription → re-render matching lists/elements |
| supa-edit | `data-supa-edit`, `-trigger` | 🔭 stub | click-to-edit, PATCH row inline |
| supa-upload | `data-supa-upload`, `-bucket/-path/-accept/-max-size` | 🔭 stub | drag-drop to storage with progress |
| supa-count | `data-supa-count="table\|endpoint"` | 🆕 | live "1,284 members" counters — trivial once realtime lands, disproportionately impressive |
| supa-vote | `data-supa-vote` | 🔭 | likes w/ optimistic UI; needs auth or anon dedupe strategy |

---

## 5. What this library is *not* (non-goals)

- **Not an animation library.** `sdx-inview` is the only concession; GSAP/Motion stay
  third-party. No tweening, no page transitions.
- **Not a comments platform, cookie-consent manager, or i18n system.** Products, not modules.
- **Not a component *renderer*.** M-Tek CSS owns look & structure; this library owns
  behavior and data. No JS-injected component markup beyond templates the dev authored.
- **Not a wrapper zoo.** IMask remains the only optional peer dependency.
- **No jQuery-era DOM sugar, no React/Vue adapters.**

---

## 6. Compatibility & migration

Cheap by design — the registry takes a selector array per module, so old + new
attributes co-exist:

- Every renamed module registers **both** selectors (`[data-sdx-validate],
  [data-supa-validate]`). Old spelling logs a one-time deprecation notice in debug mode.
- `window.SupaBind`, `window.MTek`, `setLoadingState`, `showMessage`
  survive as thin aliases until 1.0. (`window.SDX` is canonical, not an alias.)
- **Work site path:** swap the `snakeman-js.v1.x` script URL for the unified bundle.
  Markup untouched — `data-mask`, `data-icon`, `data-tabs-sync`, `data-hscroll`,
  legacy `data-supa-list`/`data-supa-mode` all alias into the new modules.
- **M-Tek demo pages path:** swap `global-behaviors.js` for the unified bundle once
  Lane B is modularized; `global-behaviors.js` is then *generated* (the "components"
  standalone bundle) instead of hand-maintained.
- Events keep their current names. `data-supa-state` etc. unchanged.

---

## 7. Build order

Every module's **definition of done**: attributes documented in README · isolated
example page in `examples/` · per-module standalone IIFE builds · idempotent re-init
verified against a MutationObserver churn test · events documented · behavior without
`__CFG`/backend defined (works or degrades silently, never throws).

### Phase 0 — decisions (blocks everything)
- [x] Final product name: **Snakeman-JS** (2026-07-13). CDN scheme (2026-08-26): push to
      GitHub → jsDelivr serves tagged builds free:
      `https://cdn.jsdelivr.net/gh/SnakemanDX/Snakeman-JS@v0.7.0/dist/snakeman-js.iife.min.js`
      (per-module standalones under `/dist/modules/`). Docs deploy via GitHub Pages from `docs/`.
- [x] TS policy: new & ported code in TS, shipped JS modules stay JS until touched;
      esbuild bundles the mix natively (work repo already proves it)
- [x] Two-prefix scheme confirmed: `data-sdx-*` / `data-supa-*` (decided 2026-07-13)

### Phase 1 — one core (v0.2) *"the work site can swap its script URL"* ✅ DONE 2026-07-13
- [x] Port `lib/` TS (pipeline, state, url-sync, types) into `src/core/` (+ `attrs.ts`, `globals.d.ts`)
- [x] Alias layer: `core/attrs.ts` (readAttr / attrSelectors / eachNew) with **per-module
      init sentinels** (`data-sdx-init-<name>`) — fixes the latent bug where validate +
      time-gate on one form were mutually exclusive under the shared `data-supa-init`.
      (Registry TS-ify deferred to a later polish pass — it needed no behavior change.)
- [x] Canonical global `window.SDX`, `window.SupaBind` aliases the same object. Also fixed
      a pre-existing esbuild `globalName` clobber that overwrote the global with
      `undefined` after boot (silently broken in the old bundles too).
- [x] Frontend-only shipped modules answer to `data-sdx-*` (validate, shield, time-gate)
      w/ legacy spellings aliased
- [x] **Attribution fork killed** — `sdx-attribution.ts` = home touch-model (5 click IDs,
      first_referrer, first_utm_*) + work form-injection (`__CFG.attribution`), with
      legacy-cookie migration (`_sdxattr`/`_supa_attr` → `_sdx_attr`)
- [x] Ports: sdx-icon (loader+renderer merged, hardcoded sprite URL removed), sdx-mask
      (fixed preset-only bug), sdx-select-placeholder, sdx-hscroll (canonical fork,
      skips `[data-mtek-init]`), sdx-tabs (work dialect; MTek `data-tab-target` dialect
      deliberately deferred to Phase 3 to avoid double-handling while global-behaviors.js
      is still live on M-Tek pages)
- [x] Smoke-tested in browser: `examples/phase1.html` (masks incl. legacy spelling, tabs
      URL sync, icons, stacked validate+time-gate form, attribution capture + injection)

### Phase 2 — list engine (v0.3) *"filter a plain Webflow CMS list with attributes only"* ✅ DONE 2026-07-13
- [x] Work TS engine ported to `src/list/` (orchestrator, filter engine+elements, sort,
      pagination, template-binding, data-source); home binding vocab, state slots, and the
      `supa-list:loading|transform|loaded|error` event contract preserved on top.
      `reloadList` / `SDX.list.reload` API kept (supa-form's `reload-list:` action works).
- [x] Sources are adapters behind one DataSource contract: edge / supabase-table /
      webflow (fieldData flattening) / **dom** ⭐ (zero backend — `.w-dyn-item` pickup,
      `[data-filter-item]`, or children fallback) / json (any static URL)
- [x] Filter (+ **facet counts** via `data-filter-count`, zero-result `data-filter-zero=
      "disable|hide"`), sort, pagination (pages/load-more/infinite) — inside the engine.
      sdx-export shipped as its own module (current-view CSV, `="all"` for everything).
- [x] sdx-load (100-item breaker) ⭐ — follows Webflow's native next-links, merges pages,
      re-hands the full set to the engine. Verified: 8 inline + 2 fetched pages → 20 items.
- [x] `data.html` regression: all three real lists (edge / supabase-table / webflow mocks)
      reach `data-supa-state="loaded"`, 20 rows rendered, templates hidden. phase1.html
      still green on the same bundle.
- [x] Verified headless (Chrome `--dump-dom` + in-page state reflector): URL deep-link
      restores filter+sort, sort actually reorders, facet math correct (own-category
      exclusion), json source renders w/ transform + format-fn.
- [x] **Full filter surface pinned (2026-07-13, post-Phase-4):** the ported-but-unexercised
      UI from the filter.js lineage now has 16/16 assertions in
      `examples/list-engine.html?selftest=1` — select-all (+indeterminate), tag chips
      (create / remove-unchecks), clear-category isolation, clear-all, suggestions with
      match highlighting, suggestion-click applies search, recent searches (persist +
      show on empty focus + outside-click close), search-clear, load-more counts,
      load-all, and two-lists-one-page isolation.

**Latent work-repo bugs found & fixed during the port:**
1. `Pagination.paginateItems()` called `state.notify()` from inside the pipeline's
   paginate hook while the orchestrator re-triggers the pipeline on notify —
   an infinite trigger→paginate→notify loop the moment a client-mode list had
   pagination attached. notify() is now reserved for user-driven changes.
2. `renderItems()` only toggled visibility — client-side sort never actually
   reordered the DOM (server mode masked it). Render now reorders to pipeline order.
3. `activateFilter()` matched values case-sensitively, so URL-restored (slugified,
   lowercased) filters applied to the data but never checked their checkbox.
4. Home-side `core/fetch.js` prefixed `apiBase` onto absolute URLs (would have
   doubled edge URLs); absolute URLs now pass through.

### Phase 3 — componentize global-behaviors (v0.4) *"M-Tek pages run on the unified bundle"* ✅ DONE 2026-07-13
- [x] Split into modules: sdx-modal, sdx-toast (incl. alert/banner dismiss), sdx-copy,
      sdx-popover (placement flipping), sdx-cmdk, sdx-drawer, sdx-accordion,
      sdx-carousel, sdx-combobox, sdx-stepper, sdx-otp, sdx-date-picker — plus two
      found during the port that weren't in the catalog: **sdx-range** (slider w/
      bubble) and **sdx-dropzone**. Markup/class contracts unchanged (pairs with
      M-Tek CSS). Window API parity: SDX.toast/openCmdk/togglePopover/openDatePicker
      etc., and `window.MTek` is aliased to the same object when the bundle owns the
      page, so existing `MTek.*` page code keeps working.
- [x] Tabs 3-way merge completed: sdx-tabs now handles BOTH dialects — the M-Tek one
      ([data-tabs]/[data-tab-target]: ARIA roles, autoplay w/ progress bars + pause,
      bidirectional URL sync) and the work one ([data-tabs-sync]/[data-tab-id]).
      sdx-hscroll adopted the global-behaviors fork's pen-pointer support.
- [x] Per-module standalones for all 14 + `dist/modules/sdx-components.iife.min.js` —
      the whole lane in one file, the generated equivalent of global-behaviors.js.
- [x] **DECISION (user, 2026-07-13): `global-behaviors.js` stays a hand-maintained
      standalone file** (shippable separately) rather than becoming a build output.
      Coexistence is engineered instead: every component module stands down when the
      real global-behaviors.js owns the page (core/coexist.ts checks window.MTek
      without the `__sdx` stamp), and element wiring is single-owner in any load
      order (eachNew skips `[data-mtek-init]`-stamped elements). data.html loads
      BOTH files and runs clean.
- [x] `components.html` swapped to the unified bundle (file global-behaviors.js
      untouched; remaining root pages left for the user to flip when ready).
      Verified headless: 27/27 interaction self-test (examples/components.html,
      real M-Tek CSS), swapped showcase boots 0-errors w/ 16 bundle-owned
      components, data.html dual-load 0-errors w/ clean standdown.

**Bugs found & fixed during Phase 3:**
1. **global-behaviors.js boot crash (live on every M-Tek page):** deferred scripts
   execute at readyState "interactive", so the bootstrap ran its synchronous branch —
   `setupMutationObserver()` dereferenced `window.MTek` BEFORE the public-API block
   at the file's bottom created it → TypeError → `MTek.toast` & friends never
   installed (components still worked because initAll ran first, masking it).
   Fixed with a guard at the `_observer` assignment.
2. Modal's document-level Escape fallback only matched `.modal.is-open`, a class that
   lags two rAFs behind `showModal()` — now also matches `dialog.modal[open]`.

### Phase 4 — flagships (v0.5–0.6) *"the wow release"* ✅ DONE 2026-07-13
- [x] sdx-form-steps ⭐ — wizard: per-step Constraint-API validation (composes with
      sdx-validate), prev/next/submit auto-visibility, progress text + bar +
      `--step-progress`, optional `?step=N` URL state, and **localStorage draft
      persistence** (debounced save, TTL, restore on load, cleared on submit,
      honeypot/password/file excluded). sdx-show-when (conditional visibility w/
      `field:a|b` + `!` negation; hidden blocks' fields disabled), sdx-prefill
      (URL param / attribution / referrer → empty fields only), sdx-form-extras
      (char counter + soft-limit class, auto-grow textarea, confirm-before-submit).
- [x] sdx-modal trigger engine ⭐ — `data-sdx-modal-trigger="exit, scroll:60, delay:20s"`
      (first-wins, others disarm) + `data-sdx-modal-frequency="7d|once|session"`
      (records only on auto-open; manual triggers always work). Lives inside sdx-modal.
- [x] sdx-cmdk site indexing ⭐ — `data-sdx-cmdk-index="nav, headings, cms"` builds
      palette groups from header/nav links, id'd h2/h3s, and engine/Webflow list items
      (cms group rebuilds on supa-list:loaded). Plus sdx-hotkey (`mod+k` chords → click).
- [x] sdx-favorites ⭐ — localStorage wishlist: toggle buttons (.is-favorited +
      aria-pressed), live counts, [data-sdx-favorites-list] membership view w/ empty
      slot, `sdx-favorites:change`, SDX.favorites API. Supa sync = Phase 5.
- [x] sdx-swap ⭐ (URL-param → attribution-fallback text personalization, with
      value→copy maps and defaults — personalization SURVIVES navigation via the
      attribution store) + sdx-ab (persisted uniform assignment, body class,
      `?ab-<test>=` QA override, conversion events w/ attribution + dataLayer push).
- [x] QoL cluster: sdx-video ⭐ (YouTube/Vimeo click-to-load facades, yt posters free),
      sdx-inview (+stagger), sdx-anchor (fixed-header offset + scroll-margin-top +
      `auto:.nav` measuring), sdx-scrollspy, sdx-header (hide/shrink), sdx-progress,
      sdx-time (ago via Intl.RelativeTimeFormat + date presets), sdx-countdown
      (slots or text, end event), sdx-countup (prefix/suffix/grouping preserved,
      background-tab-safe), sdx-share (Web Share → copy fallback on non-abort
      failures), sdx-external-links, sdx-current-nav (exact + partial parent mode).
- [x] sdx-accordion upgrades (deep-link opens + scrolls, `data-accordion-search`
      FAQ filter w/ no-results slot) + sdx-lightbox (native `<dialog>`, groups,
      arrows/keys, zero CSS dependency).
- [x] Verified headless: examples/flagships.html drives all 21 modules — **39/39
      assertions** (URL params bake in the personalization/AB/prefill scenarios).
      Phase 2/3 self-tests re-run green on the grown bundle.

**Bug found & fixed during Phase 4:** the Phase 2 sort-reorder appended only the
*visible page* of items, pushing page-1 elements behind hidden ones — every render
shuffled the collection a little more (exposed by the unsorted-list regression:
item #7 rendered first). Reorder now uses the full sort-stage result, so DOM order
is stable with or without an active sort.

### Phase 5 — supa lane completion (v0.7) ✅ DONE 2026-07-13
- [x] **supa-realtime** — `data-supa-realtime` on a list subscribes to Postgres changes
      (optional `-filter`, `-debounce`); fires cancelable `supa-realtime:change` then
      reloads the engine list (preventDefault to take over surgically). Channels close
      when the element leaves the DOM. RLS applies naturally.
- [x] **supa-edit** — delegated (clone-safe) inline editing: `data-supa-edit="field"`
      + `-trigger="click|dblclick"`; contenteditable in place, Enter/blur commits,
      Esc cancels. Saves via `supa.from(table).update()` or `PATCH endpoint/<id>`
      (stub's convention); cancelable `supa-edit:commit` for custom backends;
      revert + `supa-edit:error` on failure.
- [x] **supa-upload** — bucket mode (Storage upload → getPublicUrl) or multipart
      endpoint mode; `data-supa-path` templating (`{name} {ext} {ts} {rand}
      {user.id}` per the stub); accept/max-size validation; `[data-supa-upload-result]`
      + `[data-supa-fills]` autofill; `supa:upload-start/-success/-error`; composes
      with sdx-dropzone (drag-drop → change → upload).
- [x] **supa-count** — `data-supa-count="table"` (head+exact count, `data-supa-where`
      filters, RLS applies) or edge endpoint; Intl-grouped rendering;
      `data-supa-count-realtime` keeps it live; composes with sdx-countup.
- [x] **supa-favorites-sync** ⭐ the sdx→supa bridge — `data-supa-favorites-sync` on
      body: signed-out stays local; on sign-in the sets MERGE (server-only ids pulled,
      local-only pushed); later changes push diffs (upsert/delete). Table shape +
      column names configurable via `__CFG.favoritesSync`.
- [ ] supa-vote — stays backlog (gate: anonymous dedupe strategy)
- [x] Verified against a scripted supabase-js mock: `examples/supa-lane.html` —
      **13/13** (render, subscribe, change→reload, live count, edit commit w/ correct
      update args, upload path templating + fills + size rejection, merge pull+push,
      diff push, delete-on-remove). Real-project smoke test remains a user step.

**Bug found & fixed during Phase 5:** the Phase 3 coexistence guard in `eachNew`
skipped ANY `[data-mtek-init]` element — including our own component lane's "sdx"
stamps — so sdx modules blocked each other from sharing an element (exposed by
supa-upload on an sdx-dropzone, the documented pairing). The guard is now
value-aware: only stamps from the real global-behaviors.js are foreign. Dual-load
coexistence re-verified both directions.

### 1.0 criteria
- [x] Docs site (2026-08-26): `docs/` — landing + module registry. Identity: Snakeman-JS
      as a Millennium Dream Corp product (deadpan-megacorp DNA per the MDC design brief:
      charcoal, mono designations, building-directory motif; venom green as SDX's own
      rationed accent, gold reserved for the MDC seal). The registry DOGFOODS the
      library: 58 modules rendered by `data-sdx-list` from `modules.json`, lane
      filtering w/ facet counts, search w/ suggestions, ⌘K palette indexed from the
      rendered items, copy buttons bound via `data-supa-attr`. Zero external requests,
      no build step. `dist/` is now COMMITTED so jsDelivr + GitHub Pages (root) serve
      bundles, docs, and example chambers straight from the repo.
- [x] Definition-of-done coverage: every module documented w/ snippet in the registry;
      behavior pinned by the five example chambers (155 assertions) + registry
      self-render checks. (Per-module isolated demo pages beyond the chambers: nice-to-
      have, not blocking.)
- [x] CHANGELOG (Keep a Changelog, seeded 0.6.0 + 0.7.0) + semver (package at 0.7.0) +
      versioned CDN URLs via jsDelivr tags (2026-08-26)
- [x] Alias decision (2026-08-26): **keep `data-supa-*` and bare aliases indefinitely** —
      they cost bytes, not correctness, and they are the work-site migration path
- [x] Retired (2026-08-26): root `filter.js`, `cmsSort.js`, empty `js-templates/` →
      `M-Tek Framework/Ref/retired-2026-08-pre-snakeman/`. All M-Tek pages except
      data.html (intentional dual-load coexistence proof) now load
      `vendor/snakeman-js.iife.min.js`; global-behaviors.js stays shippable per the
      Phase 3 decision. Original line follows:
- [x] ~~Retire~~: `js-templates/` (mine README first), legacy JS supa-list family (work),
      root `filter.js`/`cmsSort.js` (superseded), global-behaviors.js as source

---

## 8. Distribution (unchanged, now unified)

| Output | Use |
|---|---|
| `dist/snakeman-js.iife.min.js` | one URL sitewide — everything |
| `dist/snakeman-js.esm.js` | named imports for admin pages |
| `dist/modules/sdx-<name>.iife.min.js` | cherry-pick one feature |
| `dist/modules/components.iife.min.js` | Lane B bundle — the M-Tek behavior layer (replaces global-behaviors.js) |

All standalones share the `window.SDX` namespace and compose on one page.

---

## 9. Open decisions

1. ~~The name~~ **RESOLVED (2026-07-13): Snakeman-JS** — package `snakeman-js`, repo `D:ProgrammingSnakeman-JS`; "supa-bind" lives on as the backend lane's name. Was: blocks CDN paths,
   npm name, docs domain. (The two-prefix scheme works under any of them.)
2. Does **sdx-time-gate** stay standalone or fold into sdx-shield? (Lean: keep standalone —
   it's the "I just want the cheap thing" entry point.)
3. **sdx-table** as its own module, or is "DOM-source list + sort" enough? (Lean: defer;
   revisit after Phase 2.)
4. Does **analytics** stay a module or remain a `trackEvent` shim inside attribution?
5. Date-picker **i18n/locale** scope for 1.0.
6. Icon sprite hosting docs — keep the Supabase-storage instructions or document
   "any static host" generically? (Lean: generic, with Supabase as the worked example.)
