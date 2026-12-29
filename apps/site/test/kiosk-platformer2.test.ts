// A kiosk's Platformer job made as a platformer2 game: only for a kiosk that
// says it can play one, only while the kiosk switch is on, and the bundle
// that comes out passes both kiosks' own install checks. Mock provider
// throughout: no network, nothing paid, no database.
import sharp from 'sharp';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  PLATFORMER2_HERO_ROLES,
  PLATFORMER2_MUSIC_ROLES,
  type CloudGameBundle,
  type CloudGenerationInput,
} from '@sparkade/shared';
import { playableArchetypeIds } from '@sparkade/archetypes';
import { validateBundle } from '@sparkade/server/cloud/generation-client';
import { validateCloudInput } from '@sparkade/server/pipeline/cloud-input';
import {
  advancePipeline,
  type PassCheckpoint,
  type ProviderResult,
} from '@sparkade/server/pipeline/durable-pass';
import {
  executeProviderTask,
  providerUsageEvent,
} from '@sparkade/server/pipeline/durable-provider';
import {
  generationEstimate,
  platformer2GenerationEstimate,
} from '@sparkade/server/pipeline/generation-estimate';
import { defaultConfig } from '@sparkade/server/storage/config';
import { roomKind } from '../../../packages/web/src/loading-room/feed';
import { validatePortalBundle } from '../../../packages/web/src/portal-runtime';
import { kioskPlatformer2Config, newKioskJob, playableFromQuery } from '../lib/kiosk-platformer2';
import { websitePlatformer2Config, withBodyLibrary } from '../lib/website-platformer2';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const ON = { SPARKADE_PLATFORMER2_GENERATION: '1', SPARKADE_PLATFORMER2_KIOSKS: '1' };
const KEYS = { GEMINI_API_KEY: 'test-key', FAL_KEY: 'test-key' };
/** What a kiosk build that can play platformer2 sends with every job. */
const NEW_KIOSK = [...playableArchetypeIds];
/** The six original types: a build that names what it can play, without platformer2. */
const SIX = NEW_KIOSK.filter((id) => id !== 'platformer2');
const platformer = (playableArchetypes?: string[]) => ({
  requestedArchetype: 'platformer' as const,
  ...(playableArchetypes ? { playableArchetypes } : {}),
});

describe('the kiosk platformer2 switch', () => {
  it('needs the kiosk to name platformer2 and both settings on', () => {
    expect(NEW_KIOSK).toContain('platformer2');
    expect(kioskPlatformer2Config(platformer(NEW_KIOSK), ON)).not.toBeNull();
    // An older kiosk sends no list; one that sends a list without it cannot play one.
    expect(kioskPlatformer2Config(platformer(), ON)).toBeNull();
    expect(kioskPlatformer2Config(platformer(SIX), ON)).toBeNull();
    expect(kioskPlatformer2Config(platformer([]), ON)).toBeNull();
    // Either setting off, or neither set.
    expect(kioskPlatformer2Config(platformer(NEW_KIOSK), {})).toBeNull();
    expect(
      kioskPlatformer2Config(platformer(NEW_KIOSK), { SPARKADE_PLATFORMER2_GENERATION: '1' }),
    ).toBeNull();
    expect(
      kioskPlatformer2Config(platformer(NEW_KIOSK), { SPARKADE_PLATFORMER2_KIOSKS: '1' }),
    ).toBeNull();
    expect(
      kioskPlatformer2Config(platformer(NEW_KIOSK), { ...ON, SPARKADE_PLATFORMER2_KIOSKS: '0' }),
    ).toBeNull();
  });

  it('only ever changes a Platformer job', () => {
    for (const requestedArchetype of SIX.filter((id) => id !== 'platformer'))
      expect(
        kioskPlatformer2Config(
          { requestedArchetype, playableArchetypes: NEW_KIOSK } as CloudGenerationInput,
          ON,
        ),
        requestedArchetype,
      ).toBeNull();
    expect(kioskPlatformer2Config({ playableArchetypes: NEW_KIOSK }, ON)).toBeNull();
  });

  it('is separate from the website switch', () => {
    const website = {
      SPARKADE_PLATFORMER2_GENERATION: '1',
      SPARKADE_PLATFORMER2_REPLACE_PLATFORMER: '1',
    };
    // The website on: kiosks unchanged.
    expect(websitePlatformer2Config(website)).not.toBeNull();
    expect(kioskPlatformer2Config(platformer(NEW_KIOSK), website)).toBeNull();
    // Kiosks on: the website unchanged.
    expect(websitePlatformer2Config(ON)).toBeNull();
    expect(kioskPlatformer2Config(platformer(NEW_KIOSK), ON)).not.toBeNull();
  });

  it('fits the settings to this host as a website game’s are', () => {
    const config = kioskPlatformer2Config(platformer(NEW_KIOSK), {
      ...ON,
      ...KEYS,
      SPARKADE_BODY_LIBRARY: '/somewhere/else',
    });
    expect(config?.platformer2).toMatchObject({
      generation: true,
      openEarly: false,
      music: 'generated',
      heroImageModel: 'google:gemini-nano-banana-3',
      bodyLibrary: null,
    });
    // Without the keys the fallbacks are chosen now, not at every step.
    expect(kioskPlatformer2Config(platformer(NEW_KIOSK), ON)?.platformer2).toMatchObject({
      music: 'composed',
      heroImageModel: 'server',
    });
  });

  it('opens a kiosk game early only when that switch is on, and a website game never', () => {
    const env = {
      ...ON,
      SPARKADE_PLATFORMER2_REPLACE_PLATFORMER: '1',
      SPARKADE_PLATFORMER2_OPEN_EARLY: '1',
    };
    expect(kioskPlatformer2Config(platformer(NEW_KIOSK), env)?.platformer2?.openEarly).toBe(true);
    expect(websitePlatformer2Config(env)?.platformer2?.openEarly).toBe(false);
    for (const off of [{}, { SPARKADE_PLATFORMER2_OPEN_EARLY: '0' }])
      expect(
        kioskPlatformer2Config(platformer(NEW_KIOSK), { ...ON, ...off })?.platformer2?.openEarly,
      ).toBe(false);
  });

  it('stays off, with a logged reason, for a value it does not understand', () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(
      kioskPlatformer2Config(platformer(NEW_KIOSK), {
        ...ON,
        SPARKADE_PLATFORMER2_KIOSKS: 'yes please',
      }),
    ).toBeNull();
    expect(
      kioskPlatformer2Config(platformer(NEW_KIOSK), { ...ON, SPARKADE_PLATFORMER2_MUSIC: 'loud' }),
    ).toBeNull();
    expect(logged).toHaveBeenCalledTimes(2);
  });

  it('reads the list an estimate request carries, and ignores a malformed one', () => {
    expect(playableFromQuery(NEW_KIOSK.join(','))).toEqual(NEW_KIOSK);
    expect(playableFromQuery('platformer2')).toEqual(['platformer2']);
    for (const bad of [null, '', 'a,,b', 'Platformer', 'a,a', '../x', 'a b'])
      expect(playableFromQuery(bad), String(bad)).toBeUndefined();
  });

  it('prices a platformer2 job differently from a platformer one', () => {
    // The route answers with the second for a kiosk that will get platformer2.
    const env = { ...ON, ...KEYS };
    expect(platformer2GenerationEstimate(defaultConfig(), true, false, env)).not.toEqual(
      generationEstimate(defaultConfig(), true, 'platformer', false),
    );
  });
});

describe('a kiosk job', () => {
  const input = (playableArchetypes?: string[]): CloudGenerationInput =>
    validateCloudInput({
      promptText: 'A gardener bounces through an overgrown greenhouse, stomping giant weeds.',
      idempotencyKey: 'kiosk-platformer2-test',
      sourceKind: 'typed',
      requestedArchetype: 'platformer',
      creationBrief: { version: 1, archetype: 'platformer', heroName: 'Fern' },
      ...(playableArchetypes ? { playableArchetypes } : {}),
    });

  it('from a kiosk that sends no list is a plain platformer job, switch on or off', () => {
    for (const env of [{}, { ...ON, ...KEYS }]) {
      const job = newKioskJob(input(), undefined, env);
      expect(job.state.job?.requestedArchetype).toBe('platformer');
      expect(job.state.config?.platformer2).toBeUndefined();
      expect(job.state.config).toEqual(defaultConfig());
      expect(roomKind(job.state.events)).toBe(null);
    }
  });

  it('from a kiosk that can play platformer2 is still a platformer job while the switch is off', () => {
    const job = newKioskJob(input(NEW_KIOSK), undefined, {});
    expect(job.state.job?.requestedArchetype).toBe('platformer');
    expect(job.state.config).toEqual(defaultConfig());
  });

  it('from a kiosk that names only the six types is a platformer job with the switch on', () => {
    const job = newKioskJob(input(SIX), undefined, { ...ON, ...KEYS });
    expect(job.state.job?.requestedArchetype).toBe('platformer');
    expect(job.state.config?.platformer2).toBeUndefined();
  });

  it('asks for platformer2, with its settings, for a kiosk that can play one with the switch on', () => {
    const { state } = newKioskJob(input(NEW_KIOSK), undefined, {
      ...ON,
      ...KEYS,
      SPARKADE_PLATFORMER2_TEXT_MODEL: 'muse-ember-1.1',
    });
    expect(state.job?.requestedArchetype).toBe('platformer2');
    // The design model reads the brief, and is never told about platformer2.
    expect(state.job?.creationBrief).toEqual({
      version: 1,
      archetype: 'platformer',
      heroName: 'Fern',
    });
    expect(state.config?.platformer2).toMatchObject({ generation: true, music: 'generated' });
    expect(state.pricing['muse-ember-1.1']).toBeDefined();
  });

  it('is painted and priced by Muse Image 2.0 when its art is painted; a platformer job is not', () => {
    const painted = {
      ...ON,
      ...KEYS,
      SPARKADE_PLATFORMER2_BACKDROPS: 'painted',
      SPARKADE_PLATFORMER2_SPRITE_STYLE: 'painted',
    };
    for (const name of ['BACKDROPS', 'SPRITE_STYLE'])
      vi.stubEnv(`SPARKADE_PLATFORMER2_${name}`, 'painted');
    const { state } = newKioskJob(input(NEW_KIOSK), undefined, painted);
    expect(state.config?.imageGeneration.model).toBe('muse-image-2.0');
    expect(state.imagePricing).toEqual({ model: 'muse-image-2.0', perImageUsd: 0.01 });
    // A kiosk that cannot play platformer2 yet.
    const old = newKioskJob(input(), undefined, painted).state;
    expect(old.job?.requestedArchetype).toBe('platformer');
    expect(old.config?.imageGeneration.model).toBe('muse-image-1.0');
    expect(old.imagePricing?.model).toBe('muse-image-1.0');
  });

  it('tells the kiosk at once that a painted platformer is coming: its loading room opens', () => {
    const { state } = newKioskJob(input(NEW_KIOSK), undefined, { ...ON, ...KEYS });
    expect(state.events).toHaveLength(1);
    // What the player chose reads as before.
    expect(state.events[0]!.payload).toMatchObject({ archetype: 'platformer', heroName: 'Fern' });
    expect(roomKind(state.events)).toBe('workshop');
  });

  it('keeps the photo with the job either way', async () => {
    const photo = await sharp({
      create: { width: 20, height: 24, channels: 3, background: '#7b4d34' },
    })
      .jpeg()
      .toBuffer();
    for (const env of [{}, ON]) {
      const job = newKioskJob(input(NEW_KIOSK), photo, env);
      expect(job.state.job?.hasPhoto).toBe(true);
      expect(Object.keys(job.files).some((name) => name.endsWith('photo.jpg'))).toBe(true);
    }
  });

  it('runs to a platformer2 game that both kiosks’ install checks accept (mock)', async () => {
    vi.stubEnv('SPARKADE_PROVIDER', 'mock');
    vi.stubEnv('SPARKADE_MOCK_FAST', '1');
    const photo = await sharp({
      create: { width: 200, height: 240, channels: 3, background: '#7b4d34' },
    })
      .jpeg()
      .toBuffer();
    const job = newKioskJob(input(NEW_KIOSK), photo, { ...ON, SPARKADE_PROVIDER: 'mock' });
    expect(job.state.job?.requestedArchetype).toBe('platformer2');
    const config = job.state.config!;
    let checkpoint: PassCheckpoint = job;
    const responses: Record<string, ProviderResult> = {};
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
    // The bundle as lib/generation/steps.ts publishes it for the kiosk.
    const gameId = checkpoint.state.job!.gameId;
    const base = `games/${gameId}/`;
    const read = <T>(path: string): T =>
      JSON.parse(Buffer.from(checkpoint.files[base + path]!, 'base64').toString('utf8')) as T;
    const bundle: CloudGameBundle = {
      spec: read('game.json'),
      meta: read('meta.json'),
      manifest: read('assets/manifest.json'),
    };
    expect(bundle.spec.archetype).toBe('platformer2');
    expect(bundle.meta.archetype).toBe('platformer2');
    const roles = bundle.manifest.assets.map((asset) => asset.role);
    for (const role of [...PLATFORMER2_HERO_ROLES, ...Object.values(PLATFORMER2_MUSIC_ROLES)])
      expect(roles, role).toContain(role);
    // Every file is one of the three kinds a Portal can install, and present.
    for (const asset of bundle.manifest.assets) {
      expect(asset.filename).toMatch(/^[a-z0-9][a-z0-9-]{0,100}\.(png|json|wav)$/);
      expect(checkpoint.files[`${base}assets/${asset.filename}`], asset.filename).toBeDefined();
    }
    // The Pi cabinet's check and the Portal's, on the bundle as made: each
    // keeps every asset (none is unknown to this build).
    expect(validateBundle(bundle, gameId).manifest.assets).toHaveLength(
      bundle.manifest.assets.length,
    );
    expect(validatePortalBundle(bundle, gameId).manifest.assets).toHaveLength(
      bundle.manifest.assets.length,
    );
  }, 240_000);
});
