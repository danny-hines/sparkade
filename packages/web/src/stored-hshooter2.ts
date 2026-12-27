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
  GENERATED_GAME_ASSET_FILES,
  HSHOOTER2_ART_ROLE,
  HSHOOTER2_BOSS_ROLES,
  hshooter2BackdropRoles,
  hshooter2WallRoles,
  type GeneratedGameAssetRole,
  type HShooter2ArtManifest,
  type HShooter2Place,
} from '@sparkade/shared';
import { api, type AssetFileName } from './api';

type UrlFor = (filename: AssetFileName) => string;

async function loadArt(urlFor: UrlFor): Promise<HShooter2Art> {
  const url = (role: GeneratedGameAssetRole) => urlFor(GENERATED_GAME_ASSET_FILES[role]);
  const picture = async (role: GeneratedGameAssetRole): Promise<HTMLImageElement> => {
    const image = new Image();
    image.src = url(role);
    await image.decode();
    return image;
  };
  const response = await fetch(url(HSHOOTER2_ART_ROLE));
  if (!response.ok) throw new Error(`the list of its art: HTTP ${response.status}`);
  const about = (await response.json()) as HShooter2ArtManifest;
  if (about.version !== 1) throw new Error('its art is of a later version');
  const strip = async (
    { width, height, pieces: count }: { width: number; height: number; pieces: number },
    roles: readonly GeneratedGameAssetRole[],
  ) => {
    const pieces = await Promise.all(roles.slice(0, count).map(picture));
    return {
      width,
      height,
      pieces: pieces.map((image) => ({ image, width: image.naturalWidth })),
    };
  };
  const cave = async (place: HShooter2Place) => ({
    ...(await strip(about.walls[place], hshooter2WallRoles(place))),
    rock: about.walls[place].rock,
  });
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
  return {
    ship: { image: ship, ...about.ship },
    cast: { atlas, ...about.cast, boss: { ...about.boss, stages } },
    caves: { level1: c1, level2: c2, level3: c3, boss: c4 },
    backdrops: {
      ...(f1 ? { level1: f1 } : {}),
      ...(f2 ? { level2: f2 } : {}),
      ...(f3 ? { level3: f3 } : {}),
      ...(f4 ? { boss: f4 } : {}),
    },
  };
}

/** The archetype for a stored hshooter2 game, drawing its own art. When that
 * cannot be loaded the game is still played, as the horizontal shooter it was
 * designed as. `startAt` opens it at a later level (the number of levels: at
 * the boss). */
export async function storedHShooter2Archetype(
  gameId: string,
  urlFor: UrlFor = (filename) => api.assetUrl(gameId, filename),
  startAt = 0,
): Promise<Archetype> {
  try {
    return hshooter2Archetype({ ...(await loadArt(urlFor)), startAt });
  } catch (error) {
    console.error(`the painted art of ${gameId} could not be loaded:`, error);
    return runtimeArchetypes.hshooter2;
  }
}
