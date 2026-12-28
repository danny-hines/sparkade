// platformer2.heroImageModel: the image model that makes a platformer2 hero's
// image edits, named <provider>:<model id>. Nothing here is sent anywhere:
// the provider calls run against a stand-in fetch, the whole jobs in mock mode.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JobRecord } from '@sparkade/shared';
import { platformer2GenerationEstimate } from '../src/pipeline/generation-estimate';
import {
  DEFAULT_HERO_IMAGE_MODEL,
  assertPlatformer2Settings,
  platformer2HeroImageModel,
} from '../src/pipeline/platformer2-settings';
import { GenerationRunner } from '../src/pipeline/runner';
import { SseHub } from '../src/pipeline/sse';
import { ProviderAuthError, ProviderHttpError, ProviderNetworkError } from '../src/providers/base';
import {
  GOOGLE_IMAGE_URL,
  IMAGE_EDIT_PROVIDER_IDS,
  OPENROUTER_IMAGE_URL,
  editImageWith,
  editImageWithRetries,
  googleImageCost,
  imageEditKeySet,
  parseImageEditModel,
  type ImageEditAnswer,
} from '../src/providers/image-edit';
import { ConfigStore } from '../src/storage/config';
import { Db } from '../src/storage/db';
import { GameFiles } from '../src/storage/files';
import { COURIER, writeSyntheticLibrary } from './helpers/synthetic-body-library';

const cleanup: (() => void)[] = [];
beforeEach(() => {
  vi.stubEnv('SPARKADE_PROVIDER', 'mock');
  vi.stubEnv('SPARKADE_MOCK_FAST', '1');
  vi.stubEnv('SPARKADE_PLATFORMER2_GENERATION', '1');
  vi.stubEnv('SPARKADE_PLATFORMER2_OPEN_EARLY', '');
  vi.stubEnv('SPARKADE_PLATFORMER2_MUSIC', '');
  vi.stubEnv('SPARKADE_PLATFORMER2_TEXT_MODEL', '');
  vi.stubEnv('SPARKADE_PLATFORMER2_HERO_IMAGE_MODEL', '');
  vi.stubEnv('SPARKADE_PLATFORMER2_HERO_STYLE', '');
  vi.stubEnv('SPARKADE_BODY_LIBRARY', '');
});
afterEach(() => {
  while (cleanup.length) cleanup.pop()!();
  vi.unstubAllEnvs();
});

const NB3 = parseImageEditModel('google:gemini-nano-banana-3');
const picture = (width: number, height: number, background = '#336699') =>
  sharp({ create: { width, height, channels: 3, background } })
    .png()
    .toBuffer();
const sizeOf = async (png: Buffer) => {
  const { width, height, format } = await sharp(png).metadata();
  return { width, height, format };
};
/** A stand-in fetch that records what it was sent and answers from a list. */
function fakeFetch(answers: (() => Response)[]) {
  const sent: { url: string; headers: Record<string, string>; body: Record<string, unknown> }[] =
    [];
  const impl = (async (url: string | URL | Request, init?: RequestInit) => {
    sent.push({
      url: String(url),
      headers: Object.fromEntries(
        Object.entries(init?.headers as Record<string, string>).map(([k, v]) => [
          k.toLowerCase(),
          v,
        ]),
      ),
      body: JSON.parse(String(init?.body)) as Record<string, unknown>,
    });
    return answers[Math.min(sent.length, answers.length) - 1]!();
  }) as typeof fetch;
  return { impl, sent };
}
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers });

describe('an image model name', () => {
  it('is <provider>:<model id> with a known provider', () => {
    expect(IMAGE_EDIT_PROVIDER_IDS).toEqual(['google', 'openrouter', 'meta']);
    expect(NB3).toEqual({
      id: 'google:gemini-nano-banana-3',
      provider: 'google',
      model: 'gemini-nano-banana-3',
    });
    // A model id may itself hold a colon or a slash.
    expect(parseImageEditModel(' openrouter:google/gemini-nano-banana-3:beta ')).toEqual({
      id: 'openrouter:google/gemini-nano-banana-3:beta',
      provider: 'openrouter',
      model: 'google/gemini-nano-banana-3:beta',
    });
    for (const bad of ['gemini-nano-banana-3', 'fal:some-model', 'google:', ':x', ''])
      expect(() => parseImageEditModel(bad), bad).toThrow(
        /<provider>:<model id>.*google, openrouter or meta/,
      );
  });

  it('knows whether its key is set', () => {
    expect(imageEditKeySet(NB3, { GEMINI_API_KEY: 'k' })).toBe(true);
    expect(imageEditKeySet(NB3, { GEMINI_API_KEY: ' ', OPENROUTER_API_KEY: 'k' })).toBe(false);
    expect(
      imageEditKeySet(parseImageEditModel('openrouter:a/b'), { OPENROUTER_API_KEY: 'k' }),
    ).toBe(true);
  });
});

describe('the platformer2.heroImageModel setting', () => {
  it('is Nano Banana 3 from Google by default, and the environment wins over the config', () => {
    expect(DEFAULT_HERO_IMAGE_MODEL).toBe('google:gemini-nano-banana-3');
    expect(platformer2HeroImageModel({}, {})).toEqual(NB3);
    expect(platformer2HeroImageModel({ platformer2: { heroImageModel: null } }, {})).toEqual(NB3);
    expect(
      platformer2HeroImageModel({ platformer2: { heroImageModel: 'openrouter:a/b' } }, {})?.id,
    ).toBe('openrouter:a/b');
    expect(
      platformer2HeroImageModel(
        { platformer2: { heroImageModel: NB3.id } },
        { SPARKADE_PLATFORMER2_HERO_IMAGE_MODEL: 'openrouter:a/b' },
      )?.id,
    ).toBe('openrouter:a/b');
    expect(
      platformer2HeroImageModel(
        { platformer2: { heroImageModel: 'openrouter:a/b' } },
        { SPARKADE_PLATFORMER2_HERO_IMAGE_MODEL: '' },
      )?.id,
    ).toBe('openrouter:a/b');
  });

  it('keeps the hero on the server image model with "server"', () => {
    expect(platformer2HeroImageModel({ platformer2: { heroImageModel: 'server' } }, {})).toBeNull();
    expect(
      platformer2HeroImageModel({}, { SPARKADE_PLATFORMER2_HERO_IMAGE_MODEL: 'server' }),
    ).toBeNull();
  });

  it('refuses a value that names no known provider, at server start too', () => {
    expect(() =>
      platformer2HeroImageModel({}, { SPARKADE_PLATFORMER2_HERO_IMAGE_MODEL: 'nano-banana' }),
    ).toThrow(/SPARKADE_PLATFORMER2_HERO_IMAGE_MODEL: .*<provider>:<model id>/);
    const bad = { platformer2: { heroImageModel: 'fal:some-model' } };
    expect(() => platformer2HeroImageModel(bad, {})).toThrow(/platformer2.heroImageModel: /);
    expect(() => assertPlatformer2Settings(bad, {})).toThrow(/platformer2.heroImageModel/);
    expect(() =>
      platformer2HeroImageModel({ platformer2: { heroImageModel: 3 as never } }, {}),
    ).toThrow(/platformer2.heroImageModel must be <provider>:<model id>/);
  });
});

describe('a Google image edit', () => {
  const env = { GEMINI_API_KEY: 'test-key' };
  const answered = async (usage?: unknown) =>
    json({
      status: 'completed',
      steps: [
        { type: 'thought', content: [{ type: 'text', text: 'planning' }] },
        {
          type: 'model_output',
          content: [
            { type: 'text', text: 'Here it is.' },
            {
              type: 'image',
              mime_type: 'image/png',
              data: (await picture(2048, 1365)).toString('base64'),
            },
          ],
        },
      ],
      ...(usage ? { usage } : {}),
    });

  it('sends the instruction and the picture, asks for no storage, and returns the asked size', async () => {
    const board = await picture(1536, 1024);
    const answer = await answered({
      total_input_tokens: 2000,
      total_thought_tokens: 400,
      output_tokens_by_modality: [
        { modality: 'image', tokens: 1680 },
        { modality: 'text', tokens: 100 },
      ],
    });
    const { impl, sent } = fakeFetch([() => answer]);
    const result = await editImageWith(
      NB3,
      { prompt: 'Redraw the figure.', image: board, width: 1536, height: 1024 },
      { fetchImpl: impl, env },
    );
    expect(sent).toHaveLength(1);
    expect(sent[0]!.url).toBe(GOOGLE_IMAGE_URL);
    expect(sent[0]!.headers['x-goog-api-key']).toBe('test-key');
    expect(sent[0]!.headers['api-revision']).toBe('2026-05-20');
    expect(sent[0]!.body).toEqual({
      model: 'gemini-nano-banana-3',
      input: [
        { type: 'text', text: 'Redraw the figure.' },
        { type: 'image', mime_type: 'image/png', data: board.toString('base64') },
      ],
      response_format: {
        type: 'image',
        mime_type: 'image/png',
        aspect_ratio: '3:2',
        image_size: '2K',
      },
      store: false,
    });
    expect(await sizeOf(result.png)).toEqual({ width: 1536, height: 1024, format: 'png' });
    // One 2K picture, 2,000 tokens in, 500 tokens of thinking and text out.
    expect(result.costUsd).toBeCloseTo(0.0504 + 0.003 + 0.00375, 8);
  });

  it('costs a picture at its listed price when no usage comes back, and nothing it has no price for', () => {
    expect(googleImageCost('gemini-nano-banana-3', undefined)).toBeCloseTo(0.0504, 8);
    expect(googleImageCost('some-later-model', { total_input_tokens: 10 })).toBeNull();
  });

  it('picks the nearest shape Google offers', async () => {
    const answer = await answered();
    const { impl, sent } = fakeFetch([() => answer.clone(), () => answer.clone()]);
    const tall = await picture(64, 128);
    await editImageWith(
      NB3,
      { prompt: 'p', image: tall, width: 640, height: 1280 },
      { fetchImpl: impl, env },
    );
    await editImageWith(
      NB3,
      { prompt: 'p', image: tall, width: 512, height: 512 },
      { fetchImpl: impl, env },
    );
    expect(
      sent.map((call) => (call.body['response_format'] as { aspect_ratio: string }).aspect_ratio),
    ).toEqual(['9:16', '1:1']);
  });

  it('reports an answer without a picture, a bad key, a busy server and a dead line each as what it is', async () => {
    const request = { prompt: 'p', image: await picture(8, 8), width: 8, height: 8 };
    const call = (answers: (() => Response)[], key: Record<string, string> = env) =>
      editImageWith(NB3, request, { fetchImpl: fakeFetch(answers).impl, env: key });

    await expect(
      call([
        () =>
          json({
            status: 'completed',
            steps: [
              { type: 'model_output', content: [{ type: 'text', text: 'I cannot draw that.' }] },
            ],
          }),
      ]),
    ).rejects.toThrow(/image response held no image \(I cannot draw that\.\)/);
    await expect(
      call([() => json({ error: { message: 'API key not valid' } }, 403)]),
    ).rejects.toBeInstanceOf(ProviderAuthError);
    await expect(call([() => json({})], {})).rejects.toThrow(/GEMINI_API_KEY is not set/);
    const busy = await call([
      () => json({ error: { message: 'slow down' } }, 429, { 'retry-after': '7' }),
    ]).catch((error: unknown) => error);
    expect(busy).toBeInstanceOf(ProviderHttpError);
    expect((busy as ProviderHttpError).transient).toBe(true);
    expect((busy as ProviderHttpError).retryAfterS).toBe(7);
    expect((busy as ProviderHttpError).message).toMatch(/429 slow down/);
    const refused = await call([() => json({ error: { message: 'bad shape' } }, 400)]).catch(
      (e: unknown) => e,
    );
    expect((refused as ProviderHttpError).transient).toBe(false);
    await expect(
      editImageWith(NB3, request, {
        env,
        fetchImpl: (async () => {
          throw new TypeError('fetch failed');
        }) as typeof fetch,
      }),
    ).rejects.toBeInstanceOf(ProviderNetworkError);
  });
});

describe('an OpenRouter image edit', () => {
  it('sends the model, the picture and the shape, and reports the cost OpenRouter gives', async () => {
    const board = await picture(1536, 1024);
    const out = (await picture(2048, 1365)).toString('base64');
    const { impl, sent } = fakeFetch([
      () =>
        json({
          usage: { cost: 0.0561 },
          choices: [
            { message: { images: [{ image_url: { url: `data:image/png;base64,${out}` } }] } },
          ],
        }),
    ]);
    const result = await editImageWith(
      parseImageEditModel('openrouter:google/gemini-nano-banana-3'),
      { prompt: 'Redraw the figure.', image: board, width: 1536, height: 1024 },
      { fetchImpl: impl, env: { OPENROUTER_API_KEY: 'or-key' } },
    );
    expect(sent[0]!.url).toBe(OPENROUTER_IMAGE_URL);
    expect(sent[0]!.headers['authorization']).toBe('Bearer or-key');
    expect(sent[0]!.body['model']).toBe('google/gemini-nano-banana-3');
    expect(sent[0]!.body['image_config']).toEqual({ aspect_ratio: '3:2', image_size: '2K' });
    expect(await sizeOf(result.png)).toEqual({ width: 1536, height: 1024, format: 'png' });
    expect(result.costUsd).toBe(0.0561);
  });
});

describe('an image edit with retries', () => {
  const request = { prompt: 'p', image: Buffer.from('x'), width: 8, height: 8 };
  const png = Buffer.from('png');
  const run = (answers: (ImageEditAnswer | Error)[], signal = new AbortController().signal) => {
    const attempts: { costUsd: number | null; failed: boolean }[] = [];
    const waits: number[] = [];
    let calls = 0;
    let inSlot = 0;
    const result = editImageWithRetries(NB3, request, {
      signal,
      maxRetries: 2,
      slot: async (call) => {
        inSlot++;
        return call();
      },
      onAttempt: (attempt) => attempts.push(attempt),
      wait: async (ms) => {
        waits.push(ms);
      },
      edit: async () => {
        const next = answers[Math.min(calls++, answers.length - 1)]!;
        if (next instanceof Error) throw next;
        return next;
      },
    });
    return { result, attempts, waits, calls: () => calls, slots: () => inSlot };
  };

  it('gives the first try a minute when another can follow, and the last one all its time', async () => {
    const given = async (maxRetries: number) => {
      const times: (number | undefined)[] = [];
      await editImageWithRetries(NB3, request, {
        signal: new AbortController().signal,
        maxRetries,
        timeoutMs: 120_000,
        wait: async () => {},
        edit: async (_model, _request, options) => {
          times.push(options?.timeoutMs);
          if (times.length <= maxRetries) throw new ProviderHttpError('busy', 503, null, '');
          return { png, costUsd: 0.05 };
        },
      });
      return times;
    };
    expect(await given(1)).toEqual([60_000, 120_000]);
    expect(await given(0)).toEqual([120_000]);
  });

  it('asks again after a busy server, a dead line and an answer with no picture', async () => {
    const r = run([
      new ProviderHttpError('busy', 429, 4, ''),
      new Error('Google x: the image response held no image (no)'),
      { png, costUsd: 0.05 },
    ]);
    expect(await r.result).toBe(png);
    expect(r.calls()).toBe(3);
    expect(r.slots()).toBe(3); // every call takes its place in the queue
    expect(r.attempts).toEqual([
      { costUsd: 0, failed: true },
      { costUsd: 0, failed: true },
      { costUsd: 0.05, failed: false },
    ]);
    expect(r.waits[0]).toBeGreaterThanOrEqual(4000); // the server's Retry-After
    expect(r.waits[1]).toBeGreaterThanOrEqual(3000);

    const line = run([new ProviderNetworkError('offline'), { png, costUsd: null }]);
    expect(await line.result).toBe(png);
    expect(line.attempts.map((a) => a.failed)).toEqual([true, false]);
  });

  it('gives up after its retries, and at once on a bad key or a refused request', async () => {
    const busy = run([new ProviderHttpError('busy', 503, null, '')]);
    await expect(busy.result).rejects.toThrow('busy');
    expect(busy.calls()).toBe(3);
    expect(busy.attempts).toHaveLength(3);

    const key = run([new ProviderAuthError('bad key')]);
    await expect(key.result).rejects.toBeInstanceOf(ProviderAuthError);
    expect(key.calls()).toBe(1);

    const refused = run([new ProviderHttpError('bad shape', 400, null, '')]);
    await expect(refused.result).rejects.toThrow('bad shape');
    expect(refused.calls()).toBe(1);
  });

  it('sends nothing once the job is stopped', async () => {
    const stopped = new AbortController();
    stopped.abort();
    const r = run([{ png, costUsd: 0.05 }], stopped.signal);
    await expect(r.result).rejects.toThrow('aborted');
    expect(r.calls()).toBe(0);
    expect(r.attempts).toEqual([]);
  });
});

// ---- whole mock jobs ---------------------------------------------------------
function harness() {
  const root = mkdtempSync(join(tmpdir(), 'sparkade-p2-hero-image-'));
  cleanup.push(() => rmSync(root, { recursive: true, force: true }));
  const db = new Db(root);
  cleanup.push(() => db.close());
  const files = new GameFiles(root);
  const runner = new GenerationRunner(db, files, new ConfigStore(root), new SseHub());
  return { db, files, runner };
}
async function heroImageModels(h: ReturnType<typeof harness>, key: string) {
  const photo = await sharp({
    create: { width: 200, height: 240, channels: 3, background: '#7b4d34' },
  })
    .jpeg()
    .toBuffer();
  // A hero is only drawn from a body library; without one the game gets the
  // built-in mannequin and makes no hero image call.
  const library = mkdtempSync(join(tmpdir(), 'sparkade-p2-hero-image-lib-'));
  cleanup.push(() => rmSync(library, { recursive: true, force: true }));
  // The default hero method redraws a plain mannequin body.
  vi.stubEnv(
    'SPARKADE_BODY_LIBRARY',
    await writeSyntheticLibrary(library, [
      COURIER,
      { id: 'mannequin-01', name: 'Mannequin', keywords: ['mannequin'], outfit: '' },
    ]),
  );
  const { jobId, gameId } = h.runner.createJob({
    promptText: 'A gardener bounces through an overgrown greenhouse, stomping giant weeds.',
    sourceKind: 'typed',
    requestedArchetype: 'platformer2',
    creationBrief: { version: 1, archetype: 'platformer' },
    photo,
    idempotencyKey: key,
  });
  await vi.waitFor(
    () => expect(['done', 'failed', 'canceled']).toContain(h.db.getJob(jobId)?.status),
    { timeout: 120_000, interval: 25 },
  );
  expect((h.db.getJob(jobId) as JobRecord).status).toBe('done');
  const rows = h.db.usageForGame(gameId);
  // The portrait after a defeat is painted over a cut of the hero's sheet.
  const hero = rows.filter((row) => /^image:(hero-|portrait-defeat$)/.test(row.stage));
  const other = rows.filter((row) => row.stage.startsWith('image:') && !hero.includes(row));
  const models = (list: typeof rows) => [...new Set(list.map((row) => row.model))];
  return { hero: models(hero), other: models(other), heroCalls: hero.length };
}

describe('a platformer2 job and its hero image model (mock)', () => {
  it("names the default model on the hero's image edits and portrait, and on no other picture", async () => {
    const made = await heroImageModels(harness(), 'hero-image-on');
    expect(made.heroCalls).toBeGreaterThan(0);
    expect(made.hero).toEqual(['gemini-nano-banana-3']);
    expect(made.other).toEqual(['mock-image']);
  }, 180_000);

  it('names a Meta model on the hero’s image edits when one is chosen, in the painted style too', async () => {
    vi.stubEnv('SPARKADE_PLATFORMER2_HERO_IMAGE_MODEL', 'meta:muse-image-2.0');
    vi.stubEnv('SPARKADE_PLATFORMER2_HERO_STYLE', 'painted');
    const made = await heroImageModels(harness(), 'hero-image-meta');
    expect(made.heroCalls).toBeGreaterThan(0);
    expect(made.hero).toEqual(['muse-image-2.0']);
    expect(made.other).toEqual(['mock-image']);
  }, 180_000);

  it('leaves the hero on the server image model with "server"', async () => {
    vi.stubEnv('SPARKADE_PLATFORMER2_HERO_IMAGE_MODEL', 'server');
    const made = await heroImageModels(harness(), 'hero-image-off');
    expect(made.heroCalls).toBeGreaterThan(0);
    expect(made.hero).toEqual(['mock-image']);
  }, 180_000);
});

describe('the cost shown before a platformer2 game is made', () => {
  const estimate = (env: Record<string, string>) => {
    const root = mkdtempSync(join(tmpdir(), 'sparkade-p2-estimate-'));
    cleanup.push(() => rmSync(root, { recursive: true, force: true }));
    return platformer2GenerationEstimate(new ConfigStore(root).get(), true, false, env).usd!;
  };

  it('adds the hero model and the two music tracks only when their keys are set', () => {
    const plain = estimate({});
    // No key: the server's image model draws the hero and no track is made.
    expect(estimate({ SPARKADE_PLATFORMER2_HERO_IMAGE_MODEL: 'server' })).toBeCloseTo(plain, 10);
    const music = estimate({ FAL_KEY: 'k' });
    expect(music - plain).toBeCloseTo(2 * 0.0376, 10);
    expect(estimate({ FAL_KEY: 'k', SPARKADE_PLATFORMER2_MUSIC: 'composed' })).toBeCloseTo(
      plain,
      10,
    );
    // Six hero pictures by Nano Banana 3 in place of five by the server's model,
    // and the portrait after a defeat.
    const hero = estimate({ GEMINI_API_KEY: 'k' });
    expect(hero - plain).toBeCloseTo(7 * (0.0504 + 0.0125) - 6 * 0.01, 10);
    expect(
      estimate({ GEMINI_API_KEY: 'k', SPARKADE_PLATFORMER2_HERO_IMAGE_MODEL: 'server' }),
    ).toBeCloseTo(plain, 10);
    // In mock mode nothing is paid.
    expect(estimate({ GEMINI_API_KEY: 'k', FAL_KEY: 'k', SPARKADE_PROVIDER: 'mock' })).toBeCloseTo(
      plain,
      10,
    );
  });
});
