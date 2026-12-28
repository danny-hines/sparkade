// A stored hshooter2 game's painted art: the ship, the cast, the boss, the
// caves flown through and what lies behind them, read by the file that says
// what is where in them (packages/server/src/pipeline/hshooter2-paint.ts
// writes it).
import {
  hshooter2Archetype,
  runtimeArchetypes,
  type Archetype,
  type HShooter2Art,
} from '@sparkade/archetypes';
import {
  HSHOOTER2_ART_ROLE,
  HSHOOTER2_BOSS_ROLES,
  HSHOOTER2_PLACES,
  hshooter2BackdropRoles,
  hshooter2WallRoles,
  type GeneratedGameAssetRole,
  type HShooter2ArtManifest,
  type HShooter2Place,
  type PaintedPlace,
} from '@sparkade/shared';
import { api } from './api';
import { KeptPictures, loadArtList, samePictures, samePlace, type UrlFor } from './kept-pictures';

type Caves = HShooter2Art['caves'];
type Views = HShooter2Art['backdrops'];
const PLACES = ['level1', 'level2', 'level3', 'boss'] as const satisfies readonly (keyof Caves)[];

/** `coming`: the places that are still being painted. */
async function loadArt(
  urlFor: UrlFor,
  pictures: KeptPictures,
): Promise<{ art: HShooter2Art; coming: ReadonlySet<HShooter2Place> }> {
  const about = await loadArtList<HShooter2ArtManifest>(urlFor, HSHOOTER2_ART_ROLE);
  const picture = (role: GeneratedGameAssetRole) => pictures.load(urlFor, role);
  const strip = async (
    { width, height, pieces: count, painted }: PaintedPlace,
    roles: readonly GeneratedGameAssetRole[],
  ) => {
    const pieces = await Promise.all(roles.slice(0, count).map(picture));
    return {
      width,
      height,
      pieces: pieces.map((image) => ({ image, width: image.naturalWidth })),
      ...(painted ? { painted } : {}),
    };
  };
  const cave = async (place: HShooter2Place) => {
    const walls = about.walls[place];
    if (!walls) return null;
    return { ...(await strip(walls, hshooter2WallRoles(place))), rock: walls.rock };
  };
  // What lies far behind is only looked at: a game without one is dark there.
  const far = async (place: HShooter2Place) => {
    const size = about.backdrops[place];
    return size ? strip(size, hshooter2BackdropRoles(place)).catch(() => null) : null;
  };
  const [ship, atlas, stages, c1, c2, c3, c4, f1, f2, f3, f4] = await Promise.all([
    picture('hshooter2Ship'),
    picture('hshooter2Cast'),
    Promise.all(HSHOOTER2_BOSS_ROLES.slice(0, about.boss.stages).map(picture)),
    cave('Level1'),
    cave('Level2'),
    cave('Level3'),
    cave('Boss'),
    far('Level1'),
    far('Level2'),
    far('Level3'),
    far('Boss'),
  ]);
  if (!c1 || !c4) throw new Error('its first cave or its last is not painted');
  // A level whose painting is still to come is flown in level 1's cave, or
  // before what lies behind that.
  const first = { ...c1, painted: undefined };
  const coming = new Set(about.coming ?? []);
  const second = f2 ?? (coming.has('Level2') ? f1 : null);
  const third = f3 ?? (coming.has('Level3') ? f1 : null);
  return {
    art: {
      ship: { image: ship, ...about.ship },
      cast: { atlas, ...about.cast, boss: { ...about.boss, stages } },
      caves: { level1: c1, level2: c2 ?? first, level3: c3 ?? first, boss: c4 },
      backdrops: {
        ...(f1 ? { level1: f1 } : {}),
        ...(second ? { level2: second } : {}),
        ...(third ? { level3: third } : {}),
        ...(f4 ? { boss: f4 } : {}),
      },
    },
    coming,
  };
}

/** A stored hshooter2 game that may still be in the making
 * (`hshooter2.openEarly`). */
export interface StoredHShooter2 {
  /** Draws the game's own art; when that cannot be loaded the game is still
   * played, as the horizontal shooter it was designed as. */
  archetype: Archetype;
  /** Whether a level (0-based, 3 the boss) has its own cave and view, or never
   * will here. */
  hasLevel(level: number): boolean;
  /** Load what was painted since. A game being played flies through it as soon
   * as it can. */
  reload(urlFor: UrlFor): Promise<void>;
}

/** `startAt` opens it at a later level (the number of levels: at the boss). */
export async function storedHShooter2(
  gameId: string,
  urlFor: UrlFor = (filename) => api.assetUrl(gameId, filename),
  startAt = 0,
): Promise<StoredHShooter2> {
  const pictures = new KeptPictures();
  try {
    const loaded = await loadArt(urlFor, pictures);
    const { art } = loaded;
    let { coming } = loaded;
    return {
      archetype: hshooter2Archetype({ ...art, startAt }),
      hasLevel: (level) => !coming.has(HSHOOTER2_PLACES[level]!),
      reload: async (newUrlFor) => {
        const next = await loadArt(newUrlFor, pictures);
        // The game shares these records and looks into them as it goes on.
        const caves = art.caves as { -readonly [Place in keyof Caves]: Caves[Place] };
        const views = art.backdrops as { -readonly [Place in keyof Views]: Views[Place] };
        for (const place of PLACES) {
          if (!samePlace(caves[place], next.art.caves[place])) caves[place] = next.art.caves[place];
          const view = next.art.backdrops[place];
          if (view) views[place] = view;
          else delete views[place];
        }
        const { boss } = next.art.cast;
        if (!samePictures(art.cast.boss.stages, boss.stages)) art.cast.boss = boss;
        ({ coming } = next);
      },
    };
  } catch (error) {
    console.error(`the painted art of ${gameId} could not be loaded:`, error);
    return {
      archetype: runtimeArchetypes.hshooter2,
      hasLevel: () => true,
      reload: () => Promise.resolve(),
    };
  }
}

/** The same for a game that is only shown as it stands. */
export const storedHShooter2Archetype = async (
  ...game: Parameters<typeof storedHShooter2>
): Promise<Archetype> => (await storedHShooter2(...game)).archetype;
