// A painted platformer's story cards, enemies, boss and items painted several
// to a picture (`art.sheets` of the image model's profile) and cut apart. Mock
// provider throughout: no network, nothing paid.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SparkadeConfig } from '@sparkade/shared';
import { cutSpriteSheet, type SpriteSheet } from '../src/assets/platformer-sheets';
import { cutFromGreen, onPureGreen } from '../src/assets/shooter2-raster';
import { cutStorySheet, STORY_CARDS, STORY_SHEET } from '../src/assets/story-sheet';
import type { ProviderTask } from '../src/pipeline/durable-pass';
import { executeProviderTask } from '../src/pipeline/durable-provider';
import {
  platformer2ArtConfig,
  resolvedPlatformer2Settings,
} from '../src/pipeline/platformer2-settings';
import { defaultConfig } from '../src/storage/config';
import { runCloudPasses } from '../testing/cloud-passes';
import { COURIER, writeSyntheticLibrary } from './helpers/synthetic-body-library';

const cleanup: Array<() => void> = [];
beforeEach(() => {
  for (const name of ['ART_IMAGE_MODEL', 'BACKDROPS', 'SPRITE_STYLE'])
    vi.stubEnv(`SPARKADE_PLATFORMER2_${name}`, '');
});
afterEach(() => {
  while (cleanup.length) cleanup.pop()!();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
const tempDir = (prefix: string) => {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};

type Box = { left: number; top: number; width: number; height: number; color: string };
const painted = (width: number, height: number, background: string, boxes: Box[]) =>
  sharp({ create: { width, height, channels: 3, background } })
    .composite(
      boxes.map(({ left, top, width: w, height: h, color }) => ({
        input: { create: { width: w, height: h, channels: 3, background: color } },
        left,
        top,
      })),
    )
    .png()
    .toBuffer();

describe('cutting a sheet of sprites', () => {
  const sheet: SpriteSheet = { columns: 2, rows: 2, width: 800, height: 800 };
  const names = ['a', 'b', 'c', 'd'] as const;
  const body = (column: number, row: number, more: Partial<Box> = {}): Box => ({
    left: column * 400 + 100,
    top: row * 400 + 100,
    width: 200,
    height: 200,
    color: '#8844cc',
    ...more,
  });
  const cut = async (boxes: Box[]) =>
    Object.fromEntries(
      (await cutSpriteSheet(await painted(800, 800, '#00ff00', boxes), sheet, names)).map(
        (cell) => [
          cell.name,
          'error' in cell ? cell.error : [cell.sprite.width, cell.sprite.height],
        ],
      ),
    );
  const alone = 200 + 2 * 24;

  it('keeps a limb that strays into the next cell with its owner', async () => {
    const wing = { left: 300, top: 180, width: 130, height: 40, color: '#8844cc' };
    expect(await cut([body(0, 0), wing, body(1, 0), body(0, 1), body(1, 1)])).toEqual({
      a: [330 + 2 * 40, 200 + 2 * 40],
      b: [alone, alone],
      c: [alone, alone],
      d: [alone, alone],
    });
  });

  it('leaves out what a figure throws, and names a figure that is missing or run into another', async () => {
    const thrown = { left: 20, top: 20, width: 22, height: 22, color: '#ffee88' };
    const bridge = { left: 300, top: 580, width: 200, height: 40, color: '#8844cc' };
    expect(await cut([body(0, 0), thrown, body(0, 1), bridge, body(1, 1)])).toEqual({
      a: [alone, alone],
      b: 'nothing was painted in its place',
      c: expect.any(String),
      d: expect.any(String),
    });
  });
});

describe('a sheet on another green than was asked for', () => {
  const figure = { left: 60, top: 60, width: 80, height: 80, color: '#8844cc' };

  it('is put right where it is flat and dull, up to the figure and no further', async () => {
    const dull = await painted(200, 200, '#27bf42', [
      figure,
      // A green of the figure's own.
      { left: 80, top: 80, width: 30, height: 30, color: '#1f7a3c' },
    ]);
    const { data } = await sharp(await onPureGreen(dull))
      .raw()
      .toBuffer({ resolveWithObject: true });
    const at = (x: number, y: number) => [
      ...data.subarray((y * 200 + x) * 3, (y * 200 + x) * 3 + 3),
    ];
    expect(at(5, 5)).toEqual([0, 255, 0]);
    expect(at(59, 100)).toEqual([0, 255, 0]);
    expect(at(60, 100)).toEqual([0x88, 0x44, 0xcc]);
    expect(at(90, 90)).toEqual([0x1f, 0x7a, 0x3c]);
    const cut = await cutFromGreen(dull);
    expect(cut.data.filter((_, n) => n % 4 === 3 && cut.data[n]! > 8)).toHaveLength(80 * 80);
  });

  it('leaves the green that was asked for, and a picture that is on none, as they are', async () => {
    for (const background of ['#00ff00', '#0bd80a', '#29f903', '#404858']) {
      const picture = await painted(200, 200, background, [figure]);
      expect(await onPureGreen(picture)).toBe(picture);
    }
  });
});

describe('cutting the story sheet', () => {
  const { width, height } = STORY_SHEET;
  const COLORS = ['#c04040', '#40c040', '#4040c0', '#c0c040'];
  /** Four scenes with bars whose middles stand at these heights. */
  const scenes = (bars: number[], bar = 24) => {
    const edges = [0, ...bars, height];
    return painted(
      width,
      height,
      '#050505',
      COLORS.map((color, n) => {
        const top = n ? edges[n]! + bar / 2 : 0;
        const bottom = n < 3 ? edges[n + 1]! - bar / 2 : height;
        return { left: 0, top, width, height: bottom - top, color };
      }),
    );
  };

  it('finds the bars where they were painted, not where they were asked for', async () => {
    const cards = await cutStorySheet(await scenes([640, 1420, 2170]));
    expect(Object.keys(cards)).toEqual([...STORY_CARDS]);
    const sizes = await Promise.all(
      STORY_CARDS.map(async (role) => (await sharp(cards[role]).metadata()).height!),
    );
    expect(sizes).toEqual([624, 748, 718, 622]);
    for (const [n, role] of STORY_CARDS.entries()) {
      const { channels } = await sharp(cards[role]).stats();
      const color = channels.slice(0, 3).map(({ min, max }) => [min, max]);
      const wanted = [1, 3, 5].map((at) => Number.parseInt(COLORS[n]!.slice(at, at + 2), 16));
      // One colour from edge to edge: nothing of a bar or a neighbour.
      expect(color).toEqual(wanted.map((value) => [value, value]));
    }
  });

  it('refuses a picture that is not four scenes', async () => {
    await expect(cutStorySheet(await painted(width, height, '#c04040', []))).rejects.toThrow(
      /not parted by dark bars/,
    );
  });
});

describe('a painted platformer as cloud passes (mock)', () => {
  type ImageTask = Extract<ProviderTask, { kind: 'image' }>;
  const make = async (
    name: string,
    /** Changes a sheet the painter answered with, or refuses it. */
    spoil: (role: string, painting: Buffer) => Promise<Buffer> | Buffer = (_role, png) => png,
  ) => {
    const library = await writeSyntheticLibrary(tempDir('sparkade-p2-sheets-lib-'), [
      COURIER,
      { id: 'mannequin-01', name: 'Mannequin', keywords: ['mannequin'], outfit: '' },
    ]);
    const base: SparkadeConfig = {
      ...defaultConfig(),
      platformer2: resolvedPlatformer2Settings(
        { platformer2: { backdrops: 'painted', spriteStyle: 'painted', bodyLibrary: library } },
        {},
      ),
    };
    const config = platformer2ArtConfig(base, {});
    const run = await runCloudPasses(
      config,
      {
        promptText: 'A gardener bounces through an overgrown greenhouse, stomping giant weeds.',
        sourceKind: 'typed',
        requestedArchetype: 'platformer2',
        creationBrief: { version: 1, archetype: 'platformer' },
        idempotencyKey: `platformer2-sheets-${name}`,
      },
      {
        dir: tempDir('sparkade-p2-sheets-'),
        answer: async (task, gameId) => {
          const answer = await executeProviderTask(task, config, gameId);
          if (task.kind !== 'image' || answer.kind !== 'image') return answer;
          const image = await spoil(task.request.role, Buffer.from(answer.image, 'base64'));
          return { ...answer, image: image.toString('base64') };
        },
      },
    );
    expect(run.checkpoint.state.job?.status).toBe('done');
    const asked = run.tasks
      .filter((task): task is ImageTask => task.kind === 'image')
      .map(({ request }) => request.role)
      .filter((role) => /^(story|platformer-)/.test(role))
      .sort();
    const meta = run.read<Record<string, { mode: string; generatedRoles?: string[] }>>('meta.json');
    const files = Object.keys(run.checkpoint.files)
      .map((path) => path.split('/').at(-1)!)
      .filter((file) => /^(story-|platformer-(?!backdrop))/.test(file));
    return { asked, meta, files: new Set(files) };
  };
  const SHEETS = [
    'platformer-boss-sheet',
    'platformer-enemy-sheet-1',
    'platformer-enemy-sheet-2',
    'platformer-item-sheet',
    'story-sheet',
  ];
  const EVERYTHING = [
    ...STORY_CARDS.map((role) => `story-${role}.png`),
    ...['walker', 'flyer', 'shooter', 'chaser'].map((role) => `platformer-enemy-${role}.png`),
    'platformer-boss.png',
    'platformer-prop-collectible.png',
    'platformer-prop-health.png',
    'platformer-prop-exit-gate.png',
    'platformer-prop-checkpoint.png',
    'platformer-prop-spring.png',
  ];
  /** Paints flat green over a cell of a sheet. */
  const blank = async (painting: Buffer, columns: number, rows: number, cell: number) => {
    const { width, height } = await sharp(painting).metadata();
    const w = Math.floor(width! / columns);
    const h = Math.floor(height! / rows);
    return sharp(painting)
      .composite([
        {
          input: { create: { width: w, height: h, channels: 3, background: '#00ff00' } },
          left: (cell % columns) * w,
          top: Math.floor(cell / columns) * h,
        },
      ])
      .png()
      .toBuffer();
  };

  it('buys five pictures in place of seventeen and has every card and sprite', async () => {
    const { asked, meta, files } = await make('all');
    expect(asked).toEqual(SHEETS);
    for (const file of EVERYTHING) expect(files).toContain(file);
    for (const part of ['platformerBossArt', 'platformerEnemyArt', 'platformerPropArt'])
      expect(meta[part]).toMatchObject({ mode: 'generated' });
  }, 180_000);

  it('paints alone, once, only what no sheet has', async () => {
    const { asked, meta, files } = await make('holes', (role, painting) =>
      role.startsWith('platformer-enemy-sheet-')
        ? blank(painting, 2, 2, 1)
        : role === 'platformer-item-sheet'
          ? blank(painting, 3, 3, 1)
          : painting,
    );
    expect(asked).toEqual(
      [...SHEETS, 'platformer-enemy-flyer-F1', 'platformer-prop-health'].sort(),
    );
    for (const file of EVERYTHING) expect(files).toContain(file);
    expect(meta.platformerEnemyArt).toMatchObject({ mode: 'generated' });
  }, 180_000);

  it('paints one by one what was on a sheet that is refused or cannot be cut', async () => {
    const { asked, meta, files } = await make('refused', async (role, painting) => {
      if (role === 'story-sheet')
        return painted(STORY_SHEET.width, STORY_SHEET.height, '#808080', []);
      if (/^platformer-(boss|item)-sheet$/.test(role))
        throw new Error('content_policy_violation: refused');
      return painting;
    });
    expect(asked).toEqual(
      [
        ...SHEETS,
        'platformer-boss-B1',
        'platformer-boss-B2',
        'platformer-boss-B3',
        'platformer-fixture-board',
        'platformer-prop-board',
        'storyBoss',
        'storyDefeat',
        'storyIntro',
        'storyVictory',
      ].sort(),
    );
    for (const file of EVERYTHING) expect(files).toContain(file);
    expect(meta.platformerBossArt).toMatchObject({ mode: 'generated' });
  }, 180_000);
});
