// A Shooter job made as a shooter2 game on this deployment, an H-Shooter job as
// an hshooter2 game, a Fighter job as a fighter2 game, a Racing job as a racing2
// game and an Adventure job as an adventure2 game: for the website by one switch,
// for a kiosk that says it can play one by another, and the bundle that comes out
// passes both kiosks'
// own install checks. Mock provider throughout: no network, nothing paid, no
// database.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  FIGHTER2_ART_ROLE,
  FIGHTER2_MUSIC_ROLES,
  ADVENTURE2_ART_ROLE,
  ADVENTURE2_MUSIC_ROLES,
  HSHOOTER2_ART_ROLE,
  HSHOOTER2_MUSIC_ROLES,
  RACING2_ART_ROLE,
  RACING2_MUSIC_ROLES,
  RACING2_CREATURES,
  RACING2_PLANES,
  RACING2_TAILORED,
  SHOOTER2_ART_ROLE,
  SHOOTER2_MUSIC_ROLES,
  type CloudGameBundle,
  type CloudGenerationInput,
} from '@sparkade/shared';
import { playableArchetypeIds } from '@sparkade/archetypes';
import { validateBundle } from '@sparkade/server/cloud/generation-client';
import { validateCloudInput } from '@sparkade/server/pipeline/cloud-input';
import { defaultConfig } from '@sparkade/server/storage/config';
import { runCloudPasses } from '../../../packages/server/testing/cloud-passes';
import { roomKind } from '../../../packages/web/src/loading-room/feed';
import { validatePortalBundle } from '../../../packages/web/src/portal-runtime';
import { projectGenerationEvents } from '../lib/generation-progress';
import { kioskPainted, websitePainted } from '../lib/hosted-shooters';
import { newKioskJob } from '../lib/kiosk-platformer2';
import { outputReviewImage } from '../lib/website-content-review';
import { newWebsiteJob } from '../lib/website-generation';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const KEYS = { META_API_KEY: 'test-key', FAL_KEY: 'test-key' };
/** What a kiosk build that can play them all sends with every job. */
const NEW_KIOSK = [...playableArchetypeIds];

/** All of them, which work alike. */
const TYPES = [
  {
    type: 'shooter2',
    of: 'shooter',
    other: 'hshooter',
    kiosks: { ...KEYS, SPARKADE_SHOOTER2_GENERATION: '1', SPARKADE_SHOOTER2_KIOSKS: '1' },
    website: {
      ...KEYS,
      SPARKADE_SHOOTER2_GENERATION: '1',
      SPARKADE_SHOOTER2_REPLACE_SHOOTER: '1',
    },
    prefix: 'SPARKADE_SHOOTER2_',
    replaces: 'replaceShooter',
    more: { openEarly: false },
    room: 'hangar',
    art: SHOOTER2_ART_ROLE,
    music: Object.values(SHOOTER2_MUSIC_ROLES) as string[],
    told: ['Ship is ready', 'Ship in flight is ready', 'Ground of level 1 is ready'],
  },
  {
    type: 'hshooter2',
    of: 'hshooter',
    other: 'shooter',
    kiosks: { ...KEYS, SPARKADE_HSHOOTER2_GENERATION: '1', SPARKADE_HSHOOTER2_KIOSKS: '1' },
    website: {
      ...KEYS,
      SPARKADE_HSHOOTER2_GENERATION: '1',
      SPARKADE_HSHOOTER2_REPLACE_HSHOOTER: '1',
    },
    prefix: 'SPARKADE_HSHOOTER2_',
    replaces: 'replaceHshooter',
    more: { openEarly: false },
    room: 'side-hangar',
    art: HSHOOTER2_ART_ROLE,
    music: Object.values(HSHOOTER2_MUSIC_ROLES) as string[],
    told: ['Ship is ready', 'Cave of level 1 is ready', 'View of level 1 is ready'],
  },
  {
    type: 'fighter2',
    of: 'fighter',
    other: 'shooter',
    kiosks: { ...KEYS, SPARKADE_FIGHTER2_GENERATION: '1', SPARKADE_FIGHTER2_KIOSKS: '1' },
    more: {},
    website: {
      ...KEYS,
      SPARKADE_FIGHTER2_GENERATION: '1',
      SPARKADE_FIGHTER2_REPLACE_FIGHTER: '1',
    },
    prefix: 'SPARKADE_FIGHTER2_',
    replaces: 'replaceFighter',
    room: 'gym',
    art: FIGHTER2_ART_ROLE,
    music: Object.values(FIGHTER2_MUSIC_ROLES) as string[],
    told: ['Your fighter is ready', 'Rival 2 is ready', 'Arena of bout 1 is ready'],
  },
  {
    type: 'racing2',
    of: 'racing',
    other: 'shooter',
    kiosks: { ...KEYS, SPARKADE_RACING2_GENERATION: '1', SPARKADE_RACING2_KIOSKS: '1' },
    more: { openEarly: false },
    website: {
      ...KEYS,
      SPARKADE_RACING2_GENERATION: '1',
      SPARKADE_RACING2_REPLACE_RACING: '1',
    },
    prefix: 'SPARKADE_RACING2_',
    replaces: 'replaceRacing',
    room: 'test-track',
    art: RACING2_ART_ROLE,
    music: Object.values(RACING2_MUSIC_ROLES) as string[],
    told: ['Starting grid is ready', 'Track is ready', 'View of race 1 is ready'],
  },
  {
    type: 'adventure2',
    of: 'adventure',
    other: 'shooter',
    kiosks: {
      ...KEYS,
      SPARKADE_ADVENTURE2_GENERATION: '1',
      SPARKADE_ADVENTURE2_KIOSKS: '1',
      SPARKADE_ADVENTURE2_IDEA: 'worlds',
    },
    /** Which kind it makes: without this setting, either. */
    more: { idea: 'worlds', openEarly: false },
    website: {
      ...KEYS,
      SPARKADE_ADVENTURE2_GENERATION: '1',
      SPARKADE_ADVENTURE2_REPLACE_ADVENTURE: '1',
    },
    prefix: 'SPARKADE_ADVENTURE2_',
    replaces: 'replaceAdventure',
    room: 'test-dungeon',
    art: ADVENTURE2_ART_ROLE,
    music: Object.values(ADVENTURE2_MUSIC_ROLES) as string[],
    told: ['Hero on the move is ready', 'Area 1 is ready', 'Area 1 in the other world is ready'],
  },
] as const;

it.each([
  ['planes', RACING2_PLANES],
  ['tailored', RACING2_TAILORED],
  ['creatures', RACING2_CREATURES],
] as const)('makes a V2 racer without %s for a kiosk from before them', (what, id) => {
  const { of, kiosks } = TYPES.find(({ type }) => type === 'racing2')!;
  const made = (playableArchetypes: string[]) =>
    kioskPainted({ requestedArchetype: of, playableArchetypes }, kiosks)?.config.racing2;
  expect(NEW_KIOSK).toContain(id);
  expect(made(NEW_KIOSK)?.[what]).toBeUndefined();
  expect(made(NEW_KIOSK.filter((one) => one !== id))).toEqual({
    ...made(NEW_KIOSK),
    [what]: false,
  });
});

describe.each(TYPES)(
  'the $type switches here',
  ({ type, of, other, kiosks, website, prefix, replaces, more }) => {
    const older = NEW_KIOSK.filter((id) => id !== type);
    const job = (playableArchetypes?: string[]) => ({
      requestedArchetype: of,
      ...(playableArchetypes ? { playableArchetypes } : {}),
    });

    it('a kiosk gets one only when it can play one and the kiosk switch is on', () => {
      expect(NEW_KIOSK).toContain(type);
      const made = kioskPainted(job(NEW_KIOSK), kiosks);
      expect(made?.archetype).toBe(type);
      expect(made?.config[type]).toEqual({
        generation: true,
        [replaces]: false,
        imageModel: 'meta:muse-image-2.0',
        music: 'generated',
        ...more,
      });
      for (const list of [undefined, [], older]) expect(kioskPainted(job(list), kiosks)).toBeNull();
      for (const env of [{}, website, { ...kiosks, [`${prefix}KIOSKS`]: '0' }])
        expect(kioskPainted(job(NEW_KIOSK), env)).toBeNull();
      for (const requestedArchetype of older.filter((id) => id !== of))
        expect(
          kioskPainted(
            { requestedArchetype, playableArchetypes: NEW_KIOSK } as CloudGenerationInput,
            kiosks,
          ),
        ).toBeNull();
    });

    it('the website’s is its own', () => {
      expect(websitePainted(of, website)?.archetype).toBe(type);
      expect(websitePainted(of, kiosks)).toBeNull();
      expect(websitePainted(of, {})).toBeNull();
      expect(websitePainted(other, website)).toBeNull();
      expect(websitePainted(undefined, website)).toBeNull();
    });

    it('needs the painter’s key, and does without recorded music for want of the other', () => {
      expect(websitePainted(of, { ...website, META_API_KEY: '' })).toBeNull();
      expect(websitePainted(of, { ...website, FAL_KEY: '' })?.config[type]?.music).toBe('composed');
    });

    it('stays off, with a logged reason, for a value it does not understand', () => {
      const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
      expect(websitePainted(of, { ...website, [`${prefix}MUSIC`]: 'loud' })).toBeNull();
      expect(
        kioskPainted(job(NEW_KIOSK), { ...kiosks, [`${prefix}KIOSKS`]: 'perhaps' }),
      ).toBeNull();
      expect(logged).toHaveBeenCalledTimes(2);
    });
  },
);

describe.each([
  ['racing', 'racing2'],
  ['shooter', 'shooter2'],
  ['hshooter', 'hshooter2'],
  ['adventure', 'adventure2'],
] as const)('a %s that can be played from its first level on', (of, type) => {
  const name = type.toUpperCase();
  const on: Record<string, string> = {
    ...KEYS,
    [`SPARKADE_${name}_GENERATION`]: '1',
    [`SPARKADE_${name}_KIOSKS`]: '1',
    [`SPARKADE_${name}_REPLACE_${of.toUpperCase()}`]: '1',
    [`SPARKADE_${name}_OPEN_EARLY`]: '1',
  };
  const early = (opensEarly?: string[], env = on) =>
    kioskPainted(
      {
        requestedArchetype: of,
        playableArchetypes: NEW_KIOSK,
        ...(opensEarly ? { opensEarly } : {}),
      },
      env,
    )?.config[type]?.openEarly;

  it('is made for a kiosk that says it can wait for the rest, and for no other', () => {
    expect(early(['platformer2', type])).toBe(true);
    // A build from before this opens whatever it is offered, and could not go on
    // from there: it gets the game when it is finished.
    expect(early()).toBe(false);
    expect(early(['platformer2'])).toBe(false);
    expect(early([type], { ...on, [`SPARKADE_${name}_OPEN_EARLY`]: '0' })).toBe(false);
    expect(websitePainted(of, on)?.config[type]?.openEarly).toBe(false);
  });

  it('is accepted by both kiosks’ install checks each time there is more of it (mock)', async () => {
    const { config } = kioskPainted(
      { requestedArchetype: of, playableArchetypes: NEW_KIOSK, opensEarly: [type] },
      { ...on, SPARKADE_PROVIDER: 'mock' },
    )!;
    const dir = mkdtempSync(join(tmpdir(), `hosted-early-${type}-`));
    const offered: { bundle: CloudGameBundle; gameId: string }[] = [];
    try {
      await runCloudPasses(
        config,
        {
          promptText: 'A lighthouse keeper races gulls.',
          idempotencyKey: `kiosk-early-${type}`,
          sourceKind: 'typed',
          requestedArchetype: type,
        },
        {
          dir,
          watch: {
            // Where all is painted at the same time, the other songs come later.
            hold: (task) => task.kind === 'music' && task.request.role !== 'level1',
            onPass: ({ files, state }) => {
              if (!state.early) return;
              const { gameId } = state.job!;
              const read = (name: string) =>
                JSON.parse(Buffer.from(files[`games/${gameId}/${name}`]!, 'base64').toString());
              offered.push({
                gameId,
                bundle: {
                  spec: read('game.json'),
                  meta: read('meta.json'),
                  manifest: read('assets/manifest.json'),
                },
              });
            },
          },
        },
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    expect(offered.length).toBeGreaterThan(1);
    for (const { bundle, gameId } of offered) {
      const { length } = bundle.manifest.assets;
      expect(validateBundle(bundle, gameId).manifest.assets).toHaveLength(length);
      expect(validatePortalBundle(bundle, gameId).manifest.assets).toHaveLength(length);
    }
    expect(offered[0]!.bundle.manifest.assets.length).toBeLessThan(
      offered.at(-1)!.bundle.manifest.assets.length,
    );
  }, 120_000);

  it('keeps what the kiosk says through the check of its request', () => {
    const input = {
      promptText: 'A lighthouse keeper races gulls.',
      idempotencyKey: 'kiosk-early-test',
      sourceKind: 'typed',
      requestedArchetype: of,
      playableArchetypes: NEW_KIOSK,
      opensEarly: [type],
    };
    const job = newKioskJob(validateCloudInput(input), undefined, on);
    expect(job.state.config?.[type]?.openEarly).toBe(true);
    for (const opensEarly of [type, ['Racing 2'], [type, type]])
      expect(() => validateCloudInput({ ...input, opensEarly })).toThrow('Invalid creation inputs');
  });
});

describe.each(TYPES)('a job for a $of here', (painted) => {
  const { type, of, other, kiosks, room } = painted;
  const kioskInput = (playableArchetypes?: string[]): CloudGenerationInput =>
    validateCloudInput({
      promptText: 'A lighthouse keeper flies a brass seaplane through a storm of clockwork gulls.',
      idempotencyKey: `kiosk-${type}-test`,
      sourceKind: 'typed',
      requestedArchetype: of,
      creationBrief: { version: 1, archetype: of },
      ...(playableArchetypes ? { playableArchetypes } : {}),
    });
  const website = { key: `website-${type}-test`, promptText: 'x', archetype: of };

  it('is the plain game while the switch is off or the kiosk is older', () => {
    for (const job of [
      newKioskJob(kioskInput(NEW_KIOSK), undefined, {}),
      newKioskJob(kioskInput(NEW_KIOSK.filter((id) => id !== type)), undefined, kiosks),
      newKioskJob(kioskInput(), undefined, kiosks),
      newWebsiteJob(website, kiosks),
      newWebsiteJob({ ...website, archetype: other }, painted.website),
    ]) {
      expect(job.state.job?.requestedArchetype).not.toBe(type);
      expect(job.state.config).toEqual(defaultConfig());
      expect(roomKind(job.state.events)).toBeNull();
    }
  });

  it('asks for the painted one with its settings while it is on; the brief does not', () => {
    for (const job of [
      newKioskJob(kioskInput(NEW_KIOSK), undefined, kiosks),
      newWebsiteJob(website, painted.website),
    ]) {
      expect(job.state.job?.requestedArchetype).toBe(type);
      expect(job.state.job?.creationBrief?.archetype).toBe(of);
      expect(job.state.config?.[type]).toMatchObject({ generation: true, music: 'generated' });
      expect(job.state.config?.platformer2).toBeUndefined();
      // What its own painter cannot paint is made by the same model.
      expect(job.state.config?.imageGeneration).toMatchObject({
        model: 'muse-image-2.0',
        pricePerImageUsd: 0.01,
      });
      expect(job.state.imagePricing?.model).toBe('muse-image-2.0');
      // The building screen opens its waiting room at once, if it has one.
      expect(roomKind(job.state.events)).toBe(room);
    }
  });

  it('runs to a game both kiosks’ install checks accept, and the website can review (mock)', async () => {
    const { config } = kioskPainted(
      { requestedArchetype: of, playableArchetypes: NEW_KIOSK },
      { ...kiosks, SPARKADE_PROVIDER: 'mock' },
    )!;
    const dir = mkdtempSync(join(tmpdir(), `hosted-${type}-`));
    try {
      const { checkpoint, gameId, read } = await runCloudPasses(
        config,
        { ...kioskInput(NEW_KIOSK), requestedArchetype: type },
        { dir },
      );
      const bundle: CloudGameBundle = {
        spec: read('game.json'),
        meta: read('meta.json'),
        manifest: read('assets/manifest.json'),
      };
      expect(bundle.spec.archetype).toBe(type);
      const { assets } = bundle.manifest;
      const roles = assets.map((asset) => asset.role as string);
      for (const role of [painted.art, ...painted.music]) expect(roles).toContain(role);
      const files: Record<string, string> = {};
      let bytes = 0;
      for (const asset of assets) {
        // The Portal's own rule for a file it installs (CloudPolicy.java).
        expect(asset.filename).toMatch(/^[a-z0-9][a-z0-9-]{0,100}\.(png|webp|json|wav)$/);
        const file = checkpoint.files[`games/${gameId}/assets/${asset.filename}`]!;
        files[asset.filename] = file;
        bytes += Buffer.byteLength(file, 'base64');
      }
      // Well inside what a Portal takes for one game (PortalRuntime.java).
      expect(bytes).toBeLessThan(64 * 1024 * 1024);
      expect(validateBundle(bundle, gameId).manifest.assets).toHaveLength(assets.length);
      expect(validatePortalBundle(bundle, gameId).manifest.assets).toHaveLength(assets.length);
      expect((await outputReviewImage(bundle, files))!.length).toBeGreaterThan(1000);
      const shown = projectGenerationEvents(
        checkpoint.state.events,
        gameId,
        checkpoint.state.events[0]!.attempt,
      ).map((item) => item.message);
      for (const words of painted.told) expect(shown).toContain(words);
      expect(
        shown.filter((message) => /(shooter|fighter|racing|adventure) ?2/i.test(message)),
      ).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 150_000);
});
