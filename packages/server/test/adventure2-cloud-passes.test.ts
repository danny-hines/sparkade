// A two-worlds adventure as a cloud host's passes (pipeline/durable-pass.ts),
// every painting and clip a step of its own. Mock provider throughout: no
// network, nothing paid.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  GENERATED_GAME_ASSET_FILES,
  adventure2GroundRole,
  type Adventure2Spec,
  type GameMetaFile,
} from '@sparkade/shared';
import { resolvedAdventure2Settings } from '../src/pipeline/adventure2-settings';
import { executeProviderTask } from '../src/pipeline/durable-provider';
import { defaultConfig } from '../src/storage/config';
import { runCloudPasses } from '../testing/cloud-passes';

const cleanup: (() => void)[] = [];
afterEach(() => {
  while (cleanup.length) cleanup.pop()!();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
const tempDir = () => {
  const dir = mkdtempSync(join(tmpdir(), 'sparkade-a2-'));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};
const inputs = {
  promptText: 'A baker explores a castle that is asleep by day and awake by night.',
  sourceKind: 'typed' as const,
  requestedArchetype: 'adventure2' as const,
};
const config = () => ({ ...defaultConfig(), adventure2: resolvedAdventure2Settings({}, {}) });
type Task = Parameters<typeof executeProviderTask>[0];
const refuse = (pattern: RegExp) => async (task: Task, gameId: string) => {
  if (task.kind === 'image-edit' && pattern.test(task.request.role)) throw new Error('refused');
  return executeProviderTask(task, config(), gameId);
};

describe('an adventure2 job as cloud passes (mock)', () => {
  it('asks for every painting once and stores the same game', async () => {
    const photo = await sharp({
      create: { width: 200, height: 240, channels: 3, background: '#7b4d34' },
    })
      .jpeg()
      .toBuffer();
    const run = await runCloudPasses(
      config(),
      { ...inputs, photo, idempotencyKey: 'adventure2-cloud' },
      { dir: tempDir() },
    );
    expect(run.checkpoint.state.job?.status).toBe('done');
    expect(run.read<Adventure2Spec>('game.json').archetype).toBe('adventure2');
    expect(run.read<GameMetaFile>('meta.json').archetype).toBe('adventure2');
    // The design step knows the older adventure: it is told how this one is played.
    const asked = run.tasks.map((task) => JSON.stringify(task));
    expect(
      asked.filter((task) => task.includes('every room exists twice, in two versions')),
    ).toHaveLength(1);
    const edits = run.tasks.filter((task) => task.kind === 'image-edit');
    const roles = edits.map((task) => task.request.role);
    expect(roles).toContain('adventure2-ground3-there-try2');
    expect(roles).not.toContain('adventure2-ground3-there-try3');
    expect(roles).toContain('adventure2-sad');
    expect(roles.filter((role) => role.startsWith('portrait'))).toEqual([]);
    expect(new Set(roles).size).toBe(roles.length);
    expect(run.tasks.filter((task) => task.kind === 'music')).toHaveLength(4);
    const stored = run
      .read<{ assets: { role: string }[] }>('assets/manifest.json')
      .assets.map(({ role }) => role);
    expect(stored).toContain('adventure2Art');
    expect(stored).toContain('generatedPortrait');
    expect(stored).toContain('generatedPortraitDefeat');
  }, 90_000);

  it('does without what cannot be painted', async () => {
    const plain = await runCloudPasses(
      config(),
      { ...inputs, idempotencyKey: 'adventure2-plain' },
      {
        dir: tempDir(),
        answer: refuse(
          /foe1-right|foe2|guardian-sheet|props|ground1-here|ground2-there|cover|card-victory|room-there/,
        ),
      },
    );
    const files = Object.keys(plain.checkpoint.files);
    const assets = `games/${plain.gameId}/assets/`;
    // Everything is there all the same: drawn, or painted the older way.
    for (const role of [
      'adventure2Foe1',
      'adventure2Foe2',
      'adventure2Guardian',
      'adventure2Props',
      adventure2GroundRole(0, 0),
      adventure2GroundRole(1, 1),
      'keyArt',
      'storyVictory',
    ] as const)
      expect(files, role).toContain(`${assets}${GENERATED_GAME_ASSET_FILES[role]}`);
    // But a room of the waiting room: it stays the workshop, and the game is whole.
    expect(files).toContain(`${assets}${GENERATED_GAME_ASSET_FILES.adventure2RoomWorld1}`);
    expect(files).not.toContain(`${assets}${GENERATED_GAME_ASSET_FILES.adventure2RoomWorld2}`);
    const asked = (what: string) =>
      plain.tasks.filter(
        (task) => task.kind === 'image-edit' && task.request.role.startsWith(`adventure2-${what}`),
      );
    // A ground nobody could paint was tried three times, and so was a move; a
    // foe without its character sheet has no moves to paint.
    expect(asked('ground1-here')).toHaveLength(3);
    expect(asked('foe1-right')).toHaveLength(3);
    expect(asked('foe2-')).toHaveLength(3);
  }, 90_000);

  it('makes one with the hook, and does without the hook sheet and the charge', async () => {
    const hook = await runCloudPasses(
      config(),
      {
        ...inputs,
        promptText: 'A baker with a grappling hook crosses the rooftops to a stolen oven.',
        idempotencyKey: 'adventure2-hook',
      },
      { dir: tempDir(), answer: refuse(/hero-hook|guardian-charge/) },
    );
    expect(hook.checkpoint.state.job?.status).toBe('done');
    expect(hook.read<Adventure2Spec>('game.json').quest.idea).toBe('hook');
    const asked = hook.tasks.map((task) => JSON.stringify(task));
    expect(asked.some((task) => task.includes('every room exists twice'))).toBe(false);
    const roles = hook.tasks.flatMap((task) =>
      task.kind === 'image-edit' ? [task.request.role] : [],
    );
    expect(new Set(roles).size).toBe(roles.length);
    expect(roles.some((role) => /-there/.test(role))).toBe(false);
    const stored = hook
      .read<{ assets: { role: string }[] }>('assets/manifest.json')
      .assets.map(({ role }) => role);
    expect(stored).toContain('adventure2HeroWalk');
    expect(stored).not.toContain('adventure2HeroHook');
    expect(stored).not.toContain('adventure2GuardianCharge');
  }, 90_000);

  it('fails without its hero', async () => {
    await expect(
      runCloudPasses(
        config(),
        { ...inputs, idempotencyKey: 'adventure2-no-hero' },
        { dir: tempDir(), answer: refuse(/hero-sheet/) },
      ),
    ).rejects.toThrow(/The hero could not be painted/);
  }, 90_000);
});
