// platformer2 painted backdrops (platformer2.backdrops: painted): the four
// background plates as hazy painted panoramas at the painted ground's density,
// in place of the pixel-art plates. Mock mode: nothing is sent.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JobRecord } from '@sparkade/shared';
import { readGameAssetManifest } from '../src/assets/manifest';
import {
  PLATFORMER_BACKDROP_ASSET_ROLES,
  PLATFORMER_BACKDROP_HEIGHT,
  PLATFORMER_BACKDROP_PROMPT_VERSION,
  PLATFORMER_BACKDROP_WIDTH,
  PLATFORMER_PAINTED_BACKDROP_HEIGHT,
  PLATFORMER_PAINTED_BACKDROP_PROMPT_VERSION,
  PLATFORMER_PAINTED_BACKDROP_WIDTH,
  buildPaintedPlatformerBackdropPrompt,
  normalizePaintedPlatformerBackdrop,
} from '../src/assets/platformer-backdrop';
import {
  assertPlatformer2Settings,
  platformer2Backdrops,
  resolvedPlatformer2Settings,
} from '../src/pipeline/platformer2-settings';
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
  vi.stubEnv('SPARKADE_BODY_LIBRARY', '');
  vi.stubEnv('SPARKADE_MOCK_IMAGE_DELAY', '');
  vi.stubEnv('SPARKADE_MOCK_TEXT_DELAY', '');
});
afterEach(() => {
  while (cleanup.length) cleanup.pop()!();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('the platformer2 backdrops setting', () => {
  it('is pixel by default, read from config, and overridden by the environment', () => {
    expect(platformer2Backdrops({}, {})).toBe('pixel');
    const config = { platformer2: { backdrops: 'painted' as const } };
    expect(platformer2Backdrops(config, {})).toBe('painted');
    expect(platformer2Backdrops(config, { SPARKADE_PLATFORMER2_BACKDROPS: 'pixel' })).toBe('pixel');
    expect(platformer2Backdrops(config, { SPARKADE_PLATFORMER2_BACKDROPS: '' })).toBe('painted');
    expect(resolvedPlatformer2Settings({}, {}).backdrops).toBe('pixel');
    expect(resolvedPlatformer2Settings(config, {}).backdrops).toBe('painted');
  });

  it('refuses a value it does not know, at start', () => {
    expect(() => platformer2Backdrops({}, { SPARKADE_PLATFORMER2_BACKDROPS: 'oil' })).toThrow(
      /SPARKADE_PLATFORMER2_BACKDROPS must be one of pixel, painted/,
    );
    expect(() =>
      assertPlatformer2Settings({ platformer2: { backdrops: 'oil' as never } }, {}),
    ).toThrow(/platformer2.backdrops must be one of pixel, painted/);
  });
});

describe('a painted platformer backdrop', () => {
  const options = {
    gameTitle: 'Clockwork Hollow',
    tagline: 'Wind the sleeping city',
    role: 'level2' as const,
    sceneName: 'The Copper Canopy',
    sceneBeat: 'Climb through a forest of mechanical trees.',
    backdrop: 'factory',
    colors: '#10131f, #b66f2f, #f0c35a',
  };

  it('asks for far, hazy scenery in a painted style, not pixel art', () => {
    const prompt = buildPaintedPlatformerBackdropPrompt(options);
    expect(prompt).toContain('The Copper Canopy');
    expect(prompt).toContain('mechanical trees');
    expect(prompt).toContain('This is NOT pixel art');
    expect(prompt).toContain('paint only what is FAR AWAY');
    expect(prompt).toContain('atmospheric perspective');
    expect(prompt).toContain('Do NOT copy its drawing technique');
    expect(prompt).toContain('No hero, person, creature');
    // Nothing that asks for the pixel look.
    expect(prompt).not.toMatch(/16-bit|SNES|pixel clusters|crisp pixel-art technique/);
  });

  it('does not leak the boss into the final arena prompt', () => {
    const prompt = buildPaintedPlatformerBackdropPrompt({
      ...options,
      role: 'boss',
      sceneName: 'Star Maw — final arena',
      sceneBeat: 'The Star Maw blooms open, a station heart turned hungry sun.',
    });
    expect(prompt).not.toContain('Star Maw');
    expect(prompt).not.toContain('hungry sun');
    expect(prompt).toContain('Do not show or hint at the opponent');
  });

  it('is stored as a 4:1 full-colour plate shorter than the screen, whatever shape came back', async () => {
    for (const [width, height] of [
      [3200, 800],
      [2240, 1120],
    ] as const) {
      const input = await sharp({
        create: { width, height, channels: 3, background: '#4c6f91' },
      })
        .png()
        .toBuffer();
      const metadata = await sharp(await normalizePaintedPlatformerBackdrop(input)).metadata();
      expect(metadata.format).toBe('png');
      expect(metadata.width).toBe(PLATFORMER_PAINTED_BACKDROP_WIDTH);
      expect(metadata.height).toBe(PLATFORMER_PAINTED_BACKDROP_HEIGHT);
      // Not saved with the pixel plates' 128-colour palette.
      expect(metadata.isPalette).toBe(false);
    }
    // The game tells a painted plate by its being shorter than its 600-pixel canvas.
    expect(PLATFORMER_PAINTED_BACKDROP_HEIGHT).toBeLessThan(600);
    expect(PLATFORMER_BACKDROP_HEIGHT).toBe(600);
  });

  it('refuses a picture that is not landscape', async () => {
    const portrait = await sharp({
      create: { width: 800, height: 1200, channels: 3, background: '#4c6f91' },
    })
      .png()
      .toBuffer();
    await expect(normalizePaintedPlatformerBackdrop(portrait)).rejects.toThrow('not landscape');
  });
});

// ---- whole mock jobs ---------------------------------------------------------

function harness() {
  const root = mkdtempSync(join(tmpdir(), 'sparkade-p2-backdrops-'));
  cleanup.push(() => rmSync(root, { recursive: true, force: true }));
  const db = new Db(root);
  cleanup.push(() => db.close());
  const files = new GameFiles(root);
  const runner = new GenerationRunner(db, files, new ConfigStore(root), new SseHub());
  return { root, db, files, runner };
}

async function start(
  h: ReturnType<typeof harness>,
  key: string,
  requestedArchetype: 'platformer' | 'platformer2',
) {
  return h.runner.createJob({
    promptText: 'A gardener bounces through an overgrown greenhouse, stomping giant weeds.',
    sourceKind: 'typed',
    requestedArchetype,
    creationBrief: { version: 1, archetype: 'platformer' },
    photo: await sharp({ create: { width: 200, height: 240, channels: 3, background: '#7b4d34' } })
      .jpeg()
      .toBuffer(),
    idempotencyKey: key,
  });
}

async function finished(db: Db, jobId: string): Promise<JobRecord> {
  await vi.waitFor(
    () => expect(['done', 'failed', 'canceled']).toContain(db.getJob(jobId)?.status),
    { timeout: 120_000, interval: 25 },
  );
  return db.getJob(jobId)!;
}

const backdropRoles = Object.values(PLATFORMER_BACKDROP_ASSET_ROLES) as readonly string[];
const backdropEntries = (files: GameFiles, gameId: string) =>
  (readGameAssetManifest(join(files.gameDir(gameId), 'assets'))?.assets ?? []).filter((entry) =>
    backdropRoles.includes(entry.role),
  );

describe('a platformer2 job (mock)', () => {
  it('keeps the pixel plates with the setting at its default', async () => {
    const h = harness();
    const { jobId, gameId } = await start(h, 'backdrops-default', 'platformer2');
    expect((await finished(h.db, jobId)).status).toBe('done');
    const stored = backdropEntries(h.files, gameId);
    expect(stored).toHaveLength(4);
    for (const entry of stored) {
      expect(entry.promptVersion).toBe(PLATFORMER_BACKDROP_PROMPT_VERSION);
      expect([entry.width, entry.height]).toEqual([
        PLATFORMER_BACKDROP_WIDTH,
        PLATFORMER_BACKDROP_HEIGHT,
      ]);
    }
  }, 180_000);

  it('stores four painted plates when asked to', async () => {
    vi.stubEnv('SPARKADE_PLATFORMER2_BACKDROPS', 'painted');
    const h = harness();
    const { jobId, gameId } = await start(h, 'backdrops-painted', 'platformer2');
    expect((await finished(h.db, jobId)).status).toBe('done');
    const stored = backdropEntries(h.files, gameId);
    expect(stored.map((entry) => entry.role).sort()).toEqual([...backdropRoles].sort());
    for (const entry of stored) {
      expect(entry.promptVersion).toBe(PLATFORMER_PAINTED_BACKDROP_PROMPT_VERSION);
      expect([entry.width, entry.height]).toEqual([
        PLATFORMER_PAINTED_BACKDROP_WIDTH,
        PLATFORMER_PAINTED_BACKDROP_HEIGHT,
      ]);
    }
  }, 180_000);

  it("leaves today's platformer on its pixel plates whatever the setting says", async () => {
    vi.stubEnv('SPARKADE_PLATFORMER2_BACKDROPS', 'painted');
    const h = harness();
    const { jobId, gameId } = await start(h, 'backdrops-platformer', 'platformer');
    expect((await finished(h.db, jobId)).status).toBe('done');
    const stored = backdropEntries(h.files, gameId);
    expect(stored).toHaveLength(4);
    for (const entry of stored) {
      expect(entry.promptVersion).toBe(PLATFORMER_BACKDROP_PROMPT_VERSION);
      expect(entry.height).toBe(PLATFORMER_BACKDROP_HEIGHT);
    }
  }, 180_000);
});
