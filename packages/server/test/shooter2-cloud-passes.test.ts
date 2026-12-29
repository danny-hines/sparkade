// A V2 vertical shooter as a cloud host's passes (pipeline/durable-pass.ts),
// every painting and clip a step of its own. Mock provider throughout: no
// network, nothing paid.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  GENERATED_GAME_ASSET_FILES,
  SHOOTER2_ART_ROLE,
  type GameMetaFile,
  type Shooter2ArtManifest,
  type Shooter2Spec,
} from '@sparkade/shared';
import { executeProviderTask } from '../src/pipeline/durable-provider';
import { resolvedShooter2Settings } from '../src/pipeline/shooter2-settings';
import { defaultConfig } from '../src/storage/config';
import { runCloudPasses } from '../testing/cloud-passes';

const cleanup: (() => void)[] = [];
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

describe('a shooter2 job as cloud passes (mock)', () => {
  const config = () => ({ ...defaultConfig(), shooter2: resolvedShooter2Settings({}, {}) });

  it('asks for every painting once and stores the same game', async () => {
    const run = await runCloudPasses(
      config(),
      { ...inputs, photo: await photo(), idempotencyKey: 'shooter2-cloud' },
      { dir: tempDir() },
    );
    expect(run.checkpoint.state.job?.status).toBe('done');
    expect(run.read<Shooter2Spec>('game.json').archetype).toBe('shooter2');
    expect(run.read<GameMetaFile>('meta.json').archetype).toBe('shooter2');
    const edits = run.tasks.filter((task) => task.kind === 'image-edit');
    expect(edits.map((task) => task.request.role)).toContain('shooter2-loop');
    expect(new Set(edits.map((task) => task.request.role)).size).toBe(edits.length);
    expect(run.tasks.filter((task) => task.kind === 'music')).toHaveLength(4);
    const roles = run
      .read<{ assets: { role: string }[] }>('assets/manifest.json')
      .assets.map(({ role }) => role);
    expect(roles).toContain('shooter2Art');
    expect(roles.filter((role) => OLD_ART.test(role))).toEqual([]);
  }, 90_000);

  it('shows and goes on with what is painted while one painting is still to come', async () => {
    /** What was asked for and stored by the time the slow one was answered. */
    const asked: string[] = [];
    const stored = new Set<string>();
    let waiting = true;
    type Task = Parameters<typeof executeProviderTask>[0];
    // The paintings are asked for before the levels are written, as they are
    // in most jobs, so one is still unanswered when the last text comes in.
    const levels = (task: Task) => task.kind === 'text' && task.stage === 'levels';
    const slow = (task: Task) =>
      task.kind === 'image-edit' && task.request.role === 'shooter2-fleet-level1';
    const run = await runCloudPasses(
      config(),
      { ...inputs, photo: await photo(), idempotencyKey: 'shooter2-slow' },
      {
        dir: tempDir(),
        answer: (task, gameId) => {
          if (slow(task)) waiting = false;
          if (waiting && task.kind === 'image-edit') asked.push(task.request.role);
          return executeProviderTask(task, config(), gameId);
        },
        watch: {
          hold: (task) => levels(task) || slow(task),
          onPass: ({ files }) => {
            if (!waiting) return;
            for (const name of Object.keys(files))
              if (name.includes('/assets/')) stored.add(name.split('/').pop()!);
          },
        },
      },
    );
    expect(run.checkpoint.state.job?.status).toBe('done');
    // What is painted from the first paintings, and what is painted from those.
    for (const role of ['roll-1', 'wreck-1', 'wreck-2', 'ground-level1-2', 'ground-level1-3'])
      expect(asked).toContain(`shooter2-${role}`);
    // The player sees the ship: it does not wait for the enemies.
    const assets = GENERATED_GAME_ASSET_FILES as Readonly<Record<string, string>>;
    expect([...stored]).toContain(assets.shooter2Ship);
    expect([...stored]).toContain(assets.shooter2GroundLevel1Piece1);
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
      { ...inputs, idempotencyKey: 'shooter2-plain' },
      {
        dir: tempDir(),
        answer: refuse(
          /wreck-1|roll|ground-level2-1|ground-level1-3|loop|fleet-lancer|blast|2-cards|card-victory/,
        ),
      },
    );
    const files = Object.keys(plain.checkpoint.files);
    const assets = `games/${plain.gameId}/assets/`;
    const art = JSON.parse(
      Buffer.from(
        plain.checkpoint.files[`${assets}${GENERATED_GAME_ASSET_FILES[SHOOTER2_ART_ROLE]}`]!,
        'base64',
      ).toString(),
    ) as Shooter2ArtManifest;
    expect(art.boss.stages).toBe(1);
    expect(art.grounds.Level2).toBeUndefined();
    expect(art.grounds.Level1!.height).toBeLessThan(art.grounds.Level3!.height);
    expect(art.grounds.Boss).toBeDefined();
    // Without the sheet of three the scenes are painted alone, and the one no
    // painter could make of the ship is painted the older way.
    for (const scene of ['storyIntro', 'storyVictory', 'storyDefeat'] as const)
      expect(files).toContain(`${assets}${GENERATED_GAME_ASSET_FILES[scene]}`);

    await expect(
      runCloudPasses(
        config(),
        { ...inputs, idempotencyKey: 'shooter2-no-ship' },
        { dir: tempDir(), answer: refuse(/shooter2-ship/) },
      ),
    ).rejects.toThrow(/The ship could not be painted/);
  }, 90_000);
});
