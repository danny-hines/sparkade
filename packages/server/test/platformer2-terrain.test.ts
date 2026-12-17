// platformer2 painted terrain (platformer2.terrain: painted) and shaped ground
// (platformer2.shapedGround): a level's ground and platforms painted as one
// picture by an image model, on ground that rises and falls. Mock mode: the
// mock provider paints its own pictures, nothing is sent.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadGolden } from '@sparkade/generation';
import {
  archetypes,
  compilePlatformerEncounterRoute,
  platformerStyleExample,
} from '@sparkade/archetypes';
import {
  PLATFORMER2_TERRAIN_ROLES,
  paintedTerrainHasHazards,
  platformer2TerrainPaintsHazards,
  type JobRecord,
  type PlatformerEncounterRoute,
  type PlatformerSpec,
} from '@sparkade/shared';
import { GameAssetWorkspace, readGameAssetManifest } from '../src/assets/manifest';
import { platformer2GenerationEstimate } from '../src/pipeline/generation-estimate';
import {
  shapePlatformer2Ground,
  PLATFORMER2_SHAPED_FLOOR,
} from '../src/pipeline/platformer2-relief';
import {
  assertPlatformer2Settings,
  platformer2ShapedGround,
  platformer2Terrain,
  platformer2TerrainImageModel,
  platformer2TerrainImageSize,
  resolvedPlatformer2Settings,
} from '../src/pipeline/platformer2-settings';
import * as terrain from '../src/pipeline/platformer2-terrain';
import {
  MOCK_TERRAIN_MODEL,
  PLATFORMER2_TERRAIN_PROMPT_VERSION,
  TERRAIN_SIZES,
  TERRAIN_STRIP_OVERLAP,
  TERRAIN_LIMITS,
  cutTerrainLayer,
  terrainLimits,
  isTerrainRole,
  mockTerrainAnswer,
  paintPlatformer2Terrain,
  prepareTerrainPainting,
  terrainBlockPicture,
  terrainCallRole,
  terrainCells,
  terrainLayout,
  terrainProblem,
  terrainPrompt,
} from '../src/pipeline/platformer2-terrain';
import { GenerationRunner } from '../src/pipeline/runner';
import { SseHub } from '../src/pipeline/sse';
import {
  GOOGLE_IMAGE_URL,
  editImageWith,
  googleImageCost,
  parseImageEditModel,
  terrainPaintExpectedCost,
} from '../src/providers/image-edit';
import { ConfigStore, defaultConfig } from '../src/storage/config';
import { Db } from '../src/storage/db';
import { GameFiles } from '../src/storage/files';

const cleanup: (() => void)[] = [];
beforeEach(() => {
  vi.stubEnv('SPARKADE_PROVIDER', 'mock');
  vi.stubEnv('SPARKADE_MOCK_FAST', '1');
  vi.stubEnv('SPARKADE_PLATFORMER2_GENERATION', '1');
  vi.stubEnv('SPARKADE_PLATFORMER2_OPEN_EARLY', '');
  vi.stubEnv('SPARKADE_PLATFORMER2_MUSIC', 'composed');
  vi.stubEnv('SPARKADE_PLATFORMER2_SHAPED_GROUND', '');
  vi.stubEnv('SPARKADE_PLATFORMER2_TERRAIN', '');
  vi.stubEnv('SPARKADE_PLATFORMER2_TERRAIN_IMAGE_MODEL', '');
  vi.stubEnv('SPARKADE_PLATFORMER2_TERRAIN_IMAGE_SIZE', '');
  vi.stubEnv('SPARKADE_BODY_LIBRARY', '');
  vi.stubEnv('SPARKADE_MOCK_IMAGE_DELAY', '');
  vi.stubEnv('SPARKADE_MOCK_TEXT_DELAY', '');
});
afterEach(() => {
  while (cleanup.length) cleanup.pop()!();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const route: PlatformerEncounterRoute = {
  orientation: 'horizontal',
  direction: 'right',
  sections: (
    ['bounce-run', 'high-low', 'stepped-route', 'bounce-run', 'high-low', 'stepped-route'] as const
  ).map((pattern, i) => ({
    pattern,
    variant: 0,
    challenge: i === 0 ? 'introduce' : i === 5 ? 'test' : 'develop',
    enemy: i % 2 ? 'walker' : 'none',
    reward: 'coins',
  })),
};
/** A compiled level of 160 tiles by 18 with pits, steps and platforms. */
const level = compilePlatformerEncounterRoute({ ...route, relief: [0, 2, 3, 1, 2, 4] });
const cells = terrainCells(level);
const world = {
  title: 'Greenhouse Bounce',
  tagline: 'Bounce the giant weeds out of your greenhouse!',
  levelLook: 'Rich soil beds under clipped moss; weathered planting shelves.',
  backdrop: 'hills',
  palette: ['#14261c', '#3a6b3e'],
};

describe('the shaped ground and painted terrain settings', () => {
  it('are off, tiles, Nano Banana 3 and 2K by default', () => {
    expect(platformer2ShapedGround({}, {})).toBe(false);
    expect(platformer2Terrain({}, {})).toBe('tiles');
    expect(platformer2TerrainImageModel({}, {}).id).toBe('google:gemini-nano-banana-3');
    expect(platformer2TerrainImageSize({}, {})).toBe('2K');
    expect(resolvedPlatformer2Settings({}, {})).toMatchObject({
      shapedGround: false,
      terrain: 'tiles',
      terrainImageModel: 'google:gemini-nano-banana-3',
      terrainImageSize: '2K',
    });
  });

  it('read the environment over the config', () => {
    const config = {
      platformer2: {
        shapedGround: true,
        terrain: 'painted' as const,
        terrainImageModel: 'openrouter:some/painter',
        terrainImageSize: '4K' as const,
      },
    };
    expect(platformer2ShapedGround(config, {})).toBe(true);
    expect(platformer2Terrain(config, {})).toBe('painted');
    expect(platformer2TerrainImageModel(config, {}).id).toBe('openrouter:some/painter');
    expect(platformer2TerrainImageSize(config, {})).toBe('4K');
    const env = {
      SPARKADE_PLATFORMER2_SHAPED_GROUND: '0',
      SPARKADE_PLATFORMER2_TERRAIN: 'tiles',
      SPARKADE_PLATFORMER2_TERRAIN_IMAGE_MODEL: 'google:gemini-nano-banana-3',
      SPARKADE_PLATFORMER2_TERRAIN_IMAGE_SIZE: '2K',
    };
    expect(platformer2ShapedGround(config, env)).toBe(false);
    expect(platformer2Terrain(config, env)).toBe('tiles');
    expect(platformer2TerrainImageModel(config, env).id).toBe('google:gemini-nano-banana-3');
    expect(platformer2TerrainImageSize(config, env)).toBe('2K');
  });

  it('stop the server at start on a value they do not know', () => {
    expect(() => platformer2Terrain({}, { SPARKADE_PLATFORMER2_TERRAIN: 'oil' })).toThrow(
      /SPARKADE_PLATFORMER2_TERRAIN must be one of tiles, painted/,
    );
    expect(() =>
      assertPlatformer2Settings({ platformer2: { terrainImageSize: '8K' as never } }, {}),
    ).toThrow(/platformer2\.terrainImageSize must be one of 2K, 4K/);
    expect(() =>
      assertPlatformer2Settings({ platformer2: { terrainImageModel: 'nano-banana' } }, {}),
    ).toThrow(/platformer2\.terrainImageModel: an image model is written/);
    expect(() =>
      assertPlatformer2Settings({ platformer2: { shapedGround: 'yes' as never } }, {}),
    ).toThrow(/platformer2\.shapedGround must be true or false/);
  });

  it('add three paintings to the estimate only when levels are painted and the key is set', () => {
    const base = defaultConfig();
    const painted = { ...base, platformer2: { terrain: 'painted' as const } };
    const big = {
      ...base,
      platformer2: { terrain: 'painted' as const, terrainImageSize: '4K' as const },
    };
    const usd = (config: typeof base, env: Record<string, string>) =>
      platformer2GenerationEstimate(config, true, false, env).usd!;
    const key = { GEMINI_API_KEY: 'test-key' };
    expect(usd(painted, key) - usd(base, key)).toBeCloseTo(3 * (0.0504 + 0.02), 6);
    expect(usd(big, key) - usd(base, key)).toBeCloseTo(3 * (0.113 + 0.02), 6);
    // No key, or the mock provider: nothing is painted, so nothing is added.
    expect(usd(painted, {})).toBeCloseTo(usd(base, {}), 6);
    expect(usd(painted, { ...key, SPARKADE_PROVIDER: 'mock' })).toBeCloseTo(
      usd(base, { ...key, SPARKADE_PROVIDER: 'mock' }),
      6,
    );
    expect(
      terrainPaintExpectedCost(parseImageEditModel('openrouter:some/painter'), '2K'),
    ).toBeNull();
  });
});

describe('laying a level out in one picture', () => {
  it('reads ground, platforms, hazards and air from the level, with checkpoints as air', () => {
    const got = terrainCells({
      tiles: ['..C.', '=..!', '#I><'],
      legend: {
        '#': 'solid',
        '=': 'platform',
        '!': 'hazard',
        C: 'checkpoint',
        I: 'ice',
        '>': 'conveyorRight',
        '<': 'conveyorLeft',
      },
    });
    expect(got).toEqual(['....', '=..!', '####']);
    // A hazard is its own cells: the pit's air over it stays air.
    expect(
      terrainCells({
        tiles: ['#...#.', '#...#.', '#.!!#!', '######'],
        legend: { '#': 'solid', '!': 'hazard' },
      }),
    ).toEqual(['#...#.', '#...#.', '#.!!#!', '######']);
  });

  it('cuts a long level into two strips that fill a 2K picture, and twice the detail at 4K', () => {
    const at2k = terrainLayout(cells, '2K')!;
    expect(at2k).toMatchObject({ ...TERRAIN_SIZES['2K'], cols: 160, rows: 18 });
    expect(at2k.strips).toHaveLength(2);
    expect(at2k.strips[0]!.from).toBe(0);
    expect(at2k.strips[1]!.to).toBe(160);
    // The strips share the columns either side of the cut, near the middle.
    expect(at2k.strips[0]!.to - at2k.strips[1]!.from).toBe(2 * TERRAIN_STRIP_OVERLAP);
    expect(Math.abs(at2k.strips[0]!.to - TERRAIN_STRIP_OVERLAP - 80)).toBeLessThanOrEqual(3);
    expect(at2k.tile).toBeGreaterThanOrEqual(31);
    for (const strip of at2k.strips) {
      // Inside the picture, with black around it.
      expect(strip.x).toBeGreaterThanOrEqual(at2k.tile / 2);
      expect(strip.x + (strip.to - strip.from) * at2k.tile).toBeLessThanOrEqual(
        at2k.width - at2k.tile / 2,
      );
      expect(strip.y).toBeGreaterThanOrEqual(at2k.tile / 2);
      expect(strip.y + 18 * at2k.tile).toBeLessThanOrEqual(at2k.height - at2k.tile / 2);
    }
    // One black row of tiles between the strips.
    expect(at2k.strips[1]!.y - at2k.strips[0]!.y).toBe(19 * at2k.tile);
    const at4k = terrainLayout(cells, '4K')!;
    expect(at4k.tile).toBeGreaterThanOrEqual(at2k.tile * 2);
    expect(at4k.strips.map((s) => [s.from, s.to])).toEqual(at2k.strips.map((s) => [s.from, s.to]));
  });

  it('moves the cut beside a pit when one is within reach', () => {
    const rows = Array.from({ length: 18 }, (_, y) =>
      Array.from({ length: 144 }, (_, x) => (y >= 16 && x !== 73 && x !== 74 ? '#' : '.')).join(''),
    );
    const layout = terrainLayout(rows, '2K')!;
    // An even split is at column 72; the pit is columns 73 and 74.
    expect([73, 75]).toContain(layout.strips[0]!.to - TERRAIN_STRIP_OVERLAP);
  });

  it('has no layout for a tower, which keeps its tiles', () => {
    expect(
      terrainLayout(
        Array.from({ length: 64 }, () => '#'.repeat(32)),
        '2K',
      ),
    ).toBeNull();
    expect(terrainLayout([], '2K')).toBeNull();
  });

  it('draws the blocks: black sheet, magenta air, grey ground with a pale top, blue slabs', async () => {
    const layout = terrainLayout(cells, '2K')!;
    const picture = await terrainBlockPicture(cells, layout);
    const { data, info } = await sharp(picture)
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    expect([info.width, info.height]).toEqual([2720, 1530]);
    const strip = layout.strips[0]!;
    const { tile } = layout;
    const at = (tx: number, ty: number, fx = 0.5, fy = 0.5) => {
      const x = Math.round(strip.x + (tx + fx) * tile);
      const y = Math.round(strip.y + (ty + fy) * tile);
      return [...data.subarray((y * info.width + x) * 3, (y * info.width + x) * 3 + 3)];
    };
    expect([...data.subarray(0, 3)]).toEqual([0, 0, 0]);
    const find = (ch: string, above?: string) => {
      for (let ty = 1; ty < 18; ty++)
        for (let tx = 0; tx < strip.to; tx++)
          if (cells[ty]![tx] === ch && (!above || cells[ty - 1]![tx] === above)) return [tx, ty];
      throw new Error(`no ${ch} in the first strip`);
    };
    const [gx, gy] = find('#', '.') as [number, number];
    expect(at(gx, gy, 0.5, 0.05)).toEqual([0xd0, 0xd0, 0xd0]);
    expect(at(gx, gy, 0.5, 0.7)).toEqual([0x7a, 0x7a, 0x7a]);
    expect(at(gx, gy - 1)).toEqual([255, 0, 255]);
    const [px, py] = find('=') as [number, number];
    expect(at(px, py, 0.5, 0.3)).toEqual([0x2f, 0x6b, 0xff]);
    expect(at(px, py, 0.5, 0.85)).toEqual([255, 0, 255]);
  });
});

describe('the paint prompt', () => {
  it('tells the painter about the strips and the world, and to keep the silhouette', () => {
    const layout = terrainLayout(cells, '2K')!;
    const prompt = terrainPrompt(world, layout);
    expect(prompt).toContain('TWO SEPARATE STRIPS');
    expect(prompt).toContain('Greenhouse Bounce: Bounce the giant weeds out of your greenhouse!');
    expect(prompt).toContain(
      'The look of this stage: Rich soil beds under clipped moss; weathered planting shelves.',
    );
    // A level's name and its gameplay summary are not sent: one leaves the
    // painter guessing, the other names things that must not be painted.
    expect(prompt).not.toContain('Stage "');
    expect(prompt).not.toContain('What happens there');
    expect(terrainPrompt({ ...world, levelLook: undefined }, layout)).not.toContain(
      'The look of this stage',
    );
    expect(prompt).toContain('keep the ground cover LOW');
    // Hazards are spoken of only for a level that has them.
    expect(prompt).not.toContain('striped');
    const withHazards = terrainPrompt(world, layout, true);
    expect(withHazards).toContain('Blocks striped yellow and black are deadly hazards.');
    expect(withHazards).toContain('PAINT EACH STRIPED BLOCK AS A SMALL DEADLY HAZARD');
    expect(prompt).toContain('KEEP THE SILHOUETTE EXACTLY');
    expect(prompt).toContain('KEEP ALL EMPTY AIR FLAT PURE MAGENTA');
    const single = terrainPrompt(world, { ...layout, strips: [layout.strips[0]!] });
    expect(single).toContain('as one strip');
    expect(single).not.toContain('SEPARATE STRIPS');
  });

  it('asks for a painting and never for pixel art', () => {
    // Asked for pixel art the model draws imitation pixels several real
    // pixels wide and wastes the picture; see TERRAIN_STYLE.
    const prompt = terrainPrompt(world, terrainLayout(cells, '2K')!);
    expect(prompt).toContain('hand-painted digital illustration');
    expect(prompt).toContain('This is NOT pixel art');
    expect(prompt).not.toMatch(/16-bit|SNES|pixel clusters/);
  });

  it('tells the painter the strips show a stretch twice, to be painted alike', () => {
    const prompt = terrainPrompt(world, terrainLayout(cells, '2K')!);
    expect(prompt).toContain(`last ${2 * TERRAIN_STRIP_OVERLAP} columns again`);
    expect(prompt).toContain('paint it the same way both times');
  });

  it('gives a painting a different identity for another model, size, world or level', async () => {
    const make = (over: Partial<Parameters<typeof prepareTerrainPainting>[0]> = {}) =>
      prepareTerrainPainting({ level, world, size: '2K', model: 'google:a', ...over });
    const base = (await make())!;
    expect((await make())!.promptSha256).toBe(base.promptSha256);
    const others = await Promise.all([
      make({ model: 'google:b' }),
      make({ size: '4K' }),
      make({ world: { ...world, levelLook: 'Dry cracked clay; rusty wire shelves.' } }),
      make({ level: compilePlatformerEncounterRoute(route) }),
    ]);
    expect(new Set([base, ...others].map((p) => p!.promptSha256)).size).toBe(5);
    // Nothing to paint, or no layout: no painting.
    expect(await make({ level: { tiles: ['....'], legend: {} } })).toBeNull();
    expect(
      await make({
        level: {
          tiles: Array.from({ length: 64 }, () => '#'.repeat(32)),
          legend: { '#': 'solid' },
        },
      }),
    ).toBeNull();
  });

  it('says which stored paintings hold their hazards, by the prompt version they were made with', () => {
    expect(PLATFORMER2_TERRAIN_PROMPT_VERSION).toBe('platformer2-terrain-v5');
    expect(paintedTerrainHasHazards(PLATFORMER2_TERRAIN_PROMPT_VERSION)).toBe(true);
    expect(paintedTerrainHasHazards('platformer2-terrain-v4')).toBe(false);
    expect(paintedTerrainHasHazards('mock')).toBe(false);
    expect(paintedTerrainHasHazards(undefined)).toBe(false);
    const painting = (role: string, promptVersion: string) => ({ role, promptVersion });
    expect(
      platformer2TerrainPaintsHazards([
        painting('platformer2TerrainLevel1', 'platformer2-terrain-v5'),
        painting('platformer2TerrainLevel2', 'platformer2-terrain-v5'),
        painting('platformerBackdropLevel1', 'anything'),
      ]),
    ).toBe(true);
    // One older painting among them: the game draws its hazard tiles.
    expect(
      platformer2TerrainPaintsHazards([
        painting('platformer2TerrainLevel1', 'platformer2-terrain-v5'),
        painting('platformer2TerrainLevel2', 'platformer2-terrain-v4'),
      ]),
    ).toBe(false);
    expect(platformer2TerrainPaintsHazards([])).toBe(false);
  });

  it('names its calls by level', () => {
    expect(terrainCallRole(0)).toBe('platformer2-terrain-level-1');
    expect(isTerrainRole(terrainCallRole(2))).toBe(true);
    expect(isTerrainRole('hero-board-1')).toBe(false);
  });
});

describe('cutting a painting back into the level', () => {
  const layout = terrainLayout(cells, '2K')!;
  const blocks = terrainBlockPicture(cells, layout);
  /** The mock painting with its pixels changed by `change`. */
  const changed = async (change: (data: Buffer, width: number, height: number) => void) => {
    const { data, info } = await sharp(await mockTerrainAnswer(await blocks))
      .raw()
      .toBuffer({ resolveWithObject: true });
    change(data, info.width, info.height);
    return sharp(data, { raw: { width: info.width, height: info.height, channels: 3 } })
      .png()
      .toBuffer();
  };

  it('keeps a painting that held to the blocks: one transparent picture of the whole level', async () => {
    const { layer, checks } = await cutTerrainLayer(
      cells,
      layout,
      await mockTerrainAnswer(await blocks),
    );
    expect(checks).toEqual({
      airPaintedPct: 0,
      blocksBarePct: 0,
      topsLostPct: 0,
      topOffsetMedian64ths: 0,
      topsLow64ths: 0,
      topsHigh64ths: 0,
      platformsRawPct: 0,
      hazardsUnpaintedPct: 0,
      hazardPitCutPct: 0,
      hazardBlendPct: 0,
    });
    expect(terrainProblem(checks)).toBeNull();
    const { data, info } = await sharp(layer).raw().toBuffer({ resolveWithObject: true });
    expect([info.width, info.height, info.channels]).toEqual([
      160 * layout.tile,
      18 * layout.tile,
      4,
    ]);
    const alpha = (tx: number, ty: number, fy = 0.3) =>
      data[
        (Math.round((ty + fy) * layout.tile) * info.width + Math.round((tx + 0.5) * layout.tile)) *
          4 +
          3
      ];
    for (let ty = 0; ty < 18; ty++)
      for (let tx = 0; tx < 160; tx += 3) {
        const ch = cells[ty]![tx]!;
        if (ch !== '.') expect(alpha(tx, ty), `${tx},${ty}`).toBe(255);
        else if (cells[ty + 1]?.[tx] === '.' || ty === 17)
          // Air with air below it: nothing painted.
          expect(alpha(tx, ty), `${tx},${ty}`).toBe(0);
      }
  });

  describe('where two strips meet', () => {
    // The second strip repainted: a flat colour, but for one upright band of
    // the shared stretch left exactly as the first strip painted it.
    const second = () => layout.strips[1]!;
    const sharedPx = () => (layout.strips[0]!.to - second().from) * layout.tile;
    const recoloured = (band?: [number, number]) =>
      changed((data, width) => {
        const strip = second();
        for (let y = strip.y; y < strip.y + 18 * layout.tile; y++)
          for (let x = 0; x < (strip.to - strip.from) * layout.tile; x++) {
            if (band && x >= band[0] && x < band[1]) continue;
            const i = (y * width + strip.x + x) * 3;
            const [r, g, b] = [data[i]!, data[i + 1]!, data[i + 2]!];
            if ((r === 255 && g === 0 && b === 255) || r + g + b < 60) continue;
            // The mock's hazard keeps its own paint: one painted like the
            // ground beside it is refused, which is not what is tested here.
            if (r > 180 && g < 80 && b < 60) continue;
            data[i] = 30;
            data[i + 1] = 60;
            data[i + 2] = 200;
          }
      });
    /** For each pixel row of ground in the shared stretch, the first x (in
     * the second strip's pixels) painted the second strip's colour. */
    const joinOf = async (answer: Buffer) => {
      const { layer, checks } = await cutTerrainLayer(cells, layout, answer);
      expect(terrainProblem(checks)).toBeNull();
      const { data, info } = await sharp(layer).raw().toBuffer({ resolveWithObject: true });
      const left = second().from * layout.tile;
      const joins: number[] = [];
      for (let y = 0; y < info.height; y += 5) {
        const px = (x: number) => (y * info.width + left + x) * 4;
        const ch = (x: number) =>
          cells[Math.floor(y / layout.tile)]![second().from + Math.floor(x / layout.tile)];
        // Rows that are ground right across the shared stretch.
        if (ch(0) !== '#' || ch(sharedPx() - 1) !== '#' || ch(sharedPx() / 2) !== '#') continue;
        // Past the top band and the fringe of the tile.
        if (y % layout.tile < layout.tile / 2) continue;
        let x = 0;
        while (x < sharedPx() && data[px(x) + 2]! < 190) x++;
        // No gap anywhere along the row.
        for (let at = 0; at < sharedPx(); at++) expect(data[px(at) + 3], `${at},${y}`).toBe(255);
        // Everything from the join on is the second strip's.
        for (let at = x + layout.tile / 4; at < sharedPx(); at += 3)
          expect(data[px(at) + 2], `${at},${y}`).toBeGreaterThanOrEqual(190);
        joins.push(x);
      }
      expect(joins.length).toBeGreaterThan(5);
      return joins;
    };

    it('joins them inside the stretch both painted, away from its ends', async () => {
      for (const x of await joinOf(await recoloured())) {
        expect(x).toBeGreaterThanOrEqual(layout.tile / 2);
        expect(x).toBeLessThanOrEqual(sharedPx() - layout.tile / 2);
      }
    });

    it('runs the join where the two paintings agree', async () => {
      // They agree only in a band a third of a tile wide, off centre.
      const from = Math.round(sharedPx() * 0.3);
      const to = from + Math.round(layout.tile / 3);
      for (const x of await joinOf(await recoloured([from, to]))) {
        expect(x).toBeGreaterThanOrEqual(from - 2);
        expect(x).toBeLessThanOrEqual(to + Math.round(layout.tile / 4));
      }
    });
  });

  it('takes an answer of another size as the same picture', async () => {
    const small = await sharp(await mockTerrainAnswer(await blocks))
      .resize(1360, 765, { kernel: 'nearest' })
      .png()
      .toBuffer();
    const { checks } = await cutTerrainLayer(cells, layout, small);
    expect(terrainProblem(checks)).toBeNull();
  });

  it('refuses a painting with scenery in the air', async () => {
    const answer = await changed((data) => {
      for (let i = 0; i < data.length; i += 3)
        if (data[i] === 255 && data[i + 1] === 0 && data[i + 2] === 255) {
          data[i] = 90;
          data[i + 1] = 150;
          data[i + 2] = 220;
        }
    });
    const { checks } = await cutTerrainLayer(cells, layout, answer);
    expect(checks.airPaintedPct).toBeGreaterThan(90);
    expect(terrainProblem(checks)).toMatch(/painted the air/);
  });

  it('refuses a painting that left a platform as the blockout’s blue slab', async () => {
    const tile = layout.tile;
    const strip = layout.strips[0]!;
    // The first platform cell in the first strip, put back as it was sent.
    let at: { tx: number; ty: number } | null = null;
    for (let ty = 0; ty < cells.length && !at; ty++)
      for (let tx = strip.from; tx < strip.to && !at; tx++)
        if (cells[ty]![tx] === '=') at = { tx, ty };
    expect(at).not.toBeNull();
    const answer = await changed((data, width) => {
      for (let y = at!.ty * tile; y < at!.ty * tile + Math.round(0.625 * tile); y++)
        for (let x = (at!.tx - strip.from) * tile; x < (at!.tx - strip.from + 1) * tile; x++) {
          const i = ((strip.y + y) * width + strip.x + x) * 3;
          data[i] = 0x2f;
          data[i + 1] = 0x6b;
          data[i + 2] = 0xff;
        }
    });
    const { checks } = await cutTerrainLayer(cells, layout, answer);
    // Painted, as far as the bare check can tell; the game would show a blue bar.
    expect(checks.blocksBarePct).toBe(0);
    expect(checks.platformsRawPct).toBeGreaterThan(0);
    expect(terrainProblem(checks)).toMatch(/left a platform unpainted/);
  });

  it('keeps a painted hazard in the level’s picture, and refuses one left striped or left as air', async () => {
    const tile = layout.tile;
    const strip = layout.strips[0]!;
    let at: { tx: number; ty: number } | null = null;
    for (let ty = 0; ty < cells.length && !at; ty++)
      for (let tx = strip.from; tx < strip.to && !at; tx++)
        if (cells[ty]![tx] === '!') at = { tx, ty };
    expect(at).not.toBeNull();
    // Sent as a striped block.
    const sent = await sharp(await blocks)
      .raw()
      .toBuffer({ resolveWithObject: true });
    const sentAt = (x: number, y: number) => {
      const i = ((strip.y + y) * sent.info.width + strip.x + x) * sent.info.channels;
      return [sent.data[i], sent.data[i + 1], sent.data[i + 2]];
    };
    const cx = (at!.tx - strip.from) * tile + Math.round(tile / 2);
    // Warning stripes: a good share of the cell is the stripes' yellow.
    let yellow = 0;
    for (let y = 0; y < tile; y++)
      for (let x = 0; x < tile; x++) {
        const [r, g, b] = sentAt((at!.tx - strip.from) * tile + x, at!.ty * tile + y);
        if (r! > 225 && g! > 180 && b! < 40) yellow++;
      }
    expect(yellow / (tile * tile)).toBeGreaterThan(0.3);
    expect(cx).toBeGreaterThan(0);
    // The mock paints it: kept, opaque, in the layer.
    const good = await cutTerrainLayer(cells, layout, await mockTerrainAnswer(await blocks));
    expect(good.checks.hazardsUnpaintedPct).toBe(0);
    const layer = await sharp(good.layer).raw().toBuffer({ resolveWithObject: true });
    expect(
      layer.data[
        ((at!.ty * tile + Math.round(tile / 2)) * layer.info.width +
          at!.tx * tile +
          Math.round(tile / 2)) *
          4 +
          3
      ],
    ).toBe(255);
    // Every hazard cell put back to the blockout's stripes, then to air.
    const fill = (rgb: [number, number, number] | null) =>
      changed((data, width) => {
        for (const part of layout.strips)
          cells.forEach((row, ty) => {
            for (let tx = part.from; tx < part.to; tx++) {
              if (row[tx] !== '!') continue;
              for (let y = ty * tile; y < (ty + 1) * tile; y++)
                for (let x = (tx - part.from) * tile; x < (tx - part.from + 1) * tile; x++) {
                  const i = ((part.y + y) * width + part.x + x) * 3;
                  const from = ((part.y + y) * sent.info.width + part.x + x) * sent.info.channels;
                  data[i] = rgb ? rgb[0] : sent.data[from]!;
                  data[i + 1] = rgb ? rgb[1] : sent.data[from + 1]!;
                  data[i + 2] = rgb ? rgb[2] : sent.data[from + 2]!;
                }
            }
          });
      });
    for (const rgb of [null, [255, 0, 255]] as ([number, number, number] | null)[]) {
      const { checks } = await cutTerrainLayer(cells, layout, await fill(rgb));
      expect(checks.hazardsUnpaintedPct).toBe(100);
      expect(terrainProblem(checks)).toMatch(/left a hazard unpainted/);
    }
    // The ground beside the hazard painted away to air: the pit drawn wider
    // than it is.
    expect(good.checks.hazardPitCutPct).toBe(0);
    const widened = await cutTerrainLayer(
      cells,
      layout,
      await changed((data, width) => {
        for (const part of layout.strips)
          cells.forEach((row, ty) => {
            for (let tx = part.from; tx < part.to; tx++) {
              if (row[tx] !== '#' || !(row[tx - 1] === '!' || row[tx + 1] === '!')) continue;
              for (let y = ty * tile; y < (ty + 1) * tile; y++)
                for (let x = (tx - part.from) * tile; x < (tx - part.from + 1) * tile; x++) {
                  const i = ((part.y + y) * width + part.x + x) * 3;
                  data[i] = 255;
                  data[i + 1] = 0;
                  data[i + 2] = 255;
                }
            }
          });
      }),
    );
    expect(widened.checks.hazardPitCutPct).toBeGreaterThan(5);
    expect(terrainProblem(widened.checks)).toMatch(/widened a hazard pit/);
    // The hazard painted on over the ground beside it: those ground cells
    // given the hazard's own paint.
    expect(good.checks.hazardBlendPct).toBe(0);
    const spread = await cutTerrainLayer(
      cells,
      layout,
      await changed((data, width) => {
        for (const part of layout.strips)
          cells.forEach((row, ty) => {
            for (let tx = part.from; tx < part.to; tx++) {
              // The nearest hazard cell within two tiles, if any.
              const from = [tx - 1, tx + 1, tx - 2, tx + 2].find((x) => row[x] === '!') ?? -1;
              if (row[tx] !== '#' || from < part.from || from >= part.to) continue;
              for (let y = ty * tile; y < (ty + 1) * tile; y++)
                for (let x = 0; x < tile; x++) {
                  const to = ((part.y + y) * width + part.x + (tx - part.from) * tile + x) * 3;
                  const at = ((part.y + y) * width + part.x + (from - part.from) * tile + x) * 3;
                  data[to] = data[at]!;
                  data[to + 1] = data[at + 1]!;
                  data[to + 2] = data[at + 2]!;
                }
            }
          });
      }),
    );
    expect(spread.checks.hazardPitCutPct).toBe(0);
    expect(spread.checks.hazardBlendPct).toBeGreaterThan(60);
    expect(terrainProblem(spread.checks)).toMatch(/painted a hazard over the ground beside it/);
  });

  it('refuses a painting that left the blocks bare', async () => {
    const answer = await changed((data) => {
      for (let i = 0; i < data.length; i += 3)
        if (data[i]! + data[i + 1]! + data[i + 2]! >= 60) {
          data[i] = 255;
          data[i + 1] = 0;
          data[i + 2] = 255;
        }
    });
    const { checks } = await cutTerrainLayer(cells, layout, answer);
    expect(checks.blocksBarePct).toBe(100);
    expect(terrainProblem(checks)).toMatch(/left blocks unpainted/);
    expect(terrainProblem(checks)).toMatch(/lost walkable tops/);
  });

  it('keeps tall paint joined to a top with its own outline, as far as the reach, and not paint adrift in the air', async () => {
    const tile = layout.tile;
    const strip = layout.strips[0]!;
    const column = strip.x + 3 * tile + 5;
    let surface = -1;
    const answer = await changed((data, width) => {
      const key = (i: number) => data[i] === 255 && data[i + 1] === 0 && data[i + 2] === 255;
      const blue = (i: number) => {
        data[i] = 20;
        data[i + 1] = 90;
        data[i + 2] = 200;
      };
      // A band a whole tile tall standing on every top of the first strip.
      for (let x = strip.x; x < strip.x + (strip.to - strip.from) * tile; x++) {
        let y = strip.y;
        while (y < strip.y + cells.length * tile && key((y * width + x) * 3)) y++;
        if (x === column) surface = y;
        for (let up = 1; up <= tile && y - up >= strip.y; up++) blue(((y - up) * width + x) * 3);
      }
      // And a patch on its own, high in the air.
      for (let y = strip.y + 4; y < strip.y + 4 + tile; y++)
        for (let x = column; x < column + tile; x++) blue((y * width + x) * 3);
    });
    const { layer, checks } = await cutTerrainLayer(cells, layout, answer);
    const { data, info } = await sharp(layer).raw().toBuffer({ resolveWithObject: true });
    const at = (up: number) => {
      const i = ((surface - strip.y - up) * info.width + strip.from * tile + 3 * tile + 5) * 4;
      return [...data.subarray(i, i + 4)];
    };
    // Half a tile up, past the old fringe, the band is kept whole.
    expect(at(Math.round(tile / 2))).toEqual([20, 90, 200, 255]);
    // Near the end of the reach it fades, and past it nothing is left.
    const fading = at(Math.round(0.75 * tile) - 1)[3]!;
    expect(fading).toBeGreaterThan(0);
    expect(fading).toBeLessThan(255);
    expect(at(tile - 1)[3]).toBe(0);
    // The patch adrift is not kept, and it and the cut part count as painted air.
    const patch = ((4 + Math.round(tile / 2)) * info.width + strip.from * tile + 3 * tile + 9) * 4;
    expect(data[patch + 3]).toBe(0);
    expect(checks.airPaintedPct).toBeGreaterThan(0);
    expect(checks.blocksBarePct).toBeLessThan(1);
  });

  it('cuts a platform painted wider than its block clean at the fringe, with no fade', async () => {
    const tile = layout.tile;
    const strip = layout.strips[0]!;
    // A platform's open left end inside the first strip.
    let at: { tx: number; ty: number } | null = null;
    for (let ty = 0; ty < cells.length && !at; ty++)
      for (let tx = strip.from + 1; tx < strip.to - 1 && !at; tx++)
        if (cells[ty]![tx] === '=' && !/[#=]/.test(cells[ty]![tx - 1]!)) at = { tx, ty };
    expect(at).not.toBeNull();
    const left = (at!.tx - strip.from) * tile;
    const row = at!.ty * tile + Math.round(0.3 * tile);
    // Wood running half a tile out past that end, at the height of the slab.
    const answer = await changed((data, width) => {
      for (let y = at!.ty * tile + 2; y < at!.ty * tile + Math.round(0.6 * tile); y++)
        for (let x = left - Math.round(tile / 2); x < left; x++) {
          const i = ((strip.y + y) * width + strip.x + x) * 3;
          data[i] = 150;
          data[i + 1] = 104;
          data[i + 2] = 58;
        }
    });
    const { layer } = await cutTerrainLayer(cells, layout, answer);
    const { data, info } = await sharp(layer).raw().toBuffer({ resolveWithObject: true });
    const alpha = (x: number) => data[(row * info.width + strip.from * tile + x) * 4 + 3];
    const fringe = Math.round(0.125 * tile);
    // Whole up to the fringe's edge, nothing past it, and no half-kept pixel between.
    expect(alpha(left - 1)).toBe(255);
    expect(alpha(left - fringe)).toBe(255);
    expect(alpha(left - fringe - 1)).toBe(0);
    expect(alpha(left - Math.round(0.3 * tile))).toBe(0);
  });

  it('refuses a painting whose ground sits half a tile low', async () => {
    const down = Math.round(layout.tile / 2);
    const answer = await changed((data, width, height) => {
      const from = Buffer.from(data);
      for (const strip of layout.strips)
        for (let y = strip.y + 18 * layout.tile - 1; y >= strip.y; y--)
          for (let x = strip.x; x < strip.x + (strip.to - strip.from) * layout.tile; x++) {
            const source = y - down >= strip.y ? ((y - down) * width + x) * 3 : -1;
            const target = (y * width + x) * 3;
            if (y >= height) continue;
            data[target] = source < 0 ? 255 : from[source]!;
            data[target + 1] = source < 0 ? 0 : from[source + 1]!;
            data[target + 2] = source < 0 ? 255 : from[source + 2]!;
          }
    });
    const { checks } = await cutTerrainLayer(cells, layout, answer);
    expect(checks.topOffsetMedian64ths).toBeGreaterThanOrEqual(30);
    expect(checks.topOffsetMedian64ths).toBeLessThanOrEqual(34);
    expect(checks.topsLow64ths).toBe(checks.topOffsetMedian64ths);
    expect(checks.topsHigh64ths).toBe(0);
    expect(terrainProblem(checks)).toMatch(/moved the walkable tops/);
    // Ground that sits low leaves the hero floating: no model's profile allows it.
    expect(terrainProblem(checks, terrainLimits('meta:muse-image-2.0'))).toMatch(
      /moved the walkable tops/,
    );
  });

  it('holds grass standing over the tops to the limit in the painter’s profile', async () => {
    const tile = layout.tile;
    const up = Math.round(0.4 * tile);
    // A surface standing four tenths of a tile over every top, as Muse Image 2.0 paints it.
    const answer = await changed((data, width) => {
      const key = (i: number) => data[i] === 255 && data[i + 1] === 0 && data[i + 2] === 255;
      for (const strip of layout.strips)
        for (let x = strip.x; x < strip.x + (strip.to - strip.from) * tile; x++)
          for (let y = strip.y + 1; y < strip.y + cells.length * tile; y++) {
            const here = (y * width + x) * 3;
            const above = ((y - 1) * width + x) * 3;
            if (key(here) || !key(above)) continue;
            for (let d = 1; d <= up && y - d >= strip.y; d++) {
              const i = ((y - d) * width + x) * 3;
              data[i] = 70;
              data[i + 1] = 150;
              data[i + 2] = 60;
            }
            y += tile;
          }
    });
    const { checks } = await cutTerrainLayer(cells, layout, answer);
    expect(checks.topsHigh64ths).toBeGreaterThanOrEqual(24);
    expect(checks.topsHigh64ths).toBeLessThanOrEqual(28);
    expect(checks.topsLow64ths).toBe(0);
    expect(checks.airPaintedPct).toBeLessThan(TERRAIN_LIMITS.airPaintedPct);
    // Refused for a model with no profile of its own, kept for the one that paints this way.
    expect(terrainProblem(checks)).toMatch(/painted the surface too tall \(2\d\)/);
    expect(terrainProblem(checks, terrainLimits('google:gemini-nano-banana-3'))).not.toBeNull();
    expect(terrainProblem(checks, terrainLimits('meta:muse-image-2.0'))).toBeNull();
    expect(terrainLimits('meta:muse-image-2.0')).toEqual({ ...TERRAIN_LIMITS, topsHigh64ths: 40 });
    expect(terrainLimits(null)).toEqual(TERRAIN_LIMITS);
  });
});

describe('painting one level', () => {
  const prepared = prepareTerrainPainting({ level, world, size: '2K', model: 'google:a' });
  const bare = () =>
    sharp({ create: { width: 2720, height: 1530, channels: 3, background: '#ff00ff' } })
      .png()
      .toBuffer();

  it('sends the block picture and prompt once and keeps a painting that held', async () => {
    const ready = (await prepared)!;
    const asked: { width: number; height: number; attempt: number }[] = [];
    const painted = await paintPlatformer2Terrain({
      prepared: ready,
      edit: async (request) => {
        expect(request.prompt).toBe(ready.prompt);
        expect(request.image.equals(ready.blockPicture)).toBe(true);
        asked.push({ width: request.width, height: request.height, attempt: request.attempt });
        return mockTerrainAnswer(request.image);
      },
    });
    expect(asked).toEqual([{ width: 2720, height: 1530, attempt: 0 }]);
    expect(painted).toMatchObject({ tile: ready.layout.tile, promptSha256: ready.promptSha256 });
    expect((await sharp(painted!.layer).metadata()).width).toBe(160 * ready.layout.tile);
  });

  it('asks once more after a painting that failed its checks, then keeps the good one', async () => {
    const rejected: [string, number][] = [];
    let calls = 0;
    const painted = await paintPlatformer2Terrain({
      prepared: (await prepared)!,
      edit: async (request) => (calls++ === 0 ? bare() : mockTerrainAnswer(request.image)),
      onRejected: (problem, attempt) => rejected.push([problem, attempt]),
    });
    expect(calls).toBe(2);
    expect(painted).not.toBeNull();
    expect(rejected).toHaveLength(1);
    expect(rejected[0]![1]).toBe(0);
    expect(rejected[0]![0]).toMatch(/left blocks unpainted/);
  });

  it('asks a model whose profile says so for several paintings at once (more for a level with hazards) and keeps the closest', async () => {
    const muse = (await prepareTerrainPainting({
      level,
      world,
      size: '2K',
      model: 'meta:muse-image-2.0',
    }))!;
    // The level has hazards: five. The same level without them: three.
    expect(muse.candidates).toBe(5);
    const hazard = Object.keys(level.legend).find((ch) => level.legend[ch] === 'hazard')!;
    const plain = (await prepareTerrainPainting({
      level: { ...level, tiles: level.tiles.map((row) => row.replaceAll(hazard, '.')) },
      world,
      size: '2K',
      model: 'meta:muse-image-2.0',
    }))!;
    expect(plain.candidates).toBe(3);
    expect((await prepared)!.candidates).toBe(1);
    // Grass standing 12 pixels over every top: held by Muse's limit, but
    // further from the blocks than the plain painting.
    const tall = async (image: Buffer) => {
      const { data, info } = await sharp(await mockTerrainAnswer(image))
        .raw()
        .toBuffer({ resolveWithObject: true });
      const out = Buffer.from(data);
      const key = (i: number) => data[i] === 255 && data[i + 1] === 0 && data[i + 2] === 255;
      for (let y = 0; y < info.height - 12; y++)
        for (let x = 0; x < info.width; x++) {
          const i = (y * info.width + x) * 3;
          const below = ((y + 12) * info.width + x) * 3;
          if (key(i) && !key(below) && data[below]! + data[below + 1]! + data[below + 2]! >= 60) {
            out[i] = 60;
            out[i + 1] = 140;
            out[i + 2] = 50;
          }
        }
      return sharp(out, { raw: { width: info.width, height: info.height, channels: 3 } })
        .png()
        .toBuffer();
    };
    const asked: [number, number][] = [];
    const painted = await paintPlatformer2Terrain({
      prepared: muse,
      edit: async (request) => {
        asked.push([request.attempt, request.candidate]);
        if (request.candidate === 0) return bare();
        return request.candidate === 1 ? tall(request.image) : mockTerrainAnswer(request.image);
      },
    });
    expect(asked).toEqual([
      [0, 0],
      [0, 1],
      [0, 2],
      [0, 3],
      [0, 4],
    ]);
    expect(painted!.checks.topsHigh64ths).toBe(0);
  });

  it('leaves out a candidate whose call failed, and hears each round’s refused paintings', async () => {
    const failed: unknown[] = [];
    const rounds: [string, number, number][] = [];
    let calls = 0;
    const painted = await paintPlatformer2Terrain({
      prepared: (await prepared)!,
      candidates: 2,
      edit: async (request) => {
        calls++;
        if (request.candidate === 0) throw new Error('Meta: 502');
        return request.attempt === 0 ? bare() : mockTerrainAnswer(request.image);
      },
      onCandidateError: (error) => failed.push(error),
      onRejected: (problem, attempt, refused) => rounds.push([problem, attempt, refused.length]),
    });
    expect(calls).toBe(4);
    expect(painted).not.toBeNull();
    expect(failed).toHaveLength(2);
    expect(rounds).toHaveLength(1);
    expect(rounds[0]![0]).toMatch(
      /held in none of 1 paintings \(the nearest left blocks unpainted/,
    );
    expect(rounds[0]!.slice(1)).toEqual([0, 1]);
    // A candidate error the caller throws on (a cloud step not answered yet) stops the painting.
    await expect(
      paintPlatformer2Terrain({
        prepared: (await prepared)!,
        candidates: 2,
        edit: async (request) => {
          if (request.candidate === 0) throw new Error('suspended');
          return mockTerrainAnswer(request.image);
        },
        onCandidateError: (error) => {
          throw error;
        },
      }),
    ).rejects.toThrow('suspended');
  });

  it('gives the level up after two failed paintings, and lets a failed call through', async () => {
    let calls = 0;
    expect(
      await paintPlatformer2Terrain({
        prepared: (await prepared)!,
        edit: async () => {
          calls++;
          return bare();
        },
      }),
    ).toBeNull();
    expect(calls).toBe(2);
    await expect(
      paintPlatformer2Terrain({
        prepared: (await prepared)!,
        edit: async () => {
          throw new Error('Google: 500');
        },
      }),
    ).rejects.toThrow('Google: 500');
  });
});

describe('asking an image model for a named size', () => {
  it('asks Google for 4K and costs the picture at its 4K price', async () => {
    const sent: Record<string, unknown>[] = [];
    const picture = await sharp({
      create: { width: 64, height: 36, channels: 3, background: '#335533' },
    })
      .png()
      .toBuffer();
    const fetchImpl = (async (url: string, init?: RequestInit) => {
      expect(url).toBe(GOOGLE_IMAGE_URL);
      sent.push(JSON.parse(String(init!.body)) as Record<string, unknown>);
      return new Response(
        JSON.stringify({
          status: 'completed',
          steps: [
            {
              type: 'model_output',
              content: [
                { type: 'image', mime_type: 'image/png', data: picture.toString('base64') },
              ],
            },
          ],
          usage: { total_input_tokens: 2000, total_thought_tokens: 1000 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as typeof fetch;
    const answer = await editImageWith(
      parseImageEditModel('google:gemini-nano-banana-3'),
      { prompt: 'Paint it.', image: picture, width: 5440, height: 3060, imageSize: '4K' },
      { fetchImpl, env: { GEMINI_API_KEY: 'test-key' } },
    );
    expect(sent[0]!['response_format']).toEqual({
      type: 'image',
      mime_type: 'image/png',
      aspect_ratio: '16:9',
      image_size: '4K',
    });
    expect(answer.costUsd).toBeCloseTo(0.113 + 0.003 + 0.0075, 8);
    expect((await sharp(answer.png).metadata()).width).toBe(5440);
    expect(googleImageCost('gemini-nano-banana-3', undefined, '4K')).toBeCloseTo(0.113, 8);
    expect(googleImageCost('gemini-nano-banana-3', undefined)).toBeCloseTo(0.0504, 8);
    expect(googleImageCost('gemini-nano-banana-3', undefined, '16K')).toBeNull();
  });
});

describe('shaping the ground of a game', () => {
  const flatGame = (): PlatformerSpec => {
    const spec = platformerStyleExample(loadGolden('platformer') as PlatformerSpec, 'acrobat');
    spec.encounterVersion = 1;
    spec.levels = spec.levels.map((old, i) => ({
      name: old.name,
      musicSong: old.musicSong,
      ...compilePlatformerEncounterRoute({
        ...route,
        direction: i === 1 ? 'left' : 'right',
      }),
    }));
    return spec;
  };

  it('shapes every flat horizontal level, the same way for the same seed, and leaves the input alone', () => {
    const spec = flatGame();
    const before = JSON.stringify(spec);
    const problems = archetypes.platformer.lint(spec).length;
    const first = shapePlatformer2Ground(spec, 4242);
    expect(JSON.stringify(spec)).toBe(before);
    expect(first.shaped).toEqual([0, 1, 2]);
    expect(first.keptFlat).toEqual([]);
    expect(archetypes.platformer.lint(first.spec).length).toBeLessThanOrEqual(problems);
    const reliefs = first.spec.levels.map((l) => l.encounters!.relief);
    for (const relief of reliefs) expect(relief).toHaveLength(6);
    // Each level has its own ground.
    expect(new Set(reliefs.map((r) => r!.join())).size).toBeGreaterThan(1);
    for (const [i, shaped] of first.spec.levels.entries()) {
      expect(shaped.tiles).not.toEqual(spec.levels[i]!.tiles);
      expect(shaped.name).toBe(spec.levels[i]!.name);
      expect(shaped.tiles[0]!.length).toBe(spec.levels[i]!.tiles[0]!.length);
    }
    expect(JSON.stringify(shapePlatformer2Ground(spec, 4242).spec)).toBe(
      JSON.stringify(first.spec),
    );
    expect(JSON.stringify(shapePlatformer2Ground(spec, 4243).spec)).not.toBe(
      JSON.stringify(first.spec),
    );
    // A shaped game is not shaped again.
    const again = shapePlatformer2Ground(first.spec, 99);
    expect(again.shaped).toEqual([]);
    expect(again.spec).toBe(first.spec);
  });

  it('shapes a level a repair rewrote flat, as it would have been, and leaves the shaped ones', () => {
    const spec = flatGame();
    const first = shapePlatformer2Ground(spec, 4242).spec;
    // Level 2 comes back from a repair as a flat compiled route.
    const repaired = {
      ...first,
      levels: first.levels.map((shaped, i) => (i === 1 ? spec.levels[1]! : shaped)),
    };
    const again = shapePlatformer2Ground(repaired, 4242);
    expect(again.shaped).toEqual([1]);
    expect(JSON.stringify(again.spec)).toBe(JSON.stringify(first));
  });

  it('leaves alone a level changed since it was compiled, and a level with no route', () => {
    const spec = flatGame();
    spec.levels[0]!.entities.push({ type: 'coin', x: 5, y: 10 });
    delete spec.levels[2]!.encounters;
    expect(shapePlatformer2Ground(spec, 7).shaped).toEqual([1]);
  });

  it('keeps a level flat when its shaped form fails a check the flat form passed', () => {
    const spec = flatGame();
    const lint = archetypes.platformer.lint.bind(archetypes.platformer);
    vi.spyOn(archetypes.platformer, 'lint').mockImplementation((candidate) => {
      const found = lint(candidate);
      return (candidate as PlatformerSpec).levels[1]!.encounters?.relief
        ? [...found, { code: 'PLAT_EXIT_UNREACHABLE', path: '/levels/1', message: 'test' }]
        : found;
    });
    const ground = shapePlatformer2Ground(spec, 4242);
    expect(ground.shaped).toEqual([0, 2]);
    expect(ground.keptFlat).toEqual([1]);
    expect(ground.spec.levels[1]).toBe(spec.levels[1]);
    expect(ground.spec.levels[1]!.tiles).toHaveLength(18);
    expect(ground.spec.levels[0]!.tiles).toHaveLength(18 + PLATFORMER2_SHAPED_FLOOR);
  });
});

describe('storing a painting', () => {
  it('records the model that painted it and refuses another archetype', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sparkade-p2-terrain-store-'));
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
    const assets = new GameAssetWorkspace(dir, 'server-image-model');
    const layer = await sharp({
      create: { width: 144 * 4, height: 18 * 4, channels: 4, background: '#00000000' },
    })
      .png()
      .toBuffer();
    const entry = await assets.storePlatformer2Terrain(
      'platformer2',
      1,
      layer,
      PLATFORMER2_TERRAIN_PROMPT_VERSION,
      'a'.repeat(64),
      'gemini-nano-banana-3',
    );
    expect(entry).toMatchObject({
      role: 'platformer2TerrainLevel2',
      filename: 'platformer2-terrain-level-2.png',
      model: 'gemini-nano-banana-3',
      width: 576,
      height: 72,
    });
    await expect(
      assets.storePlatformer2Terrain('platformer', 0, layer, 'v', 'a'.repeat(64)),
    ).rejects.toThrow('cannot be stored in a platformer game');
  });
});

// ---- whole mock jobs ---------------------------------------------------------

function harness() {
  const root = mkdtempSync(join(tmpdir(), 'sparkade-p2-terrain-'));
  cleanup.push(() => rmSync(root, { recursive: true, force: true }));
  const db = new Db(root);
  cleanup.push(() => db.close());
  const files = new GameFiles(root);
  const runner = new GenerationRunner(db, files, new ConfigStore(root), new SseHub());
  return { root, db, files, runner };
}

async function start(h: ReturnType<typeof harness>, key: string) {
  return h.runner.createJob({
    promptText: 'A gardener bounces through an overgrown greenhouse, stomping giant weeds.',
    sourceKind: 'typed',
    requestedArchetype: 'platformer2',
    creationBrief: { version: 1, archetype: 'platformer' },
    photo: await sharp({ create: { width: 200, height: 240, channels: 3, background: '#7b4d34' } })
      .jpeg()
      .toBuffer(),
    idempotencyKey: key,
  });
}

const until = (check: () => void, timeout = 120_000) =>
  vi.waitFor(check, { timeout, interval: 25 });
async function finished(db: Db, jobId: string): Promise<JobRecord> {
  await until(() => expect(['done', 'failed', 'canceled']).toContain(db.getJob(jobId)?.status));
  return db.getJob(jobId)!;
}
const assetsDir = (files: GameFiles, gameId: string) => join(files.gameDir(gameId), 'assets');
const terrainRoles = PLATFORMER2_TERRAIN_ROLES as readonly string[];
const terrainEntries = (files: GameFiles, gameId: string) =>
  (readGameAssetManifest(assetsDir(files, gameId))?.assets ?? []).filter((entry) =>
    terrainRoles.includes(entry.role),
  );
const terrainRows = (db: Db, gameId: string) =>
  db.usageForGame(gameId).filter((row) => row.stage.startsWith('image:platformer2-terrain-'));
const storedGame = (files: GameFiles, gameId: string) =>
  JSON.parse(readFileSync(join(files.gameDir(gameId), 'game.json'), 'utf8')) as PlatformerSpec;

describe('a platformer2 job (mock)', () => {
  it('keeps flat ground and tile art with the settings at their defaults', async () => {
    const h = harness();
    const { jobId, gameId } = await start(h, 'terrain-default');
    expect((await finished(h.db, jobId)).status).toBe('done');
    expect(terrainEntries(h.files, gameId)).toEqual([]);
    expect(terrainRows(h.db, gameId)).toEqual([]);
    for (const stored of storedGame(h.files, gameId).levels)
      expect(stored.encounters?.relief).toBeUndefined();
  }, 180_000);

  it('shapes the ground and stores one painting for each horizontal level', async () => {
    vi.stubEnv('SPARKADE_PLATFORMER2_SHAPED_GROUND', '1');
    vi.stubEnv('SPARKADE_PLATFORMER2_TERRAIN', 'painted');
    const h = harness();
    const { jobId, gameId } = await start(h, 'terrain-painted');
    expect((await finished(h.db, jobId)).status).toBe('done');
    const game = storedGame(h.files, gameId);
    expect(game.archetype).toBe('platformer2');
    const horizontal = game.levels.flatMap((stored, index) =>
      stored.encounters?.orientation === 'horizontal' ? [index] : [],
    );
    expect(horizontal.length).toBeGreaterThan(0);
    for (const index of horizontal) {
      const relief = game.levels[index]!.encounters!.relief!;
      expect(relief).toHaveLength(game.levels[index]!.encounters!.sections.length);
      expect(new Set(relief).size).toBeGreaterThan(1);
      // Two rows of ground deeper than a flat level's 18 rows.
      expect(game.levels[index]!.encounters!.floor).toBe(PLATFORMER2_SHAPED_FLOOR);
      expect(game.levels[index]!.tiles).toHaveLength(18 + PLATFORMER2_SHAPED_FLOOR);
    }
    // The stored game still passes every check.
    expect(archetypes.platformer.lint({ ...game, archetype: 'platformer' } as never)).toEqual([]);

    const stored = terrainEntries(h.files, gameId);
    expect(stored.map((entry) => entry.role).sort()).toEqual(
      horizontal.map((index) => PLATFORMER2_TERRAIN_ROLES[index]).sort(),
    );
    for (const entry of stored) {
      const index = terrainRoles.indexOf(entry.role);
      const tiles = game.levels[index]!.tiles;
      // The whole level at a whole number of pixels a tile.
      const tile = entry.height / tiles.length;
      expect(Number.isInteger(tile)).toBe(true);
      expect(tile).toBeGreaterThanOrEqual(24);
      expect(entry.width).toBe(tiles[0]!.length * tile);
      expect(entry.model).toBe(MOCK_TERRAIN_MODEL);
      expect(entry.promptVersion).toBe(PLATFORMER2_TERRAIN_PROMPT_VERSION);
      const { data, info } = await sharp(join(assetsDir(h.files, gameId), entry.filename))
        .raw()
        .toBuffer({ resolveWithObject: true });
      // Paint on the bottom row of ground at the level's start, none in the sky.
      const alpha = (tx: number, ty: number) =>
        data[(Math.round((ty + 0.5) * tile) * info.width + Math.round((tx + 0.5) * tile)) * 4 + 3];
      const spawn = game.levels[index]!.playerSpawn;
      expect(alpha(spawn.x, tiles.length - 1)).toBe(255);
      expect(alpha(spawn.x, 0)).toBe(0);
    }
    // One unpaid mock call a painted level in the cost ledger.
    expect(
      terrainRows(h.db, gameId)
        .map((row) => [row.stage, row.model, row.costUsd, row.failed])
        .sort(),
    ).toEqual(
      horizontal.map((index) => [`image:${terrainCallRole(index)}`, MOCK_TERRAIN_MODEL, 0, false]),
    );
  }, 180_000);

  it('finishes on its tiles when no painting holds to the blocks', async () => {
    vi.stubEnv('SPARKADE_PLATFORMER2_TERRAIN', 'painted');
    vi.spyOn(terrain, 'mockTerrainAnswer').mockImplementation(() =>
      sharp({ create: { width: 2720, height: 1530, channels: 3, background: '#ff00ff' } })
        .png()
        .toBuffer(),
    );
    const h = harness();
    const { jobId, gameId } = await start(h, 'terrain-fails');
    expect((await finished(h.db, jobId)).status).toBe('done');
    expect(terrainEntries(h.files, gameId)).toEqual([]);
    const horizontal = storedGame(h.files, gameId).levels.filter(
      (stored) => stored.encounters?.orientation === 'horizontal',
    ).length;
    // Two tries a level.
    expect(terrainRows(h.db, gameId)).toHaveLength(2 * horizontal);
  }, 180_000);
});
