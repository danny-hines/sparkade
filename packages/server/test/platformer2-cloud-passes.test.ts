// platformer2 in cloud generation: the job runs as resumable passes
// (pipeline/durable-pass.ts), each on a fresh filesystem, with every paid call
// a step its host runs and saves. The hero's image edits by
// platformer2.heroImageModel and the recorded music clips are steps of their
// own kinds. Mock provider throughout: no network, nothing paid.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  PAINTED_PLATFORM_PART,
  PLATFORMER2_HERO_ROLES,
  PLATFORMER2_MUSIC_ROLES,
  PLATFORMER2_TERRAIN_ROLES,
} from '@sparkade/shared';
import type { SparkadeConfig } from '@sparkade/shared';
import {
  advancePipeline,
  collectFiles,
  type PassCheckpoint,
  type ProviderResult,
  type ProviderTask,
} from '../src/pipeline/durable-pass';
import { executeProviderTask, providerUsageEvent } from '../src/pipeline/durable-provider';
import { JobState } from '../src/pipeline/job-state';
import { resolvedPlatformer2Settings } from '../src/pipeline/platformer2-settings';
import { GenerationRunner } from '../src/pipeline/runner';
import { SseHub } from '../src/pipeline/sse';
import { generateFalMusic } from '../src/providers/fal-music';
import {
  GOOGLE_IMAGE_URL,
  META_IMAGE_EDIT_URL,
  editImageWith,
  parseImageEditModel,
} from '../src/providers/image-edit';
import {
  CHARACTER_SHEET_LABEL,
  sheetRepaintReferenceWords,
} from '../src/assets/character-pipelines/index';
import { PAINTED_STYLE } from '../src/assets/character-pipelines/prompts';
import {
  withProviderRequestPolicy,
  type ProviderRequestPolicy,
} from '../src/providers/request-policy';
import { defaultConfig } from '../src/storage/config';
import { GameFiles } from '../src/storage/files';
import { COURIER, writeSyntheticLibrary } from './helpers/synthetic-body-library';

const cleanup: Array<() => void> = [];
afterEach(() => {
  while (cleanup.length) cleanup.pop()!();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
const tempDir = (prefix: string) => {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};

/** Job state as Postgres JSONB returns it (keys shortest first, then bytewise). */
function jsonbRoundTrip<T>(value: T): T {
  return JSON.parse(JSON.stringify(value), (_key, item: unknown) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(
          Object.entries(item).sort(
            ([a], [b]) => a.length - b.length || Buffer.compare(Buffer.from(a), Buffer.from(b)),
          ),
        )
      : item,
  ) as T;
}

/** The config a host stores in a platformer2 job: its settings resolved once. */
async function hostConfig(settings: SparkadeConfig['platformer2'] = {}): Promise<SparkadeConfig> {
  // The default hero method redraws a plain mannequin body from the library.
  const library = await writeSyntheticLibrary(tempDir('sparkade-p2-cloud-lib-'), [
    COURIER,
    { id: 'mannequin-01', name: 'Mannequin', keywords: ['mannequin'], outfit: '' },
  ]);
  const base = defaultConfig();
  return {
    ...base,
    platformer2: resolvedPlatformer2Settings(
      { platformer2: { bodyLibrary: library, ...settings } },
      {},
    ),
  };
}

type Answer = (task: ProviderTask, gameId: string) => Promise<ProviderResult>;

/** A platformer2 job with a photo, run to its end as cloud passes. Every
 * pending step is answered once by `answer` (the mock provider by default). */
async function runAsCloudPasses(config: SparkadeConfig, answer?: Answer, withPhoto = true) {
  vi.stubEnv('SPARKADE_PROVIDER', 'mock');
  vi.stubEnv('SPARKADE_MOCK_FAST', '1');
  const photo = await sharp({
    create: { width: 200, height: 240, channels: 3, background: '#7b4d34' },
  })
    .jpeg()
    .toBuffer();
  const dir = tempDir('sparkade-p2-cloud-');
  const db = new JobState();
  db.state.config = config;
  new GenerationRunner(db, new GameFiles(dir), { get: () => config }, new SseHub()).createJob(
    {
      promptText: 'A gardener bounces through an overgrown greenhouse, stomping giant weeds.',
      sourceKind: 'typed',
      requestedArchetype: 'platformer2',
      creationBrief: { version: 1, archetype: 'platformer' },
      ...(withPhoto ? { photo } : {}),
      idempotencyKey: 'platformer2-cloud-test',
    },
    { defer: true },
  );
  let checkpoint: PassCheckpoint = { state: db.state, files: collectFiles(dir) };
  const responses: Record<string, ProviderResult> = {};
  const tasks: ProviderTask[] = [];
  const passMs: number[] = [];
  let passes = 0;
  for (; passes < 60; passes++) {
    const started = performance.now();
    const output = await advancePipeline(
      { ...JSON.parse(JSON.stringify(checkpoint)), state: jsonbRoundTrip(checkpoint.state) },
      async (id) => responses[id],
      config,
    );
    passMs.push(performance.now() - started);
    checkpoint = output;
    if (output.state.job?.status === 'failed')
      throw new Error(`job failed: ${JSON.stringify(output.state.job.error)}`);
    if (output.state.job?.status === 'done') break;
    expect(output.pending.length).toBeGreaterThan(0);
    for (const task of output.pending) {
      // A step that was answered is never asked for again.
      expect(responses[task.id]).toBeUndefined();
      tasks.push(task);
      responses[task.id] = await (
        answer
          ? answer(task, output.state.job!.gameId)
          : executeProviderTask(task, config, output.state.job!.gameId)
      ).catch((error: unknown): ProviderResult => ({
        kind: 'error',
        message: error instanceof Error ? error.message : String(error),
        status: 400,
      }));
      checkpoint.state.usage.push(
        providerUsageEvent(task, responses[task.id]!, checkpoint.state, 1),
      );
    }
  }
  const gameId = checkpoint.state.job!.gameId;
  const read = <T>(path: string): T =>
    JSON.parse(Buffer.from(checkpoint.files[`games/${gameId}/${path}`]!, 'base64').toString()) as T;
  return { checkpoint, tasks, passes, passMs, gameId, read };
}

const roleOf = (task: ProviderTask): string =>
  task.kind === 'text' ? task.stage : task.request.role;

describe('a platformer2 job as cloud passes (mock)', () => {
  it('finishes with the hero drawn by the hero image model and both recorded tracks, every step asked once', async () => {
    const config = await hostConfig({ textModel: 'muse-ember-1.1' });
    const run = await runAsCloudPasses(config);
    expect(run.checkpoint.state.job?.status).toBe('done');

    // The stored game is a platformer2 game with its hero and both tracks.
    expect(run.read<{ archetype: string }>('game.json').archetype).toBe('platformer2');
    const manifest = run.read<{ assets: { role: string; model?: string }[] }>(
      'assets/manifest.json',
    );
    const roles = manifest.assets.map((asset) => asset.role);
    for (const role of [...PLATFORMER2_HERO_ROLES, ...Object.values(PLATFORMER2_MUSIC_ROLES)])
      expect(roles).toContain(role);
    const meta = run.read<{ platformer2Hero?: { outcome: string } }>('meta.json');
    expect(meta.platformer2Hero?.outcome).toBe('generated');

    // The hero's edits were the host's steps, by the chosen model, and no
    // hero picture went to the host's own image model.
    const edits = run.tasks.filter((task) => task.kind === 'image-edit');
    expect(edits.length).toBeGreaterThanOrEqual(2);
    for (const task of edits) {
      expect(task.kind === 'image-edit' && task.request.model).toBe('google:gemini-nano-banana-3');
      expect(roleOf(task)).toMatch(/^hero-/);
    }
    expect(
      run.tasks.filter((task) => task.kind === 'image' && /^hero-/.test(task.request.role)),
    ).toEqual([]);
    // One clip a track.
    expect(
      run.tasks
        .filter((task) => task.kind === 'music')
        .map(roleOf)
        .sort(),
    ).toEqual(['boss', 'level']);
    // The text model setting names the model of the three stages it covers.
    for (const stage of ['levels', 'entities', 'music'] as const) {
      const asked = run.tasks.filter((task) => task.kind === 'text' && task.stage === stage);
      expect(asked.length).toBeGreaterThan(0);
      for (const task of asked) expect(task.kind === 'text' && task.model).toBe('muse-ember-1.1');
    }
    expect(run.checkpoint.state.pricing['muse-ember-1.1']).toBeDefined();

    // The ledger: one row for every step, none twice, each under the stage
    // name a local job writes.
    const usage = run.checkpoint.state.usage;
    const ids = usage.flatMap((row) => (row.requestId ? [row.requestId] : []));
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBe(run.tasks.length);
    expect(usage.filter((row) => !row.requestId && !row.failed)).toEqual([]);
    expect(
      usage
        .filter((row) => row.stage.startsWith('music-track:'))
        .map((r) => r.stage)
        .sort(),
    ).toEqual(['music-track:boss', 'music-track:level']);
    expect(
      usage.filter((row) => row.stage.startsWith('image:hero-')).map((row) => row.model),
    ).toEqual(edits.map(() => 'gemini-nano-banana-3'));

    // What a pass carries forward: the finished hero (so later passes do not
    // rebuild it), and none of the answered calls, which are the host's.
    const carried = Object.keys(run.checkpoint.files);
    expect(carried.filter((path) => path.includes('platformer2-candidates'))).toEqual([]);
    expect(carried.filter((path) => path.includes('/platformer2-hero/'))).toHaveLength(1);
    console.log(
      `platformer2 cloud job: ${run.passes + 1} passes, ${run.tasks.length} steps, slowest pass ${Math.round(Math.max(...run.passMs))} ms`,
    );
  }, 240_000);

  it('sends each pose board with the model sheet and the photo to a hero model that takes further pictures', async () => {
    // No style is set: the model's profile asks for a painted hero.
    const config = await hostConfig({ heroImageModel: 'meta:muse-image-2.0' });
    expect(config.platformer2?.heroStyle).toBe('painted');
    const run = await runAsCloudPasses(config);
    expect(run.checkpoint.state.job?.status).toBe('done');
    const edits = run.tasks.flatMap((task) => (task.kind === 'image-edit' ? [task.request] : []));
    expect(edits.length).toBeGreaterThanOrEqual(3);
    for (const request of edits) {
      expect(request.model).toBe('meta:muse-image-2.0');
      expect(request.prompt).toContain(PAINTED_STYLE);
      expect(request.prompt).not.toMatch(/pixel-art|SNES/);
    }
    // The model sheet is drawn from the photo alone; every board then goes
    // with that sheet and the photo, named at the end of its prompt.
    const sheet = edits.filter((request) => request.role === CHARACTER_SHEET_LABEL);
    expect(sheet).toHaveLength(1);
    expect(sheet[0]!.references).toBeUndefined();
    const boards = edits.filter((request) => request.role !== CHARACTER_SHEET_LABEL);
    for (const request of boards) {
      expect(request.references).toHaveLength(2);
      expect(request.prompt.endsWith(sheetRepaintReferenceWords(true))).toBe(true);
      const [sheetPicture, photo] = request.references!.map((p) => Buffer.from(p, 'base64'));
      expect((await sharp(sheetPicture!).metadata()).format).toBe('png');
      expect((await sharp(photo!).metadata()).format).toBe('jpeg');
    }
    // The ledger names the model, and the stored hero what it was asked.
    expect(
      run.checkpoint.state.usage
        .filter((row) => row.stage.startsWith('image:hero-'))
        .map((row) => row.model),
    ).toEqual(edits.map(() => 'muse-image-2.0'));
    const manifest = run.read<{ assets: { role: string; promptVersion?: string }[] }>(
      'assets/manifest.json',
    );
    const hero = manifest.assets.filter((asset) =>
      (PLATFORMER2_HERO_ROLES as readonly string[]).includes(asset.role),
    );
    expect(hero.length).toBeGreaterThan(0);
    for (const asset of hero)
      expect(asset.promptVersion).toBe('platformer2-hero-sheet-repaint-v2+painted+references');
  }, 240_000);

  it('draws the hero with the host image model and keeps the composed music when the two new steps fail', async () => {
    const config = await hostConfig();
    const run = await runAsCloudPasses(config, async (task, gameId) =>
      task.kind === 'image-edit' || task.kind === 'music'
        ? { kind: 'error', message: 'refused', status: 401 }
        : executeProviderTask(task, config, gameId),
    );
    expect(run.checkpoint.state.job?.status).toBe('done');
    const roles = run
      .read<{ assets: { role: string }[] }>('assets/manifest.json')
      .assets.map((asset) => asset.role);
    for (const role of PLATFORMER2_HERO_ROLES) expect(roles).toContain(role);
    for (const role of Object.values(PLATFORMER2_MUSIC_ROLES)) expect(roles).not.toContain(role);
    // One refused edit, then the host's own image model for every hero picture.
    expect(run.tasks.filter((task) => task.kind === 'image-edit')).toHaveLength(1);
    expect(
      run.tasks.filter((task) => task.kind === 'image' && /^hero-/.test(task.request.role)).length,
    ).toBeGreaterThanOrEqual(2);
  }, 240_000);

  it('shapes the ground and paints each horizontal level as one host step when levels are painted', async () => {
    const config = await hostConfig({ shapedGround: true, terrain: 'painted' });
    const run = await runAsCloudPasses(config);
    expect(run.checkpoint.state.job?.status).toBe('done');
    const game = run.read<{
      levels: { tiles: string[]; encounters?: { orientation: string; relief?: number[] } }[];
    }>('game.json');
    const horizontal = game.levels.flatMap((level, index) =>
      level.encounters?.orientation === 'horizontal' ? [index] : [],
    );
    expect(horizontal.length).toBeGreaterThan(0);
    for (const index of horizontal) expect(game.levels[index]!.encounters!.relief).toBeDefined();

    // One paint step a horizontal level, by the terrain model, asked once.
    const paints = run.tasks.filter(
      (task) => task.kind === 'image-edit' && /^platformer2-terrain-/.test(task.request.role),
    );
    // ...and one for the boss arena.
    expect(paints.map(roleOf).sort()).toEqual([
      'platformer2-terrain-boss',
      ...horizontal.map((index) => `platformer2-terrain-level-${index + 1}`),
    ]);
    for (const task of paints)
      expect(task.kind === 'image-edit' && task.request).toMatchObject({
        model: 'google:gemini-nano-banana-3',
        width: 2720,
        height: 1530,
        imageSize: '2K',
      });
    // Each painting is stored, the whole level at a whole number of pixels a tile.
    const manifest = run.read<{ assets: { role: string; width: number; height: number }[] }>(
      'assets/manifest.json',
    );
    for (const index of horizontal) {
      const entry = manifest.assets.find(
        (asset) => asset.role === PLATFORMER2_TERRAIN_ROLES[index],
      )!;
      const tiles = game.levels[index]!.tiles;
      // The whole level at a whole number of pixels a tile (three tiles
      // taller when the level's moving platform was painted with it).
      const tile = entry.width / tiles[0]!.length;
      expect(Number.isInteger(tile)).toBe(true);
      expect([tiles.length, tiles.length + PAINTED_PLATFORM_PART.rows]).toContain(
        entry.height / tile,
      );
    }
    // The ledger still has one row for every step, none twice.
    const usage = run.checkpoint.state.usage;
    const ids = usage.flatMap((row) => (row.requestId ? [row.requestId] : []));
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBe(run.tasks.length);
    expect(
      usage
        .filter((row) => row.stage.startsWith('image:platformer2-terrain-'))
        .map((row) => row.model),
    ).toEqual(paints.map(() => 'gemini-nano-banana-3'));
  }, 240_000);

  it('without a photo draws the hero from the key art, still as the host’s steps', async () => {
    const config = await hostConfig();
    const run = await runAsCloudPasses(config, undefined, false);
    expect(run.checkpoint.state.job?.status).toBe('done');
    expect(run.read<{ archetype: string }>('game.json').archetype).toBe('platformer2');
    const meta = run.read<{ platformer2Hero?: { outcome: string; headReference?: string } }>(
      'meta.json',
    );
    expect(meta.platformer2Hero?.outcome).toBe('generated');
    expect(run.tasks.filter((task) => task.kind === 'image-edit').length).toBeGreaterThanOrEqual(2);
    const ids = run.checkpoint.state.usage.flatMap((row) => (row.requestId ? [row.requestId] : []));
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBe(run.tasks.length);
  }, 240_000);
});

describe('the two new providers under a host spend policy', () => {
  const png = sharp({ create: { width: 8, height: 8, channels: 3, background: '#336699' } })
    .png()
    .toBuffer();
  const json = (body: unknown) =>
    new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
  /** A policy that records what it is asked and how each request ends. */
  const recording = (refuse = false) => {
    const seen: { url: string; body: unknown; ended: string[]; answer?: unknown }[] = [];
    const policy: ProviderRequestPolicy = async (url, body) => {
      const entry = { url, body: JSON.parse(String(body)) as unknown, ended: [] as string[] };
      seen.push(entry);
      if (refuse) throw new Error('over the limit');
      return Object.assign(
        async (answer: unknown) => {
          Object.assign(entry, { answer });
          entry.ended.push('settled');
        },
        {
          cancel: async () => void entry.ended.push('cancelled'),
          finish: async () => void entry.ended.push('finished'),
        },
      );
    };
    return { seen, policy };
  };

  it('asks the policy before a hero image edit is sent, and tells it the answer', async () => {
    const picture = (await png).toString('base64');
    const fetchImpl = vi.fn(async () =>
      json({
        steps: [{ type: 'model_output', content: [{ type: 'image', data: picture }] }],
        usage: { total_input_tokens: 10, output_tokens_by_modality: [] },
      }),
    ) as unknown as typeof fetch;
    const model = parseImageEditModel('google:gemini-nano-banana-3');
    const request = { prompt: 'p', image: await png, width: 8, height: 8 };
    const env = { GEMINI_API_KEY: 'test-key' };
    const { seen, policy } = recording();
    await withProviderRequestPolicy(policy, () =>
      editImageWith(model, request, { fetchImpl, env }),
    );
    expect(seen).toHaveLength(1);
    expect(seen[0]!.url).toBe(GOOGLE_IMAGE_URL);
    expect((seen[0]!.body as { model: string }).model).toBe('gemini-nano-banana-3');
    expect(seen[0]!.ended).toEqual(['settled', 'finished']);
    expect(seen[0]!.answer).toHaveProperty('usage');

    // A refusal: nothing is sent.
    const refused = recording(true);
    const never = vi.fn() as unknown as typeof fetch;
    await expect(
      withProviderRequestPolicy(refused.policy, () =>
        editImageWith(model, request, { fetchImpl: never, env }),
      ),
    ).rejects.toThrow('over the limit');
    expect(never).not.toHaveBeenCalled();
  });

  it('asks the policy before a hero image edit by a Meta model is sent', async () => {
    const picture = (await png).toString('base64');
    const seen: { url: string; model: unknown; images: number; ended: string[] }[] = [];
    const policy: ProviderRequestPolicy = async (url, body) => {
      const form = body as FormData;
      const entry = {
        url,
        model: form.get('model'),
        images: form.getAll('image').length,
        ended: [] as string[],
      };
      seen.push(entry);
      return Object.assign(async () => void entry.ended.push('settled'), {
        cancel: async () => void entry.ended.push('cancelled'),
        finish: async () => void entry.ended.push('finished'),
      });
    };
    const board = await png;
    vi.stubGlobal('fetch', async () => json({ data: [{ b64_json: picture }] }));
    try {
      await withProviderRequestPolicy(policy, () =>
        editImageWith(
          parseImageEditModel('meta:muse-image-2.0'),
          { prompt: 'p', image: board, width: 8, height: 8, references: [board] },
          { env: { META_API_KEY: 'test-key' } },
        ),
      );
    } finally {
      vi.unstubAllGlobals();
    }
    expect(seen).toEqual([
      {
        url: META_IMAGE_EDIT_URL,
        model: 'muse-image-2.0',
        images: 2,
        ended: ['settled', 'finished'],
      },
    ]);
  });

  it('asks the policy before a music clip is sent, and not for the file it then fetches', async () => {
    const fetchImpl = vi.fn(async (url: string | URL | Request) =>
      String(url).startsWith('https://fal.run/')
        ? json({ audio: { url: 'https://files.example/clip.wav' } })
        : new Response(new Uint8Array([1, 2, 3])),
    ) as unknown as typeof fetch;
    const env = { FAL_KEY: 'test-key' };
    const { seen, policy } = recording();
    const clip = await withProviderRequestPolicy(policy, () =>
      generateFalMusic({ prompt: 'a tune', seconds: 40, fetchImpl, env }),
    );
    expect([...clip]).toEqual([1, 2, 3]);
    expect(seen.map((entry) => entry.url)).toEqual([
      'https://fal.run/fal-ai/stable-audio-3/medium/text-to-audio',
    ]);
    expect(seen[0]!.ended).toEqual(['settled', 'finished']);

    const refused = recording(true);
    const never = vi.fn() as unknown as typeof fetch;
    await expect(
      withProviderRequestPolicy(refused.policy, () =>
        generateFalMusic({ prompt: 'a tune', seconds: 40, fetchImpl: never, env }),
      ),
    ).rejects.toThrow('over the limit');
    expect(never).not.toHaveBeenCalled();
  });
});
