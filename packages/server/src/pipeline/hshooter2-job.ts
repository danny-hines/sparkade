// A V2 horizontal shooter as the job makes it: see painted-job.ts.
import {
  HSHOOTER2_ART_ROLE,
  HSHOOTER2_BOSS_ROLES,
  HSHOOTER2_MUSIC_ROLES,
  hshooter2BackdropRoles,
  hshooter2WallRoles,
  type HShooter2Place,
} from '@sparkade/shared';
import {
  hshooter2Manifest,
  mockHShooter2Painting,
  paintHShooter2,
  type HShooter2Paintings,
} from './hshooter2-paint';
import { HSHOOTER2_ART_VERSION } from './hshooter2-prompts';
import { HSHOOTER2_ARCHETYPE } from './hshooter2-settings';
import {
  HSHOOTER2_WORLD_SCHEMA,
  HSHOOTER2_WORLD_VERSION,
  hshooter2WorldPrompt,
  settledWorld,
  worldFromDesign,
  type HShooter2World,
} from './hshooter2-world';
import { storedAsMade, type PaintedGame } from './painted-job';
import { settleAll } from './parallel';
import type { Shooter2Place } from './shooter2-world';

const PLACES: Readonly<Record<Shooter2Place, HShooter2Place>> = {
  level1: 'Level1',
  level2: 'Level2',
  level3: 'Level3',
  boss: 'Boss',
};

export const HSHOOTER2_GAME: PaintedGame<HShooter2World, HShooter2Paintings> = {
  archetype: HSHOOTER2_ARCHETYPE,
  musicFor: 'horizontal',
  hasShip: true,
  musicRoles: HSHOOTER2_MUSIC_ROLES,
  artVersion: HSHOOTER2_ART_VERSION,
  worldVersion: HSHOOTER2_WORLD_VERSION,
  worldSchema: HSHOOTER2_WORLD_SCHEMA,
  worldPrompt: hshooter2WorldPrompt,
  settledWorld,
  worldFromDesign,
  paint: paintHShooter2,
  mockPainting: mockHShooter2Painting,
  store: async (paintings, store) => {
    const stored = storedAsMade(store);
    const cave = (place: Shooter2Place) =>
      stored(paintings.caves[place], hshooter2WallRoles(PLACES[place]), ({ pieces }) => pieces);
    const far = (place: Shooter2Place) =>
      stored(
        paintings.far[place],
        hshooter2BackdropRoles(PLACES[place]),
        (made) => made?.pieces ?? [],
      );
    const [ship, cast, boss, w1, w2, w3, w4, f1, f2, f3, f4] = await settleAll([
      stored(paintings.ship, ['hshooter2Ship'], ({ flown }) => [flown.webp]),
      stored(paintings.cast, ['hshooter2Cast'], (made) => [made.webp]),
      stored(paintings.boss, HSHOOTER2_BOSS_ROLES, (made) => made.webps),
      cave('level1'),
      cave('level2'),
      cave('level3'),
      cave('boss'),
      far('level1'),
      far('level2'),
      far('level3'),
      far('boss'),
    ] as const);
    const manifest = hshooter2Manifest(
      ship,
      cast,
      boss,
      { level1: w1, level2: w2, level3: w3, boss: w4 },
      { level1: f1, level2: f2, level3: f3, boss: f4 },
    );
    await store([HSHOOTER2_ART_ROLE], [Buffer.from(JSON.stringify(manifest))]);
  },
};
