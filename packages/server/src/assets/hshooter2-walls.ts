// The painted caves of a V2 horizontal shooter. Code shapes a cave
// (packages/archetypes/src/hshooter2/cave.ts) and hands the painter its
// outline, grey rock on flat magenta air, a strip at a time and each strip
// painted on from the end of the last. Here the outlines are drawn, the
// paintings checked against them, the magenta cut away, and the strips joined
// into one long picture whose own paint is the rock the ship runs into.
//
// The recipe is the trial's of 2026-12-26. A strip is painted with some rock to
// spare past the top and the bottom of the screen: painters thicken a thin band
// at a picture's edge, and there it does no harm.
import sharp from 'sharp';
import {
  CAVE_H,
  CaveWalls,
  STRIP_BLEED,
  STRIP_SCALE,
  caveProblem,
  packRock,
  type CaveShape,
} from '@sparkade/archetypes';
import { HSHOOTER2_MOST_PIECES, type CaveRock } from '@sparkade/shared';
import { UnusablePaintingError, shapesOf } from './shooter2-raster';

/** What a strip is painted at, and the units it shows past the screen above
 * and below. */
export const WALL_SHEET = { width: 4096, height: 1024 } as const;
const { width: W, height: H } = WALL_SHEET;
const MARGIN = 22;
/** Painted pixels to a world unit. */
const PX = H / (CAVE_H + 2 * MARGIN);
/** World units to a strip, and those it repeats of the strip before it. */
export const WALL_STRIP = W / PX;
const OVERLAP_PX = 640;
export const WALL_OVERLAP = OVERLAP_PX / PX;
/** How long a cave of so many strips is. */
export const caveLength = (strips: number) =>
  WALL_STRIP + (strips - 1) * (WALL_STRIP - WALL_OVERLAP);

/** A strip as it is kept: at the size the game draws it, cut to the screen and
 * the bit past it that shows as it shakes. */
const KEPT = { w: WALL_STRIP * STRIP_SCALE, h: (CAVE_H + 2 * STRIP_BLEED) * STRIP_SCALE } as const;
const PIECE = 1024;
/** World units to a column of the stored rock. */
const CELL = 2;
const COLUMNS = WALL_STRIP / CELL;

// ------------------------------------------------------------ the outline

const GREY = 122;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (t: number) => {
  const part = Math.max(0, Math.min(1, t));
  return part * part * (3 - 2 * part);
};

/** How much deeper a strip's walls end than they were drawn, in units. */
export interface WallEnd {
  roof: number;
  floor: number;
}

/** The strip of `shape` that starts at `from`, as its painter sees it. The one
 * that carries on from another starts where that one's paint came to lie, and
 * eases back to its own outline; a straight wall keeps level instead, and is
 * right again from its next step. */
async function outline(shape: CaveShape, from: number, end: WallEnd | null): Promise<Buffer> {
  const joined = from + WALL_OVERLAP;
  const eased = (wall: Float32Array, off = 0) => {
    const read = (x: number) => {
      const at = Math.max(0, Math.min(wall.length - 1.001, x));
      const n = Math.floor(at);
      return mix(wall[n]!, wall[n + 1]!, at - n);
    };
    if (shape.form !== 'built')
      return (x: number) => read(x) + off * (1 - smooth((x - joined) / 370));
    let step = joined + 4;
    while (step < wall.length && Math.abs(read(step + 2) - read(step)) < 1.5) step++;
    return (x: number) => read(x) + (x <= step ? off : 0);
  };
  const roof = eased(shape.ceil, end?.roof);
  const floor = eased(shape.floor, end?.floor);
  const edge = (y: (x: number) => number) => {
    let path = '';
    for (let px = 0; px <= W; px += 4)
      path += `L${px},${((y(from + px / PX) + MARGIN) * PX).toFixed(1)}`;
    return path;
  };
  const islands = shape.islands
    .map(
      (points) =>
        `<path d="M${points.map(([x, y]) => `${((x - from) * PX).toFixed(1)},${((y + MARGIN) * PX).toFixed(1)}`).join('L')}Z"/>`,
    )
    .join('');
  return sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="100%" height="100%" fill="#ff00ff"/><g fill="rgb(${GREY},${GREY},${GREY})"><path d="M0,0${edge(roof)}L${W},0Z"/><path d="M0,${H}${edge((x) => CAVE_H - floor(x))}L${W},${H}Z"/>${islands}</g></svg>`,
    ),
  )
    .removeAlpha()
    .png()
    .toBuffer();
}

/** Uneven, but the same every time. */
function ragged(y: number): number {
  const hash = (n: number) => {
    const v = Math.sin(n * 127.1) * 43758.5;
    return v - Math.floor(v);
  };
  const wave = (long: number, seed: number) => {
    const n = Math.floor(y / long);
    return mix(hash(n + seed), hash(n + 1 + seed), smooth(y / long - n));
  };
  return 0.62 * wave(95, 3) + 0.28 * wave(34, 50) + 0.1 * wave(11, 90);
}

export interface WallAsk {
  /** What the painter paints over. */
  input: Buffer;
  /** The outline alone, which the painting is held to. */
  wanted: Buffer;
  /** Whether the input's left part is painted already. */
  carriesOn: boolean;
  /** Whether the walls are straight and square, and would show a bend. */
  straight: boolean;
}

/** What the painter of a cave's strip `n` is given. The painted part ends in
 * a torn edge: painters keep a straight one as a visible cut. */
export async function wallAsk(
  shape: CaveShape,
  n: number,
  last: WallStrip | null,
): Promise<WallAsk> {
  const wanted = await outline(shape, n * (WALL_STRIP - WALL_OVERLAP), last?.end ?? null);
  const straight = shape.form === 'built';
  if (!last) return { input: wanted, wanted, carriesOn: false, straight };
  const tail = await sharp(last.tail).ensureAlpha().raw().toBuffer();
  for (let y = 0; y < H; y++)
    for (let x = Math.floor(OVERLAP_PX - 1 - 190 * ragged(y)); x < OVERLAP_PX; x++)
      tail[(y * OVERLAP_PX + x) * 4 + 3] = 0;
  const input = await sharp(wanted)
    .composite([
      { input: tail, raw: { width: OVERLAP_PX, height: H, channels: 4 }, left: 0, top: 0 },
    ])
    .removeAlpha()
    .png()
    .toBuffer();
  return { input, wanted, carriesOn: true, straight };
}

// ------------------------------------------------------------ the painting

const isGrey = (rgb: Buffer, p: number): boolean =>
  Math.abs(rgb[p * 3]! - GREY) < 4 &&
  Math.abs(rgb[p * 3 + 1]! - GREY) < 4 &&
  Math.abs(rgb[p * 3 + 2]! - GREY) < 4;
const pixels = (picture: Buffer) => sharp(picture).removeAlpha().raw().toBuffer();
const rgba = (w: number, h: number) => ({ raw: { width: w, height: h, channels: 4 as const } });

/** How far into the paint the magenta beside it may have run. */
const SPILL = 16;
/** The side of the squares, in pixels, that `ownPurple` looks at. */
const PATCH = 32;

const purpleOf = (rgb: Buffer, i: number) => Math.min(rgb[i]!, rgb[i + 2]!) - rgb[i + 1]!;

/** How purple the rock itself is around each patch of a picture: that of the
 * paint out of the magenta's reach, there and in the patches next to it. */
function ownPurple(rgb: Buffer, w: number, h: number, clean: (p: number) => boolean) {
  const cols = Math.ceil(w / PATCH);
  const rows = Math.ceil(h / PATCH);
  const sum = new Float64Array(cols * rows);
  const count = new Float64Array(cols * rows);
  for (let y = 0; y < h; y += 2)
    for (let x = 0; x < w; x += 2) {
      const p = y * w + x;
      if (!clean(p)) continue;
      const patch = Math.floor(y / PATCH) * cols + Math.floor(x / PATCH);
      sum[patch]! += Math.max(0, purpleOf(rgb, p * 3));
      count[patch]!++;
    }
  const own = new Float32Array(cols * rows);
  for (let row = 0; row < rows; row++)
    for (let col = 0; col < cols; col++) {
      let all = 0;
      let seen = 0;
      for (let y = Math.max(0, row - 1); y <= Math.min(rows - 1, row + 1); y++)
        for (let x = Math.max(0, col - 1); x <= Math.min(cols - 1, col + 1); x++) {
          all += sum[y * cols + x]!;
          seen += count[y * cols + x]!;
        }
      own[row * cols + col] = seen ? all / seen : 0;
    }
  return (x: number, y: number) => own[Math.floor(y / PATCH) * cols + Math.floor(x / PATCH)]!;
}

/** A picture on flat magenta, cut out: how much of the key is in a pixel is
 * how much air is, and what is left near the air is cleaned of the purple that
 * the rock around it does not have. */
function cutFromMagenta(rgb: Buffer, w: number, h: number): Buffer {
  const count = w * h;
  const out = Buffer.alloc(count * 4);
  const air = new Uint8Array(count);
  for (let p = 0, i = 0; p < count; p++, i += 3) {
    const spill = purpleOf(rgb, i);
    air[p] = spill <= 24 ? 0 : Math.min(255, ((spill - 24) * 255) / 176);
  }
  const near = new Uint8Array(count);
  const sweep = (start: number, step: number, length: number) => {
    let since = SPILL + 1;
    for (let n = 0, p = start; n < length; n++, p += step) {
      since = air[p]! > 153 ? 0 : since + 1;
      if (since <= SPILL) near[p] = 1;
    }
  };
  for (let y = 0; y < h; y++) {
    sweep(y * w, 1, w);
    sweep(y * w + w - 1, -1, w);
  }
  for (let x = 0; x < w; x++) {
    sweep(x, w, h);
    sweep((h - 1) * w + x, -w, h);
  }
  const own = ownPurple(rgb, w, h, (p) => !near[p] && !air[p]);
  for (let p = 0, i = 0, o = 0; p < count; p++, i += 3, o += 4) {
    const key = air[p]! / 255;
    const solid = 1 - key;
    if (solid < 0.06) continue;
    let r = Math.max(0, (rgb[i]! - key * 255) / solid);
    const g = Math.min(255, rgb[i + 1]! / solid);
    let b = Math.max(0, (rgb[i + 2]! - key * 255) / solid);
    const over = near[p] ? Math.min(r, b) - g - own(p % w, Math.floor(p / w)) : 0;
    if (over > 0) {
      r -= over;
      b -= over;
    }
    out[o] = Math.min(255, r);
    out[o + 1] = g;
    out[o + 2] = Math.min(255, b);
    out[o + 3] = Math.round(solid * 255);
  }
  return out;
}

/** Solid cells, `CELL` units wide and 1 tall, of a kept picture's screen:
 * thin weed that sticks out of the rock is not part of it. */
async function cellsOf(picture: Buffer, w: number, columns: number): Promise<Uint8Array> {
  const alpha = await sharp(picture, rgba(w, KEPT.h))
    .extractChannel(3)
    .extract({
      left: 0,
      top: STRIP_BLEED * STRIP_SCALE,
      width: columns * CELL * STRIP_SCALE,
      height: CAVE_H * STRIP_SCALE,
    })
    .toColourspace('b-w')
    .raw()
    .toBuffer();
  const raw = { width: columns * CELL * STRIP_SCALE, height: CAVE_H * STRIP_SCALE };
  const soft = await sharp(alpha, { raw: { ...raw, channels: 1 } })
    .blur(2.2 * STRIP_SCALE)
    .toColourspace('b-w')
    .raw()
    .toBuffer();
  const cells = await sharp(soft, { raw: { ...raw, channels: 1 } })
    .resize(columns, CAVE_H, { fit: 'fill' })
    .toColourspace('b-w')
    .raw()
    .toBuffer();
  if (cells.length !== columns * CAVE_H) throw new Error('the rock of a cave has the wrong size');
  return Uint8Array.from(cells, (v) => (v > 128 ? 1 : 0));
}

/** The painting cut out, at the size it is kept in. */
async function keptPicture(rgb: Buffer): Promise<Buffer> {
  const all = await sharp(cutFromMagenta(rgb, W, H), rgba(W, H))
    .resize(KEPT.w, (H / PX) * STRIP_SCALE, { fit: 'fill', kernel: 'lanczos3' })
    .raw()
    .toBuffer();
  // Bits of paint adrift in the air.
  const raster = { data: all, w: KEPT.w, h: (H / PX) * STRIP_SCALE };
  for (const { pixels: found } of shapesOf(raster, 40, 1))
    if (found.length < 2700) for (const p of found) all[p * 4 + 3] = 0;
  const top = (MARGIN - STRIP_BLEED) * STRIP_SCALE * KEPT.w * 4;
  return Buffer.from(all.subarray(top, top + KEPT.h * KEPT.w * 4));
}

export interface WallStrip {
  /** Cut out, as the game draws it (WebP). */
  picture: Buffer;
  /** Its right end as it was painted, for the painter of the next one. */
  tail: Buffer;
  end: WallEnd;
}

/** The least open height a painted cave may have, in units, and how far the
 * rest may be off: set on the trial's strips. */
const LEAST_GAP = 60;
const MOST_GREY = 0.02;
const MOST_STRAY = 12;
const MOST_OFF = 0.12;

/** The slowest ship and the fastest cave there are: what every cave must let
 * through. */
export const CAVE_PACE = { scroll: 62, speed: 100, w: 46, h: 18 } as const;

/** How well a painter kept the part that was painted already: the average
 * difference in colour, over what was handed over whole. */
async function strayed(before: Buffer, after: Buffer): Promise<number> {
  const look = (rgb: Buffer) =>
    sharp(rgb, { raw: { width: W, height: H, channels: 3 } })
      .extract({ left: 0, top: 0, width: 420, height: H })
      .resize(52, 128, { fit: 'fill' })
      .raw()
      .toBuffer();
  const [a, b] = await Promise.all([look(before), look(after)]);
  let sum = 0;
  for (let n = 0; n < a.length; n++) sum += Math.abs(a[n]! - b[n]!);
  return sum / a.length;
}

/** The rock an outline asks for; the same for every try at painting it. */
const meantOf = new WeakMap<WallAsk, Promise<Uint8Array>>();
function meantCells(ask: WallAsk): Promise<Uint8Array> {
  const known = meantOf.get(ask);
  if (known) return known;
  const made = pixels(ask.wanted)
    .then(keptPicture)
    .then((wanted) => cellsOf(wanted, KEPT.w, COLUMNS));
  meantOf.set(ask, made);
  return made;
}

/** Further than any try at a wall is from its own paint at a soft edge. */
const SOFT_EDGE = 3;
/** Painted pixels to either side that are looked at for how much too thick a
 * wall is: wider than its points, blocks and boulders, which stay as they are. */
const THICK_REACH = 200;
/** How much a wall's depth changes at once, in painted pixels, where it steps. */
const SHEER_STEP = 18;

/** A painting whose walls are right but for their thickness, with roof and floor
 * slid back to where they were drawn; null where they meet. Painters like to
 * thicken a wall: the one that comes back follows its outline, well inside the
 * way. What is slid out is deep rock past the edge of the picture. Nothing
 * before `from` moves: there it carries on from the strip before it. A wall is
 * slid by more here and less there, and bends a little with it; a `straight` one
 * goes all in one piece. */
function slidBack(rgb: Buffer, wanted: Buffer, from: number, straight: boolean): Buffer | null {
  const [AIR, ROOF, FLOOR, ADRIFT] = [0, 1, 2, 3];
  const solid = (of: Buffer, p: number) => purpleOf(of, p * 3) < 130;
  const owner = new Uint8Array(W * H);
  for (let p = 0; p < owner.length; p++) owner[p] = solid(rgb, p) ? ADRIFT : AIR;
  // What hangs together with the top edge is roof, with the bottom one floor.
  for (const [wall, row] of [
    [ROOF, 0],
    [FLOOR, H - 1],
  ] as const) {
    const found: number[] = [];
    const visit = (p: number) => {
      if (owner[p] !== ADRIFT) return;
      owner[p] = wall;
      found.push(p);
    };
    for (let x = 0; x < W; x++) visit(row * W + x);
    while (found.length) {
      const p = found.pop()!;
      const x = p % W;
      if (x > 0) visit(p - 1);
      if (x < W - 1) visit(p + 1);
      if (p >= W) visit(p - W);
      if (p < W * (H - 1)) visit(p + W);
    }
  }
  for (let x = 0; x < W; x++) if (owner[(H - 1) * W + x] === ROOF) return null;

  /** How far each column of a wall is slid, from how much thicker it is than it
   * was drawn. */
  const slides = (wall: number): Int32Array => {
    const row = (n: number) => (wall === ROOF ? n : H - 1 - n);
    const STEP = 8;
    const painted = Array.from({ length: W / STEP }, (_, n) => {
      let deep = 0;
      for (let y = 0; y < H; y++) if (owner[y * W + n * STEP] === wall) deep++;
      return deep;
    });
    const thicker = painted.map((deep, n) => {
      let drawn = 0;
      while (drawn < H && solid(wanted, row(drawn) * W + n * STEP)) drawn++;
      return deep - drawn;
    });
    if (straight) {
      // One that carries on is slid from its first step: a break hardly shows there.
      const start = from
        ? painted.findIndex(
            (deep, n) => n * STEP > from && Math.abs(deep - painted[n - 1]!) > SHEER_STEP,
          )
        : 0;
      const rest = start < 0 ? [] : thicker.slice(start).sort((a, b) => a - b);
      const far = Math.max(0, rest[rest.length >> 1] ?? 0);
      return Int32Array.from({ length: W }, (_, x) => (x < start * STEP ? 0 : far));
    }
    const around = (of: readonly number[], n: number) =>
      of.slice(Math.max(0, n - THICK_REACH / STEP), n + THICK_REACH / STEP + 1);
    const usual = thicker.map((_, n) => {
      const near = around(thicker, n).sort((a, b) => a - b);
      return Math.max(0, near[near.length >> 1]!);
    });
    const even = usual.map((_, n) => {
      const near = around(usual, n);
      return near.reduce((sum, v) => sum + v, 0) / near.length;
    });
    return Int32Array.from({ length: W }, (_, x) => {
      const n = Math.min(even.length - 1.001, x / STEP);
      const far = mix(even[Math.floor(n)]!, even[Math.floor(n) + 1]!, n % 1);
      return Math.round(far * (from ? smooth((x - from) / (2 * THICK_REACH)) : 1));
    });
  };
  const roof = slides(ROOF);
  const floor = slides(FLOOR);

  // The soft edge of each goes with it.
  for (let n = 0; n < SOFT_EDGE; n++) {
    const was = owner.slice();
    for (let p = W; p < owner.length - W; p++)
      if (!was[p]) owner[p] = was[p - 1]! || was[p + 1]! || was[p - W]! || was[p + W]!;
  }
  const out = Buffer.alloc(rgb.length);
  for (let i = 0; i < out.length; i += 3) out[i] = out[i + 2] = 255;
  for (let p = 0; p < owner.length; p++) {
    const wall = owner[p]!;
    if (wall === AIR) continue;
    const x = p % W;
    const to = wall === ROOF ? p - roof[x]! * W : wall === FLOOR ? p + floor[x]! * W : p;
    if (to >= 0 && to < owner.length) rgb.copy(out, to * 3, p * 3, p * 3 + 3);
  }
  return out;
}

/** A painted strip, cut out and checked, and how far it is from what was asked
 * for: of two that can be used, the lower one is better. */
export async function cutWalls(
  painting: Buffer,
  ask: WallAsk,
  /** Off for what `drawnWalls` drew, which there is nothing to take the place of. */
  { checked = true }: { checked?: boolean } = {},
): Promise<{ strip: WallStrip; cost: number }> {
  const refuse = (reason: string) => {
    if (checked) throw new UnusablePaintingError(reason);
  };
  const sized = await sharp(painting).metadata();
  if (sized.width !== W || sized.height !== H) refuse('the walls are painted at another size');
  let rgb: Buffer = await pixels(painting);
  const from = ask.carriesOn ? OVERLAP_PX : 0;
  let grey = 0;
  let seen = 0;
  for (let y = 0; y < H; y += 2)
    for (let x = from; x < W; x += 2) {
      seen++;
      if (isGrey(rgb, y * W + x)) grey++;
    }
  if (grey > seen * MOST_GREY) refuse('part of the walls was left unpainted');
  const stray = ask.carriesOn ? await strayed(await pixels(ask.input), rgb) : 0;
  if (stray > MOST_STRAY) refuse('the walls do not carry on from what was painted before');

  const meant = await meantCells(ask);
  const first = Math.floor((from / W) * COLUMNS);
  /** A painting as the game would have it, and what is wrong with its walls. */
  const seenAs = async (rgb: Buffer) => {
    const picture = await keptPicture(rgb);
    const cells = await cellsOf(picture, KEPT.w, COLUMNS);
    let off = 0;
    for (let y = 0; y < CAVE_H; y++)
      for (let x = first; x < COLUMNS; x++)
        if (cells[y * COLUMNS + x] !== meant[y * COLUMNS + x]) off++;
    const wrong = off / ((COLUMNS - first) * CAVE_H);
    const walls = new CaveWalls(packRock(cells, COLUMNS, CAVE_H, CELL));
    const problem = (): string | null => {
      if (wrong > MOST_OFF) return 'the walls are not where they were drawn';
      let least: number = CAVE_H;
      for (let x = first * CELL; x < WALL_STRIP; x += CELL)
        least = Math.min(least, Math.max(0, ...walls.gapsAt(x).map((gap) => gap.bottom - gap.top)));
      if (least < LEAST_GAP) return 'the way through the cave is too narrow';
      const stuck = caveProblem(walls, CAVE_PACE);
      return stuck && `the cave cannot be flown: ${stuck}`;
    };
    return { picture, walls, wrong, problem: problem() };
  };
  let made = await seenAs(rgb);
  if (made.problem && checked) {
    const back = slidBack(rgb, await pixels(ask.wanted), from, ask.straight);
    const again = back && (await seenAs(back));
    if (!again || again.problem) refuse(made.problem);
    else [rgb, made] = [back, again];
  }
  const { picture, walls, wrong } = made;

  // Each column against the same one as it was drawn: where a wall steps up just
  // before the end, its height a little further back says nothing. And past the
  // tips of plants, which are not the wall.
  const usual = (depths: number[]) =>
    depths.sort((a, b) => a - b)[Math.floor(depths.length * 0.3)]!;
  const drawn = new CaveWalls(packRock(meant, COLUMNS, CAVE_H, CELL));
  const ends = Array.from({ length: 10 }, (_, n) => {
    const [is, was] = [walls, drawn].map((rock) => {
      const gaps = rock.gapsAt(WALL_STRIP - 1 - n * CELL);
      return { roof: gaps[0]?.top ?? 0, floor: CAVE_H - (gaps.at(-1)?.bottom ?? CAVE_H) };
    }) as [WallEnd, WallEnd];
    return { roof: is.roof - was.roof, floor: is.floor - was.floor };
  });
  const tail = await sharp(rgb, { raw: { width: W, height: H, channels: 3 } })
    .extract({ left: W - OVERLAP_PX, top: 0, width: OVERLAP_PX, height: H })
    .webp({ lossless: true, effort: 1 })
    .toBuffer();
  return {
    strip: {
      picture: await sharp(picture, rgba(KEPT.w, KEPT.h))
        .webp({ quality: 95, alphaQuality: 100, effort: 2 })
        .toBuffer(),
      tail,
      end: {
        roof: usual(ends.map(({ roof }) => roof)),
        floor: usual(ends.map(({ floor }) => floor)),
      },
    },
    cost: wrong * 100 + stray * 0.5,
  };
}

// ------------------------------------------------------------ the whole cave

export interface Cave {
  /** In pixels, `STRIP_SCALE` to a unit. */
  width: number;
  height: number;
  /** The first one, where the level starts, first. */
  pieces: Buffer[];
  rock: CaveRock;
  /** See `PaintedPlace`. */
  painted?: number;
}

const read = (strip: WallStrip) => sharp(strip.picture).ensureAlpha().raw().toBuffer();

async function finished(whole: Buffer, width: number): Promise<Cave> {
  const count = Math.ceil(width / PIECE);
  if (count > HSHOOTER2_MOST_PIECES.walls) throw new Error(`a cave of ${count} pieces is too long`);
  const columns = width / (CELL * STRIP_SCALE);
  const [cells, ...pieces] = await Promise.all([
    cellsOf(whole, width, columns),
    ...Array.from({ length: count }, (_, n) =>
      sharp(whole, rgba(width, KEPT.h))
        .extract({
          left: n * PIECE,
          top: 0,
          width: Math.min(PIECE, width - n * PIECE),
          height: KEPT.h,
        })
        .webp({ quality: 88, alphaQuality: 92 })
        .toBuffer(),
    ),
  ]);
  return { width, height: KEPT.h, pieces, rock: packRock(cells, columns, CAVE_H, CELL) };
}

/** The part of a strip, in kept pixels, over which it takes over from the one
 * before it: well inside what that one left whole. */
const TAKES_OVER = [110, 380].map((px) => Math.round((px / PX) * STRIP_SCALE)) as [number, number];

/** The first strips of a cave that is still being painted, as `joinWalls` has
 * them, and how much of it will stay as it is. */
export async function wallsSoFar(painted: readonly WallStrip[], strips: number): Promise<Cave> {
  const step = (WALL_STRIP - WALL_OVERLAP) * STRIP_SCALE;
  return {
    ...(await joinWalls(painted, strips)),
    painted: Math.floor(painted.length * step) + TAKES_OVER[0],
  };
}

/** Strips joined into one cave, `strips` long in all. When there are fewer it
 * goes on as its own mirror image, whose rock meets it without a seam. */
export async function joinWalls(painted: readonly WallStrip[], strips: number): Promise<Cave> {
  const step = (WALL_STRIP - WALL_OVERLAP) * STRIP_SCALE;
  const have = KEPT.w + (painted.length - 1) * step;
  const whole = Buffer.alloc(have * KEPT.h * 4);
  const [start, end] = TAKES_OVER;
  for (const [n, strip] of painted.entries()) {
    const data = await read(strip);
    const left = n * step;
    for (let y = 0; y < KEPT.h; y++) {
      const row = y * KEPT.w * 4;
      const to = (y * have + left) * 4;
      if (n === 0) {
        data.copy(whole, to, row, row + KEPT.w * 4);
        continue;
      }
      for (let x = start; x < end; x++) {
        const part = smooth((x - start) / (end - start));
        const i = row + x * 4;
        const o = to + x * 4;
        const before = (whole[o + 3]! / 255) * (1 - part);
        const after = (data[i + 3]! / 255) * part;
        const solid = before + after;
        if (solid > 0)
          for (let c = 0; c < 3; c++)
            whole[o + c] = Math.round((whole[o + c]! * before + data[i + c]! * after) / solid);
        whole[o + 3] = Math.round(solid * 255);
      }
      data.copy(whole, to + end * 4, row + end * 4, row + KEPT.w * 4);
    }
  }
  const cell = CELL * STRIP_SCALE;
  const width = Math.floor((caveLength(strips) * STRIP_SCALE) / cell) * cell;
  if (width <= have) {
    if (width === have) return finished(whole, width);
    return finished(
      await sharp(whole, rgba(have, KEPT.h))
        .extract({ left: 0, top: 0, width, height: KEPT.h })
        .raw()
        .toBuffer(),
      width,
    );
  }
  return finished(bounced(whole, have, width), width);
}

/** A picture and its mirror image by turns, `to` pixels wide in all. */
function bounced(picture: Buffer, width: number, to: number): Buffer {
  const out = Buffer.alloc(to * KEPT.h * 4);
  for (let y = 0; y < KEPT.h; y++)
    for (let x = 0; x < to; x++) {
      const lap = Math.floor(x / width);
      const at = lap % 2 ? width - 1 - (x % width) : x % width;
      picture.copy(out, (y * to + x) * 4, (y * width + at) * 4, (y * width + at) * 4 + 4);
    }
  return out;
}

/** A strip and its mirror image: the boss's chamber, which comes round for as
 * long as the fight lasts. */
export async function loopWalls(strip: WallStrip): Promise<Cave> {
  return finished(bounced(await read(strip), KEPT.w, KEPT.w * 2), KEPT.w * 2);
}

// ---------------------------------------------------------------- far behind

export const FAR_SHEET = { width: 4096, height: 1024 } as const;

export type FarView = Omit<Cave, 'rock'>;

/** The brightest a far view may be on average, of 255: the player's shots are
 * pale, and a painter told to paint haze likes to paint it paler still. */
const FAR_BRIGHTEST = 128;

/** Darkens a picture (RGB) until it is no brighter than that on average: half
 * of the way along a curve, which deepens its colours as dusk does, and half
 * plainly, which quiets them. All of either makes them loud, or mud. */
function dimmed(rgb: Buffer): Buffer {
  const curve = (power: number, part = 1) =>
    Uint8Array.from({ length: 256 }, (_, v) => Math.round((v / 255) ** power * 255 * part));
  const brightness = (by: Uint8Array) => {
    let sum = 0;
    let count = 0;
    for (let i = 0; i + 2 < rgb.length; i += 3 * 97, count++)
      sum += 0.299 * by[rgb[i]!]! + 0.587 * by[rgb[i + 1]!]! + 0.114 * by[rgb[i + 2]!]!;
    return sum / count;
  };
  const painted = brightness(curve(1));
  if (painted <= FAR_BRIGHTEST) return rgb;
  const halfway = Math.sqrt(painted * FAR_BRIGHTEST);
  let power = 1;
  while (power < 4 && brightness(curve(power)) > halfway) power += 0.05;
  const by = curve(power, FAR_BRIGHTEST / brightness(curve(power)));
  return Buffer.from(rgb.map((v) => by[v]!));
}

/** What lies far behind a cave, at the size it is drawn, and no brighter than
 * it may be; the boss's with its mirror image, for it comes round too. */
export async function farView(painting: Buffer, loops: boolean): Promise<FarView> {
  const width = KEPT.h * 4;
  const sized = await sharp(painting)
    .removeAlpha()
    .resize(width, KEPT.h, { fit: 'cover', kernel: 'lanczos3' })
    .raw()
    .toBuffer();
  const once = await sharp(dimmed(sized), { raw: { width, height: KEPT.h, channels: 3 } })
    .ensureAlpha()
    .raw()
    .toBuffer();
  const total = loops ? width * 2 : width;
  const whole = loops ? bounced(once, width, total) : once;
  const count = Math.ceil(total / PIECE);
  if (count > HSHOOTER2_MOST_PIECES.backdrop)
    throw new Error(`a backdrop of ${count} pieces is too long`);
  return {
    width: total,
    height: KEPT.h,
    pieces: await Promise.all(
      Array.from({ length: count }, (_, n) =>
        sharp(whole, rgba(total, KEPT.h))
          .extract({
            left: n * PIECE,
            top: 0,
            width: Math.min(PIECE, total - n * PIECE),
            height: KEPT.h,
          })
          .removeAlpha()
          .webp({ quality: 86 })
          .toBuffer(),
      ),
    ),
  };
}

// ------------------------------------------------------------- plainly drawn

/** The outline filled with rock by the computer: what the mock painter
 * answers with, and the walls of a cave nobody could paint. */
export async function drawnWalls(input: Buffer, colour = '#3b4a44'): Promise<Buffer> {
  // At half the size: it is a stand-in, and every stone is worked out.
  const [w, h] = [W / 2, H / 2];
  const rgb = await sharp(input)
    .removeAlpha()
    .resize(w, h, { fit: 'fill', kernel: 'nearest' })
    .raw()
    .toBuffer();
  const tone = [1, 3, 5].map((at) => parseInt(colour.slice(at, at + 2), 16));
  const mask = Buffer.alloc(w * h);
  for (let p = 0; p < w * h; p++) if (isGrey(rgb, p)) mask[p] = 255;
  // How near the air is: the blurred outline falls off toward it.
  const deep = await sharp(mask, { raw: { width: w, height: h, channels: 1 } })
    .blur(13)
    .toColourspace('b-w')
    .raw()
    .toBuffer();
  const hash = (x: number, y: number) => {
    const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
    return v - Math.floor(v);
  };
  /** The nearest of stones scattered one to a cell, and how near its rim. */
  const stone = (x: number, y: number, size: number) => {
    const cx = Math.floor(x / size);
    const cy = Math.floor(y / size);
    let one = Infinity;
    let two = Infinity;
    let shade = 0;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const sx = cx + dx;
        const sy = cy + dy;
        const far = Math.hypot(
          (sx + 0.15 + 0.7 * hash(sx, sy)) * size - x,
          ((sy + 0.15 + 0.7 * hash(sx + 57, sy)) * size - y) * 1.3,
        );
        if (far < one) {
          two = one;
          one = far;
          shade = hash(sx + 9, sy + 31);
        } else if (far < two) two = far;
      }
    return { rim: Math.min(1, (two - one) / (size * 0.22)), shade };
  };
  for (let p = 0; p < w * h; p++) {
    if (!mask[p]) continue;
    const x = p % w;
    const y = (p - x) / w;
    const { rim, shade } = stone(x, y, 37);
    const light =
      (0.5 + 0.55 * (1 - deep[p]! / 255)) * (0.55 + 0.45 * rim) * (0.8 + 0.4 * shade) * 1.35;
    for (let c = 0; c < 3; c++) rgb[p * 3 + c] = Math.min(255, tone[c]! * light);
  }
  return sharp(rgb, { raw: { width: w, height: h, channels: 3 } })
    .resize(W, H, { fit: 'fill' })
    .png({ compressionLevel: 3 })
    .toBuffer();
}
