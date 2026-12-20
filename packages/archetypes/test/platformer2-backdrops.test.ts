// How the platformer draws a generated background plate. Today's platformer:
// the centered drift, hard pixels, darkened. platformer2 travels the whole
// plate over the whole level; a plate shorter than the canvas (platformer2's
// painted backdrops, stored at the painted ground's density) is also drawn
// smoothed and is not darkened.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TILE_SIZE, type PlatformerSpec } from '@sparkade/shared';
import type { EngineContext, GameInstance } from '@sparkade/engine';
import { createPlatformerGame } from '../src/platformer/game';
import { BUILTIN_HERO_MANIFEST } from '../src/platformer2/builtin-hero.generated';
import { createPlatformer2Game } from '../src/platformer2/index';
import { goldenPlatformerSpec, stubEngine } from './platformer2-fixtures';

const made: { image: unknown; options: unknown }[] = [];
vi.mock('@sparkade/engine', async (original) => ({
  ...(await original<typeof import('@sparkade/engine')>()),
  createSilhouetteAura: () => ({ rings: [] }),
  makeBackdrop: () => ({ procedural: true }),
  makeGeneratedBackdrop: (image: unknown, _w: number, _h: number, options: unknown) => {
    made.push({ image, options });
    return { generated: image };
  },
}));
beforeEach(() => {
  made.length = 0;
});

const plate = (width: number, height: number) =>
  ({ width, height }) as unknown as CanvasImageSource;
const PIXEL = plate(1536, 600);
const PAINTED = plate(1360, 340);

type Game = GameInstance & {
  viewW: number;
  grid: { cols: number };
  generatedBackdropDimmed: boolean;
  levelClear(): void;
  enterBoss(withCard: boolean): void;
};

function engineWith(spec: PlatformerSpec, backdrops: Record<string, CanvasImageSource>) {
  return { ...stubEngine(spec), platformerBackdrops: backdrops } as EngineContext;
}
function platformer2(backdrops: Record<string, CanvasImageSource>): Game {
  const spec = goldenPlatformerSpec();
  const game = createPlatformer2Game(
    { ...engineWith(spec, backdrops), platformerPoses: null, platformerRunInbetweens: null },
    spec,
    { manifest: BUILTIN_HERO_MANIFEST, sheet: {} as CanvasImageSource, scale: 1 },
  ) as unknown as Game;
  game.start();
  return game;
}

describe('a generated backdrop in platformer2', () => {
  it('travels a painted plate over the whole level, smoothed and not darkened', () => {
    const game = platformer2({ level1: PAINTED });
    expect(made).toEqual([
      {
        image: PAINTED,
        options: { panAcrossDistance: game.grid.cols * TILE_SIZE - game.viewW, smooth: true },
      },
    ]);
    expect(game.generatedBackdropDimmed).toBe(false);
  });

  it('travels a pixel-art plate too, with hard pixels and the darkening kept', () => {
    const game = platformer2({ level1: PIXEL });
    expect(made).toEqual([
      {
        image: PIXEL,
        options: { panAcrossDistance: game.grid.cols * TILE_SIZE - game.viewW, smooth: false },
      },
    ]);
    expect(game.generatedBackdropDimmed).toBe(true);
  });

  it('decides again for each level, and darkens nothing behind a procedural scene', () => {
    const game = platformer2({ level1: PAINTED, level2: PIXEL });
    expect(game.generatedBackdropDimmed).toBe(false);
    game.levelClear();
    expect(game.generatedBackdropDimmed).toBe(true);
    game.levelClear(); // level 3 has no plate
    expect(game.generatedBackdropDimmed).toBe(false);
    expect(made).toHaveLength(2);
  });

  it('holds a painted boss arena plate still in the middle', () => {
    const game = platformer2({ boss: PAINTED });
    game.enterBoss(false);
    expect(made).toEqual([{ image: PAINTED, options: { smooth: true } }]);
    expect(game.generatedBackdropDimmed).toBe(false);
  });
});

describe("a generated backdrop in today's platformer", () => {
  it('keeps the centered drift, hard pixels and the darkening, whatever the plate', () => {
    for (const image of [PIXEL, PAINTED]) {
      made.length = 0;
      const spec = goldenPlatformerSpec();
      const game = createPlatformerGame(engineWith(spec, { level1: image }), spec) as Game;
      game.start();
      expect(made).toEqual([{ image, options: {} }]);
      expect(game.generatedBackdropDimmed).toBe(true);
    }
  });
});
