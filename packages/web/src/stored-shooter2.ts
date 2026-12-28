// A stored shooter2 game's painted art: the ship's roll, the cast, the boss and
// the grounds flown over, read by the file that says what is where in them
// (packages/server/src/pipeline/shooter2-paint.ts writes it).
import {
  runtimeArchetypes,
  shooter2Archetype,
  type Archetype,
  type Shooter2Art,
} from '@sparkade/archetypes';
import {
  SHOOTER2_ART_ROLE,
  SHOOTER2_BOSS_ROLES,
  SHOOTER2_GROUNDS,
  shooter2GroundRoles,
  type Shooter2ArtManifest,
  type Shooter2Ground,
} from '@sparkade/shared';
import { api } from './api';
import { KeptPictures, loadArtList, samePictures, samePlace, type UrlFor } from './kept-pictures';

type Flyover = Shooter2Art['flyovers'][string];
const LEVELS = ['level1', 'level2', 'level3'] as const;

/** `coming`: the places that are still being painted. */
async function loadArt(
  urlFor: UrlFor,
  pictures: KeptPictures,
): Promise<{ art: Shooter2Art; coming: ReadonlySet<Shooter2Ground> }> {
  const about = await loadArtList<Shooter2ArtManifest>(urlFor, SHOOTER2_ART_ROLE);
  const picture = (role: Parameters<KeptPictures['load']>[1]) => pictures.load(urlFor, role);
  const ground = async (name: Shooter2Ground): Promise<Flyover | null> => {
    const size = about.grounds[name];
    if (!size) return null;
    const pieces = await Promise.all(shooter2GroundRoles(name).slice(0, size.pieces).map(picture));
    return {
      width: size.width,
      height: size.height,
      pieces: pieces.map((image) => ({ image, height: image.naturalHeight })),
      ...(size.painted ? { painted: size.painted } : {}),
    };
  };
  const [ship, atlas, stages, level1, level2, level3, boss] = await Promise.all([
    picture('shooter2Roll'),
    picture('shooter2Cast'),
    Promise.all(SHOOTER2_BOSS_ROLES.slice(0, about.boss.stages).map(picture)),
    ground('Level1'),
    ground('Level2'),
    ground('Level3'),
    ground('Boss'),
  ]);
  const coming = new Set(about.coming ?? []);
  // A level whose painting is still to come is flown over level 1's; one that
  // could not be painted keeps the backdrop the game draws.
  const first = level1 && { ...level1, painted: undefined };
  const second = level2 ?? (coming.has('Level2') ? first : null);
  const third = level3 ?? (coming.has('Level3') ? first : null);
  return {
    art: {
      ship: { image: ship, ...about.roll },
      flyovers: {
        ...(level1 ? { level1 } : {}),
        ...(second ? { level2: second } : {}),
        ...(third ? { level3: third } : {}),
      },
      cast: {
        atlas,
        ...about.cast,
        boss: { ...about.boss, stages },
        ...(boss ? { bossGround: { ...boss, loops: true } } : {}),
      },
    },
    coming,
  };
}

/** A stored shooter2 game that may still be in the making (`shooter2.openEarly`). */
export interface StoredShooter2 {
  /** Draws the game's own art; when that cannot be loaded the game is still
   * played, with a shooter's own drawings. */
  archetype: Archetype;
  /** Whether a level (0-based, 3 the boss) has its own ground, or never will
   * here. */
  hasLevel(level: number): boolean;
  /** Load what was painted since. A game being played flies it as soon as it
   * can. */
  reload(urlFor: UrlFor): Promise<void>;
}

/** `startAt` opens it at a later level (the number of levels: at the boss). */
export async function storedShooter2(
  gameId: string,
  urlFor: UrlFor = (filename) => api.assetUrl(gameId, filename),
  startAt = 0,
): Promise<StoredShooter2> {
  const pictures = new KeptPictures();
  try {
    const loaded = await loadArt(urlFor, pictures);
    const { art } = loaded;
    let { coming } = loaded;
    return {
      archetype: shooter2Archetype({ ...art, startAt }),
      hasLevel: (level) => !coming.has(SHOOTER2_GROUNDS[level]!),
      reload: async (newUrlFor) => {
        const next = await loadArt(newUrlFor, pictures);
        // The game shares these records and looks into them as it goes on.
        Object.assign(art.ship, next.art.ship);
        const flyovers = art.flyovers as Record<string, Flyover>;
        for (const level of LEVELS) {
          const flown = next.art.flyovers[level];
          if (!flown) delete flyovers[level];
          else if (!samePlace(flyovers[level], flown)) flyovers[level] = flown;
        }
        const { cast } = art;
        const { boss, bossGround } = next.art.cast!;
        if (!samePictures(cast!.boss.stages, boss.stages)) cast!.boss = boss;
        if (bossGround) cast!.bossGround = bossGround;
        ({ coming } = next);
      },
    };
  } catch (error) {
    console.error(`the painted art of ${gameId} could not be loaded:`, error);
    return {
      archetype: runtimeArchetypes.shooter2,
      hasLevel: () => true,
      reload: () => Promise.resolve(),
    };
  }
}

/** The same for a game that is only shown as it stands. */
export const storedShooter2Archetype = async (
  ...game: Parameters<typeof storedShooter2>
): Promise<Archetype> => (await storedShooter2(...game)).archetype;
