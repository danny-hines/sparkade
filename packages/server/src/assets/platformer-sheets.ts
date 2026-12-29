// The painted platformer's sprites that share one picture: its four enemies,
// three stances of its boss, and everything that can be picked up, fired or
// touched. A picture costs the same whatever its size, and these are kept at a
// fraction of the size they were painted at when each had a picture to itself.
//
// A sheet is cut by the shapes on it, not by its cells: a wing that strays
// over a cell's edge stays with its owner. What cannot be cut is reported on
// its own, so one bad figure costs that figure and not the sheet.
import sharp from 'sharp';
import type { MaskedSpriteImage } from './fighter-pose';
import { cutCells, cutFromGreen, type Raster } from './shooter2-raster';

export interface SpriteSheet {
  columns: number;
  rows: number;
  width: number;
  height: number;
}

/** The size a sheet is asked for, as an image call takes it. */
export const sheetSize = ({ width, height }: SpriteSheet): string => `${width}x${height}`;

export type SheetCell<Name extends string> =
  { name: Name; sprite: MaskedSpriteImage } | { name: Name; error: string };

/** Opaque enough to be paint, and large enough not to be a speck. */
const SOLID = 100;
const LEAST = 400;
/** What a figure throws or drops is not the figure: a popcorn seller drawn with
 * the popcorn in the air was kept small to make room for it. */
const CRUMBS = 0.015;
/** The most a figure may take of its cell, each way, before it is taken for
 * two that run into each other. */
const WIDEST = 1.4;
/** Clear room left round a cut figure, as a part of its larger side. */
const ROOM = 0.12;

function withRoom({ data, w, h }: Raster): MaskedSpriteImage {
  const room = Math.ceil(Math.max(w, h) * ROOM);
  const width = w + room * 2;
  const height = h + room * 2;
  const out = Buffer.alloc(width * height * 4);
  for (let y = 0; y < h; y++)
    data.copy(out, ((y + room) * width + room) * 4, y * w * 4, (y + 1) * w * 4);
  return { data: out, width, height };
}

/** Cuts a sheet painted on flat green into `names`, left to right then top to
 * bottom. Throws only for a picture that is no sheet at all. */
export async function cutSpriteSheet<Name extends string>(
  painting: Buffer,
  sheet: SpriteSheet,
  names: readonly Name[],
): Promise<SheetCell<Name>[]> {
  const { columns, rows, width, height } = sheet;
  const picture = await sharp(painting).resize(width, height, { fit: 'fill' }).png().toBuffer();
  const cells = cutCells(await cutFromGreen(picture), columns, rows, {
    solid: SOLID,
    least: LEAST,
    crumbs: CRUMBS,
  });
  return names.map((name, n): SheetCell<Name> => {
    const cell = cells[n];
    if (!cell) return { name, error: 'nothing was painted in its place' };
    if (cell.w > (width / columns) * WIDEST || cell.h > (height / rows) * WIDEST)
      return { name, error: 'it runs into its neighbour' };
    return { name, sprite: withRoom(cell) };
  });
}
