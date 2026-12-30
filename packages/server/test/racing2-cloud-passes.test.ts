// A V2 racer as a cloud host's passes (pipeline/durable-pass.ts), every
// painting a step of its own, and what it does without the ones it cannot have.
// Mock provider throughout: no network, nothing paid.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  GENERATED_GAME_ASSET_FILES,
  type GameMetaFile,
  type Racing2ArtManifest,
  type Racing2Spec,
} from '@sparkade/shared';
import { executeProviderTask } from '../src/pipeline/durable-provider';
import { resolvedRacing2Settings } from '../src/pipeline/racing2-settings';
import { defaultConfig } from '../src/storage/config';
import { runCloudPasses } from '../testing/cloud-passes';

const cleanup: (() => void)[] = [];
afterEach(() => {
  while (cleanup.length) cleanup.pop()!();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
const tempDir = () => {
  const dir = mkdtempSync(join(tmpdir(), 'sparkade-r2-'));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};
const photo = () =>
  sharp({ create: { width: 200, height: 240, channels: 3, background: '#7b4d34' } })
    .jpeg()
    .toBuffer();
const inputs = {
  promptText: 'A baker enters the harbour town’s jet ski race.',
  sourceKind: 'typed' as const,
  requestedArchetype: 'racing2' as const,
};
const config = () => ({ ...defaultConfig(), racing2: resolvedRacing2Settings({}, {}) });
const refuse =
  (pattern: RegExp) => async (task: Parameters<typeof executeProviderTask>[0], gameId: string) => {
    if (task.kind === 'image-edit' && pattern.test(task.request.role)) throw new Error('refused');
    return executeProviderTask(task, config(), gameId);
  };
const OLD_ART = /^racing(?!2)/;

describe('a racing2 job as cloud passes (mock)', () => {
  it('asks for every painting once and stores the same game', async () => {
    const run = await runCloudPasses(
      config(),
      { ...inputs, photo: await photo(), idempotencyKey: 'racing2-cloud' },
      { dir: tempDir() },
    );
    expect(run.checkpoint.state.job?.status).toBe('done');
    expect(run.read<Racing2Spec>('game.json').archetype).toBe('racing2');
    expect(run.read<GameMetaFile>('meta.json').archetype).toBe('racing2');
    const names = run.tasks
      .filter((task) => task.kind === 'image-edit')
      .map((task) => task.request.role);
    expect(names).toContain('racing2-rival4');
    expect(names).toContain('racing2-cover');
    expect(names).toContain('racing2-sad');
    expect(names.filter((name) => name.startsWith('portrait'))).toEqual([]);
    expect(new Set(names).size).toBe(names.length);
    expect(run.tasks.filter((task) => task.kind === 'music')).toHaveLength(4);
    // Each pass works out the same again; the building screen is told once.
    for (const note of ['racing2', 'racing2Sky', 'rivals'])
      expect(
        run.checkpoint.state.events.filter(({ payload }) => payload?.[note]),
        note,
      ).toHaveLength(1);
    const roles = run
      .read<{ assets: { role: string }[] }>('assets/manifest.json')
      .assets.map(({ role }) => role);
    expect(roles).toContain('racing2Art');
    expect(roles).toContain('keyArt');
    expect(roles).toContain('generatedPortrait');
    expect(roles).toContain('generatedPortraitDefeat');
    expect(roles.filter((role) => OLD_ART.test(role))).toEqual([]);
  }, 150_000);

  it('does without a sky, a rival, a card and a cover', async () => {
    const run = await runCloudPasses(
      config(),
      { ...inputs, idempotencyKey: 'racing2-plain' },
      { dir: tempDir(), answer: refuse(/sky-level2|rival3|card-victory|cover|things/) },
    );
    const files = Object.keys(run.checkpoint.files);
    // Without its large sheet it has the older one of six.
    const art = run.read<Racing2ArtManifest>('assets/racing2-art.json');
    expect(art.things).toBeUndefined();
    expect(
      run.tasks.some((task) => task.kind === 'image-edit' && /props/.test(task.request.role)),
    ).toBe(true);
    // The cover and the scene are painted the older way, the rest is drawn plainly.
    for (const role of ['storyVictory', 'keyArt', 'racing2SkyLevel2', 'racing2Racers'] as const)
      expect(files).toContain(`games/${run.gameId}/assets/${GENERATED_GAME_ASSET_FILES[role]}`);
  }, 150_000);

  it('makes a plainer game for a kiosk that cannot show all of it', async () => {
    const run = await runCloudPasses(
      { ...config(), racing2: { ...config().racing2, tailored: false } },
      { ...inputs, idempotencyKey: 'racing2-older' },
      { dir: tempDir() },
    );
    const art = run.read<Racing2ArtManifest>('assets/racing2-art.json');
    expect([art.things, art.city, art.liquid]).toEqual([undefined, undefined, undefined]);
    const roles = run.tasks.map((task) => (task.kind === 'image-edit' ? task.request.role : ''));
    expect(roles).toContain('racing2-props');
    expect(roles).not.toContain('racing2-things');
  }, 150_000);

  it('fails without the player, and says so', async () => {
    await expect(
      runCloudPasses(
        config(),
        { ...inputs, idempotencyKey: 'racing2-no-player' },
        { dir: tempDir(), answer: refuse(/racing2-player/) },
      ),
    ).rejects.toThrow(/You could not be painted/);
  }, 150_000);
});
