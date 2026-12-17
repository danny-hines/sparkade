// A stored platformer2 game's hero, read from the game's own assets: its
// manifest (platformer2-hero.json) and the flat sheet for the scale nearest
// today's hero height. Shared by the play screen, the library demo and the dev
// playtest page. The screens import this module lazily, so games of every other
// archetype never load the platformer2 code or its built-in sheets.
//
// Anything wrong with the hero (missing, truncated or undecodable file, a
// manifest the parser rejects, a sheet smaller than the manifest needs) is
// reported with its name and the game plays the plain-head built-in mannequin
// instead: never a blank hero, and never the dev built-in's magenta head.
import {
  checkHeroSheetSize,
  chooseHeroSheetScale,
  loadBuiltinPlainHero,
  loadHeroImage,
  loadHeroOrBuiltin,
  parseHeroManifest,
  platformer2Archetype,
  platformer2HeroTargetPixels,
  type Archetype,
  type HeroCharacter,
  type HeroManifest,
  type PaintedTerrainPicture,
  type PaintedTerrainSource,
} from '@sparkade/archetypes';
import {
  GENERATED_GAME_ASSET_FILES,
  PLATFORMER2_HERO_MANIFEST_ROLE,
  PLATFORMER2_HERO_SHEET_ROLES,
  PLATFORMER2_TERRAIN_ROLES,
  type Platformer2Spec,
} from '@sparkade/shared';
import { api, type AssetFileName, type GameAssetAvailability } from './api';

/** Load and check the game's own hero; throws a message naming the file.
 * `assetUrlFor` gives a stored file's URL (default: the game's asset URL). */
export async function loadStoredPlatformer2Hero(
  gameId: string,
  spec: Platformer2Spec,
  assetUrlFor: (filename: AssetFileName) => string = (filename) => api.assetUrl(gameId, filename),
): Promise<HeroCharacter> {
  const manifestFile = GENERATED_GAME_ASSET_FILES[PLATFORMER2_HERO_MANIFEST_ROLE];
  const response = await fetch(assetUrlFor(manifestFile)).catch((cause: unknown) => {
    throw new Error(
      `Hero manifest ${manifestFile} could not be loaded: ${cause instanceof Error ? cause.message : String(cause)}`,
    );
  });
  if (!response.ok) throw new Error(`Hero manifest ${manifestFile} ${await httpFailure(response)}`);
  const json: unknown = await response.json().catch(() => {
    throw new Error(`Hero manifest ${manifestFile} is not valid JSON`);
  });
  let manifest: HeroManifest;
  try {
    manifest = parseHeroManifest(json);
  } catch (cause) {
    throw new Error(
      `Hero manifest ${manifestFile} is invalid: ${reason(cause).replace(/^Hero manifest: /, '')}`,
    );
  }
  const scale = chooseHeroSheetScale(manifest, platformer2HeroTargetPixels(spec));
  const role = PLATFORMER2_HERO_SHEET_ROLES[scale];
  if (!role) throw new Error(`Hero ${manifest.id}: no stored sheet role for scale ${scale}`);
  const sheetFile = GENERATED_GAME_ASSET_FILES[role];
  const sheetUrl = assetUrlFor(sheetFile);
  const sheet = await loadHeroImage(sheetUrl).catch(async (cause: unknown) => {
    throw await sheetLoadError(sheetFile, sheetUrl, cause);
  });
  checkHeroSheetSize(sheet, manifest, scale, sheetFile);
  return { manifest, sheet, scale };
}

const reason = (cause: unknown): string =>
  cause instanceof Error ? cause.message || cause.name : String(cause);

/** Why a sheet failed to decode. An image element reports a missing file and
 * a damaged one alike ("cannot be decoded"), so only after a failure the sheet
 * is requested once more for its HTTP status: a 404 is reported as not found,
 * any other error status as such, and only a file that is served but will not
 * decode as undecodable. The normal path downloads the sheet once. */
async function sheetLoadError(sheetFile: string, url: string, cause: unknown): Promise<Error> {
  // loadHeroImage's own message already names the URL; keep only its cause.
  const why = reason(cause).replace(/^Hero sheet .* could not be loaded: /, '');
  const response = await fetch(url, { cache: 'no-store' }).catch(() => null);
  if (!response) return new Error(`Hero sheet ${sheetFile} could not be loaded: ${why}`);
  if (!response.ok) return new Error(`Hero sheet ${sheetFile} ${await httpFailure(response)}`);
  void response.body?.cancel();
  return new Error(`Hero sheet ${sheetFile} is served but cannot be decoded: ${why}`);
}

/** "was not found (HTTP 404: <server's reason>)" or "could not be loaded (HTTP
 * <status>...)". The server answers 404 both for a missing file and for one
 * that fails its integrity check; its short JSON reason is kept when given. */
async function httpFailure(response: Response): Promise<string> {
  const body: unknown = await response.json().catch(() => null);
  const error =
    body && typeof body === 'object' && typeof (body as { error?: unknown }).error === 'string'
      ? `: ${(body as { error: string }).error.slice(0, 80)}`
      : '';
  return response.status === 404
    ? `was not found (HTTP 404${error})`
    : `could not be loaded (HTTP ${response.status}${error})`;
}

/** The game's painted terrain, for the levels whose painting is listed in
 * `assets` and loads: a level without one (or whose picture fails) draws its
 * tiles. Every listed painting is loaded before this resolves, so level 1
 * never opens on tiles and changes to a painting later. */
export async function loadStoredPlatformer2Terrain(
  gameId: string,
  assets: Partial<GameAssetAvailability> | undefined,
  assetUrlFor: (filename: AssetFileName) => string = (filename) => api.assetUrl(gameId, filename),
): Promise<PaintedTerrainSource | undefined> {
  const pictures: (PaintedTerrainPicture | null)[] = await Promise.all(
    PLATFORMER2_TERRAIN_ROLES.map(async (role) => {
      if (!assets?.[role]) return null;
      try {
        const image = await loadHeroImage(assetUrlFor(GENERATED_GAME_ASSET_FILES[role]));
        const { width, height } = image as HTMLImageElement;
        return { image, width, height, hazards: assets.platformer2TerrainHazards === true };
      } catch (cause) {
        console.warn(
          `Painted terrain ${GENERATED_GAME_ASSET_FILES[role]} was not used: ${reason(cause)}`,
        );
        return null;
      }
    }),
  );
  return pictures.some(Boolean) ? (levelIndex) => pictures[levelIndex] ?? null : undefined;
}

export interface StoredPlatformer2 {
  /** The registry entry to boot, drawing `hero`. */
  archetype: Archetype;
  hero: HeroCharacter;
  /** Why the game's own hero was replaced by the fallback; null when it loaded. */
  error: Error | null;
  /** Load the stored hero again (its art was finished after the game was
   * opened) from these URLs. A running game shows it from its next level
   * start; a hero that cannot be loaded leaves the current one. */
  reload(assetUrlFor: (filename: AssetFileName) => string): Promise<void>;
  /** Load the painted terrain again for these listed assets (a level's
   * painting was stored after the game was opened). A running game draws
   * it from that level's start. */
  reloadTerrain(
    assets: Partial<GameAssetAvailability> | undefined,
    assetUrlFor: (filename: AssetFileName) => string,
  ): Promise<void>;
}

/** The archetype for a stored platformer2 game, with its own hero or, when
 * that fails (reported through the page's error reporting), the plain-head
 * built-in mannequin. */
export async function loadStoredPlatformer2(
  gameId: string,
  spec: Platformer2Spec,
  assetUrlFor?: (filename: AssetFileName) => string,
  /** The game's listed assets: its painted terrain is loaded when given. */
  assets?: Partial<GameAssetAvailability>,
): Promise<StoredPlatformer2> {
  const [loaded, firstTerrain] = await Promise.all([
    loadHeroOrBuiltin(() => loadStoredPlatformer2Hero(gameId, spec, assetUrlFor), {
      fallback: loadBuiltinPlainHero,
    }),
    loadStoredPlatformer2Terrain(gameId, assets, assetUrlFor),
  ]);
  let hero = loaded.hero;
  let terrain = firstTerrain;
  return {
    archetype: platformer2Archetype(
      () => hero,
      (levelIndex) => terrain?.(levelIndex) ?? null,
    ),
    ...loaded,
    reloadTerrain: async (listed, urlFor) => {
      terrain = await loadStoredPlatformer2Terrain(gameId, listed, urlFor);
    },
    reload: async (urlFor) => {
      try {
        hero = await loadStoredPlatformer2Hero(gameId, spec, urlFor);
      } catch {
        // Keep the hero the game already draws.
      }
    },
  };
}
