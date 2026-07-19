// modules/sdx-date-picker.ts
// Calendar date picker anchored to an <input data-date-picker>. Single or
// range mode, min/max bounds, configurable week start and display format,
// full keyboard grid navigation. Ported from global-behaviors.js — contract
// unchanged (pairs with M-Tek CSS: .date-picker and children).
//
// USAGE
//   <input data-date-picker data-date-mode="single" data-date-format="short">
//   <input data-date-picker data-date-mode="range"
//          data-date-min="2026-01-01" data-date-max="2026-12-31"
//          data-date-target-start="start-iso" data-date-target-end="end-iso">
//
// ATTRIBUTES (on the input)
//   data-date-mode="single|range"       default single
//   data-date-min / data-date-max       YYYY-MM-DD bounds
//   data-date-week-start="0|1"          0=Sunday, 1=Monday (default 1)
//   data-date-format="short|long|iso"   display format (default short)
//   data-date-target-start / -end       hidden input ids for ISO range values
//   data-date-allow-typing              skip the readonly default
//
// EVENTS: `date:change` on the input — detail {value} or {start, end} (ISO).
// JS API: SDX.openDatePicker(input) / SDX.closeDatePicker(input)
// Stands down when the real global-behaviors.js owns the page.

import { register } from '../core/registry.js';
import { eachNew } from '../core/attrs.js';
import { mtekActive } from '../core/coexist.js';

interface DatePickerState {
  input: HTMLInputElement;
  mode: 'single' | 'range';
  weekStart: 0 | 1;
  format: string;
  min: Date | null;
  max: Date | null;
  targetStartId: string | null;
  targetEndId: string | null;
  selected: Date | null;
  rangeStart: Date | null;
  rangeEnd: Date | null;
  viewYear: number;
  viewMonth: number;
  focusedDate: Date;
  popover: (HTMLElement & { _associatedInput?: HTMLInputElement }) | null;
  isOpen: boolean;
}

const DATE_PICKER_STATE = new WeakMap<HTMLInputElement, DatePickerState>();

export function initDatePicker(root?: ParentNode): void {
  if (mtekActive()) return;

  eachNew(root, '[data-date-picker]', 'date-picker', (el) => {
    setupDatePicker(el as HTMLInputElement);
    el.setAttribute('data-mtek-init', 'sdx');
  });
}

function setupDatePicker(input: HTMLInputElement): void {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const initialFromValue = parseDate(input.value);
  const state: DatePickerState = {
    input,
    mode: input.getAttribute('data-date-mode') === 'range' ? 'range' : 'single',
    weekStart: parseInt(input.getAttribute('data-date-week-start') || '', 10) === 0 ? 0 : 1,
    format: input.getAttribute('data-date-format') || 'short',
    min: parseDate(input.getAttribute('data-date-min')),
    max: parseDate(input.getAttribute('data-date-max')),
    targetStartId: input.getAttribute('data-date-target-start'),
    targetEndId: input.getAttribute('data-date-target-end'),
    selected: initialFromValue || null,
    rangeStart: null,
    rangeEnd: null,
    viewYear: (initialFromValue || today).getFullYear(),
    viewMonth: (initialFromValue || today).getMonth(),
    focusedDate: initialFromValue || today,
    popover: null,
    isOpen: false,
  };

  DATE_PICKER_STATE.set(input, state);

  // Read-only by default to force calendar interaction
  if (!input.hasAttribute('data-date-allow-typing')) {
    input.setAttribute('readonly', '');
  }

  input.addEventListener('focus', () => openDatePicker(input));
  input.addEventListener('click', (e) => {
    e.stopPropagation();
    openDatePicker(input);
  });
}

export function openDatePicker(input: HTMLInputElement): void {
  const state = DATE_PICKER_STATE.get(input);
  if (!state || state.isOpen) return;

  // Close any other open date pickers
  document.querySelectorAll<HTMLElement & { _associatedInput?: HTMLInputElement }>('.date-picker.is-open')
    .forEach((el) => {
      const other = el._associatedInput;
      if (other && other !== input) closeDatePicker(other);
    });

  if (!state.popover) {
    state.popover = buildDatePickerPopover(state);
    document.body.appendChild(state.popover);
  }

  positionDatePickerPopover(state);
  renderDatePicker(state);
  state.popover.classList.add('is-open');
  state.isOpen = true;

  // Focus the focusable cell after a tick (DOM has to be live)
  setTimeout(() => {
    const focusCell = state.popover!.querySelector<HTMLElement>('.date-picker__cell[data-focusable="true"]');
    if (focusCell) focusCell.focus();
  }, 0);

  // Schedule outside-click handler
  setTimeout(() => {
    document.addEventListener('click', function onOutside(e) {
      if (!state.isOpen) return;
      if (state.popover!.contains(e.target as Node) || e.target === input) return;
      closeDatePicker(input);
      document.removeEventListener('click', onOutside);
    });
  }, 0);
}

export function closeDatePicker(input: HTMLInputElement): void {
  const state = DATE_PICKER_STATE.get(input);
  if (!state || !state.isOpen) return;
  state.popover!.classList.remove('is-open');
  state.isOpen = false;
}

function buildDatePickerPopover(state: DatePickerState): HTMLElement & { _associatedInput?: HTMLInputElement } {
  const popover = document.createElement('div') as HTMLElement & { _associatedInput?: HTMLInputElement };
  popover.className = 'date-picker';
  popover.setAttribute('role', 'dialog');
  popover.setAttribute('aria-label', 'Choose a date');
  popover.innerHTML =
    '<div class="date-picker__header">' +
      '<button type="button" class="date-picker__nav" data-action="prev-month" aria-label="Previous month">' +
        '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M15.7 16.9 10.8 12l4.9-4.9-1.4-1.4L8 12l6.3 6.3z"/></svg>' +
      '</button>' +
      '<div class="date-picker__title" data-element="title"></div>' +
      '<button type="button" class="date-picker__nav" data-action="next-month" aria-label="Next month">' +
        '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8.3 7.1 13.2 12l-4.9 4.9 1.4 1.4L16 12 9.7 5.7z"/></svg>' +
      '</button>' +
    '</div>' +
    '<div class="date-picker__weekdays" data-element="weekdays" role="row"></div>' +
    '<div class="date-picker__grid" data-element="grid" role="grid"></div>' +
    '<div class="date-picker__footer">' +
      '<button type="button" data-action="today">Today</button>' +
      '<button type="button" data-action="clear">Clear</button>' +
    '</div>';

  popover._associatedInput = state.input;

  // Click delegation inside the popover
  popover.addEventListener('click', (e) => {
    const target = e.target as Element;
    const actionEl = target.closest('[data-action]');
    if (actionEl) {
      e.preventDefault();
      e.stopPropagation();
      const action = actionEl.getAttribute('data-action');
      if (action === 'prev-month')      navigateDatePicker(state, 0, -1);
      else if (action === 'next-month') navigateDatePicker(state, 0, 1);
      else if (action === 'today')      jumpToToday(state);
      else if (action === 'clear')      clearDatePickerSelection(state);
      return;
    }
    const cell = target.closest<HTMLButtonElement>('.date-picker__cell');
    if (cell && !cell.disabled) {
      e.preventDefault();
      e.stopPropagation();
      const iso = cell.getAttribute('data-date');
      const parsed = parseDate(iso);
      if (parsed) selectDate(state, parsed);
    }
  });

  // Keyboard nav inside the popover
  popover.addEventListener('keydown', (e) => {
    const moves: Record<string, number | string> = {
      ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7,
      Home: 'home', End: 'end',
      PageUp: 'pageUp', PageDown: 'pageDown',
    };
    if (e.key === 'Escape') {
      e.preventDefault();
      closeDatePicker(state.input);
      state.input.focus();
      return;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      const focusedCell = (e.target as Element).closest<HTMLButtonElement>('.date-picker__cell');
      if (focusedCell && !focusedCell.disabled) {
        e.preventDefault();
        const parsed = parseDate(focusedCell.getAttribute('data-date'));
        if (parsed) selectDate(state, parsed);
      }
      return;
    }
    if (!(e.key in moves)) return;
    e.preventDefault();
    const move = moves[e.key];
    let d = new Date(state.focusedDate);
    if (typeof move === 'number') {
      d.setDate(d.getDate() + move);
    } else if (move === 'home') {
      const dow = (d.getDay() - state.weekStart + 7) % 7;
      d.setDate(d.getDate() - dow);
    } else if (move === 'end') {
      const dow = (d.getDay() - state.weekStart + 7) % 7;
      d.setDate(d.getDate() + (6 - dow));
    } else if (move === 'pageUp') {
      d.setMonth(d.getMonth() + (e.shiftKey ? -12 : -1));
    } else if (move === 'pageDown') {
      d.setMonth(d.getMonth() + (e.shiftKey ? 12 : 1));
    }
    // Clamp to min/max
    if (state.min && d < state.min) d = new Date(state.min);
    if (state.max && d > state.max) d = new Date(state.max);
    state.focusedDate = d;
    // Move view if focus crossed month boundary
    if (d.getFullYear() !== state.viewYear || d.getMonth() !== state.viewMonth) {
      state.viewYear = d.getFullYear();
      state.viewMonth = d.getMonth();
    }
    renderDatePicker(state);
    const newCell = state.popover!.querySelector<HTMLElement>(`.date-picker__cell[data-date="${isoString(d)}"]`);
    if (newCell) newCell.focus();
  });

  return popover;
}

function positionDatePickerPopover(state: DatePickerState): void {
  const rect = state.input.getBoundingClientRect();
  const popover = state.popover!;
  popover.style.top = `${window.scrollY + rect.bottom + 4}px`;
  popover.style.left = `${window.scrollX + rect.left}px`;
  popover.style.minWidth = `${Math.max(rect.width, 280)}px`;
}

function renderDatePicker(state: DatePickerState): void {
  const popover = state.popover!;
  const titleEl = popover.querySelector<HTMLElement>('[data-element="title"]')!;
  const weekdaysEl = popover.querySelector<HTMLElement>('[data-element="weekdays"]')!;
  const gridEl = popover.querySelector<HTMLElement>('[data-element="grid"]')!;

  titleEl.textContent = new Date(state.viewYear, state.viewMonth, 1)
    .toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

  // Weekday headers (respects week-start setting)
  const weekdayLabels: string[] = [];
  const refDate = new Date(2024, 0, 7); // a known Sunday
  for (let i = 0; i < 7; i++) {
    const dayIdx = (state.weekStart + i) % 7;
    const d = new Date(refDate);
    d.setDate(refDate.getDate() + dayIdx);
    weekdayLabels.push(d.toLocaleDateString(undefined, { weekday: 'short' }).slice(0, 2).toUpperCase());
  }
  weekdaysEl.innerHTML = weekdayLabels
    .map((label) => `<div class="date-picker__weekday" role="columnheader">${label}</div>`)
    .join('');

  // Calendar grid (42 cells = 6 weeks)
  const first = new Date(state.viewYear, state.viewMonth, 1);
  const firstWeekday = (first.getDay() - state.weekStart + 7) % 7;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const todayIso = isoString(today);
  const focusedIso = isoString(state.focusedDate);

  let rowsHtml = '';
  for (let row = 0; row < 6; row++) {
    let rowHtml = '<div class="date-picker__row" role="row">';
    for (let col = 0; col < 7; col++) {
      const cellIndex = row * 7 + col;
      const dayOffset = cellIndex - firstWeekday;
      const cellDate = new Date(state.viewYear, state.viewMonth, 1 + dayOffset);
      const iso = isoString(cellDate);
      const isCurrentMonth = cellDate.getMonth() === state.viewMonth;
      const isDisabled = !!((state.min && cellDate < state.min) || (state.max && cellDate > state.max));
      const classes = ['date-picker__cell'];
      if (!isCurrentMonth) classes.push('is-other-month');
      if (iso === todayIso) classes.push('is-today');
      // Selection states
      if (state.mode === 'single' && state.selected && iso === isoString(state.selected)) {
        classes.push('is-selected');
      } else if (state.mode === 'range') {
        const startIso = state.rangeStart ? isoString(state.rangeStart) : null;
        const endIso = state.rangeEnd ? isoString(state.rangeEnd) : null;
        if (iso === startIso) classes.push('is-range-start');
        if (iso === endIso) classes.push('is-range-end');
        if (state.rangeStart && state.rangeEnd && cellDate > state.rangeStart && cellDate < state.rangeEnd) {
          classes.push('is-in-range');
        }
      }
      const ariaSelected = classes.indexOf('is-selected') > -1
        || classes.indexOf('is-range-start') > -1
        || classes.indexOf('is-range-end') > -1;
      const isFocused = iso === focusedIso;
      rowHtml += `<button type="button" class="${classes.join(' ')}"` +
        ` data-date="${iso}"` +
        ` role="gridcell"` +
        ` aria-selected="${ariaSelected}"` +
        ` aria-label="${cellDate.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}"` +
        ` tabindex="${isFocused ? '0' : '-1'}"` +
        ` data-focusable="${isFocused ? 'true' : 'false'}"` +
        (isDisabled ? ' disabled' : '') +
        `>${cellDate.getDate()}</button>`;
    }
    rowHtml += '</div>';
    rowsHtml += rowHtml;
  }
  gridEl.innerHTML = rowsHtml;
}

function navigateDatePicker(state: DatePickerState, yearDelta: number, monthDelta: number): void {
  state.viewMonth += monthDelta;
  state.viewYear += yearDelta;
  while (state.viewMonth < 0)  { state.viewMonth += 12; state.viewYear--; }
  while (state.viewMonth > 11) { state.viewMonth -= 12; state.viewYear++; }
  // Move focused date to keep it in view
  state.focusedDate = new Date(state.viewYear, state.viewMonth, Math.min(state.focusedDate.getDate(), 28));
  renderDatePicker(state);
}

function selectDate(state: DatePickerState, date: Date): void {
  if (state.mode === 'single') {
    state.selected = date;
    writeDatePickerToInput(state);
    renderDatePicker(state);
    closeDatePicker(state.input);
    return;
  }
  // range mode
  if (!state.rangeStart || (state.rangeStart && state.rangeEnd)) {
    // First click of a new selection
    state.rangeStart = date;
    state.rangeEnd = null;
    renderDatePicker(state);
  } else {
    // Second click — set end (swap if backwards)
    if (date < state.rangeStart) {
      state.rangeEnd = state.rangeStart;
      state.rangeStart = date;
    } else {
      state.rangeEnd = date;
    }
    writeDatePickerToInput(state);
    renderDatePicker(state);
    closeDatePicker(state.input);
  }
}

function jumpToToday(state: DatePickerState): void {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  state.viewYear = today.getFullYear();
  state.viewMonth = today.getMonth();
  state.focusedDate = today;
  renderDatePicker(state);
}

function clearDatePickerSelection(state: DatePickerState): void {
  state.selected = null;
  state.rangeStart = null;
  state.rangeEnd = null;
  writeDatePickerToInput(state);
  renderDatePicker(state);
}

function writeDatePickerToInput(state: DatePickerState): void {
  if (state.mode === 'single') {
    state.input.value = state.selected ? formatPickerDate(state.selected, state.format) : '';
  } else {
    const s = state.rangeStart ? formatPickerDate(state.rangeStart, state.format) : '';
    const e = state.rangeEnd ? formatPickerDate(state.rangeEnd, state.format) : '';
    state.input.value = (s && e) ? `${s} – ${e}` : '';
    // Hidden inputs (if configured)
    if (state.targetStartId) {
      const startInput = document.getElementById(state.targetStartId) as HTMLInputElement | null;
      if (startInput) startInput.value = state.rangeStart ? isoString(state.rangeStart) : '';
    }
    if (state.targetEndId) {
      const endInput = document.getElementById(state.targetEndId) as HTMLInputElement | null;
      if (endInput) endInput.value = state.rangeEnd ? isoString(state.rangeEnd) : '';
    }
  }
  state.input.dispatchEvent(new Event('change', { bubbles: true }));
  state.input.dispatchEvent(new CustomEvent('date:change', {
    bubbles: true,
    detail: state.mode === 'single'
      ? { value: state.selected ? isoString(state.selected) : null }
      : { start: state.rangeStart ? isoString(state.rangeStart) : null,
          end: state.rangeEnd ? isoString(state.rangeEnd) : null },
  }));
}

// ─── Date helpers ───────────────────────────────────────────────

function parseDate(value: string | null): Date | null {
  if (!value) return null;
  // Try YYYY-MM-DD first
  if (/^\d{4}-\d{2}-\d{2}/.test(value)) {
    const parts = value.substring(0, 10).split('-');
    const d = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
    d.setHours(0, 0, 0, 0);
    return isNaN(d.getTime()) ? null : d;
  }
  // Fall back to Date constructor for other formats
  const fallback = new Date(value);
  if (isNaN(fallback.getTime())) return null;
  fallback.setHours(0, 0, 0, 0);
  return fallback;
}

function isoString(date: Date | null): string {
  if (!date) return '';
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatPickerDate(date: Date, format: string): string {
  if (!date) return '';
  if (format === 'iso') return isoString(date);
  if (format === 'long') {
    return date.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  }
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

register('date-picker', initDatePicker, ['[data-date-picker]']);

if (typeof window !== 'undefined') {
  window.SDX = window.SDX || {};
  (window.SDX as any).openDatePicker = openDatePicker;
  (window.SDX as any).closeDatePicker = closeDatePicker;
}
