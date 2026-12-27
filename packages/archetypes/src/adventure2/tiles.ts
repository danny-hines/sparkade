// What the rules, the room maker and the proof all ask of a room's tiles.
import {
  ADVENTURE2_COLS as COLS,
  ADVENTURE2_ROWS as ROWS,
  type Adventure2Door,
  type Adventure2Room,
  type Adventure2Side,
  type Adventure2World,
} from '@sparkade/shared';

/** World units to a tile. */
export const T = 16;
export const ROOM_W = COLS * T;
export const ROOM_H = ROWS * T;

/** Tiles a second the hero walks. */
export const TILES_A_SECOND = 6;
/** Seconds of air in the other world, under the law of `breath`. */
export const BREATH_S = 9;

/** The middle of a tile, and the tile a place is in. */
export const at = (tile: number): number => tile * T + T / 2;
export const cell = (units: number): number => Math.floor(units / T);
export const tileId = (x: number, y: number): number => y * COLS + x;

export const WAYS: Readonly<Record<Adventure2Side, readonly [number, number]>> = {
  n: [0, -1],
  e: [1, 0],
  s: [0, 1],
  w: [-1, 0],
};

export function tileAt(room: Adventure2Room, w: Adventure2World, x: number, y: number): string {
  if (x < 0 || y < 0 || x >= COLS || y >= ROWS) return '#';
  return room.worlds[w]?.[y]?.[x] ?? '#';
}

/** The two tiles of a door. */
export function doorTiles(door: Adventure2Door): readonly { x: number; y: number }[] {
  return [door.at, door.at + 1].map((n) =>
    door.side === 'e' || door.side === 'w'
      ? { x: door.side === 'e' ? COLS - 1 : 0, y: n }
      : { x: n, y: door.side === 's' ? ROWS - 1 : 0 },
  );
}

export function doorAt(room: Adventure2Room, x: number, y: number): Adventure2Door | undefined {
  if (x > 0 && y > 0 && x < COLS - 1 && y < ROWS - 1) return undefined;
  return room.doors.find((door) => doorTiles(door).some((q) => q.x === x && q.y === y));
}

/** Whether a tile is one of the outer wall's. */
export const isRim = (x: number, y: number): boolean =>
  x <= 0 || y <= 0 || x >= COLS - 1 || y >= ROWS - 1;
