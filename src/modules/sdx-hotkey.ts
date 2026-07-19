// modules/sdx-hotkey.ts
// Keyboard shortcuts that click an element — the command palette's sibling.
//
// USAGE
//   <button data-sdx-hotkey="mod+k" data-cmdk-open="main">⌘K Search</button>
//   <button data-sdx-hotkey="ctrl+shift+d">…</button>
//   <a href="/pricing" data-sdx-hotkey="alt+p">Pricing</a>
//
// Chord format: [mod|ctrl|meta|alt|shift+]…+key — `mod` matches Ctrl OR ⌘.
// Shortcuts don't fire while typing (input/textarea/select/contenteditable)
// unless the element sets data-sdx-hotkey-global.

import { register } from '../core/registry.js';
import { readAttr, attrSelectors } from '../core/attrs.js';

const SELECTORS = attrSelectors('hotkey');

interface Chord { key: string; ctrl: boolean; meta: boolean; alt: boolean; shift: boolean; mod: boolean }

function parseChord(spec: string): Chord | null {
  const parts = spec.trim().toLowerCase().split('+').map(p => p.trim()).filter(Boolean);
  if (!parts.length) return null;
  const chord: Chord = { key: '', ctrl: false, meta: false, alt: false, shift: false, mod: false };
  for (const part of parts) {
    if (part === 'mod') chord.mod = true;
    else if (part === 'ctrl' || part === 'control') chord.ctrl = true;
    else if (part === 'meta' || part === 'cmd') chord.meta = true;
    else if (part === 'alt') chord.alt = true;
    else if (part === 'shift') chord.shift = true;
    else chord.key = part;
  }
  return chord.key ? chord : null;
}

function matches(e: KeyboardEvent, chord: Chord): boolean {
  if (e.key.toLowerCase() !== chord.key) return false;
  if (chord.mod) {
    if (!e.ctrlKey && !e.metaKey) return false;
  } else {
    if (e.ctrlKey !== chord.ctrl || e.metaKey !== chord.meta) return false;
  }
  return e.altKey === chord.alt && e.shiftKey === chord.shift;
}

function isTyping(e: KeyboardEvent): boolean {
  const t = e.target as HTMLElement;
  if (!t) return false;
  return t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT'
    || t.isContentEditable;
}

let delegated = false;

export function initHotkey(_root?: ParentNode): void {
  if (delegated) return;
  delegated = true;

  document.addEventListener('keydown', (e) => {
    const targets = document.querySelectorAll<HTMLElement>(SELECTORS.join(','));
    for (const el of Array.from(targets)) {
      const spec = readAttr(el, 'hotkey');
      const chord = spec && parseChord(spec);
      if (!chord || !matches(e, chord)) continue;
      if (isTyping(e) && !el.hasAttribute('data-sdx-hotkey-global')) continue;
      e.preventDefault();
      el.click();
      return;
    }
  });
}

register('hotkey', initHotkey, []);
