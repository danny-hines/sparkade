// The one static entry point to a stored platformer2 game's hero. The loader
// (./platformer2-hero, with the platformer2 code and built-in sheets) is
// imported on demand, so games of every other archetype never fetch it.
import type { Archetype } from '@sparkade/archetypes';
import type { Platformer2Spec } from '@sparkade/shared';
import type { AssetFileName } from './api';

/** The archetype for a stored platformer2 game: drawing its own hero, or,
 * when that cannot load, the reported plain-head built-in mannequin. */
export async function storedPlatformer2Archetype(
  gameId: string,
  spec: Platformer2Spec,
): Promise<Archetype> {
  return (await storedPlatformer2(gameId, spec)).archetype;
}

/** The same, with `reload`: load the stored hero again from these URLs when
 * its art changed after the game was opened (see late-art.ts). */
export async function storedPlatformer2(
  gameId: string,
  spec: Platformer2Spec,
  assetUrlFor?: (filename: AssetFileName) => string,
): Promise<{
  archetype: Archetype;
  reload(assetUrlFor: (filename: AssetFileName) => string): Promise<void>;
}> {
  const { loadStoredPlatformer2 } = await import('./platformer2-hero');
  const { archetype, reload } = await loadStoredPlatformer2(gameId, spec, assetUrlFor);
  return { archetype, reload };
}
