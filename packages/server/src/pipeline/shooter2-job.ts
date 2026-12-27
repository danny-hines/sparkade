// A V2 vertical shooter as the job makes it: see painted-job.ts.
import {
  SHOOTER2_ART_ROLE,
  SHOOTER2_BOSS_ROLES,
  SHOOTER2_MUSIC_ROLES,
  shooter2GroundRoles,
} from '@sparkade/shared';
import { storedAsMade, type PaintedGame } from './painted-job';
import { settleAll } from './parallel';
import {
  mockShooter2Painting,
  paintShooter2,
  shooter2Manifest,
  type Shooter2Paintings,
} from './shooter2-paint';
import { SHOOTER2_ART_VERSION } from './shooter2-prompts';
import { SHOOTER2_ARCHETYPE } from './shooter2-settings';
import {
  SHOOTER2_WORLD_SCHEMA,
  SHOOTER2_WORLD_VERSION,
  settledWorld,
  shooter2WorldPrompt,
  worldFromDesign,
  type Shooter2World,
} from './shooter2-world';

export const SHOOTER2_GAME: PaintedGame<Shooter2World, Shooter2Paintings> = {
  archetype: SHOOTER2_ARCHETYPE,
  musicFor: 'vertical',
  hasShip: true,
  musicRoles: SHOOTER2_MUSIC_ROLES,
  artVersion: SHOOTER2_ART_VERSION,
  worldVersion: SHOOTER2_WORLD_VERSION,
  worldSchema: SHOOTER2_WORLD_SCHEMA,
  worldPrompt: shooter2WorldPrompt,
  settledWorld,
  worldFromDesign,
  paint: paintShooter2,
  mockPainting: mockShooter2Painting,
  store: async (paintings, store) => {
    const stored = storedAsMade(store);
    const { grounds } = paintings;
    const ground = (place: keyof typeof grounds, name: 'Level1' | 'Level2' | 'Level3' | 'Boss') =>
      stored(grounds[place], shooter2GroundRoles(name), (made) => made?.pieces ?? []);
    const [roll, cast, boss, level1, level2, level3, bossGround] = await settleAll([
      stored(paintings.roll, ['shooter2Roll'], (made) => [made.webp]),
      stored(paintings.cast, ['shooter2Cast'], (made) => [made.webp]),
      stored(paintings.boss, SHOOTER2_BOSS_ROLES, (made) => made.webps),
      ground('level1', 'Level1'),
      ground('level2', 'Level2'),
      ground('level3', 'Level3'),
      ground('boss', 'Boss'),
      // First of all of them: the player sees their ship while its roll is still
      // being painted.
      stored(paintings.ship, ['shooter2Ship'], (made) => [made.standing]),
    ] as const);
    const manifest = shooter2Manifest(roll, cast, boss, {
      level1,
      level2,
      level3,
      boss: bossGround,
    });
    await store([SHOOTER2_ART_ROLE], [Buffer.from(JSON.stringify(manifest))]);
  },
};
