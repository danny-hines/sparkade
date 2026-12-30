// The courses of a V2 racer. V1 has three circuits, shared by every game ever
// made; here code draws a new closed circuit from a seed, with real height and
// set pieces along it, and refuses any that is too tight, too steep or runs
// into itself. The race itself (steering, boost, rivals, laps) is V1's, which
// only ever asks a track for its curve and its slope.
import { compileTrack, type CompiledTrack, type TrackPoint } from '../racing/track';
import { SETTINGS, type SetPiece, type Setting } from './settings';
import type { Way } from './ways';

export type { SetPiece };
export interface Stretch {
  kind: SetPiece;
  /** Where it starts and how far it runs, in track units along the lap. */
  start: number;
  length: number;
}
export interface CourseStyle {
  /** Lap length in track units; V1 drives about 75 of them a second. */
  length: number;
  /** Tightest bend allowed (1 / radius) and the least the tightest may be. */
  bend: readonly [low: number, high: number];
  /** Steepest slope anywhere on the lap. */
  grade: number;
  pieces: readonly SetPiece[];
  /** Two parts of the lap come no closer than this. */
  room?: number;
  /** Left out: a loose ring. */
  plan?: Setting['plan'];
}
export const COURSE_STYLES = {
  race1: {
    length: 3000,
    bend: [0.009, 0.0155],
    grade: 0.09,
    pieces: ['canyon', 'bridge', 'tunnel'],
  },
  race2: {
    length: 3300,
    bend: [0.012, 0.0185],
    grade: 0.12,
    pieces: ['bridge', 'canyon', 'tunnel', 'canyon'],
  },
  race3: {
    length: 3600,
    bend: [0.015, 0.0215],
    grade: 0.15,
    pieces: ['canyon', 'tunnel', 'bridge', 'canyon', 'tunnel'],
  },
} as const satisfies Record<string, CourseStyle>;

/** The same kind of course cut to a way of moving and to a place: a runner's is
 * a smaller loop with tighter bends, water runs almost level and over no
 * bridges, and each place has its own set pieces and hills. `way` is null for
 * the hover racers of V1's rules. */
export function courseFor(
  way: Way | null,
  style: CourseStyle,
  setting: Setting = SETTINGS.land,
): CourseStyle {
  const { course, surface } = way ?? { course: 1, surface: 'road' };
  const pieces = setting.pieces.length
    ? setting.pieces.slice(0, style.pieces.length)
    : style.pieces;
  return {
    ...style,
    length: style.length * course,
    bend: course < 1 ? [style.bend[0] / course, style.bend[1] / course] : style.bend,
    grade: surface === 'water' ? 0.03 : Math.min(0.16, style.grade * setting.grade),
    pieces: surface === 'water' ? pieces.filter((kind) => kind !== 'bridge') : pieces,
    room: COURSE_ROOM * Math.min(1, course),
    plan: setting.plan,
  };
}

export interface Course {
  seed: number;
  track: CompiledTrack & { heightAt(s: number): number; gradeAt(s: number): number };
  stretches: Stretch[];
  /** 0 outside a set piece of that kind, easing up to 1 inside it. */
  inside(kind: SetPiece, s: number): number;
}

const TAU = Math.PI * 2;
/** Nothing special happens this close after, or before, the start line. */
const START_CLEAR = [260, 150] as const;
const PIECE_LENGTH: Record<SetPiece, number> = {
  canyon: 340,
  tunnel: 210,
  bridge: 230,
  overpass: 300,
  hall: 290,
  duct: 210,
  hull: 340,
  gates: 300,
};
/** How far a set piece takes to rise around the road. */
const EASE: Record<SetPiece, number> = {
  canyon: 60,
  tunnel: 1,
  bridge: 26,
  overpass: 1,
  hall: 36,
  duct: 30,
  hull: 1,
  gates: 1,
};
/** Two parts of the lap never come closer than this. */
export const COURSE_ROOM = 95;

export const seeded = (seed: number) => {
  let s = seed >>> 0;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32;
};
const ease = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** A loop of control points: a ring pushed in and out until it has straights,
 * sweepers and hairpins. */
function ring(next: () => number): TrackPoint[] {
  const n = 12 + Math.floor(next() * 5);
  const squash = 0.68 + next() * 0.3;
  const spin = next() * TAU;
  return Array.from({ length: n }, (_, k) => {
    const a = ((k + (next() - 0.5) * 0.55) / n) * TAU;
    const dent = next();
    const r = 1 - (dent > 0.62 ? 0.28 + next() * 0.3 : next() * 0.16);
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r * squash;
    return {
      x: x * Math.cos(spin) - y * Math.sin(spin),
      y: x * Math.sin(spin) + y * Math.cos(spin),
    };
  });
}

/** A loop of streets: a few square blocks side by side, walked round their
 * outside. Every corner turns a right angle, some sharp and some sweeping. */
function blocks(next: () => number, style: CourseStyle): TrackPoint[] {
  const {
    length,
    bend: [low, high],
  } = style;
  const cells = new Set(['0,0']);
  const count = 4 + Math.floor(next() * 4);
  // Streets are not evenly spaced.
  const lines = [0, 1].map(() => Array.from({ length: 17 }, () => 0.78 + next() * 0.62));
  const line = (axis: 0 | 1, k: number) => lines[axis]!.slice(0, k + 8).reduce((a, b) => a + b, 0);
  while (cells.size < count) {
    const from = [...cells][Math.floor(next() * cells.size)]!.split(',').map(Number) as [
      number,
      number,
    ];
    const [dx, dy] = (
      [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const
    )[Math.floor(next() * 4)]!;
    cells.add(`${from[0] + dx},${from[1] + dy}`);
  }
  // Each cell's sides, kept where no other cell shares them, joined end to end.
  const on = new Map<string, Array<readonly [number, number]>>();
  for (const cell of cells) {
    const [x, y] = cell.split(',').map(Number) as [number, number];
    const sides = [
      [0, -1, x, y, x + 1, y],
      [1, 0, x + 1, y, x + 1, y + 1],
      [0, 1, x + 1, y + 1, x, y + 1],
      [-1, 0, x, y + 1, x, y],
    ] as const;
    for (const [dx, dy, ax, ay, bx, by] of sides)
      if (!cells.has(`${x + dx},${y + dy}`))
        on.set(`${ax},${ay}`, [...(on.get(`${ax},${ay}`) ?? []), [bx, by]]);
  }
  const start = [...on.keys()][0]!;
  const walk: Array<readonly [number, number]> = [];
  for (let at = start; walk.length <= on.size;) {
    const to = on.get(at)!;
    if (to.length > 1) return blocks(next, style); // Two touch only at a corner.
    walk.push(at.split(',').map(Number) as [number, number]);
    at = to[0]!.join();
    if (at === start) break;
  }
  if (walk.length < on.size) return blocks(next, style); // A courtyard inside.
  const n = walk.length;
  const way = (k: number) => {
    const [a, b] = [walk[k % n]!, walk[(k + 1) % n]!];
    return [b[0] - a[0], b[1] - a[1]] as const;
  };
  const turns = walk.map((_, k) => {
    const [a, b] = [way(k + n - 1), way(k)];
    const square = a[0] * b[1] - a[1] * b[0] !== 0;
    // The corner that starts at walk[k], and its radius.
    return square ? 1 / (low * 0.92 + next() * (high * 0.93 - low * 0.92)) : 0;
  });
  if (turns.filter((r) => r > 0).length < 8) return blocks(next, style); // Too plain.
  // A rounded corner is shorter than a square one: size the blocks to suit.
  const cut = turns.reduce((sum, r) => sum + r * (2 - Math.PI / 2), 0);
  const spots = walk.map(([x, y]) => ({ x: line(0, x), y: line(1, y) }));
  const round = spots.reduce(
    (sum, p, k) =>
      sum + Math.abs(spots[(k + 1) % n]!.x - p.x) + Math.abs(spots[(k + 1) % n]!.y - p.y),
    0,
  );
  const size = (length + cut) / round;
  const path: TrackPoint[] = [];
  spots.forEach(({ x, y }, k) => {
    const [a, b] = [way(k + n - 1), way(k)];
    const r = turns[k]!;
    const at = { x: x * size, y: y * size };
    if (!r) return void path.push(at);
    // In along `a`, out along `b`, round a centre inside the corner.
    for (let t = 0; t <= 8; t++) {
      const q = (t / 8) * (Math.PI / 2);
      const [back, out] = [r * (1 - Math.sin(q)), r * (1 - Math.cos(q))];
      path.push({ x: at.x - a[0] * back + b[0] * out, y: at.y - a[1] * back + b[1] * out });
    }
  });
  // The spline wants its points evenly spaced; the lap starts mid-street, on
  // the longest one.
  const legs = path.map((p, k) =>
    Math.hypot(path[(k + 1) % path.length]!.x - p.x, path[(k + 1) % path.length]!.y - p.y),
  );
  const longest = legs.indexOf(Math.max(...legs));
  const total = legs.reduce((a, b) => a + b, 0);
  const points = Math.round(total / 26);
  let [k, left] = [longest, Math.min(legs[longest]! / 2, 60)];
  return Array.from({ length: points }, () => {
    while (left >= legs[k]!) {
      left -= legs[k]!;
      k = (k + 1) % path.length;
    }
    const [p, q] = [path[k]!, path[(k + 1) % path.length]!];
    const t = left / legs[k]!;
    left += total / points;
    return { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t };
  });
}

function tightest(track: CompiledTrack): number {
  let most = 0;
  for (let s = 0; s < track.length; s += 6) most = Math.max(most, Math.abs(track.curvatureAt(s)));
  return most;
}

/** How far apart the spots are at which `room` measures. */
const ROOM_STEP = 24;
/** Closest two parts of the lap come, ignoring neighbours along the road, and
 * those `beyond` that too. */
function room(track: CompiledTrack, beyond = 0): number {
  const step = ROOM_STEP;
  const count = Math.floor(track.length / step);
  const at = Array.from({ length: count }, (_, i) => track.pointAt(i * step));
  let least = Infinity;
  // A shorter lap has shorter neighbourhoods.
  const near = 260 * Math.min(1, track.length / 3000) + beyond;
  for (let i = 0; i < count; i++)
    for (let j = i + 1; j < count; j++) {
      const along = Math.min(j - i, count - (j - i)) * step;
      if (along < near) continue;
      least = Math.min(least, Math.hypot(at[i]!.x - at[j]!.x, at[i]!.y - at[j]!.y));
    }
  return least;
}

/** A loop that no turning of it makes a course. Turning one is a dozen times the
 * work of looking at it, and most loops are refused: on a Pi, a title that needs
 * twenty tries took six seconds. Where a lap starts moves the spots it is
 * measured at, so whatever is close to a limit still gets the full look. */
function hopeless(points: TrackPoint[], style: CourseStyle): boolean {
  const track = compileTrack(points, style.length);
  const bend = tightest(track);
  if (bend > style.bend[1] * 1.05 || bend < style.bend[0] * 0.95) return true;
  return room(track, 2 * ROOM_STEP) < (style.room ?? COURSE_ROOM) - 1.5 * ROOM_STEP;
}

/** Turns the loop so the lap starts where the road is straightest. */
function fromStraight(points: TrackPoint[], length: number): CompiledTrack {
  let best: CompiledTrack | null = null;
  let least = Infinity;
  for (let k = 0; k < points.length; k++) {
    const track = compileTrack([...points.slice(k), ...points.slice(0, k)], length);
    let bend = 0;
    for (let s = -70; s <= 190; s += 10) bend += Math.abs(track.curvatureAt(s));
    if (bend < least) [best, least] = [track, bend];
  }
  return best!;
}

/** Long hills with short crests on them, level around the start line. */
function hills(next: () => number, length: number, grade: number): (s: number) => number {
  const waves = [2, 3, 4, 5, 7, 9].map((k) => ({
    k,
    size: (0.4 + next()) / k ** 1.15,
    from: next() * TAU,
  }));
  const raw = (s: number) =>
    waves.reduce((sum, w) => sum + w.size * Math.sin((w.k * TAU * s) / length + w.from), 0);
  const level = (s: number) => {
    const w = ((s % length) + length) % length;
    const off = Math.min(Math.abs(w - 40), length - Math.abs(w - 40));
    return ease((off - 90) / 260);
  };
  const h = (s: number) => (raw(s) - raw(40)) * level(s);
  let steepest = 0;
  for (let s = 0; s < length; s += 8)
    steepest = Math.max(steepest, Math.abs(h(s + 4) - h(s - 4)) / 8);
  const scale = grade / steepest;
  return (s) => h(s) * scale;
}

function place(next: () => number, style: CourseStyle, length: number): Stretch[] {
  const [after, before] = START_CLEAR;
  // A shorter lap has shorter set pieces.
  const long = (kind: SetPiece) => PIECE_LENGTH[kind] * Math.min(1, length / 3000);
  const need = style.pieces.reduce((sum, kind) => sum + long(kind), 0);
  const spare = length - after - before - need;
  const gaps = style.pieces.map(() => 0.5 + next());
  const total = gaps.reduce((a, b) => a + b, 0) + 0.5 + next();
  let s = after;
  return style.pieces.map((kind, i) => {
    s += (gaps[i]! / total) * spare;
    const stretch = { kind, start: s, length: long(kind) };
    s += stretch.length;
    return stretch;
  });
}

/** Why a circuit cannot be raced, or null when it can. */
export function courseProblem(track: CompiledTrack, style: CourseStyle): string | null {
  const bend = tightest(track);
  if (bend > style.bend[1]) return `a bend of ${bend.toFixed(4)} is too tight`;
  if (bend < style.bend[0]) return `nothing on the lap bends more than ${bend.toFixed(4)}`;
  const gap = room(track);
  if (gap < (style.room ?? COURSE_ROOM))
    return `two parts of the lap are only ${gap.toFixed(0)} apart`;
  let grid = 0;
  for (let s = -50; s <= 60; s += 10) grid = Math.max(grid, Math.abs(track.curvatureAt(s)));
  if (grid > 0.004 * Math.max(1, 3000 / track.length)) return 'the start line is on a bend';
  return null;
}

/** The same seed always gives the same course. */
export function makeCourse(seed: number, style: CourseStyle, tries = 400): Course {
  const next = seeded(seed);
  for (let i = 0; i < tries; i++) {
    let flat: CompiledTrack;
    if (style.plan === 'blocks') flat = compileTrack(blocks(next, style), style.length);
    else {
      const loop = ring(next);
      if (hopeless(loop, style)) continue;
      flat = fromStraight(loop, style.length);
    }
    if (courseProblem(flat, style)) continue;
    const { length } = flat;
    const heightAt = hills(next, length, style.grade);
    const stretches = place(next, style, length);
    return {
      seed,
      stretches,
      track: { ...flat, heightAt, gradeAt: (s) => (heightAt(s + 2) - heightAt(s - 2)) / 4 },
      inside(kind, s) {
        const w = flat.wrap(s);
        let most = 0;
        for (const p of stretches) {
          if (p.kind !== kind || w < p.start || w > p.start + p.length) continue;
          const edge = Math.min(w - p.start, p.start + p.length - w);
          most = Math.max(most, ease(edge / EASE[kind] + (EASE[kind] <= 1 ? 1 : 0)));
        }
        return most;
      },
    };
  }
  throw new Error(`no course found for seed ${seed} in ${tries} tries`);
}
