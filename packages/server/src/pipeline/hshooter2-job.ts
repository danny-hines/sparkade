// A V2 horizontal shooter as the job makes it: see painted-job.ts.
import {
  HSHOOTER2_ART_ROLE,
  HSHOOTER2_BOSS_ROLES,
  HSHOOTER2_MUSIC_ROLES,
  hshooter2BackdropRoles,
  hshooter2WallRoles,
} from '@sparkade/shared';
import type { Cave, FarView } from '../assets/hshooter2-walls';
import { firstThenWhole, handedOver, keptParts } from './early-parts';
import {
  hshooter2Manifest,
  mockHShooter2Painting,
  paintHShooter2,
  type HShooter2Paintings,
  type Ship,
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
import type { PaintedGame } from './painted-job';
import { PLACES, PLACE_NAMES, type BossPack, type Cast } from './shooter2-paint';
import type { Shooter2Place } from './shooter2-world';

/** `openEarly`: the game is played before all of it is painted
 * (`hshooter2.openEarly`): the file it is read by is there as soon as level 1 can
 * be flown, through as much of its cave as there is, up to a boss that does not
 * break up yet. */
export const hshooter2Game = (
  openEarly = false,
): PaintedGame<HShooter2World, HShooter2Paintings> => {
  const level1 = handedOver<Cave>();
  return {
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
    paint: (kit) => paintHShooter2(kit, openEarly ? level1.show : undefined),
    mockPainting: mockHShooter2Painting,
    store: async (paintings, store, _has, inPasses = false) => {
      const there: { ship?: Ship; cast?: Cast; boss?: BossPack } = {};
      const caves: Partial<Record<Shooter2Place, Cave>> = {};
      const views: Partial<Record<Shooter2Place, FarView | null>> = {};
      const { keep, all } = keptParts(
        store,
        HSHOOTER2_ART_ROLE,
        () => {
          const { ship, cast, boss } = there;
          const coming = PLACES.filter((place) => !caves[place] || views[place] === undefined);
          if (!ship || !cast || !boss) return null;
          // Levels 2 and 3 are flown through level 1's cave while theirs is not
          // there; nothing stands in for the boss's chamber.
          if (openEarly ? coming.includes('level1') || !caves.boss : coming.length) return null;
          return hshooter2Manifest(ship, cast, boss, caves, views, coming);
        },
        inPasses,
      );
      const keepCave = (place: Shooter2Place, made: Cave, how?: { early: boolean }) =>
        keep(hshooter2WallRoles(PLACE_NAMES[place]), made.pieces, () => (caves[place] = made), how);
      level1.to((soFar) => keepCave('level1', soFar, { early: true }));
      await all([
        paintings.ship.then((made) =>
          keep(['hshooter2Ship'], [made.flown.webp], () => (there.ship = made)),
        ),
        paintings.cast.then((made) =>
          keep(['hshooter2Cast'], [made.webp], () => (there.cast = made)),
        ),
        firstThenWhole(
          paintings.boss,
          openEarly ? paintings.wholeBoss : null,
          (made, how) => keep(HSHOOTER2_BOSS_ROLES, made.webps, () => (there.boss = made), how),
          inPasses,
        ).whole,
        ...PLACES.flatMap((place) => [
          paintings.caves[place].then((made) => keepCave(place, made)),
          paintings.far[place].then((made) =>
            keep(
              hshooter2BackdropRoles(PLACE_NAMES[place]),
              made?.pieces ?? [],
              () => (views[place] = made),
            ),
          ),
        ]),
      ]);
    },
  };
};
