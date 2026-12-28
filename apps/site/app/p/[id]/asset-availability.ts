import { GENERATED_GAME_ASSET_FILES, PLATFORMER2_TERRAIN_ROLES } from '@sparkade/shared';
import type { RuntimeGameAssetAvailability } from '@sparkade/web/likeness-assets';

/** Which art a shared game has, from the list of its stored files' addresses. */
export function assetAvailability(assets: Record<string, string>): RuntimeGameAssetAvailability {
  const generated = Object.fromEntries(
    Object.entries(GENERATED_GAME_ASSET_FILES).map(([role, filename]) => [
      role,
      Boolean(assets[filename]),
    ]),
  ) as Record<keyof typeof GENERATED_GAME_ASSET_FILES, boolean>;
  return {
    head12: Boolean(assets['head12.png']),
    head12Side: Boolean(assets['head12-side.png']),
    head12Back: Boolean(assets['head12-back.png']),
    head16: Boolean(assets['head16.png']),
    head16Side: Boolean(assets['head16-side.png']),
    head16Back: Boolean(assets['head16-back.png']),
    portrait: Boolean(assets['portrait.png']),
    ...generated,
    // Every level painting ever shared here holds its hazards, so the game must
    // not draw its own over them.
    platformer2TerrainHazards: PLATFORMER2_TERRAIN_ROLES.some((role) => generated[role]),
  };
}
