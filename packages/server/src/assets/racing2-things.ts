// One large sheet of everything that stands, drifts or hangs beside a track: many
// things for a single painting, several for each kind of spot. They are cut out
// one by one and packed tightly, and the game shows now one, now another. The
// first of each kind also make the sheet of six that every kiosk can show.
import type { Racing2Thing } from '@sparkade/shared';
import sharp from 'sharp';
import type { Back } from './racing2-boards';
import {
  GLOW_SHARE,
  gapOf,
  glowing,
  joinTo,
  lightOf,
  piecesOf,
  propCells,
  PROP_CELLS,
  propsFrom,
  roomOf,
  type CutThing,
  type Piece,
  type Scenery,
} from './racing2-places';
import { cutFromBack } from './racing2-racers';
import { UnusablePaintingError, asWebp, type Raster } from './shooter2-raster';

export type Spot = Racing2Thing['spot'];
/** What the sheet has in each of its rows, left to right. A row holds things of
 * a kind, so if one is missing the others are at worst taken for its like. The
 * wide spot, 4, has two columns. */
export const THING_ROWS: Record<Scenery, readonly (readonly Spot[])[]> = {
  land: [
    [0, 0, 0, 0],
    [1, 1, 1, 1],
    [2, 2, 3, 3],
    [4, 4],
  ],
  city: [
    [0, 5, 5, 1, 1],
    [2, 2, 2, 2],
    [3, 3, 4],
    ['sign', 'sign', 'sign', 'sign', 'sign', 'sign'],
  ],
  ship: [
    [0, 0, 0, 0],
    [1, 1, 1, 3],
    [2, 2, 2, 5],
    [4, 4],
  ],
  clouds: [
    [0, 0, 1, 1],
    [2, 2, 2, 2],
    [3, 3, 5, 5],
    [4, 4],
  ],
  space: [
    [0, 0, 1, 1],
    [2, 2, 2, 2],
    [3, 3, 3, 5],
    [4, 4],
  ],
  skycity: [
    [2, 2, 2, 2],
    [3, 3, 5, 5],
    [4, 4],
    ['sign', 'sign', 'sign', 'sign', 'sign', 'sign'],
  ],
};
/** What is painted, and what it is packed into. */
export const THINGS_PAINTED = { width: 2048, height: 2048 } as const;
export const THINGS_SIZE = [2048, 1024] as const;
const wideOf = (spot: Spot): number => (spot === 4 ? 2 : 1);
/** Less than this is a dab, part of a thing it is near to. */
const LEAST = 5000;
const NEAR = 22;
/** This share of a sheet has to be there for it to be used. */
const ENOUGH = 0.75;

/** The things of one row, each with the spot it was meant for. */
function rowOf(pieces: Piece[], spots: readonly Spot[]): { piece: Piece; spot: Spot }[] {
  const own = [...pieces];
  while (own.length > spots.length) {
    let [p, q, least] = [0, 1, Infinity];
    for (let i = 0; i < own.length; i++)
      for (let j = i + 1; j < own.length; j++) {
        const gap = gapOf(own[i]!, own[j]!);
        if (gap < least) [p, q, least] = [i, j, gap];
      }
    if (least <= NEAR) joinTo(own[p]!, own.splice(q, 1)[0]!);
    else {
      const sizes = own.map(({ pixels }) => pixels.length);
      own.splice(sizes.indexOf(Math.min(...sizes)), 1);
    }
  }
  own.sort((p, q) => p.left + p.right - q.left - q.right);
  // With one missing, each is what the column it is nearest to was for, in order.
  const columns = spots.reduce<number>((sum, spot) => sum + wideOf(spot), 0);
  let at = 0;
  const middles = spots.map((spot) => {
    const wide = wideOf(spot);
    at += wide;
    return ((at - wide / 2) / columns) * THINGS_PAINTED.width;
  });
  const off = (i: number, j: number) => Math.abs((own[i]!.left + own[i]!.right) / 2 - middles[j]!);
  /** The least total distance for the things from `i` on in the columns from `j`. */
  const best = (i: number, j: number): { sum: number; taken: number[] } => {
    if (i === own.length) return { sum: 0, taken: [] };
    if (own.length - i > spots.length - j) return { sum: Infinity, taken: [] };
    const here = best(i + 1, j + 1);
    const later = best(i, j + 1);
    const sum = here.sum + off(i, j);
    return sum <= later.sum ? { sum, taken: [j, ...here.taken] } : later;
  };
  return best(0, 0).taken.map((j, i) => ({ piece: own[i]!, spot: spots[j]! }));
}

/** Everything on a painted sheet, or an error where too much of it is missing. */
function found(cut: Raster, rows: readonly (readonly Spot[])[]): { piece: Piece; spot: Spot }[] {
  const high = THINGS_PAINTED.height / rows.length;
  const pieces = piecesOf(cut);
  // One as large as several columns is the background, or things grown together.
  const whole = pieces.filter(
    ({ pixels, left, right, top, bottom }) =>
      pixels.length >= LEAST && right - left < 1300 && bottom - top < high * 1.45,
  );
  const dabs = pieces.filter(({ pixels }) => pixels.length < LEAST);
  const things = rows.flatMap((spots, n) =>
    rowOf(
      whole.filter(({ top, bottom }) => Math.floor((top + bottom) / 2 / high) === n),
      spots,
    ),
  );
  const count = rows.flat().length;
  if (things.length < count * ENOUGH)
    throw new UnusablePaintingError(`${things.length} of ${count} things stand on their own`);
  for (const dab of dabs) {
    const gaps = things.map(({ piece }) => gapOf(piece, dab));
    const least = Math.min(...gaps);
    if (least <= NEAR) joinTo(things[gaps.indexOf(least)]!.piece, dab);
  }
  return things;
}

const GAP = 6;
/** Rows as tall as their tallest, tallest first; null where they do not fit. */
function shelved(boxes: readonly { w: number; h: number }[]): { x: number; y: number }[] | null {
  const [W, H] = THINGS_SIZE;
  const at: { x: number; y: number }[] = [];
  let [x, y, row] = [0, 0, 0];
  for (const n of boxes.map((_, k) => k).sort((a, b) => boxes[b]!.h - boxes[a]!.h)) {
    const { w, h } = boxes[n]!;
    if (x + w + GAP > W) [x, y, row] = [0, y + row, 0];
    row = Math.max(row, h + GAP);
    if (y + row > H || w + GAP > W) return null;
    at[n] = { x: x + GAP / 2, y: y + GAP / 2 };
    x += w + GAP;
  }
  return at;
}

/** One thing by itself (PNG): how large it was painted, and how large it is in
 * its spot, 1 being a square one's width. */
interface Own extends CutThing {
  spot: Spot;
  w: number;
  h: number;
}
/** `lamp`: the colour of its light, if it gives any. */
async function cutOut(
  cut: Raster,
  { piece, spot }: { piece: Piece; spot: Spot },
  place: Scenery,
  lamp: string | null,
): Promise<Own> {
  const [w, h] = [piece.right - piece.left + 1, piece.bottom - piece.top + 1];
  const own = Buffer.alloc(w * h * 4);
  for (const i of piece.pixels) {
    const x = i % cut.w;
    const to = ((i - x) / cut.w - piece.top) * w + x - piece.left;
    cut.data.copy(own, to * 4, i * 4, i * 4 + 4);
  }
  const bare = sharp(own, { raw: { width: w, height: h, channels: 4 } });
  // As large as its spot has room for: a spot is a square, the wide one two.
  const room = typeof spot === 'number' ? roomOf(place, PROP_CELLS[spot]!) : 1;
  const grown = Math.min((wideOf(spot) * room) / w, 1 / h);
  const sized = (picture: Buffer, pw: number, ph: number): Own => ({
    spot,
    picture,
    w: pw,
    h: ph,
    wide: pw * grown,
    tall: ph * grown,
  });
  if (!lamp) return sized(await bare.png({ compressionLevel: 3 }).toBuffer(), w, h);
  // Its glow reaches further than it does: as far to both sides, so that it
  // still stands on its own middle.
  const light = lightOf(cut, piece);
  const [x, y] = [light.x - piece.left, light.y - piece.top];
  const reach = GLOW_SHARE / grown;
  const side = Math.ceil(Math.max(0, reach - x, reach - (w - x)));
  const over = Math.ceil(Math.max(0, reach - y));
  const [pw, ph] = [w + 2 * side, h + over];
  const glow = glowing(lamp, { x: x + side, y: y + over }, reach, pw, ph);
  const lit = await sharp(Buffer.from(glow))
    .composite([
      { input: await bare.png({ compressionLevel: 3 }).toBuffer(), left: side, top: over },
    ])
    .png({ compressionLevel: 3 })
    .toBuffer();
  return sized(lit, pw, ph);
}

/** One for each cell of the sheet of six: the first of its kind, or where there
 * is none, one of another kind that is left over, as large as the cell allows. */
function firstOfEach(place: Scenery, things: readonly Own[]): (CutThing | undefined)[] {
  const cells = propCells(place);
  const own = cells.map((_, n) => things.find(({ spot }) => spot === n));
  const over = things.filter(
    (thing) => typeof thing.spot === 'number' && wideOf(thing.spot) === 1 && !own.includes(thing),
  );
  return own.map((thing, n) => {
    if (thing || wideOf(n as Spot) > 1) return thing;
    const other = over.shift();
    if (!other) return undefined;
    const by = Math.min(1, roomOf(place, cells[n]!) / other.wide);
    return { picture: other.picture, wide: other.wide * by, tall: other.tall * by };
  });
}

export interface ThingsSheet {
  webp: Buffer;
  size: readonly [w: number, h: number];
  list: Racing2Thing[];
  /** The sheet of six, for a kiosk that shows no more than that. */
  props: Buffer;
}
/** The painted sheet cut up and packed, with what each thing is for. `rows`:
 * what it was asked for with, if that is not all there is room for. `lamp`:
 * those for the first spot give light in this colour. */
export async function thingsPicture(
  painting: Buffer,
  place: Scenery,
  back: Back,
  rows: readonly (readonly Spot[])[] = THING_ROWS[place],
  lamp: string | null = null,
): Promise<ThingsSheet> {
  const cut = await cutFromBack(painting, back, THINGS_PAINTED);
  const things = await Promise.all(
    found(cut, rows).map((one) => cutOut(cut, one, place, one.spot === 0 ? lamp : null)),
  );
  let packed: { at: { x: number; y: number }[]; scale: number } | null = null;
  for (let scale = 1; !packed && scale > 0.2; scale -= 0.03) {
    const at = shelved(
      things.map(({ w, h }) => ({ w: Math.round(w * scale), h: Math.round(h * scale) })),
    );
    if (at) packed = { at, scale };
  }
  if (!packed) throw new UnusablePaintingError('the things do not fit on one sheet');
  const { at, scale } = packed;
  const [W, H] = THINGS_SIZE;
  const laid = await Promise.all(
    things.map(async ({ picture, w, h }, n) => ({
      input: await sharp(picture)
        .resize(Math.round(w * scale), Math.round(h * scale), { fit: 'fill' })
        .png({ compressionLevel: 3 })
        .toBuffer(),
      left: at[n]!.x,
      top: at[n]!.y,
    })),
  );
  const data = await sharp({
    create: { width: W, height: H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .composite(laid)
    .raw()
    .toBuffer();
  return {
    webp: await asWebp({ data, w: W, h: H }),
    size: THINGS_SIZE,
    // Both against how wide the spot is.
    list: things.map(({ spot, w, h, wide, tall }, n) => ({
      spot,
      box: [at[n]!.x, at[n]!.y, Math.round(w * scale), Math.round(h * scale)] as const,
      fill: [
        Number((wide / wideOf(spot)).toFixed(3)),
        Number((tall / wideOf(spot)).toFixed(3)),
      ] as const,
    })),
    props: await propsFrom(place, firstOfEach(place, things)),
  };
}
