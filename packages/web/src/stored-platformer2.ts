// The one static entry point to a stored platformer2 game's hero. The loader
// (./platformer2-hero, with the platformer2 code and built-in sheets) is
// imported on demand, so games of every other archetype never fetch it.
import type { Archetype } from '@sparkade/archetypes';
import type { Platformer2Spec } from '@sparkade/shared';
import type { AssetFileName, GameAssetAvailability } from './api';

/** The archetype for a stored platformer2 game: drawing its own hero, or,
 * when that cannot load, the reported plain-head built-in mannequin. */
export async function storedPlatformer2Archetype(
  gameId: string,
  spec: Platformer2Spec,
  assets?: Partial<GameAssetAvailability>,
): Promise<Archetype> {
  return (await storedPlatformer2(gameId, spec, undefined, assets)).archetype;
}

/** The same, with `reload` and `reloadTerrain`: load the stored hero, or the
 * levels' painted terrain, again from these URLs when that art changed after
 * the game was opened (see late-art.ts). */
export async function storedPlatformer2(
  gameId: string,
  spec: Platformer2Spec,
  assetUrlFor?: (filename: AssetFileName) => string,
  /** The game's listed assets: its painted terrain is loaded when given. */
  assets?: Partial<GameAssetAvailability>,
): Promise<{
  archetype: Archetype;
  reload(assetUrlFor: (filename: AssetFileName) => string): Promise<void>;
  reloadTerrain(
    assets: Partial<GameAssetAvailability> | undefined,
    assetUrlFor: (filename: AssetFileName) => string,
  ): Promise<void>;
}> {
  const { loadStoredPlatformer2 } = await import('./platformer2-hero');
  const { archetype, reload, reloadTerrain } = await loadStoredPlatformer2(
    gameId,
    spec,
    assetUrlFor,
    assets,
  );
  return { archetype, reload, reloadTerrain };
}
