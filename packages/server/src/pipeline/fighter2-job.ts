// A V2 fighter as the job makes it: see painted-job.ts.
import {
  FIGHTER2_ARENA_ROLES,
  FIGHTER2_ART_ROLE,
  FIGHTER2_MUSIC_ROLES,
  FIGHTER2_PLACES,
  FIGHTER2_SHEET_ROLES,
  FIGHTER2_SLOTS,
} from '@sparkade/shared';
import {
  fighter2Manifest,
  mockFighter2Painting,
  paintFighter2,
  type Fighter2Paintings,
} from './fighter2-paint';
import { FIGHTER2_ART_VERSION } from './fighter2-prompts';
import { FIGHTER2_ARCHETYPE } from './fighter2-settings';
import {
  FIGHTER2_WORLD_SCHEMA,
  FIGHTER2_WORLD_VERSION,
  fighter2WorldPrompt,
  settledWorld,
  worldFromDesign,
  type Fighter2World,
} from './fighter2-world';
import { storedAsMade, type PaintedGame } from './painted-job';
import { settleAll } from './parallel';

export const FIGHTER2_GAME: PaintedGame<Fighter2World, Fighter2Paintings> = {
  archetype: FIGHTER2_ARCHETYPE,
  musicFor: 'versus',
  musicRoles: FIGHTER2_MUSIC_ROLES,
  hasShip: false,
  artVersion: FIGHTER2_ART_VERSION,
  worldVersion: FIGHTER2_WORLD_VERSION,
  worldSchema: FIGHTER2_WORLD_SCHEMA,
  worldPrompt: fighter2WorldPrompt,
  settledWorld,
  worldFromDesign,
  paint: paintFighter2,
  mockPainting: mockFighter2Painting,
  store: async ({ fighters, arenas }, store) => {
    const stored = storedAsMade(store);
    const byName = <K extends string, T>(names: readonly K[], made: readonly T[]) =>
      Object.fromEntries(names.map((name, n) => [name, made[n]!])) as Record<K, T>;
    const [sheets, places] = await settleAll([
      settleAll(
        FIGHTER2_SLOTS.map((slot) =>
          stored(fighters[slot], [FIGHTER2_SHEET_ROLES[slot]], ({ webp }) => [webp]),
        ),
      ),
      settleAll(
        FIGHTER2_PLACES.map((place) =>
          stored(arenas[place], [FIGHTER2_ARENA_ROLES[place]], ({ webp }) => [webp]),
        ),
      ),
    ] as const);
    const manifest = fighter2Manifest(
      byName(FIGHTER2_SLOTS, sheets),
      byName(FIGHTER2_PLACES, places),
    );
    await store([FIGHTER2_ART_ROLE], [Buffer.from(JSON.stringify(manifest))]);
  },
};
