// What a ridden swimmer does that nothing floating can: it lies in the water and
// not on it, dives while the button is held, and comes up out of the water when
// it is let go, the longer held the higher. How it goes along and across is
// drive.ts, as for every other ride.
import type { RacerState } from '../racing/simulation';
import { seeded, type Course } from './course';
import type { Body } from './drive';
import type { Ring } from './flight';

/** How deep it lies as it swims, and in a dive. */
const REST = 0.15;
const DEEP = 1.35;
/** The most a dive earns, and how much of it a second. */
export const FULL = 1.3;
const FILL = 1.6;
const PULL = 24;
/** Speed out of the water after the shortest dive, and what the longest adds. */
const LEAST = 6.2;
const MORE = 7.6;
/** Hoops over the water: how wide, and how far off the middle still counts. */
export const HOOP = { size: 4.7, catches: 1.95 } as const;
/** The middle of an animal and its rider over where the animal lies. */
const MIDDLE = 0.7;
const PUSH = 0.75;
const FILLS = 0.14;

export const leapSpeed = (charge: number): number =>
  LEAST + MORE * Math.min(1, Math.max(0, charge) / FULL);

/** Hoops in runs of two or three, near enough for one leap to follow another. */
export function layHoops(course: Course, half: number, level: 0 | 1 | 2): Ring[] {
  const { track, seed } = course;
  const next = seeded(seed * 19 + 11);
  const hoops: Ring[] = [];
  for (let s = 190; s < track.length - 120; s += 90 + next() * 110) {
    const count = 1 + Math.floor(next() * (2 + level * 0.5));
    let x = (next() - 0.5) * half * 1.1;
    for (let k = 0; k < count && s < track.length - 120; k++, s += 112) {
      if (Math.abs(track.curvatureAt(s)) > 0.013) continue;
      hoops.push({ s, x, y: 2.5 + next() * 1.1 });
      const step = (0.15 + level * 0.1) * half * (next() < 0.5 ? -1 : 1);
      x = Math.abs(x + step) > half * 0.6 ? x - step : x + step;
    }
  }
  return hoops;
}

/** Up and down, after `r` has moved `gone` along: `b.y` is how high it lies over
 * where it floats, below 0 while it is under. */
export function swim(
  r: RacerState,
  b: Body,
  dives: boolean,
  hoops: readonly Ring[],
  length: number,
  gone: number,
  dt: number,
): void {
  b.ring = null;
  if (b.air > 0 || (b.rising && b.y >= 0)) {
    b.rising = false;
    b.vy -= PULL * dt;
    b.y += b.vy * dt;
    b.air += dt;
    if (b.y <= 0 && b.vy < 0) {
      b.landed = Math.min(1, Math.max(0.3, -b.vy / 13));
      // Air pays: each leap banks some of the next burst.
      r.boost = Math.min(1, r.boost + b.air * 0.16);
      b.air = 0;
    }
  } else if (b.rising) b.y += b.vy * dt;
  else {
    if (dives) b.charge = Math.min(FULL, b.charge + FILL * dt);
    else if (b.charge > 0) {
      b.vy = leapSpeed(b.charge);
      b.charge = 0;
      b.rising = true;
    }
    if (!b.rising) {
      // Water bears it up, or its own strokes take it down.
      b.vy += (((dives ? -DEEP : -REST) - b.y) * 52 - b.vy * 9.5) * dt;
      b.y = Math.min(0.12, b.y + b.vy * dt);
    }
  }
  if (b.y < 0.3) return;
  const at = ((r.s % length) + length) % length;
  for (const hoop of hoops) {
    if (at < hoop.s || at - gone >= hoop.s) continue;
    if (Math.hypot(r.x - hoop.x, b.y + MIDDLE - hoop.y) > HOOP.catches) continue;
    b.ring = hoop;
    b.turbo = Math.max(b.turbo, PUSH);
    r.boost = Math.min(1, r.boost + FILLS);
  }
}

/** Whether a leap begun now would go through a hoop this far ahead. */
export function wouldClear(b: Body, hoop: Ring, x: number, gap: number, speed: number): boolean {
  if (b.air > 0 || b.rising || b.charge <= 0 || speed < 10) return false;
  const up = leapSpeed(b.charge);
  const t = gap / speed - Math.max(0, -b.y) / up;
  const y = up * t - (PULL / 2) * t * t;
  return t > 0 && y > 0.3 && Math.hypot(x - hoop.x, y + MIDDLE - hoop.y) < HOOP.catches * 0.85;
}

/** When a pilot dives for a hoop and when it lets go. */
export function divesFor(b: Body, hoop: Ring, gap: number, speed: number): boolean {
  const up = Math.sqrt(2 * PULL * Math.max(0.9, hoop.y - MIDDLE + 0.35));
  const charge = Math.min(FULL, Math.max(0.1, ((up - LEAST) / MORE) * FULL));
  const rise = up / PULL + DEEP / up;
  if (b.charge > 0) return b.charge < charge || gap > speed * rise;
  return gap > speed * rise && gap < speed * (rise + charge / FILL + 0.05);
}
