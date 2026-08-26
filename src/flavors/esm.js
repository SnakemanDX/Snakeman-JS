// flavors/esm.js
// Named-exports entry for per-page imports (admin panels, custom code blocks).
//
// Output: dist/supa-bind.esm.js
//
// USAGE
//   import { apiGet, apiPost, getAuthState, initValidate } from 'supa-bind';
//
// This flavor does NOT auto-boot. Call helpers directly, or import individual
// init functions and run them on the page sections you control.

// Core utilities
export { onReady } from '../core/dom-ready.js';
export { apiGet, apiPost, apiPut, apiPatch, apiDelete } from '../core/fetch.js';
export { getAuthState, onAuthChange, signIn, signOut } from '../core/auth.js';
export {
  getApiBase,
  getSupabaseUrl,
  getSupabaseAnonKey,
  getDebug,
  checkConfig,
} from '../core/config.js';
export { logger } from '../core/logger.js';
export {
  SupaBindError,
  ApiError,
  AuthError,
  ConfigError,
  ValidationError,
} from '../core/errors.js';

// Registry (for advanced use — add custom modules at runtime)
export {
  register,
  initAll,
  startAutoReinit,
  stopAutoReinit,
  getRegisteredModules,
} from '../core/registry.js';

// Attribute alias helpers (data-sdx-* / data-supa-* / bare resolution)
export { readAttr, hasAttr, attrSelectors, eachNew } from '../core/attrs.js';

// List-engine primitives (ported from the work repo — full engine lands in Phase 2)
export { Pipeline } from '../core/pipeline.js';
export { Emitter, Ref, ref } from '../core/state.js';
export {
  slugify,
  deslugify,
  defaultUrlSyncConfig,
  readUrlState,
  writeUrlState,
} from '../core/url-sync.js';

// Modules (init functions + types where applicable)
export { initValidate } from '../modules/supa-validate.js';
export { initAuthGate } from '../modules/supa-auth.js';
export { initTimeGate } from '../modules/supa-time-gate.js';
export { initShield } from '../modules/supa-shield.js';
export { initAttribution } from '../modules/sdx-attribution.js';
export { initList, reloadList, getListInstance } from '../modules/sdx-list.js';
export { SupaList, mountList } from '../list/index.js';
export { initLoad } from '../modules/sdx-load.js';
export { initExport } from '../modules/sdx-export.js';
export { initForm } from '../modules/supa-form.js';
export { initIcon } from '../modules/sdx-icon.js';
export { initMask } from '../modules/sdx-mask.js';
export { initSelectPlaceholder } from '../modules/sdx-select-placeholder.js';
export { initTabs } from '../modules/sdx-tabs.js';
export { initHscroll } from '../modules/sdx-hscroll.js';
// Component lane (Phase 3 — ported from global-behaviors.js)
export { initModal, openModal, closeModal } from '../modules/sdx-modal.js';
export { initToast, showToast, dismissToast, dismissAlert, dismissBanner } from '../modules/sdx-toast.js';
export { initCopy } from '../modules/sdx-copy.js';
export { initPopover, togglePopover } from '../modules/sdx-popover.js';
export { initCmdk, openCmdk, closeCmdk } from '../modules/sdx-cmdk.js';
export { initDrawer, toggleDrawer } from '../modules/sdx-drawer.js';
export { initAccordion } from '../modules/sdx-accordion.js';
export { initCarousel } from '../modules/sdx-carousel.js';
export { initRange } from '../modules/sdx-range.js';
export { initCombobox } from '../modules/sdx-combobox.js';
export { initStepper } from '../modules/sdx-stepper.js';
export { initOtp } from '../modules/sdx-otp.js';
export { initDropzone } from '../modules/sdx-dropzone.js';
export { initDatePicker, openDatePicker, closeDatePicker } from '../modules/sdx-date-picker.js';
export { FOCUSABLE_SELECTOR, trapFocus, focusFirst } from '../core/focus.js';

// Flagships + QoL (Phase 4)
export { initFormSteps } from '../modules/sdx-form-steps.js';
export { initShowWhen } from '../modules/sdx-show-when.js';
export { initPrefill } from '../modules/sdx-prefill.js';
export { initFormExtras } from '../modules/sdx-form-extras.js';
export { initHotkey } from '../modules/sdx-hotkey.js';
export { initFavorites } from '../modules/sdx-favorites.js';
export { initSwap } from '../modules/sdx-swap.js';
export { initAb } from '../modules/sdx-ab.js';
export { initVideo } from '../modules/sdx-video.js';
export { initInview } from '../modules/sdx-inview.js';
export { initLightbox } from '../modules/sdx-lightbox.js';
export { initAnchor } from '../modules/sdx-anchor.js';
export { initScrollspy } from '../modules/sdx-scrollspy.js';
export { initHeader } from '../modules/sdx-header.js';
export { initProgress } from '../modules/sdx-progress.js';
export { initTime } from '../modules/sdx-time.js';
export { initCountdown } from '../modules/sdx-countdown.js';
export { initCountup } from '../modules/sdx-countup.js';
export { initShare } from '../modules/sdx-share.js';
export { initExternalLinks } from '../modules/sdx-external-links.js';
export { initCurrentNav } from '../modules/sdx-current-nav.js';

export { initRealtime } from '../modules/supa-realtime.js';
export { initEdit }     from '../modules/supa-edit.js';
export { initUpload }   from '../modules/supa-upload.js';
export { initCount }    from '../modules/supa-count.js';
export { initFavoritesSync } from '../modules/supa-favorites-sync.js';

// Format helpers (used internally by supa-list, exported for direct use)
export { formatValue, formatDate, formatCurrency, formatNumber } from '../utils/format.js';
export { debounce, throttle } from '../utils/debounce.js';
