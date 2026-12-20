// The fallback hero for stored platformer2 games: the built-in mannequin with a
// plain, featureless head in its own body greys (never the dev built-in's
// magenta ball). Same cells and manifest as the dev built-in hero.
import { BUILTIN_HERO_MANIFEST } from './builtin-hero.generated';
import { BUILTIN_PLAIN_HERO_SHEET } from './builtin-hero-plain.generated';
import { checkHeroSheetSize, loadHeroImage } from './load';
import type { HeroCharacter } from './manifest';

/** The plain-head mannequin with its sheet loaded and checked. */
export async function loadBuiltinPlainHero(): Promise<HeroCharacter> {
  const sheet = await loadHeroImage(BUILTIN_PLAIN_HERO_SHEET);
  checkHeroSheetSize(sheet, BUILTIN_HERO_MANIFEST, 1, 'built-in (plain head)');
  return { manifest: BUILTIN_HERO_MANIFEST, sheet, scale: 1 };
}

/** The plain-head mannequin's manifest and sheet as a data URL, for writing it
 * into a game as that game's own hero (scripts/platformer2-handmade-game.mts). */
export const BUILTIN_PLAIN_HERO = {
  manifest: BUILTIN_HERO_MANIFEST,
  sheetDataUrl: BUILTIN_PLAIN_HERO_SHEET,
} as const;
