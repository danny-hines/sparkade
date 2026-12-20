// A levels answer whose encounter route repeats a pattern in neighbouring
// sections, given by the model twice (the first answer and the correction):
// a platformer2 job repairs it by reordering the sections and finishes; an
// ordinary platformer job still fails exactly as before. Mock provider; the
// answers are tampered by a spy around MockProvider.complete, the way
// platformer2-rules.test.ts forces its scenarios.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JobRecord, PlatformerEncounterRoute } from '@sparkade/shared';
import { compileTileRunsStage } from '../src/pipeline/tile-runs';
import { GenerationRunner } from '../src/pipeline/runner';
import { SseHub } from '../src/pipeline/sse';
import { MockProvider } from '../src/providers/mock';
import { ConfigStore } from '../src/storage/config';
import { Db } from '../src/storage/db';
import { GameFiles } from '../src/storage/files';

type Request = Parameters<MockProvider['complete']>[0];

const isLevels = (req: Request) =>
  /levels stage/i.test(
    `${String((req.jsonSchema as { title?: string } | undefined)?.title ?? '')}\n${req.system.slice(0, 400)}`,
  );

/** Level 1's section 2 becomes a copy of section 1: equal neighbours. */
function repeatNeighbour(payload: unknown): unknown {
  const levels = (Array.isArray(payload) ? payload : (payload as { levels: unknown[] }).levels) as {
    encounterRoute: PlatformerEncounterRoute;
  }[];
  const sections = levels[1]!.encounterRoute.sections;
  sections[2] = structuredClone(sections[1]!);
  return payload;
}

/** A different compile error: level 0 no longer begins with introduce. */
function noIntroduce(payload: unknown): unknown {
  const levels = (Array.isArray(payload) ? payload : (payload as { levels: unknown[] }).levels) as {
    encounterRoute: PlatformerEncounterRoute;
  }[];
  levels[0]!.encounterRoute.sections[0]!.challenge = 'develop';
  return payload;
}

const cleanup: (() => void)[] = [];
let levelsCalls = 0;
/** How each levels answer (by its index in the job) is spoiled. */
let spoil: (payload: unknown, index: number) => unknown = repeatNeighbour;

beforeEach(() => {
  vi.stubEnv('SPARKADE_PROVIDER', 'mock');
  vi.stubEnv('SPARKADE_MOCK_FAST', '1');
  vi.stubEnv('SPARKADE_PLATFORMER2_GENERATION', '1');
  vi.stubEnv('SPARKADE_BODY_LIBRARY', '');
  // These tests are about the head-on-a-library-body pipeline.
  vi.stubEnv('SPARKADE_PLATFORMER2_HEAD_PIPELINE', 'head-edit');
  vi.stubEnv('SPARKADE_MOCK_HERO_FAIL', '');
  levelsCalls = 0;
  spoil = repeatNeighbour;
  const original = MockProvider.prototype.complete;
  vi.spyOn(MockProvider.prototype, 'complete').mockImplementation(async function (
    this: MockProvider,
    req: Request,
  ) {
    const response = await original.call(this, req);
    if (!isLevels(req)) return response;
    const index = levelsCalls++;
    return { ...response, text: JSON.stringify(spoil(JSON.parse(response.text), index)) };
  });
});
afterEach(() => {
  while (cleanup.length) cleanup.pop()!();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function run(requestedArchetype: 'platformer' | 'platformer2') {
  const root = mkdtempSync(join(tmpdir(), `sparkade-p2-levels-${requestedArchetype}-`));
  cleanup.push(() => rmSync(root, { recursive: true, force: true }));
  const db = new Db(root);
  cleanup.push(() => db.close());
  const files = new GameFiles(root);
  const runner = new GenerationRunner(db, files, new ConfigStore(root), new SseHub());
  const { jobId, gameId } = runner.createJob({
    promptText:
      'A ninja courier races across moonlit rooftops to deliver a secret letter, fighting hand to hand.',
    sourceKind: 'typed',
    requestedArchetype,
    creationBrief: { version: 1, archetype: 'platformer' },
    idempotencyKey: `levels-${requestedArchetype}`,
  });
  let job: JobRecord | null = null;
  await vi.waitFor(
    () => {
      job = db.getJob(jobId);
      expect(['done', 'failed', 'canceled']).toContain(job?.status);
    },
    { timeout: 120_000, interval: 50 },
  );
  return {
    job: job!,
    jobId,
    files,
    spec: files.readSpec(gameId) as unknown as Record<string, unknown> | null,
    repairs: db.repairEventsForGame(gameId),
  };
}

describe('levels answers with equal neighbouring encounters', () => {
  it('a platformer2 job reorders the sections, records the repair and finishes', async () => {
    const p2 = await run('platformer2');
    expect(p2.job.status, JSON.stringify(p2.job.error)).toBe('done');
    expect(p2.spec?.archetype).toBe('platformer2');
    // The first answer was repaired here, so no correction call was made.
    expect(levelsCalls).toBe(1);
    const levelRepairs = p2.repairs.filter((event) => event.owner === 'levels');
    expect(levelRepairs.filter((event) => event.action === 'compile-retry')).toEqual([]);
    const reorder = levelRepairs.filter((event) => event.action === 'encounter-reorder');
    expect(reorder).toHaveLength(1);
    expect(reorder[0]!.outcome).toBe('fixed');
    expect(reorder[0]!.diagnosticsAfter).toEqual([]);
    expect(reorder[0]!.diagnosticsBefore).toEqual([
      {
        code: 'TILE_RUNS_INVALID',
        path: '/levels/1/encounterRoute',
        message: '$.levels[1].encounterRoute: adjacent encounters must use different patterns',
      },
    ]);
    const patch = reorder[0]!.patch as {
      repairs: { level: number; kind: string; description: string; order?: number[] }[];
    };
    expect(patch.repairs).toHaveLength(1);
    expect(patch.repairs[0]).toMatchObject({ level: 1, kind: 'reorder' });
    expect(patch.repairs[0]!.description).toMatch(/^reordered sections .*: moved section/);
    // The stored game's level 1 carries the repaired order.
    const stored = (p2.spec!.levels as { encounters?: PlatformerEncounterRoute }[])[1]!.encounters!;
    const storedPatterns = stored.sections.map((section) => section.pattern);
    storedPatterns.forEach((pattern, i) => {
      if (i) expect(pattern).not.toBe(storedPatterns[i - 1]);
    });
    // The repaired answer is the latest levels checkpoint, so a retried job
    // resumes from it instead of calling the levels model again.
    const checkpoints = p2.files
      .listRawStageCheckpoints(p2.jobId, 1)
      .filter((checkpoint) => checkpoint.stage === 'levels');
    expect(checkpoints).toHaveLength(2);
    expect(() =>
      compileTileRunsStage('platformer', checkpoints[0]!.document, { normalizeWidths: true }),
    ).toThrow('adjacent encounters must use different patterns');
    expect(() =>
      compileTileRunsStage('platformer', checkpoints[1]!.document, { normalizeWidths: true }),
    ).not.toThrow();
  }, 300_000);

  it('an ordinary platformer job with the same answers still fails as before', async () => {
    const platformer = await run('platformer');
    expect(platformer.job.status).toBe('failed');
    expect(platformer.job.error).toEqual({
      code: 'validation-failed',
      message: '$.levels[1].encounterRoute: adjacent encounters must use different patterns',
      stage: 'writing-spec',
    });
    // One answer plus one correction call, both refused; no reorder.
    expect(levelsCalls).toBe(2);
    const levelRepairs = platformer.repairs.filter((event) => event.owner === 'levels');
    expect(levelRepairs.map((event) => [event.action, event.outcome])).toEqual([
      ['compile-retry', 'failed'],
    ]);
  }, 300_000);

  it('another compile error keeps the correction call; equal neighbours in its answer are repaired', async () => {
    spoil = (payload, index) => (index === 0 ? noIntroduce(payload) : repeatNeighbour(payload));
    const p2 = await run('platformer2');
    expect(p2.job.status, JSON.stringify(p2.job.error)).toBe('done');
    expect(levelsCalls).toBe(2);
    const levelRepairs = p2.repairs.filter((event) => event.owner === 'levels');
    expect(levelRepairs.map((event) => [event.action, event.outcome])).toEqual([
      ['encounter-reorder', 'fixed'],
      ['compile-retry', 'fixed'],
    ]);
    expect(levelRepairs[1]!.diagnosticsBefore[0]!.message).toBe(
      '$.levels[0].encounterRoute: begin each route with introduce and end with test',
    );
  }, 300_000);

  it('a platformer job with those answers still fails as before', async () => {
    spoil = (payload, index) => (index === 0 ? noIntroduce(payload) : repeatNeighbour(payload));
    const platformer = await run('platformer');
    expect(platformer.job.status).toBe('failed');
    expect(platformer.job.error).toEqual({
      code: 'validation-failed',
      message: '$.levels[1].encounterRoute: adjacent encounters must use different patterns',
      stage: 'writing-spec',
    });
    expect(levelsCalls).toBe(2);
  }, 300_000);
});
