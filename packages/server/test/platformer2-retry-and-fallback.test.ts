// Two pipeline clauses for platformer2, proven on whole mock jobs:
//
// 1. A job stopped part-way and retried (runner.retryJob, the Retry button's
//    call) pays again for no call that had answered, across ALL stages: every
//    provider call is counted at the adapter seam (text: the provider that
//    stageProvider hands the runner; images: mockGeneratedImage; the hero's
//    head edits and face segmentations: mockHeroCalls), identified by stage
//    plus a hash of what was sent. The usage ledger must hold exactly one paid
//    row per answered call and its total cost must equal the cost of the
//    distinct answered calls.
//
//    Mock-mode limits (stated, not hidden): images and segmentations cost $0
//    in mock mode, so the cost equality is carried by the text calls; the
//    hero's body choice makes no text call in mock mode (runner.ts passes no
//    `ask` when images are mocked), so its no-repeat is shown by the body
//    record/events only; the hero's paid calls run through the same per-job
//    ArtifactCache wrapper (runner.ts `edit` / `segment`) in both modes.
//
//    Interruptions: a failed music pass held until the early key art and the
//    hero answered; the job's abort fired (as the hard time limit does) at the
//    fourth enemy candidate, at the second boss candidate, at the second
//    single gameplay prop (after the prop sheet answered unusable) and at the
//    second story scene; a failed publish/write. Each with and without a
//    photo.
//    The enemy candidates, boss candidates, prop sheet and single props (and
//    those batches' judge answers) of a platformer2 job are kept under
//    checkpoints/<job>/platformer2-candidates as soon as they answer
//    (runner.ts candidateImage / candidateJudge), so none is paid twice. A
//    plain platformer job is unchanged: its enemy candidates are still kept
//    only in memory until the judge picks the cast, so a stop inside that
//    batch still pays again for the answered ones (pinned below as today's
//    behaviour).
//
// 2. PLATFORMER_ROUTE_FALLBACK reaches the stored platformer2 spec inside a
//    whole job. A spec with encounterVersion 1 can never reach it: a carved
//    level is PLAT_ENCOUNTER_DRIFT, a level without its plan
//    PLAT_ENCOUNTER_MISSING (archetypes/src/platformer/encounters.ts:288-313),
//    and the fallback only runs when every remaining diagnostic is a route
//    code (runner.ts:11177). Mock levels are always encounter routes. So the
//    seam is the spec the runner hands to validateAndRepair: a spy on the
//    prototype turns it into a tile-grid spec (encounterVersion and the
//    levels' encounter plans dropped) and carves an unbridgeable chasm into
//    level 1, and the repair budget reads as spent while validateAndRepair
//    runs (Db.usageForGame is $0.25 of levels there), so it goes straight to its
//    fallbacks. Everything after that (normalizer, route fallback, play-style
//    check, assets, toPlatformer2Spec, storage) is the runner's own code. The
//    same scenario runs as a platformer job. Not covered: an encounter-route
//    level reaching the fallback (impossible, above) and model repair or
//    level regeneration running before it (budget spent by design).
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameSpec, JobRecord, PlatformerSpec } from '@sparkade/shared';
import { archetypes } from '@sparkade/archetypes';
import * as gameArt from '../src/assets/game-art';
import { costOf } from '../src/pipeline/cost';
import * as hero from '../src/pipeline/platformer2-hero';
import { GenerationRunner } from '../src/pipeline/runner';
import { SseHub } from '../src/pipeline/sse';
import { diagnosticsForSpec } from '../src/pipeline/repair-analysis';
import * as providers from '../src/providers/index';
import { ConfigStore } from '../src/storage/config';
import { Db } from '../src/storage/db';
import { GameFiles } from '../src/storage/files';
import { writeSyntheticLibrary } from './helpers/synthetic-body-library';

const cleanup: (() => void)[] = [];
beforeEach(() => {
  vi.stubEnv('SPARKADE_PROVIDER', 'mock');
  vi.stubEnv('SPARKADE_MOCK_FAST', '1');
  vi.stubEnv('SPARKADE_PLATFORMER2_GENERATION', '1');
  vi.stubEnv('SPARKADE_BODY_LIBRARY', '');
  // These tests are about the head-on-a-library-body pipeline.
  vi.stubEnv('SPARKADE_PLATFORMER2_HEAD_PIPELINE', 'head-edit');
  vi.stubEnv('SPARKADE_MOCK_HERO_FAIL', '');
});
afterEach(() => {
  while (cleanup.length) cleanup.pop()!();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const sha = (...parts: (string | Buffer | undefined)[]) => {
  const hash = createHash('sha256');
  for (const part of parts) hash.update(part ?? '').update('\u0000');
  return hash.digest('hex').slice(0, 16);
};

/** A stand-in photo (flat colours, never a real person). */
const photo = () =>
  sharp({ create: { width: 200, height: 240, channels: 3, background: '#7b4d34' } })
    .jpeg()
    .toBuffer();

async function finished(db: Db, jobId: string): Promise<JobRecord> {
  let job: JobRecord | null = null;
  await vi.waitFor(
    () => {
      job = db.getJob(jobId);
      expect(['done', 'failed', 'canceled']).toContain(job?.status);
    },
    { timeout: 120_000, interval: 50 },
  );
  return job!;
}

async function until(test: () => boolean, timeoutMs = 60_000): Promise<void> {
  const end = Date.now() + timeoutMs;
  while (!test()) {
    if (Date.now() > end) throw new Error('condition not reached');
    await new Promise((r) => setTimeout(r, 20));
  }
}

// ---------------------------------------------------------------- the ledger

interface Call {
  kind: 'text' | 'image' | 'edit' | 'segment';
  /** Config stage for text, the hero's label for edits/segmentations, a
   * prompt excerpt for images (the image role is not passed to the adapter). */
  stage: string;
  /** Stage plus a hash of everything sent. */
  key: string;
  attempt: number;
  answered: boolean;
  costUsd: number;
}

type Interrupt = 'spec-passes' | 'art' | 'boss' | 'props' | 'art-late' | 'publish';

/** Spies at the adapter seam; `fail` decides (per call, before it is sent)
 * whether this call is the interruption. */
function spyCalls(state: {
  attempt: number;
  jobId: string;
  db: Db | null;
  fail: (
    call: Omit<Call, 'answered' | 'costUsd' | 'attempt'> & { prompt?: string },
  ) => Promise<Error | null>;
  /** An answered image to return instead of the mock's (still an answered call). */
  substitute?: (prompt: string) => Promise<Buffer | null>;
}) {
  const calls: Call[] = [];
  const realStage = providers.stageProvider;
  vi.spyOn(providers, 'stageProvider').mockImplementation((config, stageName) => {
    const real = realStage(config, stageName);
    const provider = Object.create(real.provider) as typeof real.provider;
    provider.complete = async (req, options) => {
      const call = {
        kind: 'text' as const,
        stage: stageName,
        key: `text:${stageName}:${sha(req.system, req.user, req.image as Buffer | undefined)}`,
      };
      const attempt = state.attempt;
      const failure = await state.fail(call);
      if (failure) {
        calls.push({ ...call, attempt, answered: false, costUsd: 0 });
        throw failure;
      }
      const res = await real.provider.complete(req, options);
      const model = res.model ?? options?.model ?? real.model;
      const cost = costOf(model, res.usage, state.db!.jobPriceSnapshot(state.jobId)) ?? NaN;
      calls.push({ ...call, attempt, answered: true, costUsd: cost });
      return res;
    };
    return { ...real, provider };
  });
  const realImage = gameArt.mockGeneratedImage;
  vi.spyOn(gameArt, 'mockGeneratedImage').mockImplementation(async (prompt: string) => {
    const call = {
      kind: 'image' as const,
      stage: prompt.slice(0, 48),
      key: `image:${sha(prompt)}`,
    };
    const attempt = state.attempt;
    const failure = await state.fail({ ...call, prompt });
    if (failure) {
      calls.push({ ...call, attempt, answered: false, costUsd: 0 });
      throw failure;
    }
    const out = (await state.substitute?.(prompt)) ?? (await realImage(prompt));
    calls.push({ ...call, attempt, answered: true, costUsd: 0 });
    return out;
  });
  const realHero = hero.mockHeroCalls;
  vi.spyOn(hero, 'mockHeroCalls').mockImplementation((mode) => {
    const inner = realHero(mode);
    return {
      edit: async (req) => {
        const attempt = state.attempt;
        const key = `edit:${req.label}:${sha(req.image, req.prompt)}`;
        try {
          const out = await inner.edit(req);
          calls.push({ kind: 'edit', stage: req.label, key, attempt, answered: true, costUsd: 0 });
          return out;
        } catch (error) {
          calls.push({ kind: 'edit', stage: req.label, key, attempt, answered: false, costUsd: 0 });
          throw error;
        }
      },
      segment: async (req) => {
        const attempt = state.attempt;
        const key = `segment:${req.label}:${sha(req.image)}`;
        const out = await inner.segment(req);
        calls.push({ kind: 'segment', stage: req.label, key, attempt, answered: true, costUsd: 0 });
        return out;
      },
    };
  });
  return calls;
}

class FailFirstPublishFiles extends GameFiles {
  private shouldFail = true;
  override publish(jobId: string, gameId: string): void {
    if (this.shouldFail) {
      this.shouldFail = false;
      throw new Error('synthetic publish/write failure');
    }
    super.publish(jobId, gameId);
  }
}

const VARIANTS = [
  {
    name: 'with a photo',
    photo: true,
    prompt:
      'A ninja courier races across moonlit rooftops to deliver a secret letter, fighting hand to hand.',
  },
  {
    name: 'without a photo',
    photo: false,
    prompt: 'An astronaut explores an abandoned moon base, armed with a laser pistol.',
  },
] as const;

async function interruptedThenRetried(
  variant: (typeof VARIANTS)[number],
  interrupt: Interrupt,
  heroFail: '' | 'head' = '',
  requestedArchetype: 'platformer2' | 'platformer' = 'platformer2',
) {
  vi.stubEnv('SPARKADE_BODY_LIBRARY', await writeSyntheticLibrary(tempDir('sparkade-p2r-lib-')));
  vi.stubEnv('SPARKADE_MOCK_HERO_FAIL', heroFail);
  const root = tempDir('sparkade-p2r-');
  const db = new Db(root);
  cleanup.push(() => db.close());
  const files = interrupt === 'publish' ? new FailFirstPublishFiles(root) : new GameFiles(root);
  const runner = new GenerationRunner(db, files, new ConfigStore(root), new SseHub());
  let artCalls = 0;
  // The batch each art interruption stops inside, and at which of its calls.
  const STOP: Partial<Record<Interrupt, { prompt: RegExp; at: number }>> = {
    art: { prompt: /for an ordinary recurring enemy/, at: 4 },
    boss: { prompt: /sprite of the MAIN BOSS/, at: 2 },
    props: { prompt: /^Create exactly ONE isolated gameplay item sprite/, at: 2 },
    'art-late': { prompt: /^Using the reference key art/, at: 2 },
  };
  const state = {
    attempt: 1,
    jobId: '',
    db: db as Db | null,
    // 'props': the prop sheet answers in attempt 1 with a picture no cell of
    // which is usable, so the props are painted one by one (and the job stops
    // inside that batch).
    substitute: async (prompt: string): Promise<Buffer | null> =>
      interrupt === 'props' && state.attempt === 1 && /^PLATFORMER PROP BOARD/.test(prompt)
        ? sharp({ create: { width: 64, height: 64, channels: 3, background: '#ff00ff' } })
            .png()
            .toBuffer()
        : null,
    fail: async (call: { kind: string; stage: string; prompt?: string }): Promise<Error | null> => {
      if (state.attempt !== 1) return null;
      if (interrupt === 'spec-passes' && call.kind === 'text' && call.stage === 'music') {
        // Hold the music pass until the early key art and the hero have
        // answered, then fail it: the job stops inside the spec passes.
        await until(
          () =>
            requestedArchetype === 'platformer' ||
            (db.usageForGame(gameId).some((r) => r.stage === 'image:keyArt' && !r.failed) &&
              db.generationEventsForJob(state.jobId).some((e) => e.payload?.hero === 'made')),
        );
        return new Error('synthetic music outage');
      }
      const stop = STOP[interrupt];
      if (stop && call.kind === 'image' && stop.prompt.test(call.prompt ?? '')) {
        // 'art': the fourth enemy candidate (backdrops and other candidates
        // have answered). 'boss': the second boss candidate. 'props': the
        // second single prop (the sheet and other props have answered).
        // 'art-late': the second story scene (backdrops, the enemy cast and
        // the first scene have answered). Stopped the way the hard time limit
        // stops a job: its abort fires.
        if (++artCalls === stop.at) {
          (runner as unknown as { aborts: Map<string, AbortController> }).aborts
            .get(state.jobId)!
            .abort();
          return new Error('synthetic image outage');
        }
      }
      return null;
    },
  };
  const calls = spyCalls(state);
  let gameId = '';
  const created = runner.createJob({
    promptText: variant.prompt,
    sourceKind: 'typed',
    requestedArchetype,
    creationBrief: { version: 1, archetype: 'platformer' },
    ...(variant.photo ? { photo: await photo() } : {}),
    idempotencyKey: `p2-retry-${requestedArchetype}-${interrupt}-${variant.photo}`,
  });
  const { jobId } = created;
  gameId = created.gameId;
  state.jobId = jobId;

  const first = await finished(db, jobId);
  // Let calls still in flight when the job stopped settle (they answered and
  // count as answered for attempt 1).
  await new Promise((r) => setTimeout(r, 1500));
  const rowsAfter1 = db.usageForGame(gameId);
  state.attempt = 2;
  expect(runner.retryJob(gameId)).toEqual({ jobId });
  const second = await finished(db, jobId);
  await new Promise((r) => setTimeout(r, 300));
  const rows = db.usageForGame(gameId);
  return { db, files, jobId, gameId, first, second, calls, rowsAfter1, rows };
}

/** Checks the no-repeat rule; returns the answered calls sent again (the
 * caller states exactly which it expects: none, except a known finding). */
function checkNothingPaidTwice(run: Awaited<ReturnType<typeof interruptedThenRetried>>) {
  const answered1 = new Map(
    run.calls.filter((c) => c.attempt === 1 && c.answered).map((c) => [c.key, c]),
  );
  const repeated = run.calls.filter((c) => c.attempt === 2 && answered1.has(c.key));

  // Same at the ledger: the paid usage stages of attempt 1 paid again.
  const paid1 = new Set(run.rowsAfter1.filter((r) => !r.failed).map((r) => r.stage));
  const paid2 = run.rows.slice(run.rowsAfter1.length).filter((r) => !r.failed);
  const repaidStages = paid2
    .filter((r) => paid1.has(r.stage))
    .map((r) => r.stage)
    .sort();

  // One paid usage row per answered call, and the ledger's total is the cost
  // of the distinct answered calls.
  const answered = run.calls.filter((c) => c.answered);
  const distinct = new Map(answered.map((c) => [`${c.attempt}:${c.key}`, c]));
  const allPaidRows = run.rows.filter((r) => !r.failed);
  // The two recorded music tracks (platformer2.music, on by default) come from
  // the music model, outside the spies: each is paid once, whatever the retry.
  const trackRows = allPaidRows.filter((r) => r.stage.startsWith('music-track:'));
  expect(trackRows.map((r) => r.stage).sort()).toEqual(
    (run.db.getGame(run.gameId)?.archetype as string) === 'platformer2'
      ? ['music-track:boss', 'music-track:level']
      : [],
  );
  const paidRows = allPaidRows.filter((r) => !trackRows.includes(r));
  expect(paidRows.length).toBe(answered.length);
  const ledger = paidRows.reduce((sum, r) => sum + (r.costUsd ?? NaN), 0);
  const expected = [...distinct.values()].reduce((sum, c) => sum + c.costUsd, 0);
  expect(ledger).toBeGreaterThan(0);
  expect(ledger).toBeCloseTo(expected, 10);
  // Every paid kind is counted by the spies (none bypasses them).
  const byKind = (prefix: RegExp) => paidRows.filter((r) => prefix.test(r.stage)).length;
  expect(byKind(/^image:hero-head:/)).toBe(answered.filter((c) => c.kind === 'edit').length);
  expect(byKind(/^segment:hero-head:/)).toBe(answered.filter((c) => c.kind === 'segment').length);
  expect(byKind(/^image:(?!hero-head:)/)).toBe(answered.filter((c) => c.kind === 'image').length);
  return { answered1, repeated, repaidStages };
}

/** None repeated: the clause holds for this interruption. */
function expectNoRepeats(checked: ReturnType<typeof checkNothingPaidTwice>) {
  expect(
    checked.repeated.map((c) => `${c.kind} ${c.stage}`),
    'answered in attempt 1 and sent again in attempt 2',
  ).toEqual([]);
  expect(checked.repaidStages).toEqual([]);
}

/** The candidates are kept under the job's checkpoints, never in the game:
 * no candidate file is published and none is an asset of the manifest. */
function expectCandidatesKeptPrivately(run: Awaited<ReturnType<typeof interruptedThenRetried>>) {
  const kept = join(run.files.checkpointsDir, run.jobId, 'platformer2-candidates');
  expect(readdirSync(kept).filter((name) => name.endsWith('.bin')).length).toBeGreaterThan(0);
  const published = readdirSync(run.files.gameDir(run.gameId), { recursive: true }).map(String);
  expect(published.filter((name) => name.endsWith('.bin'))).toEqual([]);
  expect(
    run.files
      .readPublicAssets(run.gameId)
      .map((asset) => asset.filename)
      .filter((name) => /candidate|prop-board|-[BWFSC]\d/.test(name)),
  ).toEqual([]);
}

/** platformer-enemy-<role>-<id> for the eight enemy candidates. */
const ENEMY_CANDIDATES = ['walker', 'flyer', 'shooter', 'chaser'].flatMap((role) =>
  [1, 2].map((n) => `image:platformer-enemy-${role}-${role[0]!.toUpperCase()}${n}`),
);

describe('platformer2: a retried job pays for no answered call twice (whole job, mock)', () => {
  for (const variant of VARIANTS) {
    it(`${variant.name}: stopped in the spec passes after the early key art and the hero answered`, async () => {
      const run = await interruptedThenRetried(variant, 'spec-passes');
      expect(run.first).toMatchObject({ status: 'failed', attempt: 1 });
      expect(run.second).toMatchObject({ status: 'done', attempt: 2 });
      const checked = checkNothingPaidTwice(run);
      expectNoRepeats(checked);
      const kinds1 = [...checked.answered1.values()];
      // What had answered before the stop: the design, the early key art, the
      // whole hero (head edits and segmentations); the music had not.
      expect(kinds1.some((c) => c.kind === 'text' && c.stage === 'design')).toBe(true);
      expect(run.rowsAfter1.some((r) => r.stage === 'image:keyArt' && !r.failed)).toBe(true);
      expect(kinds1.some((c) => c.kind === 'edit')).toBe(true);
      expect(kinds1.some((c) => c.kind === 'segment')).toBe(true);
      expect(run.rowsAfter1.some((r) => r.stage === 'music' && r.failed)).toBe(true);
      expect(
        run.rows.slice(run.rowsAfter1.length).some((r) => r.stage === 'music' && !r.failed),
      ).toBe(true);
      expect(run.files.readSpec(run.gameId)?.archetype).toBe('platformer2');
      expect(run.files.readMeta(run.gameId)!.platformer2Hero).toMatchObject({
        outcome: 'generated',
        body: { id: variant.photo ? 'courier-01' : 'astronaut-01' },
      });
    }, 300_000);

    // The enemy candidates are painted in one parallel batch and the judge
    // picks the cast only when all have settled; a platformer2 job keeps
    // each candidate as soon as it answers, so a stop inside the batch pays
    // again for none of them (a plain platformer job still does: below).
    it(`${variant.name}: stopped in the middle of the art stage (enemy batch)`, async () => {
      const run = await interruptedThenRetried(variant, 'art');
      expect(run.first).toMatchObject({ status: 'failed', attempt: 1 });
      expect(run.second).toMatchObject({ status: 'done', attempt: 2 });
      const checked = checkNothingPaidTwice(run);
      expect(
        [...checked.answered1.values()].filter((c) => c.kind === 'image').length,
      ).toBeGreaterThan(4);
      // The stopped sprite is sent again (it had not answered).
      expect(run.calls.filter((c) => c.attempt === 1 && !c.answered)).toHaveLength(1);
      // Enemy candidates had answered before the stop, and none is repeated.
      expect(
        run.rowsAfter1.filter((r) => !r.failed && ENEMY_CANDIDATES.includes(r.stage)).length,
      ).toBeGreaterThan(0);
      expectNoRepeats(checked);
      expect(run.files.readSpec(run.gameId)?.archetype).toBe('platformer2');
      expect(run.files.readMeta(run.gameId)!.platformerEnemyArt).toMatchObject({
        mode: 'generated',
      });
      expectCandidatesKeptPrivately(run);
    }, 300_000);

    it(`${variant.name}: stopped inside the boss-candidate batch`, async () => {
      const run = await interruptedThenRetried(variant, 'boss');
      expect(run.first).toMatchObject({ status: 'failed', attempt: 1 });
      expect(run.second).toMatchObject({ status: 'done', attempt: 2 });
      const checked = checkNothingPaidTwice(run);
      expect(run.calls.filter((c) => c.attempt === 1 && !c.answered)).toHaveLength(1);
      // At least one boss candidate had answered before the stop.
      expect(
        run.rowsAfter1.filter((r) => !r.failed && /^image:platformer-boss-B\d$/.test(r.stage))
          .length,
      ).toBeGreaterThan(0);
      expectNoRepeats(checked);
      expect(run.files.readMeta(run.gameId)!.platformerBossArt).toMatchObject({
        mode: 'generated',
      });
      expectCandidatesKeptPrivately(run);
    }, 300_000);

    it(`${variant.name}: stopped inside the single-prop batch after the prop sheet answered unusable`, async () => {
      const run = await interruptedThenRetried(variant, 'props');
      expect(run.first).toMatchObject({ status: 'failed', attempt: 1 });
      expect(run.second).toMatchObject({ status: 'done', attempt: 2 });
      const checked = checkNothingPaidTwice(run);
      expect(run.calls.filter((c) => c.attempt === 1 && !c.answered)).toHaveLength(1);
      // The sheet answered (and was rejected) in attempt 1; it is not painted
      // again in attempt 2, and neither is any single prop that had answered.
      expect(
        run.rowsAfter1.some((r) => !r.failed && r.stage === 'image:platformer-prop-board'),
      ).toBe(true);
      expect(
        run.rows
          .slice(run.rowsAfter1.length)
          .some((r) => r.stage === 'image:platformer-prop-board'),
      ).toBe(false);
      expectNoRepeats(checked);
      expect(run.files.readMeta(run.gameId)!.platformerPropArt).toMatchObject({
        mode: 'generated',
      });
      expectCandidatesKeptPrivately(run);
    }, 300_000);

    it(`${variant.name}: stopped later in the art stage (story scenes)`, async () => {
      const run = await interruptedThenRetried(variant, 'art-late');
      expect(run.first).toMatchObject({ status: 'failed', attempt: 1 });
      expect(run.second).toMatchObject({ status: 'done', attempt: 2 });
      const checked = checkNothingPaidTwice(run);
      expectNoRepeats(checked);
      const paid1 = run.rowsAfter1.filter((r) => !r.failed).map((r) => r.stage);
      expect(paid1).toEqual(
        expect.arrayContaining([
          'image:keyArt',
          'image:platformerBackdropLevel1',
          ...ENEMY_CANDIDATES,
        ]),
      );
      expect(run.calls.filter((c) => c.attempt === 1 && !c.answered)).toHaveLength(1);
    }, 300_000);

    it(`${variant.name}: stopped at the publish/write step`, async () => {
      const run = await interruptedThenRetried(variant, 'publish');
      expect(run.first).toMatchObject({ status: 'failed', attempt: 1 });
      expect(run.second).toMatchObject({ status: 'done', attempt: 2 });
      expectNoRepeats(checkNothingPaidTwice(run));
      // Everything had answered: attempt 2 makes no paid call at all.
      expect(run.calls.filter((c) => c.attempt === 2)).toEqual([]);
      expect(run.rows.slice(run.rowsAfter1.length)).toEqual([]);
    }, 300_000);
  }

  // Unchanged behaviour, stated as such: a plain platformer job keeps its
  // enemy candidates only in memory until the judge picks the cast, so a stop
  // inside that batch still pays again for exactly the candidates that had
  // answered, and it writes no candidate checkpoints.
  it('a plain platformer job is unchanged: a stop inside the enemy batch still repeats the answered candidates', async () => {
    const run = await interruptedThenRetried(VARIANTS[0], 'art', '', 'platformer');
    expect(run.first).toMatchObject({ status: 'failed', attempt: 1 });
    expect(run.second).toMatchObject({ status: 'done', attempt: 2 });
    const checked = checkNothingPaidTwice(run);
    expect(checked.repaidStages.every((s) => ENEMY_CANDIDATES.includes(s))).toBe(true);
    expect(checked.repaidStages).toEqual(
      run.rowsAfter1
        .filter((r) => !r.failed && ENEMY_CANDIDATES.includes(r.stage))
        .map((r) => r.stage)
        .sort(),
    );
    expect(checked.repaidStages.length).toBeGreaterThan(0);
    expect(run.files.readSpec(run.gameId)?.archetype).toBe('platformer');
    expect(existsSync(join(run.files.checkpointsDir, run.jobId, 'platformer2-candidates'))).toBe(
      false,
    );
  }, 300_000);

  it("the hero's retry rounds (SPARKADE_MOCK_HERO_FAIL=head) are not paid again either", async () => {
    const run = await interruptedThenRetried(VARIANTS[0], 'publish', 'head');
    expect(run.second).toMatchObject({ status: 'done', attempt: 2 });
    expectNoRepeats(checkNothingPaidTwice(run));
    const heroLabels = run.calls.filter((c) => c.kind === 'edit').map((c) => c.stage);
    expect(heroLabels.some((label) => !/\/try-0$/.test(label))).toBe(true);
    expect(run.calls.filter((c) => c.attempt === 2)).toEqual([]);
  }, 300_000);
});

// ------------------------------------------------------- route fallback job

/** Same chasm the validate tests carve: 8 empty columns with nothing nearby
 * that could bridge it. */
function carveChasm(level: PlatformerSpec['levels'][number], start: number, width = 8): void {
  level.tiles = level.tiles.map(
    (row) => row.slice(0, start) + '.'.repeat(width) + row.slice(start + width),
  );
  // Nothing that could carry the player across survives in the level (the
  // normalizer would otherwise move a moving platform into reach).
  level.entities = level.entities.filter(
    (entity) =>
      !(entity.x >= start - 5 && entity.x <= start + width + 5) &&
      entity.type !== 'movingPlatform' &&
      entity.type !== 'spring',
  );
}

describe('route fallback through a whole job (mock)', () => {
  it('PLATFORMER_ROUTE_FALLBACK fires in a platformer2 job and its route is stored, exactly as for a platformer', async () => {
    type Validate = (spec: GameSpec, archetype: string, ...rest: unknown[]) => Promise<GameSpec>;
    const proto = GenerationRunner.prototype as unknown as { validateAndRepair: Validate };
    const original = proto.validateAndRepair;
    let inValidation = false;
    const handed: { requested: string; archetype: string; carved: PlatformerSpec }[] = [];
    let requested = '';
    // The spec the runner hands to validateAndRepair, with level 1 cut.
    const carvedLevels: Record<string, PlatformerSpec['levels']> = {};
    vi.spyOn(proto, 'validateAndRepair').mockImplementation(async function (
      this: unknown,
      spec: GameSpec,
      archetype: string,
      ...rest: unknown[]
    ) {
      const carved = structuredClone(spec) as PlatformerSpec;
      // A tile-grid spec: with encounterVersion 1 any carved level is
      // PLAT_ENCOUNTER_MISSING / PLAT_ENCOUNTER_DRIFT, which the fallback
      // (route codes only) never handles.
      delete carved.encounterVersion;
      for (const level of carved.levels) delete level.encounters;
      carvedLevels[requested] ??= (() => {
        const level = carved.levels[0]!;
        carveChasm(level, Math.floor(level.tiles[0]!.length / 2));
        return carved.levels;
      })();
      carved.levels = structuredClone(carvedLevels[requested]!);
      handed.push({ requested, archetype, carved });
      inValidation = true;
      try {
        return await original.call(this, carved, archetype, ...rest);
      } finally {
        inValidation = false;
      }
    });
    // The repair budget reads as spent while validateAndRepair runs.
    const realUsage = Db.prototype.usageForGame;
    vi.spyOn(Db.prototype, 'usageForGame').mockImplementation(function (this: Db, id: string) {
      const usage = realUsage.call(this, id);
      return inValidation ? [{ ...usage[0]!, stage: 'levels', costUsd: 0.25 }] : usage;
    });

    const run = async (archetype: 'platformer' | 'platformer2') => {
      requested = archetype;
      const root = tempDir(`sparkade-p2-route-${archetype}-`);
      const db = new Db(root);
      cleanup.push(() => db.close());
      const files = new GameFiles(root);
      const runner = new GenerationRunner(db, files, new ConfigStore(root), new SseHub());
      const { jobId, gameId } = runner.createJob({
        promptText:
          'A ninja courier races across moonlit rooftops to deliver a secret letter, fighting hand to hand.',
        sourceKind: 'typed',
        requestedArchetype: archetype,
        creationBrief: { version: 1, archetype: 'platformer' },
        idempotencyKey: `route-${archetype}`,
      });
      const job = await finished(db, jobId);
      const routeFixes = db
        .repairEventsForGame(gameId)
        .filter((e) => e.owner === 'levels' && e.action === 'fallback')
        .flatMap(
          (e) =>
            (e.patch as { normalizationFixes?: { code: string; path: string }[] } | null)
              ?.normalizationFixes ?? [],
        )
        .filter((fix) => fix.code === 'PLATFORMER_ROUTE_FALLBACK');
      return {
        job,
        spec: files.readSpec(gameId) as unknown as PlatformerSpec,
        routeFixes,
        db,
        gameId,
      };
    };

    const platformer = await run('platformer');
    const p2 = await run('platformer2');
    expect(platformer.job.status, JSON.stringify(platformer.job.error)).toBe('done');
    expect(p2.job.status, JSON.stringify(p2.job.error)).toBe('done');

    // Both handed validateAndRepair an unreachable platformer level 1.
    expect(
      handed.map(({ requested, archetype, carved }) => [requested, archetype, carved.archetype]),
    ).toEqual([
      ['platformer', 'platformer', 'platformer'],
      ['platformer2', 'platformer', 'platformer'],
    ]);
    for (const { carved } of handed)
      expect(archetypes.platformer.lint(carved).map((e) => e.code)).toContain(
        'PLAT_EXIT_UNREACHABLE',
      );

    // The fallback fired, once, on level 1, for both; no model repair was made.
    expect(platformer.routeFixes).toEqual([expect.objectContaining({ path: '/levels/0/tiles' })]);
    expect(p2.routeFixes).toEqual(platformer.routeFixes);
    for (const r of [platformer, p2])
      expect(
        r.db
          .usageForGame(r.gameId)
          .filter((u) => u.stage === 'repair' || u.stage.startsWith('repair')),
      ).toEqual([]);

    // The stored platformer2 spec carries the laid route: playable, not the
    // carved tiles, and equal to the platformer's apart from the archetype id
    // and its plain ground (a platformer2 game has no ice and no conveyors).
    expect(p2.spec.archetype).toBe('platformer2');
    expect(platformer.spec.archetype).toBe('platformer');
    expect(p2.spec.levels[0]!.tiles).not.toEqual(handed[1]!.carved.levels[0]!.tiles);
    expect(diagnosticsForSpec(p2.spec as unknown as GameSpec)).toEqual([]);
    expect(
      archetypes.platformer.lint({ ...p2.spec, archetype: 'platformer' } as PlatformerSpec),
    ).toEqual([]);
    const plainGround = (levels: PlatformerSpec['levels']): PlatformerSpec['levels'] =>
      levels.map((level) => {
        const legend = Object.entries(level.legend);
        const surface = legend.filter(([, kind]) => /^(ice|conveyor)/.test(kind)).map(([ch]) => ch);
        const solid = legend.find(([, kind]) => kind === 'solid')![0];
        return {
          ...level,
          legend: Object.fromEntries(legend.filter(([ch]) => !surface.includes(ch))),
          tiles: level.tiles.map((row) =>
            [...row].map((ch) => (surface.includes(ch) ? solid : ch)).join(''),
          ),
        };
      });
    expect(plainGround(platformer.spec.levels)).not.toEqual(platformer.spec.levels);
    expect(plainGround(p2.spec.levels)).toEqual(p2.spec.levels);
    expect(p2.spec.levels).toEqual(plainGround(platformer.spec.levels));
  }, 300_000);
});
