// A V2 fighter as a cloud host's passes when one of the fighters cannot be
// painted at all (the whole game: fighter2-cloud-passes.test.ts). Mock provider
// throughout: no network, nothing paid.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { executeProviderTask } from '../src/pipeline/durable-provider';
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
const inputs = {
  promptText: 'A baker enters the harbour town’s midnight boxing tournament.',
  sourceKind: 'typed' as const,
  requestedArchetype: 'fighter2' as const,
};

describe('a fighter2 job one of whose fighters nobody can paint (mock)', () => {
  const config = () => ({ ...defaultConfig(), fighter2: resolvedFighter2Settings({}, {}) });

  const refuse =
    (pattern: RegExp) =>
    async (task: Parameters<typeof executeProviderTask>[0], gameId: string) => {
      if (task.kind === 'image-edit' && pattern.test(task.request.role)) throw new Error('refused');
      return executeProviderTask(task, config(), gameId);
    };

  it('fails without a fighter, and says which', async () => {
    await expect(
      runCloudPasses(
        config(),
        { ...inputs, idempotencyKey: 'fighter2-no-rival' },
        { dir: tempDir(), answer: refuse(/opponent2-sheet/) },
      ),
    ).rejects.toThrow(/The second rival could not be painted/);
  }, 150_000);
});
