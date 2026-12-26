// The platformer2 generation switch: off by default, one function reads it,
// local generation only, and nothing outside the switch ever offers platformer2.
import { playableArchetypeIds } from '@sparkade/archetypes';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import multipart from '@fastify/multipart';
import Fastify from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ARCHETYPE_IDS, designArchetypeFor, type SparkadeConfig } from '@sparkade/shared';
import { signGenerationToken, type GenerationPrincipal } from '@sparkade/generation/service-auth';
import { registerRoutes } from '../src/api/routes';
import { CHARACTER_PIPELINE_IDS } from '../src/assets/character-pipelines/index';
import { createGenerationService } from '../src/generation-service/service';
import { validateCloudInput } from '../src/pipeline/cloud-input';
import {
  DEFAULT_HEAD_PIPELINE,
  assertPlatformer2Settings,
  platformer2BodyLibrary,
  platformer2GenerationEnabled,
  platformer2HeadPipeline,
  platformer2ReplacesPlatformer,
  wantsLibraryHero,
} from '../src/pipeline/platformer2-settings';
import { madeAsV2 } from '../src/pipeline/v2-archetypes';
import { platformer2GenerationEstimate } from '../src/pipeline/generation-estimate';
import { GenerationRunner } from '../src/pipeline/runner';
import { SseHub } from '../src/pipeline/sse';
import { ConfigStore, defaultConfig } from '../src/storage/config';
import { Db } from '../src/storage/db';
import { GameFiles } from '../src/storage/files';

const cleanup: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  while (cleanup.length) await cleanup.pop()?.();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function directory(): string {
  const dir = mkdtempSync(join(tmpdir(), 'sparkade-platformer2-switch-'));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const withSwitch = (platformer2?: SparkadeConfig['platformer2']) => ({ platformer2 });
const noEnv = {};

describe('platformer2 settings', () => {
  it('generation is off by default and on only for a real true', () => {
    expect(platformer2GenerationEnabled(defaultConfig(), noEnv)).toBe(false);
    expect(platformer2GenerationEnabled(withSwitch(), noEnv)).toBe(false);
    expect(platformer2GenerationEnabled(withSwitch({}), noEnv)).toBe(false);
    expect(platformer2GenerationEnabled(withSwitch({ generation: false }), noEnv)).toBe(false);
    expect(platformer2GenerationEnabled(withSwitch({ generation: true }), noEnv)).toBe(true);
  });

  it('generation: a non-empty environment value overrides the config', () => {
    const on = withSwitch({ generation: true });
    const off = withSwitch({ generation: false });
    for (const v of ['1', 'true', 'TRUE', ' 1 '])
      expect(platformer2GenerationEnabled(off, { SPARKADE_PLATFORMER2_GENERATION: v })).toBe(true);
    for (const v of ['0', 'false', 'False'])
      expect(platformer2GenerationEnabled(on, { SPARKADE_PLATFORMER2_GENERATION: v })).toBe(false);
    expect(platformer2GenerationEnabled(on, { SPARKADE_PLATFORMER2_GENERATION: '' })).toBe(true);
    expect(platformer2GenerationEnabled(off, { SPARKADE_PLATFORMER2_GENERATION: '' })).toBe(false);
  });

  it('generation rejects bad values', () => {
    expect(() =>
      platformer2GenerationEnabled(withSwitch({ generation: 'yes' as never }), noEnv),
    ).toThrow(/platformer2\.generation must be true or false/);
    expect(() =>
      platformer2GenerationEnabled(withSwitch({ generation: 1 as never }), noEnv),
    ).toThrow(/platformer2\.generation/);
    expect(() =>
      platformer2GenerationEnabled(withSwitch(), { SPARKADE_PLATFORMER2_GENERATION: 'on' }),
    ).toThrow(/SPARKADE_PLATFORMER2_GENERATION must be/);
  });

  it('head pipeline defaults to sheet-repaint and is validated against the registry', () => {
    expect(DEFAULT_HEAD_PIPELINE).toBe('sheet-repaint');
    expect(platformer2HeadPipeline(defaultConfig(), noEnv)).toBe('sheet-repaint');
    expect(platformer2HeadPipeline(withSwitch({ headPipeline: 'head-edit' }), noEnv)).toBe(
      'head-edit',
    );
    for (const id of CHARACTER_PIPELINE_IDS)
      expect(platformer2HeadPipeline(withSwitch({ headPipeline: id }), noEnv)).toBe(id);
    const other = CHARACTER_PIPELINE_IDS.find((id) => id !== 'head-edit');
    if (other)
      expect(
        platformer2HeadPipeline(withSwitch({ headPipeline: 'head-edit' }), {
          SPARKADE_PLATFORMER2_HEAD_PIPELINE: other,
        }),
      ).toBe(other);
    expect(() => platformer2HeadPipeline(withSwitch({ headPipeline: 'face-swap' }), noEnv)).toThrow(
      /platformer2\.headPipeline must be one of .*head-edit/,
    );
    expect(() => platformer2HeadPipeline(withSwitch({ headPipeline: 7 as never }), noEnv)).toThrow(
      /headPipeline/,
    );
    expect(() =>
      platformer2HeadPipeline(withSwitch(), { SPARKADE_PLATFORMER2_HEAD_PIPELINE: 'nope' }),
    ).toThrow(/SPARKADE_PLATFORMER2_HEAD_PIPELINE must be one of/);
  });

  it('body library: environment, else config, else none', () => {
    expect(platformer2BodyLibrary(defaultConfig(), noEnv)).toBeNull();
    expect(platformer2BodyLibrary(withSwitch({ bodyLibrary: null }), noEnv)).toBeNull();
    expect(platformer2BodyLibrary(withSwitch({ bodyLibrary: '  ' }), noEnv)).toBeNull();
    expect(platformer2BodyLibrary(withSwitch({ bodyLibrary: '/srv/bodies' }), noEnv)).toBe(
      resolve('/srv/bodies'),
    );
    expect(
      platformer2BodyLibrary(withSwitch({ bodyLibrary: '/srv/bodies' }), {
        SPARKADE_BODY_LIBRARY: '/env/bodies',
      }),
    ).toBe(resolve('/env/bodies'));
    expect(platformer2BodyLibrary(withSwitch(), { SPARKADE_BODY_LIBRARY: '' })).toBeNull();
    expect(() => platformer2BodyLibrary(withSwitch({ bodyLibrary: 3 as never }), noEnv)).toThrow(
      /platformer2\.bodyLibrary must be a folder path/,
    );
  });

  it('replacing the platformer is off by default and needs generation on too', () => {
    expect(platformer2ReplacesPlatformer(defaultConfig(), noEnv)).toBe(false);
    expect(platformer2ReplacesPlatformer(withSwitch({ generation: true }), noEnv)).toBe(false);
    expect(platformer2ReplacesPlatformer(withSwitch({ replacePlatformer: true }), noEnv)).toBe(
      false,
    );
    const both = withSwitch({ generation: true, replacePlatformer: true });
    expect(platformer2ReplacesPlatformer(both, noEnv)).toBe(true);
    // The environment wins over the config, for either setting.
    expect(
      platformer2ReplacesPlatformer(both, { SPARKADE_PLATFORMER2_REPLACE_PLATFORMER: '0' }),
    ).toBe(false);
    expect(platformer2ReplacesPlatformer(both, { SPARKADE_PLATFORMER2_GENERATION: '0' })).toBe(
      false,
    );
    expect(
      platformer2ReplacesPlatformer(defaultConfig(), {
        SPARKADE_PLATFORMER2_GENERATION: '1',
        SPARKADE_PLATFORMER2_REPLACE_PLATFORMER: 'true',
      }),
    ).toBe(true);
    expect(() =>
      platformer2ReplacesPlatformer(withSwitch({ replacePlatformer: 'yes' as never }), noEnv),
    ).toThrow(/platformer2\.replacePlatformer must be true or false/);
    expect(() =>
      platformer2ReplacesPlatformer(both, { SPARKADE_PLATFORMER2_REPLACE_PLATFORMER: 'maybe' }),
    ).toThrow(/SPARKADE_PLATFORMER2_REPLACE_PLATFORMER must be 1, 0, true or false/);
  });

  it('startup validation reads all four settings', () => {
    expect(() =>
      assertPlatformer2Settings(withSwitch({ replacePlatformer: 'x' as never }), noEnv),
    ).toThrow();
    expect(() => assertPlatformer2Settings(defaultConfig(), noEnv)).not.toThrow();
    expect(() => assertPlatformer2Settings(withSwitch({ headPipeline: 'bogus' }), noEnv)).toThrow();
    expect(() =>
      assertPlatformer2Settings(withSwitch({ generation: 'x' as never }), noEnv),
    ).toThrow();
  });

  it('the config file round-trips the section and the defaults never mention it', () => {
    const dir = directory();
    expect(JSON.stringify(new ConfigStore(dir).get())).not.toContain('platformer2');
    const dir2 = directory();
    writeFileSync(
      join(dir2, 'config.json'),
      JSON.stringify({ platformer2: { generation: true, headPipeline: 'head-edit' } }),
    );
    const store = new ConfigStore(dir2);
    expect(platformer2GenerationEnabled(store.get(), noEnv)).toBe(true);
    expect(platformer2HeadPipeline(store.get(), noEnv)).toBe('head-edit');
  });

  it('requestable ids and the design archetype', () => {
    const on = withSwitch({ generation: true });
    for (const id of ARCHETYPE_IDS) {
      expect(madeAsV2(id, defaultConfig, noEnv)).toBeNull();
      expect(designArchetypeFor(id)).toBe(id);
    }
    expect(madeAsV2('platformer2', defaultConfig, noEnv)).toBeNull();
    expect(madeAsV2('platformer2', () => on, noEnv)).toBe('platformer2');
    expect(madeAsV2('platformer', () => on, noEnv)).toBeNull();
    expect(
      madeAsV2(
        'platformer',
        () => withSwitch({ generation: true, replacePlatformer: true }),
        noEnv,
      ),
    ).toBe('platformer2');
    expect(madeAsV2('kart-racer', () => on, noEnv)).toBeNull();
    expect(designArchetypeFor('platformer2')).toBe('platformer');
    expect(designArchetypeFor(undefined)).toBeUndefined();
    expect(wantsLibraryHero({ requestedArchetype: 'platformer2' })).toBe(true);
    expect(wantsLibraryHero({ requestedArchetype: 'platformer' })).toBe(false);
    expect(wantsLibraryHero({})).toBe(false);
  });

  it('ARCHETYPE_IDS stays the six public archetypes', () => {
    expect([...ARCHETYPE_IDS]).toEqual([
      'platformer',
      'shooter',
      'adventure',
      'hshooter',
      'fighter',
      'racing',
    ]);
    expect(ARCHETYPE_IDS as readonly string[]).not.toContain('platformer2');
  });
});

async function apiHarness(options: {
  platformer2?: SparkadeConfig['platformer2'];
  cloud?: boolean;
}) {
  const dir = directory();
  if (options.platformer2)
    writeFileSync(join(dir, 'config.json'), JSON.stringify({ platformer2: options.platformer2 }));
  const configStore = new ConfigStore(dir);
  const db = new Db(dir);
  cleanup.push(() => db.close());
  const runner = new GenerationRunner(db, new GameFiles(dir), configStore, new SseHub());
  const cloudCalls: unknown[] = [];
  const cloudPaths: string[] = [];
  const app = Fastify();
  await app.register(multipart);
  registerRoutes(app, {
    db,
    files: new GameFiles(dir),
    configStore,
    runner: {
      // A real job row, but never executed here.
      createJob: (input: Parameters<GenerationRunner['createJob']>[0]) =>
        runner.createJob(input, { defer: true }),
      isBusy: () => false,
    } as never,
    hub: new SseHub(),
    ...(options.cloud
      ? {
          cloudGeneration: {
            createJob: async (input: unknown) => {
              cloudCalls.push(input);
              return { jobId: 'j-cloud', gameId: 'g-cloud' };
            },
            request: async (path: string) => {
              cloudPaths.push(path);
              // An in-progress asset is whatever bytes the cloud holds for it.
              return new Response(
                path.includes('/assets/') ? 'asset bytes' : JSON.stringify({ cloud: true }),
              );
            },
            owns: (jobId: string) => jobId === 'j-cloud',
          } as never,
        }
      : {}),
    version: 'test',
    instanceId: 'test-instance',
    port: 0,
  });
  cleanup.push(() => void app.close());
  const create = (requestedArchetype: string, key = `ik-${requestedArchetype}`) =>
    app.inject({
      method: 'POST',
      url: '/api/games',
      payload: {
        promptText: 'A ninja courier races across moonlit rooftops.',
        sourceKind: 'typed',
        requestedArchetype,
        idempotencyKey: key,
      },
    });
  return { app, db, cloudCalls, cloudPaths, create };
}

describe('POST /api/games with platformer2', () => {
  it('switch off (default): the same 400 as an unknown id and no job row', async () => {
    const { db, create } = await apiHarness({});
    const p2 = await create('platformer2');
    const unknown = await create('kart-racer');
    expect(p2.statusCode).toBe(400);
    expect(p2.json()).toEqual({ error: 'requestedArchetype is invalid' });
    expect(p2.body).toBe(unknown.body);
    expect(db.listJobs()).toEqual([]);
    expect(db.listGames()).toEqual([]);
  });

  it('switch off by environment wins over config on', async () => {
    vi.stubEnv('SPARKADE_PLATFORMER2_GENERATION', '0');
    const { db, create } = await apiHarness({ platformer2: { generation: true } });
    expect((await create('platformer2')).statusCode).toBe(400);
    expect(db.listJobs()).toEqual([]);
  });

  it('switch on: accepted, the job carries platformer2, the brief and game row say platformer', async () => {
    const { db, create } = await apiHarness({ platformer2: { generation: true } });
    const response = await create('platformer2');
    expect(response.statusCode).toBe(202);
    const { jobId, gameId } = response.json();
    const job = db.getJob(jobId)!;
    expect(job.requestedArchetype).toBe('platformer2');
    expect(job.creationBrief).toMatchObject({ version: 1, archetype: 'platformer' });
    expect(wantsLibraryHero(job)).toBe(true);
    expect(db.getGame(gameId)?.archetype).toBe('platformer');
    // Retries read the job row, so the request survives them.
    db.updateJob(jobId, { status: 'failed', attempt: 2 });
    expect(db.getJob(jobId)?.requestedArchetype).toBe('platformer2');
  });

  it('switch on by environment alone', async () => {
    vi.stubEnv('SPARKADE_PLATFORMER2_GENERATION', '1');
    const { create } = await apiHarness({});
    expect((await create('platformer2')).statusCode).toBe(202);
  });

  it('switch on: today’s archetypes and unknown ids behave as before', async () => {
    const { db, create } = await apiHarness({ platformer2: { generation: true } });
    const platformer = await create('platformer');
    expect(platformer.statusCode).toBe(202);
    const job = db.getJob(platformer.json().jobId)!;
    expect(job.requestedArchetype).toBe('platformer');
    expect(wantsLibraryHero(job)).toBe(false);
    expect((await create('kart-racer')).json()).toEqual({ error: 'requestedArchetype is invalid' });
  });

  it('cloud mode: refused with a clear 400 even with the switch on; off is the usual 400', async () => {
    const on = await apiHarness({ platformer2: { generation: true }, cloud: true });
    const refused = await on.create('platformer2');
    expect(refused.statusCode).toBe(400);
    expect(refused.json().error).toMatch(/platformer2 is only available with local generation/);
    expect(on.cloudCalls).toEqual([]);
    expect(on.db.listJobs()).toEqual([]);
    expect((await on.create('fighter')).statusCode).toBe(202);
    expect(on.cloudCalls).toHaveLength(1);

    const off = await apiHarness({ cloud: true });
    const offRefused = await off.create('platformer2');
    expect(offRefused.statusCode).toBe(400);
    expect(offRefused.json()).toEqual({ error: 'requestedArchetype is invalid' });
    expect(off.cloudCalls).toEqual([]);
  });
});

describe('POST /api/games with platformer2 replacing the platformer', () => {
  const both = { generation: true, replacePlatformer: true };

  it('both settings on: a Platformer request is made as platformer2; the brief and game row say platformer', async () => {
    const { db, create } = await apiHarness({ platformer2: both });
    const response = await create('platformer');
    expect(response.statusCode).toBe(202);
    const { jobId, gameId } = response.json();
    const job = db.getJob(jobId)!;
    expect(job.requestedArchetype).toBe('platformer2');
    expect(job.creationBrief).toMatchObject({ version: 1, archetype: 'platformer' });
    expect(wantsLibraryHero(job)).toBe(true);
    expect(db.getGame(gameId)?.archetype).toBe('platformer');
  });

  it('both settings on: every other game type, and unknown ids, are as before', async () => {
    const { db, create } = await apiHarness({ platformer2: both });
    for (const id of ARCHETYPE_IDS.filter((a) => a !== 'platformer')) {
      const response = await create(id);
      expect(response.statusCode, id).toBe(202);
      expect(db.getJob(response.json().jobId)?.requestedArchetype, id).toBe(id);
    }
    expect((await create('kart-racer')).json()).toEqual({ error: 'requestedArchetype is invalid' });
  });

  it('without generation on, the replace setting changes nothing', async () => {
    const { db, create } = await apiHarness({ platformer2: { replacePlatformer: true } });
    const job = db.getJob((await create('platformer')).json().jobId)!;
    expect(job.requestedArchetype).toBe('platformer');
    expect(wantsLibraryHero(job)).toBe(false);
    expect((await create('platformer2')).statusCode).toBe(400);
  });

  it('switched off by environment over a config that has it on', async () => {
    vi.stubEnv('SPARKADE_PLATFORMER2_REPLACE_PLATFORMER', '0');
    const { db, create } = await apiHarness({ platformer2: both });
    expect(db.getJob((await create('platformer')).json().jobId)?.requestedArchetype).toBe(
      'platformer',
    );
  });

  it('cloud mode: a Platformer request goes to the cloud unchanged', async () => {
    const { db, create, cloudCalls } = await apiHarness({ platformer2: both, cloud: true });
    expect((await create('platformer')).statusCode).toBe(202);
    expect(cloudCalls).toHaveLength(1);
    expect(cloudCalls[0]).toMatchObject({ requestedArchetype: 'platformer' });
    expect(db.listJobs()).toEqual([]);
  });
});

describe('GET /api/generation/estimate with platformer2', () => {
  const estimate = async (app: Awaited<ReturnType<typeof apiHarness>>['app'], query: string) =>
    (await app.inject({ method: 'GET', url: `/api/generation/estimate?${query}` })).body;

  const unknownIdOrPlatformer2 = async (app: Awaited<ReturnType<typeof apiHarness>>['app']) => {
    for (const photo of ['0', '1']) {
      const p2 = await estimate(app, `archetype=platformer2&photo=${photo}`);
      expect(p2).toBe(await estimate(app, `archetype=nonsense&photo=${photo}`));
      expect(p2).toBe(await estimate(app, `archetype=kart-racer&photo=${photo}`));
      expect(p2).toBe(await estimate(app, `photo=${photo}`));
      expect(p2).not.toContain('platformer2');
    }
  };

  it('switch off: platformer2 is refused exactly like an unknown id', async () => {
    const { app } = await apiHarness({});
    await unknownIdOrPlatformer2(app);
  });

  // The public estimate never accepts platformer2, whatever the setting (the
  // job's own estimate function stays for its tests and cost accounting).
  it('switch on: platformer2 is still refused exactly like an unknown id', async () => {
    const { app } = await apiHarness({ platformer2: { generation: true } });
    await unknownIdOrPlatformer2(app);
  });

  it('switch on: an existing id (platformer) gets the same estimate as with it off', async () => {
    const on = await apiHarness({ platformer2: { generation: true } });
    const off = await apiHarness({});
    for (const photo of ['0', '1']) {
      const platformer = await estimate(on.app, `archetype=platformer&photo=${photo}`);
      expect(platformer).toBe(await estimate(off.app, `archetype=platformer&photo=${photo}`));
      expect(platformer).not.toBe(await estimate(on.app, `archetype=nonsense&photo=${photo}`));
    }
  });
});

describe('GET /api/generation/estimate with platformer2 replacing the platformer', () => {
  const body = async (app: Awaited<ReturnType<typeof apiHarness>>['app'], query: string) =>
    (await app.inject({ method: 'GET', url: `/api/generation/estimate?${query}` })).json();

  it('prices a Platformer request as the platformer2 job it becomes; other ids are as before', async () => {
    const on = await apiHarness({ platformer2: { generation: true, replacePlatformer: true } });
    const off = await apiHarness({});
    for (const photo of [false, true]) {
      const q = `photo=${photo ? '1' : '0'}`;
      const config = new ConfigStore(directory()).get();
      expect(await body(on.app, `archetype=platformer&${q}`)).toEqual(
        platformer2GenerationEstimate(config, photo, false),
      );
      for (const id of ['fighter', 'racing', 'platformer2', 'nonsense'])
        expect(await body(on.app, `archetype=${id}&${q}`), id).toEqual(
          await body(off.app, `archetype=${id}&${q}`),
        );
    }
  });
});

describe('GET /api/jobs/:id/assets/:name on a cabinet in cloud generation mode', () => {
  it('serves a cloud job’s in-progress file as the kind it is, not always as a picture', async () => {
    const { app, db, cloudPaths } = await apiHarness({ cloud: true });
    // A job the cloud owns, mirrored here while it is still being made.
    db.insertJob(
      {
        id: 'j-cloud',
        gameId: 'g-cloud',
        status: 'running',
        stage: 'building-assets',
        detail: '',
        promptText: 'A ninja courier',
        sourceKind: 'typed',
        seed: 1,
        idempotencyKey: 'cloud-assets',
        hasPhoto: false,
        createdAt: new Date().toISOString(),
        costSoFarUsd: 0,
        attempt: 1,
      },
      {},
      { model: 'muse-image-1.0', perImageUsd: 0.01 },
    );
    for (const [name, type] of [
      ['key-art.png', 'image/png'],
      ['platformer2-music-level.wav', 'audio/wav'],
      ['platformer2-hero.json', 'application/json'],
    ] as const) {
      const response = await app.inject({ method: 'GET', url: `/api/jobs/j-cloud/assets/${name}` });
      expect(response.statusCode, name).toBe(200);
      expect(response.headers['content-type'], name).toContain(type);
      expect(response.body).toBe('asset bytes');
      expect(cloudPaths.at(-1)).toBe(`/v1/jobs/j-cloud/assets/${name}`);
    }
  });
});

describe('GET /api/generation/estimate on a cabinet in cloud generation mode', () => {
  it('asks the cloud, naming the game types this cabinet can play', async () => {
    const { app, cloudPaths } = await apiHarness({ cloud: true });
    const response = await app.inject({
      method: 'GET',
      url: '/api/generation/estimate?archetype=platformer&photo=1',
    });
    expect(response.json()).toEqual({ cloud: true });
    expect(cloudPaths).toHaveLength(1);
    const sent = new URL(cloudPaths[0]!, 'https://sparkade.dev');
    expect(sent.pathname).toBe('/v1/estimate');
    expect(sent.searchParams.get('archetype')).toBe('platformer');
    expect(sent.searchParams.get('photo')).toBe('1');
    // The same list a job carries: what this build's engine can run.
    expect(sent.searchParams.get('playable')?.split(',')).toEqual([...playableArchetypeIds]);
    expect(sent.searchParams.get('playable')).toContain('platformer2');
  });
});

const principal: GenerationPrincipal = {
  owner: 'kiosk:alice',
  kioskId: 'alice',
  name: 'Alice',
  defaultFeedVisibility: 'unlisted',
};
const secret = 'unit-test-generation-secret-32-characters';

describe('cloud generation refuses platformer2', () => {
  const input = {
    promptText: 'A ninja courier races across moonlit rooftops.',
    sourceKind: 'typed',
    idempotencyKey: 'p2-cloud',
    requestedArchetype: 'platformer2',
  };

  it('validateCloudInput refuses it with or without the switch', () => {
    expect(() => validateCloudInput(input)).toThrow('Invalid creation inputs');
    vi.stubEnv('SPARKADE_PLATFORMER2_GENERATION', '1');
    expect(() => validateCloudInput(input)).toThrow('Invalid creation inputs');
    expect(() =>
      validateCloudInput({
        ...input,
        requestedArchetype: 'platformer',
        creationBrief: { version: 1, archetype: 'platformer2' },
      }),
    ).toThrow('Invalid creation brief');
  });

  it('the cloud service refuses the job and prices it as an unknown id, switch on', async () => {
    vi.stubEnv('SPARKADE_PLATFORMER2_GENERATION', '1');
    const dir = directory();
    writeFileSync(join(dir, 'config.json'), JSON.stringify({ platformer2: { generation: true } }));
    const service = await createGenerationService({
      dir,
      secret,
      portalOrigin: 'https://portal.example',
      publish: false,
    });
    cleanup.push(async () => {
      await service.app.close();
    });
    const headers = {
      authorization: `Bearer ${signGenerationToken(principal, 'generation', secret)}`,
    };
    const job = await service.app.inject({
      method: 'POST',
      url: '/v1/jobs',
      headers,
      payload: input,
    });
    expect(job.statusCode).toBe(400);
    expect(service.db.listJobs()).toEqual([]);
    const p2 = await service.app.inject({
      method: 'GET',
      url: '/v1/estimate?archetype=platformer2&photo=1',
      headers,
    });
    const none = await service.app.inject({
      method: 'GET',
      url: '/v1/estimate?photo=1',
      headers,
    });
    expect(p2.body).toBe(none.body);
  });
});

describe('a platformer2 job in mock mode', () => {
  // Deliberately changed by the pipeline builder: the job is still designed as
  // a platformer, but is now stored as platformer2 with a library-body hero
  // (here no library: the built-in plain mannequin).
  it('is designed as a platformer (the design step never sees platformer2) and stored as platformer2', async () => {
    vi.stubEnv('SPARKADE_PROVIDER', 'mock');
    vi.stubEnv('SPARKADE_MOCK_FAST', '1');
    vi.stubEnv('SPARKADE_BODY_LIBRARY', '');
    const dir = directory();
    const config = defaultConfig();
    const db = new Db(dir);
    cleanup.push(() => db.close());
    const files = new GameFiles(dir);
    const designOptions: { extraNote?: string; creationBrief?: unknown }[] = [];
    const proto = GenerationRunner.prototype as unknown as {
      designPass: (...args: unknown[]) => Promise<unknown>;
    };
    const designPass = proto.designPass;
    vi.spyOn(proto, 'designPass').mockImplementation(function (this: unknown, ...args) {
      designOptions.push(args[1] as (typeof designOptions)[number]);
      return designPass.apply(this, args);
    });
    const runner = new GenerationRunner(db, files, { get: () => config }, new SseHub());
    const { jobId, gameId } = runner.createJob({
      promptText: 'A ninja courier races across moonlit rooftops.',
      sourceKind: 'typed',
      requestedArchetype: 'platformer2',
      creationBrief: { version: 1, archetype: 'platformer' },
      idempotencyKey: 'p2-mock',
    });
    await vi.waitFor(() => expect(['done', 'failed']).toContain(db.getJob(jobId)?.status), {
      timeout: 120_000,
      interval: 100,
    });
    expect(db.getJob(jobId)?.error).toBeUndefined();
    expect(db.getJob(jobId)?.status).toBe('done');
    expect(db.getJob(jobId)?.requestedArchetype).toBe('platformer2');
    expect(files.readSpec(gameId)?.archetype).toBe('platformer2');
    expect(files.readMeta(gameId)?.archetype).toBe('platformer2');
    expect(files.readMeta(gameId)?.requestedArchetype).toBe('platformer2');
    expect(files.readMeta(gameId)?.platformer2Hero?.outcome).toBe('builtin-plain');
    expect(designOptions.length).toBeGreaterThan(0);
    expect(JSON.stringify(designOptions)).not.toContain('platformer2');
    expect(designOptions[0]?.extraNote).toContain('REQUIRED ARCHETYPE: platformer.');
  }, 150_000);
});
