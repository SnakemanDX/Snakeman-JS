// Standalone IIFE: the whole component lane in one bundle — the shippable
// global-behaviors.js replacement (SCOPE.md Phase 3). Load this on a page
// built with M-Tek CSS and every component behavior works, no backend.
// CDN target: dist/modules/sdx-components.iife.min.js
import { boot } from './_bootstrap.js';
import '../../modules/sdx-modal.js';
import '../../modules/sdx-toast.js';
import '../../modules/sdx-copy.js';
import '../../modules/sdx-popover.js';
import '../../modules/sdx-cmdk.js';
import '../../modules/sdx-drawer.js';
import '../../modules/sdx-accordion.js';
import '../../modules/sdx-tabs.js';
import '../../modules/sdx-carousel.js';
import '../../modules/sdx-range.js';
import '../../modules/sdx-combobox.js';
import '../../modules/sdx-stepper.js';
import '../../modules/sdx-otp.js';
import '../../modules/sdx-dropzone.js';
import '../../modules/sdx-date-picker.js';
import '../../modules/sdx-hscroll.js';
boot();
