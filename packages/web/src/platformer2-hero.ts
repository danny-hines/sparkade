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
} from '@sparkade/archetypes';
import {
  GENERATED_GAME_ASSET_FILES,
  PLATFORMER2_HERO_MANIFEST_ROLE,
  PLATFORMER2_HERO_SHEET_ROLES,
  type Platformer2Spec,
} from '@sparkade/shared';
import { api } from './api';

/** Load and check the game's own hero; throws a message naming the file. */
export async function loadStoredPlatformer2Hero(
  gameId: string,
  spec: Platformer2Spec,
): Promise<HeroCharacter> {
  const manifestFile = GENERATED_GAME_ASSET_FILES[PLATFORMER2_HERO_MANIFEST_ROLE];
  const response = await fetch(api.assetUrl(gameId, manifestFile)).catch((cause: unknown) => {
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
  const sheetUrl = api.assetUrl(gameId, sheetFile);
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

export interface StoredPlatformer2 {
  /** The registry entry to boot, drawing `hero`. */
  archetype: Archetype;
  hero: HeroCharacter;
  /** Why the game's own hero was replaced by the fallback; null when it loaded. */
  error: Error | null;
}

/** The archetype for a stored platformer2 game, with its own hero or, when
 * that fails (reported through the page's error reporting), the plain-head
 * built-in mannequin. */
export async function loadStoredPlatformer2(
  gameId: string,
  spec: Platformer2Spec,
): Promise<StoredPlatformer2> {
  const loaded = await loadHeroOrBuiltin(() => loadStoredPlatformer2Hero(gameId, spec), {
    fallback: loadBuiltinPlainHero,
  });
  return { archetype: platformer2Archetype(loaded.hero), ...loaded };
}
