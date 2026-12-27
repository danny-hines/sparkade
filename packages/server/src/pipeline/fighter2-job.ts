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
  store: async ({ fighters, playerFirst, arenas }, store, has) => {
    const stored = storedAsMade(store);
    const { player } = FIGHTER2_SHEET_ROLES;
    // The player meets their fighter as soon as there is one to show. Never
    // over a finished one: a cloud job's later passes come by here again.
    let finished = false;
    void fighters.player.then(
      () => (finished = true),
      () => {},
    );
    const showFirst = async () => {
      if (has(player)) return;
      const first = await playerFirst();
      if (first && !finished) await store([player], [first.webp], { early: true });
    };
    // Before the finished one is stored, and before a pass that cannot finish
    // it ends. What went wrong here goes wrong there too, or does not matter.
    const early = showFirst().catch((error: unknown) => {
      if (finished) console.warn('the first version of the player could not be shown:', error);
    });
    const made = {
      ...fighters,
      player: settleAll([fighters.player, early] as const).then(([sheet]) => sheet),
    };
    const byName = <K extends string, T>(names: readonly K[], made: readonly T[]) =>
      Object.fromEntries(names.map((name, n) => [name, made[n]!])) as Record<K, T>;
    const [sheets, places] = await settleAll([
      settleAll(
        FIGHTER2_SLOTS.map((slot) =>
          stored(made[slot], [FIGHTER2_SHEET_ROLES[slot]], ({ webp }) => [webp]),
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
