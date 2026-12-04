import { describe, expect, it } from 'vitest';
import { ARCHETYPE_IDS, DEV_ARCHETYPE_IDS } from '@sparkade/shared';
import { archetypes, runtimeArchetypes } from '../src/index';
import type { PlatformerHeroState } from '../src/platformer/game';
import {
  advanceHeroClock,
  heroFrameIndex,
  pickHeroAnimation,
  type HeroAnimationInput,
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
import { platformer2HeroTargetPixels, toPlatformer2Spec } from '../src/platformer2/index';

const anim = (row: number, frames: number, frameMs = 100, loop = true) => ({
  row,
  frames,
  frameMs,
  loop,
});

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
    expect(broken({ scales: [] })).toThrow(/scales/);
    expect(broken({ scales: [1.5] })).toThrow(/scales/);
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

  it('restarts on a change, advances by the fixed step, loops or holds', () => {
    let clock = { animation: 'idle' as const, elapsed: 0.5 } as ReturnType<typeof advanceHeroClock>;
    clock = advanceHeroClock(clock, 'run', 1 / 60);
    expect(clock).toEqual({ animation: 'run', elapsed: 0 });
    for (let i = 0; i < 5; i++) clock = advanceHeroClock(clock, 'run', 1 / 60);
    // 5 steps = 83.3 ms: the second frame of an 83 ms cycle.
    expect(heroFrameIndex(clock.elapsed, anim(1, 8, 83))).toBe(1);
    expect(heroFrameIndex(0.1, anim(0, 5, 100))).toBe(1);
    expect(heroFrameIndex(8 * 0.083, anim(1, 8, 83))).toBe(0);
    expect(heroFrameIndex(10, anim(2, 6, 150, false))).toBe(5);
  });
});

describe('sheet hero renderer', () => {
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
  const hero = (patch: Partial<PlatformerHeroState>): PlatformerHeroState => ({
    feetX: 106,
    feetY: 194,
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
  const sheet = { width: 320, height: 350 } as unknown as CanvasImageSource;

  it('draws one sheet cell with its anchor on the feet', () => {
    const renderer = createSheetHeroRenderer({ manifest: MANIFEST, sheet, scale: 1 });
    const { ctx, calls } = recordingContext();
    renderer.step(hero({ moving: true }), 1 / 60);
    for (let i = 0; i < 5; i++) renderer.step(hero({ moving: true }), 1 / 60);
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

describe('platformer2 is never generatable', () => {
  it('stays out of the generation/menu archetype list and registry', () => {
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
