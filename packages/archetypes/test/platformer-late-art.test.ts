// A game whose later art was still being made when play started
// (`engine.lateArt`, see packages/web/src/late-art.ts): the platformer asks
// before each level after the first, waits when told to, and re-reads its
// generated art from the engine context at each level start. A game without
// `lateArt` behaves exactly as before.
import { describe, expect, it, vi } from 'vitest';
import type { EngineContext, GameInstance, LateArt } from '@sparkade/engine';
import type { PlatformerSpec } from '@sparkade/shared';
import { BUILTIN_HERO_MANIFEST } from '../src/platformer2/builtin-hero.generated';
import { createPlatformer2Game } from '../src/platformer2/index';
import { goldenPlatformerSpec, input, stubEngine } from './platformer2-fixtures';

vi.mock('@sparkade/engine', async (original) => ({
  ...(await original<typeof import('@sparkade/engine')>()),
  createSilhouetteAura: () => ({ rings: [] }),
  makeBackdrop: () => ({ procedural: true }),
  makeGeneratedBackdrop: (image: unknown) => ({ generated: image }),
}));

const SHEET = { width: 4096, height: 4096 } as unknown as CanvasImageSource;
const image = (name: string) => ({ name, width: 64, height: 64 }) as unknown as CanvasImageSource;

type Game = GameInstance & {
  levelIndex: number;
  phase: string;
  backdrop: { generated?: unknown; procedural?: boolean };
  levelClear(): void;
  dispose(): void;
};

function game(lateArt?: LateArt): { game: Game; engine: EngineContext; spec: PlatformerSpec } {
  const spec = goldenPlatformerSpec();
  const engine = {
    ...stubEngine(spec),
    platformerPoses: null,
    platformerRunInbetweens: null,
    platformerBackdrops: { level1: image('level1') },
    ...(lateArt ? { lateArt } : {}),
  } as EngineContext;
  const made = createPlatformer2Game(engine, spec, {
    manifest: BUILTIN_HERO_MANIFEST,
    sheet: SHEET,
    scale: 1,
  }) as unknown as Game;
  made.start();
  return { game: made, engine, spec };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('the platformer and late art', () => {
  it('without lateArt goes straight to the next level with the art it started with', () => {
    const { game: g, engine } = game();
    expect(g.levelIndex).toBe(0);
    expect(g.backdrop.generated).toBeDefined();
    // Art put in the context later is NOT read by an ordinary game.
    (engine as { platformerBackdrops: unknown }).platformerBackdrops = {
      level1: image('level1'),
      level2: image('level2'),
    };
    g.levelClear();
    expect(g.levelIndex).toBe(1);
    expect(g.phase).toBe('play');
    expect(g.backdrop.procedural).toBe(true);
    expect(g.waitingForArt).toBeFalsy();
  });

  it('asks before each later level and adopts art that is already in the context', () => {
    const asked: number[] = [];
    const { game: g, engine } = game({
      prepareLevel: (level) => {
        asked.push(level);
        return null;
      },
    });
    expect(asked).toEqual([0]);
    const level2 = image('level2');
    (engine as { platformerBackdrops: unknown }).platformerBackdrops = {
      level1: image('level1'),
      level2,
    };
    g.levelClear();
    expect(asked).toEqual([0, 1]);
    expect(g.levelIndex).toBe(1);
    expect(g.phase).toBe('play');
    expect(g.backdrop.generated).toBe(level2);
  });

  it('waits on the finished level until the art is in, then starts the next one with it', async () => {
    let arrive!: () => void;
    const { game: g, engine } = game({
      prepareLevel: (level) =>
        level === 1 ? new Promise<void>((resolve) => (arrive = resolve)) : null,
    });
    g.levelClear();
    expect(g.waitingForArt).toBe(true);
    expect(g.levelIndex).toBe(0);
    expect(g.phase).toBe('cards');
    // Play time does not advance the level while it waits.
    g.update(1 / 60, {} as never);
    expect(g.levelIndex).toBe(0);

    const level2 = image('level2');
    (engine as { platformerBackdrops: unknown }).platformerBackdrops = { level2 };
    arrive();
    await settle();
    expect(g.waitingForArt).toBe(false);
    expect(g.levelIndex).toBe(1);
    expect(g.phase).toBe('play');
    expect(g.backdrop.generated).toBe(level2);
  });

  it('starts the level with stand-in art when the wait ends without it', async () => {
    let giveUp!: () => void;
    const { game: g } = game({
      prepareLevel: (level) =>
        level === 1 ? new Promise<void>((resolve) => (giveUp = resolve)) : null,
    });
    g.levelClear();
    giveUp();
    await settle();
    expect(g.levelIndex).toBe(1);
    expect(g.backdrop.procedural).toBe(true);
  });

  it('a game disposed while waiting never starts the level', async () => {
    let arrive!: () => void;
    const { game: g } = game({
      prepareLevel: (level) =>
        level === 1 ? new Promise<void>((resolve) => (arrive = resolve)) : null,
    });
    g.levelClear();
    g.dispose();
    arrive();
    await settle();
    expect(g.levelIndex).toBe(0);
  });
});

describe('a hero stored again while the game runs', () => {
  function heroGame(lateArt?: LateArt) {
    const spec = goldenPlatformerSpec();
    const engine = {
      ...stubEngine(spec),
      platformerPoses: null,
      platformerRunInbetweens: null,
      ...(lateArt ? { lateArt } : {}),
    } as EngineContext;
    let read = 0;
    const first = { manifest: BUILTIN_HERO_MANIFEST, sheet: SHEET, scale: 1 };
    // A renderer made for this hero reads its sheet.
    const second = {
      manifest: BUILTIN_HERO_MANIFEST,
      get sheet() {
        read++;
        return SHEET;
      },
      scale: 1,
    };
    let current: typeof first = first;
    const made = createPlatformer2Game(engine, spec, () => current) as unknown as Game;
    made.start();
    return { game: made, store: () => (current = second), drawn: () => read > 0 };
  }

  it('is drawn from the next level start, not in the middle of a level', () => {
    const { game: g, store, drawn } = heroGame({ prepareLevel: () => null });
    store();
    g.update(1 / 60, input());
    expect(drawn()).toBe(false);
    g.levelClear();
    expect(g.levelIndex).toBe(1);
    expect(drawn()).toBe(true);
  });

  it('is not looked for by a game without late art', () => {
    const { game: g, store, drawn } = heroGame();
    store();
    g.levelClear();
    expect(g.levelIndex).toBe(1);
    expect(drawn()).toBe(false);
  });
});
