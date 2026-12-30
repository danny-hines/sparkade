// From painted boards to the one sheet a race draws its racers from: each view
// is cut out, put back exactly where its model was (a painter shifts things by
// a few pixels, and a racer whose pictures disagree jitters as it turns),
// trimmed, and packed with all the others.
import sharp from 'sharp';
import { RACING2_EVEN_BEASTS, type Racing2Ride, type Racing2Sheet } from '@sparkade/shared';
import {
  BACKS,
  beastOf,
  boardDepths,
  boardModels,
  boardSize,
  boardWheels,
  bodyOf,
  dotsOf,
  racerBoard,
  racerBoards,
  type Back,
  type RacerBoard,
  type RacerShape,
} from './racing2-boards';
import { depthsOf } from './racing2-depths';
import { MAP_MARGIN, smoothTyres } from './racing2-wheels';
import { UnusablePaintingError, asWebp, shapesOf, type Raster } from './shooter2-raster';

const SIDE = 2048;
const GAP = 6;
/** From here on a pixel counts as the racer. */
const SOLID = 100;

/** The part of a view that must stay put, from the top (0) to the bottom (1):
 * the wheels or the hull, which stand on the track, and for a runner, or on an
 * animal, the head and back, which must ride steadily while the legs differ at
 * every step. */
const STEADY: Record<Racing2Ride, readonly [from: number, to: number]> = {
  hover: [0, 1],
  kart: [0.6, 1],
  moto: [0.76, 1],
  jetski: [0.72, 1],
  runner: [0, 0.5],
  plane: [0, 1],
  mount: [0, 0.62],
  swimmer: [0, 1],
};
/** How large each view is wanted on the sheet against its painting, before all
 * are made as large as fits: the player largest, then rivals near, then far. */
function wanted(ride: Racing2Ride, shape: RacerShape, near: boolean): number {
  const board = racerBoard(ride, shape);
  const cell = board.cell[0];
  const mine = bodyOf(shape) === 'player';
  const { dots } = racerBoards(ride);
  if (dots) return dots[mine ? 0 : 1] / dotsOf(ride, board);
  if (ride === 'hover') return (mine ? 512 : near ? 250 : 158) / cell;
  if (ride === 'kart') return (mine ? 480 : near ? 330 : 170) / cell;
  if (ride === 'runner') return (mine ? 250 : 200) / cell;
  // Its rows are how it climbs and dives, near or far.
  if (ride === 'plane') return (mine ? 520 : 290) / cell;
  return ((mine ? 132 : near ? 91 : 47) * 2 * racerBoards(ride).half[0]) / cell;
}

/** Everything of the background's colour taken out of a picture. */
export async function cutFromBack(
  picture: Buffer,
  back: Back,
  size: { width: number; height: number },
): Promise<Raster> {
  const { width: w, height: h } = size;
  const paint = await sharp(picture)
    .removeAlpha()
    .resize(w, h, { fit: 'fill', kernel: 'lanczos3' })
    .raw()
    .toBuffer();
  const green = back === 'green';
  const key = [1, 3, 5].map((k) => parseInt(BACKS[back].slice(k, k + 2), 16));
  const data = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const rgb = [paint[i * 3]!, paint[i * 3 + 1]!, paint[i * 3 + 2]!];
    const [r, g, b] = rgb as [number, number, number];
    const over = green ? g - Math.max(r, b) : Math.min(r, b) - g;
    const alpha = over <= 40 ? 1 : over >= 200 ? 0 : (200 - over) / 160;
    if (alpha === 0) continue;
    // The background is taken back out of an edge it shines through, and what
    // the paint soaked up of it further in.
    const c = rgb.map((v, k) => Math.max(0, Math.min(255, (v - (1 - alpha) * key[k]!) / alpha)));
    const room = alpha < 1 ? 6 : 24;
    if (green) c[1] = Math.min(c[1]!, Math.max(c[0]!, c[2]!) + room);
    else {
      const pink = Math.max(0, Math.min(c[0]!, c[2]!) - c[1]! - (alpha < 1 ? 40 : 90));
      c[0] = c[0]! - pink;
      c[2] = c[2]! - pink;
    }
    data[i * 4] = c[0]!;
    data[i * 4 + 1] = c[1]!;
    data[i * 4 + 2] = c[2]!;
    data[i * 4 + 3] = Math.round(alpha * 255);
  }
  return { data, w, h };
}

interface Cell {
  x: number;
  y: number;
  w: number;
  h: number;
}
const on = ({ data, w }: Raster, cell: Cell, i: number, j: number) =>
  i >= 0 &&
  j >= 0 &&
  i < cell.w &&
  j < cell.h &&
  data[((cell.y + j) * w + cell.x + i) * 4 + 3]! > SOLID;

/** Share of two outlines, `paint` moved by (dx, dy), that both cover. */
function shared(
  model: Raster,
  paint: Raster,
  cell: Cell,
  [from, to]: readonly [number, number],
  dx: number,
  dy: number,
  step: number,
): number {
  let both = 0;
  let any = 0;
  for (let j = Math.round(cell.h * from); j < cell.h * to; j += step)
    for (let i = 0; i < cell.w; i += step) {
      const a = on(model, cell, i, j);
      const b = on(paint, cell, i + dx, j + dy);
      if (a || b) any++;
      if (a && b) both++;
    }
  return any ? both / any : 0;
}

/** How far a painted view lies off its model. */
function strayed(model: Raster, paint: Raster, cell: Cell, part: readonly [number, number]) {
  let best = { dx: 0, dy: 0, fit: -1 };
  for (const [reach, by, step] of [
    [30, 6, 6],
    [6, 2, 3],
    [2, 1, 2],
  ] as const) {
    const { dx: cx, dy: cy } = best;
    best = { dx: cx, dy: cy, fit: -1 };
    for (let dy = cy - reach; dy <= cy + reach; dy += by)
      for (let dx = cx - reach; dx <= cx + reach; dx += by) {
        const fit = shared(model, paint, cell, part, dx, dy, step);
        if (fit > best.fit) best = { dx, dy, fit };
      }
  }
  return best;
}

/** Hides what lies loose beside the racer in a view: bits of its neighbour. */
function alone({ data, w }: Raster, cell: Cell): void {
  const size = cell.w * cell.h;
  const alphaAt = (q: number) =>
    ((cell.y + Math.floor(q / cell.w)) * w + cell.x + (q % cell.w)) * 4 + 3;
  const seen = new Uint8Array(size);
  const shapes: number[][] = [];
  for (let start = 0; start < size; start++) {
    if (seen[start] || data[alphaAt(start)]! <= 24) continue;
    const shape = [start];
    seen[start] = 1;
    for (let k = 0; k < shape.length; k++) {
      const q = shape[k]!;
      const i = q % cell.w;
      for (const t of [i ? q - 1 : -1, i < cell.w - 1 ? q + 1 : -1, q - cell.w, q + cell.w])
        if (t >= 0 && t < size && !seen[t] && data[alphaAt(t)]! > 24) {
          seen[t] = 1;
          shape.push(t);
        }
    }
    shapes.push(shape);
  }
  const main = Math.max(0, ...shapes.map((shape) => shape.length));
  for (const shape of shapes)
    if (shape.length < main * 0.02) for (const q of shape) data[alphaAt(q)] = 0;
}

export interface RacerView {
  /** Seen from the board's greater height. */
  near: boolean;
  /** Trimmed (PNG). */
  picture: Buffer;
  w: number;
  h: number;
  /** The part of the whole view it covers: left, low, right, high, -1 to 1. */
  place: readonly [number, number, number, number];
  /** The same with smooth tyres, and where those are (PNG, `MAP_MARGIN` wider on
   * every side), for a racer whose wheels turn. */
  rolling?: { picture: Buffer; map: Buffer };
  /** How deep in the water each point of it is (PNG, as wide as that), for one
   * that swims. */
  depths?: Buffer;
}
/** How little the left of a view looks like the right, 0 to 1: the mean
 * difference between it and its own mirror image, legs left out. `middle`: where
 * its racer stands, in parts of the view's width. */
function uneven({ data, w }: Raster, { x, y, w: cw, h: ch }: Cell, middle: number): number {
  const SPOT = 6;
  const colour = (from: number, to: number): number[] | null => {
    const sum = [0, 0, 0];
    let any = 0;
    for (let j = 0; j < SPOT; j += 2)
      for (let i = 0; i < SPOT; i += 2) {
        if (from + i < 0 || from + i >= cw) continue;
        const at = ((y + to + j) * w + x + from + i) * 4;
        if (data[at + 3]! <= SOLID) continue;
        any++;
        for (let k = 0; k < 3; k++) sum[k]! += data[at + k]!;
      }
    return any ? sum.map((v) => v / any) : null;
  };
  let least = 1;
  for (let axis = Math.round(cw * (middle - 0.1)); axis <= cw * (middle + 0.1); axis += 3) {
    let apart = 0;
    let any = 0;
    for (let j = Math.round(ch * 0.05); j < ch * 0.68; j += SPOT)
      for (let i = 0; i < Math.max(axis, cw - axis); i += SPOT) {
        const [left, right] = [colour(axis - i - SPOT, j), colour(axis + i, j)];
        if (!left && !right) continue;
        any++;
        apart +=
          left && right ? Math.min(1, Math.hypot(...left.map((v, k) => v - right[k]!)) / 160) : 1;
      }
    if (any) least = Math.min(least, apart / any);
  }
  return least;
}
/** The most an animal seen from straight behind may be less even than its model:
 * of 36 test paintings the four that came back turned were at 0.32 to 0.4, all
 * others below 0.18 (2026-12-30). */
const MOST_UNEVEN = 0.25;

export interface CutRacer {
  views: RacerView[];
  /** By view: the share of the model's outline and the painting's both cover. */
  fits: number[];
}

/** How much less even than their models the views from straight behind are. */
export function turnedBy(paint: Raster, model: Raster, board: RacerBoard): number {
  const { frames, window } = board;
  const [w, h] = board.cell;
  // What is seen from straight behind stands in the middle of the race's own view.
  const middle = window ? -window[0] / (window[2] - window[0]) : 0.5;
  return Array.from({ length: frames }, (_, n) => {
    const cell = { x: n * w, y: 0, w, h };
    return uneven(paint, cell, middle) - uneven(model, cell, middle);
  }).sort((a, b) => a - b)[frames >> 1]!;
}

/** The least a view may share with its model, and the least they may on the
 * whole: below it the painter drew something else, or left a view out. */
export const LEAST_FIT = { view: 0.45, board: 0.6 } as const;

/** `row`: the painting is that row of the board alone. `straight`: its views from
 * straight behind must not be turned. */
export async function cutRacer(
  painting: Buffer,
  ride: Racing2Ride,
  shape: RacerShape,
  back: Back,
  { row, straight = false }: { row?: number; straight?: boolean } = {},
): Promise<CutRacer> {
  const whole = racerBoard(ride, shape);
  const board = row === undefined ? whole : { ...whole, rows: 1, turns: [whole.turns[row]!] };
  const [w, h] = board.cell;
  const one = <T extends Raster>(all: T | null): T | null => {
    if (!all || row === undefined) return all;
    const size = all.data.length / whole.rows;
    return { ...all, data: all.data.subarray(row * size, (row + 1) * size), h: all.h / whole.rows };
  };
  const [models, paint, turning, deeps] = await Promise.all([
    boardModels(ride, shape),
    cutFromBack(painting, back, boardSize(board)),
    boardWheels(ride, shape),
    boardDepths(ride, shape),
  ]);
  const [model, wheels, deep] = [one(models)!, one(turning), one(deeps)];
  const [x0, y0, x1, y1] = board.window ?? [-1, -1, 1, 1];
  const list = board.above.flatMap((above) =>
    Array.from(
      { length: board.hangs.length * board.turns.length * board.frames },
      () => above === board.above[0],
    ),
  );
  const fits: number[] = [];
  const views = await Promise.all(
    list.map(async (near, n): Promise<RacerView> => {
      const cell = { x: (n % board.cols) * w, y: Math.floor(n / board.cols) * h, w, h };
      alone(paint, cell);
      const { dx, dy } = strayed(model, paint, cell, STEADY[ride]);
      fits[n] = shared(model, paint, cell, [0, 1], dx, dy, 3);
      let [left, top, right, bottom] = [w, h, -1, -1];
      for (let j = 0; j < h; j++)
        for (let i = 0; i < w; i++)
          if (on(paint, cell, i, j)) {
            left = Math.min(left, i);
            right = Math.max(right, i);
            top = Math.min(top, j);
            bottom = Math.max(bottom, j);
          }
      if (right < 0) throw new UnusablePaintingError(`view ${n + 1} is empty`);
      const [pw, ph] = [right - left + 1, bottom - top + 1];
      const trimmed = () => {
        const cut = Buffer.alloc(pw * ph * 4);
        for (let j = 0; j < ph; j++) {
          const from = ((cell.y + top + j) * paint.w + cell.x + left) * 4;
          paint.data.copy(cut, j * pw * 4, from, from + pw * 4);
        }
        return sharp(cut, { raw: { width: pw, height: ph, channels: 4 } })
          .png({ compressionLevel: 6 })
          .toBuffer();
      };
      const picture = trimmed();
      let depths: Promise<Buffer> | undefined;
      if (deep) {
        const part = {
          x: left - MAP_MARGIN,
          y: top - MAP_MARGIN,
          w: pw + 2 * MAP_MARGIN,
          h: ph + 2 * MAP_MARGIN,
        };
        const map = depthsOf(deep, cell, part, dx, dy, dotsOf(ride, board));
        depths = sharp(map, { raw: { width: part.w, height: part.h, channels: 3 } })
          .png({ compressionLevel: 6 })
          .toBuffer();
      }
      let rolling: Promise<Buffer[]> | undefined;
      if (wheels) {
        const map = smoothTyres(ride, paint, wheels, cell, dx, dy);
        const [mw, mh] = [pw + 2 * MAP_MARGIN, ph + 2 * MAP_MARGIN];
        const [x, y] = [left - MAP_MARGIN, top - MAP_MARGIN];
        const cut = Buffer.alloc(mw * mh * 3);
        const [i0, i1] = [Math.max(0, -x), Math.min(mw, w - x)];
        for (let j = Math.max(0, -y); j < Math.min(mh, h - y); j++)
          map.copy(cut, (j * mw + i0) * 3, ((y + j) * w + x + i0) * 3, ((y + j) * w + x + i1) * 3);
        rolling = Promise.all([
          trimmed(),
          sharp(cut, { raw: { width: mw, height: mh, channels: 3 } })
            .png({ compressionLevel: 6 })
            .toBuffer(),
        ]);
      }
      const across = (i: number) => x0 + ((i - dx) / w) * (x1 - x0);
      const up = (j: number) => y1 - ((j - dy) / h) * (y1 - y0);
      return {
        near,
        picture: await picture,
        w: pw,
        h: ph,
        place: [across(left), up(bottom + 1), across(right + 1), up(top)],
        ...(depths ? { depths: await depths } : {}),
        ...(rolling
          ? await rolling.then(([smoothed, map]) => ({
              rolling: { picture: smoothed!, map: map! },
            }))
          : {}),
      };
    }),
  );
  const mean = fits.reduce((sum, fit) => sum + fit, 0) / fits.length;
  const worst = fits.indexOf(Math.min(...fits));
  if (mean < LEAST_FIT.board || fits[worst]! < LEAST_FIT.view)
    throw new UnusablePaintingError(
      `the views do not match the models (${Math.round(mean * 100)}% on the whole, view ${worst + 1} ${Math.round(fits[worst]! * 100)}%)`,
    );
  if (straight && board.turns[0] === 0) {
    const over = turnedBy(paint, model, board);
    if (over > MOST_UNEVEN)
      throw new UnusablePaintingError(
        `the views from straight behind are turned (${Math.round(over * 100)})`,
      );
  }
  return { views, fits };
}

interface Spot {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** Shelves, tallest first, at `k` times the wanted sizes; null when they do not
 * all fit. */
function shelved(sizes: readonly { w: number; h: number }[], k: number): Spot[] | null {
  const tall = sizes
    .map(({ w, h }, i) => ({ i, w: Math.round(w * k), h: Math.round(h * k) }))
    .sort((a, b) => b.h - a.h || b.w - a.w);
  const shelves: { x: number; y: number; h: number }[] = [];
  const spots: Spot[] = [];
  let bottom = GAP;
  for (const { i, w, h } of tall) {
    let shelf = shelves
      .filter((one) => one.x + w + GAP <= SIDE && one.h >= h)
      .sort((a, b) => a.h - b.h || b.x - a.x)[0];
    if (!shelf) {
      shelf = { x: GAP, y: bottom, h };
      shelves.push(shelf);
      bottom += h + GAP;
      if (bottom > SIDE) return null;
    }
    spots[i] = { x: shelf.x, y: shelf.y, w, h };
    shelf.x += w + GAP;
  }
  return spots;
}

/** The maps of the wheels, or of the depths, laid out as the sheet of racers is,
 * at half its size (lossless WebP): the chip looks both up at the same place. */
async function mapSheet(
  maps: readonly Buffer[],
  spots: readonly Spot[],
  /** What can be told between two points; the way round a wheel cannot. */
  mixed: readonly number[],
): Promise<Buffer> {
  const side = SIDE / 2;
  const data = Buffer.alloc(side * side * 3);
  await Promise.all(
    maps.map(async (png, n) => {
      const { data: map, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
      const spot = spots[n]!;
      const [kx, ky] = [
        (info.width - 2 * MAP_MARGIN) / spot.w,
        (info.height - 2 * MAP_MARGIN) / spot.h,
      ];
      // Into the gap round a view too, but never into its neighbour's half.
      const reach = GAP / 2;
      for (let y = Math.ceil((spot.y - reach) / 2); y * 2 + 1 < spot.y + spot.h + reach; y++)
        for (let x = Math.ceil((spot.x - reach) / 2); x * 2 + 1 < spot.x + spot.w + reach; x++) {
          const mx = (x * 2 + 1 - spot.x) * kx + MAP_MARGIN - 0.5;
          const my = (y * 2 + 1 - spot.y) * ky + MAP_MARGIN - 0.5;
          const from = (dx: number, dy: number) =>
            (Math.max(0, Math.min(info.height - 1, Math.round(my + dy))) * info.width +
              Math.max(0, Math.min(info.width - 1, Math.round(mx + dx)))) *
            3;
          const to = (y * side + x) * 3;
          data[to] = map[from(0, 0)]!;
          for (const k of mixed) {
            let sum = 0;
            for (const dy of [-0.5, 0.5])
              for (const dx of [-0.5, 0.5]) sum += map[from(dx * kx, dy * ky) + k]!;
            data[to + k] = Math.round(sum / 4);
          }
        }
    }),
  );
  return sharp(data, { raw: { width: side, height: side, channels: 3 } })
    .webp({ lossless: true, effort: 4 })
    .toBuffer();
}

/** All five on one sheet: the player, then the rivals in the order of the grid,
 * each with the shape its board had; and a second one of their wheels, when they
 * have any that turn, or of how deep they lie, when they swim. */
export async function packRacers(
  ride: Racing2Ride,
  racers: readonly { shape: RacerShape; views: readonly RacerView[] }[],
): Promise<{ webp: Buffer; sheet: Racing2Sheet; wheels?: Buffer; depths?: Buffer }> {
  const all = racers.flatMap(({ shape, views }) =>
    views.map((view) => ({ ...view, want: wanted(ride, shape, view.near) })),
  );
  const sizes = all.map(({ w, h, want }) => ({ w: w * want, h: h * want }));
  // Never larger than it was painted.
  let k = Math.min(1.85, 1 / Math.max(...all.map(({ want }) => want)));
  let spots = shelved(sizes, k);
  while (!spots) spots = shelved(sizes, (k -= 0.005));
  const placed = await Promise.all(
    all.map(async ({ picture, rolling }, i) => {
      const { x, y, w, h } = spots[i]!;
      const input = await sharp(rolling?.picture ?? picture)
        .resize(w, h, { fit: 'fill', kernel: 'lanczos3' })
        .png({ compressionLevel: 3 })
        .toBuffer();
      return { input, left: x, top: y };
    }),
  );
  const data = await sharp({
    create: {
      width: SIDE,
      height: SIDE,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite(placed)
    .raw()
    .toBuffer();
  const { half, mid, far, scale } = racerBoards(ride);
  let next = 0;
  const sheet: Racing2Sheet = {
    size: [SIDE, SIDE],
    half,
    mid,
    far,
    ...(scale ? { scale } : {}),
    racers: racers.map(({ shape }) => {
      const { above, hangs, turns, frames, jet } = racerBoard(ride, shape);
      const beast = beastOf(shape);
      return {
        ...(jet ? { jet } : {}),
        ...(beast && RACING2_EVEN_BEASTS.includes(beast) ? { same: true } : {}),
        blocks: above.map((height) => ({
          above: height,
          turns,
          hangs,
          frames,
          cell: [0, 0] as const,
          from: [0, 0] as const,
          cols: 1,
          cuts: Array.from({ length: hangs.length * turns.length * frames }, () => {
            const { x, y, w, h } = spots[next]!;
            const [left, low, right, high] = all[next++]!.place.map(
              (v) => Math.round(v * 1e4) / 1e4,
            ) as [number, number, number, number];
            return [x, y, w, h, left, low, right, high] as const;
          }),
        })),
      };
    }),
  };
  const laid = (maps: readonly Buffer[], mixed: readonly number[]) =>
    maps.length === all.length ? mapSheet(maps, spots, mixed) : undefined;
  const [webp, wheels, depths] = await Promise.all([
    asWebp({ data, w: SIDE, h: SIDE }),
    laid(
      all.flatMap(({ rolling }) => (rolling ? [rolling.map] : [])),
      [1, 2],
    ),
    laid(
      all.flatMap((view) => (view.depths ? [view.depths] : [])),
      [0, 1],
    ),
  ]);
  return { webp, sheet, ...(wheels ? { wheels } : {}), ...(depths ? { depths } : {}) };
}

// --------------------------------------------------------- the player's looks

export const MODEL_SHEET_SIZE = { width: 1536, height: 1024 } as const;

/** Refuses a model sheet that is not three whole figures of one height, side
 * by side. */
export async function checkModelSheet(sheet: Buffer): Promise<void> {
  const { width, height } = MODEL_SHEET_SIZE;
  const whole = await cutFromBack(sheet, 'green', MODEL_SHEET_SIZE);
  const figures = shapesOf(whole, SOLID, (width * height) / 70).map(({ pixels }) => {
    let [left, right, top, bottom]: [number, number, number, number] = [width, 0, height, 0];
    for (const p of pixels) {
      const x = p % width;
      const y = (p - x) / width;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
    return { left, right, top, bottom };
  });
  if (figures.length !== 3)
    throw new UnusablePaintingError(`the model sheet shows ${figures.length} figures, not three`);
  const tall = figures.map(({ top, bottom }) => bottom - top);
  if (Math.min(...tall) < height * 0.5 || Math.min(...tall) < Math.max(...tall) * 0.86)
    throw new UnusablePaintingError('the three figures are not one size');
  if (
    figures.some(
      ({ left, right, top, bottom }) =>
        left < 2 || right > width - 3 || top < 2 || bottom > height - 3,
    )
  )
    throw new UnusablePaintingError('a figure is cut off');
}

/** A racer as it was painted, from straight behind and turned as far as its
 * board goes, on plain grey (PNG): what the cover and the story are painted
 * after. */
export async function racerPortrait(
  ride: Racing2Ride,
  shape: RacerShape,
  { views }: Pick<CutRacer, 'views'>,
): Promise<Buffer> {
  const { hangs, turns, frames } = racerBoard(ride, shape);
  const upright = hangs.indexOf(0) * turns.length * frames;
  const shown = [upright, upright + (turns.length - 1) * frames].map((n) => views[n]!);
  const side = 640;
  return sharp({
    create: { width: 2 * side, height: side, channels: 3, background: '#8a8f98' },
  })
    .composite(
      await Promise.all(
        shown.map(async ({ picture }, n) => {
          const { data, info } = await sharp(picture)
            .resize(side - 40, side - 40, { fit: 'inside' })
            .png()
            .toBuffer({ resolveWithObject: true });
          return {
            input: data,
            left: n * side + Math.round((side - info.width) / 2),
            top: side - 20 - info.height,
          };
        }),
      ),
    )
    .png()
    .toBuffer();
}
