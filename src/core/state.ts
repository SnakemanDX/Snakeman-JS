// core/state.ts
// Lightweight reactive state with a typed event emitter.
// Ported from the work-repo snakeman-ux `src/lib/state.ts` (SCOPE.md Phase 1).
// debounce/throttle intentionally NOT here — utils/debounce.js is the single
// source of truth for those.

type Listener<T = unknown> = (value: T) => void;

/**
 * Typed event emitter. Each event name maps to a payload type.
 *
 *   const emitter = new Emitter<{ change: number; reset: void }>();
 *   emitter.on("change", (val) => console.log(val)); // val: number
 *   emitter.emit("change", 42);
 */
export class Emitter<Events extends { [K in keyof Events]: Events[K] }> {
  private listeners = new Map<keyof Events, Set<Listener>>();

  on<K extends keyof Events>(event: K, fn: Listener<Events[K]>): () => void {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    const set = this.listeners.get(event)!;
    set.add(fn as Listener);
    return () => set.delete(fn as Listener);
  }

  once<K extends keyof Events>(event: K, fn: Listener<Events[K]>): () => void {
    const off = this.on(event, ((val: Events[K]) => {
      off();
      fn(val);
    }) as Listener<Events[K]>);
    return off;
  }

  emit<K extends keyof Events>(event: K, value: Events[K]): void {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const fn of set) {
      try {
        (fn as Listener<Events[K]>)(value);
      } catch (err) {
        console.warn(`[snakeman-js] Event handler error for "${String(event)}":`, err);
      }
    }
  }

  off<K extends keyof Events>(event: K, fn?: Listener<Events[K]>): void {
    if (!fn) {
      this.listeners.delete(event);
    } else {
      this.listeners.get(event)?.delete(fn as Listener);
    }
  }

  removeAll(): void {
    this.listeners.clear();
  }
}

/**
 * Simple reactive ref. Calls subscribers when the value changes.
 *
 *   const count = ref(0);
 *   count.subscribe((val) => console.log("count:", val));
 *   count.value = 5; // logs "count: 5"
 */
export class Ref<T> {
  private _value: T;
  private _subs = new Set<(value: T) => void>();

  constructor(initial: T) {
    this._value = initial;
  }

  get value(): T {
    return this._value;
  }

  set value(newVal: T) {
    if (this._value === newVal) return;
    this._value = newVal;
    this.notify();
  }

  /** Force notification even without a value change (array/object mutations). */
  notify(): void {
    for (const sub of this._subs) {
      try {
        sub(this._value);
      } catch (err) {
        console.warn("[snakeman-js] Ref subscriber error:", err);
      }
    }
  }

  subscribe(fn: (value: T) => void): () => void {
    this._subs.add(fn);
    return () => this._subs.delete(fn);
  }

  /** Peek at the value without subscribing. */
  peek(): T {
    return this._value;
  }
}

/** Convenience factory */
export function ref<T>(initial: T): Ref<T> {
  return new Ref(initial);
}
