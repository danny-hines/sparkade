// platformer2 shots leave from the fist of the frame drawn on the step they
// are fired: the fist points travel from body.json (`tip`) into the hero
// manifest (`fist`), the sheet renderer turns them into a world point
// (`muzzle`), and the shared game asks for it through the hero seam. Without
// a hero renderer, or without a point, the game's own muzzle is unchanged.
import { describe, expect, it, vi } from 'vitest';
import { DISPLAY_SCALE } from '@sparkade/shared';
import type { GameInstance, InputSnapshot } from '@sparkade/engine';
import type { LogicalButton } from '@sparkade/shared';
import { platformerStyleExample } from '../src/platformer/examples';
import {
  createPlatformerGame,
  type PlatformerHeroRenderer,
  type PlatformerHeroState,
} from '../src/platformer/game';
import { BUILTIN_HERO_MANIFEST } from '../src/platformer2/builtin-hero.generated';
import {
  heroManifestFromBody,
  parseHeroManifest,
  type HeroManifest,
} from '../src/platformer2/manifest';
import { createSheetHeroRenderer } from '../src/platformer2/renderer';
import { goldenPlatformerSpec, heroState, input, stubEngine } from './platformer2-fixtures';

vi.mock('@sparkade/engine', async (original) => ({
  ...(await original<typeof import('@sparkade/engine')>()),
  createSilhouetteAura: () => ({ rings: [] }),
  makeBackdrop: () => ({}),
}));

const DT = 1 / 60;

// ------------------------------------------------------------- manifest

const FRAME = { width: 40, height: 50, anchorX: 14, baseline: 44 };
const tip = (x: number, y: number) => ({ column: 0, tip: { x, y, extra: 'ignored' } });
const noTip = { column: 0, tip: null };

const BODY = {
  id: 'fisty',
  canvas: FRAME,
  standingHeight: 30,
  scales: { 'sheet.png': 1, 'sheet@2x.png': 2 },
  animations: {
    idle: { row: 0, frames: [noTip], frameMs: 1000, loop: true },
    run: { row: 1, frames: [noTip, noTip], frameMs: 100, loop: true },
    jump: { row: 2, frames: [noTip, noTip, noTip], frameMs: 100, loop: false },
    shoot: { row: 3, frames: [tip(36, 20)], frameMs: 1000, loop: true },
    'run-shoot': { row: 4, frames: [tip(30, 22), tip(32, 24)], frameMs: 100, loop: true },
    'jump-shoot': {
      row: 5,
      frames: [tip(33, 18), noTip, tip(35, 30)],
      frameMs: 100,
      loop: false,
    },
  },
};

describe('fist points in the hero manifest', () => {
  it('carries each frame tip from body.json as fist, null where a frame has none', () => {
    const manifest = heroManifestFromBody(BODY);
    expect(manifest.animations.shoot!.fist).toEqual([{ x: 36, y: 20 }]);
    expect(manifest.animations['run-shoot']!.fist).toEqual([
      { x: 30, y: 22 },
      { x: 32, y: 24 },
    ]);
    expect(manifest.animations['jump-shoot']!.fist).toEqual([
      { x: 33, y: 18 },
      null,
      { x: 35, y: 30 },
    ]);
  });

  it('leaves fist out of animations with no tip on any frame', () => {
    const manifest = heroManifestFromBody(BODY);
    expect(manifest.animations.idle).not.toHaveProperty('fist');
    expect(manifest.animations.run).not.toHaveProperty('fist');
    const allNull = parseHeroManifest({
      ...manifest,
      animations: { ...manifest.animations, idle: { ...manifest.animations.idle, fist: [null] } },
    });
    expect(allNull.animations.idle).not.toHaveProperty('fist');
  });

  it('rejects fist data that does not fit the animation or the frame', () => {
    const base = heroManifestFromBody(BODY);
    const withShootFist = (fist: unknown) =>
      parseHeroManifest({
        ...base,
        animations: { ...base.animations, shoot: { ...base.animations.shoot, fist } },
      });
    expect(() => withShootFist({ x: 1, y: 1 })).toThrow('animations.shoot.fist must be an array');
    expect(() => withShootFist([{ x: 1, y: 1 }, null])).toThrow('one entry per frame (1)');
    expect(() => withShootFist(['up'])).toThrow('fist[0] must be a point or null');
    expect(() => withShootFist([{ x: 41, y: 1 }])).toThrow('fist[0].x is outside the frame');
    expect(() => withShootFist([{ x: 1, y: -1 }])).toThrow('fist[0].y is outside the frame');
    expect(() => withShootFist([{ x: 1, y: NaN }])).toThrow('fist[0].y is outside the frame');
    expect(withShootFist([{ x: 40, y: 50 }]).animations.shoot!.fist).toEqual([{ x: 40, y: 50 }]);
  });

  it('gives the built-in hero a fist on every frame of its three shooting animations', () => {
    for (const name of ['shoot', 'run-shoot', 'jump-shoot'] as const) {
      const spec = BUILTIN_HERO_MANIFEST.animations[name]!;
      expect(spec.fist).toHaveLength(spec.frames);
      expect(spec.fist!.every(Boolean)).toBe(true);
    }
    // And the built-in manifest passes its own checks.
    expect(parseHeroManifest(BUILTIN_HERO_MANIFEST)).toEqual(BUILTIN_HERO_MANIFEST);
  });
});

// ------------------------------------------------------------- renderer

const MANIFEST: HeroManifest = { ...heroManifestFromBody(BODY), runCycle: 80 };
const SHEET = { width: 2 * 40 * 2, height: 6 * 50 * 2 } as unknown as CanvasImageSource;
const FEET = { x: 100, y: 200 };

const state = (patch: Partial<PlatformerHeroState> = {}): PlatformerHeroState =>
  heroState({ feetX: FEET.x, feetY: FEET.y, pixelsPerWorld: 2, ...patch });

/** Where a sheet point lands in the world when the cell is drawn with its
 * anchor on the feet and its baseline on the ground (see renderer.ts). */
const world = (
  point: { x: number; y: number },
  scale: number,
  ppw: number,
  facing = 1,
): { x: number; y: number } => ({
  x: FEET.x + (facing * (point.x - FRAME.anchorX) * scale) / ppw,
  y: FEET.y - ((FRAME.baseline + 1 - point.y) * scale) / ppw,
});

describe('the sheet renderer muzzle', () => {
  it('puts the standing fist on the drawn cell, at the drawn scale, mirrored facing left', () => {
    for (const scale of [1, 2])
      for (const ppw of [1, 2, 3])
        for (const facing of [1, -1]) {
          const r = createSheetHeroRenderer({ manifest: MANIFEST, sheet: SHEET, scale });
          const fired = state({ shotPoseT: 0.18, facing, pixelsPerWorld: ppw });
          const point = r.muzzle(fired, DT)!;
          const expected = world({ x: 36, y: 20 }, scale, ppw, facing);
          expect(point.x).toBeCloseTo(expected.x, 9);
          expect(point.y).toBeCloseTo(expected.y, 9);
        }
  });

  it('uses the frame the next step shows, and leaves the renderer as it was', () => {
    const r = createSheetHeroRenderer({ manifest: MANIFEST, sheet: SHEET, scale: 1 });
    // Idle is on screen; the shot starts the shoot pose this very step.
    expect(r.current).toEqual({ animation: 'idle', frame: 0 });
    const fired = state({ shotPoseT: 0.18 });
    const point = r.muzzle(fired, DT);
    expect(r.current).toEqual({ animation: 'idle', frame: 0 });
    expect(point).toEqual(world({ x: 36, y: 20 }, 1, 2));
    r.step(fired, DT);
    expect(r.current).toEqual({ animation: 'shoot', frame: 0 });
  });

  it('follows the run-shoot stride the next step lands on', () => {
    const r = createSheetHeroRenderer({ manifest: MANIFEST, sheet: SHEET, scale: 1 });
    // runCycle 80 sheet px at ppw 2 is 40 world units: 1200 units/s covers a
    // half cycle (one of two frames) in 1/60 s. The run starts at phase 0.
    const running = state({ moving: true, vx: 1200 });
    r.step(running, DT);
    r.step(running, DT);
    expect(r.current).toEqual({ animation: 'run', frame: 1 });
    const fired = { ...running, shotPoseT: 0.18 };
    const point = r.muzzle(fired, DT);
    r.step(fired, DT);
    const { frame } = r.current;
    expect(r.current.animation).toBe('run-shoot');
    expect(frame).toBe(0);
    expect(point).toEqual(world(MANIFEST.animations['run-shoot']!.fist![frame]!, 1, 2));
  });

  it('uses the run-shoot frame drawn while slowing and reversing, and the shoot fist once stopped', () => {
    const r = createSheetHeroRenderer({ manifest: MANIFEST, sheet: SHEET, scale: 1 });
    // 40 world units a cycle, 20 a frame: 300 units/s is a quarter frame a step.
    const run = (vx: number) => state({ heldDirection: 1, moving: true, vx });
    for (let i = 0; i < 7; i++) r.step(run(300), DT);
    const check = (fired: PlatformerHeroState, animation: string) => {
      const point = r.muzzle(fired, DT);
      r.step(fired, DT);
      const { frame } = r.current;
      expect(r.current.animation).toBe(animation);
      const fist = MANIFEST.animations[animation as 'shoot' | 'run-shoot']!.fist![frame]!;
      expect(point).toEqual(world(fist, 1, 2, fired.facing));
      return frame;
    };
    // Coasting with nothing held, below today's crawl: run-shoot, both frames.
    const coastFrames = [270, 240, 210, 180, 150, 120, 90, 60, 30, 5].map((vx) =>
      check(state({ heldDirection: 0, vx, shotPoseT: 0.18 }), 'run-shoot'),
    );
    expect(new Set(coastFrames)).toEqual(new Set([0, 1]));
    // Stopped: the standing pose's fist.
    check(state({ heldDirection: 0, vx: 0, shotPoseT: 0.16 }), 'shoot');
    // A reversal, fired through: run-shoot every step, mirrored facing left.
    for (let i = 0; i < 7; i++) r.step(run(300), DT);
    for (const vx of [200, 100, 0, -100, -200])
      check(
        state({ heldDirection: -1, facing: -1, moving: false, vx, shotPoseT: 0.18 }),
        'run-shoot',
      );
  });

  it('follows the jump-shoot arc, and has no point for a frame without a fist', () => {
    const r = createSheetHeroRenderer({ manifest: MANIFEST, sheet: SHEET, scale: 1 });
    r.step(state(), DT);
    // Leaving the ground, going up: the push-off pose (frame 0).
    const up = state({ onGround: false, vy: -300, feetY: FEET.y - 1, shotPoseT: 0.18 });
    const pushOff = r.muzzle(up, DT);
    r.step(up, DT);
    expect(r.current).toEqual({ animation: 'jump-shoot', frame: 0 });
    expect(pushOff).toEqual({ ...world({ x: 33, y: 18 }, 1, 2), y: FEET.y - 1 - (45 - 18) / 2 });
    // At the top of the arc: of three frames, the top pose is frame 1, which
    // has no fist here.
    const top = state({ onGround: false, vy: 0, feetY: FEET.y - 40, shotPoseT: 0.18 });
    expect(r.muzzle(top, DT)).toBeNull();
    r.step(top, DT);
    expect(r.current).toEqual({ animation: 'jump-shoot', frame: 1 });
  });

  it('has no point when the animation shown has no fist points (idle, or a fallback)', () => {
    const r = createSheetHeroRenderer({ manifest: MANIFEST, sheet: SHEET, scale: 1 });
    expect(r.muzzle(state(), DT)).toBeNull();
    const { shoot: _shoot, ...withoutShoot } = MANIFEST.animations;
    const plain = createSheetHeroRenderer({
      manifest: { ...MANIFEST, animations: withoutShoot },
      sheet: SHEET,
      scale: 1,
    });
    // Shooting without a shoot animation plays idle, which has no fist.
    expect(plain.muzzle(state({ shotPoseT: 0.18 }), DT)).toBeNull();
  });
});

// ------------------------------------------------------------- the game

interface Shot {
  active: boolean;
  friendly: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  damage: number;
}
interface Harness extends GameInstance {
  px: number;
  py: number;
  playerW: number;
  playerH: number;
  facing: number;
  throwCooldown: number;
  projs: Shot[];
  updatePlayer(dt: number, input: InputSnapshot): void;
  enterBoss(withCard: boolean): void;
  spawnPlayer(x: number, y: number): void;
  boss: unknown;
  ents: unknown[];
}

function harness(hero?: PlatformerHeroRenderer): Harness {
  const spec = platformerStyleExample(goldenPlatformerSpec(), 'runAndGun');
  const game = createPlatformerGame(stubEngine(spec), spec, hero ? { hero } : {}) as Harness;
  game.start();
  // An empty arena: nothing to hit, nothing to collect.
  game.enterBoss(false);
  game.boss = null;
  game.ents = [];
  game.spawnPlayer(5, 14);
  for (let i = 0; i < 30; i++) game.updatePlayer(DT, input());
  return game;
}

/** Fire one shot (Y) facing `dir` and return it with the feet it left from. */
function fire(game: Harness, dir: 1 | -1) {
  game.facing = dir;
  game.updatePlayer(DT, input(dir > 0 ? ['Y'] : ['Y', 'LEFT']));
  const shot = game.projs.find((p) => p.active && p.friendly);
  return { shot, feet: { x: game.px + game.playerW / 2, y: game.py + game.playerH } };
}

const recorder = (point: (s: PlatformerHeroState) => { x: number; y: number } | null) => {
  const calls: PlatformerHeroState[] = [];
  const hero: PlatformerHeroRenderer = {
    step: () => undefined,
    draw: () => undefined,
    muzzle: (s, dt) => {
      expect(dt).toBe(DT);
      calls.push(s);
      return point(s);
    },
  };
  return { hero, calls };
};

describe('the game spawns shots at the hero renderer muzzle', () => {
  it('spawns at the muzzle point, with the shot pose and facing it will draw', () => {
    for (const dir of [1, -1] as const) {
      const { hero, calls } = recorder((s) => ({ x: s.feetX + 9 * s.facing, y: s.feetY - 20 }));
      const game = harness(hero);
      const { shot, feet } = fire(game, dir);
      expect(calls).toHaveLength(1);
      expect(calls[0]).toMatchObject({ shotPoseT: 0.18, facing: dir });
      expect(shot!.x - feet.x).toBeCloseTo(9 * dir, 9);
      expect(shot!.y).toBeCloseTo(calls[0]!.feetY - 20, 9);
      // Only the start moves: direction, speed and damage are today's.
      expect(shot).toMatchObject({ vx: dir * 280, vy: 0, damage: 1 });
    }
  });

  it("uses exactly today's point without a hero, without a muzzle, or without a fist", () => {
    for (const dir of [1, -1] as const) {
      const today = fire(harness(), dir).shot!;
      const noMethod = fire(harness({ step: () => undefined, draw: () => undefined }), dir).shot!;
      const noPoint = fire(harness(recorder(() => null).hero), dir).shot!;
      for (const shot of [noMethod, noPoint]) {
        expect(shot.x).toBe(today.x);
        expect(shot.y).toBe(today.y);
        expect(shot.vx).toBe(today.vx);
      }
    }
  });

  it("keeps today's point when the line to the fist runs into a wall", () => {
    const today = fire(harness(), 1).shot!;
    // A point down inside the ground tiles under the feet.
    const buried = recorder((s) => ({ x: s.feetX, y: s.feetY + 24 }));
    const shot = fire(harness(buried.hero), 1).shot!;
    expect(buried.calls).toHaveLength(1);
    expect(shot.x).toBe(today.x);
    expect(shot.y).toBe(today.y);
  });

  it('keeps the rate of fire', () => {
    const count = (game: Harness) => {
      let shots = 0;
      for (let i = 0; i < 120; i++) {
        const before = game.projs.filter((p) => p.active).length;
        game.updatePlayer(DT, input(['Y']));
        if (game.projs.filter((p) => p.active).length > before) shots++;
      }
      return shots;
    };
    const ahead = recorder((s) => ({ x: s.feetX + 9, y: s.feetY - 20 })).hero;
    expect(count(harness(ahead))).toBe(count(harness()));
  });

  /** One step with `held` and a shot fired on it (the cooldown cleared and
   * the pool emptied, so the one active shot is this step's); checks the shot
   * left from the fist of the frame the hero then draws, and returns it. */
  const fireChecked = (game: Harness, hero: ReturnType<typeof createSheetHeroRenderer>) => {
    const ppw = DISPLAY_SCALE * (game as unknown as { worldScale: number }).worldScale;
    return (held: LogicalButton[]) => {
      game.throwCooldown = 0;
      for (const p of game.projs) p.active = false;
      game.update(DT, input(held));
      const shot = game.projs.find((p) => p.active && p.friendly)!;
      expect(shot).toBeDefined();
      const { animation, frame } = hero.current;
      const fist = MANIFEST.animations[animation as 'shoot' | 'run-shoot']!.fist![frame]!;
      const facing = Math.sign(shot.vx);
      const feet = { x: game.px + game.playerW / 2, y: game.py + game.playerH + 2 };
      // The shot has moved one step since it was spawned.
      expect(shot.x - shot.vx * DT).toBeCloseTo(
        feet.x + (facing * (fist.x - FRAME.anchorX)) / ppw,
        6,
      );
      expect(shot.y).toBeCloseTo(feet.y - (FRAME.baseline + 1 - fist.y) / ppw, 6);
      return { animation, vx: (game as unknown as { pvx: number }).pvx };
    };
  };

  it('spawns at the fist of the frame drawn when firing while starting, slowing, turning and stopping', () => {
    const hero = createSheetHeroRenderer({ manifest: MANIFEST, sheet: SHEET, scale: 1 });
    const fire = fireChecked(harness(hero), hero);
    // Fire on every step through a start from standing, a run, a reversal, a
    // run back, a release and the slide to a stop.
    const script: LogicalButton[][] = [
      ...Array.from({ length: 6 }, () => ['Y'] as LogicalButton[]),
      ...Array.from({ length: 30 }, () => ['RIGHT', 'Y'] as LogicalButton[]),
      ...Array.from({ length: 30 }, () => ['LEFT', 'Y'] as LogicalButton[]),
      ...Array.from({ length: 20 }, () => ['Y'] as LogicalButton[]),
    ];
    const shown = script.map(fire);
    // Standing at the start and once stopped; run-shoot all the way between,
    // including the slide below today's crawl after the release.
    const sliding = shown.findIndex((s, i) => i > 66 && s.vx === 0);
    expect(shown.slice(0, 6).every((s) => s.animation === 'shoot')).toBe(true);
    expect(shown.slice(6, sliding).every((s) => s.animation === 'run-shoot')).toBe(true);
    expect(shown.slice(sliding).every((s) => s.animation === 'shoot')).toBe(true);
    expect(shown.some((s, i) => i > 66 && s.animation === 'run-shoot' && Math.abs(s.vx) < 8)).toBe(
      true,
    );
  });

  it('spawns at the run-shoot fist on a reversal that passes exactly through zero speed', () => {
    const hero = createSheetHeroRenderer({ manifest: MANIFEST, sheet: SHEET, scale: 1 });
    const game = harness(hero);
    const fire = fireChecked(game, hero);
    for (let i = 0; i < 20; i++) fire(['RIGHT', 'Y']);
    // One step of braking from here stops the hero dead with left held: the
    // run carries through that step (keepsRunning needs the held direction).
    (game as unknown as { pvx: number }).pvx = 28.5;
    expect(fire(['LEFT', 'Y'])).toEqual({ animation: 'run-shoot', vx: 0 });
    expect(fire(['LEFT', 'Y']).animation).toBe('run-shoot');
  });

  it('spawns at the fist of the frame the sheet renderer then draws', () => {
    const hero = createSheetHeroRenderer({ manifest: MANIFEST, sheet: SHEET, scale: 1 });
    const game = harness(hero);
    // Through update(), so the hero renderer steps as in play.
    game.update(DT, input(['Y']));
    const shot = game.projs.find((p) => p.active && p.friendly)!;
    expect(hero.current).toEqual({ animation: 'shoot', frame: 0 });
    // Feet as the hero renderer is told them (hitbox bottom plus the overlap).
    const feet = { x: game.px + game.playerW / 2, y: game.py + game.playerH + 2 };
    // The shot has moved one step at 280 units/s since it was spawned.
    const spawned = { x: shot.x - 280 * DT, y: shot.y };
    const pixelsPerWorld = DISPLAY_SCALE * (game as unknown as { worldScale: number }).worldScale;
    const dx = (36 - FRAME.anchorX) / pixelsPerWorld;
    expect(spawned.x).toBeCloseTo(feet.x + dx, 6);
    expect(spawned.y).toBeCloseTo(feet.y - (FRAME.baseline + 1 - 20) / pixelsPerWorld, 6);
  });
});
