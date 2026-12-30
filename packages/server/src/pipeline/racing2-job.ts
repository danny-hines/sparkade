// A V2 racer as the job makes it: see painted-job.ts.
import {
  RACING2_ART_ROLE,
  RACING2_MUSIC_ROLES,
  RACING2_PICTURE_ROLES,
  RACING2_RACES,
  RACING2_SKY_ROLES,
  type DesignDoc,
  type Racing2Race,
  type Racing2Sky,
} from '@sparkade/shared';
import { storedAsMade, type PaintedGame } from './painted-job';
import { settleAll } from './parallel';
import {
  mockRacing2Painting,
  packagedPictures,
  paintRacing2,
  racing2Manifest,
  seedsOf,
  standIns,
  type Racing2Paintings,
} from './racing2-paint';
import { RACING2_ART_VERSION } from './racing2-prompts';
import { RACING2_ARCHETYPE } from './racing2-settings';
import type { Racing2Ask } from './racing2-asked';
import {
  RACING2_WORLD_VERSION,
  racing2WorldPrompt,
  racing2WorldSchema,
  settledWorld,
  worldFromDesign,
  type Racing2World,
} from './racing2-world';

/** `asked`: what the player asked for, which the world keeps to. `lit`: told what
 * the painted sky of a race is like, as soon as it is stored.
 * `openEarly`: the game is raced before all of it is painted
 * (`racing2.openEarly`), so the file it is read by is there as soon as race 1
 * is, and is written again with the sky of each later race. */
export const racing2Game = (
  design: Pick<DesignDoc, 'title'>,
  asked: Racing2Ask,
  lit?: (race: Racing2Race, sky: Racing2Sky) => void,
  openEarly = false,
): PaintedGame<Racing2World, Racing2Paintings> => ({
  archetype: RACING2_ARCHETYPE,
  musicFor: 'race',
  musicRoles: RACING2_MUSIC_ROLES,
  hasShip: false,
  artVersion: RACING2_ART_VERSION,
  worldVersion: RACING2_WORLD_VERSION,
  worldSchema: racing2WorldSchema(asked),
  worldPrompt: (made) => racing2WorldPrompt(made, asked),
  settledWorld: (answer, made) => settledWorld(answer, made, asked),
  worldFromDesign: (made) => worldFromDesign(made, asked),
  paint: paintRacing2,
  mockPainting: mockRacing2Painting,
  store: async ({ world, racers, surfaces, props, things, towers, skies }, store, has) => {
    const stored = storedAsMade(store);
    const { bits, pad } = packagedPictures();
    const others = standIns(world.place);
    /** What lies over the picture of the racers, if any. */
    const beside = world.ride === 'swimmer' ? 'depths' : 'wheels';
    const there: Partial<Record<Racing2Race, Racing2Sky>> = {};
    const views = RACING2_RACES.map((race) =>
      stored(skies[race], [RACING2_SKY_ROLES[race]], ({ webp }) => [webp]).then(({ about }) => {
        lit?.(race, about);
        there[race] = about;
      }),
    );
    // What every race is raced in.
    const shared = settleAll([
      stored(
        racers,
        [RACING2_PICTURE_ROLES.racers, RACING2_PICTURE_ROLES[beside]],
        ({ webp, [beside]: map }) => (map ? [webp, map] : [webp]),
      ),
      ...surfaces.map(({ picture, made }) => {
        // Stored again under each name it stands in for.
        const roles = [
          picture,
          ...others.flatMap(([name, from]) => (from === picture ? [name] : [])),
        ];
        return stored(
          made,
          roles.map((name) => RACING2_PICTURE_ROLES[name]),
          (webp) => roles.map(() => webp),
        );
      }),
      stored(props, [RACING2_PICTURE_ROLES.props], (webp) => [webp]),
      stored(things, [RACING2_PICTURE_ROLES.things], (made) => (made ? [made.webp] : [])),
      stored(towers, [RACING2_PICTURE_ROLES.towers], (webp) => (webp ? [webp] : [])),
      store([RACING2_PICTURE_ROLES.bits, RACING2_PICTURE_ROLES.pad], [bits, pad]),
    ] as const).then(async ([{ sheet }]) => ({
      sheet,
      own: { things: await things, towers: !!(await towers) },
    }));
    /** Writes the file it is read by, with the skies there are. */
    const list = async (): Promise<void> => {
      const { level1, ...later } = there;
      const { sheet, own } = await shared;
      const manifest = racing2Manifest(
        world,
        sheet,
        { level1: level1!, ...later },
        seedsOf(design),
        own,
      );
      const early = !later.level2 || !later.level3;
      await store([RACING2_ART_ROLE], [Buffer.from(JSON.stringify(manifest))], { early });
    };
    if (!openEarly) {
      await settleAll([shared, ...views]);
      return list();
    }
    // A cloud job's pass starts from what the one before it stored: those skies
    // are waited for, so that the file never says less than it did.
    const [, ...later] = views;
    const known = views.filter((_, n) => !n || has(RACING2_SKY_ROLES[RACING2_RACES[n]!]));
    let listed = settleAll([shared, ...known]).then(list);
    const again = later.map((sky) => sky.then(() => (listed = listed.then(list))));
    await settleAll([shared, ...views, listed, ...again]);
  },
});
