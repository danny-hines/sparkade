// Painted terrain: a level's ground and platforms as one picture, drawn in
// place of those tiles. The picture must be the whole level at a whole number
// of pixels a tile; anything else leaves the level drawing its tiles.
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  PAINTED_PLATFORM_PART,
  PLATFORMER2_BOSS_TERRAIN_INDEX,
  TILE_SIZE,
  type PlatformerSpec,
} from '@sparkade/shared';
import type { EngineContext, GameInstance } from '@sparkade/engine';
import {
  PAINTED_TERRAIN_SLICE_PX,
  drawPaintedTerrain,
  fitPaintedTerrain,
  drawPaintedMovingPlatform,
  paintedMovingPlatformRect,
  paintedTerrainCuts,
  paintedTerrainPixelsPerTile,
  type PaintedTerrain,
  type PaintedTerrainPicture,
  type PaintedTerrainSource,
} from '../src/platformer/painted-terrain';
import { platformerBossArena } from '../src/platformer/arena';
import { BUILTIN_HERO_MANIFEST } from '../src/platformer2/builtin-hero.generated';
import { createPlatformer2Game } from '../src/platformer2/index';
import { goldenPlatformerSpec, stubEngine } from './platformer2-fixtures';

vi.mock('@sparkade/engine', async (original) => ({
  ...(await original<typeof import('@sparkade/engine')>()),
  createSilhouetteAura: () => ({ rings: [] }),
  makeBackdrop: () => ({ procedural: true }),
}));

afterEach(() => vi.unstubAllGlobals());

const picture = (width: number, height: number): PaintedTerrainPicture => ({
  image: { name: 'painting' } as unknown as CanvasImageSource,
  width,
  height,
});
/** A cutter that records the strip instead of drawing it. */
const cut = (_picture: PaintedTerrainPicture, sx: number, sw: number) =>
  ({ sx, sw }) as unknown as CanvasImageSource;

describe('a painting that brings its moving platform', () => {
  const boxes: number[][] = [];
  const record = (_p: PaintedTerrainPicture, sx: number, sw: number, sy: number, sh: number) => {
    boxes.push([sx, sw, sy, sh]);
    return { sx, sw, sy, sh } as unknown as CanvasImageSource;
  };

  it('is the level with a band three tiles tall under it', () => {
    expect(paintedTerrainPixelsPerTile(56 * 32, (18 + 3) * 32, 56, 18)).toBe(32);
    // No other height will do.
    expect(paintedTerrainPixelsPerTile(56 * 32, (18 + 2) * 32, 56, 18)).toBeNull();
    expect(paintedTerrainPixelsPerTile(56 * 32, (18 + 4) * 32, 56, 18)).toBeNull();
    expect(paintedTerrainPixelsPerTile(56 * 32, (18 + 3) * 32 + 1, 56, 18)).toBeNull();
  });

  it('cuts the level’s strips from the level alone and the platform from the band’s left', () => {
    boxes.length = 0;
    const terrain = fitPaintedTerrain(picture(56 * 32, (18 + 3) * 32), 56, 18, record)!;
    expect(terrain.h).toBe(18 * TILE_SIZE);
    expect(terrain.movingPlatform).toEqual({ sx: 0, sw: 4 * 32, sy: 18 * 32, sh: 3 * 32 });
    for (const slice of terrain.slices) expect(slice.image).toMatchObject({ sy: 0, sh: 18 * 32 });
    // A painting without the band has no platform picture.
    boxes.length = 0;
    const plain = fitPaintedTerrain(picture(56 * 32, 18 * 32), 56, 18, record)!;
    expect(plain.movingPlatform).toBeNull();
    expect(boxes.every(([, , sy, sh]) => sy === 0 && sh === 18 * 32)).toBe(true);
  });

  it('draws the painted ledge at the size of the platform’s body, smoothed', () => {
    // Two painted tiles are the body's 24 units: 12 units a tile.
    expect(PAINTED_PLATFORM_PART).toMatchObject({ cols: 4, rows: 3, bodyCols: 2, inset: 1 });
    expect(paintedMovingPlatformRect(100, 50)).toEqual({ x: 88, y: 38, w: 48, h: 36 });
    const calls: unknown[][] = [];
    const ctx = {
      imageSmoothingEnabled: false,
      imageSmoothingQuality: 'low' as ImageSmoothingQuality,
      drawImage: (...args: unknown[]) => {
        calls.push([ctx.imageSmoothingEnabled, ...args]);
      },
    };
    drawPaintedMovingPlatform(ctx, 'platform' as unknown as CanvasImageSource, 100, 50);
    expect(calls).toEqual([[true, 'platform', 88, 38, 48, 36]]);
    expect(ctx.imageSmoothingEnabled).toBe(false);
    expect(ctx.imageSmoothingQuality).toBe('low');
  });
});

describe('fitting a painting to a level', () => {
  it('reads the pixels a tile from a picture of the whole level', () => {
    expect(paintedTerrainPixelsPerTile(56 * 64, 18 * 64, 56, 18)).toBe(64);
    expect(paintedTerrainPixelsPerTile(56 * 32, 18 * 32, 56, 18)).toBe(32);
    expect(paintedTerrainPixelsPerTile(144 * 16, 18 * 16, 144, 18)).toBe(16);
  });

  it('refuses a picture of another shape', () => {
    // One column short, a height that is not whole tiles, an empty level.
    expect(paintedTerrainPixelsPerTile(55 * 64, 18 * 64, 56, 18)).toBeNull();
    expect(paintedTerrainPixelsPerTile(56 * 64, 18 * 64 + 9, 56, 18)).toBeNull();
    expect(paintedTerrainPixelsPerTile(0, 0, 0, 0)).toBeNull();
    expect(fitPaintedTerrain(picture(2048, 1152), 56, 18, cut)).toBeNull();
    expect(fitPaintedTerrain(null, 56, 18, cut)).toBeNull();
  });

  it('cuts the picture into strips of whole tiles, none wider than the limit', () => {
    expect(paintedTerrainCuts(56, 64)).toEqual([
      { col: 0, cols: 16 },
      { col: 16, cols: 16 },
      { col: 32, cols: 16 },
      { col: 48, cols: 8 },
    ]);
    expect(paintedTerrainCuts(20, 16)).toEqual([{ col: 0, cols: 20 }]);
    for (const part of paintedTerrainCuts(144, 48))
      expect(part.cols * 48).toBeLessThanOrEqual(PAINTED_TERRAIN_SLICE_PX);
  });

  it('places every strip in world units, covering the level once', () => {
    const terrain = fitPaintedTerrain(picture(56 * 64, 18 * 64), 56, 18, cut)!;
    expect(terrain.pixelsPerTile).toBe(64);
    expect(terrain.h).toBe(18 * TILE_SIZE);
    let x = 0;
    for (const slice of terrain.slices) {
      expect(slice.x).toBe(x);
      expect(slice.sx).toBe((x / TILE_SIZE) * 64);
      expect(slice.sw).toBe((slice.w / TILE_SIZE) * 64);
      x += slice.w;
    }
    expect(x).toBe(56 * TILE_SIZE);
  });
});

describe('drawing a painting', () => {
  const terrain = fitPaintedTerrain(picture(56 * 64, 18 * 64), 56, 18, cut)!;
  const draw = (camX: number, camY: number, viewW: number) => {
    const calls: { x: number; y: number; w: number; h: number }[] = [];
    drawPaintedTerrain(
      {
        drawImage: (_image: unknown, x: number, y: number, w: number, h: number) =>
          calls.push({ x, y, w, h }),
      } as unknown as CanvasRenderingContext2D,
      terrain,
      camX,
      camY,
      viewW,
    );
    return calls;
  };

  it('draws only the strips in view', () => {
    // Strips are 256 world units wide; a 256-wide view at 0 shows one.
    expect(draw(0, 0, 256)).toEqual([{ x: 0, y: 0, w: 256, h: 288 }]);
    expect(draw(300, 0, 256).map((c) => c.x)).toEqual([-44, 212]);
    expect(draw(5000, 0, 256)).toEqual([]);
  });

  it('keeps neighbouring strips touching at any camera position', () => {
    for (const camX of [0.2, 100.5, 250.49, 333.7]) {
      const calls = draw(camX, 37.6, 400);
      for (let i = 1; i < calls.length; i++)
        expect(calls[i]!.x).toBe(calls[i - 1]!.x + calls[i - 1]!.w);
      for (const call of calls) expect(call.y).toBe(Math.round(-37.6));
    }
  });

  it('draws the painting smoothed and puts the pixel-art setting back', () => {
    const during: [boolean, string][] = [];
    const ctx = {
      imageSmoothingEnabled: false,
      imageSmoothingQuality: 'low',
      drawImage() {
        during.push([this.imageSmoothingEnabled, this.imageSmoothingQuality]);
      },
    };
    drawPaintedTerrain(ctx as unknown as CanvasRenderingContext2D, terrain, 300, 0, 256);
    expect(during).toEqual([
      [true, 'high'],
      [true, 'high'],
    ]);
    expect(ctx.imageSmoothingEnabled).toBe(false);
    expect(ctx.imageSmoothingQuality).toBe('low');
  });
});

type Game = GameInstance & {
  levelIndex: number;
  paintedTerrain: PaintedTerrain | null;
  decorations: unknown[];
  grid: { cols: number; rows: number; kind(x: number, y: number): string };
  tileCanvasAt(tx: number, ty: number, frameIx: number): unknown;
  solidAutotiles: { frame(): unknown } | null;
  platformAutotiles: { frame(): unknown } | null;
  levelClear(): void;
  enterBoss(withCard: boolean): void;
};

function game(spec: PlatformerSpec, terrain?: PaintedTerrainSource): Game {
  // The default cutter draws each strip to its own canvas.
  vi.stubGlobal('document', {
    createElement: () => ({
      width: 0,
      height: 0,
      getContext: () => ({ drawImage: () => undefined }),
    }),
  });
  const made = createPlatformer2Game(
    { ...stubEngine(spec), platformerPoses: null, platformerRunInbetweens: null } as EngineContext,
    spec,
    { manifest: BUILTIN_HERO_MANIFEST, sheet: {} as CanvasImageSource, scale: 1 },
    terrain,
  ) as unknown as Game;
  made.start();
  // Stand-in tile art, so a drawn tile can be told from a skipped one.
  made.solidAutotiles = { frame: () => 'solid tile' };
  made.platformAutotiles = { frame: () => 'platform tile' };
  return made;
}

/** The first cell of a kind in the current level. */
function cellOf(g: Game, kind: string): [number, number] {
  for (let y = 0; y < g.grid.rows; y++)
    for (let x = 0; x < g.grid.cols; x++) if (g.grid.kind(x, y) === kind) return [x, y];
  throw new Error(`no ${kind} cell`);
}

describe('the platformer with painted terrain', () => {
  const spec = goldenPlatformerSpec();
  const level = (ix: number) => spec.levels[ix]!;
  const fits = (ix: number, pixelsPerTile = 32) =>
    picture(level(ix).tiles[0]!.length * pixelsPerTile, level(ix).tiles.length * pixelsPerTile);

  it('draws tiles when the game has no painting', () => {
    const g = game(spec);
    expect(g.paintedTerrain).toBeNull();
    expect(g.tileCanvasAt(...cellOf(g, 'solid'), 0)).toBe('solid tile');
    expect(g.tileCanvasAt(...cellOf(g, 'platform'), 0)).toBe('platform tile');
  });

  it('uses a painting of the level in place of ground and platform tiles only', () => {
    const g = game(spec, (ix) => (ix === 0 ? fits(0) : null));
    expect(g.paintedTerrain?.pixelsPerTile).toBe(32);
    expect(g.decorations).toEqual([]);
    expect(g.tileCanvasAt(...cellOf(g, 'solid'), 0)).toBeNull();
    expect(g.tileCanvasAt(...cellOf(g, 'platform'), 0)).toBeNull();
    // What the player acts on still comes from its own art.
    const tiles = (g as unknown as { tileCanvases: Map<string, unknown[]> }).tileCanvases;
    tiles.set('hazard', ['hazard tile']);
    expect(g.tileCanvasAt(...cellOf(g, 'hazard'), 0)).toBe('hazard tile');
  });

  it('draws no hazard tile over a painting that holds the hazards, which still hurt', () => {
    const g = game(spec, (ix) => (ix === 0 ? { ...fits(0), hazards: true } : null));
    expect(g.paintedTerrain?.hazards).toBe(true);
    const tiles = (g as unknown as { tileCanvases: Map<string, unknown[]> }).tileCanvases;
    tiles.set('hazard', ['hazard tile']);
    tiles.set('checkpoint', ['checkpoint tile']);
    const hazard = cellOf(g, 'hazard');
    expect(g.tileCanvasAt(...hazard, 0)).toBeNull();
    // The cell is still a hazard to the game: only its picture changed.
    expect(g.grid.kind(...hazard)).toBe('hazard');
    expect(g.tileCanvasAt(...cellOf(g, 'checkpoint'), 0)).toBe('checkpoint tile');
  });

  it('reads the painting again at each level start and draws tiles where there is none', () => {
    const asked: number[] = [];
    const g = game(spec, (ix) => {
      asked.push(ix);
      return ix === 0 ? fits(0, 64) : null;
    });
    expect(g.paintedTerrain?.pixelsPerTile).toBe(64);
    g.levelClear();
    expect(g.levelIndex).toBe(1);
    expect(asked).toEqual([0, 1]);
    expect(g.paintedTerrain).toBeNull();
    // The level start resolved its tile art again; put the stand-in back.
    g.solidAutotiles = { frame: () => 'solid tile' };
    expect(g.tileCanvasAt(...cellOf(g, 'solid'), 0)).toBe('solid tile');
  });

  it('draws tiles when the painting is not the shape of the level', () => {
    const g = game(spec, () => picture(2048, 1152));
    expect(g.paintedTerrain).toBeNull();
    expect(g.tileCanvasAt(...cellOf(g, 'solid'), 0)).toBe('solid tile');
  });

  it('draws the boss arena’s own painting in the boss room, and its tiles without one', () => {
    const arena = platformerBossArena(spec);
    const room = picture(arena.tiles[0]!.length * 48, arena.tiles.length * 48);
    const asked: number[] = [];
    const g = game(spec, (ix) => {
      asked.push(ix);
      return ix === PLATFORMER2_BOSS_TERRAIN_INDEX ? { ...room, hazards: true } : fits(ix);
    });
    g.enterBoss(false);
    expect(asked.at(-1)).toBe(PLATFORMER2_BOSS_TERRAIN_INDEX);
    expect([g.grid.cols, g.grid.rows]).toEqual([arena.tiles[0]!.length, arena.tiles.length]);
    expect(g.paintedTerrain?.pixelsPerTile).toBe(48);
    expect(g.paintedTerrain?.hazards).toBe(true);
    g.solidAutotiles = { frame: () => 'solid tile' };
    expect(g.tileCanvasAt(...cellOf(g, 'solid'), 0)).toBeNull();

    // A level's painting is not the room's: tiles, as before.
    const tiled = game(spec, (ix) => fits(Math.min(ix, 2)));
    expect(tiled.paintedTerrain).not.toBeNull();
    tiled.enterBoss(false);
    expect(tiled.paintedTerrain).toBeNull();
    tiled.solidAutotiles = { frame: () => 'solid tile' };
    expect(tiled.tileCanvasAt(...cellOf(tiled, 'solid'), 0)).toBe('solid tile');
  });
});
