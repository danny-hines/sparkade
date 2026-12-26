// The design model (Muse Wonder 1.0) writes fighter designs without
// `fighterStyle`, even when told what was missing. That must not cost the game.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { FighterSpec } from '@sparkade/shared';
import { GenerationRunner } from '../src/pipeline/runner';
import { SseHub } from '../src/pipeline/sse';
import { MockProvider } from '../src/providers/mock';
import { ConfigStore } from '../src/storage/config';
import { Db } from '../src/storage/db';
import { GameFiles } from '../src/storage/files';

let root: string;
let db: Db;
let designReplies: Record<string, unknown>[];

beforeEach(() => {
  vi.stubEnv('SPARKADE_PROVIDER', 'mock');
  vi.stubEnv('SPARKADE_MOCK_FAST', '1');
  vi.stubEnv('SPARKADE_GEN_CONCURRENCY', '1');
  root = mkdtempSync(join(tmpdir(), 'sparkade-fighter-style-'));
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
    const { fighterStyle: _leftOut, ...design } = JSON.parse(reply.text) as Record<string, unknown>;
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
  ['A rooftop tournament for a counter fighter with a timed guard', 'counter'],
  ['A wizard who throws fireballs in a rooftop tournament', 'rangedControl'],
])(
  'makes the game when the design leaves the style out: %s',
  async (promptText, style) => {
    const files = new GameFiles(root);
    const runner = new GenerationRunner(db, files, new ConfigStore(root), new SseHub());
    const { jobId, gameId } = runner.createJob({
      promptText,
      sourceKind: 'typed',
      requestedArchetype: 'fighter',
      idempotencyKey: 'fighter-style-left-out',
    });
    await vi.waitFor(
      () => expect(['done', 'failed', 'canceled']).toContain(db.getJob(jobId)?.status),
      { timeout: 25_000, interval: 25 },
    );
    const job = db.getJob(jobId)!;
    expect(job.error ?? null).toBeNull();
    expect(job.status).toBe('done');
    // Filled in on the spot: asking again costs a second design call for nothing.
    expect(designReplies).toHaveLength(1);
    const spec = files.readSpec(gameId) as FighterSpec;
    expect(spec.fighterStyle).toBe(style);
    expect(spec.player.combatProfile).toBe(style);
  },
  30_000,
);
