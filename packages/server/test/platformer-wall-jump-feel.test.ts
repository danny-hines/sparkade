// The design model (Muse Wonder 1.0) gives a wall-jump kit the old `feel`
// numbers as well as its movement, even when told to leave them out. The kit
// has one movement whatever a design says, so that must not cost the game.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { PlatformerSpec } from '@sparkade/shared';
import { GenerationRunner } from '../src/pipeline/runner';
import { SseHub } from '../src/pipeline/sse';
import { MockProvider } from '../src/providers/mock';
import { ConfigStore } from '../src/storage/config';
import { Db } from '../src/storage/db';
import { GameFiles } from '../src/storage/files';

const FEEL = { gravityScale: 0.95, jumpScale: 1.1, speedScale: 1.1 };

let root: string;
let db: Db;
let designReplies: Record<string, unknown>[];
let written: Record<string, unknown>;

beforeEach(() => {
  vi.stubEnv('SPARKADE_PROVIDER', 'mock');
  vi.stubEnv('SPARKADE_MOCK_FAST', '1');
  vi.stubEnv('SPARKADE_GEN_CONCURRENCY', '1');
  root = mkdtempSync(join(tmpdir(), 'sparkade-wall-jump-feel-'));
  db = new Db(root);
  designReplies = [];
  const complete = MockProvider.prototype.complete;
  vi.spyOn(MockProvider.prototype, 'complete').mockImplementation(async function (
    this: MockProvider,
    ...args
  ) {
    const reply = await complete.apply(this, args);
    if ((args[0].jsonSchema as { $id?: string } | undefined)?.$id !== 'sparkade://schemas/design')
      return reply;
    const design = { ...(JSON.parse(reply.text) as Record<string, unknown>), ...written };
    designReplies.push(design);
    return { ...reply, text: JSON.stringify(design) };
  });
});

afterEach(() => {
  db.close();
  rmSync(root, { recursive: true, force: true });
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

it.each([
  ['the old numbers beside the right movement', 'precision'],
  ['another movement', 'floaty'],
])(
  'makes a tower climber whose design has %s',
  async (_what, movementProfile) => {
    written = { movementProfile, feel: FEEL };
    const files = new GameFiles(root);
    const runner = new GenerationRunner(db, files, new ConfigStore(root), new SseHub());
    const { jobId, gameId } = runner.createJob({
      promptText: 'A tower climber with wall jumps in a flooded cave town',
      sourceKind: 'typed',
      requestedArchetype: 'platformer',
      idempotencyKey: 'wall-jump-feel',
    });
    await vi.waitFor(
      () => expect(['done', 'failed', 'canceled']).toContain(db.getJob(jobId)?.status),
      { timeout: 50_000, interval: 25 },
    );
    const job = db.getJob(jobId)!;
    expect(job.error ?? null).toBeNull();
    expect(job.status).toBe('done');
    expect(designReplies).toHaveLength(1);
    expect(designReplies[0]!.playStyle).toBe('towerClimber');
    const spec = files.readSpec(gameId) as PlatformerSpec;
    expect(spec.playStyle).toBe('towerClimber');
    expect(spec.movementProfile).toBe('precision');
    expect(spec.feel).toBeUndefined();
  },
  60_000,
);
