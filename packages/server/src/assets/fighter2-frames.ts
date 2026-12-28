// From painted boards to a fighter the game can play. Each figure is taken off
// its green ground, held against the mannequin it was painted over (a pose the
// painter changed shows as an outline that no longer covers it), brought to the
// size of the fighter's other frames, stood on the same spot of the ground, and
// packed into one see-through sheet.
import sharp, { type OverlayOptions } from 'sharp';
import type { Fighter2Art, FighterFrame, FighterMoves } from '@sparkade/shared';
import {
  BOARD_SIZE,
  boardPixels,
  type BoardFrame,
  type FighterBoard,
  type Rect,
} from './fighter2-boards';
import { UnusablePaintingError, shapesOf, type Raster } from './shooter2-raster';

/** Screen pixels for one of the mannequin clips' own. */
const DRAW = 0.7;
/** The Pi 3's graphics take no picture larger than this either way. */
export const SHEET_SIZE = 2048;
const FACE = 96;

/** Below this share of common ground the pose is not the mannequin's. */
export const LEAST_OVERLAP = 0.64;
/** A figure this much wider or narrower than its mannequin has moved a limb. */
const WIDTH_OFF = 0.25;
/** A painted figure is this much larger than the bare mannequin: hair, clothes. */
const DRESSED = 1.04;

export interface PaintedFrame {
  id: string;
  /** Cut out, on nothing (WebP: a cloud job carries some two hundred of these
   * from pass to pass), and its box in its cell. */
  picture: Buffer;
  x: number;
  y: number;
  w: number;
  h: number;
  /** How well it covers its mannequin, 0 to 1. */
  overlap: number;
  /** Its size next to the mannequin's. */
  size: number;
  /** What is wrong with it, in words the painter can be told; or null. */
  fault: string | null;
}

/** A cell of a picture with the green made see-through and specks dropped. */
function figureIn(data: Buffer, width: number, [cx, cy, cw, ch]: Rect): Figure | null {
  const out = Buffer.alloc(cw * ch * 4);
  for (let y = 0; y < ch; y++)
    for (let x = 0; x < cw; x++) {
      const p = ((cy + y) * width + cx + x) * 3;
      const q = (y * cw + x) * 4;
      const most = Math.max(data[p]!, data[p + 2]!);
      const over = data[p + 1]! - most;
      out[q] = data[p]!;
      out[q + 1] = Math.min(data[p + 1]!, most + 6);
      out[q + 2] = data[p + 2]!;
      out[q + 3] = over < 30 ? 255 : over > 130 ? 0 : Math.round((255 * (130 - over)) / 100);
    }
  const raster = { data: out, w: cw, h: ch };
  const kept = Buffer.alloc(cw * ch * 4);
  let [left, top, right, bottom] = [cw, ch, 0, 0];
  for (const { pixels } of shapesOf(raster, 40, 600))
    for (const p of pixels) {
      out.copy(kept, p * 4, p * 4, p * 4 + 4);
      const x = p % cw;
      const y = (p - x) / cw;
      left = Math.min(left, x);
      right = Math.max(right, x + 1);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y + 1);
    }
  if (right <= left) return null;
  return { data: kept, w: cw, h: ch, box: [left, top, right - left, bottom - top] };
}

type Figure = Raster & { box: Rect };

/** The best share of common ground between a mannequin and what was painted
 * over it, over small moves of the one: a figure a little to the side is not a
 * wrong pose. Nor is a whole board painted `larger`, which is put right later. */
function overlapOf(a: Figure, b: Figure, larger: number): number {
  const step = 8;
  const cols = Math.floor(a.w / step);
  const rows = Math.floor(a.h / step);
  const middle = ({ box: [x, y, w, h] }: Figure) => [x + w / 2, y + h / 2] as const;
  const [ax, ay] = middle(a);
  const solid = (of: Figure, scale: number) => {
    const [mx, my] = middle(of);
    return Uint8Array.from({ length: cols * rows }, (_, n) => {
      const x = Math.round(mx + ((n % cols) * step + step / 2 - ax) * scale);
      const y = Math.round(my + (Math.floor(n / cols) * step + step / 2 - ay) * scale);
      return x >= 0 && x < of.w && y >= 0 && y < of.h && of.data[(y * of.w + x) * 4 + 3]! > 128
        ? 1
        : 0;
    });
  };
  const one = solid(a, 1);
  const two = solid(b, larger);
  let best = 0;
  for (let dy = -6; dy <= 6; dy++)
    for (let dx = -6; dx <= 6; dx++) {
      let both = 0;
      let any = 0;
      for (let y = 0; y < rows; y++)
        for (let x = 0; x < cols; x++) {
          const other =
            x + dx >= 0 && x + dx < cols && y + dy >= 0 && y + dy < rows
              ? two[(y + dy) * cols + x + dx]!
              : 0;
          const mine = one[y * cols + x]!;
          both += mine & other;
          any += mine | other;
        }
      best = Math.max(best, both / Math.max(1, any));
    }
  return best;
}

/** How much of a figure is still the pose template's magenta. */
function pinkIn({ data }: Raster): number {
  let pink = 0;
  let all = 0;
  for (let p = 0; p < data.length; p += 4) {
    if (data[p + 3]! < 128) continue;
    all++;
    if (Math.min(data[p]!, data[p + 2]!) - data[p + 1]! > 110) pink++;
  }
  return pink / Math.max(1, all);
}

const pixelsOf = (picture: Buffer) =>
  sharp(picture)
    .resize(BOARD_SIZE.width, BOARD_SIZE.height, { fit: 'fill' })
    .removeAlpha()
    .raw()
    .toBuffer();

/** Takes a painted board apart. Throws when a figure is missing altogether. */
export async function cutBoard(
  painting: Buffer,
  board: FighterBoard,
  /** The board it was painted over (`boardPicture`). */
  over: Buffer,
): Promise<PaintedFrame[]> {
  const [paint, plain] = await Promise.all([pixelsOf(painting), pixelsOf(over)]);
  const pairs = board.frames.map((frame) => {
    const mannequin = figureIn(plain, BOARD_SIZE.width, frame.cell)!;
    const figure = figureIn(paint, BOARD_SIZE.width, frame.cell);
    const [, , mw, mh] = mannequin.box;
    const [, , w, h] = figure?.box ?? [0, 0, 0, 0];
    if (!figure || w * h < mw * mh * 0.35)
      throw new UnusablePaintingError(`a figure is missing (${frame.id})`);
    return { frame, mannequin, figure, size: Math.sqrt((w * h) / (mw * mh)) };
  });
  const usual = median(pairs.map(({ size }) => size)) / DRESSED;
  const larger = Math.abs(usual - 1) > 0.06 ? usual : 1;
  return Promise.all(
    pairs.map(async ({ frame, mannequin, figure, size }): Promise<PaintedFrame> => {
      const [x, y, w, h] = figure.box;
      const overlap = overlapOf(mannequin, figure, larger);
      const wide = w / mannequin.box[2] / larger;
      return {
        id: frame.id,
        picture: await cropped(figure),
        x,
        y,
        w,
        h,
        overlap,
        size,
        fault:
          pinkIn(figure) > 0.02
            ? 'part of the magenta ball is left'
            : overlap < LEAST_OVERLAP || Math.abs(wide - 1) > WIDTH_OFF
              ? `it must show exactly this: ${frame.words}`
              : null,
      };
    }),
  );
}

const cropped = ({ data, w, h, box: [left, top, width, height] }: Raster & { box: Rect }) =>
  sharp(data, { raw: { width: w, height: h, channels: 4 } })
    .extract({ left, top, width, height })
    .webp({ quality: 95, alphaQuality: 100, effort: 2 })
    .toBuffer();

const median = (values: readonly number[]): number =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!;

/** How much each board has to be scaled for the fighter to be one size: the
 * painter now and then draws a whole board a little larger. */
export function boardFits(boards: readonly (readonly Pick<PaintedFrame, 'size'>[])[]): number[] {
  const sizes = boards.map((frames) => median(frames.map(({ size }) => size)));
  const usual = median(sizes);
  return sizes.map((size) => {
    const fit = Math.max(0.78, Math.min(1.2, usual / size));
    return Math.abs(fit - 1) < 0.04 ? 1 : fit;
  });
}

interface Placed {
  id: string;
  png: Buffer;
  /** From the fighter's place on the ground, in clip pixels, like its size. */
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Stands a frame where its mannequin stood: feet at the same height, and
 * across where it covers the mannequin best. One turning over in the air is
 * matched both ways. */
async function placed(
  frame: PaintedFrame,
  { cell: [cx, cy, cw, ch], box, ground, tumbles }: BoardFrame,
  mannequin: Raster,
  fit: number,
): Promise<Placed> {
  const w = Math.max(1, Math.round(frame.w * fit));
  const h = Math.max(1, Math.round(frame.h * fit));
  const resized = sharp(frame.picture).resize(w, h, { fit: 'fill' }).ensureAlpha();
  const data = await resized.clone().raw().toBuffer();
  const [mx, my, mw, mh] = [box[0] - cx, box[1] - cy, box[2], box[3]];
  const middle = mx + mw / 2 - w / 2;
  const from = tumbles ? my + mh / 2 - h / 2 : my + mh - h;
  const down = tumbles ? 40 : 0;
  let best = -1;
  let [left, top] = [Math.round(middle), Math.round(from)];
  for (let dy = -down; dy <= down; dy += 4)
    for (let dx = -80; dx <= 80; dx += 4) {
      const l = Math.round(middle + dx);
      const t = Math.round(from + dy);
      let both = 0;
      for (let y = 0; y < h; y += 6)
        for (let x = 0; x < w; x += 6) {
          const px = l + x;
          const py = t + y;
          if (
            data[(y * w + x) * 4 + 3]! > 128 &&
            px >= 0 &&
            px < cw &&
            py >= 0 &&
            py < ch &&
            mannequin.data[(py * cw + px) * 4 + 3]! > 128
          )
            both++;
        }
      if (both > best) [best, left, top] = [both, l, t];
    }
  const pixels = boardPixels();
  return {
    id: frame.id,
    png: await resized.png().toBuffer(),
    x: (cx + left - ground[0]) / pixels,
    y: (cy + top - ground[1]) / pixels,
    w: w / pixels,
    h: h / pixels,
  };
}

export interface FighterSheet {
  webp: Buffer;
  frames: Fighter2Art['frames'];
  face: Fighter2Art['face'];
}

/** Everything a fighter is drawn from, in one picture. */
export async function packFighter(
  boards: readonly { board: FighterBoard; over: Buffer; frames: readonly PaintedFrame[] }[],
  /** The square head and shoulders for the bars (`faceFrom`). */
  face: Buffer,
  /** Frames left out, and the one shown in place of each. */
  instead: Readonly<Record<string, string>> = {},
): Promise<FighterSheet> {
  const fits = boardFits(boards.map(({ frames }) => frames));
  const all = (
    await Promise.all(
      boards.map(async ({ board, over, frames }, n) => {
        const plain = await pixelsOf(over);
        return Promise.all(
          board.frames.map((about, k) =>
            placed(frames[k]!, about, figureIn(plain, BOARD_SIZE.width, about.cell)!, fits[n]!),
          ),
        );
      }),
    )
  ).flat();
  const cut = all
    .filter(({ id }) => !instead[id])
    .map((one) => ({ ...one, dw: Math.round(one.w * DRAW), dh: Math.round(one.h * DRAW) }))
    .sort((a, b) => b.dh - a.dh || (a.id < b.id ? -1 : 1));
  const layers: OverlayOptions[] = [];
  const frames: Record<string, FighterFrame> = {};
  let [x, y, row] = [1, 1, 0];
  const room = (w: number, h: number) => {
    if (x + w + 1 > SHEET_SIZE) [x, y, row] = [1, y + row + 2, 0];
    const at = { left: x, top: y };
    x += w + 2;
    row = Math.max(row, h);
    return at;
  };
  for (const { id, png, dw, dh, ...at } of cut) {
    const small = await sharp(png)
      .resize(dw, dh, { fit: 'fill', kernel: 'lanczos3' })
      .ensureAlpha()
      .raw()
      .toBuffer();
    const { left, top } = room(dw, dh);
    layers.push({ input: small, raw: { width: dw, height: dh, channels: 4 }, left, top });
    const fx = Math.round(at.x * DRAW);
    const fy = Math.round(at.y * DRAW);
    frames[id] = {
      sx: left,
      sy: top,
      w: dw,
      h: dh,
      x: fx,
      y: fy,
      tip: { x: fx + dw, y: fy + foremost(small, dw, dh) },
    };
  }
  for (const [id, other] of Object.entries(instead)) frames[id] = frames[other]!;
  const head = room(FACE, FACE);
  layers.push({ input: await sharp(face).resize(FACE, FACE).png().toBuffer(), ...head });
  const height = y + row + 1;
  if (height > SHEET_SIZE)
    throw new Error(`a fighter's frames fill ${height} rows; the Pi takes ${SHEET_SIZE}`);
  const webp = await sharp({
    create: {
      width: SHEET_SIZE,
      height,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite(layers)
    .webp({ quality: 88, alphaQuality: 95, effort: 4 })
    .toBuffer();
  return { webp, frames, face: { x: head.left, y: head.top, size: FACE } };
}

/** The height of the foremost part: the fist or the foot of a blow. */
function foremost(data: Buffer, w: number, h: number): number {
  let sum = 0;
  let count = 0;
  for (let y = 0; y < h; y++)
    for (let x = Math.max(0, w - 10); x < w; x++)
      if (data[(y * w + x) * 4 + 3]! > 128) {
        sum += y;
        count++;
      }
  return Math.round(sum / Math.max(1, count));
}

/** Frames every fighter must have for its moves to play. */
export function missingFrames(moves: FighterMoves, frames: Fighter2Art['frames']): string[] {
  const wanted = new Set<string>([
    ...Array.from({ length: moves.walk.frames }, (_, n) => `walk${n}`),
    ...moves.idle.frames,
    ...moves.win.frames,
    ...moves.jump.map(([frame]) => frame),
    ...Object.values(moves.attacks).flatMap(({ startup, active, recovery }) =>
      [...startup, ...active, ...recovery].map(([frame]) => frame),
    ),
    ...['block0', 'block1', 'crouch0', 'crouch1'],
    ...Array.from({ length: 6 }, (_, n) => `fall${n}`),
  ]);
  return [...wanted].filter((frame) => !frames[frame]);
}

// ------------------------------------------------------------- the model sheet

export const MODEL_SHEET_SIZE = { width: 1536, height: 1024 } as const;

/** The front view on a model sheet, at `MODEL_SHEET_SIZE`. */
export interface FrontView {
  /** The sheet with its green made see-through. */
  whole: Raster;
  figure: Sides;
  /** From side to side of the head, with what is worn on it. */
  head: { left: number; right: number };
}
interface Sides {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** Checks a model sheet, three whole figures of one height side by side, and
 * finds the one seen from the front. */
export async function frontViewOf(sheet: Buffer): Promise<FrontView> {
  const { width, height } = MODEL_SHEET_SIZE;
  const data = await sharp(sheet)
    .resize(width, height, { fit: 'fill' })
    .removeAlpha()
    .raw()
    .toBuffer();
  const whole = figureIn(data, width, [0, 0, width, height]);
  const figures = (whole ? shapesOf(whole, 100, (width * height) / 70) : []).map(({ pixels }) => {
    const sides: Sides = { left: Infinity, right: 0, top: Infinity, bottom: 0 };
    for (const p of pixels) {
      const x = p % width;
      const y = (p - x) / width;
      sides.left = Math.min(sides.left, x);
      sides.right = Math.max(sides.right, x + 1);
      sides.top = Math.min(sides.top, y);
      sides.bottom = Math.max(sides.bottom, y + 1);
    }
    return sides;
  });
  if (!whole || figures.length !== 3)
    throw new UnusablePaintingError(`the model sheet shows ${figures.length} figures, not three`);
  const tall = figures.map(({ top, bottom }) => bottom - top);
  if (Math.min(...tall) < height * 0.5 || Math.min(...tall) < Math.max(...tall) * 0.86)
    throw new UnusablePaintingError('the three figures are not one size');
  if (
    figures.some(
      ({ left, right, top, bottom }) =>
        left < 2 || right > width - 2 || top < 2 || bottom > height - 2,
    )
  )
    throw new UnusablePaintingError('a figure is cut off');
  const figure = figures.sort((a, b) => a.left - b.left)[0]!;
  // The head is the top tenth: the widest part of it says where its middle is.
  const head = { left: Infinity, right: 0 };
  for (let y = figure.top; y < figure.top + (figure.bottom - figure.top) * 0.1; y++)
    for (let x = figure.left; x < figure.right; x++)
      if (whole.data[(y * width + x) * 4 + 3]! > 128) {
        head.left = Math.min(head.left, x);
        head.right = Math.max(head.right, x);
      }
  return { whole, figure, head };
}

/** The head and shoulders of a model sheet's front view, on nothing (PNG). */
export async function faceFrom(sheet: Buffer): Promise<Buffer> {
  const { width, height } = MODEL_SHEET_SIZE;
  const { whole, figure: front, head } = await frontViewOf(sheet);
  const size = Math.round((front.bottom - front.top) * 0.25);
  const within = (at: number, most: number) => Math.max(0, Math.min(most - size, Math.round(at)));
  return sharp(whole.data, { raw: { width, height, channels: 4 } })
    .extract({
      left: within((head.left + head.right) / 2 - size / 2, width),
      top: within(front.top - size * 0.04, height),
      width: size,
      height: size,
    })
    .png()
    .toBuffer();
}

// -------------------------------------------------------------------- arenas

/** Asked for at this size, and kept at the game's. */
export const ARENA_ASK = { width: 2560, height: 800 } as const;
export const ARENA_SIZE = { width: 2048, height: 640 } as const;

export interface ArenaPicture {
  webp: Buffer;
  floorTop: number;
  feet: number;
}

/** The arena at the game's size, and where its floor begins: the row, in the
 * lower part, at which the picture changes most all the way across. */
export async function arenaPicture(painting: Buffer): Promise<ArenaPicture> {
  const { width, height } = ARENA_SIZE;
  const picture = sharp(painting).resize(width, height, { fit: 'cover' }).removeAlpha();
  const cols = 64;
  const { data } = await picture
    .clone()
    .resize(cols, height, { fit: 'fill' })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const at = (x: number, y: number, c: number) => data[(y * cols + x) * 3 + c]!;
  const change = (y: number) => {
    const across: number[] = [];
    for (let x = 0; x < cols; x++) {
      let most = 0;
      for (let c = 0; c < 3; c++) {
        let [above, below] = [0, 0];
        for (let d = 2; d < 10; d++) {
          above += at(x, y - d, c);
          below += at(x, y + d, c);
        }
        most += Math.abs(above - below) / 8;
      }
      across.push(most);
    }
    return median(across);
  };
  const [from, to] = [Math.round(height * 0.6), Math.round(height * 0.86)];
  let floorTop = Math.round(height * 0.78);
  let best = 0;
  for (let y = from; y <= to; y++) {
    const much = change(y);
    if (much > best) [best, floorTop] = [much, y];
  }
  // The feet stand 48 pixels above the screen's lower edge.
  const feet = Math.round(Math.max(556, Math.min(592, floorTop + (height - floorTop) * 0.6)));
  return { webp: await picture.webp({ quality: 88 }).toBuffer(), floorTop, feet };
}
