// A V2 vertical shooter as the job makes it: see painted-job.ts.
import {
  SHOOTER2_ART_ROLE,
  SHOOTER2_BOSS_ROLES,
  SHOOTER2_MUSIC_ROLES,
  shooter2GroundRoles,
} from '@sparkade/shared';
import type { Ground } from '../assets/shooter2-ground';
import { firstThenWhole, handedOver, keptParts } from './early-parts';
import type { PaintedGame } from './painted-job';
import { settleAll } from './parallel';
import {
  PLACES,
  PLACE_NAMES,
  mockShooter2Painting,
  paintShooter2,
  shooter2Manifest,
  type BossPack,
  type Cast,
  type Roll,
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
  type Shooter2Place,
  type Shooter2World,
} from './shooter2-world';

/** `openEarly`: the game is played before all of it is painted
 * (`shooter2.openEarly`): the file it is read by is there as soon as level 1 can
 * be flown, over as much of its ground as there is, by a ship the computer turns
 * if its roll is late, up to a boss that does not break up yet. */
export const shooter2Game = (openEarly = false): PaintedGame<Shooter2World, Shooter2Paintings> => {
  const level1 = handedOver<Ground>();
  return {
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
    paint: (kit) => paintShooter2(kit, openEarly ? level1.show : undefined),
    mockPainting: mockShooter2Painting,
    store: async (paintings, store, _has, inPasses = false) => {
      const there: { roll?: Roll; cast?: Cast; boss?: BossPack } = {};
      const grounds: Partial<Record<Shooter2Place, Ground | null>> = {};
      const { keep, all } = keptParts(
        store,
        SHOOTER2_ART_ROLE,
        () => {
          const { roll, cast, boss } = there;
          const coming = PLACES.filter((place) => grounds[place] === undefined);
          if (!roll || !cast || !boss) return null;
          if (openEarly ? coming.includes('level1') : coming.length) return null;
          return shooter2Manifest(roll, cast, boss, grounds, coming);
        },
        inPasses,
      );
      const keepGround = (place: Shooter2Place, made: Ground | null, how?: { early: boolean }) =>
        keep(
          shooter2GroundRoles(PLACE_NAMES[place]),
          made?.pieces ?? [],
          () => (grounds[place] = made),
          how,
        );
      const ground = (place: Shooter2Place) =>
        paintings.grounds[place].then((made) => keepGround(place, made));

      const cast = paintings.cast.then((made) =>
        keep(['shooter2Cast'], [made.webp], () => (there.cast = made)),
      );
      const boss = firstThenWhole(
        paintings.boss,
        openEarly ? paintings.wholeBoss : null,
        (made, how) => keep(SHOOTER2_BOSS_ROLES, made.webps, () => (there.boss = made), how),
        inPasses,
      );
      const started = new Promise<void>((resolve) =>
        level1.to(async (soFar) => {
          await keepGround('level1', soFar, { early: true });
          resolve();
        }),
      );
      const wholeGround = ground('level1');
      const roll = firstThenWhole(
        paintings.roll,
        openEarly
          ? async () => {
              // The painted one is worth waiting for while something else is
              // waited for as well.
              await settleAll([cast, boss.first, Promise.race([started, wholeGround])]);
              return there.roll ? null : paintings.turnedRoll();
            }
          : null,
        (made, how) => keep(['shooter2Roll'], [made.webp], () => (there.roll = made), how),
        inPasses,
      );
      await all([
        // First of all of them: the player sees their ship while its roll is
        // still being painted.
        paintings.ship.then((made) => keep(['shooter2Ship'], [made.standing], () => {})),
        roll.whole,
        cast,
        boss.whole,
        wholeGround,
        ground('level2'),
        ground('level3'),
        ground('boss'),
      ]);
    },
  };
};
