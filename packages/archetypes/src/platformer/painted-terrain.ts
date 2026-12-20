// A level's ground and platforms as one painting, drawn in place of the tile
// art for those cells. Visual only: collision stays the level's grid of square
// cells, and everything the player acts on (checkpoints, the exit, springs,
// moving platforms) is still drawn from its own art on top. A painting may
// hold the level's hazards too (`hazards`): the game then draws no hazard
// tile, and a hazard still hurts by its cell.
//
// The painting is one picture of the whole level: `cols x rows` tiles at any
// whole number of pixels a tile, transparent where there is no terrain. A
// picture of any other shape is not used (the level then draws its tiles).
//
// The picture may be PAINTED_PLATFORM_PART.rows tiles taller than the level:
// the band under the level then holds the picture of the level's moving
// platforms, painted with the level and cut out of it. The game draws that
// picture on each moving platform in place of the platform's own sprite.
import { PAINTED_PLATFORM_PART, TILE_SIZE } from '@sparkade/shared';
import { MOVING_PLATFORM_BODY } from './geometry';

/** A picture and its size in pixels. */
export interface PaintedTerrainPicture {
  image: CanvasImageSource;
  width: number;
  height: number;
  /** The painting holds the level's hazards as well. */
  hazards?: boolean;
}

/** The painting for a level (0-based), or null when it has none. Read at each
 * level start, so a painting stored while the game runs shows from then on. */
export type PaintedTerrainSource = (levelIndex: number) => PaintedTerrainPicture | null;

/** One upright strip of the painting: `sx`/`sw` in picture pixels, `x`/`w` in
 * world units. */
export interface PaintedTerrainSlice {
  image: CanvasImageSource;
  sx: number;
  sw: number;
  x: number;
  w: number;
}

export interface PaintedTerrain {
  pixelsPerTile: number;
  /** World height of the painting. */
  h: number;
  /** The painting holds the level's hazards: no hazard tile is drawn. */
  hazards: boolean;
  slices: PaintedTerrainSlice[];
  /** The picture of the level's moving platforms, when the painting came
   * with one: PAINTED_PLATFORM_PART.cols x .rows tiles of the painting. */
  movingPlatform: CanvasImageSource | null;
}

/** The widest strip, in picture pixels: small enough for every kiosk's GPU. */
export const PAINTED_TERRAIN_SLICE_PX = 1024;

/** Pixels a tile of a `width x height` picture of a `cols x rows` level, or
 * null when the picture is not that level at a whole number of pixels a tile
 * (with or without the moving platform's band under it). */
export function paintedTerrainPixelsPerTile(
  width: number,
  height: number,
  cols: number,
  rows: number,
): number | null {
  if (cols <= 0 || rows <= 0) return null;
  const pixelsPerTile = width / cols;
  if (!Number.isInteger(pixelsPerTile) || pixelsPerTile < 1) return null;
  return height === rows * pixelsPerTile ||
    height === (rows + PAINTED_PLATFORM_PART.rows) * pixelsPerTile
    ? pixelsPerTile
    : null;
}

/** Where to cut a picture `cols` tiles wide into strips of whole tiles, none
 * wider than `maxPx`: each strip's first column and its width in columns. */
export function paintedTerrainCuts(
  cols: number,
  pixelsPerTile: number,
  maxPx = PAINTED_TERRAIN_SLICE_PX,
): { col: number; cols: number }[] {
  const perSlice = Math.max(1, Math.floor(maxPx / pixelsPerTile));
  const cuts: { col: number; cols: number }[] = [];
  for (let col = 0; col < cols; col += perSlice)
    cuts.push({ col, cols: Math.min(perSlice, cols - col) });
  return cuts;
}

/** Copies one box of a picture (`sy` 0 and `sh` the level's height for a
 * strip of the level); the default draws it to its own canvas. */
export type PaintedTerrainCutter = (
  picture: PaintedTerrainPicture,
  sx: number,
  sw: number,
  sy: number,
  sh: number,
) => CanvasImageSource;

const cutToCanvas: PaintedTerrainCutter = (picture, sx, sw, sy, sh) => {
  const canvas = document.createElement('canvas');
  canvas.width = sw;
  canvas.height = sh;
  canvas.getContext('2d')!.drawImage(picture.image, sx, sy, sw, sh, 0, 0, sw, sh);
  return canvas;
};

/** The painting ready to draw for a `cols x rows` level, or null when there
 * is none or it does not fit the level. */
export function fitPaintedTerrain(
  picture: PaintedTerrainPicture | null,
  cols: number,
  rows: number,
  cut: PaintedTerrainCutter = cutToCanvas,
): PaintedTerrain | null {
  if (!picture) return null;
  const pixelsPerTile = paintedTerrainPixelsPerTile(picture.width, picture.height, cols, rows);
  if (pixelsPerTile === null) return null;
  const levelPx = rows * pixelsPerTile;
  return {
    pixelsPerTile,
    h: rows * TILE_SIZE,
    hazards: picture.hazards === true,
    movingPlatform:
      picture.height > levelPx
        ? cut(
            picture,
            0,
            PAINTED_PLATFORM_PART.cols * pixelsPerTile,
            levelPx,
            PAINTED_PLATFORM_PART.rows * pixelsPerTile,
          )
        : null,
    slices: paintedTerrainCuts(cols, pixelsPerTile).map((part) => {
      const sx = part.col * pixelsPerTile;
      const sw = part.cols * pixelsPerTile;
      return {
        image: cut(picture, sx, sw, 0, levelPx),
        sx,
        sw,
        x: part.col * TILE_SIZE,
        w: part.cols * TILE_SIZE,
      };
    }),
  };
}

/** Draw the strips that show in a view `viewW` wide whose left edge is at
 * world x `camX`. Strips are whole tiles wide, so neighbours meet exactly.
 * The painting is a painted picture, not pixel art, and rarely at the
 * screen's own pixels a tile, so it is drawn smoothed; the context's own
 * setting (off, for the pixel art around it) is put back afterwards. */
export function drawPaintedTerrain(
  ctx: Pick<
    CanvasRenderingContext2D,
    'drawImage' | 'imageSmoothingEnabled' | 'imageSmoothingQuality'
  >,
  terrain: PaintedTerrain,
  camX: number,
  camY: number,
  viewW: number,
): void {
  const smoothing = ctx.imageSmoothingEnabled;
  const quality = ctx.imageSmoothingQuality;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  for (const slice of terrain.slices) {
    if (slice.x + slice.w <= camX || slice.x >= camX + viewW) continue;
    ctx.drawImage(
      slice.image,
      Math.round(slice.x - camX),
      Math.round(0 - camY),
      slice.w,
      terrain.h,
    );
  }
  ctx.imageSmoothingEnabled = smoothing;
  ctx.imageSmoothingQuality = quality;
}

/** Where the moving platform's picture is drawn for a platform whose body's
 * top left corner is at `x`,`y`: the painted ledge (PAINTED_PLATFORM_PART
 * .bodyCols tiles wide) scaled to the body's width, with the room the painter
 * had around it carried along at the same scale. */
export function paintedMovingPlatformRect(
  x: number,
  y: number,
): { x: number; y: number; w: number; h: number } {
  const { cols, rows, bodyCols, inset } = PAINTED_PLATFORM_PART;
  const unitsPerTile = MOVING_PLATFORM_BODY.w / bodyCols;
  return {
    x: x - inset * unitsPerTile,
    y: y - inset * unitsPerTile,
    w: cols * unitsPerTile,
    h: rows * unitsPerTile,
  };
}

/** Draw the painted moving platform for a body at view position `x`,`y`,
 * smoothed like the painting it was cut from. */
export function drawPaintedMovingPlatform(
  ctx: Pick<
    CanvasRenderingContext2D,
    'drawImage' | 'imageSmoothingEnabled' | 'imageSmoothingQuality'
  >,
  image: CanvasImageSource,
  x: number,
  y: number,
): void {
  const rect = paintedMovingPlatformRect(x, y);
  const smoothing = ctx.imageSmoothingEnabled;
  const quality = ctx.imageSmoothingQuality;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, rect.x, rect.y, rect.w, rect.h);
  ctx.imageSmoothingEnabled = smoothing;
  ctx.imageSmoothingQuality = quality;
}
