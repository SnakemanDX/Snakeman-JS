# Changelog

All notable changes to Snakeman-UX. Format follows [Keep a Changelog](https://keepachangelog.com);
versioning follows [SemVer](https://semver.org) (pre-1.0: minor bumps may include breaking changes,
though the alias layer means there have been none yet).

## [Unreleased]

### Changed
- **Renamed to Snakeman-JS** (2026-10-30): the library is a JavaScript library, not a UX tool, and the Snakeman-UX name now belongs to the design workbench and browser inspector. Package `snakeman-js`, dist `snakeman-js.iife.min.js` and `snakeman-js.esm.js`, log prefix `[snakeman-js]`. The `SDX` global, `data-sdx-*` attributes, and module file names are unchanged.

## [0.7.0] — 2026-08-26

### Added — the supa lane is complete (Phase 5)
- **supa-realtime** — `data-supa-realtime` subscribes an engine list to Postgres
  changes (`-filter`, `-debounce` options); cancelable `supa-realtime:change`
  event, debounced list reload, auto-unsubscribe on element removal.
- **supa-edit** — inline click/dblclick-to-edit on `data-supa-edit` fields;
  Enter/blur saves via table update or `PATCH endpoint/<id>`; Esc cancels;
  cancelable `supa-edit:commit` for custom backends; revert + error class on failure.
- **supa-upload** — Supabase Storage or multipart-endpoint uploads with
  `{name}/{ext}/{ts}/{rand}/{user.id}` path templating, accept/max-size
  validation, `[data-supa-upload-result]` preview and `[data-supa-fills]`
  autofill; composes with sdx-dropzone.
- **supa-count** — live table counts (head+exact, `data-supa-where` filters,
  RLS-scoped) or edge-endpoint counts; Intl grouping;
  `data-supa-count-realtime` keeps them fresh; pairs with sdx-countup.
- **supa-favorites-sync** — the sdx→supa bridge: local favorites union-merge
  with the signed-in user's server set, then diff-sync on every change.
- `examples/supa-lane.html` — 13-assertion self-test against a scripted
  supabase-js mock.

### Fixed
- `eachNew`'s coexistence guard was value-blind: the component lane's own
  `data-mtek-init="sdx"` stamps blocked sibling sdx modules from wiring the
  same element (e.g. supa-upload on an sdx-dropzone). The guard now only
  defers to stamps from the real global-behaviors.js.

## [0.6.0] — 2026-07-19

The unification release: four codebases (home supa-bind, the work-repo
snakeman-ux TS engine, M-Tek's global-behaviors.js, and the root filter.js
lineage) merged into one attribute-driven library. See SCOPE.md for the full
per-phase record.

### Added
- **Phase 1 — one core:** registry with selector-scoped auto-reinit, hook
  pipeline, url-sync, typed state, attribute alias layer
  (`data-sdx-*` canonical, `data-supa-*`/bare aliases), per-module init
  sentinels; merged attribution module (form injection + first/last-touch);
  ports of icon, mask, select-placeholder, tabs, hscroll.
- **Phase 2 — list engine:** five sources (dom / edge / supabase-table /
  webflow / json) behind one adapter contract; filter with facet counts and
  zero-result handling; type-aware sort; pages/load-more/infinite pagination;
  URL-synced state; `sdx-load` (Webflow 100-item breaker); `sdx-export` (CSV
  of the filtered view). 16-assertion filter-surface self-test.
- **Phase 3 — component lane:** 16 components ported from global-behaviors.js
  (modal, toast, copy, popover, cmdk, drawer, accordion, tabs, carousel,
  range, combobox, stepper, otp, dropzone, date-picker, hscroll upgrades)
  with two-way coexistence guards; `sdx-components` meta-bundle.
- **Phase 4 — flagships:** form wizard with draft persistence, conditional
  visibility, prefill, form extras; modal trigger engine (exit / scroll /
  delay + frequency caps); cmdk site indexing; hotkeys; favorites; swap
  (URL/attribution personalization); A/B lite; video facades; inview;
  lightbox; anchor offset; scrollspy; header; progress; time; countdown;
  countup; share; external links; current-nav; accordion deep-link + search.

### Fixed (latent bugs inherited from the merged codebases)
- Pagination notify loop that hung any client-mode list with pagination attached.
- Client-side sort computed order but never reordered the DOM.
- Sort-reorder of only the visible page progressively shuffled collections.
- Case-sensitive filter restore left checkboxes unchecked on URL deep links.
- `apiGet`/`apiPost` double-prefixed absolute URLs.
- global-behaviors.js boot crash (deferred scripts run at readyState
  "interactive") that had silently prevented `window.MTek` from ever installing.
- Modal Escape fallback missed `dialog[open]` during the two-frame class lag.
- Work-repo mask preset selector never fired for `data-mask-preset`-only inputs.
