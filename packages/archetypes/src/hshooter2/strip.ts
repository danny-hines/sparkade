// The long pictures a V2 horizontal shooter flies past: a level's painted cave,
// and what lies far behind it. Both are kept in pieces, since a graphics chip
// takes no picture that wide, at two pixels to a world unit, which is what the
// canvas has: none is ever scaled as it is drawn.
import type { CaveGap, CaveWalls } from './cave';

/** Pixels to a world unit in every painted picture of the game. */
export const STRIP_SCALE = 2;
/** Units painted past the top and the bottom of the screen, for when it
 * shakes. */
export const STRIP_BLEED = 8;

/** The most units painted rock reaches past the rock the ship runs into. */
const PAINT_REACH = 5;

export interface SideStrip {
  /** From left to right. Each is as tall as the painting. */
  pieces: readonly { image: CanvasImageSource; width: number }[];
  /** In pixels. */
  width: number;
  height: number;
  /** How much of its width, from the left, stays as it is when the rest of it is
   * painted (`PaintedPlace.painted`). */
  painted?: number;
}

/** Draws the part of `strip` from `at` units on that a view `view` units wide
 * shows, on a canvas whose unit is a world unit and whose left edge is 0. It
 * moves by whole pixels: between two, a Pi's graphics chip leaves a dark
 * hairline where one piece meets the next. `loops` draws it round and round.
 * `bare` says what part of a stretch holds nothing to draw: on a cabinet's small
 * graphics chip most of the cost of a cave is the open air in it. */
export function drawStrip(
  ctx: CanvasRenderingContext2D,
  strip: SideStrip,
  at: number,
  view: number,
  {
    loops = false,
    bare,
  }: { loops?: boolean; bare?: (x: number, w: number) => CaveGap | null } = {},
): void {
  const from = Math.round(at * STRIP_SCALE) / STRIP_SCALE;
  const lap = strip.width / STRIP_SCALE;
  let left = loops ? -(((from % lap) + lap) % lap) : -from;
  const start = -STRIP_BLEED;
  const end = view + STRIP_BLEED;
  // Just into a lap, the end of the last one still shows as the screen shakes.
  if (loops && left > start) left -= lap;
  const tall = strip.height / STRIP_SCALE;
  do {
    for (const piece of strip.pieces) {
      const wide = piece.width / STRIP_SCALE;
      const x = left;
      left += wide;
      if (x >= end || x + wide <= start) continue;
      const gap = bare?.(x + from, wide);
      // Rows of the picture, in pixels. The paint reaches a little further into
      // the open than the rock the ship runs into does.
      const top = gap ? (gap.top + STRIP_BLEED + PAINT_REACH) * STRIP_SCALE : strip.height;
      const bottom = gap ? (gap.bottom + STRIP_BLEED - PAINT_REACH) * STRIP_SCALE : strip.height;
      if (!gap || bottom - top < 80) {
        ctx.drawImage(piece.image, x, -STRIP_BLEED, wide, tall);
        continue;
      }
      if (top > 0) {
        const h = top / STRIP_SCALE;
        ctx.drawImage(piece.image, 0, 0, piece.width, top, x, -STRIP_BLEED, wide, h);
      }
      const rest = strip.height - bottom;
      if (rest > 0) {
        const y = bottom / STRIP_SCALE - STRIP_BLEED;
        const h = rest / STRIP_SCALE;
        ctx.drawImage(piece.image, 0, bottom, piece.width, rest, x, y, wide, h);
      }
    }
  } while (loops && left < end);
}

/** `emptyBand` of each stretch of a cave, worked out once. */
export function bareBands(walls: CaveWalls): (x: number, w: number) => CaveGap | null {
  const known = new Map<number, CaveGap | null>();
  return (x, w) => {
    const at = Math.round(walls.loops ? ((x % walls.width) + walls.width) % walls.width : x);
    let gap = known.get(at);
    if (gap === undefined) known.set(at, (gap = walls.emptyBand(at, w)));
    return gap;
  };
}
