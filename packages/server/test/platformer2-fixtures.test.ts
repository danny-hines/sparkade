// platformer2 painted fixtures (platformer2.spriteStyle: painted): the exit
// gate, checkpoint and spring painted on one sheet in place of the library's
// pixel-art pieces. Mock mode: nothing is sent.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JobRecord } from '@sparkade/shared';
import { mockGeneratedImage } from '../src/assets/game-art';
import { readGameAssetManifest } from '../src/assets/manifest';
import {
  GENERATED_PLATFORMER_FIXTURES,
  PLATFORMER_FIXTURE_BOARD,
  PLATFORMER_FIXTURE_PX,
  buildPlatformerFixtureBoardPrompt,
  fixtureBands,
  processGeneratedPlatformerFixtureBoard,
} from '../src/assets/platformer-fixture';
import { GenerationRunner } from '../src/pipeline/runner';
import { SseHub } from '../src/pipeline/sse';
import { ConfigStore } from '../src/storage/config';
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
  vi.stubEnv('SPARKADE_PLATFORMER2_BACKDROPS', '');
  vi.stubEnv('SPARKADE_PLATFORMER2_SPRITE_STYLE', '');
  vi.stubEnv('SPARKADE_BODY_LIBRARY', '');
  vi.stubEnv('SPARKADE_MOCK_IMAGE_DELAY', '');
  vi.stubEnv('SPARKADE_MOCK_TEXT_DELAY', '');
});
afterEach(() => {
  while (cleanup.length) cleanup.pop()!();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const prompt = () =>
  buildPlatformerFixtureBoardPrompt({
    gameTitle: 'Clockwork Canopy',
    tagline: 'Wind the forest back to life',
    premise: 'A gardener winds a clockwork forest back to life.',
    colors: '#181425, #ffcd75, #d04648',
  });

describe('the fixture sheet prompt', () => {
  it('asks for the gate, the checkpoint and the spring, in that order', () => {
    const roles = [...prompt().matchAll(/asset role (\w+):/g)].map((match) => match[1]);
    expect(roles).toEqual([...GENERATED_PLATFORMER_FIXTURES]);
  });

  it('asks for hand-painted art, never pixel art, on the green key', () => {
    expect(prompt()).toMatch(/hand-painted/i);
    expect(prompt()).not.toMatch(/SNES|16-bit|pixel clusters/);
    expect(prompt()).toContain('#00ff00');
  });
});

describe('finding the objects on a sheet', () => {
  const columns = (text: string) => [...text].map((c) => c === '#');

  it('takes each run of occupied columns as one object, left to right', () => {
    expect(fixtureBands(columns('..####....##...#####..'), 2, 2)).toEqual([
      { left: 2, width: 4 },
      { left: 10, width: 2 },
      { left: 15, width: 5 },
    ]);
  });

  it('joins runs a hair apart and drops specks', () => {
    // A banner one column off its pole is the same object; a lone column is dirt.
    expect(fixtureBands(columns('..###.##.....#.....####'), 2, 2)).toEqual([
      { left: 2, width: 6 },
      { left: 19, width: 4 },
    ]);
  });
});

describe('cutting a fixture sheet', () => {
  it('stores each object on its own canvas, whatever room the painter gave it', async () => {
    const cells = await processGeneratedPlatformerFixtureBoard(await mockGeneratedImage(prompt()));
    expect(cells.map((cell) => [cell.role, cell.error])).toEqual(
      GENERATED_PLATFORMER_FIXTURES.map((role) => [role, undefined]),
    );
    for (const cell of cells) {
      const { width, height, hasAlpha } = await sharp(cell.png!).metadata();
      expect({ width, height }).toEqual(PLATFORMER_FIXTURE_PX[cell.role]);
      expect(hasAlpha).toBe(true);
    }
  });

  it('keeps nothing from a sheet that does not hold three objects', async () => {
    const { width, height } = PLATFORMER_FIXTURE_BOARD;
    const block = await sharp({
      create: { width: 300, height: 500, channels: 3, background: '#553388' },
    })
      .png()
      .toBuffer();
    const sheet = await sharp({ create: { width, height, channels: 3, background: '#00ff00' } })
      .composite([
        { input: block, left: 200, top: 250 },
        { input: block, left: 900, top: 250 },
      ])
      .png()
      .toBuffer();
    const cells = await processGeneratedPlatformerFixtureBoard(sheet);
    expect(cells.every((cell) => !cell.png && /found 2/.test(cell.error ?? ''))).toBe(true);
  });
});

// ---- whole mock jobs ---------------------------------------------------------

function harness() {
  const root = mkdtempSync(join(tmpdir(), 'sparkade-p2-fixtures-'));
  cleanup.push(() => rmSync(root, { recursive: true, force: true }));
  const db = new Db(root);
  cleanup.push(() => db.close());
  const files = new GameFiles(root);
  const runner = new GenerationRunner(db, files, new ConfigStore(root), new SseHub());
  return { root, db, files, runner };
}

async function run(key: string, requestedArchetype: 'platformer' | 'platformer2') {
  const h = harness();
  const { jobId, gameId } = await h.runner.createJob({
    promptText: 'A gardener bounces through an overgrown greenhouse, stomping giant weeds.',
    sourceKind: 'typed',
    requestedArchetype,
    creationBrief: { version: 1, archetype: 'platformer' },
    photo: await sharp({ create: { width: 200, height: 240, channels: 3, background: '#7b4d34' } })
      .jpeg()
      .toBuffer(),
    idempotencyKey: key,
  });
  await vi.waitFor(
    () => expect(['done', 'failed', 'canceled']).toContain(h.db.getJob(jobId)?.status),
    { timeout: 120_000, interval: 25 },
  );
  const job: JobRecord = h.db.getJob(jobId)!;
  const assets = readGameAssetManifest(join(h.files.gameDir(gameId), 'assets'))?.assets ?? [];
  const fixtures = Object.fromEntries(
    assets
      .filter((entry) => /^platformerProp(ExitGate|Checkpoint|Spring)$/.test(entry.role))
      .map((entry) => [entry.role, `${entry.width}x${entry.height}`]),
  );
  return { status: job.status, fixtures };
}

describe('a platformer2 job (mock)', () => {
  it('paints no fixtures with the sprite style at its default', async () => {
    expect(await run('fixtures-default', 'platformer2')).toEqual({ status: 'done', fixtures: {} });
  }, 180_000);

  it('stores the painted gate, checkpoint and spring with painted sprites', async () => {
    vi.stubEnv('SPARKADE_PLATFORMER2_SPRITE_STYLE', 'painted');
    expect(await run('fixtures-painted', 'platformer2')).toEqual({
      status: 'done',
      fixtures: {
        platformerPropExitGate: '192x256',
        platformerPropCheckpoint: '128x192',
        platformerPropSpring: '128x128',
      },
    });
  }, 180_000);

  it("leaves today's platformer on its library pieces whatever the setting says", async () => {
    vi.stubEnv('SPARKADE_PLATFORMER2_SPRITE_STYLE', 'painted');
    expect(await run('fixtures-platformer', 'platformer')).toEqual({
      status: 'done',
      fixtures: {},
    });
  }, 180_000);
});
