// The practice flight on the left monitor, with no drawing and no sound: a
// ship in a tight box, targets drifting down at it, and nothing to lose. It
// flies like the game that is being made (same lean, same barrel roll), so the
// player knows the controls by the time their own ship is ready.
//
// Everything is in the monitor's own units, from the top left of its glass.
// A game that flies to the right is practised on the same range turned on its
// side: here the ship still flies up, `onGlass` says where that is seen, and
// the buttons are turned with it. Such a ship does not roll.
import type { InputSnapshot } from '@sparkade/engine';
import { ROLL_DISTANCE, ShooterFlight } from '../shooter/flight';
import { SIM } from './layout';

/** Where the middle of the ship may go. */
export const SIM_BOX = { left: 14, right: SIM.w - 14, top: 52, bottom: SIM.h - 26 } as const;
/** Turned on its side, the ship stays above the words at the glass's foot. */
const SIDE_BOX = { ...SIM_BOX, right: SIM.w - 22 } as const;
const SPEED = 96;
/** The monitor is a quarter of the screen: a roll is that much shorter. */
const ROLL_SHARE = 34 / ROLL_DISTANCE;
const FIRE_S = 0.15;
const SHOT_SPEED = 210;
const SHIP = { rx: 8, ry: 9 } as const;
/** From the side it is longer and flatter. */
const SIDE_SHIP = { rx: 8, ry: 17 } as const;
/** How long a bumped ship blinks, and cannot be bumped again. */
export const BUMP_S = 1.1;
/** The most targets at once: more would hide the ship, and cost a Pi 3. */
const MOST_TARGETS = 7;

export type TargetKind = 'bullseye' | 'balloon' | 'drone' | 'rock' | 'guard' | 'star';

interface TargetRules {
  /** Half its width and height, to hit. */
  r: number;
  hp: number;
  points: number;
  fall: number;
  /** Seconds of flying before it first turns up. */
  from: number;
  /** How often it is picked, against the others. */
  weight: number;
}
export const TARGETS: Record<TargetKind, TargetRules> = {
  bullseye: { r: 9, hp: 1, points: 10, fall: 24, from: 0, weight: 4 },
  balloon: { r: 10, hp: 1, points: 10, fall: 17, from: 3, weight: 3 },
  drone: { r: 9, hp: 2, points: 20, fall: 25, from: 9, weight: 3 },
  rock: { r: 10, hp: 3, points: 20, fall: 40, from: 16, weight: 2 },
  guard: { r: 12, hp: 9, points: 100, fall: 0, from: 24, weight: 0 },
  star: { r: 8, hp: Infinity, points: 50, fall: 28, from: 0, weight: 0 },
};

export interface SimTarget {
  id: number;
  kind: TargetKind;
  x: number;
  y: number;
  hp: number;
  t: number;
  /** Where its swaying starts, so no two sway together. */
  phase: number;
  vx: number;
  /** Seconds since it was last hit, for the flash. */
  hitT: number;
  /** The ship rolled through it: counted once. */
  dodged: boolean;
}
export interface SimPop {
  x: number;
  y: number;
  t: number;
  size: number;
  /** What it was worth, shown for a moment. */
  points: number;
}

export type SimCue = 'shot' | 'hit' | 'pop' | 'star' | 'bump' | 'roll' | 'dodge';

const near = (
  x: number,
  y: number,
  target: Pick<SimTarget, 'kind' | 'x' | 'y'>,
  rx: number,
  ry = rx,
): boolean => {
  const { r } = TARGETS[target.kind];
  return Math.abs(x - target.x) < r + rx && Math.abs(y - target.y) < r + ry;
};

export class HangarSim {
  t = 0;
  x = SIM.w / 2;
  y = SIM.h - 34;
  score = 0;
  bumpT = Infinity;
  readonly flight = new ShooterFlight();
  /** From the side: its nose up or down a little, as it climbs or dives. */
  tilt = 0;
  readonly shots: { x: number; y: number }[] = [];
  readonly targets: SimTarget[] = [];
  readonly pops: SimPop[] = [];
  /** What the player has found out so far: the hints on the glass go away. */
  readonly learned = { move: false, fire: false, roll: false };
  private fireT = 0;
  private nextT = 1.2;
  private guardT = TARGETS.guard.from;
  private made = 0;
  private flown = 0;

  /** `random` answers 0 to 1. `sideways`: seen from the side, flying right. */
  constructor(
    private readonly random: () => number,
    readonly sideways = false,
  ) {
    this.learned.roll = sideways;
  }

  /** Where a place on the range is on the glass. */
  onGlass({ x, y }: { x: number; y: number }): { x: number; y: number } {
    return this.sideways ? { x: SIM.w * (1 - y / SIM.h), y: (x * SIM.h) / SIM.w } : { x, y };
  }

  /** Out of the way of a new ship: the sky is cleared, the score stays. */
  clear(): void {
    this.targets.length = 0;
    this.shots.length = 0;
    this.nextT = 1.4;
  }

  step(dt: number, input: InputSnapshot): SimCue[] {
    const cues: SimCue[] = [];
    this.t += dt;
    this.bumpT += dt;
    this.stepShip(dt, input, cues);
    this.stepShots(dt, cues);
    this.stepTargets(dt, cues);
    for (const pop of this.pops) pop.t += dt;
    while (this.pops[0] && this.pops[0].t > 0.7) this.pops.shift();
    this.nextT -= dt;
    if (this.nextT <= 0) {
      if (this.targets.length < MOST_TARGETS) this.launchTarget();
      // From one every second and a half to one every three quarters.
      this.nextT = (1.5 - 0.75 * Math.min(1, this.t / 70)) * (0.75 + this.random() * 0.5);
    }
    return cues;
  }

  private stepShip(dt: number, input: InputSnapshot, cues: SimCue[]): void {
    const { flight, sideways } = this;
    if (!sideways && flight.step(dt, input)) {
      this.learned.roll = true;
      cues.push('roll');
    }
    const right = (input.RIGHT.held ? 1 : 0) - (input.LEFT.held ? 1 : 0);
    const down = (input.DOWN.held ? 1 : 0) - (input.UP.held ? 1 : 0);
    const [steerX, steerY] = sideways ? [down, -right] : [right, down];
    if (sideways) this.tilt += (steerX * 0.16 - this.tilt) * Math.min(1, dt * 9);
    const slant = steerX && steerY ? Math.SQRT1_2 : 1;
    const vx = flight.rolling ? flight.rollSpeed * ROLL_SHARE : steerX * SPEED * slant;
    const box = sideways ? SIDE_BOX : SIM_BOX;
    this.x = Math.max(box.left, Math.min(box.right, this.x + vx * dt));
    this.y = Math.max(
      SIM_BOX.top,
      Math.min(SIM_BOX.bottom, this.y + steerY * SPEED * 0.8 * slant * dt),
    );
    if (steerX || steerY) this.flown += dt;
    if (this.flown > 0.5) this.learned.move = true;
    this.fireT -= dt;
    if (input.Y.held && !flight.rolling && this.fireT <= 0) {
      this.fireT = FIRE_S;
      // From under each wing, or one after the other from its nose.
      if (sideways) this.shots.push({ x: this.x, y: this.y - 17 });
      else this.shots.push({ x: this.x - 4, y: this.y - 10 }, { x: this.x + 4, y: this.y - 10 });
      this.learned.fire = true;
      cues.push('shot');
    }
  }

  private stepShots(dt: number, cues: SimCue[]): void {
    for (const shot of this.shots) shot.y -= SHOT_SPEED * dt;
    for (let index = this.shots.length - 1; index >= 0; index--) {
      const { x, y } = this.shots[index]!;
      const target = this.targets.find(
        (one) => one.kind !== 'star' && one.y > -4 && near(x, y, one, 1.5, 4),
      );
      if (target) {
        target.hp -= 1;
        target.hitT = 0;
        if (target.hp <= 0) this.popTarget(target, cues);
        else cues.push('hit');
      }
      if (target || y < -6) this.shots.splice(index, 1);
    }
  }

  private popTarget(target: SimTarget, cues: SimCue[]): void {
    this.targets.splice(this.targets.indexOf(target), 1);
    const { points, r } = TARGETS[target.kind];
    this.score += points;
    this.pops.push({ x: target.x, y: target.y, t: 0, size: r * 2, points });
    cues.push(target.kind === 'star' ? 'star' : 'pop');
    if (target.kind === 'guard' || (target.kind === 'drone' && this.random() < 0.35))
      this.add('star', target.x, target.y);
  }

  private stepTargets(dt: number, cues: SimCue[]): void {
    for (const target of [...this.targets]) {
      target.t += dt;
      target.hitT += dt;
      const { fall, points, r } = TARGETS[target.kind];
      if (target.kind === 'guard') {
        // Comes down, goes from side to side, and leaves when it is ignored.
        const goal = target.t < 11 ? 34 : -40;
        target.y += (goal - target.y) * Math.min(1, dt * 1.6);
      } else target.y += fall * dt;
      if (target.vx) {
        target.x += target.vx * dt;
        const [left, right] = [r + 3, SIM.w - r - 3];
        if (target.x < left || target.x > right) {
          target.x = Math.max(left, Math.min(right, target.x));
          target.vx = -target.vx;
        }
      } else if (target.kind !== 'rock')
        target.x += Math.cos(target.t * 1.9 + target.phase) * 9 * dt;
      if (target.y > SIM.h + r + 2 || (target.t > 11 && target.y < -20)) {
        this.targets.splice(this.targets.indexOf(target), 1);
        continue;
      }
      const { rx, ry } = this.sideways ? SIDE_SHIP : SHIP;
      if (!near(this.x, this.y, target, rx - 3, ry - 3)) continue;
      if (target.kind === 'star') this.popTarget(target, cues);
      else if (this.flight.rolling) {
        if (target.dodged) continue;
        target.dodged = true;
        this.score += points;
        this.pops.push({ x: this.x, y: this.y - 14, t: 0, size: 0, points });
        cues.push('dodge');
      } else if (this.bumpT > BUMP_S && !target.dodged) {
        this.bumpT = 0;
        this.targets.splice(this.targets.indexOf(target), 1);
        this.pops.push({ x: target.x, y: target.y, t: 0, size: r * 2, points: 0 });
        cues.push('bump');
      }
    }
  }

  private launchTarget(): void {
    const { t } = this;
    if (t >= this.guardT) {
      this.guardT = t + 22;
      this.add('guard', SIM.w / 2, -16);
      return;
    }
    const kinds = (Object.keys(TARGETS) as TargetKind[]).filter(
      (kind) => TARGETS[kind].weight > 0 && t >= TARGETS[kind].from,
    );
    let pick = this.random() * kinds.reduce((sum, kind) => sum + TARGETS[kind].weight, 0);
    const kind = kinds.find((one) => (pick -= TARGETS[one].weight) < 0) ?? kinds[0]!;
    // Not on top of the one before it.
    const last = this.targets.at(-1);
    let x = 0;
    for (let tries = 0; tries < 4; tries++) {
      x = 16 + this.random() * (SIM.w - 32);
      if (!last || last.y > 34 || Math.abs(last.x - x) > 26) break;
    }
    this.add(kind, x, -14);
  }

  private add(kind: TargetKind, x: number, y: number): void {
    const sideways = kind === 'drone' ? 34 : kind === 'guard' ? 22 : 0;
    this.targets.push({
      id: this.made++,
      kind,
      x,
      y,
      hp: TARGETS[kind].hp,
      t: 0,
      phase: this.random() * Math.PI * 2,
      vx: sideways * (this.random() < 0.5 ? -1 : 1),
      hitT: Infinity,
      dodged: false,
    });
  }
}
