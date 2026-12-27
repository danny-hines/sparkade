// The design model (Muse Wonder 1.0) writes racing designs without
// `racingIdentity`, even when told what was missing. That must not cost the game.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { RacingSpec } from '@sparkade/shared';
import { buildDesignPrompt, buildRacingIdentityPrompt } from '../src/pipeline/prompts';
import { GenerationRunner } from '../src/pipeline/runner';
import { SseHub } from '../src/pipeline/sse';
import { MockProvider } from '../src/providers/mock';
import { ConfigStore } from '../src/storage/config';
import { Db } from '../src/storage/db';
import { GameFiles } from '../src/storage/files';

let root: string;
let db: Db;
let asked: string[];

beforeEach(() => {
  vi.stubEnv('SPARKADE_PROVIDER', 'mock');
  vi.stubEnv('SPARKADE_MOCK_FAST', '1');
  vi.stubEnv('SPARKADE_GEN_CONCURRENCY', '1');
  root = mkdtempSync(join(tmpdir(), 'sparkade-racing-identity-'));
  db = new Db(root);
  asked = [];
  let leftOut: unknown;
  const complete = MockProvider.prototype.complete;
  vi.spyOn(MockProvider.prototype, 'complete').mockImplementation(async function (
    this: MockProvider,
    ...args
  ) {
    const schema = args[0].jsonSchema as { $id?: string; required?: string[] } | undefined;
    if (schema?.required?.join() === 'racingIdentity') {
      asked.push('identity');
      return {
        text: JSON.stringify({ racingIdentity: leftOut }),
        usage: { input: 1, output: 1 },
      };
    }
    const reply = await complete.apply(this, args);
    if (schema?.$id !== 'sparkade://schemas/design') return reply;
    asked.push('design');
    const { racingIdentity, ...design } = JSON.parse(reply.text) as Record<string, unknown>;
    leftOut = { ...(racingIdentity as object), worldConcept: 'Meadows of flowers tall as towers' };
    return { ...reply, text: JSON.stringify(design) };
  });
});

afterEach(() => {
  db.close();
  rmSync(root, { recursive: true, force: true });
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

it('asks for the missing field alone, and makes the game', async () => {
  const files = new GameFiles(root);
  const runner = new GenerationRunner(db, files, new ConfigStore(root), new SseHub());
  const { jobId, gameId } = runner.createJob({
    promptText: 'A beekeeper races a go-kart through giant flower meadows',
    sourceKind: 'typed',
    requestedArchetype: 'racing',
    idempotencyKey: 'racing-identity-left-out',
  });
  await vi.waitFor(
    () => expect(['done', 'failed', 'canceled']).toContain(db.getJob(jobId)?.status),
    { timeout: 40_000, interval: 25 },
  );
  const job = db.getJob(jobId)!;
  expect(job.error ?? null).toBeNull();
  expect(job.status).toBe('done');
  expect(asked).toEqual(['design', 'identity']);
  const spec = files.readSpec(gameId) as RacingSpec;
  expect(spec.identity?.worldConcept).toBe('Meadows of flowers tall as towers');
}, 45_000);

it('names the field as required when racing was asked for, and only then', () => {
  const ask = (archetype?: 'racing' | 'platformer') =>
    buildDesignPrompt({
      promptText: 'A race',
      hasPhoto: false,
      describeInStory: false,
      antiCollision: [],
      ...(archetype ? { creationBrief: { archetype } as never } : {}),
    });
  const required = (archetype?: 'racing' | 'platformer') =>
    (ask(archetype).jsonSchema as { required: string[] }).required;
  expect(required('racing')).toContain('racingIdentity');
  expect(required('platformer')).not.toContain('racingIdentity');
  expect(required()).not.toContain('racingIdentity');
  // The long part of the prompt stays the same for every type: it is kept by the
  // model's cache.
  expect(ask('racing').system).toBe(ask('platformer').system);
});

it('is asked for by the design prompt’s own rules', () => {
  const { system, user } = buildRacingIdentityPrompt({ title: 'Honey Cup' }, 'A beekeeper races');
  expect(system).toContain('`rivalCrafts` (exactly 4');
  expect(system).toContain('`traversal` (REQUIRED');
  expect(user).toContain('Honey Cup');
  expect(user).toContain('A beekeeper races');
});
