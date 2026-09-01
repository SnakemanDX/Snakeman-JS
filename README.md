# Snakeman-UX (SDX)

Declarative Supabase + Webflow attribute layer. Finsweet-shape API, but with the backend you actually own.

> **Unification status (July 2026):** this repo is the merge target for the
> Snakeman-UX unification — see [SCOPE.md](SCOPE.md). Phase 1 is done: the
> canonical global is now `window.SDX` (`window.SupaBind` stays as an alias of
> the same object), frontend-only modules answer to `data-sdx-*` with all
> legacy spellings aliased, and the work repo's icon / mask / tabs / hscroll /
> select-placeholder modules plus its TS list-engine core (pipeline, url-sync,
> state) are ported in.

```html
<!-- marketing page: drop a script in <head>, use attributes -->
<script src="https://your-cdn/snakeman-ux.iife.min.js" defer></script>

<form data-supa-form data-supa-endpoint="contact">
  <input name="email" type="email" required>
  <span data-error-for="email"></span>
  <button>Subscribe</button>
</form>

<div data-supa-auth="signed-in">Welcome back, <span data-supa-text="user.email"></span></div>
<div data-supa-auth="signed-out"><a href="/login">Sign in</a></div>
```

```js
// admin page: import what you need
import { apiGet, supaList, toast } from 'supa-bind';

const blogs = await apiGet('/blogs/list');
```

Same code under both skins. Pick the flavor that fits the page.

---

## Why this exists

Finsweet Attributes is the gold standard for Webflow add-ons, but it can't do data-binding because it doesn't own a backend. supa-bind does, because you do — Supabase edge functions, role-based auth, storage, optionally bidirectional Webflow CMS sync.

The pitch:

- **Attribute-driven for marketing pages** — drop `data-supa-list` on a container, point it at an endpoint, get a bound list. No per-page scripts.
- **Auto-init for CMS content** — `MutationObserver` re-wires anything Webflow injects after page load.
- **Module exports for admin pages** — `import { apiGet, supaForm }` for the pages where you actually write JS.
- **Two outputs, one source** — `dist/snakeman-ux.iife.min.js` (sitewide) and `dist/snakeman-ux.esm.js` (named imports) build from the same modules.
- **Idempotent init** — every module uses a `data-supa-init` sentinel so the MutationObserver re-run is free.

---

## Install (development)

```bash
cd Snakeman-UX
npm install
npm run build       # one-shot
npm run dev         # watch mode
```

Outputs land in `dist/`. Three bundle families come out of one source tree:

| Output | Format | When to use |
|---|---|---|
| `dist/snakeman-ux.iife.min.js` | sitewide IIFE | One `<script>` in `<head>`, every module available via `data-*` attributes. The umbrella bundle the Snakeman-UX one-URL distribution embeds. |
| `dist/snakeman-ux.esm.js` | named exports | `import { apiGet, initShield } from 'supa-bind'` — for admin pages where you author JS directly. No auto-boot. |
| `dist/modules/supa-<name>.iife.min.js` | per-module IIFE | Drop one feature on a page that doesn't need the rest. Same `window.SupaBind.*` API as the all-in-one, just smaller. |

### Per-module standalones

Each shipped module also builds as its own IIFE so you can take only what you need:

| Module | Standalone path | Approx use case |
|---|---|---|
| `supa-shield`     | `dist/modules/supa-shield.iife.min.js`     | "Stop spam on my Webflow form" — drop in, add `data-sdx-shield` |
| `sdx-attribution` | `dist/modules/sdx-attribution.iife.min.js` | UTM + click ID capture + hidden-field injection into native Webflow forms |
| `supa-validate`   | `dist/modules/supa-validate.iife.min.js`   | Accessible HTML5 validation, no React/Vue |
| `supa-auth`       | `dist/modules/supa-auth.iife.min.js`       | Show/hide elements by signed-in state and role |
| `supa-time-gate`  | `dist/modules/supa-time-gate.iife.min.js`  | Tiny honeypot + time-gate companion |
| `supa-list`       | `dist/modules/supa-list.iife.min.js`       | Declarative list rendering from edge / Supabase / Webflow |
| `supa-form`       | `dist/modules/supa-form.iife.min.js`       | Form submission with type coercion and three sources |
| `sdx-icon`        | `dist/modules/sdx-icon.iife.min.js`        | Sprite-based SVG icons via `data-icon` |
| `sdx-mask`        | `dist/modules/sdx-mask.iife.min.js`        | IMask input masks + presets via `data-mask` |
| `sdx-tabs`        | `dist/modules/sdx-tabs.iife.min.js`        | Linkable tabs with URL sync |
| `sdx-hscroll`     | `dist/modules/sdx-hscroll.iife.min.js`     | Momentum horizontal scroll |
| `sdx-select-placeholder` | `dist/modules/sdx-select-placeholder.iife.min.js` | Hide the placeholder option in selects |

All standalones share the same `window.SDX` namespace (`window.SupaBind` aliases the same object), so loading multiple standalones on one page composes correctly without conflicting. The all-in-one bundle is essentially the same as loading every standalone, in one HTTP request.

In Webflow: **Project Settings → Custom Code → Head**

```html
<script>
  window.__CFG = {
    supabaseUrl: 'https://YOUR-PROJECT.supabase.co',
    supabaseAnonKey: 'eyJ…',
    apiBase: 'https://YOUR-PROJECT.supabase.co/functions/v1',
    debug: false
  };
</script>
<script src="https://your-cdn/snakeman-ux.iife.min.js" defer></script>
```

---

## Module catalog

Frontend-lane modules take `data-sdx-*` (canonical) — the `data-supa-*` and bare
spellings shown in older markup keep working as aliases. Init sentinels are
per-module (`data-sdx-init-<name>`), so one element can host several modules —
e.g. a form with validate + time-gate + shield stacked.

| Attribute / export | Status | What it does |
|---|---|---|
| `data-sdx-validate` (alias `data-supa-validate`) / `initValidate` | ✅ shipped | Wraps the browser's Constraint Validation API with accessible error rendering, focus-on-first-invalid, optional live-validate, async custom validators |
| `data-supa-auth` + `data-supa-role` / `initAuthGate` | ✅ shipped | Show/hide elements by signed-in state and role membership |
| `data-sdx-time-gate` (alias `data-supa-time-gate`) / `initTimeGate` | ✅ shipped | Cheap bot protection: form must be on screen for ≥N ms before submit, optional honeypot field |
| `data-supa-shield` / `initShield` | ✅ shipped | Three-layer form bot defense: honeypot (auto-injected) + time gate + behavioral fingerprinting (mouse/keys/touch/scroll/focus/paste/typed-chars) + optional server preflight with HMAC-signed token. Composes with supa-form (form gates on `supa-shield:passed`) and supa-validate (runs after validity check). Optional `fail-mode="fake-success"` shows Webflow-style success state to bots so they don't iterate to evade. **Reference preflight edge function included:** [`edge-functions/preflight/`](edge-functions/preflight/) ships a deployable Supabase Edge Function (Deno) with content scoring, phone/email/zip validation, behavioral signal scoring, attribution as a soft signal, and HMAC-signed tokens. See its [README](edge-functions/preflight/README.md) for deploy instructions. |
| `SDX.attribution.get()` / `initAttribution` | ✅ shipped (merged) | Marketing attribution — the reconciled home+work module. UTM params + click IDs (gclid, fbclid, msclkid, ttclid, li_fat_id) captured on every page load; first-touch (captured once, with `first_referrer` + `first_utm_*`) + last-touch model; 90-day cookie (`_sdx_attr`, legacy cookies migrated) + sessionStorage fallback. **Injects flat hidden fields into native Webflow forms by default** (`__CFG.attribution.injectForms`) so attribution travels through Webflow's own form handler with zero backend. Auto-included in `supa-shield` preflight payloads and `supa-form` submissions when opted in. |
| `data-icon` (alias `data-sdx-icon`) / `initIcon` | ✅ shipped (ported) | Sprite-based SVG icons. Sprite URL from `__CFG.iconsSpriteUrl` or `data-icons-sprite-url` on `<body>`; per-icon size/title/color/stroke attributes; CMS-injected icons re-render via the shared MutationObserver. **A 40-icon starter sprite + the 39 source SVGs + `icon-converter.html` ship in `assets/`** |
| `data-mask` + `data-mask-preset` (alias `data-sdx-mask*`, `data-supa-mask*`) / `initMask` | ✅ shipped (ported) | IMask patterns + presets (phone-us, phone-us-optional-int, phone-int, date, time, zip, zip-extended, ssn, credit-card). Lazy-loads IMask from CDN if absent. Port fixed the work-repo bug where a preset without a pattern attr never fired |
| `data-hide-placeholder` (alias `data-sdx-hide-placeholder`) / `initSelectPlaceholder` | ✅ shipped (ported) | First empty-value `<option>` shows closed but is hidden in the open dropdown |
| `data-supa-list` / `data-sdx-list` / `initList` + `reloadList` | ✅ shipped (Phase 2 engine) | Declarative list engine on a hook pipeline (filter → sort → paginate → render) with **five sources**: `dom` (items already in the page — plain Webflow CMS lists, zero backend), `edge`, `supabase-table`, `webflow` (proxied, auto-flattened `fieldData`), and `json` (any static URL). Template cloning + full binding vocab (`text`/`attr`/`class`/`format`/`format-fn`), state slots, lifecycle events (`supa-list:loading\|transform\|loaded\|error\|render`), URL-synced filter/sort/page state, client & server modes, programmatic reload |
| `data-supa-form` / `initForm` | ✅ shipped | Form submission against the same three sources as supa-list (edge / supabase-table / webflow). Method-aware (POST / PATCH on edit), double-submit guard, loading button label swap, automatic field type coercion (checkbox→bool, multi-select→array, number→number, JSON/CSV/date overrides), composes with supa-validate + supa-time-gate, custom collector hook for compound payloads (Quill content, FilePond serverIds), success/error actions (`hide:`/`show:`/`redirect:`/`reload-list:`), Webflow source auto-wraps fields in `fieldData` shape |
| `data-tabs-sync` (alias `data-sdx-tabs-sync`, `data-supa-tabs-sync`) / `initTabs` | ✅ shipped (ported) | Linkable tabs: active tab synced to a URL query param (`?product=pricing`), deep-linkable on load. The M-Tek `data-tabs`/`data-tab-target` dialect merges in Phase 3 |
| `data-hscroll` (alias `data-sdx-hscroll`, `data-supa-hscroll`) / `initHscroll` | ✅ shipped (ported) | Momentum horizontal scroll — wheel remap, optional touch drag, arrow/Home/End keys, reduced-motion aware. Canonical fork; skips elements a live `global-behaviors.js` already wired |
| filter (inside the list engine) | ✅ shipped | Checkboxes/buttons/selects via `data-filter-*` parts, search (`data-search-input`), tags, select-all, clear buttons, URL state — plus **facet counts** (`data-filter-count` gets live per-option match counts) and zero-result handling (`data-filter-zero="disable\|hide"`) |
| sort (inside the list engine) | ✅ shipped | `data-sort-trigger` buttons or `select[data-sort-select]` with `field.direction` values; type-aware (number/date/text) comparison; DOM actually reorders |
| pagination (inside the list engine) | ✅ shipped | `data-supa-pagination` container, modes `pages` / `load-more` / `infinite`; page-number templates with ellipsis; client slicing or server re-fetch |
| `data-sdx-load` / `initLoad` | ✅ shipped ⭐ | **Breaks Webflow's 100-item render limit**: follows the native pagination's next links in the background, merges every page's items into the live list, hands the full set to the engine — filter/search/sort then operate on everything |
| `data-sdx-export` / `initExport` | ✅ shipped | CSV download of a list — current filtered view by default, `="all"` for everything; works on fetch sources and zero-backend DOM lists alike |
| `data-modal-open/-close` / `initModal` | ✅ shipped (Phase 3) | Native `<dialog>` modal: focus trap + restore, backdrop close, animated Escape. `SDX.openModal/closeModal` |
| `data-toast` / `initToast` | ✅ shipped (Phase 3) | Toast stack (variants, positions, durations) + animated alert/banner dismissal. `SDX.toast(...)` — supa-form's success/error toasts route here |
| `data-copy` / `initCopy` | ✅ shipped (Phase 3) | Copy-to-clipboard with feedback swap + legacy fallback |
| `data-popover-trigger` / `initPopover` | ✅ shipped (Phase 3) | Popover/dropdown with viewport-aware placement flipping, outside-click close |
| `data-cmdk` / `initCmdk` | ✅ shipped (Phase 3) | ⌘K command palette: fuzzy filter, groups, keyboard nav, focus trap. `SDX.openCmdk/closeCmdk` |
| `data-drawer-toggle` / `initDrawer` | ✅ shipped (Phase 3) | Nav drawer with ARIA + Escape close |
| `data-accordion` / `initAccordion` | ✅ shipped (Phase 3) | Native `<details>` accordion: single/multiple mode, ARIA region wiring |
| `data-tabs` + `data-tabs-sync` / `initTabs` | ✅ shipped (Phase 3, 3-way merge) | Both tab dialects: M-Tek ([data-tab-target], roles, autoplay w/ progress) and work-repo ([data-tab-id]); URL-synced |
| `data-carousel` / `initCarousel` | ✅ shipped (Phase 3) | Scroll-snap carousel: prev/next, dots w/ progress, autoplay, loop, responsive slides-per-view |
| `.range` / `initRange` | ✅ shipped (Phase 3) | Range slider: progress fill, live output, optional floating bubble |
| `data-combobox` / `initCombobox` | ✅ shipped (Phase 3) | ARIA combobox/autocomplete: filter, keyboard nav, empty state |
| `.number-input` / `initStepper` | ✅ shipped (Phase 3) | Number stepper: min/max/step, precision rounding, bound-disabled buttons |
| `data-otp` / `initOtp` | ✅ shipped (Phase 3) | OTP/PIN input: auto-advance, paste splitting, `otp:complete` event |
| `.dropzone` / `initDropzone` | ✅ shipped (Phase 3) | File dropzone: drag-over styling, drop → wrapped file input + change event |
| `data-date-picker` / `initDatePicker` | ✅ shipped (Phase 3) | Calendar date picker: single/range, min/max, week start, formats, full keyboard grid nav, `date:change`. `SDX.openDatePicker` |

| `data-sdx-form-steps` / `initFormSteps` | ✅ shipped (Phase 4) ⭐ | Multi-step wizard: per-step validation, progress, `?step=N`, **draft persistence** — half-filled forms survive refresh (localStorage, TTL, cleared on submit) |
| `data-sdx-show-when` / `initShowWhen` | ✅ shipped (Phase 4) | Conditional visibility from form values (`plan:pro`, `plan:pro\|team`, `!plan:free`); hidden blocks' fields auto-disable |
| `data-sdx-prefill` / `initPrefill` | ✅ shipped (Phase 4) | Fill empty inputs from URL params, captured attribution, or referrer |
| `data-sdx-count` `-autogrow` `-confirm` / `initFormExtras` | ✅ shipped (Phase 4) | Char counter w/ soft limit, auto-grow textareas, confirm-before-submit |
| `data-sdx-modal-trigger` (in sdx-modal) | ✅ shipped (Phase 4) ⭐ | Auto-open popups: `exit`, `scroll:60`, `delay:20s` + `data-sdx-modal-frequency="7d\|once\|session"` capping |
| `data-sdx-cmdk-index` (in sdx-cmdk) | ✅ shipped (Phase 4) ⭐ | Palette auto-indexes nav links, page headings, and CMS list items — ⌘K search over the whole site |
| `data-sdx-hotkey` / `initHotkey` | ✅ shipped (Phase 4) | Keyboard chords click elements (`mod+k`, `ctrl+shift+d`); typing-safe |
| `data-sdx-favorite` / `initFavorites` | ✅ shipped (Phase 4) ⭐ | localStorage wishlist: toggles, counts, saved-items views, `SDX.favorites` API |
| `data-sdx-swap` / `initSwap` | ✅ shipped (Phase 4) ⭐ | URL-param/attribution text personalization with value→copy maps — the ad's keyword lands in the headline, and keeps landing for 90 days |
| `data-sdx-ab` / `initAb` | ✅ shipped (Phase 4) | A/B lite: persisted assignment, body classes, `?ab-test=` QA override, conversion events w/ attribution + dataLayer |
| `data-sdx-video` / `initVideo` | ✅ shipped (Phase 4) ⭐ | YouTube/Vimeo click-to-load facades — the "Lighthouse +20" module |
| `data-sdx-inview` / `initInview` | ✅ shipped (Phase 4) | Scroll reveals + stagger; reduced-motion safe |
| `data-sdx-lightbox` / `initLightbox` | ✅ shipped (Phase 4) | Native-dialog image lightbox with groups + keyboard, zero CSS deps |
| `data-sdx-anchor-offset` / `initAnchor` | ✅ shipped (Phase 4) | Smooth anchors that respect sticky headers (`auto:.nav` measures live) |
| `data-sdx-scrollspy` / `initScrollspy` | ✅ shipped (Phase 4) | Section-aware nav highlighting |
| `data-sdx-header` / `initHeader` | ✅ shipped (Phase 4) | Hide-on-scroll-down / shrink headers |
| `data-sdx-progress` / `initProgress` | ✅ shipped (Phase 4) | Reading-progress bar (page or element) |
| `data-sdx-time` / `initTime` | ✅ shipped (Phase 4) | "2 weeks ago" + locale date presets on any element |
| `data-sdx-countdown` / `initCountdown` | ✅ shipped (Phase 4) | Slot-based or text countdowns, end events |
| `data-sdx-countup` / `initCountup` | ✅ shipped (Phase 4) | Stats count up on scroll-in ($/%,separators preserved) |
| `data-sdx-share` / `initShare` | ✅ shipped (Phase 4) | Native share sheet with copy-link fallback |
| `data-sdx-external` / `initExternalLinks` | ✅ shipped (Phase 4) | Outbound links → `_blank` + `noopener noreferrer` |
| `data-sdx-current-nav` / `initCurrentNav` | ✅ shipped (Phase 4) | Correct current-page marking (fixes `.w--current` on collection pages), partial parent mode |

> **Component lane note:** these pair with M-Tek CSS class contracts (`.modal`,
> `.toast`, `.cmdk`, …) and were ported from `global-behaviors.js`, which remains a
> standalone file at the M-Tek root. Every component module **stands down** when the
> real global-behaviors.js owns the page, so loading both is safe (load
> global-behaviors first). `dist/modules/sdx-components.iife.min.js` bundles the
> whole lane — the generated equivalent of global-behaviors.js. When the bundle owns
> the page it also aliases `window.MTek`, so existing `MTek.toast()`-style page code
> keeps working after a script swap. |
| `data-supa-realtime` / `initRealtime` | ✅ shipped (Phase 5) | Live lists: Postgres-changes subscription reloads the engine list (debounced); cancelable `supa-realtime:change` for surgical updates; auto-unsubscribes on element removal; RLS applies |
| `data-supa-edit` / `initEdit` | ✅ shipped (Phase 5) | Inline click/dblclick-to-edit on bound fields; Enter/blur saves via table update or `PATCH endpoint/<id>`; Esc cancels; cancelable commit event for custom backends |
| `data-supa-upload` / `initUpload` | ✅ shipped (Phase 5) | Storage-bucket or multipart-endpoint uploads with `{user.id}/{ts}/{ext}` path templating, accept/max-size validation, result preview + `[data-supa-fills]` autofill; composes with sdx-dropzone |
| `data-supa-count` / `initCount` | ✅ shipped (Phase 5) | Live "1,284 members" counters from a table (RLS-scoped, `data-supa-where` filters) or edge endpoint; `data-supa-count-realtime` keeps them fresh; pairs with sdx-countup |
| `data-supa-favorites-sync` / `initFavoritesSync` | ✅ shipped (Phase 5) ⭐ | The sdx→supa bridge: local favorites merge with the signed-in user's server set (union), then stay synced on every change |

The ported list-engine core (hook pipeline, typed emitter/refs, URL-state
read/write) lives under `src/core/` and is exported from the ESM flavor
(`Pipeline`, `Emitter`, `ref`, `readUrlState`, `writeUrlState`, …) — the Phase 2
filter/sort/paginate modules and the DOM data source build on it. See
[SCOPE.md](SCOPE.md) §7 for the full build order.

---

## supa-list: one engine, five sources

The headline module — now the merged Phase 2 engine (hook pipeline + filter/sort/
pagination/URL sync). Bind the same template to data from any source; the markup
doesn't change, only the source attribute does. Two sources need no backend at all:

```html
<!-- 0. DOM — a plain Webflow CMS list. No fetch, no config: the engine picks up
     the rendered .w-dyn-item elements and filter/search/sort/paginate just work.
     Add data-sdx-load="all" to pull ALL pagination pages past Webflow's 100-item
     render limit before the engine takes over. -->
<div data-sdx-list data-sdx-load="all">
  <div class="w-dyn-items"> … .w-dyn-item elements … </div>
</div>

<!-- 0b. Static JSON — any URL that returns an array (or {rows|data|items}) -->
<div data-sdx-list data-sdx-source="json" data-sdx-url="/assets/team.json">
  <article data-supa-template><h3 data-supa-text="name"></h3></article>
</div>
```

See `examples/list-engine.html` for the full zero-backend demo (facet counts,
zero-result disabling, CSV export, URL deep-linking). The three backend sources:

```html
<!-- 1. Edge function (your Supabase backend) -->
<div data-supa-list data-supa-source="edge"
     data-supa-endpoint="dealers" data-supa-limit="20">
  <article data-supa-template>
    <h3 data-supa-text="name"></h3>
  </article>
</div>

<!-- 2. Direct Supabase table (window.supa client) -->
<div data-supa-list data-supa-source="supabase-table"
     data-supa-table="products" data-supa-order="price.desc">
  <article data-supa-template>
    <h3 data-supa-text="name"></h3>
    <span data-supa-text="price_cents" data-supa-format-fn="price"></span>
  </article>
</div>

<!-- 3. Webflow CMS (via your proxy edge function) -->
<div data-supa-list data-supa-source="webflow"
     data-supa-collection="6700000000abc123" data-supa-limit="6">
  <article data-supa-template data-supa-class="is-draft:isDraft">
    <h3 data-supa-text="name"></h3>
    <time data-supa-text="lastUpdated" data-supa-format="date:mm.dd.yy"></time>
  </article>
</div>
```

Notes on each source:

- **`edge`** — calls `apiBase + endpoint`. Forwards `limit`, `order`, `where` as query params (GET) or body (POST via `data-supa-method="POST"`).
- **`supabase-table`** — uses `window.supa.from(table).select().eq().order().limit()`. Parses `data-supa-where="col:val,col2:val2"` into chained `.eq()` calls.
- **`webflow`** — calls a proxy endpoint (default `webflow/cms`, override per-element with `data-supa-webflow-proxy` or globally with `__CFG.webflowProxyEndpoint`). The proxy is one of your edge functions that adds the Webflow API token server-side. supa-list flattens Webflow's `{ items: [{ id, fieldData: {…}, isDraft }] }` response shape so `data-supa-text="title"` works the same way it does for the other sources. Top-level Webflow fields (`id`, `isDraft`, `isArchived`, `createdOn`, `lastUpdated`) are merged with `fieldData` so they're addressable too.

If `data-supa-source` is omitted, the source is inferred from which other attribute is present:

| Has attribute | Inferred source |
|---|---|
| `data-supa-collection` | `webflow` |
| `data-supa-endpoint`   | `edge` |
| `data-supa-table`      | `supabase-table` |

### Bindings

- `data-supa-text="field"` — sets `textContent`. Supports nested fields via dot-paths (`user.profile.name`).
- `data-supa-attr="href:url,src:image_url"` — multiple attribute bindings, comma-separated.
- `data-supa-class="is-featured:isPlatinum,is-draft:!isPublished"` — toggles classes from boolean fields. Prefix with `!` to invert.
- `data-supa-format="date:mm.dd.yy"` — built-in formatters (`date`, `currency`, `number`).
- `data-supa-format-fn="<name>"` — custom formatter looked up at `window.SupaBind.formatters[name]` and called with `(value, row)`.

### State slots

Add any of these inside the list element to render automatically:

```html
<div data-supa-list ...>
  <article data-supa-template>...</article>
  <div data-supa-loading hidden>Loading…</div>
  <div data-supa-empty   hidden>No results.</div>
  <div data-supa-error   hidden>Couldn't load. Retry?</div>
</div>
```

The list element itself gets `data-supa-state="idle|loading|loaded|empty|error"` so you can style it directly.

### Lifecycle events

```js
document.addEventListener('supa-list:loaded', (e) => {
  console.log(e.detail.source, e.detail.count, e.detail.rows);
});
```

The full event sequence per render cycle:

| Event | When | `e.detail` |
|---|---|---|
| `supa-list:loading`   | Before fetch                                | `{ source, el }` |
| `supa-list:transform` | After fetch, **before render** — mutable    | `{ source, el, rows }` |
| `supa-list:loaded`    | After render (or after empty)               | `{ source, el, rows, count }` |
| `supa-list:error`     | Fetch threw                                 | `{ source, el, error }` |

All four bubble. Other modules (filter, sort, paginate) listen for these instead of polling for items to appear.

### Transforming rows before render

`supa-list:transform` fires after the data has been fetched but before the template renders. Mutate or replace `e.detail.rows` to enrich the rows with computed fields, derive class names from data, build `mailto:` / `tel:` href strings, format display strings — anything that's cleaner to compute on the client than to encode as a server-side view or formatter chain.

```html
<div id="dealer-grid" data-supa-list data-supa-source="edge"
     data-supa-endpoint="dealers">
  <article data-supa-template>
    <span data-supa-attr="class:region_class"
          data-supa-text="region_code"></span>
    <h3 data-supa-text="name"></h3>
    <a data-supa-attr="href:mailto_link" data-supa-text="email"></a>
    <a data-supa-attr="href:tel_link"    data-supa-text="phone"></a>
    <span data-supa-text="initial"></span>
  </article>
</div>

<script>
  const list = document.getElementById('dealer-grid');

  list.addEventListener('supa-list:transform', (e) => {
    e.detail.rows = e.detail.rows.map(row => ({
      ...row,
      region_class: `badge badge-${row.region_code || 'unknown'}`,
      mailto_link:  row.email ? `mailto:${row.email}` : '#',
      tel_link:     row.phone ? `tel:${row.phone.replace(/[^\d+]/g, '')}` : '#',
      initial:      (row.dealer_rep || 'R').charAt(0),
    }));
  });
</script>
```

Two ways to write the handler — both work:

```js
// 1. Replace the array (functional, recommended for large transforms)
list.addEventListener('supa-list:transform', (e) => {
  e.detail.rows = e.detail.rows.map(row => ({ ...row, foo: derive(row) }));
});

// 2. Mutate rows in place (cheaper, fine for small additions)
list.addEventListener('supa-list:transform', (e) => {
  e.detail.rows.forEach(row => { row.foo = derive(row); });
});
```

The transform also runs for empty result sets — your handler can inject placeholder rows or log the empty state without re-listening on `supa-list:loaded`.

**Why this exists:** server-side views can compute these fields too, and you can layer custom formatters via `data-supa-format-fn`, but transform is the right tool when:
- The same row needs *several* derived fields (formatters can only return one value)
- The derived field depends on multiple source columns (e.g. a `class` that combines `region_code` and `tier`)
- You want the binding markup to stay semantic (`data-supa-text="initial"` reads cleaner than `data-supa-format-fn="extractFirstChar"`)
- The data is read-only and the derivation is presentation-only — no reason to push it to the database

### Programmatic reload

```js
import { reloadList } from 'supa-bind';
reloadList(document.querySelector('#dealer-list'));

// Or via the IIFE global:
SupaBind.list.reload(document.querySelector('#dealer-list'));
```

---

## Seeing it live

The `examples/` folder has isolated, mocked demos for each module:

| Example | Shows |
|---|---|
| `examples/list.html`       | supa-list from all three sources side-by-side |
| `examples/form.html`       | supa-form with type coercion and validation |
| `examples/shield.html`     | supa-shield honeypot + time-gate + preflight flow |
| `examples/auth-gate.html`  | supa-auth visibility and role gating |
| `examples/validation.html` | supa-validate constraint API |
| `examples/time-gate.html`  | standalone time-gate component |
| `examples/phase1.html`     | Phase 1 unification smoke test — icon, mask (+legacy alias), select-placeholder, tabs URL sync, hscroll, stacked validate+time-gate, merged attribution with form injection |
| `examples/list-engine.html` | Phase 2 engine — zero-backend Webflow-style list: sdx-load merges fake pagination pages (8→20 items), then filter + facet counts + search + sort + pagination + CSV export, plus a json-source list with transform/format-fn/slots |
| `examples/components.html` | Phase 3 component lane self-test on real M-Tek CSS — drives all 14 components programmatically (27 assertions) and reflects results into the page |
| `examples/flagships.html` | Phase 4 self-test — wizard + drafts, show-when, prefill, swap/AB (via URL params), favorites, video facade, lightbox, cmdk indexing, hotkeys, scroll cluster, time cluster (39 assertions) |
| `examples/supa-lane.html` | Phase 5 self-test against a scripted supabase-js mock — realtime reload, live counts, inline edit commits, upload path templating + rejection, favorites account merge/sync (13 assertions) |

For a **composition** demo — supa-bind rendering into real marketing components
rather than minimal sample HTML — see the companion
[**M-Tek Framework**](../M-Tek%20Framework/) `data.html` page (sibling repo). It binds three sources
to M-Tek's card grid, striped table, and momentum-scroll carousel using nothing
but the `data-supa-*` attributes documented here. The whole page runs off
mocked in-browser fixtures, so no Supabase project is needed to view it.

---

## Architecture

Source is mixed JS + TS: new and ported code is TypeScript, shipped JS stays JS
until touched (esbuild bundles the mix natively).

```
src/
├── core/
│   ├── registry.js     — register(name, init, selectors) + initAll() + MutationObserver auto-rerun
│   ├── attrs.ts        — data-sdx-/data-supa-/bare alias resolution + per-module init sentinels (eachNew)
│   ├── config.js       — read window.__CFG, expose getApiBase / getSupabaseUrl / getDebug
│   ├── pipeline.ts     — hook chain: start → filter → sort → paginate → render (work-repo port)
│   ├── state.ts        — typed Emitter + reactive Ref (work-repo port)
│   ├── url-sync.ts     — URL state read/write, hash + query strategies (work-repo port)
│   ├── types.ts        — shared list-engine types (work-repo port)
│   ├── globals.d.ts    — ambient window typings (SDX, __CFG, IMask, supa)
│   ├── dom-ready.js    — onReady utility
│   ├── fetch.js        — apiGet / apiPost / apiPut / apiPatch / apiDelete with FormData support
│   ├── auth.js         — getAuthState() / signIn / signOut backed by window.supa
│   ├── logger.js       — debug-flag-aware logger (silent unless __CFG.debug)
│   └── errors.js       — ApiError, AuthError, ConfigError
├── modules/
│   ├── sdx-attribution.ts        ✅ merged home+work forks
│   ├── sdx-icon.ts               ✅ ported
│   ├── sdx-mask.ts               ✅ ported
│   ├── sdx-select-placeholder.ts ✅ ported
│   ├── sdx-tabs.ts               ✅ ported
│   ├── sdx-hscroll.ts            ✅ ported
│   ├── supa-validate.js          ✅ (sdx-aliased)
│   ├── supa-time-gate.js         ✅ (sdx-aliased)
│   ├── supa-shield.js            ✅ (sdx-aliased)
│   ├── supa-auth.js / supa-list.js / supa-form.js  ✅ backend lane
│   ├── _retired/                 — pre-merge files kept until the repo is under git
│   └── (filter / sort / paginate / realtime / edit / upload — Phase 2+ stubs)
├── utils/
│   ├── format.js       — formatDate, formatCurrency, formatNumber
│   └── debounce.js     — debounce, throttle
└── flavors/
    ├── iife.js         — entry for sitewide <script> (auto-boots, exposes window.SDX + window.SupaBind alias)
    ├── esm.js          — entry for per-page imports (named exports, no auto-boot)
    └── standalone/     — per-module IIFE entries (one per shipped module)

edge-functions/
└── preflight/          — reference Supabase Edge Function for supa-shield
    ├── index.ts
    └── README.md
```

---

## Adding a new module

```ts
// src/modules/sdx-thing.ts
import { register } from '../core/registry.js';
import { readAttr, attrSelectors, eachNew } from '../core/attrs.js';

const SELECTORS = attrSelectors('thing'); // [data-sdx-thing], [data-supa-thing]

export function initThing(root?: ParentNode): void {
  // eachNew skips elements this module already wired (data-sdx-init-thing)
  // and marks them after setup — re-runs on DOM mutations are free, and other
  // modules can wire the same element (per-module sentinels).
  eachNew(root, SELECTORS.join(','), 'thing', el => {
    const option = readAttr(el, 'thing'); // resolves data-sdx-thing, then data-supa-thing
    // wire up
  });
}

// Self-register so the IIFE flavor picks it up automatically
register('thing', initThing, SELECTORS);
```

Then add to `src/flavors/iife.js` (just `import '../modules/sdx-thing.js'`) and to `src/flavors/esm.js` (`export { initThing } from '../modules/sdx-thing.js'`). For a standalone build, drop a two-line entry in `src/flavors/standalone/` and list it in `esbuild.config.js`.

The selectors array drives the MutationObserver — only mutations adding nodes that match one of these selectors trigger a re-init pass. Adds are debounced to 150ms.

---

## Design principles

1. **Native first.** Use `<dialog>`, `<details>`, the Constraint Validation API, `MutationObserver`, `AbortController` — don't reimplement what the platform gives you.
2. **Idempotent init.** Every module guards via `data-supa-init` so re-running on mutations is free. No double-binding.
3. **Declarative config in HTML.** Tweakable values live on attributes, not JS constants. Designers can use the framework without touching the script.
4. **Two flavors, one source.** ESM for page-level authoring, IIFE for sitewide drop-in. Same modules under both.
5. **Backend-aware.** Unlike Finsweet, supa-bind knows about your Supabase functions and roles. It can fetch, authenticate, gate, and subscribe — not just filter what's already on the page.

---

## License

MIT.
