// Foot-lock instrumentation for platformer2: the run-cycle frames' planted
// foot and lowest row are measured once from the sheet (stride.ts) or come
// from the manifest (`feet`), and the game reports them in world units as
// `heroFootX` / `heroFootY` for captures. Nothing is read during play.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { LOGICAL_BUTTONS, type LogicalButton, type PlatformerSpec } from '@sparkade/shared';
import type { EngineContext, GameInstance, InputSnapshot } from '@sparkade/engine';
import type { PlatformerHeroState } from '../src/platformer/game';
import { BUILTIN_HERO_MANIFEST } from '../src/platformer2/builtin-hero.generated';
import { createPlatformer2Game } from '../src/platformer2/index';
import { parseHeroManifest, type HeroFoot, type HeroManifest } from '../src/platformer2/manifest';
import { createSheetHeroRenderer } from '../src/platformer2/renderer';
import { runCycleFromPixels, runFeetFromPixels } from '../src/platformer2/stride';

vi.mock('@sparkade/engine', async (original) => ({
  ...(await original<typeof import('@sparkade/engine')>()),
  createSilhouetteAura: () => ({ rings: [] }),
  makeBackdrop: () => ({}),
}));

const DT = 1 / 60;
const FRAME = { width: 40, height: 50, anchorX: 14, baseline: 44 };
const anim = (row: number, frames: number, extra: object = {}) => ({
  row,
  frames,
  frameMs: 100,
  loop: true,
  ...extra,
});

/** Planted frames 1, 2, 5 and 6, the foot 10 px further back each frame
 * (one eighth of an 80 px cycle); the others 6 px up, no planted foot. */
const FEET: HeroFoot[] = [
  { x: null, y: 38 },
  { x: 25, y: 44 },
  { x: 15, y: 44 },
  { x: null, y: 38 },
  { x: null, y: 38 },
  { x: 26, y: 44 },
  { x: 16, y: 44 },
  { x: null, y: 38 },
];

const MANIFEST: HeroManifest = {
  version: 1,
  id: 'feet',
  frame: FRAME,
  standingHeight: 30,
  scales: [1, 2],
  animations: {
    idle: anim(0, 1),
    run: anim(1, 8, { feet: FEET }),
    jump: anim(2, 3, { loop: false }),
  },
  runCycle: 80,
};
const SHEET = { width: 8 * 40 * 2, height: 3 * 50 * 2 } as unknown as CanvasImageSource;

const state = (patch: Partial<PlatformerHeroState> = {}): PlatformerHeroState => ({
  feetX: 100,
  feetY: 200,
  standingHeight: 30,
  vx: 0,
  vy: 0,
  onGround: true,
  moving: false,
  facing: 1,
  meleeT: 0,
  shotPoseT: 0,
  charge: 0,
  pixelsPerWorld: 4,
  ...patch,
});

/** A row of `n` 40x50 cells with baseline row 44; per frame, opaque blocks
 * [left, right) in the bottom rows ending at `low` (or nothing). */
function row(frames: { low: number; blocks: [number, number][] }[]) {
  const width = frames.length * 40;
  const height = 50;
  const data = new Uint8ClampedArray(width * height * 4);
  frames.forEach(({ low, blocks }, f) => {
    for (const [a, b] of blocks)
      for (let y = low - 4; y <= low; y++)
        for (let x = a; x < b; x++) data[(y * width + f * 40 + x) * 4 + 3] = 255;
  });
  return { width, height, data };
}

describe('run-cycle feet measured from the sheet', () => {
  const frames = [
    { low: 38, blocks: [[30, 36]] as [number, number][] },
    { low: 44, blocks: [[22, 28]] as [number, number][] },
    { low: 44, blocks: [[12, 18]] as [number, number][] },
    { low: 38, blocks: [[4, 10]] as [number, number][] },
  ];
  const manifest: HeroManifest = {
    ...MANIFEST,
    animations: { ...MANIFEST.animations, run: anim(1, 4) },
  };

  it('gives the planted patch middle and the lowest row per frame, in scale-1 pixels', () => {
    expect(runFeetFromPixels(row(frames), manifest, 1)).toEqual([
      { x: null, y: 38 },
      { x: 25, y: 44 },
      { x: 15, y: 44 },
      { x: null, y: 38 },
    ]);
    // Neighbouring planted frames differ by exactly the ground per frame the
    // run cycle is paced by.
    expect(runCycleFromPixels(row(frames), manifest, 1)).toBe(40);
  });

  it('reads a 2x row in scale-1 pixels', () => {
    const one = row(frames);
    const two = { width: one.width * 2, height: 100, data: new Uint8ClampedArray(one.width * 800) };
    for (let y = 0; y < 100; y++)
      for (let x = 0; x < two.width; x++)
        two.data[(y * two.width + x) * 4 + 3] =
          one.data[(Math.floor(y / 2) * one.width + Math.floor(x / 2)) * 4 + 3]!;
    expect(runFeetFromPixels(two, manifest, 2)).toEqual([
      { x: null, y: 38 },
      { x: 25, y: 44 },
      { x: 15, y: 44 },
      { x: null, y: 38 },
    ]);
  });

  it('with two feet down, picks the one carried on from the previous frame', () => {
    const two = [
      { low: 44, blocks: [[22, 28]] as [number, number][] },
      // The planted foot moved back to 12..18; the other has just touched down in front.
      {
        low: 44,
        blocks: [
          [12, 18],
          [30, 36],
        ] as [number, number][],
      },
    ];
    const m = { ...manifest, animations: { ...manifest.animations, run: anim(1, 2) } };
    expect(runFeetFromPixels(row(two), m, 1)?.[1]).toEqual({ x: 15, y: 44 });
  });

  it('has no feet for an animation the manifest lacks, and none for an empty cell', () => {
    expect(runFeetFromPixels(row(frames), manifest, 1, 'run-shoot')).toBeNull();
    const empty = [{ low: -1, blocks: [] as [number, number][] }, ...frames.slice(1)];
    expect(runFeetFromPixels(row(empty), manifest, 1)?.[0]).toEqual({ x: null, y: null });
  });
});

describe('manifest feet', () => {
  it('parses one entry per frame and rejects anything else', () => {
    expect(parseHeroManifest(MANIFEST).animations.run?.feet).toEqual(FEET);
    const bad = (feet: unknown) => () =>
      parseHeroManifest({
        ...MANIFEST,
        animations: { ...MANIFEST.animations, run: anim(1, 8, { feet }) },
      });
    expect(bad(FEET.slice(1))).toThrow(/one entry per frame/);
    expect(bad(FEET.map((f, i) => (i === 2 ? { x: 41, y: 44 } : f)))).toThrow(/inside the frame/);
    expect(bad(FEET.map((f, i) => (i === 2 ? { x: 5, y: 50 } : f)))).toThrow(/inside the frame/);
    expect(bad('nope')).toThrow(/must be an array/);
  });

  it('the built-in hero carries measured feet for run and run-shoot; its run is in step with its run cycle', () => {
    const perFrame = BUILTIN_HERO_MANIFEST.runCycle! / 8;
    for (const name of ['run', 'run-shoot'] as const) {
      const feet = BUILTIN_HERO_MANIFEST.animations[name]!.feet!;
      expect(feet).toHaveLength(8);
      let pairs = 0;
      feet.forEach((foot, f) => {
        const next = feet[(f + 1) % 8]!;
        if (foot.x === null || next.x === null) return;
        pairs++;
        // The run's planted foot moves back by the ground per frame, within
        // 2 px. (run-shoot shares the run's cycle; its own art differs.)
        if (name === 'run') expect(Math.abs(foot.x - next.x - perFrame)).toBeLessThanOrEqual(2);
      });
      expect(pairs).toBeGreaterThanOrEqual(2);
      for (const foot of feet)
        expect(foot.y).toBeLessThanOrEqual(BUILTIN_HERO_MANIFEST.frame.baseline);
    }
  });
});

describe('the renderer reports the drawn frame’s feet in world units', () => {
  const scale = 2;
  const unit = scale / 4; // world units per scale-1 sheet pixel at 4 px per world unit

  it('is null before the first step and for frames that are not a run cycle', () => {
    const hero = createSheetHeroRenderer({ manifest: MANIFEST, sheet: SHEET, scale });
    expect(hero.foot).toEqual({ x: null, y: null });
    hero.step(state(), DT);
    expect(hero.current.animation).toBe('idle');
    expect(hero.foot).toEqual({ x: null, y: null });
  });

  it('places the planted foot as the draw places the cell, mirrored facing left', () => {
    for (const facing of [1, -1]) {
      const hero = createSheetHeroRenderer({ manifest: MANIFEST, sheet: SHEET, scale });
      const seen = new Map<number, { x: number | null; y: number | null }>();
      let feetX = 100;
      for (let i = 0; i < 200; i++) {
        feetX += facing * 0.4;
        hero.step(state({ feetX, vx: facing * 24, moving: true, facing }), DT);
        const { frame } = hero.current;
        const foot = hero.foot;
        const expected = FEET[frame]!;
        expect(foot.y).toBeCloseTo(200 - (FRAME.baseline - expected.y!) * unit, 9);
        if (expected.x === null) expect(foot.x).toBeNull();
        else expect(foot.x).toBeCloseTo(feetX + facing * (expected.x - FRAME.anchorX) * unit, 9);
        seen.set(frame, foot);
      }
      expect(seen.size).toBe(8);
    }
  });
});

// ---------------------------------------------------------------- the game

function input(held: LogicalButton[] = []): InputSnapshot {
  return Object.fromEntries(
    LOGICAL_BUTTONS.map((button) => [
      button,
      { held: held.includes(button), pressed: false, released: false },
    ]),
  ) as InputSnapshot;
}

type Game = GameInstance & {
  px: number;
  playerW: number;
  heroAnim: string;
  heroFrame: number;
  heroFootX: number | null;
  heroFootY: number | null;
  enterBoss(withCard: boolean): void;
  spawnPlayer(x: number, y: number): void;
  boss: unknown;
  ents: unknown[];
};

function platformer2(manifest: HeroManifest): Game {
  const spec = JSON.parse(
    readFileSync(join(__dirname, '../../generation/golden/golden-platformer.json'), 'utf8'),
  ) as PlatformerSpec;
  const noop = () => undefined;
  const sprite = { w: 16, h: 16, frames: [], flipped: [] };
  const image = { width: 64, height: 64 };
  const engine = {
    spec,
    sprites: { byRole: () => sprite, byRef: () => sprite },
    platformerPoses: Object.fromEntries(
      ['idle', 'sideIdle', 'walk1', 'walk2', 'jump'].map((p) => [p, image]),
    ),
    cards: { show: (_cards: unknown, done: () => void) => done() },
    sfx: { play: noop },
    music: { playJingle: noop, playSong: noop, stopSong: noop },
    particles: { burst: noop },
    camera: { x: 0, y: 0, snap: noop, follow: noop },
    rng: { next: () => 0.5, range: (a: number, b: number) => (a + b) / 2 },
    shake: noop,
    hitStop: noop,
  } as unknown as EngineContext;
  const game = createPlatformer2Game(engine, spec, {
    manifest,
    sheet: SHEET,
    scale: 1,
  }) as Game;
  game.start();
  game.enterBoss(false);
  game.boss = null;
  game.ents = [];
  game.spawnPlayer(3, 14);
  for (let i = 0; i < 30; i++) game.update(DT, input());
  return game;
}

describe('the game exposes heroFootX and heroFootY for captures', () => {
  it('keeps the planted foot on one ground point across each planted frame change', () => {
    const game = platformer2(MANIFEST);
    expect(game.heroFootX).toBeNull();
    const rows: { frame: number; px: number; footX: number | null; footY: number | null }[] = [];
    for (let i = 0; i < 90; i++) {
      game.update(DT, input(['RIGHT']));
      if (game.heroAnim !== 'run') continue;
      rows.push({
        frame: game.heroFrame,
        px: game.px,
        footX: game.heroFootX,
        footY: game.heroFootY,
      });
    }
    // World units per sheet pixel, from the 6 px between a planted frame's
    // lowest row and a flight frame's.
    const planted = rows.find((r) => r.footX !== null)!;
    const flight = rows.find((r) => r.footX === null)!;
    const unit = (planted.footY! - flight.footY!) / 6;
    expect(unit).toBeGreaterThan(0);
    let changes = 0;
    for (let i = 1; i < rows.length; i++) {
      const [a, b] = [rows[i - 1]!, rows[i]!];
      if (a.frame === b.frame || a.footX === null || b.footX === null) continue;
      changes++;
      // Relative to the body, the planted foot moves back by exactly the
      // ground one frame covers, so at the exact frame boundary it holds
      // still; on whole steps it lands within one step's travel.
      const groundPerFrame = (MANIFEST.runCycle! / 8) * unit;
      expect(a.footX - a.px - (b.footX - b.px)).toBeCloseTo(groundPerFrame, 9);
      // While a frame is held the foot rides forward with the body; at the
      // change it steps back by that frame's ground less one step's travel.
      expect(Math.abs(b.footX - a.footX)).toBeLessThanOrEqual(groundPerFrame);
    }
    expect(changes).toBeGreaterThan(0);
  });
});
