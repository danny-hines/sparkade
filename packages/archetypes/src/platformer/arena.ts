// The boss arena's tiles: the game builds its fight room from them, and the
// server paints that same room (platformer2 painted terrain), so both read
// them from here.
import type { PlatformerSpec, PlatformerTileType } from '@sparkade/shared';
import { platformerWorldScale } from './geometry';

/** The built-in walled room, for a boss with no arena of its own. Heroic
 * framing needs both fighters in its 16-tile-wide view; compact games retain
 * the original 34-tile arena byte-for-byte. */
export function platformerDefaultArenaTiles(worldScale: 1 | 2): string[] {
  const cols = worldScale === 2 ? 20 : 34;
  const rows = 17;
  const tiles: string[] = [];
  for (let y = 0; y < rows; y++) {
    let row = '';
    for (let x = 0; x < cols; x++) {
      const wall = x === 0 || x === cols - 1;
      const floor = y >= rows - 2;
      const plat =
        (y === rows - 6 && x >= 4 && x <= 8) || (y === rows - 6 && x >= cols - 9 && x <= cols - 5);
      row += wall || floor ? '#' : plat ? '=' : '.';
    }
    tiles.push(row);
  }
  return tiles;
}

/** The room a game's boss is fought in: the arena the model authored when it
 * wrote one, else the built-in room at the game's scale. */
export function platformerBossArena(
  spec: Pick<PlatformerSpec, 'boss' | 'playerHeightTiles' | 'platformerScale'>,
): { tiles: string[]; legend: Record<string, PlatformerTileType> } {
  const custom = spec.boss.arena;
  return custom?.tiles?.length
    ? { tiles: custom.tiles, legend: custom.legend }
    : {
        tiles: platformerDefaultArenaTiles(
          platformerWorldScale(spec.playerHeightTiles, spec.platformerScale),
        ),
        legend: { '#': 'solid', '=': 'platform' },
      };
}
