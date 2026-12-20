import { describe, expect, it } from 'vitest';
import { ARCHETYPE_IDS, DEV_ARCHETYPE_IDS } from '@sparkade/shared';
import { archetypes, runtimeArchetypes } from '../src/index';
import type { PlatformerHeroState } from '../src/platformer/game';
import {
  HERO_CLOCK_START,
  JUMP_ARC_START,
  JUMP_LANDING_STEPS,
  JUMP_TOP_S,
  RUN_FROM_LANDING_PHASE,
  advanceHeroClock,
  advanceJumpArc,
  heroClockFrame,
  heroFrameIndex,
  heroRunFrame,
  jumpLandingImpact,
  jumpLandingSteps,
  jumpPhaseFrame,
  keepsRunning,
  pickHeroAnimation,
  type HeroAnimationInput,
  type HeroClock,
  type JumpArc,
  type JumpArcInput,
  type JumpPhase,
} from '../src/platformer2/animation';
import {
  BUILTIN_HERO_MANIFEST,
  BUILTIN_HERO_SHEET,
} from '../src/platformer2/builtin-hero.generated';
import {
  HERO_ANIMATIONS,
  chooseHeroSheetScale,
  heroAnimationSpec,
  heroLayerPaths,
  heroManifestFromBody,
  heroSheetFile,
  parseHeroManifest,
  type HeroManifest,
} from '../src/platformer2/manifest';
import { createSheetHeroRenderer } from '../src/platformer2/renderer';
import {
  DEFAULT_RUN_CYCLE_HEIGHTS,
  heroRunCycle,
  runCycleFromPixels,
} from '../src/platformer2/stride';
import { platformer2HeroTargetPixels, toPlatformer2Spec } from '../src/platformer2/index';
import { anim, heroState } from './platformer2-fixtures';

const MANIFEST: HeroManifest = {
  version: 1,
  id: 'test',
  frame: { width: 40, height: 50, anchorX: 20, baseline: 49 },
  standingHeight: 30,
  scales: [1, 2],
  animations: {
    idle: anim(0, 1, 1000),
    run: anim(1, 8, 83),
    jump: anim(2, 6, 150, false),
    attack: anim(3, 5, 100, false),
    shoot: anim(4, 1, 1000),
    'run-shoot': anim(5, 8, 83),
    'jump-shoot': anim(6, 6, 83, false),
  },
};

/** A trimmed `body.json` in the library's own format (two frames per row is enough). */
function bodyJson(extra: Record<string, unknown> = {}) {
  const frames = (n: number) => Array.from({ length: n }, (_, column) => ({ column, head: null }));
  return {
    version: 'body-library-lab-v1',
    id: 'fixture-01',
    standingHeight: 116,
    canvas: { width: 156, height: 142, anchorX: 78, baseline: 141 },
    scales: { 'sheet.png': 1, 'sheet@2x.png': 2 },
    front: { 'sheet-front.png': 1, 'sheet-front@2x.png': 2 },
    animations: {
      idle: { row: 0, loop: true, frameMs: 1000, frames: frames(1) },
      run: { row: 1, loop: true, frameMs: 83, frames: frames(8) },
      jump: { row: 2, loop: false, frameMs: 218.75, frames: frames(6) },
      attack: { row: 3, loop: false, frameMs: 208, frames: frames(5) },
      'jump-shoot': { row: 4, loop: false, frameMs: 83, frames: frames(6) },
      'run-shoot': { row: 5, loop: true, frameMs: 83, frames: frames(8) },
      shoot: { row: 6, loop: true, frameMs: 1000, frames: frames(1) },
    },
    ...extra,
  };
}

describe('hero manifest', () => {
  it('accepts a complete manifest and the built-in one', () => {
    expect(parseHeroManifest(MANIFEST)).toEqual(MANIFEST);
    const builtin = parseHeroManifest(BUILTIN_HERO_MANIFEST);
    expect(builtin.id).toBe('mannequin-01');
    expect(builtin.scales).toEqual([1]);
    // Measured from its sheet by the generator: about 2.3 standing heights.
    expect(builtin.runCycle).toBe(264);
    for (const name of HERO_ANIMATIONS) expect(builtin.animations[name]).toBeDefined();
    expect(BUILTIN_HERO_SHEET.startsWith('data:image/png;base64,iVBORw0KGgo')).toBe(true);
    // Kept small: it ships inside every web bundle.
    expect(BUILTIN_HERO_SHEET.length).toBeLessThan(200_000);
  });

  it('rejects what the engine could not draw', () => {
    const broken = (patch: Record<string, unknown>) => () =>
      parseHeroManifest({ ...MANIFEST, ...patch });
    expect(broken({ version: 2 })).toThrow(/version/);
    expect(broken({ frame: { ...MANIFEST.frame, width: 0 } })).toThrow(/frame.width/);
    expect(broken({ frame: { ...MANIFEST.frame, baseline: 50 } })).toThrow(/baseline/);
    expect(broken({ frame: { ...MANIFEST.frame, anchorX: 41 } })).toThrow(/anchorX/);
    // A column: the last one is width - 1, so width itself is outside.
    expect(broken({ frame: { ...MANIFEST.frame, anchorX: 40 } })).toThrow(/anchorX/);
    expect(
      parseHeroManifest({ ...MANIFEST, frame: { ...MANIFEST.frame, anchorX: 39.5 } }).frame,
    ).toMatchObject({ anchorX: 39.5 });
    expect(broken({ scales: [] })).toThrow(/scales/);
    expect(broken({ scales: [1.5] })).toThrow(/scales/);
    expect(broken({ runCycle: 0 })).toThrow(/runCycle/);
    expect(broken({ runCycle: '80' })).toThrow(/runCycle/);
    expect(parseHeroManifest({ ...MANIFEST, runCycle: 80 }).runCycle).toBe(80);
    expect(broken({ animations: { idle: anim(0, 1), run: anim(1, 8) } })).toThrow(/jump/);
    expect(
      broken({ animations: { ...MANIFEST.animations, run: { ...anim(1, 8), loop: 'yes' } } }),
    ).toThrow(/run/);
    expect(() => parseHeroManifest(null)).toThrow();
  });

  it('ignores animations it does not know and falls back for missing optional ones', () => {
    const manifest = parseHeroManifest({
      ...MANIFEST,
      animations: { idle: anim(0, 1), run: anim(1, 8), jump: anim(2, 6), crouch: anim(3, 1) },
    });
    expect(Object.keys(manifest.animations).sort()).toEqual(['idle', 'jump', 'run']);
    expect(heroAnimationSpec(manifest, 'run-shoot').name).toBe('run');
    expect(heroAnimationSpec(manifest, 'jump-shoot').name).toBe('jump');
    expect(heroAnimationSpec(manifest, 'attack').name).toBe('idle');
    expect(heroAnimationSpec(manifest, 'shoot').name).toBe('idle');
    expect(heroAnimationSpec(MANIFEST, 'attack').name).toBe('attack');
  });

  it('reads a library body.json and limits scales to what a character has', () => {
    const fromBody = heroManifestFromBody(bodyJson());
    expect(fromBody.id).toBe('fixture-01');
    expect(fromBody.frame).toEqual({ width: 156, height: 142, anchorX: 78, baseline: 141 });
    expect(fromBody.scales).toEqual([1, 2]);
    expect(fromBody.animations.jump).toEqual({ row: 2, frames: 6, frameMs: 219, loop: false });
    expect(fromBody.animations['run-shoot']).toEqual({
      row: 5,
      frames: 8,
      frameMs: 83,
      loop: true,
    });

    const fromCharacter = heroManifestFromBody(bodyJson(), {
      name: 'short-hair',
      pipeline: 'head-edit',
      over: 'body',
      scales: { 'sheet.png': 1 },
    });
    expect(fromCharacter.id).toBe('fixture-01/head-edit/short-hair');
    expect(fromCharacter.scales).toEqual([1]);
    expect(() => heroManifestFromBody(bodyJson({ canvas: undefined }))).toThrow(/canvas/);
  });

  it('picks the sheet whose standing figure matches the game pixel density', () => {
    expect(chooseHeroSheetScale(MANIFEST, 30)).toBe(1);
    expect(chooseHeroSheetScale(MANIFEST, 50)).toBe(2);
    expect(chooseHeroSheetScale(MANIFEST, 1000)).toBe(2);
    expect(heroSheetFile(1)).toBe('sheet.png');
    expect(heroSheetFile(2, true)).toBe('sheet-front@2x.png');
  });

  it('sizes the hero like today’s: a heroic two-tile game wants 30 world px at 4 px each', () => {
    const spec = { playerHeightTiles: 2, platformerScale: 'heroic' } as Parameters<
      typeof platformer2HeroTargetPixels
    >[0];
    expect(platformer2HeroTargetPixels(spec)).toBe(120);
    expect(chooseHeroSheetScale(heroManifestFromBody(bodyJson()), 120)).toBe(1);
  });

  it('lists the layers to composite: body, head, then the near arm', () => {
    expect(heroLayerPaths(bodyJson(), 1)).toEqual(['sheet.png', 'sheet-front.png']);
    expect(heroLayerPaths(bodyJson({ front: undefined }), 2)).toEqual(['sheet@2x.png']);
    expect(
      heroLayerPaths(bodyJson(), 1, { path: 'head-edit/short-hair', json: { over: 'body' } }),
    ).toEqual(['sheet.png', 'characters/head-edit/short-hair/sheet.png', 'sheet-front.png']);
    expect(
      heroLayerPaths(bodyJson(), 2, { path: 'full-edit/pirate', json: { over: 'none' } }),
    ).toEqual(['characters/full-edit/pirate/sheet@2x.png']);
    expect(() => heroLayerPaths(bodyJson(), 1, { path: 'x/y', json: {} })).toThrow(/over/);
  });
});

describe('hero animation picker', () => {
  const state = (patch: Partial<HeroAnimationInput>): HeroAnimationInput => ({
    onGround: true,
    moving: false,
    meleeT: 0,
    shotPoseT: 0,
    charge: 0,
    ...patch,
  });

  it('shows each of the seven animations in its state', () => {
    expect(pickHeroAnimation(state({}))).toBe('idle');
    expect(pickHeroAnimation(state({ moving: true }))).toBe('run');
    expect(pickHeroAnimation(state({ onGround: false }))).toBe('jump');
    expect(pickHeroAnimation(state({ meleeT: 0.3 }))).toBe('attack');
    expect(pickHeroAnimation(state({ onGround: false, meleeT: 0.3 }))).toBe('attack');
    expect(pickHeroAnimation(state({ shotPoseT: 0.1 }))).toBe('shoot');
    expect(pickHeroAnimation(state({ charge: 0.5 }))).toBe('shoot');
    expect(pickHeroAnimation(state({ shotPoseT: 0.1, moving: true }))).toBe('run-shoot');
    expect(pickHeroAnimation(state({ shotPoseT: 0.1, onGround: false }))).toBe('jump-shoot');
  });

  it('fires running whenever it would run: kept running by keepsRunning, not after an attack', () => {
    // Slowing to a stop or through a reversal: run-shoot, like the run.
    expect(pickHeroAnimation(state({ shotPoseT: 0.1, running: true }))).toBe('run-shoot');
    expect(pickHeroAnimation(state({ charge: 0.5, running: true }))).toBe('run-shoot');
    // Stopped: the standing pose.
    expect(pickHeroAnimation(state({ shotPoseT: 0.1, running: false }))).toBe('shoot');
    // The step a ground attack ends is left as it was.
    expect(pickHeroAnimation(state({ shotPoseT: 0.1, fromAttack: true }))).toBe('shoot');
    // In the air or landing, the arc still wins.
    expect(pickHeroAnimation(state({ shotPoseT: 0.1, running: true, landing: true }))).toBe(
      'jump-shoot',
    );
  });

  it('keeps the jump (or jump-shoot) on the ground while a landing shows, but not over an attack', () => {
    expect(pickHeroAnimation(state({ landing: true }))).toBe('jump');
    expect(pickHeroAnimation(state({ landing: true, moving: true }))).toBe('jump');
    expect(pickHeroAnimation(state({ landing: true, shotPoseT: 0.1 }))).toBe('jump-shoot');
    expect(pickHeroAnimation(state({ landing: true, meleeT: 0.2 }))).toBe('attack');
  });

  it('restarts on a change, advances by the fixed step, loops or holds', () => {
    let clock: HeroClock = { animation: 'idle', elapsed: 0.5, runPhase: 0 };
    clock = advanceHeroClock(clock, 'attack', 1 / 60);
    expect(clock).toEqual({ animation: 'attack', elapsed: 0, runPhase: 0 });
    for (let i = 0; i < 6; i++) clock = advanceHeroClock(clock, 'attack', 1 / 60);
    // 6 steps = 100 ms: the second frame of a 100 ms one-shot.
    expect(heroClockFrame(clock, anim(3, 5, 100, false))).toBe(1);
    expect(heroFrameIndex(0.1, anim(0, 5, 100))).toBe(1);
    expect(heroFrameIndex(8 * 0.083, anim(1, 8, 83))).toBe(0);
    expect(heroFrameIndex(10, anim(2, 6, 150, false))).toBe(5);
  });

  it('runs by distance: each frame an equal share of the ground, in order, wrapping', () => {
    const run = anim(1, 8, 83);
    let clock = advanceHeroClock(HERO_CLOCK_START, 'run', 1 / 60, 0.5);
    // Starting to run starts the cycle; that step's ground is not counted.
    expect(clock.runPhase).toBe(0);
    const frames: number[] = [];
    // 1/48 of a cycle per step: six steps a frame.
    for (let i = 0; i < 96; i++) {
      frames.push(heroClockFrame(clock, run));
      clock = advanceHeroClock(clock, 'run', 1 / 60, 1 / 48);
    }
    const expected = Array.from({ length: 96 }, (_, i) => Math.floor(i / 6) % 8);
    expect(frames).toEqual(expected);
    // Time alone does not move it: no ground, no stride.
    const held = advanceHeroClock(clock, 'run', 1 / 60, 0);
    expect(heroClockFrame(held, run)).toBe(heroClockFrame(clock, run));
    expect(heroRunFrame(0.999_999_9, run)).toBe(0);
    expect(heroRunFrame(0.5, run)).toBe(4);
  });

  it('keeps the stride phase between run and run-shoot, and restarts it after a stop', () => {
    let clock = advanceHeroClock(HERO_CLOCK_START, 'run', 1 / 60);
    for (let i = 0; i < 3; i++) clock = advanceHeroClock(clock, 'run', 1 / 60, 0.125);
    expect(heroClockFrame(clock, anim(1, 8, 83))).toBe(3);
    clock = advanceHeroClock(clock, 'run-shoot', 1 / 60, 0.125);
    expect(heroClockFrame(clock, anim(5, 8, 83))).toBe(4);
    clock = advanceHeroClock(clock, 'run', 1 / 60, 0.125);
    expect(heroClockFrame(clock, anim(1, 8, 83))).toBe(5);
    clock = advanceHeroClock(clock, 'idle', 1 / 60);
    clock = advanceHeroClock(clock, 'run', 1 / 60, 0.125);
    expect(heroClockFrame(clock, anim(1, 8, 83))).toBe(0);
  });
});

describe('jump arc', () => {
  // Today's platformer at its defaults: gravity 860, take-off -302, a released
  // button cuts the rise to -80, falls cap at 330. Hero 30 world units tall.
  const G = 860;
  const DT = 1 / 60;
  const HEIGHT = 30;
  interface Step {
    phase: JumpPhase | null;
    vy: number;
    onGround: boolean;
  }
  /** Fixed steps the way the game moves the hero, y down, feet starting on
   * the ground at 0: `ground` steps standing, then into the air with `vy`
   * (take-off speed, or 0 for walking off a ledge), the button released after
   * `release` air steps, down to a floor at `floor`, then `after` steps
   * standing (`ground` patched in on those, e.g. running or attacking). */
  function fly(opts: {
    vy: number;
    release?: number;
    floor?: number;
    after?: number;
    ground?: (i: number) => Partial<JumpArcInput>;
    air?: Partial<JumpArcInput>;
  }) {
    const floor = opts.floor ?? 0;
    const steps: Step[] = [];
    let arc: JumpArc = JUMP_ARC_START;
    const record = (
      feetY: number,
      vy: number,
      onGround: boolean,
      patch: Partial<JumpArcInput> = {},
    ) => {
      arc = advanceJumpArc(
        arc,
        {
          ...patch,
          onGround,
          feetY,
          vy,
          standingHeight: HEIGHT,
          gravity: G,
          // A floor higher than the feet is not below them (yet).
          groundBelow: feetY <= floor ? floor - feetY : Infinity,
        },
        DT,
      );
      steps.push({ phase: arc.phase, vy, onGround });
    };
    record(0, 0, true);
    let feetY = 0;
    let vy = opts.vy;
    for (let i = 0; i < 600; i++) {
      if (opts.release !== undefined && i >= opts.release && vy < -80) vy = -80;
      vy = Math.min(330, vy + G * DT);
      feetY += vy * DT;
      if (vy > 0 && feetY >= floor) break;
      record(feetY, vy, false, opts.air);
    }
    for (let i = 0; i < (opts.after ?? 16); i++) record(floor, 0, true, opts.ground?.(i));
    return steps;
  }
  /** Phases in order with how many steps each lasted. */
  const runs = (steps: Step[]) =>
    steps.reduce<[JumpPhase | null, number][]>((out, { phase }) => {
      const last = out[out.length - 1];
      if (last && last[0] === phase) last[1]++;
      else out.push([phase, 1]);
      return out;
    }, []);

  it('maps each phase to the library pose made for it, for jump and jump-shoot alike', () => {
    const six = anim(2, 6, 156, false);
    const phases: JumpPhase[] = ['push-off', 'rise', 'top', 'fall', 'landing', 'recover'];
    expect(phases.map((phase) => jumpPhaseFrame(phase, six))).toEqual([0, 1, 2, 3, 4, 5]);
    // jump-shoot is the same six poses with the arm out: same mapping.
    const shoot = MANIFEST.animations['jump-shoot']!;
    expect(phases.map((phase) => jumpPhaseFrame(phase, shoot))).toEqual([0, 1, 2, 3, 4, 5]);
    // Fewer frames: the poses spread over what there is, in order.
    expect(phases.map((phase) => jumpPhaseFrame(phase, anim(1, 4, 100, false)))).toEqual([
      0, 1, 1, 2, 2, 3,
    ]);
    expect(phases.map((phase) => jumpPhaseFrame(phase, anim(1, 1, 100, false)))).toEqual([
      0, 0, 0, 0, 0, 0,
    ]);
  });

  it('a full jump: push-off, rise, top, fall, landing, standing up, then the ground animation', () => {
    const steps = fly({ vy: -302 });
    const order = runs(steps);
    expect(order.map(([phase]) => phase)).toEqual([
      null,
      'push-off',
      'rise',
      'top',
      'fall',
      'landing',
      'recover',
      null,
    ]);
    const count = (phase: JumpPhase) => order.find(([p]) => p === phase)![1];
    // Push-off for the first three steps; each of the in-air poses for a good
    // stretch; the landing crouch on the last step in the air and the full
    // count on the ground, then standing up: each at least three steps, so a
    // capture sampled every third step catches both whatever the alignment.
    expect(count('push-off')).toBe(3);
    expect(count('rise')).toBeGreaterThanOrEqual(8);
    expect(count('top')).toBeGreaterThanOrEqual(8);
    expect(count('fall')).toBeGreaterThanOrEqual(8);
    expect(count('landing')).toBe(1 + JUMP_LANDING_STEPS.still.landing);
    expect(count('recover')).toBe(JUMP_LANDING_STEPS.still.recover);
    expect(JUMP_LANDING_STEPS.still.landing).toBeGreaterThanOrEqual(3);
    expect(JUMP_LANDING_STEPS.still.recover).toBeGreaterThanOrEqual(3);
    const landing = steps.filter((s) => s.phase === 'landing');
    expect(landing.map((s) => s.onGround)).toEqual([
      false,
      ...Array<boolean>(JUMP_LANDING_STEPS.still.landing).fill(true),
    ]);
    // The top is the top: vertical speed within JUMP_TOP_S of zero.
    for (const step of steps.filter((s) => s.phase === 'top'))
      expect(Math.abs(step.vy / G)).toBeLessThanOrEqual(JUMP_TOP_S);
    // Going up never shows a coming-down pose, and the other way round.
    for (const step of steps.filter((s) => !s.onGround)) {
      if (step.phase === 'rise' || step.phase === 'push-off') expect(step.vy).toBeLessThan(0);
      if (step.phase === 'fall' || step.phase === 'landing') expect(step.vy).toBeGreaterThan(0);
    }
  });

  it('a jump cut short goes from the push-off to the top, then falls and lands', () => {
    const order = runs(fly({ vy: -302, release: 3 })).map(([phase]) => phase);
    expect(order).toEqual([null, 'push-off', 'top', 'fall', 'landing', 'recover', null]);
  });

  it('a fall off a ledge never pushes off or tucks at the top: it falls, then lands', () => {
    const order = runs(fly({ vy: 0, floor: 32 })).map(([phase]) => phase);
    expect(order).toEqual([null, 'fall', 'landing', 'recover', null]);
  });

  it('a long fall holds the fall pose at full speed until the step before the ground', () => {
    const steps = fly({ vy: 0, floor: 400 });
    const air = steps.filter((s) => !s.onGround);
    expect(air.length).toBeGreaterThan(70);
    expect(air.slice(0, -1).every((s) => s.phase === 'fall')).toBe(true);
    expect(air.at(-1)!.phase).toBe('landing');
    expect(air.at(-1)!.vy).toBe(330);
  });

  it('a jump onto a higher floor lands on that floor', () => {
    // Take-off from 0, floor 32 up: the landing shows just before it is reached.
    const steps = fly({ vy: -302, floor: -32 });
    expect(runs(steps).map(([phase]) => phase)).toEqual([
      null,
      'push-off',
      'rise',
      'top',
      'fall',
      'landing',
      'recover',
      null,
    ]);
  });

  it('shows no landing after a moment in the air, or when the ground is unknown until touchdown', () => {
    // Two steps off the ground (a bump): straight back to the ground animation.
    let arc: JumpArc = JUMP_ARC_START;
    const at = (onGround: boolean, vy: number) =>
      (arc = advanceJumpArc(arc, { onGround, feetY: 0, vy, standingHeight: HEIGHT }, DT));
    at(true, 0);
    at(false, 10);
    at(false, 20);
    expect(at(true, 0).phase).toBeNull();
    // No ground known below: falling shows the fall right up to touchdown,
    // then the landing on the ground.
    at(true, 0);
    for (let i = 0; i < 10; i++) expect(at(false, 100 + i).phase).toBe('fall');
    expect(at(true, 0).phase).toBe('landing');
    expect(at(true, 0).phase).toBe('recover');
    expect(at(true, 0).phase).toBeNull();
  });

  /** Steps of each phase on the ground after touchdown. */
  const onGround = (steps: Step[]) => {
    const ground = steps.filter((s) => s.onGround).slice(1);
    return {
      landing: ground.filter((s) => s.phase === 'landing').length,
      recover: ground.filter((s) => s.phase === 'recover').length,
      order: runs(ground).map(([phase]) => phase),
    };
  };

  it('scales the landing with how hard the hero lands: a hop gets a step, a full jump all of it', () => {
    // A full jump lands at about 1.6 hero heights' worth of speed.
    expect(jumpLandingImpact(286, G, HEIGHT)).toBe(1);
    // A tap of the button (rise cut after 3 steps) lands softly.
    const hop = onGround(fly({ vy: -302, release: 3 }));
    expect(hop).toEqual({ landing: 1, recover: 1, order: ['landing', 'recover', null] });
    // A ledge as high as the hero: in between.
    const ledge = onGround(fly({ vy: 0, floor: 32 }));
    expect(ledge.landing).toBeGreaterThan(1);
    expect(ledge.landing).toBeLessThan(JUMP_LANDING_STEPS.still.landing);
    expect(ledge.recover).toBeGreaterThan(1);
    // Never longer than the full landing, however far the fall.
    expect(jumpLandingSteps(jumpLandingImpact(330, G, HEIGHT), false)).toEqual(
      JUMP_LANDING_STEPS.still,
    );
  });

  it('running through a landing holds the crouch alone, never standing up, then the run', () => {
    const run = onGround(fly({ vy: -302, ground: () => ({ moving: true }) }));
    expect(run).toEqual({ landing: 6, recover: 0, order: ['landing', null] });
    expect(JUMP_LANDING_STEPS.moving).toEqual({ landing: 6, recover: 0 });
    // At least two samples of a capture taken every third step, whatever the
    // alignment.
    expect(JUMP_LANDING_STEPS.moving.landing).toBeGreaterThanOrEqual(6);
    // A short hop landed running: still scaled down, still no standing up.
    const hop = onGround(fly({ vy: -302, release: 3, ground: () => ({ moving: true }) }));
    expect(hop).toEqual({ landing: 1, recover: 0, order: ['landing', null] });
    expect(jumpLandingSteps(0, true)).toEqual({ landing: 1, recover: 0 });
  });

  it('starting or stopping part way through a landing follows the new movement', () => {
    // Starting to run in the crouch: the crouch ends at the running length
    // and the run follows, with no standing up.
    const inCrouch = onGround(fly({ vy: -302, ground: (i) => ({ moving: i >= 3 }) }));
    expect(inCrouch).toEqual({ landing: 6, recover: 0, order: ['landing', null] });
    // Starting to run while standing up: standing up ends at once.
    const standing = onGround(fly({ vy: -302, ground: (i) => ({ moving: i >= 7 }) }));
    expect(standing).toEqual({ landing: 6, recover: 1, order: ['landing', 'recover', null] });
    // Stopping in a running landing's crouch: it becomes a standing landing,
    // the crouch to its standing length, then standing up.
    const stops = onGround(fly({ vy: -302, ground: (i) => ({ moving: i < 3 }) }));
    expect(stops).toEqual({
      ...JUMP_LANDING_STEPS.still,
      order: ['landing', 'recover', null],
    });
  });

  it('an attack, a new shot or a charge cuts the landing at once; a shot already out does not', () => {
    const cutAt = (patch: (i: number) => Partial<JumpArcInput>) =>
      onGround(fly({ vy: -302, ground: patch })).order;
    expect(cutAt((i) => ({ meleeT: i >= 2 ? 0.48 : 0 }))).toEqual(['landing', null]);
    expect(cutAt((i) => ({ shotPoseT: i >= 2 ? 0.18 : 0 }))).toEqual(['landing', null]);
    expect(cutAt((i) => ({ charge: i >= 2 ? 0.1 : 0 }))).toEqual(['landing', null]);
    // A shot fired in the air winding down through the landing (jump-shoot):
    // the landing plays out in full.
    const steps = fly({
      vy: -302,
      air: { shotPoseT: 0.16 },
      ground: (i) => ({ shotPoseT: Math.max(0, 0.15 - i / 60) }),
    });
    expect(onGround(steps)).toEqual({
      ...JUMP_LANDING_STEPS.still,
      order: ['landing', 'recover', null],
    });
  });
});

describe('run cycle ground', () => {
  /** A run row of 8 cells, 40x50, baseline row 49: one 6 px foot per frame.
   * Frames 1, 2, 5 and 6 are planted and the foot moves back 10 px between
   * them; the others are in flight, 6 px up. */
  function runRow(feetX: number[], lifted: number[]) {
    const width = 8 * 40;
    const height = 50;
    const data = new Uint8ClampedArray(width * height * 4);
    feetX.forEach((footX, f) => {
      const low = 49 - (lifted.includes(f) ? 6 : 0);
      for (let y = low - 4; y <= low; y++)
        for (let x = footX; x < footX + 6; x++) data[(y * width + f * 40 + x) * 4 + 3] = 255;
    });
    return { width, height, data };
  }

  it('is eight times the backward move of a planted foot between frames', () => {
    const pixels = runRow([30, 25, 15, 8, 30, 25, 15, 8], [0, 3, 4, 7]);
    expect(runCycleFromPixels(pixels, MANIFEST, 1)).toBe(80);
  });

  it('reads a 2x sheet in scale-1 pixels and gives up with no planted pairs', () => {
    const one = runRow([30, 25, 15, 8, 30, 25, 15, 8], [0, 3, 4, 7]);
    const two = {
      width: one.width * 2,
      height: one.height * 2,
      data: new Uint8ClampedArray(one.data.length * 4),
    };
    for (let y = 0; y < two.height; y++)
      for (let x = 0; x < two.width; x++)
        two.data[(y * two.width + x) * 4 + 3] =
          one.data[((y >> 1) * one.width + (x >> 1)) * 4 + 3]!;
    expect(runCycleFromPixels(two, MANIFEST, 2)).toBe(80);
    const allFlight = runRow([30, 25, 15, 8, 30, 25, 15, 8], [0, 1, 2, 3, 4, 5, 6, 7]);
    expect(runCycleFromPixels(allFlight, MANIFEST, 1)).toBeNull();
  });

  it('falls back to the manifest, then a measurement, then the body height', () => {
    expect(heroRunCycle({ ...MANIFEST, runCycle: 70 }, 90)).toBe(70);
    expect(heroRunCycle(MANIFEST, 90)).toBe(90);
    expect(heroRunCycle(MANIFEST, null)).toBe(DEFAULT_RUN_CYCLE_HEIGHTS * 30);
  });
});

describe('sheet hero renderer', () => {
  const DT = 1 / 60;
  function recordingContext() {
    const calls: { name: string; args: unknown[] }[] = [];
    const record =
      (name: string) =>
      (...args: unknown[]) =>
        void calls.push({ name, args });
    const ctx = {
      drawImage: record('drawImage'),
      save: record('save'),
      restore: record('restore'),
      translate: record('translate'),
      scale: record('scale'),
      getImageData: record('getImageData'),
    } as unknown as CanvasRenderingContext2D;
    return { ctx, calls };
  }
  const hero = (patch: Partial<PlatformerHeroState>): PlatformerHeroState =>
    heroState({ feetX: 106, feetY: 194, ...patch });
  const sheet = { width: 320, height: 350 } as unknown as CanvasImageSource;

  it('draws one sheet cell with its anchor on the feet', () => {
    const renderer = createSheetHeroRenderer({ manifest: MANIFEST, sheet, scale: 1 });
    const { ctx, calls } = recordingContext();
    // Default cycle: 2.25 x 30 sheet px = 67.5 canvas px = 16.875 world; a
    // frame per 2.109 world, so 1.5 world a step shows frame 1 after two.
    for (let i = 0; i < 3; i++) renderer.step(hero({ moving: true, vx: 90 }), 1 / 60);
    expect(renderer.runCycle).toBe(67.5);
    expect(renderer.current).toEqual({ animation: 'run', frame: 1 });
    renderer.draw(ctx, hero({ moving: true }), 6, 4);
    expect(calls.map((c) => c.name)).toEqual(['drawImage']);
    const [, sx, sy, sw, sh, dx, dy, dw, dh] = calls[0]!.args as number[];
    expect([sx, sy, sw, sh]).toEqual([40, 50, 40, 50]);
    expect([dw, dh]).toEqual([10, 12.5]);
    // Anchor column on the feet, bottom of the baseline row on the ground.
    expect(dx! + 20 / 4).toBe(100);
    expect(dy! + 50 / 4).toBe(190);
  });

  it('advances the run with the ground covered at the drawn size, either way, and stops with the hero', () => {
    const steps = (scale: number, vx: number, n: number) => {
      const manifest = { ...MANIFEST, runCycle: 80 };
      const renderer = createSheetHeroRenderer({ manifest, sheet, scale });
      const frames: number[] = [];
      for (let i = 0; i < n; i++) {
        renderer.step(hero({ moving: true, vx }), 1 / 60);
        frames.push(renderer.current.frame);
      }
      return { renderer, frames };
    };
    // 80 sheet px at scale 1 and 4 px per world: 20 world a cycle, 2.5 a frame.
    // At 75 world/s (1.25 a step) every frame shows for exactly two steps.
    const { renderer, frames } = steps(1, 75, 33);
    // (The first step starts the run, so its ground is not counted.)
    expect(frames).toEqual(Array.from({ length: 33 }, (_, i) => Math.floor(i / 2) % 8));
    // Running left covers ground just the same.
    expect(steps(1, -75, 33).frames).toEqual(frames);
    // At scale 2 the figure is twice as big, so each frame needs twice the ground.
    expect(steps(2, 75, 9).frames).toEqual([0, 0, 0, 0, 1, 1, 1, 1, 2]);
    // Slowing down slows the legs; standing still with the run held stops them.
    const frame = renderer.current.frame;
    for (let i = 0; i < 10; i++) renderer.step(hero({ moving: true, vx: 0 }), 1 / 60);
    expect(renderer.current).toEqual({ animation: 'run', frame });
    renderer.step(hero({ moving: false, vx: 0 }), 1 / 60);
    expect(renderer.current).toEqual({ animation: 'idle', frame: 0 });
  });

  it('keeps the run through a reversal and a stop, and idles only once stopped with nothing held', () => {
    const manifest = { ...MANIFEST, runCycle: 80 };
    const renderer = createSheetHeroRenderer({ manifest, sheet, scale: 1 });
    const shown: { animation: string; frame: number }[] = [];
    // The game's speeds from the turns capture: run right, reverse with
    // left held (today's `moving` drops below 8 world/s for one step), run.
    const right = (vx: number) => hero({ heldDirection: 1, moving: true, vx });
    for (let i = 0; i < 20; i++) renderer.step(right(90.64), DT);
    const before = renderer.current.frame;
    for (const vx of [62.14, 33.64, 5.14, -23.36, -46.32, -69.28, -90.64, -90.64]) {
      renderer.step(hero({ heldDirection: -1, facing: -1, moving: Math.abs(vx) > 8, vx }), DT);
      shown.push(renderer.current);
    }
    expect(shown.every((s) => s.animation === 'run')).toBe(true);
    // The stride goes on from where it was, forwards, by the ground covered.
    const frames = [before, ...shown.map((s) => s.frame)];
    for (let i = 1; i < frames.length; i++)
      expect((frames[i]! - frames[i - 1]! + 8) % 8).toBeLessThanOrEqual(1);

    // A reversal passing exactly through zero speed keeps the run that step.
    renderer.step(hero({ heldDirection: 1, moving: false, vx: 0 }), DT);
    expect(renderer.current.animation).toBe('run');
    renderer.step(right(22.96), DT);
    expect(renderer.current.animation).toBe('run');

    // Release: the run coasts, slowing with the ground, until speed is 0.
    for (let i = 0; i < 10; i++) renderer.step(right(90.64), DT);
    const stop: { animation: string; frame: number }[] = [];
    for (const vx of [62.14, 33.64, 5.14, 0, 0, 0, 0, 0, 0]) {
      renderer.step(hero({ heldDirection: 0, vx }), DT);
      stop.push(renderer.current);
    }
    expect(stop.map((s) => s.animation)).toEqual([
      'run',
      'run',
      'run',
      'idle',
      'idle',
      'idle',
      'idle',
      'idle',
      'idle',
    ]);
  });

  it('fires in step with the run while slowing and reversing, and stands to shoot only once stopped', () => {
    const manifest = { ...MANIFEST, runCycle: 80 };
    const renderer = createSheetHeroRenderer({ manifest, sheet, scale: 1 });
    const right = (vx: number) => hero({ heldDirection: 1, moving: true, vx });
    const phaseSteps = (shown: { frame: number }[], before: number) => {
      const frames = [before, ...shown.map((s) => s.frame)];
      for (let i = 1; i < frames.length; i++)
        expect((frames[i]! - frames[i - 1]! + 8) % 8).toBeLessThanOrEqual(1);
    };

    // Release and fire while coasting from a run: run-shoot from the run's
    // stride until the speed is 0, then the standing pose.
    for (let i = 0; i < 20; i++) renderer.step(right(90.64), DT);
    let before = renderer.current.frame;
    const coast: { animation: string; frame: number }[] = [];
    for (const vx of [62.14, 33.64, 5.14, 0, 0]) {
      renderer.step(hero({ heldDirection: 0, vx, shotPoseT: 0.18 }), DT);
      coast.push(renderer.current);
    }
    expect(coast.map((s) => s.animation)).toEqual([
      'run-shoot',
      'run-shoot',
      'run-shoot',
      'shoot',
      'shoot',
    ]);
    phaseSteps(coast.slice(0, 3), before);

    // A run-shoot already under way coasts the same.
    for (let i = 0; i < 20; i++) renderer.step({ ...right(90.64), shotPoseT: 0.18 }, DT);
    expect(renderer.current.animation).toBe('run-shoot');
    renderer.step(hero({ heldDirection: 0, vx: 62.14, shotPoseT: 0.16 }), DT);
    expect(renderer.current.animation).toBe('run-shoot');

    // Fire through a reversal: run-shoot every step, never shoot or idle,
    // the stride going on by the ground covered.
    for (let i = 0; i < 20; i++) renderer.step(right(90.64), DT);
    before = renderer.current.frame;
    const turn: { animation: string; frame: number }[] = [];
    for (const vx of [62.14, 33.64, 5.14, 0, -23.36, -46.32, -69.28, -90.64]) {
      const fired = { heldDirection: -1, facing: -1, moving: Math.abs(vx) > 8, vx };
      renderer.step(hero({ ...fired, shotPoseT: 0.18 }), DT);
      turn.push(renderer.current);
    }
    expect(turn.every((s) => s.animation === 'run-shoot')).toBe(true);
    phaseSteps(turn, before);
    expect(keepsRunning('run-shoot', 5.14, { onGround: true, vx: 0, heldDirection: -1 })).toBe(
      true,
    );
    expect(keepsRunning('run-shoot', 30, { onGround: true, vx: 20, heldDirection: 0 })).toBe(true);

    // Standing still and firing stays in the standing pose, with or without a
    // direction held against a wall.
    const still = createSheetHeroRenderer({ manifest, sheet, scale: 1 });
    for (let i = 0; i < 10; i++) {
      still.step(hero({ heldDirection: i < 5 ? 0 : 1, shotPoseT: 0.18 }), DT);
      expect(still.current.animation).toBe('shoot');
    }
  });

  it('does not run in place against a wall, from standing, or when carried at a steady speed', () => {
    const renderer = createSheetHeroRenderer({ manifest: MANIFEST, sheet, scale: 1 });
    for (let i = 0; i < 10; i++) {
      renderer.step(hero({ heldDirection: 0 }), DT);
      expect(renderer.current).toEqual({ animation: 'idle', frame: 0 });
    }
    // Running into a wall: one step of run at zero speed, then idle.
    for (let i = 0; i < 10; i++)
      renderer.step(hero({ heldDirection: 1, moving: true, vx: 90 }), DT);
    renderer.step(hero({ heldDirection: 1, vx: 0 }), DT);
    expect(renderer.current.animation).toBe('run');
    for (let i = 0; i < 30; i++) {
      renderer.step(hero({ heldDirection: 1, vx: 0 }), DT);
      expect(renderer.current).toEqual({ animation: 'idle', frame: 0 });
    }
    // Held from standing against the wall: idle throughout.
    expect(keepsRunning('idle', 0, { onGround: true, vx: 0, heldDirection: 1 })).toBe(false);
    // Nothing held: a run coasts only while it slows; nothing starts a run.
    expect(keepsRunning('run', 30, { onGround: true, vx: 30, heldDirection: 0 })).toBe(false);
    expect(keepsRunning('run', 30, { onGround: true, vx: 20, heldDirection: 0 })).toBe(true);
    expect(keepsRunning('jump', 30, { onGround: true, vx: -20 })).toBe(true);
    expect(keepsRunning('idle', 30, { onGround: true, vx: 20, heldDirection: 0 })).toBe(false);
    expect(keepsRunning('shoot', 30, { onGround: true, vx: 20, heldDirection: 0 })).toBe(false);
    expect(keepsRunning('run', 30, { onGround: false, vx: 20, heldDirection: 1 })).toBe(false);
  });

  it('mirrors about the feet when facing left and never reads pixels', () => {
    const renderer = createSheetHeroRenderer({ manifest: MANIFEST, sheet, scale: 2 });
    const { ctx, calls } = recordingContext();
    renderer.step(hero({ facing: -1 }), 1 / 60);
    renderer.draw(ctx, hero({ facing: -1 }), 0, 0);
    expect(calls.map((c) => c.name)).toEqual([
      'save',
      'translate',
      'scale',
      'drawImage',
      'restore',
    ]);
    expect(calls[1]!.args).toEqual([212, 0]);
    expect(calls[2]!.args).toEqual([-1, 1]);
    const [, sx, sy, sw, sh] = calls[3]!.args as number[];
    expect([sx, sy, sw, sh]).toEqual([0, 0, 80, 100]);
  });

  it('plays jump and jump-shoot from the arc, feet on the feet in every frame, then lands', () => {
    /** One jump through the renderer, firing or not, at today's defaults. */
    function jump(firing: boolean) {
      const renderer = createSheetHeroRenderer({ manifest: MANIFEST, sheet, scale: 1 });
      const shot = { shotPoseT: firing ? 0.2 : 0 };
      const shown: { animation: string; frame: number; dy: number }[] = [];
      const step = (patch: Partial<PlatformerHeroState>) => {
        const state = hero({ gravity: 860, ...shot, ...patch });
        renderer.step(state, 1 / 60);
        const { ctx, calls } = recordingContext();
        renderer.draw(ctx, state, 0, 0);
        const dy = (calls[0]!.args as number[])[6]!;
        // Every frame, the bottom of the baseline row sits on the feet: no
        // per-frame lift, so nothing pops up or down against the hero (the
        // feet snap to a canvas pixel, 4 to a world unit here).
        expect(dy + 50 / 4).toBeCloseTo(Math.round(state.feetY * 4) / 4, 9);
        shown.push({ ...renderer.current, dy });
      };
      step({});
      let feetY = 194;
      let vy = -302;
      for (;;) {
        vy += 860 / 60;
        feetY += vy / 60;
        if (vy > 0 && feetY >= 194) break;
        step({ onGround: false, vy, feetY, groundBelow: 194 - feetY });
      }
      const { landing, recover } = JUMP_LANDING_STEPS.still;
      for (let i = 0; i < landing + recover + 1; i++) step({});
      return shown;
    }
    const plain = jump(false);
    const firing = jump(true);
    const frames = (list: typeof plain) =>
      list.map((s) => s.frame).filter((f, i, all) => i === 0 || all[i - 1] !== f);
    // Every pose once, in the library's order, then back on the ground.
    expect(frames(plain.slice(1, -1))).toEqual([0, 1, 2, 3, 4, 5]);
    expect(plain.at(-1)).toMatchObject({ animation: 'idle', frame: 0 });
    // Firing shows jump-shoot at exactly the same point of the arc.
    expect(firing.slice(1, -1).every((s) => s.animation === 'jump-shoot')).toBe(true);
    expect(firing.map((s) => s.frame)).toEqual(plain.map((s) => s.frame));
    expect(firing.at(-1)).toMatchObject({ animation: 'shoot', frame: 0 });
  });

  it('runs on from a landing crouch at the contact pose, and a shot in the landing shows run-shoot at once', () => {
    const renderer = createSheetHeroRenderer({
      manifest: { ...MANIFEST, runCycle: 80 },
      sheet,
      scale: 1,
    });
    const air = (feetY: number, vy: number) =>
      renderer.step(
        hero({ onGround: false, vy, feetY, vx: 90, gravity: 860, groundBelow: 194 - feetY }),
        1 / 60,
      );
    renderer.step(hero({}), 1 / 60);
    for (let i = 0; i < 8; i++) air(194 - 30 + i * 3, 280);
    const run = (patch: Partial<PlatformerHeroState> = {}) => {
      renderer.step(hero({ moving: true, vx: 90, gravity: 860, ...patch }), 1 / 60);
      return renderer.current;
    };
    const shown = Array.from({ length: 7 }, () => run());
    // The crouch alone (no standing up), then the run's contact pose, frame 1.
    expect(RUN_FROM_LANDING_PHASE).toBe(0.125);
    expect(shown.map((s) => s.frame)).toEqual([4, 4, 4, 4, 4, 4, 1]);
    expect(shown.map((s) => s.animation)).toEqual([...Array<string>(6).fill('jump'), 'run']);
    // Land again and fire during the landing: run-shoot straight away, on
    // the same phase as the run.
    for (let i = 0; i < 8; i++) air(194 - 30 + i * 3, 280);
    expect(run().animation).toBe('jump');
    expect(run({ shotPoseT: 0.18 })).toEqual({ animation: 'run-shoot', frame: 1 });
    expect(run({ shotPoseT: 0.16 }).animation).toBe('run-shoot');
  });

  it('jump-shoot lands running like jump: the crouch alone, then run-shoot at the contact pose', () => {
    const renderer = createSheetHeroRenderer({
      manifest: { ...MANIFEST, runCycle: 80 },
      sheet,
      scale: 1,
    });
    // A shot fired in the air winds down through the landing.
    let shotPoseT = 0.3;
    const step = (patch: Partial<PlatformerHeroState>) => {
      shotPoseT -= 1 / 60;
      renderer.step(hero({ vx: 90, gravity: 860, shotPoseT, ...patch }), 1 / 60);
      return renderer.current;
    };
    step({});
    for (let i = 0; i < 8; i++)
      step({ onGround: false, vy: 280, feetY: 164 + i * 3, groundBelow: 30 - i * 3 });
    const shown = Array.from({ length: 7 }, () => step({ moving: true }));
    expect(shown.map((s) => s.frame)).toEqual([4, 4, 4, 4, 4, 4, 1]);
    expect(shown.map((s) => s.animation)).toEqual([
      ...Array<string>(6).fill('jump-shoot'),
      'run-shoot',
    ]);
  });

  it('draws nothing until a pending sheet arrives', async () => {
    let arrive!: (image: CanvasImageSource) => void;
    const renderer = createSheetHeroRenderer({
      manifest: MANIFEST,
      sheet: new Promise<CanvasImageSource>((done) => (arrive = done)),
      scale: 1,
    });
    const { ctx, calls } = recordingContext();
    renderer.draw(ctx, hero({}), 0, 0);
    expect(calls).toEqual([]);
    arrive(sheet);
    await Promise.resolve();
    await Promise.resolve();
    renderer.draw(ctx, hero({}), 0, 0);
    expect(calls.map((c) => c.name)).toEqual(['drawImage']);
  });
});

describe('platformer2 is never offered', () => {
  it('stays out of ARCHETYPE_IDS and the archetypes registry the menus read', () => {
    expect(ARCHETYPE_IDS as readonly string[]).not.toContain('platformer2');
    expect(Object.keys(archetypes)).not.toContain('platformer2');
    expect(DEV_ARCHETYPE_IDS).toContain('platformer2');
    expect(runtimeArchetypes.platformer2.id).toBe('platformer2');
    expect(runtimeArchetypes.platformer).toBe(archetypes.platformer);
  });

  it('is a platformer spec with a different archetype id', () => {
    const spec = { archetype: 'platformer', seed: 3 } as unknown as Parameters<
      typeof toPlatformer2Spec
    >[0];
    expect(toPlatformer2Spec(spec)).toEqual({ archetype: 'platformer2', seed: 3 });
  });
});
