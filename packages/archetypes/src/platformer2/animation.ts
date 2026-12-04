// Animation picker for the library hero: a pure function of game state to an
// animation name and a frame index. The run cycle advances with distance
// travelled, the jump follows the arc, the attack the game's own attack
// timer, everything else game time.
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
  /** The step a ground attack ends with a direction held: the game has not
   * given the hero speed yet (see runsFromAttack). Shows the run, not idle. */
  fromAttack?: boolean;
  /** On the ground and still moving, or passing through zero speed on a
   * reversal, where today's rule would already stand (see keepsRunning).
   * Shows the run (run-shoot when firing), not idle (shoot). */
  running?: boolean;
}

/**
 * The animation for one step, first match wins: `attack` while a melee attack
 * runs; with the shot pose or a charge, `jump-shoot` in the air or landing,
 * `run-shoot` when `moving` or `running`, else `shoot`; `jump` in the air or
 * landing; `run` when `moving`, `fromAttack` or `running`; else `idle`. So
 * firing while slowing to a stop or through a reversal stays in step with the
 * run, and the standing `shoot` shows only once the hero has stopped. The shot
 * branch leaves out `fromAttack` (the step a ground attack ends).
 */
export function pickHeroAnimation(state: HeroAnimationInput): HeroAnimation {
  if (state.meleeT > 0) return 'attack';
  const air = !state.onGround || state.landing === true;
  if (state.shotPoseT > 0 || state.charge > 0)
    return air ? 'jump-shoot' : state.moving || state.running === true ? 'run-shoot' : 'shoot';
  if (air) return 'jump';
  return state.moving || state.fromAttack === true || state.running === true ? 'run' : 'idle';
}

/**
 * A melee attack on a body without an `attack` animation, in the air or while
 * a landing shows: the jump arc goes on. The attack's stand-in elsewhere
 * (heroAnimationSpec: `idle`, upright with the feet together) would float a
 * standing figure in mid-air for the whole attack. On the ground the attack
 * keeps its stand-in, as the game holds the hero still there.
 */
export function airAttackStandIn(
  animation: HeroAnimation,
  hasAttack: boolean,
  air: boolean,
): HeroAnimation {
  return animation === 'attack' && !hasAttack && air ? 'jump' : animation;
}

/**
 * Whether the hero keeps running on the ground on a step today's rule (`moving`:
 * a direction held and more than a crawl of speed) would show it standing, so
 * idle shows only once the hero has stopped with nothing held:
 * - a direction held and any horizontal speed: running, or slowing through a
 *   reversal before it picks up the other way;
 * - a direction held and no speed, straight after a step that had speed while
 *   running: a reversal passing through zero. Against a wall the speed stays
 *   at zero, so this shows at most one step of run before idle;
 * - nothing held, still running and slowing down: coasting to a stop, the run
 *   cycle slowing with the ground covered until the step the speed reaches 0.
 *   Only a run cycle (run or run-shoot) or a jump arc (jump or jump-shoot)
 *   touching down already under way coasts, and only
 *   while the speed falls, so standing still stays idle and something that
 *   carries the hero at a steady speed with nothing held does not run it.
 */
export function keepsRunning(
  previous: HeroAnimation,
  previousVx: number,
  state: { onGround: boolean; vx: number; heldDirection?: number },
): boolean {
  if (!state.onGround) return false;
  const speed = Math.abs(state.vx);
  const held = state.heldDirection !== undefined && state.heldDirection !== 0;
  if (held) return speed > 0 || (isRunCycle(previous) && previousVx !== 0);
  return speed > 0 && speed < Math.abs(previousVx) && (isRunCycle(previous) || isJumpArc(previous));
}

/**
 * Whether the hero should run on a step it has no ground speed: the attack
 * shown on the last step has just ended on the ground with a direction held.
 * The game holds the hero still on the ground until the attack is over and
 * only applies the held direction from the next step, so without this the
 * upright idle pops in for one step between the strike and the run. Only the
 * step straight after an attack: standing still with nothing held stays idle,
 * and pushing into a wall shows at most this one step of run before idle.
 */
export function runsFromAttack(
  previous: HeroAnimation,
  state: { onGround: boolean; meleeT: number; heldDirection?: number },
): boolean {
  return (
    previous === 'attack' &&
    state.onGround &&
    state.meleeT <= 0 &&
    state.heldDirection !== undefined &&
    state.heldDirection !== 0
  );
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
/**
 * Steps on the ground after touchdown for the landing crouch (library frame
 * 4) and then standing up (frame 5), after the hardest landing. Standing
 * still the hero sinks into the crouch and rises from it. Running through the
 * landing there is no standing up: frame 5 is an upright, legs-together pose
 * that slides along the ground at running speed, so the crouch holds alone
 * (long enough for two samples of a capture taken every third step) and the
 * run picks up straight from it (RUN_FROM_LANDING_PHASE).
 */
export const JUMP_LANDING_STEPS = {
  still: { landing: 6, recover: 5 },
  moving: { landing: 6, recover: 0 },
} as const;
/** How hard a touchdown is, as the height (in hero heights) a fall at the
 * last speed in the air would come from: at or below SOFT no landing beyond a
 * step, from FULL the whole landing. A full jump lands from about 1.6, a short
 * hop from about 0.45. */
export const JUMP_LANDING_SOFT_DROP = 0.4;
export const JUMP_LANDING_FULL_DROP = 1.4;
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
  /** Running on the ground: the shorter landing. */
  moving?: boolean;
  /** The game's attack and shot timers: an attack, a new shot or a charge
   * started on the ground cuts the landing short. */
  meleeT?: number;
  shotPoseT?: number;
  charge?: number;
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
  /** How hard the last touchdown was, 0 (soft) to 1 (a full jump or more). */
  impact: number;
  /** Falling speed in the air on the last step, world units / s. */
  vy: number;
  /** The shot timer and charge on the last step, to tell a new shot. */
  shotPoseT: number;
  charge: number;
}

export const JUMP_ARC_START: JumpArc = {
  phase: null,
  airSteps: 0,
  groundY: NaN,
  rose: false,
  fell: false,
  landed: 0,
  impact: 0,
  vy: 0,
  shotPoseT: 0,
  charge: 0,
};

/** How hard a touchdown at falling speed `vy` is, 0 to 1 (see JUMP_LANDING_SOFT_DROP). */
export function jumpLandingImpact(vy: number, gravity: number, standingHeight: number): number {
  if (vy <= 0 || standingHeight <= 0) return 0;
  const drop = (vy * vy) / (2 * gravity) / standingHeight;
  const share = (drop - JUMP_LANDING_SOFT_DROP) / (JUMP_LANDING_FULL_DROP - JUMP_LANDING_SOFT_DROP);
  return Math.min(1, Math.max(0, share));
}

/** Steps of the landing crouch and of standing up for a touchdown of this
 * impact: each scaled down with a softer touchdown, but at least one step
 * (none for a pose the full landing leaves out: standing up while running). */
export function jumpLandingSteps(
  impact: number,
  moving: boolean,
): { landing: number; recover: number } {
  const full = moving ? JUMP_LANDING_STEPS.moving : JUMP_LANDING_STEPS.still;
  const steps = (n: number) => (n > 0 ? Math.max(1, Math.round(n * impact)) : 0);
  return { landing: steps(full.landing), recover: steps(full.recover) };
}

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
 * After a touchdown the landing crouch holds on the ground, then standing up,
 * each for jumpLandingSteps (longer the harder the touchdown), then the ground
 * animation takes over. Running, the crouch holds alone and the run follows
 * it. The length follows `moving` on every step: stopping part way through a
 * running landing finishes the crouch to its standing length and stands up;
 * starting to run part way through a standing landing ends the crouch at its
 * running length, or ends standing up at once, and the run takes over. An
 * attack, a new shot or a charge cuts it at once; a jump does too, by leaving
 * the ground. Movement is untouched.
 */
export function advanceJumpArc(arc: JumpArc, input: JumpArcInput, dt: number): JumpArc {
  const gravity = input.gravity && input.gravity > 0 ? input.gravity : DEFAULT_GRAVITY;
  const shotPoseT = input.shotPoseT ?? 0;
  const charge = input.charge ?? 0;
  if (input.onGround) {
    const touchdown = arc.airSteps > 0;
    const impact = touchdown
      ? arc.airSteps >= JUMP_LANDING_MIN_AIR_STEPS
        ? jumpLandingImpact(arc.vy, gravity, input.standingHeight)
        : -1
      : arc.impact;
    const cut =
      (input.meleeT ?? 0) > 0 ||
      shotPoseT > arc.shotPoseT + 1e-9 ||
      (charge > 0 && arc.charge <= 0);
    // A touchdown starts the count; a landing in progress goes on.
    const count = touchdown ? (impact >= 0 ? 1 : 0) : arc.landed > 0 ? arc.landed + 1 : 0;
    const steps = jumpLandingSteps(Math.max(0, impact), input.moving === true);
    const phase: JumpPhase | null =
      cut || count === 0
        ? null
        : count <= steps.landing
          ? 'landing'
          : count <= steps.landing + steps.recover
            ? 'recover'
            : null;
    return {
      phase,
      airSteps: 0,
      groundY: input.feetY,
      rose: false,
      fell: false,
      landed: phase ? count : 0,
      impact: Math.max(0, impact),
      vy: 0,
      shotPoseT,
      charge,
    };
  }
  const { vy } = input;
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
    impact: 0,
    vy,
    shotPoseT,
    charge,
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

/** Where the run cycle (run and run-shoot alike) picks up straight from the
 * jump arc (jump or jump-shoot; after a full landing, its crouch): an eighth
 * of the way through, the library run's contact pose (frame 1 of 8). Its front
 * foot is planted under the hips with the knee bent, where the crouch's feet
 * were, and it is the lowest of the run poses, so the hero pushes off from the
 * crouch into the stride; frames 1 and 2 both have a foot on the ground, so
 * the run starts on two planted poses.
 * The first frame, a full stride in the air, would pop the legs apart, and
 * the passing pose (frame 2) plants the back foot behind the crouch's with the
 * front knee up, a jump in stance and height. */
export const RUN_FROM_LANDING_PHASE = 0.125;

/** Where the run cycle (run and run-shoot alike) picks up straight from the
 * attack's strike, held to its last step (see attackFrame): three
 * eighths of the way through, the start of the library run's wide planted
 * stride (frame 3 of 8). The strike (attack frame 4) stands wide and low with
 * both feet flat, the back foot well behind the hips and the front foot well
 * ahead; frame 3 is the one run pose with that spread and both feet down, so
 * the legs stay where they were and only the arms change, and the stride
 * goes on from there into frame 4 lifting the back foot. Frame 0 (the
 * default) is a full stride in the air, which would lift both feet off the
 * ground the instant the punch ends and slide along in mid-air while the hero
 * is still slow; frame 1 (the landing's entry) pulls the feet together under
 * the hips. */
export const RUN_FROM_ATTACK_PHASE = 0.375;

/**
 * One fixed game step. A new animation starts from its first frame. The run
 * is driven by ground, not time: `cycles` is the distance covered this step
 * over the distance one run cycle covers, so the legs keep pace with the
 * ground, slow down with the hero and stop when it stops. Switching between
 * run and run-shoot keeps the phase; a run cycle that follows jump or
 * jump-shoot starts at RUN_FROM_LANDING_PHASE, one that follows the attack at
 * RUN_FROM_ATTACK_PHASE, and one that follows anything else at 0. The step
 * that switches to the run adds its own ground only after a jump or attack.
 */
export function advanceHeroClock(
  clock: HeroClock,
  next: HeroAnimation,
  dt: number,
  cycles = 0,
): HeroClock {
  const keepsRun = isRunCycle(next) && isRunCycle(clock.animation);
  const fromLanding = isRunCycle(next) && isJumpArc(clock.animation);
  const fromAttack = isRunCycle(next) && clock.animation === 'attack';
  const runPhase = keepsRun
    ? wrap(clock.runPhase + cycles)
    : fromLanding
      ? wrap(RUN_FROM_LANDING_PHASE + cycles)
      : fromAttack
        ? wrap(RUN_FROM_ATTACK_PHASE + cycles)
        : 0;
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

/**
 * The melee attack's timing in the shared game (platformer/game.ts), mirrored
 * here so the attack poses line up with it: pressing Y sets `meleeT` to
 * MELEE_S and it counts down to 0; the attack can hit while
 * MELEE_HIT_UNTIL < meleeT <= MELEE_HIT_FROM (`meleeActive`).
 */
export const MELEE_S = 0.48;
export const MELEE_HIT_FROM = 0.36;
export const MELEE_HIT_UNTIL = 0.2;

/**
 * The attack frame for the time left of a melee attack. The library's attack
 * frames are evenly spaced through the move up to the furthest reach, so the
 * last frame is the strike:
 * - wind-up (meleeT > MELEE_HIT_FROM): every frame before the strike, in
 *   order, each for an equal share (two steps each for five frames);
 * - from the first step that can hit to the end of the attack: the strike.
 * The library has no recovery frame, and playing the wind-up backwards reads
 * as a rewind, so the strike holds through the hit window and the recovery
 * after it; when meleeT reaches 0 the hero goes straight to idle, run or the
 * jump arc (run on that same step when a direction is held: runsFromAttack).
 * The game holds the hero still on the ground until then, so the held strike
 * also shows why it is not moving yet. Frame and timing are the same on the
 * ground and in the air, and the strike's planted stance is the pose an air
 * attack that lands before it ends shows on the ground.
 */
export function attackFrame(meleeT: number, spec: HeroAnimationSpec): number {
  const strike = spec.frames - 1;
  if (strike <= 0) return 0;
  if (meleeT > MELEE_HIT_FROM) {
    const windUp = (MELEE_S - meleeT) / (MELEE_S - MELEE_HIT_FROM);
    return Math.min(strike - 1, Math.max(0, Math.floor(windUp * strike + 1e-6)));
  }
  return strike;
}

/** The frame to show: a jump's from where the hero is in the arc, the run's
 * from its stride, an attack's from the time left of it (`meleeT`, the game's
 * own clock for the attack), anything else from its clock. */
export function heroFrame(
  clock: HeroClock,
  arc: JumpArc,
  animation: HeroAnimation,
  spec: HeroAnimationSpec,
  meleeT = 0,
): number {
  if (animation === 'attack' && meleeT > 0) return attackFrame(meleeT, spec);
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
