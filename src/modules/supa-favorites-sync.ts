// modules/supa-favorites-sync.ts
// The sdx→supa bridge (SCOPE.md Lane F): sdx-favorites works for everyone via
// localStorage; the moment a visitor signs in, their saved items follow their
// ACCOUNT — across devices, across sessions.
//
// USAGE
//   <body data-supa-favorites-sync>            table "favorites" (default)
//   <body data-supa-favorites-sync="saved_items">
//
//   Expected table shape (RLS: users read/write their own rows):
//     create table favorites (
//       user_id uuid references auth.users not null,
//       item_id text not null,
//       primary key (user_id, item_id)
//     );
//   Column names configurable via window.__CFG.favoritesSync =
//     { table, idColumn, userColumn }.
//
// BEHAVIOR
//   • Signed out: inert — localStorage favorites work as before.
//   • On sign-in (or page load while signed in): MERGE — server-only ids are
//     added locally, local-only ids are pushed up. Nobody loses a heart.
//   • Every later sdx-favorites:change pushes the diff (upsert additions,
//     delete removals), debounced.
//   • Fires supa-favorites:synced {pulled, pushed, removed} on document.

import { register } from '../core/registry.js';
import { logger } from '../core/logger.js';
import { readAttr, attrSelectors, eachNew } from '../core/attrs.js';
import { getAuthState, onAuthChange } from '../core/auth.js';
import { debounce } from '../utils/debounce.js';

/* eslint-disable @typescript-eslint/no-explicit-any */

const SELECTORS = ['[data-supa-favorites-sync]', ...attrSelectors('favorites-sync')];

interface SyncConfig { table: string; idColumn: string; userColumn: string }

let started = false;
let merging = false;

function syncConfig(el: HTMLElement): SyncConfig {
  const cfgOverride = (window.__CFG?.favoritesSync as Partial<SyncConfig> | undefined) || {};
  return {
    table: cfgOverride.table || readAttr(el, 'favorites-sync') || 'favorites',
    idColumn: cfgOverride.idColumn || 'item_id',
    userColumn: cfgOverride.userColumn || 'user_id',
  };
}

function favoritesApi(): any {
  return (window.SDX as any)?.favorites;
}

export function initFavoritesSync(root?: ParentNode): void {
  eachNew(root, SELECTORS.join(','), 'favorites-sync', (el) => {
    if (started) return;
    started = true;
    boot(syncConfig(el));
  });
}

function boot(cfg: SyncConfig): void {
  const favorites = favoritesApi();
  if (!favorites) {
    logger.warn('favorites-sync: sdx-favorites module is required');
    return;
  }
  if (!window.supa) {
    logger.debug('favorites-sync: no window.supa — staying local-only');
    return;
  }

  const push = debounce(() => {
    if (!merging) pushDiff(cfg).catch((err) => logger.warn('favorites-sync: push failed', err));
  }, 600);

  document.addEventListener('sdx-favorites:change', () => push());

  onAuthChange((state) => {
    if (state.isSignedIn) merge(cfg).catch((err) => logger.warn('favorites-sync: merge failed', err));
  });

  getAuthState().then((state) => {
    if (state.isSignedIn) return merge(cfg);
  }).catch((err) => logger.warn('favorites-sync: initial merge failed', err));
}

async function serverSet(cfg: SyncConfig, userId: string): Promise<Set<string>> {
  const supa = window.supa as any;
  const { data, error } = await supa.from(cfg.table).select(cfg.idColumn).eq(cfg.userColumn, userId);
  if (error) throw new Error(error.message || 'favorites select failed');
  return new Set((data || []).map((r: any) => String(r[cfg.idColumn])));
}

/** Union merge: server-only ids land locally, local-only ids go up. */
async function merge(cfg: SyncConfig): Promise<void> {
  const auth = await getAuthState();
  if (!auth.user?.id) return;
  const favorites = favoritesApi();
  const supa = window.supa as any;

  const remote = await serverSet(cfg, auth.user.id);
  const local = new Set<string>(favorites.list().map(String));

  const toPull = [...remote].filter((id) => !local.has(id));
  const toPush = [...local].filter((id) => !remote.has(id));

  merging = true;
  try {
    toPull.forEach((id) => favorites.add(id));
  } finally {
    merging = false;
  }

  if (toPush.length) {
    const rows = toPush.map((id) => ({ [cfg.userColumn]: auth.user!.id, [cfg.idColumn]: id }));
    const { error } = await supa.from(cfg.table).upsert(rows, {
      onConflict: `${cfg.userColumn},${cfg.idColumn}`,
      ignoreDuplicates: true,
    });
    if (error) throw new Error(error.message || 'favorites upsert failed');
  }

  announce(toPull.length, toPush.length, 0);
  logger.debug(`favorites-sync: merged (pulled ${toPull.length}, pushed ${toPush.length})`);
}

/** After a local change: upsert additions, delete removals. */
async function pushDiff(cfg: SyncConfig): Promise<void> {
  const auth = await getAuthState();
  if (!auth.user?.id) return;
  const favorites = favoritesApi();
  const supa = window.supa as any;

  const remote = await serverSet(cfg, auth.user.id);
  const local = new Set<string>(favorites.list().map(String));

  const additions = [...local].filter((id) => !remote.has(id));
  const removals = [...remote].filter((id) => !local.has(id));

  if (additions.length) {
    const rows = additions.map((id) => ({ [cfg.userColumn]: auth.user!.id, [cfg.idColumn]: id }));
    const { error } = await supa.from(cfg.table).upsert(rows, {
      onConflict: `${cfg.userColumn},${cfg.idColumn}`,
      ignoreDuplicates: true,
    });
    if (error) throw new Error(error.message || 'favorites upsert failed');
  }
  if (removals.length) {
    const { error } = await supa.from(cfg.table).delete()
      .eq(cfg.userColumn, auth.user.id)
      .in(cfg.idColumn, removals);
    if (error) throw new Error(error.message || 'favorites delete failed');
  }

  if (additions.length || removals.length) {
    announce(0, additions.length, removals.length);
    logger.debug(`favorites-sync: pushed +${additions.length} −${removals.length}`);
  }
}

function announce(pulled: number, pushed: number, removed: number): void {
  document.dispatchEvent(new CustomEvent('supa-favorites:synced', {
    detail: { pulled, pushed, removed },
  }));
}

register('favorites-sync', initFavoritesSync, SELECTORS);
