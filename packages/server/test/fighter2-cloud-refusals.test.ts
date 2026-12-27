// A V2 fighter as a cloud host's passes when some of its paintings cannot be
// had (the whole game: fighter2-cloud-passes.test.ts). Mock provider
// throughout: no network, nothing paid.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  FIGHTER2_ART_ROLE,
  GENERATED_GAME_ASSET_FILES,
  type Fighter2ArtManifest,
} from '@sparkade/shared';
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

describe('a fighter2 job whose painter refuses (mock)', () => {
  const config = () => ({ ...defaultConfig(), fighter2: resolvedFighter2Settings({}, {}) });

  const refuse =
    (pattern: RegExp) =>
    async (task: Parameters<typeof executeProviderTask>[0], gameId: string) => {
      if (task.kind === 'image-edit' && pattern.test(task.request.role)) throw new Error('refused');
      return executeProviderTask(task, config(), gameId);
    };

  it('does without an arena, a card and a cover', async () => {
    const plain = await runCloudPasses(
      config(),
      { ...inputs, idempotencyKey: 'fighter2-plain' },
      { dir: tempDir(), answer: refuse(/arena-level2|card-victory|cover/) },
    );
    const files = Object.keys(plain.checkpoint.files);
    const assets = `games/${plain.gameId}/assets/`;
    const art = plain.read<Fighter2ArtManifest>(
      `assets/${GENERATED_GAME_ASSET_FILES[FIGHTER2_ART_ROLE]}`,
    );
    expect(art.arenas.level2).toMatchObject({ width: 2048, height: 640 });
    // The cover and the scene are painted the older way.
    for (const role of ['storyVictory', 'keyArt', 'fighter2ArenaLevel2'] as const)
      expect(files).toContain(`${assets}${GENERATED_GAME_ASSET_FILES[role]}`);
  }, 150_000);
});
