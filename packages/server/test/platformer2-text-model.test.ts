// platformer2.textModel: a platformer2 job writes its levels, entities and
// composed music with the named model; the design, and every other job, keep
// the stage table's models. Mock mode: nothing is sent.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_PRICING, type JobRecord, type RuntimeArchetypeId } from '@sparkade/shared';
import { costOf } from '../src/pipeline/cost';
import {
  PLATFORMER2_TEXT_PRICING,
  PLATFORMER2_TEXT_STAGES,
  assertPlatformer2Settings,
  platformer2TextConfig,
  platformer2TextModel,
} from '../src/pipeline/platformer2-settings';
import { GenerationRunner } from '../src/pipeline/runner';
import { SseHub } from '../src/pipeline/sse';
import { ConfigStore } from '../src/storage/config';
import { Db } from '../src/storage/db';
import { GameFiles } from '../src/storage/files';

const cleanup: (() => void)[] = [];
beforeEach(() => {
  vi.stubEnv('SPARKADE_PROVIDER', 'mock');
  vi.stubEnv('SPARKADE_MOCK_FAST', '1');
  vi.stubEnv('SPARKADE_PLATFORMER2_GENERATION', '1');
  vi.stubEnv('SPARKADE_PLATFORMER2_OPEN_EARLY', '');
  vi.stubEnv('SPARKADE_PLATFORMER2_MUSIC', '');
  vi.stubEnv('SPARKADE_PLATFORMER2_TEXT_MODEL', '');
  vi.stubEnv('SPARKADE_BODY_LIBRARY', '');
});
afterEach(() => {
  while (cleanup.length) cleanup.pop()!();
  vi.unstubAllEnvs();
});

function harness() {
  const root = mkdtempSync(join(tmpdir(), 'sparkade-p2-text-'));
  cleanup.push(() => rmSync(root, { recursive: true, force: true }));
  const db = new Db(root);
  cleanup.push(() => db.close());
  const files = new GameFiles(root);
  const store = new ConfigStore(root);
  const runner = new GenerationRunner(db, files, store, new SseHub());
  return { db, runner, config: store.get() };
}

describe('the platformer2.textModel setting', () => {
  it('is unset by default, and the environment wins over the config', () => {
    expect(platformer2TextModel({}, {})).toBeNull();
    expect(platformer2TextModel({ platformer2: { textModel: null } }, {})).toBeNull();
    expect(platformer2TextModel({ platformer2: { textModel: '  ' } }, {})).toBeNull();
    expect(platformer2TextModel({ platformer2: { textModel: 'muse-ember-1.0' } }, {})).toBe(
      'muse-ember-1.0',
    );
    expect(
      platformer2TextModel(
        { platformer2: { textModel: 'muse-ember-1.0' } },
        { SPARKADE_PLATFORMER2_TEXT_MODEL: ' muse-ember-1.1 ' },
      ),
    ).toBe('muse-ember-1.1');
    expect(
      platformer2TextModel(
        { platformer2: { textModel: 'muse-ember-1.0' } },
        { SPARKADE_PLATFORMER2_TEXT_MODEL: '' },
      ),
    ).toBe('muse-ember-1.0');
  });

  it('refuses a config value that is not a model id, at server start too', () => {
    const bad = { platformer2: { textModel: 7 as never } };
    expect(() => platformer2TextModel(bad, {})).toThrow(/platformer2.textModel must be a model id/);
    expect(() => assertPlatformer2Settings(bad, {})).toThrow(/platformer2.textModel/);
  });

  it('names the model on levels, entities and music only, and leaves the rest alone', () => {
    const { config } = harness();
    expect(platformer2TextConfig(config, {})).toBe(config);

    const before = structuredClone(config);
    const made = platformer2TextConfig(config, { SPARKADE_PLATFORMER2_TEXT_MODEL: 'fast-one' });
    expect(config).toEqual(before); // the server's own config is not edited
    expect([...PLATFORMER2_TEXT_STAGES]).toEqual(['levels', 'entities', 'music']);
    for (const stage of PLATFORMER2_TEXT_STAGES)
      expect(made.stages[stage]).toEqual({ ...config.stages[stage], model: 'fast-one' });
    for (const stage of ['design', 'repair', 'review', 'stt'] as const)
      expect(made.stages[stage]).toEqual(config.stages[stage]);
    expect({ ...made, stages: config.stages }).toEqual(config);
  });

  it('has a price for both Muse Ember models, the same as the table every server lists', () => {
    const usage = { input: 1_000_000, output: 1_000_000, cachedInput: 0 };
    expect(costOf('muse-ember-1.1', usage, PLATFORMER2_TEXT_PRICING)).toBeCloseTo(0.42, 6);
    expect(costOf('muse-ember-1.0', usage, PLATFORMER2_TEXT_PRICING)).toBeCloseTo(0.6, 6);
    // Ember 1.1 became the default text model on 2026-12-20, so its rows are
    // in the shared table too; a job still adds them to its own snapshot.
    for (const model of Object.keys(PLATFORMER2_TEXT_PRICING))
      expect(DEFAULT_PRICING[model], model).toEqual(PLATFORMER2_TEXT_PRICING[model]);
  });
});

// ---- whole mock jobs ---------------------------------------------------------
const photo = () =>
  sharp({ create: { width: 200, height: 240, channels: 3, background: '#7b4d34' } })
    .jpeg()
    .toBuffer();

async function run(h: ReturnType<typeof harness>, archetype: RuntimeArchetypeId, key: string) {
  const { jobId, gameId } = h.runner.createJob({
    promptText: 'A gardener bounces through an overgrown greenhouse, stomping giant weeds.',
    sourceKind: 'typed',
    requestedArchetype: archetype,
    creationBrief: { version: 1, archetype: 'platformer' },
    photo: await photo(),
    idempotencyKey: key,
  });
  await vi.waitFor(
    () => expect(['done', 'failed', 'canceled']).toContain(h.db.getJob(jobId)?.status),
    { timeout: 120_000, interval: 25 },
  );
  expect((h.db.getJob(jobId) as JobRecord).status).toBe('done');
  const models = new Map<string, Set<string>>();
  for (const row of h.db.usageForGame(gameId)) {
    if (!models.has(row.stage)) models.set(row.stage, new Set());
    models.get(row.stage)!.add(row.model);
  }
  const modelsOf = (stage: string) => [...(models.get(stage) ?? [])];
  return { modelsOf, rows: h.db.usageForGame(gameId) };
}

describe('a whole job with platformer2.textModel set (mock)', () => {
  it('a platformer2 game writes levels, entities and music with it, the design without', async () => {
    vi.stubEnv('SPARKADE_PLATFORMER2_TEXT_MODEL', 'muse-ember-1.1');
    const h = harness();
    const { modelsOf, rows } = await run(h, 'platformer2', 'text-model-on');
    for (const stage of PLATFORMER2_TEXT_STAGES)
      expect(modelsOf(stage), stage).toEqual(['muse-ember-1.1']);
    expect(modelsOf('design')).toEqual([h.config.stages.design.model]);
    // Each of its calls is costed (a model with no price would record none).
    const costed = rows.filter((row) => row.model === 'muse-ember-1.1' && !row.failed);
    expect(costed.length).toBeGreaterThanOrEqual(3);
    for (const row of costed) expect(row.costUsd, row.stage).toBeGreaterThan(0);
  }, 180_000);

  it('a platformer2 game without the setting uses the stage table', async () => {
    const h = harness();
    const { modelsOf } = await run(h, 'platformer2', 'text-model-off');
    for (const stage of PLATFORMER2_TEXT_STAGES)
      expect(modelsOf(stage), stage).toEqual([h.config.stages[stage].model]);
  }, 180_000);

  it('a plain platformer game ignores the setting', async () => {
    vi.stubEnv('SPARKADE_PLATFORMER2_TEXT_MODEL', 'muse-ember-1.1');
    const h = harness();
    const { modelsOf } = await run(h, 'platformer', 'text-model-other-game');
    for (const stage of PLATFORMER2_TEXT_STAGES)
      expect(modelsOf(stage), stage).toEqual([h.config.stages[stage].model]);
  }, 180_000);
});
