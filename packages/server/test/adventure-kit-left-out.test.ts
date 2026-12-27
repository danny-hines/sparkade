// The design model (Muse Wonder 1.0) writes adventure designs without
// `combatKit`, even when told what was missing. That must not cost the game:
// a small question fills it in, and a retry does not pay for the design again.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadGolden } from '@sparkade/generation';
import type { AdventureSpec } from '@sparkade/shared';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GenerationRunner } from '../src/pipeline/runner';
import { SseHub } from '../src/pipeline/sse';
import { MockProvider } from '../src/providers/mock';
import { ConfigStore } from '../src/storage/config';
import { Db } from '../src/storage/db';
import { GameFiles } from '../src/storage/files';

const KIT = {
  primary: {
    profile: 'reach',
    name: 'Smoker Staff',
    visualConcept: 'a long ash staff with a small brass bee smoker at its tip',
    unarmed: false,
  },
  secondary: (loadGolden('adventure') as AdventureSpec).combatKit.secondary,
};
let root: string;
let db: Db;
let designs: number;
let asked: number;
/** Whether the small question is answered. */
let answers: boolean;

beforeEach(() => {
  vi.stubEnv('SPARKADE_PROVIDER', 'mock');
  vi.stubEnv('SPARKADE_MOCK_FAST', '1');
  vi.stubEnv('SPARKADE_GEN_CONCURRENCY', '1');
  vi.stubEnv('SPARKADE_ADVENTURE2_GENERATION', '1');
  root = mkdtempSync(join(tmpdir(), 'sparkade-adventure-kit-'));
  db = new Db(root);
  designs = asked = 0;
  answers = true;
  const complete = MockProvider.prototype.complete;
  vi.spyOn(MockProvider.prototype, 'complete').mockImplementation(async function (
    this: MockProvider,
    ...args
  ) {
    const reply = await complete.apply(this, args);
    if (/completing one missing field .* adventure design/.test(args[0].system)) {
      asked++;
      return { ...reply, text: JSON.stringify(answers ? { combatKit: KIT } : {}) };
    }
    if ((args[0].jsonSchema as { $id?: string } | undefined)?.$id !== 'sparkade://schemas/design')
      return reply;
    designs++;
    const { combatKit: _leftOut, ...design } = JSON.parse(reply.text) as Record<string, unknown>;
    return { ...reply, text: JSON.stringify(design) };
  });
});
afterEach(() => {
  db.close();
  rmSync(root, { recursive: true, force: true });
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

const start = (requestedArchetype: 'adventure' | 'adventure2') => {
  const files = new GameFiles(root);
  const runner = new GenerationRunner(db, files, new ConfigStore(root), new SseHub());
  const { jobId, gameId } = runner.createJob({
    promptText: 'A beekeeper looks for the queen bee in an abandoned glasshouse palace',
    sourceKind: 'typed',
    requestedArchetype,
    idempotencyKey: `kit-left-out-${requestedArchetype}`,
  });
  const ends = async (status: 'done' | 'failed') => {
    await vi.waitFor(
      () => expect(['done', 'failed', 'canceled']).toContain(db.getJob(jobId)?.status),
      { timeout: 45_000, interval: 25 },
    );
    const job = db.getJob(jobId)!;
    expect(job.status, JSON.stringify(job.error)).toBe(status);
  };
  return { runner, gameId, ends, spec: () => files.readSpec(gameId) as AdventureSpec };
};

it.each(['adventure', 'adventure2'] as const)(
  'makes an %s when the design leaves the equipment out',
  async (type) => {
    const { ends, spec } = start(type);
    await ends('done');
    expect([designs, asked]).toEqual([1, 1]);
    expect(spec().combatKit).toEqual(KIT);
  },
  60_000,
);

it('does not pay for a whole design twice when the job is tried again', async () => {
  answers = false;
  const { runner, gameId, ends, spec } = start('adventure2');
  await ends('failed');
  expect(designs).toBe(2);
  answers = true;
  runner.retryJob(gameId);
  await ends('done');
  expect(designs).toBe(2);
  expect(spec().combatKit).toEqual(KIT);
}, 60_000);
