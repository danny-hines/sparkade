// The two robot arms, with no drawing: each rides its mast, reaches for a
// place on the ship, welds there for a moment and moves on. While the real
// ship is put in the frame's place they both follow the seam between the two.
import { ARM, BAY, MASTS, RIDE } from './layout';

export interface Point {
  x: number;
  y: number;
}
/** How an arm stands: its joints, in world units, and its parts' turns. */
export interface ArmPose {
  shoulder: Point;
  elbow: Point;
  wrist: Point;
  tip: Point;
  upper: number;
  fore: number;
  torch: number;
}

/** Where an arm may work on a ship: what differs between one that stands
 * between the masts and one that lies across them (./side.ts). */
export interface ArmReach {
  /** `away` is how far a place is from the arm's own mast, toward the ship. */
  reaches(away: number, spot: Point): boolean;
  /** Where its carriage goes for it; `random` answers 0 to 1. */
  ride(spot: Point, random: () => number): number;
  /** A place to go to when none can be reached. */
  idle(side: number, random: () => number): Point;
}
const clampRide = (y: number) => Math.max(RIDE.top, Math.min(RIDE.bottom, y));
/** Where an arm welds the seam that climbs a standing ship: `half` out from its
 * middle, `y` up it. */
export const uprightSeam = (side: number, y: number, half: number) => ({
  x: BAY.x - side * Math.min(half, 46),
  y,
  ride: clampRide(y),
});
/** Its own half of a standing ship, no closer to the mast than it can fold. */
export const UPRIGHT_REACH: ArmReach = {
  reaches: (away) => away > 34 && away < 90,
  ride: (spot, random) => clampRide(spot.y - 14 + random() * 28),
  idle: (side, random) => ({ x: BAY.x - side * 10, y: BAY.foot - 40 - random() * 110 }),
};

const TRAVEL_S = 1.15;
/** How far the torch backs away from the hull between two welds. */
const BACK = 16;
/** Folded against its mast, out of the ship's way. */
const FOLDED = 40;

const ease = (value: number): number => {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
};
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

/** The arm's joints for a torch at `tip`, on a mast at `mast` with its
 * carriage at `ride`. A place out of reach is reached for as far as it goes. */
export function armPose(mast: { x: number; side: number }, ride: number, tip: Point): ArmPose {
  const { side } = mast;
  // Worked out with the ship to the right, then mirrored for the other mast.
  let dx = (tip.x - mast.x) * side;
  let dy = tip.y - ride;
  const torch = Math.atan2(dy, Math.max(1, dx)) * 0.7;
  const wrist = { x: dx - ARM.torch * Math.cos(torch), y: dy - ARM.torch * Math.sin(torch) };
  const most = ARM.upper + ARM.fore - 0.5;
  const least = ARM.upper - ARM.fore + 1;
  const far = Math.hypot(wrist.x, wrist.y) || 0.001;
  const reach = Math.max(least, Math.min(most, far));
  wrist.x *= reach / far;
  wrist.y *= reach / far;
  dx = wrist.x + ARM.torch * Math.cos(torch);
  dy = wrist.y + ARM.torch * Math.sin(torch);
  // The elbow always bends up.
  const cos = (ARM.upper ** 2 + reach ** 2 - ARM.fore ** 2) / (2 * ARM.upper * reach);
  const upper = Math.atan2(wrist.y, wrist.x) - Math.acos(Math.max(-1, Math.min(1, cos)));
  const elbow = { x: ARM.upper * Math.cos(upper), y: ARM.upper * Math.sin(upper) };
  const fore = Math.atan2(wrist.y - elbow.y, wrist.x - elbow.x);
  const out = ({ x, y }: Point): Point => ({ x: mast.x + x * side, y: ride + y });
  return {
    shoulder: { x: mast.x, y: ride },
    elbow: out(elbow),
    wrist: out(wrist),
    tip: out({ x: dx, y: dy }),
    upper,
    fore,
    torch,
  };
}

export type ArmTask = 'travel' | 'weld' | 'rest' | 'seam' | 'folded';

export class RobotArm {
  readonly mast: (typeof MASTS)[number];
  task: ArmTask = 'rest';
  ride: number;
  tip: Point;
  /** Seconds left of what it is doing. */
  private left = 0;
  private from: Point & { ride: number };
  private to: Point & { ride: number };
  private foldK = 0;

  constructor(
    which: 0 | 1,
    private readonly random: () => number,
    rides: readonly [number, number] = [90, 150],
  ) {
    this.mast = MASTS[which];
    this.ride = rides[which];
    this.tip = { x: this.mast.x + FOLDED * this.mast.side, y: this.ride };
    this.from = this.to = { ...this.tip, ride: this.ride };
    this.left = 0.3 + which * 0.9;
  }

  get welding(): boolean {
    return this.task === 'weld' || this.task === 'seam';
  }

  pose(): ArmPose {
    return armPose(this.mast, this.ride, this.tip);
  }

  /** `spots` are places on the ship that is standing there, in the world. */
  step(dt: number, spots: readonly Point[], reach: ArmReach = UPRIGHT_REACH): void {
    this.left -= dt;
    if (this.task === 'travel') {
      const k = ease(1 - this.left / TRAVEL_S);
      const back = Math.sin(k * Math.PI) * BACK * this.mast.side;
      this.tip = {
        x: lerp(this.from.x, this.to.x, k) - back,
        y: lerp(this.from.y, this.to.y, k),
      };
      this.ride = lerp(this.from.ride, this.to.ride, k);
      if (this.left <= 0) this.start('weld', 0.7 + this.random() * 1.5);
    } else if (this.left <= 0) {
      if (this.task === 'weld' && this.random() < 0.45)
        this.start('rest', 0.3 + this.random() * 0.7);
      else this.travel(spots, reach);
    }
  }

  private start(task: ArmTask, seconds: number): void {
    this.task = task;
    this.left = seconds;
  }

  private travel(spots: readonly Point[], reach: ArmReach): void {
    const { x, side } = this.mast;
    const mine = spots.filter((spot) => reach.reaches((spot.x - x) * side, spot));
    const spot = mine.length
      ? mine[Math.min(mine.length - 1, Math.floor(this.random() * mine.length))]!
      : reach.idle(side, this.random);
    this.from = { ...this.tip, ride: this.ride };
    this.to = { ...spot, ride: reach.ride(spot, this.random) };
    this.start('travel', TRAVEL_S);
  }

  /** Follows the seam between the frame and the ship: `goal` is where on it
   * this arm welds; `k` runs in from where the arm was. */
  seam(goal: Point & { ride: number }, k: number): void {
    if (this.task !== 'seam') {
      this.from = { ...this.tip, ride: this.ride };
      this.task = 'seam';
    }
    this.left = 0;
    this.tip = { x: lerp(this.from.x, goal.x, k), y: lerp(this.from.y, goal.y, k) };
    this.ride = lerp(this.from.ride, goal.ride, k);
  }

  /** Folds back against the mast, for the ship to leave. */
  fold(dt: number): void {
    if (this.task !== 'folded') {
      this.from = { ...this.tip, ride: this.ride };
      this.task = 'folded';
      this.foldK = 0;
    }
    this.foldK = Math.min(1, this.foldK + dt / 0.8);
    const k = ease(this.foldK);
    this.ride = lerp(this.from.ride, 70, k);
    this.tip = {
      x: lerp(this.from.x, this.mast.x + 24 * this.mast.side, k),
      y: lerp(this.from.y, 60, k),
    };
  }
}
