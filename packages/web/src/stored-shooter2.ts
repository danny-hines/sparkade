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
  GENERATED_GAME_ASSET_FILES,
  SHOOTER2_ART_ROLE,
  SHOOTER2_BOSS_ROLES,
  shooter2GroundRoles,
  type GeneratedGameAssetRole,
  type Shooter2ArtManifest,
  type Shooter2Ground,
} from '@sparkade/shared';
import { api, type AssetFileName } from './api';

type UrlFor = (filename: AssetFileName) => string;

async function loadArt(urlFor: UrlFor): Promise<Shooter2Art> {
  const url = (role: GeneratedGameAssetRole) => urlFor(GENERATED_GAME_ASSET_FILES[role]);
  const picture = async (role: GeneratedGameAssetRole): Promise<HTMLImageElement> => {
    const image = new Image();
    image.src = url(role);
    await image.decode();
    return image;
  };
  const response = await fetch(url(SHOOTER2_ART_ROLE));
  if (!response.ok) throw new Error(`the list of its art: HTTP ${response.status}`);
  const about = (await response.json()) as Shooter2ArtManifest;
  if (about.version !== 1) throw new Error('its art is of a later version');
  const ground = async (name: Shooter2Ground) => {
    const size = about.grounds[name];
    if (!size) return null;
    const pieces = await Promise.all(shooter2GroundRoles(name).slice(0, size.pieces).map(picture));
    return {
      width: size.width,
      height: size.height,
      pieces: pieces.map((image) => ({ image, height: image.naturalHeight })),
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
  return {
    ship: { image: ship, ...about.roll },
    // A level without its painting keeps the backdrop the game draws.
    flyovers: {
      ...(level1 ? { level1 } : {}),
      ...(level2 ? { level2 } : {}),
      ...(level3 ? { level3 } : {}),
    },
    cast: {
      atlas,
      ...about.cast,
      boss: { ...about.boss, stages },
      ...(boss ? { bossGround: { ...boss, loops: true } } : {}),
    },
  };
}

/** The archetype for a stored shooter2 game, drawing its own art. When that
 * cannot be loaded the game is still played, with a shooter's own drawings.
 * `startAt` opens it at a later level (the number of levels: at the boss). */
export async function storedShooter2Archetype(
  gameId: string,
  urlFor: UrlFor = (filename) => api.assetUrl(gameId, filename),
  startAt = 0,
): Promise<Archetype> {
  try {
    return shooter2Archetype({ ...(await loadArt(urlFor)), startAt });
  } catch (error) {
    console.error(`the painted art of ${gameId} could not be loaded:`, error);
    return runtimeArchetypes.shooter2;
  }
}
