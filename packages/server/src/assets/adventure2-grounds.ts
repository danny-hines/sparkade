// The ground of an adventure2 area: all of its rooms as one picture, for each
// of its two worlds. A painter is given a plan of flat colours to paint over,
// and what comes back is held against that plan, because the hero walks into
// its walls and falls into its drops: a painting in which they stand somewhere
// else is not used.
import sharp from 'sharp';
import {
  ADVENTURE2_AREA_COLS as AREA_COLS,
  ADVENTURE2_AREA_ROWS as AREA_ROWS,
  ADVENTURE2_COLS as COLS,
  ADVENTURE2_ROWS as ROWS,
  type Adventure2Room,
  type Adventure2World,
} from '@sparkade/shared';
import { UnusablePaintingError } from './shooter2-raster';

const T = 16;
const ROOM_W = COLS * T;
const ROOM_H = ROWS * T;
/** The size it is painted at: the most a painter gives, 2.4 pixels to a world
 * unit, where the game draws 2. */
export const GROUND_SIZE = { width: 2464, height: 1848 } as const;
/** The size it is stored at: a kiosk cannot hold a picture over 2048 wide. */
const STORED = { width: 2048, height: 1536 } as const;

/** Plans are worked out at half the size they are painted at. */
const HALF = { w: GROUND_SIZE.width / 2, h: GROUND_SIZE.height / 2 } as const;
/** Plan pixels to a world unit. */
export const K = HALF.w / (AREA_COLS * ROOM_W);
/** How tall a wall's front and a drop's inner side are, in world units. */
const FRONT_H = 13;
const LEDGE_H = 9;

const FLOOR = 0;
const WALL = 1;
const FRONT = 2;
const DROP = 3;
const LEDGE = 4;
/** What the wording calls pale grey, blue, dark navy, black and brown. */
const PLAN_COLOURS = [
  [204, 204, 204],
  [92, 124, 200],
  [44, 58, 112],
  [14, 14, 18],
  [122, 78, 52],
] as const;

export interface GroundPlan {
  w: number;
  h: number;
  /** What each pixel is. */
  what: Uint8Array;
}
/** How much an area's edges wander, in world units: cut stone, or grown. */
export const WANDER = { built: 1.2, natural: 4.5 } as const;
export type GroundEdges = keyof typeof WANDER;

const hash = (x: number, y: number, s: number): number => {
  const h = (x * 374761393 + y * 668265263 + s * 974711) | 0;
  const g = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((g ^ (g >>> 16)) >>> 0) / 4294967296;
};
/** Smooth noise, -0.5 to 0.5. */
function noise(x: number, y: number, s: number): number {
  const [i, j] = [Math.floor(x), Math.floor(y)];
  const [u, v] = [x - i, y - j];
  const [a, b] = [u * u * (3 - 2 * u), v * v * (3 - 2 * v)];
  const top = hash(i, j, s) * (1 - a) + hash(i + 1, j, s) * a;
  const low = hash(i, j + 1, s) * (1 - a) + hash(i + 1, j + 1, s) * a;
  return top * (1 - b) + low * b - 0.5;
}

/** What stands where in an area, in one of its worlds. A place in it without a
 * room is one solid mass. */
export function groundPlan(
  rooms: readonly Adventure2Room[],
  world: Adventure2World,
  edges: GroundEdges,
): GroundPlan {
  const { w, h } = HALF;
  const [across, down] = [AREA_COLS * COLS, AREA_ROWS * ROWS];
  // 0 floor, 1 wall, 2 drop; the outermost tiles go on past the picture.
  const tiles = new Uint8Array(across * down).fill(1);
  for (const { cell, worlds } of rooms)
    worlds[world]!.forEach((line, y) => {
      for (let x = 0; x < COLS; x++)
        tiles[(cell[1] * ROWS + y) * across + cell[0] * COLS + x] =
          line[x] === '#' ? 1 : line[x] === '~' ? 2 : 0;
    });
  const tile = (x: number, y: number) =>
    tiles[Math.max(0, Math.min(down - 1, y)) * across + Math.max(0, Math.min(across - 1, x))]!;
  const wander = WANDER[edges];
  const solid = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [px, py] = [(x + 0.5) / K, (y + 0.5) / K];
      const shift = (s: number) =>
        wander * (noise(px / 17, py / 17, s) * 1.7 + noise(px / 6, py / 6, s + 1) * 0.7);
      const [gx, gy] = [(px + shift(1)) / T - 0.5, (py + shift(3)) / T - 0.5];
      const [i, j] = [Math.floor(gx), Math.floor(gy)];
      const [a, b] = [gx - i, gy - j];
      // Rounded corners: what most of the four tiles around the place are.
      const share = [0, 0, 0];
      share[tile(i, j)]! += (1 - a) * (1 - b);
      share[tile(i + 1, j)]! += a * (1 - b);
      share[tile(i, j + 1)]! += (1 - a) * b;
      share[tile(i + 1, j + 1)]! += a * b;
      const [floor, wall, drop] = share as [number, number, number];
      solid[y * w + x] = wall >= 0.5 ? 1 : floor > 0.5 ? 0 : drop >= wall ? 2 : 1;
    }
  const what = new Uint8Array(w * h);
  const [front, ledge] = [Math.round(FRONT_H * K), Math.round(LEDGE_H * K)];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (solid[i] === 1) what[i] = y + front < h && solid[i + front * w] !== 1 ? FRONT : WALL;
      else if (solid[i] === 2) what[i] = y >= ledge && solid[i - ledge * w] !== 2 ? LEDGE : DROP;
      else what[i] = FLOOR;
    }
  return { w, h, what };
}

const inColours = (
  { w, h, what }: GroundPlan,
  colours: readonly (readonly [number, number, number])[],
  grain = 0,
) => {
  const data = Buffer.alloc(w * h * 3);
  for (let i = 0; i < w * h; i++) {
    const colour = colours[what[i]!]!;
    const speck = grain ? (hash(i % w, Math.floor(i / w), 9) - 0.5) * grain : 0;
    for (let c = 0; c < 3; c++) data[i * 3 + c] = Math.max(0, Math.min(255, colour[c]! + speck));
  }
  return sharp(data, { raw: { width: w, height: h, channels: 3 } });
};
/** The plan as a painter is given it (PNG). */
export const planPicture = (plan: GroundPlan): Promise<Buffer> =>
  inColours(plan, PLAN_COLOURS)
    .resize(GROUND_SIZE.width, GROUND_SIZE.height, { kernel: 'nearest' })
    .png()
    .toBuffer();

/** The colours of a ground nobody painted. */
export interface GroundColours {
  floor: string;
  wall: string;
  drop: string;
}
const rgb = (hex: string): [number, number, number] => {
  const n = parseInt(hex.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
};
/** An area drawn plainly in its own colours, for one that could not be painted
 * (PNG). */
export function drawnGround(plan: GroundPlan, colours: GroundColours): Promise<Buffer> {
  const [floor, wall, drop] = [colours.floor, colours.wall, colours.drop].map(rgb);
  const dim = (colour: readonly number[], k: number) =>
    colour.map((v) => v * k) as unknown as [number, number, number];
  return inColours(plan, [floor!, wall!, dim(wall!, 0.55), dim(drop!, 0.4), dim(wall!, 0.4)], 14)
    .resize(GROUND_SIZE.width, GROUND_SIZE.height, { kernel: 'cubic' })
    .png()
    .toBuffer();
}

/** A plan picture in other colours: what the mock painter paints. */
export async function recoloured(plan: Buffer, colours: GroundColours): Promise<Buffer> {
  const { w, h } = HALF;
  const data = await sharp(plan).resize(w, h, { kernel: 'nearest' }).removeAlpha().raw().toBuffer();
  const what = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    let least = Infinity;
    for (const [n, colour] of PLAN_COLOURS.entries()) {
      const off = colour.reduce((sum, v, c) => sum + Math.abs(v - data[i * 3 + c]!), 0);
      if (off < least) [least, what[i]] = [off, n];
    }
  }
  return drawnGround({ w, h, what }, colours);
}

/** A close look at a painted ground where it shows most: some floor, the top
 * and front of a wall, the lip of a drop. The painter of the area's other
 * world takes its materials from it. */
export async function groundDetail(painting: Buffer, { w, h, what }: GroundPlan): Promise<Buffer> {
  const [width, height] = [Math.round(250 * K), Math.round(200 * K)];
  let best = { score: -1, left: 0, top: 0 };
  for (let top = 0; top + height <= h; top += 20)
    for (let left = 0; left + width <= w; left += 20) {
      const share = [0, 0, 0, 0, 0];
      let n = 0;
      for (let y = top; y < top + height; y += 6)
        for (let x = left; x < left + width; x += 6, n++) share[what[y * w + x]!]!++;
      const part = (kind: number, enough: number) => Math.min(1, share[kind]! / n / enough);
      const score =
        part(FLOOR, 0.4) +
        part(WALL, 0.12) +
        part(FRONT, 0.05) +
        part(DROP, 0.1) / 2 +
        part(LEDGE, 0.03) / 2;
      if (score > best.score) best = { score, left, top };
    }
  const whole = await sharp(painting)
    .resize(GROUND_SIZE.width, GROUND_SIZE.height, { fit: 'fill' })
    .toBuffer();
  return sharp(whole)
    .extract({ left: best.left * 2, top: best.top * 2, width: width * 2, height: height * 2 })
    .resize(1200, 960)
    .png()
    .toBuffer();
}

// ---------------------------------------------------------------- the check

/** How far to each side of an edge it is looked for, in plan pixels. */
const SPAN = Math.round(12 * K);
/** Half the length of edge looked at, along it. */
const ALONG = Math.round(8 * K);
/** How different the two sides of an edge must look, of 441. */
const PLAIN_ENOUGH = 24;
/** And how much more than that a wall that does not belong has to show, so that
 * a crack or a line between two flagstones is not taken for one. */
const STRAY_ENOUGH = 38;

type At = (x: number, y: number) => readonly [number, number, number];
interface Edge {
  x: number;
  y: number;
  /** An upright edge, or a level one. */
  upright: boolean;
  /** What is before it: 0 floor, 1 wall, 2 drop. */
  before: number;
  after: number;
  /** How plainly the picture shows it where it belongs. */
  shows: number;
  kept: boolean;
}

/** What a hero meets at each pixel: 0 floor, 1 wall, 2 drop. */
export const kinds = ({ what }: GroundPlan): Uint8Array =>
  what.map((v) => (v === FLOOR ? 0 : v === WALL || v === FRONT ? 1 : 2));

/** Every short straight stretch of a plan's edges, with how plainly a picture
 * shows it, there and nearby. */
function edgesOf({ w, h }: GroundPlan, kind: Uint8Array, at: At): Edge[] {
  const found: Edge[] = [];
  const margin = SPAN + ALONG;
  for (const [dx, dy] of [
    [1, 0],
    [0, 1],
  ] as const) {
    const [stepX, stepY] = dx ? [1, 6] : [6, 1];
    const [cross, along] = [dx + dy * w, dy + dx * w];
    for (let y = margin; y < h - margin; y += stepY)
      for (let x = margin; x < w - margin; x += stepX) {
        const i = y * w + x;
        const [before, after] = [kind[i]!, kind[i + cross]!];
        if (before === after) continue;
        let clean = true;
        for (let k = 2; k <= SPAN * 0.6 && clean; k++)
          clean = kind[i - cross * k] === before && kind[i + cross * (k + 1)] === after;
        for (let s = -ALONG; s <= ALONG && clean; s += 2) {
          clean = false;
          for (let k = -5; k <= 5 && !clean; k++)
            clean = kind[i + along * s + cross * k] !== kind[i + along * s + cross * (k + 1)];
        }
        if (!clean) continue;
        // The picture's colours straight across the edge.
        const line: [number, number, number][] = [];
        for (let k = -SPAN; k <= SPAN + 1; k++) {
          const sum: [number, number, number] = [0, 0, 0];
          let n = 0;
          for (let s = -ALONG; s <= ALONG; s += 2, n++) {
            const c = at(x + dx * k + dy * s, y + dy * k + dx * s);
            for (let q = 0; q < 3; q++) sum[q]! += c[q]!;
          }
          line.push([sum[0] / n, sum[1] / n, sum[2] / n]);
        }
        let [best, shows] = [0, 0];
        for (let k = -SPAN; k <= SPAN; k++) {
          const p = line[Math.max(0, k + SPAN - 2)]!;
          const q = line[Math.min(line.length - 1, k + SPAN + 3)]!;
          const jump = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
          if (Math.abs(k) <= 4 * K) shows = Math.max(shows, jump);
          // The line along the top of a wall's front is no edge of the wall.
          if (dy && before === 1 && k < -7 * K) continue;
          best = Math.max(best, jump * (1 - (Math.abs(k) / SPAN) * 0.15));
        }
        const kept = shows >= PLAIN_ENOUGH && shows >= best * 0.5;
        found.push({ x, y, upright: dx === 1, before, after, shows, kept });
      }
  }
  return found;
}

/** How different the two sides of a place on open floor look at the most: what
 * the lines between its stones or boards come to. */
function floorTexture({ w, h }: GroundPlan, open: (i: number) => boolean, at: At): number {
  const jumps: number[] = [];
  const margin = SPAN + ALONG;
  for (let y = margin; y < h - margin; y += 9)
    for (let x = margin; x < w - margin; x += 9) {
      const i = y * w + x;
      let clear = true;
      for (let k = -SPAN; k <= SPAN && clear; k += 3) clear = open(i + k) && open(i + k * w);
      if (!clear) continue;
      for (const [dx, dy] of [
        [1, 0],
        [0, 1],
      ] as const) {
        let most = 0;
        for (let k = -Math.round(4 * K); k <= 4 * K; k += 2) {
          const [p, q] = [-2, 3].map((off) => {
            const sum = [0, 0, 0];
            for (let s = -ALONG; s <= ALONG; s += 4) {
              const c = at(x + dx * (k + off) + dy * s, y + dy * (k + off) + dx * s);
              for (let n = 0; n < 3; n++) sum[n]! += c[n]!;
            }
            return sum.map((v) => v / (Math.floor((2 * ALONG) / 4) + 1));
          });
          most = Math.max(most, Math.hypot(...p!.map((v, n) => v - q![n]!)));
        }
        jumps.push(most);
      }
    }
  jumps.sort((a, b) => a - b);
  return jumps[Math.floor(jumps.length * 0.95)] ?? 0;
}

/** What a painting has kept of its plan. */
export interface GroundReport {
  /** Of the edges a player reads, the part that is where it belongs: over the
   * whole area, and in the room where it is least. */
  kept: number;
  worst: number;
  /** Tiles of edge that belong to the other world's plan alone. */
  leftover: number;
  /** How different the floor looks from the walls and from the drops, of 441. */
  floorToWall: number;
  floorToDrop: number;
}

/** `other`: the plan of the area's other world, for a painter who has seen some
 * of it; null for one who has not, and so cannot have painted its walls. */
export async function groundReport(
  painting: Buffer,
  mine: GroundPlan,
  other: GroundPlan | null,
): Promise<GroundReport> {
  const { w, h } = mine;
  const { data } = await sharp(painting)
    .resize(w, h, { fit: 'fill' })
    .removeAlpha()
    .blur(0.8)
    .raw()
    .toBuffer({ resolveWithObject: true });
  const at: At = (x, y) => {
    const i = (y * w + x) * 3;
    return [data[i]!, data[i + 1]!, data[i + 2]!];
  };
  const kind = kinds(mine);
  // Where a wall meets a drop nobody walks, so only the floor's edges count.
  const read = edgesOf(mine, kind, at).filter(({ before, after }) => before === 0 || after === 0);
  const share = (list: readonly Edge[]) =>
    list.length ? list.filter(({ kept }) => kept).length / list.length : 1;
  const rooms = new Map<number, Edge[]>();
  for (const edge of read) {
    const n = Math.floor(edge.y / K / ROOM_H) * AREA_COLS + Math.floor(edge.x / K / ROOM_W);
    rooms.set(n, [...(rooms.get(n) ?? []), edge]);
  }
  // The other world's edges, where this one has open floor all round.
  const clear = Math.round(7 * K);
  const strays = new Map<string, [bad: number, all: number]>();
  const theirs = other && kinds(other);
  const stray = theirs
    ? Math.max(STRAY_ENOUGH, 1.2 * floorTexture(mine, (i) => !kind[i] && !theirs[i], at))
    : 0;
  for (const { x, y, upright, shows } of other ? edgesOf(other, theirs!, at) : []) {
    const i = y * w + x;
    if (kind[i] !== 0) continue;
    const cross = upright ? 1 : w;
    let open = true;
    for (let k = -clear; k <= clear && open; k++) open = kind[i + cross * k] === 0;
    if (!open) continue;
    const key = `${upright}:${Math.floor(x / K / T)}:${Math.floor(y / K / T)}`;
    const seen = strays.get(key) ?? [0, 0];
    strays.set(key, [seen[0] + (shows >= stray ? 1 : 0), seen[1] + 1]);
  }
  const leftover = [...strays.values()].filter(([bad, all]) => bad >= 2 && bad / all > 0.6).length;
  const sums = [0, 1, 2].map(() => [0, 0, 0, 0]);
  for (let i = 0; i < w * h; i += 7) {
    const sum = sums[kind[i]!]!;
    for (let c = 0; c < 3; c++) sum[c]! += data[i * 3 + c]!;
    sum[3]!++;
  }
  const mean = sums.map((sum) => sum.slice(0, 3).map((v) => v / Math.max(1, sum[3]!)));
  const apart = (a: number, b: number) =>
    sums[a]![3] && sums[b]![3] ? Math.hypot(...mean[a]!.map((v, c) => v - mean[b]![c]!)) : 441;
  return {
    kept: share(read),
    worst: Math.min(1, ...[...rooms.values()].filter((list) => list.length > 20).map(share)),
    leftover,
    floorToWall: apart(0, 1),
    floorToDrop: apart(0, 2),
  };
}

/** How far a painting is from its plan: 0 is all of it. The good ones of the
 * trial (2026-12-26) are under 0.2; one whose walls slid by half a tile in two
 * rooms is over 0.4. */
export const groundCost = ({ kept, worst, leftover, floorToWall }: GroundReport): number =>
  1 - kept + (1 - worst) / 2 + leftover * 0.02 + Math.max(0, 45 - floorToWall) / 100;
/** Good enough to take at once. */
export const GOOD_GROUND = 0.2;
/** What is wrong with a painting nobody should have to play on, or null. */
export function groundProblem(report: GroundReport): string | null {
  if (report.kept < 0.75 || report.worst < 0.4) return 'its walls are not where they belong';
  if (report.leftover > 14) return "it shows the other world's walls";
  if (report.floorToWall < 28) return 'its walls look like its floor';
  if (report.floorToDrop < 40) return 'its drops look like its floor';
  return null;
}

export interface CutGround {
  webp: Buffer;
  cost: number;
}
/** How bright a floor is at least, of 255. Painters make a withered or a night
 * world far darker than anyone can play in (47 to 64 in the first real game). */
const FLOOR_LIGHT = 96;
/** A painting made as bright as its floor needs; its drops stay near black. */
async function lit(painting: Buffer, { w, h, what }: GroundPlan): Promise<Buffer> {
  const data = await sharp(painting).resize(w, h, { fit: 'fill' }).removeAlpha().raw().toBuffer();
  let [sum, n] = [0, 0];
  for (let i = 0; i < what.length; i += 5) {
    if (what[i] !== FLOOR) continue;
    sum += data[i * 3]! * 0.299 + data[i * 3 + 1]! * 0.587 + data[i * 3 + 2]! * 0.114;
    n++;
  }
  const more = n && sum ? Math.min(2, (FLOOR_LIGHT * n) / sum) : 1;
  if (more < 1.05) return painting;
  return sharp(painting).removeAlpha().linear(more, 0).png({ compressionLevel: 1 }).toBuffer();
}

/** A painted ground as the game's own, or an error that says what is wrong. */
export async function cutGround(
  painting: Buffer,
  mine: GroundPlan,
  other: GroundPlan | null,
  rows?: number,
): Promise<CutGround> {
  const seen = await lit(painting, mine);
  const report = await groundReport(seen, mine, other);
  const problem = groundProblem(report);
  if (problem) throw new UnusablePaintingError(problem);
  return { webp: await storedGround(seen, rows), cost: groundCost(report) };
}
/** `rows`: how many rows of rooms are stored, from the top. */
export const storedGround = (painting: Buffer, rows: number = AREA_ROWS): Promise<Buffer> =>
  sharp(painting)
    .resize(STORED.width, STORED.height, { fit: 'fill', kernel: 'lanczos3' })
    .extract({
      left: 0,
      top: 0,
      width: STORED.width,
      height: Math.round((STORED.height * rows) / AREA_ROWS),
    })
    .removeAlpha()
    .webp({ quality: 88 })
    .toBuffer();
