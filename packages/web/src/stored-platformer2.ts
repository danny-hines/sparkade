// The one static entry point to a stored platformer2 game's hero. The loader
// (./platformer2-hero, with the platformer2 code and built-in sheets) is
// imported on demand, so games of every other archetype never fetch it.
import type { Archetype } from '@sparkade/archetypes';
import type { Platformer2Spec } from '@sparkade/shared';

/** The archetype for a stored platformer2 game: drawing its own hero, or,
 * when that cannot load, the reported plain-head built-in mannequin. */
export async function storedPlatformer2Archetype(
  gameId: string,
  spec: Platformer2Spec,
): Promise<Archetype> {
  const { loadStoredPlatformer2 } = await import('./platformer2-hero');
  return (await loadStoredPlatformer2(gameId, spec)).archetype;
}
