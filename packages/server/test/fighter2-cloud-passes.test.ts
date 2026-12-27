// A V2 fighter as a cloud host's passes (pipeline/durable-pass.ts), every
// painting, clip and look at a painting a step of its own. Mock provider
// throughout: no network, nothing paid.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type Fighter2Spec, type GameMetaFile } from '@sparkade/shared';
import { resolvedFighter2Settings } from '../src/pipeline/fighter2-settings';
import { defaultConfig } from '../src/storage/config';
import { runCloudPasses } from '../testing/cloud-passes';

const cleanup: (() => void)[] = [];
afterEach(() => {
  while (cleanup.length) cleanup.pop()!();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
const tempDir = () => {
  const dir = mkdtempSync(join(tmpdir(), 'sparkade-f2-'));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};
const photo = () =>
  sharp({ create: { width: 200, height: 240, channels: 3, background: '#7b4d34' } })
    .jpeg()
    .toBuffer();
const inputs = {
  promptText: 'A baker enters the harbour town’s midnight boxing tournament.',
  sourceKind: 'typed' as const,
  requestedArchetype: 'fighter2' as const,
};
const OLD_ART = /^fighter(?!2)/;

describe('a fighter2 job as cloud passes (mock)', () => {
  const config = () => ({ ...defaultConfig(), fighter2: resolvedFighter2Settings({}, {}) });

  it('asks for every painting once and stores the same game', async () => {
    const run = await runCloudPasses(
      config(),
      { ...inputs, photo: await photo(), idempotencyKey: 'fighter2-cloud' },
      { dir: tempDir() },
    );
    expect(run.checkpoint.state.job?.status).toBe('done');
    expect(run.read<Fighter2Spec>('game.json').archetype).toBe('fighter2');
    expect(run.read<GameMetaFile>('meta.json').archetype).toBe('fighter2');
    const edits = run.tasks.filter((task) => task.kind === 'image-edit');
    const names = edits.map((task) => task.request.role);
    expect(names).toContain('fighter2-boss-fall');
    expect(names).toContain('fighter2-cover');
    expect(new Set(names).size).toBe(names.length);
    expect(run.tasks.filter((task) => task.kind === 'music')).toHaveLength(4);
    const roles = run
      .read<{ assets: { role: string }[] }>('assets/manifest.json')
      .assets.map(({ role }) => role);
    expect(roles).toContain('fighter2Art');
    expect(roles).toContain('keyArt');
    expect(roles.filter((role) => OLD_ART.test(role))).toEqual([]);
  }, 150_000);
});
