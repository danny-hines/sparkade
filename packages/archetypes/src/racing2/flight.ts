// What a plane does that nothing on the ground can: it climbs and dives between
// the track and whatever is over it, and flies through rings for a push. How it
// goes along and across is drive.ts, as for every other ride.
import type { RacerInput, RacerState } from '../racing/simulation';
import { seeded, type Course } from './course';
import type { Body } from './drive';
import type { Setting } from './settings';

/** The lowest and the highest a plane flies over the track, and how far off its
 * belly it is when the race starts. */
export const LOW = 1;
export const HIGH = 13;
export const TAKEOFF = 2.6;
/** The fastest it climbs or dives, and how quickly it answers. */
const CLIMB = 13;
const ANSWER = 5.5;
/** Speed gained for each unit a second it falls, and lost for each it rises. */
const TRADE = 0.62;
/** How steeply it is brought down ahead of something low: height per unit of
 * track. */
const SLOPE = 0.13;
/** How thick a plane is, for whether two of them meet. */
export const THICK = 1.5;

/** How high a plane may fly inside each set piece: the eye is some 3 above it
 * and has to pass under too. */
const UNDER: Partial<Record<Course['stretches'][number]['kind'], number>> = {
  tunnel: 5,
  overpass: 3.8,
  duct: 3.2,
  gates: 8.5,
};
/** Indoors there is always a ceiling, but for the halls and out on the hull. */
const INDOORS = 5.4;

/** The highest a plane can be over each part of the lap: low things ahead bring
 * it down in good time, and let it go again behind them. */
export function ceilingOf(course: Course, setting: Setting): (s: number) => number {
  const { track } = course;
  const STEP = 4;
  const n = Math.ceil(track.length / STEP);
  const step = track.length / n;
  const roof = Float32Array.from({ length: n }, (_, k) => {
    const s = k * step;
    let most = HIGH;
    for (const [kind, high] of Object.entries(UNDER) as Array<[keyof typeof UNDER, number]>)
      if (course.inside(kind, s) > 0) most = Math.min(most, high);
    if (setting.kind === 'inside' && !(course.inside('hall', s) > 0.8 || course.inside('hull', s)))
      most = Math.min(most, INDOORS);
    return most;
  });
  // Twice round, for what is low just past the line.
  for (let k = 2 * n - 1; k >= 0; k--)
    roof[k % n] = Math.min(roof[k % n]!, roof[(k + 1) % n]! + step * SLOPE);
  for (let k = 0; k < 2 * n; k++)
    roof[(k + 1) % n] = Math.min(roof[(k + 1) % n]!, roof[k % n]! + step * SLOPE * 2);
  return (s) => {
    const at = track.wrap(s) / step;
    const k = Math.floor(at) % n;
    const [a, b] = [roof[k]!, roof[(k + 1) % n]!];
    return a + (b - a) * (at - Math.floor(at));
  };
}

/** A ring in the air. */
export interface Ring {
  s: number;
  x: number;
  y: number;
}
/** How wide a ring is, and how far off its middle still counts. */
export const RING = { size: 5.4, catches: 2.5 } as const;
/** What flying through one gives: a push, and some of the next boost. */
const PUSH = 0.75;
const FILLS = 0.12;

/** Rings in runs of three or four, each a climb, a dive or a sweep across, with
 * a rest between. A harder race asks for more between one and the next. */
export function layRings(
  course: Course,
  half: number,
  ceiling: (s: number) => number,
  level: 0 | 1 | 2,
): Ring[] {
  const { track, seed } = course;
  const next = seeded(seed * 17 + 5);
  const rings: Ring[] = [];
  const room = half * 0.62;
  const clamp = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v));
  let [x, y] = [0, 4];
  for (let s = 150; s < track.length - 110; s += 165 + next() * 90) {
    const count = 3 + Math.floor(next() * 2);
    const [across, up] = [(next() - 0.5) * 2, next() < 0.5 ? -1 : 1];
    for (let k = 0; k < count && s < track.length - 110; k++, s += 58 + level * 5) {
      const top = ceiling(s) - 0.4;
      // Turns back from the edges of the track, the ground and the ceiling.
      const step = (2.6 + level * 0.7) * across;
      x = clamp(Math.abs(x + step) > room ? x - step : x + step, -room, room);
      const rise = up * (k % 4 < 2 ? 1 : -1) * (2.4 + level * 0.5);
      y = clamp(y + rise > top || y + rise < 1.6 ? y - rise : y + rise, 1.6, Math.max(1.6, top));
      rings.push({ s, x, y });
    }
  }
  return rings;
}

export interface Sky {
  ceiling(s: number): number;
  rings: readonly Ring[];
}
/** What a plane's stick says: V1's, and up or down. */
export interface Stick extends RacerInput {
  /** -1 dives, 1 climbs. */
  climb?: number;
}

/** Up and down, after `r` has moved `gone` along: `b.y` is how high its belly is. */
export function fly(
  r: RacerState,
  b: Body,
  climb: number,
  sky: Sky,
  length: number,
  gone: number,
  dt: number,
): void {
  // A little ahead of itself: it takes a moment to come down.
  const top = Math.min(sky.ceiling(r.s), sky.ceiling(r.s + r.speed * 0.2));
  // Slow, it hardly climbs; it can always come down.
  const lift = climb > 0 ? Math.min(1, r.speed / 40) : 1;
  let want = climb * CLIMB * lift;
  // It levels off by itself before the ground and the ceiling.
  want = Math.min(want, (top - b.y) * 4);
  want = Math.max(want, (LOW - b.y) * 4);
  b.vy += (want - b.vy) * Math.min(1, ANSWER * dt);
  b.y = Math.max(LOW, b.y + b.vy * dt);
  if (b.y > top) b.y = Math.max(LOW, b.y + (top - b.y) * Math.min(1, 9 * dt));
  r.speed = Math.max(0, r.speed - b.vy * TRADE * dt);

  b.ring = null;
  const at = ((r.s % length) + length) % length;
  for (const ring of sky.rings) {
    if (at < ring.s || at - gone >= ring.s) continue;
    if (Math.hypot(r.x - ring.x, b.y + 0.75 - ring.y) > RING.catches) continue;
    b.ring = ring;
    b.turbo = Math.max(b.turbo, PUSH);
    r.boost = Math.min(1, r.boost + FILLS);
  }
}

/** The next ring a racer could still reach. */
export function ringAhead(sky: Sky, at: number, speed: number, length: number): Ring | null {
  let best: Ring | null = null;
  let least = 24 + speed * 1.1;
  for (const ring of sky.rings) {
    const gap = (((ring.s - at) % length) + length) % length;
    if (gap > 5 && gap < least) [best, least] = [ring, gap];
  }
  return best;
}

/** How a pilot holds the stick to be at a height soon. */
export const climbTo = (b: Body, height: number): number =>
  Math.max(-1, Math.min(1, (height - (b.y + b.vy * 0.2)) / 1.4));
