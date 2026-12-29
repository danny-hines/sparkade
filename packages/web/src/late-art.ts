// Art that is still being made while a game is played.
//
// A server with `openEarly` on for a type (platformer2, shooter2, hshooter2,
// racing2, adventure2) marks such a game ready as soon as its first level can be
// played and keeps painting the rest. GET /api/games/:id then carries `lateArt`:
// whether work is still going, the asset roles still on the way, and a short
// content version per stored role.
//
// This module keeps a running game up to date with that: it asks the server
// every few seconds, loads whatever is new (past the browser's image cache,
// with `?v=<version>`), and hands it to the host. The game re-reads its art
// at each level start, and before one it asks `prepareLevel`: if that level's
// art is still on the way, the game keeps the player busy its own way until the
// art is in, the server has stopped, or the wait has run out, in which case
// the stand-in art is drawn as it would be for a game that never got it.
import type { LateArt, LikenessAssets } from '@sparkade/engine';
import {
  GENERATED_GAME_ASSET_FILES,
  PLATFORMER2_HERO_ROLES,
  PLATFORMER2_BOSS_TERRAIN_INDEX,
  PLATFORMER2_TERRAIN_ROLES,
} from '@sparkade/shared';
import type { LateArtState } from './api';

const ROLE_OF_FILE = new Map<string, string>(
  Object.entries(GENERATED_GAME_ASSET_FILES).map(([role, file]) => [file, role]),
);
const ROLES = Object.keys(GENERATED_GAME_ASSET_FILES);
const ENEMIES_AND_PROPS = ROLES.filter(
  (role) => role.startsWith('platformerEnemy') || role.startsWith('platformerProp'),
);

/** How long a level start waits for its art before drawing the stand-in. The
 * player has something to do meanwhile: each type brings its own. */
export const LATE_ART_MAX_WAIT_MS = 120_000;
const POLL_MS = 3000;
const WAIT_POLL_MS = 1000;

/** The stored file's URL with its content version, so changed art is fetched
 * again instead of coming from the browser's cache. */
export function versionedAssetUrl(
  url: string,
  filename: string,
  versions: Readonly<Record<string, string>>,
): string {
  const role = ROLE_OF_FILE.get(filename);
  const version = role ? versions[role] : undefined;
  return version ? `${url}?v=${encodeURIComponent(version)}` : url;
}

/** One value for the stored platformer2 hero (its manifest and sheets): it
 * changes when the hero is stored again after the game was opened. */
export function heroArtVersion(versions: Readonly<Record<string, string>>): string {
  return PLATFORMER2_HERO_ROLES.map((role) => versions[role] ?? '').join('.');
}

/** One value for a platformer2 game's painted terrain: it changes when a
 * level's painting is stored after the game was opened. */
export function terrainArtVersion(versions: Readonly<Record<string, string>>): string {
  return PLATFORMER2_TERRAIN_ROLES.map((role) => versions[role] ?? '').join('.');
}

/** The asset roles a platformer level waits for (0-based; 3 is the boss).
 * The first level waits for nothing: the game is not opened without it. A
 * platformer2 level also waits for its painted terrain, if one is on the way. */
export function rolesBeforeLevel(level: number): string[] {
  if (level <= 0) return [];
  return level >= 3
    ? [
        ...ENEMIES_AND_PROPS,
        'platformerBackdropBoss',
        'platformerBoss',
        'storyBoss',
        ...PLATFORMER2_TERRAIN_ROLES.slice(
          PLATFORMER2_BOSS_TERRAIN_INDEX,
          PLATFORMER2_BOSS_TERRAIN_INDEX + 1,
        ),
      ]
    : [
        ...ENEMIES_AND_PROPS,
        `platformerBackdropLevel${level + 1}`,
        ...PLATFORMER2_TERRAIN_ROLES.slice(level, level + 1),
      ];
}

const sameVersions = (a: Readonly<Record<string, string>>, b: Readonly<Record<string, string>>) => {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
};

export interface LateArtOptions<Assets> {
  /** `lateArt` as the game was loaded with. */
  initial: LateArtState;
  /** GET /api/games/:id again. */
  fetchState(): Promise<{ lateArt?: LateArtState; assets: Assets }>;
  /** Load the game's art for these availability flags and versions. */
  load(assets: Assets, versions: Record<string, string>): Promise<LikenessAssets | null>;
  /** Give newly loaded art to the running game's host. */
  adopt(likeness: LikenessAssets | null): void;
  /** Whether a level (0-based) has all its art, by the roles still on the way.
   * Left out, a platformer's: `rolesBeforeLevel`. */
  hasLevel?(level: number, pending: ReadonlySet<string>): boolean;
  pollMs?: number;
  waitPollMs?: number;
  maxWaitMs?: number;
  /** Test seams. */
  now?: () => number;
  delay?: (ms: number) => Promise<void>;
}

export function createLateArt<Assets>(options: LateArtOptions<Assets>): LateArt & { stop(): void } {
  const now = options.now ?? (() => Date.now());
  const delay =
    options.delay ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const maxWaitMs = options.maxWaitMs ?? LATE_ART_MAX_WAIT_MS;
  const hasLevel =
    options.hasLevel ??
    ((level, onTheWay) => !rolesBeforeLevel(level).some((role) => onTheWay.has(role)));
  let finishing = options.initial.finishing;
  let pending = new Set(options.initial.pending);
  let loaded = { ...options.initial.versions };
  let stopped = false;
  let inFlight: Promise<void> | null = null;

  const refreshOnce = async (): Promise<void> => {
    try {
      const detail = await options.fetchState();
      if (stopped) return;
      const state = detail.lateArt;
      if (!state) {
        // The server no longer reports late art: nothing more will arrive.
        finishing = false;
        pending = new Set();
        return;
      }
      if (!sameVersions(state.versions, loaded)) {
        const likeness = await options.load(detail.assets, state.versions);
        if (stopped) return;
        options.adopt(likeness);
        loaded = { ...state.versions };
      }
      // Only now: a role stops being "on the way" once its art is in hand.
      finishing = state.finishing;
      pending = new Set(state.pending);
    } catch {
      // A failed request is tried again at the next poll.
    }
  };
  /** One refresh at a time; a call during one waits for it and runs again. */
  const refresh = (): Promise<void> => {
    const next = (inFlight ?? Promise.resolve()).then(refreshOnce);
    const mine: Promise<void> = next.finally(() => {
      if (inFlight === mine) inFlight = null;
    });
    inFlight = mine;
    return mine;
  };

  const poll = async (): Promise<void> => {
    while (!stopped && finishing) {
      await delay(options.pollMs ?? POLL_MS);
      if (stopped) return;
      await refresh();
    }
  };
  void poll();

  return {
    prepareLevel(level: number): Promise<void> | null {
      const waitingOn = () => finishing && !hasLevel(level, pending);
      // The art a refresh is loading now may be this level's; where the game's own
      // loader answers for its levels, that is known already.
      if (stopped || (!waitingOn() && (!inFlight || options.hasLevel))) return null;
      const deadline = now() + maxWaitMs;
      return (async () => {
        for (;;) {
          await refresh();
          if (stopped || !waitingOn() || now() >= deadline) return;
          await delay(options.waitPollMs ?? WAIT_POLL_MS);
        }
      })();
    },
    stop(): void {
      stopped = true;
    },
  };
}
