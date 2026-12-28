// The player's portrait in a painted V2 game, cut from the model sheet the
// player's figure is painted from: nothing is painted for it, and it cannot come
// out as another person or in another style than the one who plays. A fighter, a
// racer and a platformer's hero have a sheet of three standing figures; an
// adventure's hero stands otherwise (adventure2-figures.ts).
import sharp from 'sharp';
import { PAINTED_PORTRAIT_SIZE } from '../likeness/portrait-gen';
import { MODEL_SHEET_SIZE, frontViewOf } from './fighter2-frames';
import { UnusablePaintingError } from './shooter2-raster';

/** Its side, as a share of the height of a figure on a model sheet: head and
 * shoulders. */
const BUST = 0.318;
/** What is free above the hair, and beside a hat wider than the shoulders. */
const ABOVE = 0.07;
const BESIDE = 1.12;
/** Behind it: the deep blue-green behind the player's face beside the health
 * bar, a little lighter at the head. */
const BACK = ['#1f4a63', '#0d1d31'] as const;
/** So many pixels in from the green, a figure's edge has some of it in it. */
const EDGE = 3;

/** Where the front view stands in a picture, in that picture's pixels. */
export interface Front {
  top: number;
  bottom: number;
  /** From side to side of the head, with what is worn on it. */
  head: { left: number; right: number };
}

/** Head and shoulders on a plain ground, as large as they were painted (PNG,
 * square), of a model sheet's front view. */
export async function bustFrom(sheet: Buffer): Promise<Buffer> {
  const { figure, head } = await frontViewOf(sheet);
  const { width } = await sharp(sheet).metadata();
  const scale = width! / MODEL_SHEET_SIZE.width;
  const front = {
    top: figure.top * scale,
    bottom: figure.bottom * scale,
    head: { left: head.left * scale, right: head.right * scale },
  };
  return bustOf(sheet, front, BUST);
}

/** The same of any figure painted on green. `share`: the bust's side, as a share
 * of the figure's height; the shoulders run off its lower edge. */
export async function bustOf(
  sheet: Buffer,
  { top: hair, bottom: feet, head }: Front,
  share: number,
): Promise<Buffer> {
  const about = await sharp(sheet).metadata();
  const size = Math.round(
    Math.min(about.height!, Math.max((feet - hair) * share, (head.right - head.left) * BESIDE)),
  );
  const left = Math.round((head.left + head.right) / 2 - size / 2);
  const top = Math.round(hair - size * ABOVE);
  const beyond = {
    left: Math.max(0, -left),
    top: Math.max(0, -top),
    right: Math.max(0, left + size - about.width!),
    bottom: Math.max(0, top + size - about.height!),
  };
  // The sheet's own green goes on beyond its edges.
  const data = await sharp(sheet)
    .removeAlpha()
    .extract({
      left: left + beyond.left,
      top: top + beyond.top,
      width: size - beyond.left - beyond.right,
      height: size - beyond.top - beyond.bottom,
    })
    .extend({ ...beyond, background: '#00ff00' })
    .raw()
    .toBuffer();
  const cut = await sharp(ungreened(data, size), {
    raw: { width: size, height: size, channels: 4 },
  })
    .png()
    .toBuffer();
  const back = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><defs><radialGradient id="g" cx="50%" cy="38%" r="75%"><stop offset="0" stop-color="${BACK[0]}"/><stop offset="1" stop-color="${BACK[1]}"/></radialGradient></defs><rect width="100%" height="100%" fill="url(#g)"/></svg>`;
  return sharp(Buffer.from(back))
    .composite([{ input: cut }])
    .removeAlpha()
    .png()
    .toBuffer();
}

/** The square with its green ground made see-through, and the green taken out
 * of the figure's edge only: a green cap or a green shirt stays green. */
function ungreened(data: Buffer, size: number): Buffer {
  const over = (p: number) => data[p * 3 + 1]! - Math.max(data[p * 3]!, data[p * 3 + 2]!);
  const near = new Uint8Array(size * size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      if (over(y * size + x) < 110) continue;
      for (let v = Math.max(0, y - EDGE); v <= Math.min(size - 1, y + EDGE); v++)
        near.fill(1, v * size + Math.max(0, x - EDGE), v * size + Math.min(size, x + EDGE + 1));
    }
  const out = Buffer.alloc(size * size * 4);
  for (let p = 0; p < size * size; p++) {
    const much = near[p] ? over(p) : 0;
    const most = Math.max(data[p * 3]!, data[p * 3 + 2]!);
    out[p * 4] = data[p * 3]!;
    out[p * 4 + 1] = much > 0 ? most : data[p * 3 + 1]!;
    out[p * 4 + 2] = data[p * 3 + 2]!;
    out[p * 4 + 3] = much <= 12 ? 255 : much >= 110 ? 0 : Math.round((255 * (110 - much)) / 98);
  }
  return out;
}

/** As the story cards draw it. */
export const portraitFrom = (bust: Buffer): Promise<Buffer> =>
  sharp(bust)
    .resize(PAINTED_PORTRAIT_SIZE, PAINTED_PORTRAIT_SIZE, { fit: 'fill', kernel: 'lanczos3' })
    .png()
    .toBuffer();

/** The two portraits are compared this small. */
const SMALL = 64;
/** The face, and what flies off it, as shares of a bust: only here may the
 * expression change anything. */
const FACE = { left: 0.15, right: 0.85, top: 0.25, bottom: 0.78 } as const;
/** How far two portraits may be from one another, on average and in steps of
 * 255. `around`: outside the face, where someone bawling is about 2 away, and
 * the same bust a fiftieth to the side or a twentieth larger is 7 or more.
 * `all`: bawling is 6 to 7 away, and another person over 20. */
const MOVED = { around: 4.5, all: 13 } as const;

/** The bust with another expression, once it is still the same bust: the two
 * portraits of a player are shown in one place, and must not jump. */
export async function sameBust(painting: Buffer, bust: Buffer): Promise<Buffer> {
  const small = (picture: Buffer) =>
    sharp(picture).resize(SMALL, SMALL, { fit: 'fill' }).removeAlpha().raw().toBuffer();
  const [one, other] = await Promise.all([small(painting), small(bust)]);
  const all = { sum: 0, count: 0 };
  const around = { sum: 0, count: 0 };
  one.forEach((value, n) => {
    const x = ((Math.floor(n / 3) % SMALL) + 0.5) / SMALL;
    const y = (Math.floor(n / 3 / SMALL) + 0.5) / SMALL;
    const face = x > FACE.left && x < FACE.right && y > FACE.top && y < FACE.bottom;
    for (const part of face ? [all] : [all, around]) {
      part.sum += Math.abs(value - other[n]!);
      part.count++;
    }
  });
  if (all.sum / all.count > MOVED.all || around.sum / around.count > MOVED.around)
    throw new UnusablePaintingError('more than the expression has changed');
  return painting;
}
