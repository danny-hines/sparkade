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
  if (!response.ok)
    throw new Error(`Hero manifest ${manifestFile} could not be loaded (${response.status})`);
  const json: unknown = await response.json().catch(() => {
    throw new Error(`Hero manifest ${manifestFile} is not valid JSON`);
  });
  const manifest = parseHeroManifest(json);
  const scale = chooseHeroSheetScale(manifest, platformer2HeroTargetPixels(spec));
  const role = PLATFORMER2_HERO_SHEET_ROLES[scale];
  if (!role) throw new Error(`Hero ${manifest.id}: no stored sheet role for scale ${scale}`);
  const sheetFile = GENERATED_GAME_ASSET_FILES[role];
  const sheet = await loadHeroImage(api.assetUrl(gameId, sheetFile));
  checkHeroSheetSize(sheet, manifest, scale, sheetFile);
  return { manifest, sheet, scale };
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
