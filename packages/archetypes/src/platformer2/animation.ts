// Animation picker for the library hero: a pure function of game state to an
// animation name and a frame index. The run cycle advances with distance
// travelled; everything else with game time.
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
}

export function pickHeroAnimation(state: HeroAnimationInput): HeroAnimation {
  if (state.meleeT > 0) return 'attack';
  if (state.shotPoseT > 0 || state.charge > 0)
    return !state.onGround ? 'jump-shoot' : state.moving ? 'run-shoot' : 'shoot';
  if (!state.onGround) return 'jump';
  return state.moving ? 'run' : 'idle';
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

/** The frame a clock shows for an animation's spec. */
export function heroClockFrame(clock: HeroClock, spec: HeroAnimationSpec): number {
  return isRunCycle(clock.animation) && spec.loop
    ? heroRunFrame(clock.runPhase, spec)
    : heroFrameIndex(clock.elapsed, spec);
}
