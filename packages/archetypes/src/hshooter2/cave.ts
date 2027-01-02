// The caves of a V2 horizontal shooter. A cave is shaped here, by code, as
// smooth outlines of its roof, its floor and the rocks that hang in it; the
// image model then paints over that outline, and where the paint really came to
// lie is what the ship runs into (`CaveRock`, read from the painting's own
// alpha). So there are three steps, each with its own part of this file:
//
// - `caveShape`: the outline handed to the painter, as rock or in another form
//   (`wall-forms.ts`);
// - `packRock` and `CaveWalls`: the painted rock, stored and asked about;
// - `caveProblem`: whether the painted cave can still be flown.
//
// Everything is in world units, y down from the top of the screen.
import { INTERNAL_HEIGHT, INTERNAL_WIDTH, type CaveRock } from '@sparkade/shared';
import { FORMS, TILE, depths, type Passage, type WallForm } from './wall-forms';

export const CAVE_H = INTERNAL_HEIGHT;

// ------------------------------------------------------------------- shape

export type CavePoint = readonly [x: number, y: number];
export interface CaveShape {
  width: number;
  /** What kind of outline it is. */
  form: WallForm;
  /** How far the rock comes down from the top, and up from the bottom, at each
   * unit of the cave's length. */
  ceil: Float32Array;
  floor: Float32Array;
  /** Rocks hanging in the open, as closed outlines. */
  islands: CavePoint[][];
}
export interface CaveStyle {
  /** The least open height, in units. */
  gap: number;
  /** How far the rock comes in, 1 as in the trial. */
  deep: number;
}
export const CAVE_STYLES = {
  level1: { gap: 122, deep: 0.88 },
  level2: { gap: 114, deep: 1 },
  level3: { gap: 108, deep: 1.1 },
} as const satisfies Record<string, CaveStyle>;

/** Depth of roof and floor, in tiles, in the middle of each kind of stretch. */
const STRETCHES = {
  open: [2.6, 2.2],
  pinch: [5.2, 5],
  high: [2.6, 8],
  low: [8.2, 2.2],
  teeth: [2.8, 2.6],
  split: [2.6, 2.2],
  shelf: [5, 2.4],
  mound: [2.8, 5.6],
} as const;
type Stretch = keyof typeof STRETCHES;

const random = (seed: number) => {
  let s = seed >>> 0;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32;
};
const ease = (t: number) => t * t * (3 - 2 * t);
const clamp = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v));

/** Ripples along a wall, so no stretch of it is ever straight. */
function ripples(next: () => number): (x: number) => number {
  const waves = [
    [TILE * 7.3, 0.28],
    [TILE * 3.1, 0.16],
    [TILE * 1.37, 0.07],
  ].map(([length, size]) => ({ length: length!, size: size!, from: next() * 7 }));
  return (x) =>
    waves.reduce(
      (sum, { length, size, from }) => sum + size * Math.sin((x / length) * 2 * Math.PI + from),
      0,
    );
}

/** A cave `width` units long: open at first, then one stretch after another,
 * none like the two before it. The same seed always gives the same cave. */
export function caveShape(
  seed: number,
  width: number,
  style: CaveStyle,
  form: WallForm = 'rock',
): CaveShape {
  const next = random(seed);
  const kinds = Object.keys(STRETCHES) as Stretch[];
  const stretches: { kind: Stretch; from: number; to: number }[] = [];
  let recent: Stretch[] = [];
  for (let at = 0; at < width;) {
    let kind: Stretch = 'open';
    if (at > 0)
      do kind = kinds[Math.floor(next() * kinds.length)]!;
      while (recent.includes(kind));
    const to = at + (at === 0 ? 20 : 15 + next() * 9) * TILE;
    stretches.push({ kind, from: at, to });
    recent = [...recent, kind].slice(-3);
    at = to;
  }
  const tools = form === 'rock' ? null : FORMS[form](next);
  const formed = (side: 0 | 1): Float32Array => {
    const passages = stretches.map(({ kind, from, to }): Passage => {
      const deep = kind === 'open' ? 1 : style.deep;
      const depth = STRETCHES[kind][side] * deep;
      // What is left over of the height is shared between roof and floor.
      const spare = (CAVE_H - style.gap) / TILE - (STRETCHES[kind][0] + STRETCHES[kind][1]) * deep;
      const spikes = [0, 1].map((n) => from + (to - from) * (0.2 + n * 0.4 + side * 0.2));
      return {
        from,
        to,
        depth: depth + (next() - 0.5) * 0.7,
        most: depth + spare / 2,
        // Two down and two up, by turns.
        spikes: kind === 'teeth' ? spikes : [],
      };
    });
    return depths(tools!.wall(passages, width), width);
  };
  const wall = (side: 0 | 1): Float32Array => {
    if (tools) return formed(side);
    const keys: [x: number, depth: number][] = [];
    for (const { kind, from, to } of stretches) {
      const depth = STRETCHES[kind][side] * (kind === 'open' ? 1 : style.deep);
      const long = to - from;
      const [one, two] = [(next() - 0.5) * 0.7, (next() - 0.5) * 0.7];
      if (kind !== 'teeth') {
        keys.push([from + long * 0.3, depth + one], [from + long * 0.72, depth + two]);
        continue;
      }
      // Two spikes down and two up, by turns.
      for (let n = 0; n < 2; n++) {
        const x = from + long * (0.32 + n * 0.4 + side * 0.2);
        keys.push([x - TILE * 1.6, depth], [x, depth + 3.2 + next()], [x + TILE * 1.6, depth]);
      }
    }
    keys.sort((a, b) => a[0] - b[0]);
    const ripple = ripples(next);
    let at = 0;
    return Float32Array.from({ length: width }, (_, x) => {
      while (at < keys.length && keys[at]![0] <= x) at++;
      const a = keys[Math.max(0, at - 1)]!;
      const b = keys[Math.min(keys.length - 1, at)]!;
      const part = b[0] === a[0] ? 0 : clamp((x - a[0]) / (b[0] - a[0]), 0, 1);
      return Math.max(1.9, a[1] + (b[1] - a[1]) * ease(part) + ripple(x)) * TILE;
    });
  };
  const ceil = wall(0);
  const floor = wall(1);
  for (let x = 0; x < width; x++) {
    const over = style.gap - (CAVE_H - ceil[x]! - floor[x]!);
    if (over <= 0) continue;
    ceil[x]! -= over / 2;
    floor[x]! -= over / 2;
  }
  const islands = stretches
    .filter(({ kind, to }) => kind === 'split' && to < width - TILE * 6)
    .map(({ from, to }) => {
      const cx = (from + to) / 2;
      const cy = CAVE_H * (0.47 + next() * 0.08);
      const rx = (to - from) * 0.3;
      const ry = TILE * 1.5;
      if (tools) return tools.island(cx, cy, rx, ry) as CavePoint[];
      const turn = next() * 7;
      return Array.from({ length: 48 }, (_, n): CavePoint => {
        const angle = (n / 48) * Math.PI * 2;
        const rough = 1 + 0.1 * Math.sin(angle * 3 + turn) + 0.06 * Math.sin(angle * 7 + turn * 2);
        const c = Math.cos(angle);
        const s = Math.sin(angle);
        return [
          cx + Math.sign(c) * Math.abs(c) ** 0.8 * rx * rough,
          cy + Math.sign(s) * Math.abs(s) ** 0.8 * ry * rough,
        ];
      });
    });
  return { width, form, ceil, floor, islands };
}

/** The boss's chamber: thin walls all along, since the fight fills the screen.
 * It is painted once and then runs on as its own mirror image, so its walls
 * lie level where they meet themselves. */
export function chamberShape(seed: number, width: number, form: WallForm = 'rock'): CaveShape {
  const next = random(seed);
  if (form !== 'rock') {
    const tools = FORMS[form](next);
    const formed = () => {
      const line = tools.wall([{ from: 0, to: width, depth: 2.3, most: 3.5, spikes: [] }], width);
      // Its ends are laid level: what is built comes to them in one step.
      const level = TILE * (form === 'built' ? 2.5 : 2.3);
      return depths(line, width).map((depth, x) => {
        const inside = (Math.min(x, width - 1 - x) - 8) / (TILE * 2);
        const own = form === 'built' ? Number(inside >= 0.25) : ease(clamp(inside, 0, 1));
        return level + (depth - level) * own;
      });
    };
    return { width, form, ceil: formed(), floor: formed(), islands: [] };
  }
  const wall = () => {
    const ripple = ripples(next);
    const from = next() * 7;
    return Float32Array.from({ length: width }, (_, x) => {
      const inside = ease(clamp(Math.min(x, width - 1 - x) / (TILE * 5), 0, 1));
      const swell = 0.55 * Math.sin((x / (TILE * 21)) * 2 * Math.PI + from);
      return (2.1 + inside * (swell + ripple(x))) * TILE;
    });
  };
  return { width, form, ceil: wall(), floor: wall(), islands: [] };
}

// -------------------------------------------------------------------- rock

/** A picture's solid cells (1 to a unit of height, `cell` units wide, left to
 * right and then down) as a `CaveRock`. */
export function packRock(
  solid: ArrayLike<number>,
  columns: number,
  height: number,
  cell: number,
): CaveRock {
  const runs: number[] = [];
  for (let column = 0; column < columns; column++) {
    let rock = true;
    let from = 0;
    for (let y = 0; y <= height; y++) {
      if (y < height && solid[y * columns + column] === (rock ? 1 : 0)) continue;
      runs.push(y - from);
      from = y;
      rock = !rock;
    }
  }
  return { cell, runs };
}

/** The rock a painter leaves who follows an outline exactly. */
export function shapeRock({ width, ceil, floor, islands }: CaveShape, cell: number): CaveRock {
  const columns = Math.floor(width / cell);
  const solid = new Uint8Array(columns * CAVE_H);
  for (let column = 0; column < columns; column++) {
    const x = column * cell;
    for (let y = 0; y < CAVE_H; y++)
      if (y < ceil[x]! || y >= CAVE_H - floor[x]!) solid[y * columns + column] = 1;
    for (const outline of islands) {
      // Where the outline crosses this column, from the top down.
      const crossed = outline
        .flatMap(([ax, ay], n): number[] => {
          const [bx, by] = outline[(n + 1) % outline.length]!;
          return ax > x !== bx > x ? [ay + ((x - ax) / (bx - ax)) * (by - ay)] : [];
        })
        .sort((a, b) => a - b);
      for (let n = 0; n + 1 < crossed.length; n += 2)
        for (let y = Math.max(0, Math.ceil(crossed[n]!)); y < crossed[n + 1]!; y++)
          solid[y * columns + column] = 1;
    }
  }
  return packRock(solid, columns, CAVE_H, cell);
}

/** An open stretch of one column. */
export interface CaveGap {
  top: number;
  bottom: number;
}

export type CaveSide = 'floor' | 'roof';

/** The painted rock of one cave. Before its start and after its end it goes on
 * as it began and ended; one that `loops` comes round again. */
export class CaveWalls {
  /** Per column, where its spans of rock begin in `spans`. */
  private starts: Uint32Array;
  private spans: Int16Array;
  private readonly cell: number;
  readonly columns: number;
  readonly width: number;

  constructor(
    rock: CaveRock,
    readonly loops = false,
    readonly height: number = CAVE_H,
  ) {
    const starts: number[] = [];
    const spans: number[] = [];
    let y = 0;
    let solid = true;
    for (const run of rock.runs) {
      if (y === 0 && solid) starts.push(spans.length);
      if (!Number.isInteger(run) || run < 0 || y + run > height)
        throw new Error('The rock of a cave does not fit its screen');
      if (solid && run > 0) spans.push(y, y + run);
      y += run;
      solid = !solid;
      if (y < height) continue;
      y = 0;
      solid = true;
    }
    if (!starts.length || y !== 0 || !(rock.cell > 0))
      throw new Error('The rock of a cave is incomplete');
    this.cell = rock.cell;
    this.columns = starts.length;
    this.width = starts.length * rock.cell;
    this.starts = Uint32Array.from([...starts, spans.length]);
    this.spans = Int16Array.from(spans);
  }

  private column(x: number): number {
    const column = Math.floor(x / this.cell);
    if (this.loops) return ((column % this.columns) + this.columns) % this.columns;
    return clamp(column, 0, this.columns - 1);
  }

  solidAt(x: number, y: number): boolean {
    const column = this.column(x);
    for (let n = this.starts[column]!; n < this.starts[column + 1]!; n += 2)
      if (y >= this.spans[n]! && y < this.spans[n + 1]!) return true;
    return false;
  }

  /** Whether any rock is in a box around (x, y). */
  hits(x: number, y: number, w: number, h: number): boolean {
    const top = y - h / 2;
    const bottom = y + h / 2;
    for (let at = x - w / 2; ; at = Math.min(at + this.cell, x + w / 2)) {
      const column = this.column(at);
      for (let n = this.starts[column]!; n < this.starts[column + 1]!; n += 2)
        if (this.spans[n]! < bottom && this.spans[n + 1]! > top) return true;
      if (at >= x + w / 2) return false;
    }
  }

  /** The column's open stretches from the top down. */
  gapsAt(x: number): CaveGap[] {
    const column = this.column(x);
    const gaps: CaveGap[] = [];
    let top = 0;
    for (let n = this.starts[column]!; n < this.starts[column + 1]!; n += 2) {
      if (this.spans[n]! > top) gaps.push({ top, bottom: this.spans[n]! });
      top = this.spans[n + 1]!;
    }
    if (top < this.height) gaps.push({ top, bottom: this.height });
    return gaps;
  }

  /** The open stretch at x that holds y, or else the nearest one that is at
   * least `least` high; null where there is only rock. */
  gapNear(x: number, y: number, least = 0): CaveGap | null {
    let best: CaveGap | null = null;
    let off = Infinity;
    for (const gap of this.gapsAt(x)) {
      if (gap.bottom - gap.top < least) continue;
      const away = Math.max(0, gap.top - y, y - gap.bottom);
      if (away >= off) continue;
      best = gap;
      off = away;
    }
    return best;
  }

  /** What is open all the way from `x - back` to `x + ahead` around y: the way
   * through for something that will not turn for every bump. */
  wayAround(x: number, y: number, back: number, ahead: number): CaveGap | null {
    let way = this.gapNear(x, y, 24);
    if (!way) return null;
    way = { ...way };
    const step = this.cell * 2;
    for (const side of [-1, 1])
      for (let d = step; d <= (side < 0 ? back : ahead); d += step) {
        // Of the ways on from here, the roomiest, but not far out of its way.
        let next: CaveGap | null = null;
        let most = -Infinity;
        for (const gap of this.gapsAt(x + side * d)) {
          const top = Math.max(gap.top, way.top);
          const bottom = Math.min(gap.bottom, way.bottom);
          const good = bottom - top - 1.5 * Math.max(0, top - y, y - bottom);
          if (bottom - top <= 20 || good <= most) continue;
          next = { top, bottom };
          most = good;
        }
        if (!next) break;
        way = next;
      }
    return way;
  }

  /** How far a line at y runs free to the left of x, at most `most` units. */
  clearLeft(x: number, y: number, most: number): number {
    for (let d = 0; d < most; d += this.cell) if (this.solidAt(x - d, y)) return d;
    return most;
  }

  /** A spot within `reach` of x where a thing `w` wide can stand on the floor
   * or hang from the roof, and how the rock slopes there; null where it is too
   * steep, or where fewer than `room` units are open beside it. */
  standing(
    x: number,
    side: CaveSide,
    w: number,
    room: number,
    reach = 48,
  ): { x: number; y: number; slope: number } | null {
    const depth = (at: number): number | null => {
      const gaps = this.gapsAt(at);
      const gap = side === 'floor' ? gaps[gaps.length - 1] : gaps[0];
      return gap && gap.bottom - gap.top >= room ? (side === 'floor' ? gap.bottom : gap.top) : null;
    };
    let best: { x: number; y: number; slope: number } | null = null;
    let cost = Infinity;
    for (let off = -reach; off <= reach; off += 6) {
      const ys = [-0.5, -0.25, 0, 0.25, 0.5].map((part) => depth(x + off + part * w));
      if (ys.some((y) => y === null)) continue;
      const at = ys as number[];
      const slope = Math.atan2(at[4]! - at[0]!, w);
      const bump = Math.max(
        ...at.map((y, n) => Math.abs(y - (at[0]! + (at[4]! - at[0]!) * n * 0.25))),
      );
      const bad = Math.abs(slope) * 40 + bump * 2 + Math.abs(off) * 0.15;
      if (Math.abs(slope) > 0.5 || bump > 9 || bad >= cost) continue;
      cost = bad;
      best = { x: x + off, y: (at[1]! + at[2]! + at[3]!) / 3, slope };
    }
    return best;
  }

  /** The band of screen from x to x + w that holds no rock at all, or null:
   * nothing need be drawn there. */
  emptyBand(x: number, w: number): CaveGap | null {
    let top = 0;
    let bottom: number = this.height;
    for (let at = x; at <= x + w; at += this.cell) {
      const gaps = this.gapsAt(at);
      if (gaps.length !== 1) return null;
      top = Math.max(top, gaps[0]!.top);
      bottom = Math.min(bottom, gaps[0]!.bottom);
      if (bottom <= top) return null;
    }
    return { top, bottom };
  }
}

// --------------------------------------------------------------- can it be flown

/** The top of the screen the score bar covers: the ship can fly there, but no
 * level may need it to. */
export const CAVE_SCORE_BAR = 24;

/** Whether a ship of `w` by `h` units that climbs at `speed` can fly a cave
 * from start to end while it moves past at `scroll`: null when it can, or why
 * not. The ship may also slow down and speed up on the screen, which is not
 * counted on. */
export function caveProblem(
  walls: CaveWalls,
  { scroll, speed, w, h }: { scroll: number; speed: number; w: number; h: number },
): string | null {
  const rows = Math.floor((walls.height - CAVE_SCORE_BAR) / 2);
  const rowY = (row: number) => CAVE_SCORE_BAR + row * 2;
  const step = 4;
  const reach = Math.floor((speed * step) / scroll / 2);
  const free = (x: number): Uint8Array => {
    const open = new Uint8Array(rows).fill(1);
    for (let at = x - w / 2; at <= x + w / 2; at += 2) {
      const gaps = walls.gapsAt(at);
      for (let row = 0; row < rows; row++) {
        const y = rowY(row);
        if (!open[row]) continue;
        const fits = gaps.some((gap) => y - h / 2 >= gap.top && y + h / 2 <= gap.bottom);
        if (!fits || y - h / 2 < CAVE_SCORE_BAR) open[row] = 0;
      }
    }
    return open;
  };
  let at = free(INTERNAL_WIDTH * 0.2);
  for (let x = INTERNAL_WIDTH * 0.2 + step; x < walls.width - w; x += step) {
    const open = free(x);
    const next = new Uint8Array(rows);
    let any = false;
    for (let row = 0; row < rows; row++) {
      if (!open[row]) continue;
      for (let from = Math.max(0, row - reach); from <= Math.min(rows - 1, row + reach); from++)
        if (at[from]) {
          next[row] = 1;
          any = true;
          break;
        }
    }
    if (!any) return `there is no way past ${Math.round(x)} of ${walls.width} units`;
    at = next;
  }
  return null;
}
