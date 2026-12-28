// A V2 fighter as a cloud host's passes (pipeline/durable-pass.ts), every
// painting, clip and look at a painting a step of its own. Mock provider
// throughout: no network, nothing paid.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sheetList, type Fighter2Spec, type GameMetaFile } from '@sparkade/shared';
import { executeProviderTask } from '../src/pipeline/durable-provider';
import { resolvedFighter2Settings } from '../src/pipeline/fighter2-settings';
import { defaultConfig } from '../src/storage/config';
import { runCloudPasses } from '../testing/cloud-passes';
import { spoiled } from '../testing/fighter2-boards';

/** How often each was done, over all of a job's passes. */
const done = vi.hoisted(() => ({ drawn: 0, cut: 0 }));
vi.mock('../src/assets/fighter2-boards', async (original) => {
  const boards = await original<typeof import('../src/assets/fighter2-boards')>();
  return {
    ...boards,
    boardPicture: (...board: Parameters<typeof boards.boardPicture>) => {
      done.drawn++;
      return boards.boardPicture(...board);
    },
  };
});
vi.mock('../src/assets/fighter2-frames', async (original) => {
  const frames = await original<typeof import('../src/assets/fighter2-frames')>();
  return {
    ...frames,
    cutBoard: (...board: Parameters<typeof frames.cutBoard>) => {
      done.cut++;
      return frames.cutBoard(...board);
    },
  };
});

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
    /** The player's sheet as it was after each pass that had one. */
    const seen: string[] = [];
    const run = await runCloudPasses(
      config(),
      { ...inputs, photo: await photo(), idempotencyKey: 'fighter2-cloud' },
      {
        dir: tempDir(),
        // One of the player's boards comes out wrong at first.
        answer: async (task, gameId) => {
          const result = await executeProviderTask(task, config(), gameId);
          if (
            task.kind !== 'image-edit' ||
            task.request.role !== 'fighter2-player-walk' ||
            result.kind !== 'image-edit'
          )
            return result;
          const wrong = await spoiled(Buffer.from(result.image, 'base64'));
          return { ...result, image: wrong.toString('base64') };
        },
        watch: {
          onPass: ({ files }) => {
            const path = Object.keys(files).find((name) => name.endsWith('/fighter2-player.webp'));
            if (path && files[path] !== seen.at(-1)) seen.push(files[path]!);
          },
        },
      },
    );
    // Their fighter is there to play with before it is painted again.
    expect(seen).toHaveLength(2);
    expect(seen.map((file) => !!sheetList(Buffer.from(file, 'base64')))).toEqual([true, true]);
    expect(
      run.checkpoint.state.events
        .filter(({ payload }) => payload?.role === 'fighter2Player')
        .map(({ message }) => message),
    ).toEqual(['First look at your fighter', 'Finished your fighter']);
    expect(run.checkpoint.state.job?.status).toBe('done');
    expect(run.read<Fighter2Spec>('game.json').archetype).toBe('fighter2');
    expect(run.read<GameMetaFile>('meta.json').archetype).toBe('fighter2');
    const edits = run.tasks.filter((task) => task.kind === 'image-edit');
    const names = edits.map((task) => task.request.role);
    expect(names).toContain('fighter2-boss-fall');
    expect(names).toContain('fighter2-cover');
    expect(names).toContain('fighter2-sad');
    expect(names.filter((name) => /-plain|^portrait/.test(name))).toEqual([]);
    expect(new Set(names).size).toBe(names.length);
    // However many passes there were: each board is drawn once, and each
    // painting of one is cut once.
    const boards = names.filter((name) =>
      /^fighter2-(player|opponent\d|boss)-(?!sheet)/.test(name),
    );
    const again = boards.filter((name) => /-(again|last)$/.test(name));
    expect(again.length).toBeGreaterThan(0);
    expect(done).toEqual({ drawn: boards.length - again.length, cut: boards.length });
    expect(run.tasks.filter((task) => task.kind === 'music')).toHaveLength(4);
    const roles = run
      .read<{ assets: { role: string }[] }>('assets/manifest.json')
      .assets.map(({ role }) => role);
    expect(roles).toContain('fighter2Art');
    expect(roles).toContain('keyArt');
    expect(roles).toContain('generatedPortrait');
    expect(roles).toContain('generatedPortraitDefeat');
    expect(roles.filter((role) => OLD_ART.test(role))).toEqual([]);
  }, 150_000);
});
