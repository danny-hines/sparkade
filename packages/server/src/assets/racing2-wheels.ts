// Lets a painted racer's wheels turn. A racer is one still picture a view, so
// its tyres would stand still at any speed. The models it was painted over know
// where the wheels are and how far round its wheel every point of them lies
// (racers/<ride>-<body>-wheels.webp in the racing guides): the tread that was
// painted on is smoothed out, and the game draws one that rolls in its place
// (racing2/scene.ts), only where the painting really shows rubber.
import { RACING2_LUGS_COUNTED, type Racing2Ride } from '@sparkade/shared';
import type { Raster } from './shooter2-raster';

/** Lugs round a wheel at the back and one at the front, a kart's being smaller
 * with lugs of the same size, and half as many marks round its side. */
const LUGS: Partial<Record<Racing2Ride, readonly [back: number, front: number]>> = {
  kart: [10, 8],
  moto: [12, 12],
};
/** How far the middle of a lug is ahead of its ends, which makes it an arrow. */
const ARROW = 0.5;
/** The fewest pixels a tyre is worth turning at. */
const FEWEST = 60;
/** Room left round a view's map, so that nothing at its edge blurs into what is
 * not there. */
export const MAP_MARGIN = 10;

const smooth = (from: number, to: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - from) / (to - from)));
  return t * t * (3 - 2 * t);
};
const middle = (list: number[]) => list.sort((a, b) => a - b)[list.length >> 1] ?? 0;
const light = (r: number, g: number, b: number) => 0.3 * r + 0.55 * g + 0.15 * b;

interface Cell {
  x: number;
  y: number;
  w: number;
  h: number;
}
interface Point {
  /** Its pixel in the painting, times four, and in the map, times three. */
  at: number;
  m: number;
  /** Way round, -PI to PI from straight behind up over the top, and across the
   * tread, -1 to 1. */
  turn: number;
  across: number;
  /** How surely it is rubber, 0 to 1. */
  share: number;
}

/** A tyre's colours by how far across and round it they lie, without what
 * changes along the way it rolls. */
class Rubber {
  private static readonly ACROSS = 24;
  private static readonly ROUND = 72;
  private even = new Float64Array(Rubber.ACROSS * Rubber.ROUND * 3).fill(-1);

  constructor(points: readonly Point[], data: Buffer) {
    const { ACROSS, ROUND } = Rubber;
    const sum = new Float64Array(ACROSS * ROUND * 4);
    for (const { at, turn, across, share } of points) {
      const col = Math.min(ACROSS - 1, Math.floor(((across + 1) / 2) * ACROSS));
      const row = Math.min(ROUND - 1, Math.floor(((turn / Math.PI + 1) / 2) * ROUND));
      const c = (row * ACROSS + col) * 4;
      for (let k = 0; k < 3; k++) sum[c + k] = sum[c + k]! + data[at + k]! * share;
      sum[c + 3] = sum[c + 3]! + share;
    }
    for (let row = 0; row < ROUND; row++)
      for (let col = 0; col < ACROSS; col++) {
        const c = [0, 0, 0, 0];
        for (let r = -9; r <= 9; r++)
          for (let a = Math.max(-1, -col); a <= Math.min(1, ACROSS - 1 - col); a++) {
            const from = (((row + r + ROUND) % ROUND) * ACROSS + col + a) * 4;
            const much = Math.exp(-(r * r) / 32) * (a ? 0.35 : 1);
            for (let k = 0; k < 4; k++) c[k] = c[k]! + sum[from + k]! * much;
          }
        if (c[3]! > 0.01)
          for (let k = 0; k < 3; k++) this.even[(row * ACROSS + col) * 3 + k] = c[k]! / c[3]!;
      }
  }

  /** The colour there, or null where nothing near it was seen. */
  at({ turn, across }: Point): number[] | null {
    const { ACROSS, ROUND } = Rubber;
    const col = Math.max(0, Math.min(ACROSS - 1.001, ((across + 1) / 2) * ACROSS - 0.5));
    const row = ((turn / Math.PI + 1) / 2) * ROUND - 0.5;
    const [c0, r0] = [Math.floor(col), Math.floor(row)];
    const [fc, fr] = [col - c0, row - r0];
    const now = [0, 0, 0];
    let all = 0;
    for (const [r, a, much] of [
      [0, 0, (1 - fr) * (1 - fc)],
      [0, 1, (1 - fr) * fc],
      [1, 0, fr * (1 - fc)],
      [1, 1, fr * fc],
    ] as const) {
      const from = (((r0 + r + ROUND) % ROUND) * ACROSS + c0 + a) * 3;
      if (this.even[from]! < 0) continue;
      for (let k = 0; k < 3; k++) now[k] = now[k]! + this.even[from + k]! * much;
      all += much;
    }
    return all > 0.05 ? now.map((v) => v / all) : null;
  }
}

/** Spreads the way round a little beyond the wheels, for whoever looks at their
 * very edge. */
function spread(map: Buffer, w: number, h: number): void {
  let edge: number[] = [];
  const known = new Uint8Array(w * h);
  for (let q = 0; q < w * h; q++)
    if (map[q * 3 + 1] || map[q * 3 + 2]) {
      known[q] = 1;
      edge.push(q);
    }
  for (let ring = 0; ring < MAP_MARGIN && edge.length; ring++) {
    const next: number[] = [];
    for (const q of edge) {
      const i = q % w;
      for (const to of [i ? q - 1 : -1, i < w - 1 ? q + 1 : -1, q - w, q + w])
        if (to >= 0 && to < w * h && !known[to]) {
          known[to] = 1;
          map[to * 3] = map[q * 3]!;
          next.push(to);
        }
    }
    edge = next;
  }
}

/** Smooths the tyres of one view on a painted board, `dx` and `dy` off its
 * model, and tells where they are: a raw picture of the view, three bytes a
 * pixel. Red is how far round, counted in lugs, green how much of it is tread
 * and blue how much is the wheel's side. */
export function smoothTyres(
  ride: Racing2Ride,
  paint: Raster,
  guide: Raster,
  cell: Cell,
  dx: number,
  dy: number,
): Buffer {
  const { w, h } = cell;
  const { data } = paint;
  const map = Buffer.alloc(w * h * 3);
  const inMap = (lugs: number) =>
    Math.max(0, Math.min(255, Math.round((lugs * 255) / RACING2_LUGS_COUNTED)));
  const [back, front] = LUGS[ride] ?? [12, 12];
  // A kart's are back left, front left, back right, front right.
  const lugsOf = (wheel: number) => (wheel % 2 ? front : back);
  const treads: Point[][] = [[], [], [], []];
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const g = ((cell.y + j) * guide.w + cell.x + i) * 4;
      const kind = guide.data[g + 3]!;
      const [x, y] = [i + dx, j + dy];
      if (!kind || x < 0 || y < 0 || x >= w || y >= h) continue;
      const at = ((cell.y + y) * paint.w + cell.x + x) * 4;
      if (data[at + 3]! < 100) continue;
      const turn = Math.atan2(guide.data[g + 1]! / 127.5 - 1, guide.data[g]! / 127.5 - 1);
      const m = (y * w + x) * 3;
      if (kind >= 140) {
        const out = (guide.data[g + 2]! / 255) * 1.25;
        map[m] = inMap(((turn / Math.PI + 1) / 2) * (lugsOf((kind - 140) / 20) / 2));
        // Not the axle, and not where the side becomes the tread.
        map[m + 2] = Math.round(255 * smooth(0.12, 0.25, out) * (1 - smooth(0.78, 0.88, out)));
        continue;
      }
      const across = Math.max(-1, Math.min(1, (guide.data[g + 2]! / 127.5 - 1) * 1.25));
      treads[(kind - 40) / 20]!.push({ at, m, turn, across, share: 0 });
    }
  // All four are of one rubber. A mudguard, a leaf or a sleeve that the painter
  // let hang further down than the model does is of another colour, and no tyre.
  const every = treads.flat();
  const rubber = [0, 1, 2].map((k) => middle(every.map(({ at }) => data[at + k]!)));
  const own = light(rubber[0]!, rubber[1]!, rubber[2]!);
  for (const point of every) {
    const c = [0, 1, 2].map((k) => data[point.at + k]!);
    const l = light(c[0]!, c[1]!, c[2]!);
    const off = Math.max(...c.map((v, k) => Math.abs(v - l - (rubber[k]! - own))));
    point.share = (1 - smooth(16, 34, off)) * (1 - smooth(55, 100, l - own));
  }
  treads.forEach((points, wheel) => {
    if (points.length < FEWEST) return;
    const even = new Rubber(points, data);
    const lugs = lugsOf(wheel);
    for (const point of points) {
      const { at, m, turn, across, share } = point;
      const now = even.at(point);
      if (now)
        for (let k = 0; k < 3; k++)
          data[at + k] = Math.round(data[at + k]! * (1 - share) + now[k]! * share);
      // Counted from the ground behind it up over the top.
      const along = (turn / (Math.PI * 2) + 1 / 3) * lugs;
      map[m] = inMap(along - Math.abs(across) * ARROW + 1);
      map[m + 1] = Math.round(255 * share * (1 - smooth(0.86, 1, Math.abs(across)) * 0.5));
    }
  });
  spread(map, w, h);
  return map;
}
