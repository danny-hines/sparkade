// A V2 vertical shooter through the whole pipeline on a local server (as a
// cloud host's passes: shooter2-cloud-passes.test.ts). Mock provider
// throughout: its painter draws plain stand-ins, which go through the real
// cutting and packing. Nothing is paid.
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  GENERATED_GAME_ASSET_FILES,
  SHOOTER2_ART_ROLE,
  SHOOTER2_MUSIC_ROLES,
  shooter2GroundRoles,
  type Shooter2ArtManifest,
  type Shooter2Spec,
} from '@sparkade/shared';
import { readGameAssetManifest } from '../src/assets/manifest';
import { diagnosticsForSpec } from '../src/pipeline/repair-analysis';
import { GenerationRunner } from '../src/pipeline/runner';
import { SseHub } from '../src/pipeline/sse';
import { ConfigStore } from '../src/storage/config';
import { Db } from '../src/storage/db';
import { GameFiles } from '../src/storage/files';

const cleanup: (() => void)[] = [];
beforeEach(() => {
  vi.stubEnv('SPARKADE_PROVIDER', 'mock');
  vi.stubEnv('SPARKADE_MOCK_FAST', '1');
  vi.stubEnv('SPARKADE_SHOOTER2_GENERATION', '1');
});
afterEach(() => {
  while (cleanup.length) cleanup.pop()!();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
const tempDir = () => {
  const dir = mkdtempSync(join(tmpdir(), 'sparkade-s2-'));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};
const photo = () =>
  sharp({ create: { width: 200, height: 240, channels: 3, background: '#7b4d34' } })
    .jpeg()
    .toBuffer();
const inputs = {
  promptText: 'A lighthouse keeper flies a little brass plane against a fleet of iron moths.',
  sourceKind: 'typed' as const,
  requestedArchetype: 'shooter2' as const,
};
/** The old shooter's own art, which a V2 game never has. */
const OLD_ART = /^shooter(PlayerCraft|Boss|Enemy|Backdrop)|Backdrop/i;

describe('a shooter2 job on a local server (mock)', () => {
  it('is designed as a shooter, painted, and stored as shooter2 with its levels', async () => {
    const root = tempDir();
    const db = new Db(root);
    cleanup.push(() => db.close());
    const files = new GameFiles(root);
    const runner = new GenerationRunner(db, files, new ConfigStore(root), new SseHub());
    const { jobId, gameId } = runner.createJob({
      ...inputs,
      photo: await photo(),
      idempotencyKey: 'shooter2-local',
    });
    await vi.waitFor(
      () => {
        const job = db.getJob(jobId)!;
        if (job.status === 'failed') throw new Error(JSON.stringify(job.error));
        expect(job.status).toBe('done');
      },
      { timeout: 60_000, interval: 100 },
    );

    const spec = files.readSpec(gameId) as unknown as Shooter2Spec;
    expect(spec.archetype).toBe('shooter2');
    expect(diagnosticsForSpec(spec)).toEqual([]);
    expect(Object.keys(spec.flight.stages)).toEqual(['level1', 'level2', 'level3']);
    expect(spec.flight.stages.level3.pace).toBeGreaterThan(spec.flight.stages.level1.pace!);
    expect(files.readMeta(gameId)?.archetype).toBe('shooter2');
    expect(db.getGame(gameId)?.archetype).toBe('shooter2');

    const dir = join(root, 'games', gameId, 'assets');
    const assets = readGameAssetManifest(dir)!.assets;
    const roles = assets.map(({ role }) => role);
    for (const role of [
      SHOOTER2_ART_ROLE,
      'shooter2Ship',
      'shooter2Roll',
      'shooter2Cast',
      'shooter2Boss1',
      'shooter2Boss3',
      ...Object.values(SHOOTER2_MUSIC_ROLES),
      'keyArt',
      'storyIntro',
      'storyBoss',
      'storyVictory',
      'storyDefeat',
      'generatedPortrait',
    ])
      expect(roles).toContain(role);
    expect(roles.filter((role) => OLD_ART.test(role))).toEqual([]);

    // The JSON says how many pieces each ground has, and they are all there.
    const art = JSON.parse(
      readFileSync(join(dir, GENERATED_GAME_ASSET_FILES[SHOOTER2_ART_ROLE]), 'utf8'),
    ) as Shooter2ArtManifest;
    for (const ground of ['Level1', 'Level2', 'Level3', 'Boss'] as const) {
      const pieces = shooter2GroundRoles(ground).filter((role) => roles.includes(role));
      expect(pieces).toHaveLength(art.grounds[ground]!.pieces);
    }
    for (const { filename } of assets)
      expect(statSync(join(dir, filename)).size).toBeGreaterThan(0);

    // The player sees their ship before it can be flown.
    const told = db
      .generationEventsForJob(jobId)
      .filter(({ kind }) => kind === 'asset')
      .map(({ payload }) => payload?.role);
    expect(told.indexOf('shooter2Ship')).toBeGreaterThan(-1);
    expect(told.indexOf('shooter2Ship')).toBeLessThan(told.indexOf('shooter2Roll'));

    // Every painting is in the ledger once, the old shooter's calls are not.
    const paintings = db.usageForJob(jobId).filter(({ stage }) => stage.startsWith('image:'));
    const names = paintings.map(({ stage }) => stage.slice('image:'.length));
    expect(new Set(names).size).toBe(names.length);
    expect(names.filter((name) => name.startsWith('shooter2-ground-'))).toHaveLength(12);
    // One picture for the cards that show the pilot, one for the boss's.
    expect(names.filter((name) => name.startsWith('shooter2-card')).sort()).toEqual([
      'shooter2-card-boss',
      'shooter2-cards',
    ]);
    // The cover is one of its own paintings, and the portraits fill the box of a
    // story card pixel for pixel.
    for (const role of ['cover', 'portrait', 'sad']) expect(names).toContain(`shooter2-${role}`);
    for (const role of ['keyArt', 'portrait', 'generatedPortrait'])
      expect(names).not.toContain(role);
    expect(paintings.map(({ model }) => model)).not.toContain('muse-image-1.0');
    for (const role of ['generatedPortrait', 'generatedPortraitDefeat'])
      expect(assets.find((asset) => asset.role === role)).toMatchObject({
        width: 128,
        height: 128,
      });
    expect(names.filter((name) => /^shooter-|backdrop|enemy/.test(name))).toEqual([]);
    expect(db.usageForJob(jobId).filter(({ stage }) => stage === 'world')).toHaveLength(1);
  }, 90_000);
});
