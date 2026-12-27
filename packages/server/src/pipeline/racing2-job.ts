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
import {
  RACING2_WORLD_SCHEMA,
  RACING2_WORLD_VERSION,
  racing2WorldPrompt,
  settledWorld,
  worldFromDesign,
  type Racing2World,
} from './racing2-world';

/** `lit`: told what the painted sky of a race is like, as soon as it is stored. */
export const racing2Game = (
  design: Pick<DesignDoc, 'title'>,
  lit?: (race: Racing2Race, sky: Racing2Sky) => void,
): PaintedGame<Racing2World, Racing2Paintings> => ({
  archetype: RACING2_ARCHETYPE,
  musicFor: 'race',
  musicRoles: RACING2_MUSIC_ROLES,
  hasShip: false,
  artVersion: RACING2_ART_VERSION,
  worldVersion: RACING2_WORLD_VERSION,
  worldSchema: RACING2_WORLD_SCHEMA,
  worldPrompt: racing2WorldPrompt,
  settledWorld,
  worldFromDesign,
  paint: paintRacing2,
  mockPainting: mockRacing2Painting,
  store: async ({ world, racers, surfaces, props, skies }, store) => {
    const stored = storedAsMade(store);
    const { bits, pad } = packagedPictures();
    const others = standIns(world.place);
    const [{ sheet }, views] = await settleAll([
      stored(
        racers,
        [RACING2_PICTURE_ROLES.racers, RACING2_PICTURE_ROLES.wheels],
        ({ webp, wheels }) => (wheels ? [webp, wheels] : [webp]),
      ),
      settleAll(
        RACING2_RACES.map((race) =>
          stored(skies[race], [RACING2_SKY_ROLES[race]], ({ webp }) => [webp]).then((view) => {
            lit?.(race, view.about);
            return view;
          }),
        ),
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
      store([RACING2_PICTURE_ROLES.bits, RACING2_PICTURE_ROLES.pad], [bits, pad]),
    ] as const);
    const about = Object.fromEntries(
      RACING2_RACES.map((race, n) => [race, views[n]!.about]),
    ) as Record<Racing2Race, Racing2Sky>;
    const manifest = racing2Manifest(world, sheet, about, seedsOf(design));
    await store([RACING2_ART_ROLE], [Buffer.from(JSON.stringify(manifest))]);
  },
});
