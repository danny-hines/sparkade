// First-pass animation picker for the library hero: a pure function of game
// state to an animation name and a frame index. Deliberately simple and
// untuned; later work replaces the rules one animation at a time.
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

/** Which animation is showing and for how long, in seconds of game time. */
export interface HeroClock {
  animation: HeroAnimation;
  elapsed: number;
}

/** One fixed game step: a new animation starts from its first frame. */
export function advanceHeroClock(clock: HeroClock, next: HeroAnimation, dt: number): HeroClock {
  return next === clock.animation
    ? { animation: next, elapsed: clock.elapsed + dt }
    : { animation: next, elapsed: 0 };
}

/** Looping animations wrap; one-shots hold their last frame. */
export function heroFrameIndex(elapsed: number, spec: HeroAnimationSpec): number {
  // A hair of slack so 0.1 s at 100 ms/frame lands on frame 1, not 0.99.
  const tick = Math.floor((elapsed * 1000) / spec.frameMs + 1e-6);
  return spec.loop ? tick % spec.frames : Math.min(spec.frames - 1, tick);
}
