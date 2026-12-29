// What a player gets to do who is through with a level of a platformer before
// the next one is painted (`platformer2.openEarly`): the level once more, with
// coins along the way they went.
import { describe, expect, it, vi } from 'vitest';
import {
  Camera,
  Rng,
  type EngineContext,
  type GameInstance,
  type InputSnapshot,
  type LateArt,
} from '@sparkade/engine';
import { LOGICAL_BUTTONS, TILE_SIZE, type PlatformerSpec } from '@sparkade/shared';
import { BonusRun, Trail } from '../src/platformer/bonus-run';
import { BUILTIN_HERO_MANIFEST } from '../src/platformer2/builtin-hero.generated';
import { createPlatformer2Game } from '../src/platformer2/index';
import { goldenPlatformerSpec, input, stubEngine } from './platformer2-fixtures';

vi.mock('@sparkade/engine', async (original) => ({
  ...(await original<typeof import('@sparkade/engine')>()),
  createSilhouetteAura: () => ({ rings: [] }),
  makeBackdrop: () => ({ procedural: true }),
  makeGeneratedBackdrop: (image: unknown) => ({ generated: image }),
}));

const DT = 1 / 60;
const SHEET = { width: 4096, height: 4096 } as unknown as CanvasImageSource;

type Inside = GameInstance & {
  levelIndex: number;
  phase: string;
  playT: number;
  px: number;
  py: number;
  bonusRun: BonusRun | null;
  trail: Trail;
  ents: { active: boolean; type: string; x: number; y: number }[];
  level: PlatformerSpec['levels'][number];
  levelClear(): void;
  restart(): void;
};

function start(lateArt: LateArt) {
  const spec = goldenPlatformerSpec();
  const songs: string[] = [];
  const engine = {
    ...stubEngine(spec),
    platformerPoses: null,
    platformerRunInbetweens: null,
    camera: new Camera(),
    rng: new Rng(1),
    music: {
      playJingle: () => undefined,
      playSong: (song: string) => void songs.push(song),
      stopSong: () => void songs.push('-'),
    },
    lateArt,
  } as unknown as EngineContext;
  const game = createPlatformer2Game(engine, spec, {
    manifest: BUILTIN_HERO_MANIFEST,
    sheet: SHEET,
    scale: 1,
  }) as unknown as Inside;
  game.start();
  return { game, songs, spec };
}

/** The bot plays for `seconds`, or until `done`. */
function play(game: Inside, seconds: number, done: () => boolean = () => false): void {
  const snap = {} as InputSnapshot;
  for (const button of LOGICAL_BUTTONS)
    snap[button] = { held: false, pressed: false, released: false };
  for (let frame = 0; frame < seconds * 60 && !done(); frame++) {
    const held = game.pilot?.() ?? {};
    for (const button of LOGICAL_BUTTONS) {
      const now = !!held[button];
      const { held: was } = snap[button];
      snap[button] = { held: now, pressed: now && !was, released: !now && was };
    }
    game.update(DT, snap);
  }
}
const idle = (game: Inside, seconds: number) => {
  for (let t = 0; t < seconds; t += DT) game.update(DT, input());
};
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** A game whose next level is a while off, played to the end of this one. */
function waiting() {
  let arrive!: () => void;
  const made = new Promise<void>((resolve) => (arrive = resolve));
  const all = start({ prepareLevel: (level) => (level === 1 ? made : null) });
  play(all.game, 300, () => all.game.waitingForArt === true);
  expect(all.game.waitingForArt).toBe(true);
  return { ...all, arrive };
}

describe('a bonus run', () => {
  it('puts coins where the player went, and costs and counts nothing', async () => {
    const { game, songs, spec, arrive } = waiting();
    // Not for a level that is there in a moment.
    expect(game.bonusRun).toBeNull();
    idle(game, 0.5);
    const run = game.bonusRun!;
    expect(run).not.toBeNull();
    expect(songs.at(-1)).toBe(spec.levels[0]!.musicSong);

    const { width, start } = {
      width: spec.levels[0]!.tiles[0]!.length,
      start: spec.levels[0]!.playerSpawn,
    };
    expect(Math.abs(game.px / TILE_SIZE - start.x)).toBeLessThan(2);
    const coins = game.ents.filter(({ type }) => type === 'coin');
    expect(coins.length).toBeGreaterThan(20);
    // All along the level, not in a heap.
    for (let from = start.x + 4; from < game.level.exit.x - 8; from += 8)
      expect(
        coins.some(({ x }) => x / TILE_SIZE >= from && x / TILE_SIZE < from + 8),
        `coins from ${from} of ${width}`,
      ).toBe(true);
    expect(new Set(game.ents.map(({ type }) => type))).not.toContain('walker');
    expect(game.ents.every(({ type }) => ['coin', 'spring', 'movingPlatform'].includes(type))).toBe(
      true,
    );

    const before = { ...game.hud, mechanic: undefined };
    const { playT } = game;
    play(game, 45);
    expect(game.bonusRun).toBe(run);
    expect(run.count).toBeGreaterThan(coins.length / 2);
    expect({ ...game.hud, mechanic: undefined }).toEqual(before);
    expect(game.playT).toBe(playT);
    expect(game.levelIndex).toBe(0);
    expect(game.result).toBeNull();

    arrive();
    await settle();
    // It is said first.
    idle(game, 1);
    expect(game.bonusRun).toBe(run);
    idle(game, 1.5);
    expect(game.bonusRun).toBeNull();
    expect(game.waitingForArt).toBe(false);
    expect(game.levelIndex).toBe(1);
    expect(game.ents.some(({ type }) => type === 'walker')).toBe(true);
    expect(game.hud).toMatchObject({ score: before.score, lives: before.lives });
  });

  it('puts whoever falls back on the ground they left, for free', () => {
    const { game } = waiting();
    idle(game, 0.5);
    play(game, 4);
    const { safe } = game.trail;
    const { lives, health } = game.hud;
    game.py = 100 * TILE_SIZE;
    game.update(DT, input());
    expect(Math.abs(game.px / TILE_SIZE - safe!.x)).toBeLessThan(1.5);
    expect(game.py).toBeLessThan((safe!.y + 1) * TILE_SIZE);
    expect(game.hud).toMatchObject({ lives, health });
  });

  it('begins again from the pause menu and at the end of the level', () => {
    const { game } = waiting();
    idle(game, 0.5);
    const run = game.bonusRun!;
    const coins = () => game.ents.filter(({ active, type }) => active && type === 'coin').length;
    const all = run.spots.length;
    play(game, 6);
    expect(coins()).toBeLessThan(all);
    game.restart();
    expect(game.bonusRun).toBe(run);
    expect(coins()).toBe(all);
    const { count } = run;
    play(game, 120, () => run.count > count + all * 1.5);
    expect(run.count).toBeGreaterThan(count + all * 1.5);
  });

  it('is not needed when the level is there in a moment', async () => {
    const { game, arrive } = waiting();
    idle(game, 0.2);
    arrive();
    await settle();
    expect(game.bonusRun).toBeNull();
    expect(game.levelIndex).toBe(1);
    expect(game.phase).toBe('play');
  });
});

describe('the way a player went', () => {
  const at = (trail: Trail, x: number, y: number, onGround = true) =>
    trail.step(x * TILE_SIZE, y * TILE_SIZE, onGround, onGround ? { x, y } : null);

  it('keeps a jump that landed and not one into a pit', () => {
    const trail = new Trail();
    at(trail, 2, 10);
    at(trail, 4, 8, false);
    at(trail, 6, 10);
    expect(trail.spots).toEqual([
      { x: 2, y: 10 },
      { x: 4, y: 8 },
      { x: 6, y: 10 },
    ]);
    at(trail, 8, 8, false);
    at(trail, 10, 14, false);
    trail.lost();
    at(trail, 6, 10);
    expect(trail.spots).toHaveLength(3);
    expect(trail.safe).toEqual({ x: 6, y: 10 });
  });

  it('has one spot to a stretch however long is spent there', () => {
    const trail = new Trail();
    for (let i = 0; i < 50; i++) at(trail, 4 + (i % 2), 10);
    expect(trail.spots).toHaveLength(1);
  });
});
