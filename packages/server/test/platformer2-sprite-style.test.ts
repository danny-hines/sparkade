// platformer2 painted sprites (platformer2.spriteStyle: painted): the enemies,
// pickups, projectiles and boss as hand-painted art in place of pixel art:
// the same calls with other words, stored smooth and in full colour at twice
// the pixel-art size. Mock mode: nothing is sent.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JobRecord } from '@sparkade/shared';
import { mockGeneratedImage } from '../src/assets/game-art';
import { readGameAssetManifest } from '../src/assets/manifest';
import {
  buildPlatformerBossCandidatePrompt,
  buildPlatformerBossJudgePrompt,
  processGeneratedPlatformerBoss,
} from '../src/assets/platformer-boss';
import {
  buildPlatformerEnemyCandidatePrompt,
  buildPlatformerEnemyJudgePrompt,
  processGeneratedPlatformerEnemy,
} from '../src/assets/platformer-enemy';
import {
  buildPlatformerPropBoardPrompt,
  buildPlatformerPropPrompt,
  processGeneratedPlatformerProp,
} from '../src/assets/platformer-prop';
import { PAINTED_SPRITE_SCALE, styledPromptVersion } from '../src/assets/sprite-style';
import {
  assertPlatformer2Settings,
  platformer2SpriteStyle,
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

const game = { gameTitle: 'Clockwork Canopy', tagline: 'Wind the forest back to life' };
const colors = '#181425, #ffcd75, #d04648';
const enemy = (style?: 'pixel' | 'painted') =>
  buildPlatformerEnemyCandidatePrompt({
    ...game,
    role: 'walker',
    concept: 'A clockwork beetle patrol',
    colors,
    candidateId: 'W1',
    ...(style ? { style } : {}),
  });
const boss = (style?: 'pixel' | 'painted') =>
  buildPlatformerBossCandidatePrompt({
    bossName: 'The Rust Queen',
    bossIntro: 'She winds the forest down.',
    colors,
    candidateId: 'B1',
    ...(style ? { style } : {}),
  });
const prop = (role: 'collectible' | 'heroProjectile', style?: 'pixel' | 'painted') => ({
  ...game,
  premise: 'A gardener winds a clockwork forest back to life.',
  role,
  colors,
  ...(style ? { style } : {}),
});
const PIXEL_WORDS = /pixel art|pixel-art|SNES|16-bit|pixel clusters|96x96|192x192|12x12|8x8/;

describe('the platformer2 sprite style setting', () => {
  it('is pixel by default, read from config, and overridden by the environment', () => {
    expect(platformer2SpriteStyle({}, {})).toBe('pixel');
    expect(platformer2SpriteStyle({ platformer2: { spriteStyle: 'painted' } }, {})).toBe('painted');
    expect(
      platformer2SpriteStyle(
        { platformer2: { spriteStyle: 'painted' } },
        { SPARKADE_PLATFORMER2_SPRITE_STYLE: 'pixel' },
      ),
    ).toBe('pixel');
    expect(resolvedPlatformer2Settings({}, {}).spriteStyle).toBe('pixel');
  });

  it('refuses a value it does not know, at start', () => {
    expect(() =>
      assertPlatformer2Settings({}, { SPARKADE_PLATFORMER2_SPRITE_STYLE: 'watercolour' }),
    ).toThrow(/SPARKADE_PLATFORMER2_SPRITE_STYLE must be one of pixel, painted/);
    expect(() =>
      platformer2SpriteStyle({ platformer2: { spriteStyle: 'vector' as never } }, {}),
    ).toThrow(/platformer2\.spriteStyle must be one of/);
  });
});

describe('a painted sprite prompt', () => {
  it('leaves the pixel prompts word for word when no style is given', () => {
    expect(enemy()).toBe(enemy('pixel'));
    expect(boss()).toBe(boss('pixel'));
    expect(buildPlatformerPropPrompt(prop('collectible'))).toBe(
      buildPlatformerPropPrompt(prop('collectible', 'pixel')),
    );
    for (const prompt of [enemy(), boss(), buildPlatformerPropPrompt(prop('collectible'))])
      expect(prompt).toMatch(/16-bit SNES-era/);
  });

  it('asks for hand-painted art and never for pixel art', () => {
    const painted = [
      enemy('painted'),
      boss('painted'),
      buildPlatformerPropPrompt(prop('collectible', 'painted')),
      buildPlatformerPropPrompt(prop('heroProjectile', 'painted')),
      buildPlatformerPropBoardPrompt([
        prop('collectible', 'painted'),
        prop('heroProjectile', 'painted'),
      ]),
    ];
    for (const prompt of painted) {
      expect(prompt).toContain('hand-painted 2D game art');
      expect(prompt).toContain('This is NOT pixel art');
      expect(prompt.replace('This is NOT pixel art', '')).not.toMatch(PIXEL_WORDS);
      // The rest of the contract is the same: one subject on flat green.
      expect(prompt).toContain('#00ff00');
    }
    expect(enemy('painted')).toContain('faces strictly toward the LEFT');
    expect(boss('painted')).toContain('The Rust Queen');
  });

  it('tells the art director which finish to look for', () => {
    const enemies = [{ id: 'W1', role: 'walker' as const, concept: 'A clockwork beetle patrol' }];
    const bosses = [{ id: 'B1' }];
    expect(buildPlatformerEnemyJudgePrompt(enemies).system).toMatch(/native pixel-art technique/);
    expect(buildPlatformerBossJudgePrompt(bosses as never).system).toMatch(
      /crisp native pixel technique/,
    );
    for (const system of [
      buildPlatformerEnemyJudgePrompt(enemies, 'painted').system,
      buildPlatformerBossJudgePrompt(bosses as never, 'painted').system,
    ]) {
      expect(system).toContain('hand-painted platform game');
      expect(system).toContain('a clean hand-painted finish (not pixel art)');
      expect(system).not.toMatch(/SNES|native pixel/);
    }
  });

  it('carries the style in the prompt version, so stored pixel art is never reused as painted', () => {
    expect(styledPromptVersion('platformer-enemy-v1', 'pixel')).toBe('platformer-enemy-v1');
    expect(styledPromptVersion('platformer-enemy-v1', 'painted')).toBe(
      'platformer-enemy-v1+painted',
    );
  });
});

describe('a painted sprite as stored', () => {
  /** The picture's size and how many soft (partly transparent) edge pixels
   * it has. */
  const look = async (png: Buffer) => {
    const meta = await sharp(png).metadata();
    const { data } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    let soft = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i]! > 8 && data[i]! < 247) soft++;
    return { width: meta.width, height: meta.height, soft };
  };

  it('is twice the pixel-art size, smooth at its edges and in full colour', async () => {
    expect(PAINTED_SPRITE_SCALE).toBe(2);
    const source = await mockGeneratedImage(enemy());
    const pixel = await look((await processGeneratedPlatformerEnemy(source, 'walker')).png);
    const painted = await processGeneratedPlatformerEnemy(source, 'walker', 'painted');
    const smooth = await look(painted.png);
    expect([pixel.width, pixel.height]).toEqual([96, 96]);
    // Pixel art keeps hard edges.
    expect(pixel.soft).toBe(0);
    expect([smooth.width, smooth.height]).toEqual([192, 192]);
    expect(smooth.soft).toBeGreaterThan(0);
    // Still standing on the canvas's bottom edge.
    expect(painted.metrics.outputBounds.top + painted.metrics.outputBounds.height).toBe(192);
  });

  it('scales the boss, pickups and projectiles the same way', async () => {
    const bossPng = await processGeneratedPlatformerBoss(
      await mockGeneratedImage(boss()),
      'painted',
    );
    expect(await look(bossPng.png)).toMatchObject({ width: 384, height: 384 });
    const pickup = await processGeneratedPlatformerProp(
      await mockGeneratedImage(buildPlatformerPropPrompt(prop('collectible'))),
      'collectible',
      'painted',
    );
    expect(await look(pickup.png)).toMatchObject({ width: 96, height: 96 });
    const shot = await processGeneratedPlatformerProp(
      await mockGeneratedImage(buildPlatformerPropPrompt(prop('heroProjectile'))),
      'heroProjectile',
      'painted',
    );
    expect(await look(shot.png)).toMatchObject({ width: 64, height: 64 });
  });
});

// ---- whole mock jobs ---------------------------------------------------------

function harness() {
  const root = mkdtempSync(join(tmpdir(), 'sparkade-p2-sprites-'));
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

/** The stored width of every enemy, pickup, projectile and boss picture. */
const spriteWidths = (files: GameFiles, gameId: string) => {
  const kinds: Record<string, number[]> = { enemy: [], pickup: [], projectile: [], boss: [] };
  for (const entry of readGameAssetManifest(join(files.gameDir(gameId), 'assets'))?.assets ?? []) {
    const kind = /^platformerEnemy/.test(entry.role)
      ? 'enemy'
      : /^platformerProp(Hero|Enemy)Projectile$/.test(entry.role)
        ? 'projectile'
        : /^platformerProp(?!ExitGate|Checkpoint|Spring)/.test(entry.role)
          ? 'pickup'
          : entry.role === 'platformerBoss'
            ? 'boss'
            : null;
    if (kind) kinds[kind]!.push(entry.width!);
  }
  return kinds;
};
const all = (widths: number[], width: number) =>
  widths.length > 0 && widths.every((w) => w === width);

describe('a platformer2 job (mock)', () => {
  it('keeps pixel sprites with the setting at its default', async () => {
    const h = harness();
    const { jobId, gameId } = await start(h, 'sprites-default', 'platformer2');
    expect((await finished(h.db, jobId)).status).toBe('done');
    const widths = spriteWidths(h.files, gameId);
    expect(all(widths.enemy!, 96)).toBe(true);
    expect(all(widths.pickup!, 48)).toBe(true);
    expect(all(widths.projectile!, 32)).toBe(true);
    expect(all(widths.boss!, 192)).toBe(true);
  }, 180_000);

  it('stores painted sprites at twice the size when asked to', async () => {
    vi.stubEnv('SPARKADE_PLATFORMER2_SPRITE_STYLE', 'painted');
    const h = harness();
    const { jobId, gameId } = await start(h, 'sprites-painted', 'platformer2');
    expect((await finished(h.db, jobId)).status).toBe('done');
    const widths = spriteWidths(h.files, gameId);
    expect(all(widths.enemy!, 192)).toBe(true);
    expect(all(widths.pickup!, 96)).toBe(true);
    expect(all(widths.projectile!, 64)).toBe(true);
    expect(all(widths.boss!, 384)).toBe(true);
    // The scenes are painted too, at every pixel the card shows.
    const { assets } = readGameAssetManifest(join(h.files.gameDir(gameId), 'assets'))!;
    const story = assets.filter(({ role }) => role.startsWith('story'));
    expect(story).toHaveLength(4);
    for (const scene of story) {
      expect(scene).toMatchObject({ width: 840, height: 360 });
      expect(scene.promptVersion).toMatch(/\+painted$/);
    }
  }, 180_000);

  it("leaves today's platformer on pixel sprites whatever the setting says", async () => {
    vi.stubEnv('SPARKADE_PLATFORMER2_SPRITE_STYLE', 'painted');
    const h = harness();
    const { jobId, gameId } = await start(h, 'sprites-platformer', 'platformer');
    expect((await finished(h.db, jobId)).status).toBe('done');
    const widths = spriteWidths(h.files, gameId);
    expect(all(widths.enemy!, 96)).toBe(true);
    expect(all(widths.boss!, 192)).toBe(true);
  }, 180_000);
});
