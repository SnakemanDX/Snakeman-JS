// core/pipeline.ts
// Hook-based pipeline: items → filter → sort → paginate → render.
// Each hook transforms ListItem[] and passes to the next stage.
// Inspired by Finsweet's hook chain but kept minimal.
// Ported from the work-repo snakeman-ux `src/lib/pipeline.ts` (SCOPE.md Phase 1);
// becomes the spine of the Phase 2 list engine.

import type { HookName, HookCallback, TriggerOptions, ListItem } from "./types.js";
import { Emitter } from "./state.js";
import { logger } from "./logger.js";

/** Ordered pipeline stages */
const HOOK_ORDER: HookName[] = ["start", "filter", "sort", "paginate", "render"];

interface HookEntry {
  name: HookName;
  callbacks: HookCallback[];
  result: ListItem[];
}

interface PipelineEvents {
  /** Emitted after a full pipeline run completes */
  "pipeline:complete": { hook: HookName; items: ListItem[] };
  /** Emitted when pagination should reset */
  "pipeline:reset-page": void;
}

/**
 * The Pipeline manages an ordered chain of hooks.
 * Each hook receives the previous hook's result, transforms it, and stores its own result.
 * Hooks can be triggered from any stage — subsequent stages re-run.
 *
 * Example:
 *   pipeline.addHook("filter", (items) => items.filter(...));
 *   pipeline.addHook("sort", (items) => items.sort(...));
 *   pipeline.addHook("paginate", (items) => items.slice(0, 20));
 *   pipeline.trigger("filter"); // runs filter → sort → paginate → render
 */
export class Pipeline {
  private hooks: Map<HookName, HookEntry> = new Map();
  private running = false;
  private queued: { from: HookName; options: TriggerOptions } | null = null;
  public events = new Emitter<PipelineEvents>();

  constructor() {
    for (const name of HOOK_ORDER) {
      this.hooks.set(name, { name, callbacks: [], result: [] });
    }
  }

  /**
   * Register a callback for a hook stage.
   * Returns a cleanup function to remove the callback.
   */
  addHook(name: HookName, callback: HookCallback): () => void {
    const hook = this.hooks.get(name);
    if (!hook) {
      logger.warn(`Unknown pipeline hook: ${name}`);
      return () => {};
    }
    hook.callbacks.push(callback);
    return () => {
      const idx = hook.callbacks.indexOf(callback);
      if (idx >= 0) hook.callbacks.splice(idx, 1);
    };
  }

  /**
   * Get the current result of a hook stage.
   */
  getResult(name: HookName): ListItem[] {
    return this.hooks.get(name)?.result ?? [];
  }

  /**
   * Set the initial items (input to the "start" hook).
   */
  setItems(items: ListItem[]): void {
    const start = this.hooks.get("start")!;
    start.result = items;
  }

  /**
   * Trigger the pipeline from a given hook.
   * All subsequent hooks in the chain re-run.
   * If the pipeline is already running, the trigger is queued.
   */
  async trigger(from: HookName = "start", options: TriggerOptions = {}): Promise<void> {
    if (this.running) {
      // Queue the latest trigger (replaces any previously queued)
      this.queued = { from, options };
      return;
    }

    this.running = true;

    try {
      if (options.resetCurrentPage) {
        this.events.emit("pipeline:reset-page", undefined as never);
      }

      const startIndex = HOOK_ORDER.indexOf(from);
      if (startIndex === -1) return;

      // Walk the chain from `from` onward
      for (let i = startIndex; i < HOOK_ORDER.length; i++) {
        const hookName = HOOK_ORDER[i];
        const hook = this.hooks.get(hookName)!;

        // Input is previous hook's result (or the start result for the first hook)
        let items: ListItem[];
        if (i === 0) {
          // "start" hook: use whatever was set via setItems()
          items = hook.result;
        } else {
          const prevHook = this.hooks.get(HOOK_ORDER[i - 1])!;
          items = prevHook.result;
        }

        // Run all callbacks for this hook sequentially
        // Each callback transforms the items array
        for (const cb of hook.callbacks) {
          items = await cb(items);
        }

        hook.result = items;
      }

      // Emit completion with final render result
      const renderResult = this.hooks.get("render")!.result;
      this.events.emit("pipeline:complete", {
        hook: from,
        items: renderResult,
      });
    } finally {
      this.running = false;
    }

    // Process queued trigger
    if (this.queued) {
      const { from: queuedFrom, options: queuedOptions } = this.queued;
      this.queued = null;
      await this.trigger(queuedFrom, queuedOptions);
    }
  }

  /**
   * Clean up all hooks
   */
  destroy(): void {
    for (const hook of this.hooks.values()) {
      hook.callbacks.length = 0;
      hook.result = [];
    }
    this.events.removeAll();
  }
}
