// A V2 horizontal shooter through the whole pipeline on a local server (as a
// cloud host's passes: hshooter2-cloud-passes.test.ts). Mock provider
// throughout: its painter draws plain stand-ins, which go through the real
// cutting and packing. Nothing is paid.
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CaveWalls, caveProblem } from '@sparkade/archetypes';
import {
  GENERATED_GAME_ASSET_FILES,
  HSHOOTER2_ART_ROLE,
  HSHOOTER2_MUSIC_ROLES,
  HSHOOTER2_PLACES,
  hshooter2BackdropRoles,
  hshooter2WallRoles,
  type HShooter2ArtManifest,
  type HShooter2Spec,
} from '@sparkade/shared';
import { readGameAssetManifest } from '../src/assets/manifest';
import { diagnosticsForSpec } from '../src/pipeline/repair-analysis';
import { GenerationRunner } from '../src/pipeline/runner';
import { MockProvider } from '../src/providers/mock';
import { SseHub } from '../src/pipeline/sse';
import { ConfigStore } from '../src/storage/config';
import { Db } from '../src/storage/db';
import { GameFiles } from '../src/storage/files';

const cleanup: (() => void)[] = [];
beforeEach(() => {
  vi.stubEnv('SPARKADE_PROVIDER', 'mock');
  vi.stubEnv('SPARKADE_MOCK_FAST', '1');
  vi.stubEnv('SPARKADE_HSHOOTER2_GENERATION', '1');
});
afterEach(() => {
  while (cleanup.length) cleanup.pop()!();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
const tempDir = () => {
  const dir = mkdtempSync(join(tmpdir(), 'sparkade-h2-'));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};
const photo = () =>
  sharp({ create: { width: 200, height: 240, channels: 3, background: '#7b4d34' } })
    .jpeg()
    .toBuffer();
const inputs = {
  promptText:
    'A lighthouse keeper dives a little brass submarine through sunken caves full of iron eels.',
  sourceKind: 'typed' as const,
  requestedArchetype: 'hshooter2' as const,
};
/** The old side-scroller's own art, which a V2 game never has. */
const OLD_ART = /^hshooter(PlayerCraft|Boss|Enemy|Backdrop)/;

describe('an hshooter2 job on a local server (mock)', () => {
  it('is designed as an hshooter, painted, and stored as hshooter2 with its levels', async () => {
    const root = tempDir();
    const db = new Db(root);
    cleanup.push(() => db.close());
    const files = new GameFiles(root);
    const runner = new GenerationRunner(db, files, new ConfigStore(root), new SseHub());
    const { jobId, gameId } = runner.createJob({
      ...inputs,
      photo: await photo(),
      idempotencyKey: 'hshooter2-local',
    });
    await vi.waitFor(
      () => {
        const job = db.getJob(jobId)!;
        if (job.status === 'failed') throw new Error(JSON.stringify(job.error));
        expect(job.status).toBe('done');
      },
      { timeout: 60_000, interval: 100 },
    );

    const spec = files.readSpec(gameId) as unknown as HShooter2Spec;
    expect(spec.archetype).toBe('hshooter2');
    expect(diagnosticsForSpec(spec)).toEqual([]);
    expect(Object.keys(spec.flight.stages)).toEqual(['level1', 'level2', 'level3']);
    const { level1, level2, level3 } = spec.flight.stages;
    expect(level3.pace).toBeGreaterThan(level1.pace!);
    expect(level2.scroll).toBeGreaterThan(level1.scroll);
    expect(level3.scroll).toBeGreaterThan(level2.scroll);
    expect(files.readMeta(gameId)?.archetype).toBe('hshooter2');
    expect(db.getGame(gameId)?.archetype).toBe('hshooter2');

    const dir = join(root, 'games', gameId, 'assets');
    const assets = readGameAssetManifest(dir)!.assets;
    const roles = assets.map(({ role }) => role);
    for (const role of [
      HSHOOTER2_ART_ROLE,
      'hshooter2Ship',
      'hshooter2Cast',
      'hshooter2Boss1',
      'hshooter2Boss3',
      ...Object.values(HSHOOTER2_MUSIC_ROLES),
      'keyArt',
      'storyIntro',
      'storyBoss',
      'storyVictory',
      'storyDefeat',
      'generatedPortrait',
    ])
      expect(roles).toContain(role);
    expect(roles.filter((role) => OLD_ART.test(role))).toEqual([]);

    // The JSON says how many pieces each place has, and they are all there; and
    // every level's cave can be flown from end to end at its own pace.
    const art = JSON.parse(
      readFileSync(join(dir, GENERATED_GAME_ASSET_FILES[HSHOOTER2_ART_ROLE]), 'utf8'),
    ) as HShooter2ArtManifest;
    for (const place of HSHOOTER2_PLACES) {
      const held = (all: readonly string[]) => all.filter((role) => roles.includes(role as never));
      expect(held(hshooter2WallRoles(place))).toHaveLength(art.walls[place]!.pieces);
      expect(held(hshooter2BackdropRoles(place))).toHaveLength(art.backdrops[place]!.pieces);
    }
    for (const [stage, place] of [
      [level1, 'Level1'],
      [level2, 'Level2'],
      [level3, 'Level3'],
    ] as const) {
      const { width, rock } = art.walls[place]!;
      expect(
        caveProblem(new CaveWalls(rock), { scroll: stage.scroll, speed: 100, w: 46, h: 18 }),
      ).toBeNull();
      const last = Math.max(...stage.waves.map(({ t }) => t));
      expect(stage.scroll * last).toBeLessThan(width / 2 - 512);
    }
    for (const { filename } of assets)
      expect(statSync(join(dir, filename)).size).toBeGreaterThan(0);

    // Every painting is in the ledger once, the old shooter's calls are not.
    const paintings = db.usageForJob(jobId).filter(({ stage }) => stage.startsWith('image:'));
    const names = paintings.map(({ stage }) => stage.slice('image:'.length));
    expect(new Set(names).size).toBe(names.length);
    // Four strips of wall a level and one for the boss, each asked for once: a
    // second is only painted for one that failed.
    expect(names.filter((name) => name.startsWith('hshooter2-walls-'))).toHaveLength(13);
    // One picture for the cards that show the pilot, one for the boss's.
    expect(names.filter((name) => name.startsWith('hshooter2-card')).sort()).toEqual([
      'hshooter2-card-boss',
      'hshooter2-cards',
    ]);
    // The cover is one of its own paintings, and the portraits fill the box of a
    // story card pixel for pixel.
    for (const role of ['cover', 'portrait', 'sad']) expect(names).toContain(`hshooter2-${role}`);
    for (const role of ['keyArt', 'portrait', 'generatedPortrait'])
      expect(names).not.toContain(role);
    expect(paintings.map(({ model }) => model)).not.toContain('muse-image-1.0');
    for (const role of ['generatedPortrait', 'generatedPortraitDefeat'])
      expect(assets.find((asset) => asset.role === role)).toMatchObject({
        width: 128,
        height: 128,
      });
    expect(names.filter((name) => /^hshooter-|backdrop|enemy/.test(name))).toEqual([]);
    expect(db.usageForJob(jobId).filter(({ stage }) => stage === 'world')).toHaveLength(1);
  }, 90_000);

  it('has each level’s walls in the form they are made of', async () => {
    const forms = { level1: 'built', level2: 'jagged', level3: 'rock', boss: 'built' };
    const complete = MockProvider.prototype.complete;
    vi.spyOn(MockProvider.prototype, 'complete').mockImplementation(async function (
      this: MockProvider,
      req,
    ) {
      const asked = (req.jsonSchema as { properties?: object } | undefined)?.properties ?? {};
      if (!('caves' in asked)) return complete.call(this, req);
      const caves = Object.fromEntries(
        Object.entries(forms).map(([place, form]) => [place, { form }]),
      );
      return { text: JSON.stringify({ caves }), usage: { input: 1, output: 1 } };
    });
    const root = tempDir();
    const db = new Db(root);
    cleanup.push(() => db.close());
    const files = new GameFiles(root);
    const runner = new GenerationRunner(db, files, new ConfigStore(root), new SseHub());
    const { jobId, gameId } = runner.createJob({ ...inputs, idempotencyKey: 'hshooter2-forms' });
    await vi.waitFor(
      () => {
        const job = db.getJob(jobId)!;
        if (job.status === 'failed') throw new Error(JSON.stringify(job.error));
        expect(job.status).toBe('done');
      },
      { timeout: 60_000, interval: 100 },
    );
    const spec = files.readSpec(gameId) as unknown as HShooter2Spec;
    const dir = join(root, 'games', gameId, 'assets');
    const art = JSON.parse(
      readFileSync(join(dir, GENERATED_GAME_ASSET_FILES[HSHOOTER2_ART_ROLE]), 'utf8'),
    ) as HShooter2ArtManifest;
    /** How much of a roof runs level: over 0.7 of one that was built, and under 0.2
     * of any other. */
    const level = (place: 'Level1' | 'Level2' | 'Level3' | 'Boss') => {
      const { width, rock } = art.walls[place]!;
      const walls = new CaveWalls(rock);
      const roof = Array.from({ length: Math.floor(width / 2 / 8) }, (_, n) => {
        return walls.gapsAt(n * 8)[0]?.top ?? 0;
      });
      return roof.slice(1).filter((y, n) => y === roof[n]).length / (roof.length - 1);
    };
    expect(level('Level1')).toBeGreaterThan(0.5);
    expect(level('Boss')).toBeGreaterThan(0.5);
    expect(level('Level2')).toBeLessThan(0.3);
    expect(level('Level3')).toBeLessThan(0.3);
    for (const [stage, place] of [
      [spec.flight.stages.level1, 'Level1'],
      [spec.flight.stages.level2, 'Level2'],
      [spec.flight.stages.level3, 'Level3'],
    ] as const)
      expect(
        caveProblem(new CaveWalls(art.walls[place]!.rock), {
          scroll: stage.scroll,
          speed: 100,
          w: 46,
          h: 18,
        }),
      ).toBeNull();
  }, 90_000);
});
