// Animation picker for the library hero: a pure function of game state to an
// animation name and a frame index. The run cycle advances with distance
// travelled, the jump follows the arc, everything else game time.
import type { HeroAnimation, HeroAnimationSpec } from './manifest';

export interface HeroAnimationInput {
  onGround: boolean;
  /** Running on the ground (today's ground animation would show the run cycle). */
  moving: boolean;
  /** Seconds left of a melee attack; > 0 while one is active. */
  meleeT: number;
  /** Seconds left of the shot pose, and the charge held, for firing. */
  shotPoseT: number;
  charge: number;
  /** Just touched down from a jump or fall: the jump's landing poses still show. */
  landing?: boolean;
}

export function pickHeroAnimation(state: HeroAnimationInput): HeroAnimation {
  if (state.meleeT > 0) return 'attack';
  const air = !state.onGround || state.landing === true;
  if (state.shotPoseT > 0 || state.charge > 0)
    return air ? 'jump-shoot' : state.moving ? 'run-shoot' : 'shoot';
  if (air) return 'jump';
  return state.moving ? 'run' : 'idle';
}

/** Jump and jump-shoot show the same arc, one with the arm out. */
export function isJumpArc(animation: HeroAnimation): boolean {
  return animation === 'jump' || animation === 'jump-shoot';
}

/**
 * Where the hero is in a jump, each with one of the library's six jump poses.
 * The library picks those six frames from the clip by the height of the feet
 * (see selectJump in scripts/body-library-lab.mts), in this order: the crouch
 * before take-off, halfway up, the top, halfway down, the crouch on landing,
 * and standing up again.
 */
export type JumpPhase = 'push-off' | 'rise' | 'top' | 'fall' | 'landing' | 'recover';
const JUMP_POSE: Record<JumpPhase, number> = {
  'push-off': 0,
  rise: 1,
  top: 2,
  fall: 3,
  landing: 4,
  recover: 5,
};

/** The one arc-to-frame mapping, for jump and jump-shoot alike. A jump with
 * other than six frames spreads the six poses over the frames it has. */
export function jumpPhaseFrame(phase: JumpPhase, spec: HeroAnimationSpec): number {
  const pose = JUMP_POSE[phase];
  return spec.frames === 6 ? pose : Math.round((pose * (spec.frames - 1)) / 5);
}

/** Within this long of the top of the arc (by vertical speed over gravity)
 * the hero shows the top pose: about 9 steps of a full jump. */
export const JUMP_TOP_S = 0.08;
/** The push-off pose shows until the feet have risen this share of the hero's
 * height above where they left the ground: the first three steps of a full
 * jump, so it is seen (and caught by a capture sampled every third step). */
export const JUMP_PUSH_OFF_RISE = 0.5;
/** Touchdown after at least this many steps in the air shows the landing. */
export const JUMP_LANDING_MIN_AIR_STEPS = 4;
/** Fallback gravity, world units / s², if the game does not say. */
const DEFAULT_GRAVITY = 860;

export interface JumpArcInput {
  onGround: boolean;
  /** World units, y down. */
  feetY: number;
  vy: number;
  standingHeight: number;
  gravity?: number;
  /** Feet to the ground below, world units; Infinity or omitted when unknown. */
  groundBelow?: number;
}

/** What the arc tracker remembers between fixed steps. */
export interface JumpArc {
  /** The pose to show, or null on the ground once any landing is over. */
  phase: JumpPhase | null;
  /** Steps in the air so far (0 on the ground). */
  airSteps: number;
  /** Feet height the last time the hero stood. */
  groundY: number;
  /** This time in the air, the hero has gone up / come down. */
  rose: boolean;
  fell: boolean;
  /** Steps on the ground since a touchdown that shows the landing (0: none). */
  landed: number;
}

export const JUMP_ARC_START: JumpArc = {
  phase: null,
  airSteps: 0,
  groundY: NaN,
  rose: false,
  fell: false,
  landed: 0,
};

/**
 * One fixed step of the jump arc. In the air the pose comes from where the
 * hero is in the arc, never from a timer:
 * - landing: falling, and the next step reaches the ground below;
 * - push-off: going up, not yet come down this jump, and the feet still within
 *   half the hero's height of where they left the ground;
 * - rise: going up faster than JUMP_TOP_S from the top;
 * - top: within JUMP_TOP_S of the top, after going up (a fall from a ledge
 *   never went up, so it shows the fall pose from the start);
 * - fall: everything else coming down.
 * After a touchdown the landing pose shows for one more step and standing-up
 * for one, then the ground animation takes over. Movement is untouched.
 */
export function advanceJumpArc(arc: JumpArc, input: JumpArcInput, dt: number): JumpArc {
  if (input.onGround) {
    const landed =
      arc.airSteps > 0
        ? arc.airSteps >= JUMP_LANDING_MIN_AIR_STEPS
          ? 1
          : 0
        : arc.landed > 0 && arc.landed < 2
          ? arc.landed + 1
          : 0;
    return {
      phase: landed === 1 ? 'landing' : landed === 2 ? 'recover' : null,
      airSteps: 0,
      groundY: input.feetY,
      rose: false,
      fell: false,
      landed,
    };
  }
  const { vy } = input;
  const gravity = input.gravity && input.gravity > 0 ? input.gravity : DEFAULT_GRAVITY;
  const groundY = Number.isNaN(arc.groundY) ? input.feetY : arc.groundY;
  const rose = arc.rose || vy < 0;
  const groundBelow = input.groundBelow ?? Infinity;
  const toTop = vy / gravity;
  const phase: JumpPhase =
    vy > 0 && groundBelow <= (vy + gravity * dt) * dt
      ? 'landing'
      : vy < 0 && !arc.fell && groundY - input.feetY < JUMP_PUSH_OFF_RISE * input.standingHeight
        ? 'push-off'
        : toTop < -JUMP_TOP_S
          ? 'rise'
          : toTop <= JUMP_TOP_S && rose
            ? 'top'
            : 'fall';
  return {
    phase,
    airSteps: arc.airSteps + 1,
    groundY,
    rose,
    fell: arc.fell || vy > 0,
    landed: 0,
  };
}

/** Run and run-shoot share one stride cycle, so a shot fired mid-run keeps the legs in step. */
export function isRunCycle(animation: HeroAnimation): boolean {
  return animation === 'run' || animation === 'run-shoot';
}

/** Which animation is showing and for how long, in seconds of game time, and
 * how far through its stride cycle the run is (0 to 1, shared by run and
 * run-shoot). */
export interface HeroClock {
  animation: HeroAnimation;
  elapsed: number;
  runPhase: number;
}

export const HERO_CLOCK_START: HeroClock = { animation: 'idle', elapsed: 0, runPhase: 0 };

/**
 * One fixed game step. A new animation starts from its first frame. The run
 * is driven by ground, not time: `cycles` is the distance covered this step
 * over the distance one run cycle covers, so the legs keep pace with the
 * ground, slow down with the hero and stop when it stops. Switching between
 * run and run-shoot keeps the phase.
 */
export function advanceHeroClock(
  clock: HeroClock,
  next: HeroAnimation,
  dt: number,
  cycles = 0,
): HeroClock {
  const keepsRun = isRunCycle(next) && isRunCycle(clock.animation);
  const runPhase = keepsRun ? wrap(clock.runPhase + cycles) : 0;
  return next === clock.animation
    ? { animation: next, elapsed: clock.elapsed + dt, runPhase }
    : { animation: next, elapsed: 0, runPhase };
}

const wrap = (phase: number) => phase - Math.floor(phase);

/** Looping animations wrap; one-shots hold their last frame. */
export function heroFrameIndex(elapsed: number, spec: HeroAnimationSpec): number {
  // A hair of slack so 0.1 s at 100 ms/frame lands on frame 1, not 0.99.
  const tick = Math.floor((elapsed * 1000) / spec.frameMs + 1e-6);
  return spec.loop ? tick % spec.frames : Math.min(spec.frames - 1, tick);
}

/** The run frame for a stride phase: every frame covers an equal share of the ground. */
export function heroRunFrame(runPhase: number, spec: HeroAnimationSpec): number {
  return Math.floor(runPhase * spec.frames + 1e-6) % spec.frames;
}

/** The frame to show: a jump's from where the hero is in the arc, the run's
 * from its stride, anything else from its clock. */
export function heroFrame(
  clock: HeroClock,
  arc: JumpArc,
  animation: HeroAnimation,
  spec: HeroAnimationSpec,
): number {
  return isJumpArc(animation) && arc.phase
    ? jumpPhaseFrame(arc.phase, spec)
    : heroClockFrame(clock, spec);
}

/** The frame a clock shows for an animation's spec. */
export function heroClockFrame(clock: HeroClock, spec: HeroAnimationSpec): number {
  return isRunCycle(clock.animation) && spec.loop
    ? heroRunFrame(clock.runPhase, spec)
    : heroFrameIndex(clock.elapsed, spec);
}
