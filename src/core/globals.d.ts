// core/globals.d.ts
// Ambient window typings shared by the TS modules. Deliberately loose — the
// runtime contract is documented per module; these exist so the TS side
// compiles without casts everywhere.

export {};

declare global {
  interface Window {
    /** Canonical global (SCOPE.md §2). */
    SDX?: Record<string, any>;
    /** Legacy alias — same object as window.SDX once the bundle boots. */
    SupaBind?: Record<string, any>;
    /** Site configuration, set in <head> before the bundle loads. */
    __CFG?: {
      supabaseUrl?: string;
      supabaseAnonKey?: string;
      apiBase?: string;
      debug?: boolean;
      iconsSpriteUrl?: string;
      attribution?: {
        injectForms?: boolean;
        formSelectors?: string[];
      };
      [key: string]: unknown;
    };
    /** Optional peer dependency for sdx-mask. */
    IMask?: unknown;
    /** Supabase client, set up by the site (window.supa = createClient(...)). */
    supa?: unknown;
  }
}
