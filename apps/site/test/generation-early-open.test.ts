// How a job ends when a kiosk may already be playing its game: tried again
// like any other, then published as it stands instead of failing. The database
// is a stand-in that records what is written.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PassCheckpoint } from '@sparkade/server/pipeline/durable-pass';
import { JobState, type PipelineState } from '@sparkade/server/pipeline/job-state';

const db = vi.hoisted(() => ({
  row: null as unknown as Record<string, unknown> & { state: PipelineState },
  writes: [] as { text: string; values: unknown[] }[],
  blobs: new Map<string, unknown>(),
  passFails: true,
  /** Steps with a saved answer. */
  answered: [] as string[],
}));
vi.mock('../lib/db', () => {
  const sql = (strings: TemplateStringsArray, ...values: unknown[]) => {
    const text = strings.join('?').replace(/\s+/g, ' ').trim();
    if (!text.startsWith('SELECT')) db.writes.push({ text, values });
    if (text.startsWith('SELECT request_id, result_url'))
      return Promise.resolve(
        db.answered.map((id) => ({ request_id: `2:${id}`, result_url: `response-${id}` })),
      );
    return Promise.resolve(text.includes('RETURNING id') ? [{ id: 'j-1' }] : []);
  };
  return {
    getSql: () => Object.assign(sql, { transaction: (all: unknown[]) => Promise.all(all) }),
  };
});
vi.mock('../lib/generation/store', () => ({
  getJob: async () => structuredClone(db.row),
  snapshot: vi.fn(),
  scope: () => 'preview',
  prefix: (id: string) => `generation/${id}/`,
  acquireSlot: vi.fn(),
  releaseSlot: vi.fn(),
  syncPublicProgress: vi.fn(),
}));
vi.mock('../lib/public-games', () => ({ reservePublicGame: async () => ({ id: 'public-game' }) }));
vi.mock('../lib/generation/storage', () => ({
  writePrivate: async (path: string, value: unknown) => {
    db.blobs.set(path, structuredClone(value));
    return path;
  },
  readPrivate: async (path: string) => structuredClone(db.blobs.get(path)),
  readOptionalPrivate: async (path: string) => structuredClone(db.blobs.get(path) ?? null),
  cleanPrivate: async () => {},
}));
vi.mock('@vercel/blob', () => ({ put: async (path: string) => ({ url: `https://blob/${path}` }) }));
vi.mock('@sparkade/server/pipeline/durable-pass', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sparkade/server/pipeline/durable-pass')>()),
  advancePipeline: vi.fn(async (checkpoint: PassCheckpoint) => {
    const state = structuredClone(checkpoint.state);
    state.job!.status = 'failed';
    state.job!.stage = 'failed';
    state.job!.error = { code: 'provider-error', message: 'No boss', stage: 'building-assets' };
    state.game!.status = 'failed';
    state.game!.failure = { code: 'provider-error', message: 'No boss' };
    return { state, files: checkpoint.files, history: [], pending: [], held: [], timings: {} };
  }),
}));

import { advancePipeline } from '@sparkade/server/pipeline/durable-pass';
import { advanceGeneration, failGeneration, publishGeneration } from '../lib/generation/steps';

const file = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64');
const early = { version: 'one', pending: ['platformerBoss'] };

beforeEach(() => {
  const state = new JobState().state;
  state.job = {
    id: 'j-1',
    gameId: 'g-1',
    status: 'running',
    stage: 'building-assets',
    detail: 'Painting',
    attempt: 2,
  } as never;
  state.game = { id: 'g-1', status: 'generating', failure: null } as never;
  state.early = early;
  db.writes = [];
  db.answered = [];
  db.blobs.clear();
  db.blobs.set('checkpoint', {
    state,
    files: {
      'games/g-1/game.json': file({ specVersion: 1, meta: { title: 'Moon' } }),
      'games/g-1/meta.json': file({
        id: 'g-1',
        status: 'ready',
        earlyOpen: { playableAfterMs: 1000, notReadyAtOpen: [] },
      }),
      'games/g-1/assets/manifest.json': file({ version: 1, assets: [] }),
    },
  });
  db.row = {
    id: 'j-1',
    owner: 'kiosk:kiosk-a',
    principal: { kioskId: 'kiosk-a', name: 'Test', defaultFeedVisibility: 'unlisted' },
    status: 'running',
    attempt: 2,
    checkpoint: 'checkpoint',
    state,
  };
});
const jobWrite = () => db.writes.find(({ text }) => text.startsWith('UPDATE generation_jobs'))!;
const written = () =>
  JSON.parse(
    String(jobWrite().values.find((value) => String(value).startsWith('{'))),
  ) as PipelineState;

describe('a job whose game can be played already', () => {
  it('is published as it stands when a pass fails for good', async () => {
    const result = await advanceGeneration('j-1', 2, 7);
    expect(result).toMatchObject({ done: true, stopped: false });
    expect(jobWrite().values).toContain('publishing');
    const state = written();
    expect(state.job).toMatchObject({ status: 'done', stage: 'done' });
    expect(state.job!.error).toBeUndefined();
    expect(state.game).toMatchObject({ status: 'ready', failure: null });
    expect(state.events.at(-1)).toMatchObject({ kind: 'complete' });
  });

  it('is tried again first, and stays on offer meanwhile', async () => {
    db.row.attempt = db.row.state.job!.attempt = 1;
    const result = await advanceGeneration('j-1', 1, 7);
    expect(result).toMatchObject({ done: false, stopped: true });
    expect(jobWrite().text).toContain("status='queued'");
    expect(written().early).toEqual(early);
    db.writes = [];
    expect(await failGeneration('j-1', 1, 'A step timed out')).toBeUndefined();
    expect(jobWrite().text).toContain("status='queued'");
    expect(written().early).toEqual(early);
  });

  it('is published as it stands when a step outside a pass fails for good', async () => {
    expect(await failGeneration('j-1', 2, 'A step timed out')).toBe('publish');
    expect(jobWrite().text).toContain("status='publishing'");
    expect(written().job).toMatchObject({ status: 'done' });
    // Publishing it is what failed: then the job has failed.
    db.writes = [];
    db.row.status = 'publishing';
    expect(await failGeneration('j-1', 2, 'No storage', false)).toBeUndefined();
    expect(jobWrite().text).toContain("status='failed'");
  });

  it('says in the published game that the rest was not finished', async () => {
    db.row.status = 'publishing';
    await publishGeneration('j-1', 2);
    const saved = db.blobs.get('generation/j-1/final/bundle.json') as {
      bundle: { meta: { earlyOpen: { stopped?: string } } };
    };
    expect(saved.bundle.meta.earlyOpen.stopped).toMatch(/could not be finished/);
  });

  it('fails as before when no game was opened', async () => {
    delete db.row.state.early;
    expect(await advanceGeneration('j-1', 2, 7)).toMatchObject({ done: false, stopped: true });
    expect(written().job).toMatchObject({ status: 'failed' });
    db.writes = [];
    expect(await failGeneration('j-1', 2, 'A step timed out')).toBeUndefined();
    expect(jobWrite().text).toContain("status='failed'");
  });
});

describe('a job whose game is still to be opened', () => {
  it('tells the pass what has been answered, and the workflow what the pass was not given', async () => {
    delete db.row.state.early;
    db.answered = ['ground', 'cover'];
    vi.mocked(advancePipeline).mockImplementationOnce(async ({ state, files }, _, __, answered) => {
      expect([...answered!]).toEqual(['ground', 'cover']);
      return { state, files, pending: [{ id: 'cover' }], held: ['cover'], timings: {} } as never;
    });
    expect(await advanceGeneration('j-1', 2, 7)).toMatchObject({
      done: false,
      stopped: false,
      pending: ['cover'],
      completed: ['ground'],
      held: ['cover'],
    });
  });
});
