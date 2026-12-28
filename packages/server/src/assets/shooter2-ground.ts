// The painted ground of a V2 vertical shooter's level: strips as tall as a
// painter can make them, each painted on from the end of the last, joined into
// one picture and cut into pieces a graphics chip can take.
import sharp from 'sharp';
import { SHOOTER2_GROUND_PIECES } from '@sparkade/shared';
import { UnusablePaintingError } from './shooter2-raster';

export const STRIP_WIDTH = 1024;
export const STRIP_HEIGHT = 4096;
/** How much of the last strip a painter is shown to carry on from. */
export const STRIP_OVERLAP = 640;
/** The painting that closes the boss ground's loop, and how much of either end
 * of the strip its painter is shown. */
export const LOOP_HEIGHT = 2560;
const LOOP_OVERLAP = 512;
const PIECE = 1024;
const ROW = STRIP_WIDTH * 3;

export interface Ground {
  width: number;
  height: number;
  /** The bottom one, where the level starts, first. */
  pieces: Buffer[];
  /** See `PaintedPlace`. */
  painted?: number;
}

const read = async (picture: Buffer) => {
  const { data, info } = await sharp(picture)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  if (info.width !== STRIP_WIDTH) throw new Error(`a ground strip is ${info.width} pixels wide`);
  return { data, h: info.height };
};

/** A painted strip as it is kept while the level's other strips are painted:
 * everything after works from these bytes, so doing it again gives the same. */
export const keepStrip = (painted: Buffer): Promise<Buffer> =>
  sharp(painted).removeAlpha().webp({ quality: 95 }).toBuffer();

/** How far, on average, a colour may stray in the part a painter was to leave
 * alone; good ones are 2 to 5 off, another place 80. */
const STRAY = 12;
/** The part of the new painting that may still be the input's blank grey. */
const BLANK = 0.02;

/** Refuses a painting that did not keep the painted part of its input, or did
 * not paint the blank part. */
export async function checkPaintedOn(input: Buffer, painted: Buffer): Promise<void> {
  const look = (picture: Buffer) =>
    sharp(picture).removeAlpha().resize(128, 512, { fit: 'fill' }).raw().toBuffer();
  const [before, after] = await Promise.all([look(input), look(painted)]);
  const grey = (data: Buffer, p: number) =>
    [0, 1, 2].every((c) => Math.abs(data[p + c]! - 128) <= 3);
  let kept = 0;
  let stray = 0;
  let blank = 0;
  let still = 0;
  for (let p = 0; p < before.length; p += 3) {
    if (grey(before, p)) {
      blank++;
      if (grey(after, p)) still++;
    } else {
      kept++;
      for (const c of [0, 1, 2]) stray += Math.abs(before[p + c]! - after[p + c]!) / 3;
    }
  }
  if (still > blank * BLANK) throw new UnusablePaintingError('part of it was left unpainted');
  if (stray > kept * STRAY)
    throw new UnusablePaintingError('it does not carry on from what was painted before');
}

/** What the painter of the next strip is given: the end of the last strip
 * along the bottom, blank grey above it. */
export async function nextStripInput(last: Buffer): Promise<Buffer> {
  const end = await sharp(last)
    .extract({ left: 0, top: 0, width: STRIP_WIDTH, height: STRIP_OVERLAP })
    .png()
    .toBuffer();
  return sharp({
    create: { width: STRIP_WIDTH, height: STRIP_HEIGHT, channels: 3, background: '#808080' },
  })
    .composite([{ input: end, left: 0, top: STRIP_HEIGHT - STRIP_OVERLAP }])
    .png()
    .toBuffer();
}

/** What the painter who closes a loop is given: the strip's top end at the
 * bottom, its bottom end at the top, blank grey between. */
export async function loopInput(strip: Buffer): Promise<Buffer> {
  const { data, h } = await read(strip);
  const whole = Buffer.alloc(ROW * LOOP_HEIGHT, 128);
  data.copy(whole, 0, (h - LOOP_OVERLAP) * ROW, h * ROW);
  data.copy(whole, (LOOP_HEIGHT - LOOP_OVERLAP) * ROW, 0, LOOP_OVERLAP * ROW);
  return sharp(whole, { raw: { width: STRIP_WIDTH, height: LOOP_HEIGHT, channels: 3 } })
    .png()
    .toBuffer();
}

/** From one painting to the next over the middle half of an overlap; `n` is
 * the row, counted from the edge where the new one ends. */
function fade(n: number, overlap: number): number {
  const t = Math.max(0, Math.min(1, (n - overlap * 0.25) / (overlap * 0.5)));
  return t * t * (3 - 2 * t);
}

async function pieces(whole: Buffer, height: number): Promise<Ground> {
  const count = Math.ceil(height / PIECE);
  if (count > SHOOTER2_GROUND_PIECES) throw new Error(`a ground of ${count} pieces is too tall`);
  return {
    width: STRIP_WIDTH,
    height,
    pieces: await Promise.all(
      Array.from({ length: count }, (_, n) => {
        const top = Math.max(0, height - (n + 1) * PIECE);
        const tall = height - n * PIECE - top;
        return sharp(whole.subarray(top * ROW, (top + tall) * ROW), {
          raw: { width: STRIP_WIDTH, height: tall, channels: 3 },
        })
          .webp({ quality: 86 })
          .toBuffer();
      }),
    ),
  };
}

/** Strips joined into one ground, the first at the bottom. Each later one
 * repeats the end of the one before it over its lowest STRIP_OVERLAP rows.
 * `of`: how many there will be, when more are still being painted: the ground
 * is as long as it will be then, and goes on as its own mirror image. */
export async function joinStrips(
  strips: readonly Buffer[],
  of: number = strips.length,
): Promise<Ground> {
  const made = await Promise.all(strips.map(read));
  const total = made.reduce((sum, { h }) => sum + h, 0) - STRIP_OVERLAP * (made.length - 1);
  const whole = Buffer.alloc(ROW * total);
  let bottom = total;
  made.forEach(({ data, h }, n) => {
    const top = bottom - h;
    for (let y = 0; y < h; y++) {
      const fromEnd = h - 1 - y;
      const mix = n === 0 || fromEnd >= STRIP_OVERLAP ? 1 : fade(fromEnd, STRIP_OVERLAP);
      const at = (top + y) * ROW;
      if (mix === 1) data.copy(whole, at, y * ROW, (y + 1) * ROW);
      else
        for (let x = 0; x < ROW; x++)
          whole[at + x] = whole[at + x]! * (1 - mix) + data[y * ROW + x]! * mix;
    }
    bottom = top + STRIP_OVERLAP;
  });
  if (of <= strips.length) return pieces(whole, total);
  const step = STRIP_HEIGHT - STRIP_OVERLAP;
  const tall = total + (of - strips.length) * step;
  const longer = Buffer.alloc(ROW * tall);
  // Counted from the bottom up, where the level starts.
  for (let n = 0; n < tall; n++) {
    const back = Math.floor(n / total) % 2 === 1;
    const from = back ? total - 1 - (n % total) : n % total;
    whole.copy(longer, (tall - 1 - n) * ROW, (total - 1 - from) * ROW, (total - from) * ROW);
  }
  // The next strip fades in over the end of the last, a quarter of the way in.
  const painted = strips.length * step + STRIP_OVERLAP * 0.25;
  return { ...(await pieces(longer, tall)), painted };
}

/** A strip and the painting that closes it (made from `loopInput`) as a ground
 * whose end meets its start. */
export async function joinLoop(strip: Buffer, closing: Buffer): Promise<Ground> {
  const [{ data, h }, patch] = await Promise.all([read(strip), read(closing)]);
  // From the top: the closing piece without its top end, then the strip. The
  // strip's own bottom end is where the piece's top end belongs.
  const total = h + patch.h - 2 * LOOP_OVERLAP;
  const whole = Buffer.alloc(ROW * total);
  data.copy(whole, (total - h) * ROW);
  for (let y = 0; y < patch.h; y++) {
    const at = ((((y - LOOP_OVERLAP) % total) + total) % total) * ROW;
    const mix = fade(Math.min(y, patch.h - 1 - y), LOOP_OVERLAP);
    for (let x = 0; x < ROW; x++)
      whole[at + x] = whole[at + x]! * (1 - mix) + patch.data[y * ROW + x]! * mix;
  }
  return pieces(whole, total);
}

/** A strip followed by its mirror image, so its end meets its start: for a
 * place whose closing piece could not be painted. */
export async function mirroredStrip(strip: Buffer): Promise<Ground> {
  const { data, h } = await read(strip);
  const whole = Buffer.alloc(ROW * h * 2);
  data.copy(whole, h * ROW);
  for (let y = 0; y < h; y++) data.copy(whole, y * ROW, (h - 1 - y) * ROW, (h - y) * ROW);
  return pieces(whole, h * 2);
}
