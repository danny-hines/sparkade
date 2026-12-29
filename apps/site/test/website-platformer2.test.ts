// A website Platformer game made as a platformer2 game: the switch, the
// settings a job is admitted with, the mannequin body this deployment ships,
// and what the spend limits make of the two providers besides Meta. Mock
// provider throughout: no network, nothing paid, no database.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PLATFORMER2_HERO_ROLES, PLATFORMER2_MUSIC_ROLES } from '@sparkade/shared';
import { packagedBodyLibrary } from '@sparkade/generation';
import {
  advancePipeline,
  type PassCheckpoint,
  type ProviderResult,
  type ProviderTask,
} from '@sparkade/server/pipeline/durable-pass';
import {
  executeProviderTask,
  providerUsageEvent,
} from '@sparkade/server/pipeline/durable-provider';
import { generateFalMusic } from '@sparkade/server/providers/fal-music';
import { editImageWith, parseImageEditModel } from '@sparkade/server/providers/image-edit';
import {
  withProviderRequestPolicy,
  type ProviderRequestPolicy,
} from '@sparkade/server/providers/request-policy';
import { defaultConfig } from '@sparkade/server/storage/config';
import { GOOGLE_IMAGE_RESERVE_FACTOR, requestAllowance } from '../lib/meta-request-cost';
import { newWebsiteJob } from '../lib/website-generation';
import { websitePlatformer2Config, withBodyLibrary } from '../lib/website-platformer2';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const ON = { SPARKADE_PLATFORMER2_GENERATION: '1', SPARKADE_PLATFORMER2_REPLACE_PLATFORMER: '1' };
const KEYS = { GEMINI_API_KEY: 'test-key', FAL_KEY: 'test-key' };

describe('the website platformer2 switch', () => {
  it('is off unless both settings are on', () => {
    expect(websitePlatformer2Config({})).toBeNull();
    expect(websitePlatformer2Config({ SPARKADE_PLATFORMER2_GENERATION: '1' })).toBeNull();
    expect(websitePlatformer2Config({ SPARKADE_PLATFORMER2_REPLACE_PLATFORMER: '1' })).toBeNull();
    expect(websitePlatformer2Config(ON)).not.toBeNull();
  });

  it('admits a job with the Google hero and recorded music when both keys are set', () => {
    const config = websitePlatformer2Config({
      ...ON,
      ...KEYS,
      SPARKADE_PLATFORMER2_TEXT_MODEL: 'muse-ember-1.1',
      // A website game is published whole, whatever this says.
      SPARKADE_PLATFORMER2_OPEN_EARLY: '1',
      // Never stored: each pass uses the library its deployment ships.
      SPARKADE_BODY_LIBRARY: '/somewhere/else',
    });
    expect(config?.platformer2).toEqual({
      generation: true,
      replacePlatformer: true,
      openEarly: false,
      music: 'generated',
      textModel: 'muse-ember-1.1',
      headPipeline: 'sheet-repaint',
      heroImageModel: 'google:gemini-nano-banana-3',
      heroStyle: 'pixel',
      bodyLibrary: null,
      shapedGround: false,
      terrain: 'tiles',
      terrainImageModel: 'google:gemini-nano-banana-3',
      terrainImageSize: '2K',
      backdrops: 'pixel',
      spriteStyle: 'pixel',
      artImageModel: 'server',
    });
    expect(config?.imageGeneration).toEqual(defaultConfig().imageGeneration);
  });

  it('has Muse Image 2.0 make every picture of a painted game, unless told otherwise', () => {
    const painted = {
      ...ON,
      SPARKADE_PLATFORMER2_BACKDROPS: 'painted',
      SPARKADE_PLATFORMER2_SPRITE_STYLE: 'painted',
    };
    const config = websitePlatformer2Config(painted);
    expect(config?.platformer2?.artImageModel).toBe('meta:muse-image-2.0');
    expect(config?.imageGeneration).toEqual({
      ...defaultConfig().imageGeneration,
      model: 'muse-image-2.0',
      pricePerImageUsd: 0.01,
    });
    const kept = websitePlatformer2Config({
      ...painted,
      SPARKADE_PLATFORMER2_ART_IMAGE_MODEL: 'server',
    });
    expect(kept?.imageGeneration).toEqual(defaultConfig().imageGeneration);
  });

  it('paints levels only when asked to and this host has the painter’s key', () => {
    const painted = {
      ...ON,
      SPARKADE_PLATFORMER2_SHAPED_GROUND: '1',
      SPARKADE_PLATFORMER2_TERRAIN: 'painted',
      SPARKADE_PLATFORMER2_TERRAIN_IMAGE_SIZE: '4K',
    };
    expect(websitePlatformer2Config({ ...painted, ...KEYS })?.platformer2).toMatchObject({
      shapedGround: true,
      terrain: 'painted',
      terrainImageSize: '4K',
    });
    // Shaped ground needs no key; painting does.
    expect(websitePlatformer2Config(painted)?.platformer2).toMatchObject({
      shapedGround: true,
      terrain: 'tiles',
    });
    expect(
      websitePlatformer2Config({ ...painted, SPARKADE_PROVIDER: 'mock' })?.platformer2,
    ).toMatchObject({ terrain: 'painted' });
  });

  it('admits a Meta hero model in the painted style when this host has Meta’s key', () => {
    const meta = {
      ...ON,
      SPARKADE_PLATFORMER2_HERO_IMAGE_MODEL: 'meta:muse-image-2.0',
      SPARKADE_PLATFORMER2_HERO_STYLE: 'painted',
    };
    expect(websitePlatformer2Config({ ...meta, META_API_KEY: 'k' })?.platformer2).toMatchObject({
      heroImageModel: 'meta:muse-image-2.0',
      heroStyle: 'painted',
    });
    // Without the key the host's own model draws the hero, still painted.
    expect(websitePlatformer2Config(meta)?.platformer2).toMatchObject({
      heroImageModel: 'server',
      heroStyle: 'painted',
    });
  });

  it('takes the hero style from the profile of the model that will draw the hero', () => {
    const meta = { ...ON, SPARKADE_PLATFORMER2_HERO_IMAGE_MODEL: 'meta:muse-image-2.0' };
    expect(websitePlatformer2Config({ ...meta, META_API_KEY: 'k' })?.platformer2).toMatchObject({
      heroImageModel: 'meta:muse-image-2.0',
      heroStyle: 'painted',
    });
    // Without the key the host's own model draws it, in that model's style.
    expect(websitePlatformer2Config(meta)?.platformer2).toMatchObject({
      heroImageModel: 'server',
      heroStyle: 'pixel',
    });
    // A style that was set overrules the profile.
    expect(
      websitePlatformer2Config({
        ...meta,
        META_API_KEY: 'k',
        SPARKADE_PLATFORMER2_HERO_STYLE: 'pixel',
      })?.platformer2,
    ).toMatchObject({ heroImageModel: 'meta:muse-image-2.0', heroStyle: 'pixel' });
  });

  it('falls back now, not at every step, for a key this host does not have', () => {
    expect(websitePlatformer2Config(ON)?.platformer2).toMatchObject({
      music: 'composed',
      heroImageModel: 'server',
    });
    expect(websitePlatformer2Config({ ...ON, FAL_KEY: 'k' })?.platformer2).toMatchObject({
      music: 'generated',
      heroImageModel: 'server',
    });
    // The mock provider needs no key.
    expect(
      websitePlatformer2Config({ ...ON, SPARKADE_PROVIDER: 'mock' })?.platformer2,
    ).toMatchObject({ music: 'generated', heroImageModel: 'google:gemini-nano-banana-3' });
  });

  it('stays off, with a logged reason, for a setting it does not understand', () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(websitePlatformer2Config({ ...ON, SPARKADE_PLATFORMER2_MUSIC: 'loud' })).toBeNull();
    expect(logged).toHaveBeenCalledOnce();
  });

  it('ships a usable mannequin body and points a platformer2 pass at it', () => {
    const library = packagedBodyLibrary();
    expect(library).not.toBeNull();
    for (const file of ['body.json', 'sheet.png', 'sheet@2x.png', 'sheet-front.png', 'frames'])
      expect(existsSync(join(library!, 'bodies', 'mannequin-01', file)), file).toBe(true);
    const config = websitePlatformer2Config(ON)!;
    expect(withBodyLibrary(config, {}).platformer2?.bodyLibrary).toBe(library);
    expect(
      withBodyLibrary(config, { SPARKADE_BODY_LIBRARY: '/my/library' }).platformer2?.bodyLibrary,
    ).toBe('/my/library');
    // Any other job's config is left alone.
    const plain = defaultConfig();
    expect(withBodyLibrary(plain, {})).toBe(plain);
  });
});

describe('a website job', () => {
  const input = {
    key: 'website-platformer2-test',
    promptText: 'A gardener bounces through an overgrown greenhouse, stomping giant weeds.',
    archetype: 'platformer' as const,
    details: 'A gardener in a greenhouse',
  };

  it('is a plain platformer job while the switch is off, and for every other game type', () => {
    const off = newWebsiteJob(input, {});
    expect(off.state.job?.requestedArchetype).toBe('platformer');
    expect(off.state.config?.platformer2).toBeUndefined();
    const shooter = newWebsiteJob({ ...input, archetype: 'shooter' }, { ...ON, ...KEYS });
    expect(shooter.state.job?.requestedArchetype).toBe('shooter');
    expect(shooter.state.config?.platformer2).toBeUndefined();
  });

  it('asks for platformer2 with its settings and prices while the switch is on', () => {
    const { state } = newWebsiteJob(input, {
      ...ON,
      ...KEYS,
      SPARKADE_PLATFORMER2_TEXT_MODEL: 'muse-ember-1.1',
    });
    expect(state.job?.requestedArchetype).toBe('platformer2');
    // The design model reads the brief, and is never told about platformer2.
    expect(state.job?.creationBrief?.archetype).toBe('platformer');
    expect(state.config?.platformer2).toMatchObject({ generation: true, music: 'generated' });
    // The spend limits price a text call from the job's own price list.
    expect(state.pricing['muse-ember-1.1']).toBeDefined();
  });

  it('runs to a platformer2 game with a hero drawn over the shipped mannequin (mock)', async () => {
    vi.stubEnv('SPARKADE_PROVIDER', 'mock');
    vi.stubEnv('SPARKADE_MOCK_FAST', '1');
    const photo = await sharp({
      create: { width: 200, height: 240, channels: 3, background: '#7b4d34' },
    })
      .jpeg()
      .toBuffer();
    const job = newWebsiteJob({ ...input, photo }, { ...ON, SPARKADE_PROVIDER: 'mock' });
    const config = job.state.config!;
    let checkpoint: PassCheckpoint = job;
    const responses: Record<string, ProviderResult> = {};
    const tasks: ProviderTask[] = [];
    for (let pass = 0; pass < 60; pass++) {
      const output = await advancePipeline(
        JSON.parse(JSON.stringify(checkpoint)) as PassCheckpoint,
        async (id) => responses[id],
        // As lib/generation/steps.ts runs a pass.
        withBodyLibrary(config, {}),
      );
      checkpoint = output;
      if (output.state.job?.status === 'failed')
        throw new Error(`job failed: ${JSON.stringify(output.state.job.error)}`);
      if (output.state.job?.status === 'done') break;
      expect(output.pending.length).toBeGreaterThan(0);
      for (const task of output.pending) {
        tasks.push(task);
        responses[task.id] = await executeProviderTask(
          task,
          config,
          output.state.job!.gameId,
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
    expect(checkpoint.state.job?.status).toBe('done');
    const base = `games/${checkpoint.state.job!.gameId}/`;
    const read = <T>(path: string): T =>
      JSON.parse(Buffer.from(checkpoint.files[base + path]!, 'base64').toString('utf8')) as T;
    expect(read<{ archetype: string }>('game.json').archetype).toBe('platformer2');
    const hero = read<{
      platformer2Hero?: {
        outcome: string;
        body: { id: string | null; library: string | null };
        website: { published: boolean };
      };
    }>('meta.json').platformer2Hero;
    expect(hero?.body.id).toBe('mannequin-01');
    expect(hero?.body.library).toBe(packagedBodyLibrary());
    expect(hero?.outcome).toBe('generated');
    expect(hero?.website.published).toBe(true);
    const roles = read<{ assets: { role: string; filename: string; mimeType: string }[] }>(
      'assets/manifest.json',
    ).assets;
    for (const role of [...PLATFORMER2_HERO_ROLES, ...Object.values(PLATFORMER2_MUSIC_ROLES)])
      expect(
        roles.map((asset) => asset.role),
        role,
      ).toContain(role);
    // Every filename passes the website's own asset-name rule (stageWebsiteResult).
    for (const asset of roles) expect(asset.filename).toMatch(/^[a-zA-Z0-9_.-]+$/);
    expect(tasks.some((task) => task.kind === 'image-edit')).toBe(true);
    expect(tasks.filter((task) => task.kind === 'music')).toHaveLength(2);
  }, 240_000);
});

describe('website spend limits for a platformer2 game', () => {
  const state = () => {
    const config = defaultConfig();
    return { config, pricing: config.pricing, imagePricing: null };
  };
  const json = (body: unknown) =>
    new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
  /** The spend policy's pricing step alone, over the request a provider sends. */
  const pricing = () => {
    const seen: ReturnType<typeof requestAllowance>[] = [];
    const policy: ProviderRequestPolicy = async (url, body) => {
      seen.push(requestAllowance(url, body, state()));
      return async () => {};
    };
    return { seen, policy };
  };

  it('prices the hero image edit the pipeline sends to Google', async () => {
    const png = await sharp({
      create: { width: 8, height: 8, channels: 3, background: '#336699' },
    })
      .png()
      .toBuffer();
    const usage = { total_input_tokens: 2000, total_thought_tokens: 1000 };
    const fetchImpl = vi.fn(async () =>
      json({
        steps: [
          { type: 'model_output', content: [{ type: 'image', data: png.toString('base64') }] },
        ],
        usage,
      }),
    ) as unknown as typeof fetch;
    const { seen, policy } = pricing();
    await withProviderRequestPolicy(policy, () =>
      editImageWith(
        parseImageEditModel('google:gemini-nano-banana-3'),
        { prompt: 'p', image: png, width: 8, height: 8 },
        { fetchImpl, env: { GEMINI_API_KEY: 'test-key' } },
      ),
    );
    expect(seen).toHaveLength(1);
    expect(seen[0]!.reserved).toBeCloseTo(0.0504 * GOOGLE_IMAGE_RESERVE_FACTOR, 6);
    // The picture, 2,000 tokens sent and 1,000 thought: within the reservation.
    expect(seen[0]!.actual({ usage })).toBeCloseTo(0.0504 + 0.003 + 0.0075, 6);
    expect(seen[0]!.actual({ usage })!).toBeLessThan(seen[0]!.reserved);
    // No usage report: the reservation stands.
    expect(seen[0]!.actual({})).toBeNull();
  });

  it('refuses a Google request it cannot price', () => {
    const url = 'https://generativelanguage.googleapis.com/v1beta/interactions';
    const body = (model: string, image_size: string) =>
      JSON.stringify({ model, response_format: { type: 'image', image_size } });
    expect(() => requestAllowance(url, body('some-other-model', '2K'), state())).toThrow('pricing');
    expect(() => requestAllowance(url, body('gemini-nano-banana-3', '8K'), state())).toThrow(
      'pricing',
    );
    // A level's terrain at 4K is priced at the 4K picture.
    const big = requestAllowance(url, body('gemini-nano-banana-3', '4K'), state());
    expect(big.reserved).toBeCloseTo(0.113 * GOOGLE_IMAGE_RESERVE_FACTOR, 6);
    expect(big.actual({ usage: { total_input_tokens: 2000 } })).toBeCloseTo(0.113 + 0.003, 6);
    expect(() =>
      requestAllowance(
        'https://generativelanguage.googleapis.com/v1beta/models',
        body('gemini-nano-banana-3', '2K'),
        state(),
      ),
    ).toThrow('priced provider');
  });

  it('prices the music clip the pipeline asks fal for, and nothing else there', async () => {
    const fetchImpl = vi.fn(async (url: string | URL | Request) =>
      String(url).startsWith('https://fal.run/')
        ? json({ audio: { url: 'https://files.example/clip.wav' } })
        : new Response(new Uint8Array([1, 2, 3])),
    ) as unknown as typeof fetch;
    const { seen, policy } = pricing();
    await withProviderRequestPolicy(policy, () =>
      generateFalMusic({ prompt: 'a tune', seconds: 40, fetchImpl, env: { FAL_KEY: 'test-key' } }),
    );
    expect(seen).toHaveLength(1);
    expect(seen[0]!.reserved).toBe(0.0376);
    expect(seen[0]!.actual({ audio: { url: 'x' } })).toBe(0.0376);
    expect(seen[0]!.actual({ detail: 'failed' })).toBeNull();
    expect(() =>
      requestAllowance('https://fal.run/fal-ai/some-video-model', '{"prompt":"x"}', state()),
    ).toThrow('Music pricing');
  });

  it('prices the face cutout a hero with a photo needs', () => {
    const allowance = requestAllowance(
      'https://api.meta.ai/v1/responses',
      JSON.stringify({ model: 'sam-3.1', input: [{ content: [{ type: 'input_image' }] }] }),
      state(),
    );
    expect(allowance.reserved).toBe(0.0025);
    expect(allowance.actual({})).toBe(0.0025);
    // Any other model on that endpoint is still refused.
    expect(() =>
      requestAllowance(
        'https://api.meta.ai/v1/responses',
        JSON.stringify({ model: 'muse-spark-1.1', input: [] }),
        state(),
      ),
    ).toThrow('not enabled');
  });
});
