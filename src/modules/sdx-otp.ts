// modules/sdx-otp.ts
// OTP / PIN input: auto-advance, backspace-to-previous, arrow nav, smart
// paste splitting, otp:complete event. Ported from global-behaviors.js —
// contract unchanged (pairs with M-Tek CSS: .otp__digit).
//
// USAGE
//   <div class="otp" data-otp>
//     <input class="otp__digit" inputmode="numeric" maxlength="1"> ×6
//   </div>
//
//   el.addEventListener('otp:complete', (e) => e.detail.value) // "123456"
//
// Stands down when the real global-behaviors.js owns the page.

import { register } from '../core/registry.js';
import { eachNew } from '../core/attrs.js';
import { mtekActive } from '../core/coexist.js';

export function initOtp(root?: ParentNode): void {
  if (mtekActive()) return;

  eachNew(root, '[data-otp]', 'otp', (otp) => {
    const digits = Array.from(otp.querySelectorAll<HTMLInputElement>('.otp__digit'));
    if (digits.length === 0) return;

    const collectValue = () => digits.map((d) => d.value).join('');
    const fireComplete = () => {
      otp.dispatchEvent(new CustomEvent('otp:complete', {
        bubbles: true,
        detail: { value: collectValue() },
      }));
    };

    digits.forEach((digit, i) => {
      // Single-character placeholder so :placeholder-shown styling works
      if (!digit.placeholder) digit.placeholder = ' ';

      digit.addEventListener('input', () => {
        // Strip non-digits and clamp to one char
        const clean = digit.value.replace(/\D/g, '').slice(-1);
        digit.value = clean;
        if (clean && i < digits.length - 1) {
          digits[i + 1].focus();
          digits[i + 1].select();
        }
        if (i === digits.length - 1 && clean) fireComplete();
      });

      digit.addEventListener('keydown', (e) => {
        if (e.key === 'Backspace' && !digit.value && i > 0) {
          e.preventDefault();
          digits[i - 1].focus();
          digits[i - 1].value = '';
        } else if (e.key === 'ArrowLeft' && i > 0) {
          e.preventDefault();
          digits[i - 1].focus();
          digits[i - 1].select();
        } else if (e.key === 'ArrowRight' && i < digits.length - 1) {
          e.preventDefault();
          digits[i + 1].focus();
          digits[i + 1].select();
        }
      });

      digit.addEventListener('paste', (e) => {
        e.preventDefault();
        const pasted = (e.clipboardData || (window as any).clipboardData)?.getData('text') || '';
        const clean = pasted.replace(/\D/g, '').slice(0, digits.length - i);
        for (let j = 0; j < clean.length; j++) {
          digits[i + j].value = clean[j];
        }
        const lastIdx = Math.min(i + clean.length, digits.length - 1);
        digits[lastIdx].focus();
        digits[lastIdx].select();
        if (clean.length > 0 && i + clean.length >= digits.length) fireComplete();
      });

      digit.addEventListener('focus', () => digit.select());
    });

    otp.setAttribute('data-mtek-init', 'sdx');
  });
}

register('otp', initOtp, ['[data-otp]']);
