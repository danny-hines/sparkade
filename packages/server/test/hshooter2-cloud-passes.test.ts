// A V2 horizontal shooter as a cloud host's passes (pipeline/durable-pass.ts),
// every painting and clip a step of its own. Mock provider throughout: no
// network, nothing paid.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CaveWalls, caveProblem } from '@sparkade/archetypes';
import {
  GENERATED_GAME_ASSET_FILES,
  HSHOOTER2_ART_ROLE,
  type GameMetaFile,
  type HShooter2ArtManifest,
  type HShooter2Spec,
} from '@sparkade/shared';
import { executeProviderTask } from '../src/pipeline/durable-provider';
import { resolvedHShooter2Settings } from '../src/pipeline/hshooter2-settings';
import { defaultConfig } from '../src/storage/config';
import { runCloudPasses } from '../testing/cloud-passes';

const cleanup: (() => void)[] = [];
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

describe('an hshooter2 job as cloud passes (mock)', () => {
  const config = () => ({ ...defaultConfig(), hshooter2: resolvedHShooter2Settings({}, {}) });

  it('asks for every painting once and stores the same game', async () => {
    const run = await runCloudPasses(
      config(),
      { ...inputs, photo: await photo(), idempotencyKey: 'hshooter2-cloud' },
      { dir: tempDir() },
    );
    expect(run.checkpoint.state.job?.status).toBe('done');
    expect(run.read<HShooter2Spec>('game.json').archetype).toBe('hshooter2');
    expect(run.read<GameMetaFile>('meta.json').archetype).toBe('hshooter2');
    const edits = run.tasks.filter((task) => task.kind === 'image-edit');
    expect(edits.map((task) => task.request.role)).toContain('hshooter2-walls-boss-1a');
    expect(new Set(edits.map((task) => task.request.role)).size).toBe(edits.length);
    expect(run.tasks.filter((task) => task.kind === 'music')).toHaveLength(4);
    const roles = run
      .read<{ assets: { role: string }[] }>('assets/manifest.json')
      .assets.map(({ role }) => role);
    expect(roles).toContain('hshooter2Art');
    expect(roles.filter((role) => OLD_ART.test(role))).toEqual([]);
  }, 90_000);

  // The first real one from a cabinet was refused twice over walls its caves do
  // not have, after minutes of repairs (2026-12-27).
  it('is not held to the walls an hshooter would have', async () => {
    const run = await runCloudPasses(
      config(),
      { ...inputs, idempotencyKey: 'hshooter2-walls' },
      {
        dir: tempDir(),
        answer: async (task, gameId) => {
          const answer = await executeProviderTask(task, config(), gameId);
          if (task.kind !== 'text' || task.stage !== 'levels' || answer.kind !== 'text')
            return answer;
          const drawn = JSON.parse(answer.response.text) as {
            levels: { tileRuns: unknown; waves: object[] }[];
          };
          // Rock from top to bottom, a row that is none, and more turrets in one
          // column than it has room for.
          drawn.levels[0]!.tileRuns = Array.from({ length: 19 }, () => [['#', 300]]);
          drawn.levels[1]!.tileRuns = [['?', -4]];
          Object.assign(drawn.levels[2]!.waves[0]!, {
            enemyType: 'turret',
            count: 3,
            formation: 'line',
          });
          return { ...answer, response: { ...answer.response, text: JSON.stringify(drawn) } };
        },
      },
    );
    expect(run.checkpoint.state.job?.status).toBe('done');
    const asked = run.tasks.flatMap((task) => (task.kind === 'text' ? [task.stage] : []));
    expect(asked).not.toContain('repair');
    expect(asked.filter((stage) => stage === 'levels')).toHaveLength(1);
  }, 90_000);

  it('does without what cannot be painted, and fails without the ship', async () => {
    const refuse =
      (pattern: RegExp) =>
      async (task: Parameters<typeof executeProviderTask>[0], gameId: string) => {
        if (task.kind === 'image-edit' && pattern.test(task.request.role))
          throw new Error('refused');
        return executeProviderTask(task, config(), gameId);
      };
    const plain = await runCloudPasses(
      config(),
      { ...inputs, idempotencyKey: 'hshooter2-plain' },
      {
        dir: tempDir(),
        answer: refuse(
          /wreck-1|walls-level2-1|walls-level1-3|walls-boss|far-level3|fleet-lancer|blast|2-cards|card-victory/,
        ),
      },
    );
    const files = Object.keys(plain.checkpoint.files);
    const assets = `games/${plain.gameId}/assets/`;
    const art = JSON.parse(
      Buffer.from(
        plain.checkpoint.files[`${assets}${GENERATED_GAME_ASSET_FILES[HSHOOTER2_ART_ROLE]}`]!,
        'base64',
      ).toString(),
    ) as HShooter2ArtManifest;
    expect(art.boss.stages).toBe(1);
    expect(art.backdrops.Level3).toBeUndefined();
    expect(art.backdrops.Level1).toBeDefined();
    // A cave is there whatever happens, as long as the level: its own mirror
    // image after a strip that failed, or drawn when none could be painted.
    for (const place of ['Level1', 'Level2'] as const) {
      expect(art.walls[place]!.width).toBe(art.walls.Level3!.width);
      const walls = new CaveWalls(art.walls[place]!.rock);
      expect(caveProblem(walls, { scroll: 60, speed: 100, w: 46, h: 18 }), place).toBeNull();
    }
    expect(art.walls.Boss!.pieces).toBeGreaterThan(0);
    // Without the sheet of three the scenes are painted alone, and the one no
    // painter could make of the ship is painted the older way.
    for (const scene of ['storyIntro', 'storyVictory', 'storyDefeat'] as const)
      expect(files).toContain(`${assets}${GENERATED_GAME_ASSET_FILES[scene]}`);

    await expect(
      runCloudPasses(
        config(),
        { ...inputs, idempotencyKey: 'hshooter2-no-ship' },
        { dir: tempDir(), answer: refuse(/hshooter2-ship/) },
      ),
    ).rejects.toThrow(/The ship could not be painted/);
  }, 90_000);
});
