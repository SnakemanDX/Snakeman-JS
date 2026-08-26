// esbuild.config.js
// Three output families from one source tree:
//   dist/snakeman-ux.iife.min.js          — sitewide all-in-one IIFE
//   dist/snakeman-ux.esm.js               — named exports for per-page imports
//   dist/modules/<name>.iife.min.js     — standalone IIFE per module (the
//                                          expansion-pack flavor — drop one
//                                          script for one feature)
//
// Source is mixed JS + TS (SCOPE.md Phase 0 policy: new/ported code in TS,
// shipped JS stays JS until touched). esbuild bundles the mix natively and
// resolves the TS-style `./file.js` → `file.ts` import convention.
//
// Run:
//   npm run build       (one-shot)
//   npm run dev         (watch)

import esbuild from 'esbuild';

const watch = process.argv.includes('--watch');

const shared = {
  bundle: true,
  target: 'es2020',
  loader: { '.js': 'js', '.ts': 'ts' },
  logLevel: 'info',
};

// Per-module standalone IIFEs. `entry` is the file under src/flavors/standalone/,
// `out` is the dist filename — sdx- prefix for frontend-lane modules, supa- for
// the backend lane and for pre-rename modules whose documented CDN paths we keep.
const STANDALONE_MODULES = [
  // Frontend lane
  { entry: 'shield',             out: 'supa-shield' },
  { entry: 'attribution',        out: 'sdx-attribution' },
  { entry: 'validate',           out: 'supa-validate' },
  { entry: 'time-gate',          out: 'supa-time-gate' },
  { entry: 'icon',               out: 'sdx-icon' },
  { entry: 'mask',               out: 'sdx-mask' },
  { entry: 'tabs',               out: 'sdx-tabs' },
  { entry: 'hscroll',            out: 'sdx-hscroll' },
  { entry: 'select-placeholder', out: 'sdx-select-placeholder' },
  // Component lane (Phase 3 — global-behaviors.js ports)
  { entry: 'components',         out: 'sdx-components' }, // whole lane, one file
  { entry: 'modal',              out: 'sdx-modal' },
  { entry: 'toast',              out: 'sdx-toast' },
  { entry: 'copy',               out: 'sdx-copy' },
  { entry: 'popover',            out: 'sdx-popover' },
  { entry: 'cmdk',               out: 'sdx-cmdk' },
  { entry: 'drawer',             out: 'sdx-drawer' },
  { entry: 'accordion',          out: 'sdx-accordion' },
  { entry: 'carousel',           out: 'sdx-carousel' },
  { entry: 'range',              out: 'sdx-range' },
  { entry: 'combobox',           out: 'sdx-combobox' },
  { entry: 'stepper',            out: 'sdx-stepper' },
  { entry: 'otp',                out: 'sdx-otp' },
  { entry: 'dropzone',           out: 'sdx-dropzone' },
  { entry: 'date-picker',        out: 'sdx-date-picker' },
  // Flagships + QoL (Phase 4)
  { entry: 'form-steps',         out: 'sdx-form-steps' },
  { entry: 'show-when',          out: 'sdx-show-when' },
  { entry: 'prefill',            out: 'sdx-prefill' },
  { entry: 'form-extras',        out: 'sdx-form-extras' },
  { entry: 'hotkey',             out: 'sdx-hotkey' },
  { entry: 'favorites',          out: 'sdx-favorites' },
  { entry: 'swap',               out: 'sdx-swap' },
  { entry: 'ab',                 out: 'sdx-ab' },
  { entry: 'video',              out: 'sdx-video' },
  { entry: 'inview',             out: 'sdx-inview' },
  { entry: 'lightbox',           out: 'sdx-lightbox' },
  { entry: 'anchor',             out: 'sdx-anchor' },
  { entry: 'scrollspy',          out: 'sdx-scrollspy' },
  { entry: 'header',             out: 'sdx-header' },
  { entry: 'progress',           out: 'sdx-progress' },
  { entry: 'time',               out: 'sdx-time' },
  { entry: 'countdown',          out: 'sdx-countdown' },
  { entry: 'countup',            out: 'sdx-countup' },
  { entry: 'share',              out: 'sdx-share' },
  { entry: 'external-links',     out: 'sdx-external-links' },
  { entry: 'current-nav',        out: 'sdx-current-nav' },
  // Backend lane
  { entry: 'auth',               out: 'supa-auth' },
  { entry: 'list',               out: 'supa-list' },
  { entry: 'form',               out: 'supa-form' },
  { entry: 'realtime',           out: 'supa-realtime' },
  { entry: 'edit',               out: 'supa-edit' },
  { entry: 'upload',             out: 'supa-upload' },
  { entry: 'supa-count',         out: 'supa-count' },
  { entry: 'favorites-sync',     out: 'supa-favorites-sync' },
];

const builds = [
  // All-in-one IIFE
  // NOTE: no globalName — the entries assign window.SDX/window.SupaBind
  // themselves. globalName on an entry with no exports emits
  // `var SDX = (iife)()` which clobbers the global with undefined.
  {
    ...shared,
    entryPoints: ['src/flavors/iife.js'],
    outfile: 'dist/snakeman-ux.iife.min.js',
    format: 'iife',
    minify: true,
    sourcemap: true,
  },
  // ESM
  {
    ...shared,
    entryPoints: ['src/flavors/esm.js'],
    outfile: 'dist/snakeman-ux.esm.js',
    format: 'esm',
  },
  // Standalone IIFE per module
  ...STANDALONE_MODULES.map(({ entry, out }) => ({
    ...shared,
    entryPoints: [`src/flavors/standalone/${entry}.js`],
    outfile: `dist/modules/${out}.iife.min.js`,
    format: 'iife',
    minify: true,
    sourcemap: true,
  })),
];

if (watch) {
  const ctxs = await Promise.all(builds.map(b => esbuild.context(b)));
  await Promise.all(ctxs.map(c => c.watch()));
  console.log(`[snakeman-ux] watching ${builds.length} bundles…`);
} else {
  await Promise.all(builds.map(b => esbuild.build(b)));
  console.log(`[snakeman-ux] built ${builds.length} bundles`);
}
