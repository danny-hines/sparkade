// The player's ship in a V2 horizontal shooter: one painting in profile, cut
// out, at the size both the game and the waiting room show it.
import sharp from 'sharp';
import {
  UnusablePaintingError,
  boundsOf,
  cutCells,
  cutFromGreen,
  type Raster,
} from './shooter2-raster';

export const SIDE_SHIP_SIZE = { width: 1536, height: 1024 } as const;
/** As wide as it is shown at most, and as tall. */
const KEPT = { width: 480, height: 260 } as const;

/** The ship alone, on nothing. */
export async function cutSideShip(painting: Buffer): Promise<Raster> {
  const sheet = await cutFromGreen(painting);
  const box = boundsOf(sheet, 100);
  const [ship] = cutCells(sheet, 1, 1, { solid: 100, least: 2000 });
  if (!box || !ship) throw new UnusablePaintingError('there is no ship in the picture');
  if (box.left < 2 || box.top < 2 || box.right > sheet.w - 2 || box.bottom > sheet.h - 2)
    throw new UnusablePaintingError('the ship is cut off');
  if (ship.w < sheet.w * 0.4) throw new UnusablePaintingError('the ship is too small');
  if (ship.w < ship.h * 1.4) throw new UnusablePaintingError('the ship is not seen from the side');
  return ship;
}

export interface SideShipPicture {
  webp: Buffer;
  width: number;
  height: number;
}

export async function sideShipPicture({ data, w, h }: Raster): Promise<SideShipPicture> {
  const { data: webp, info } = await sharp(data, { raw: { width: w, height: h, channels: 4 } })
    .resize({ ...KEPT, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 92, alphaQuality: 100 })
    .toBuffer({ resolveWithObject: true });
  return { webp, width: info.width, height: info.height };
}
