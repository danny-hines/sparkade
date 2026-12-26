// A Shooter job made as a shooter2 game on this deployment: for the website by
// one switch, for a kiosk that says it can play one by another, and the bundle
// that comes out passes both kiosks' own install checks. Mock provider
// throughout: no network, nothing paid, no database.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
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
import { kioskShooter2Config, websiteShooter2Config } from '../lib/hosted-shooter2';
import { newKioskJob } from '../lib/kiosk-platformer2';
import { outputReviewImage } from '../lib/website-content-review';
import { newWebsiteJob } from '../lib/website-generation';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const KEYS = { META_API_KEY: 'test-key', FAL_KEY: 'test-key' };
const KIOSKS = { ...KEYS, SPARKADE_SHOOTER2_GENERATION: '1', SPARKADE_SHOOTER2_KIOSKS: '1' };
const WEBSITE = {
  ...KEYS,
  SPARKADE_SHOOTER2_GENERATION: '1',
  SPARKADE_SHOOTER2_REPLACE_SHOOTER: '1',
};
/** What a kiosk build that can play shooter2 sends with every job. */
const NEW_KIOSK = [...playableArchetypeIds];
const OLDER_KIOSK = NEW_KIOSK.filter((id) => id !== 'shooter2');
const shooter = (playableArchetypes?: string[]) => ({
  requestedArchetype: 'shooter' as const,
  ...(playableArchetypes ? { playableArchetypes } : {}),
});

describe('the shooter2 switches here', () => {
  it('a kiosk gets one only when it can play one and the kiosk switch is on', () => {
    expect(NEW_KIOSK).toContain('shooter2');
    expect(kioskShooter2Config(shooter(NEW_KIOSK), KIOSKS)?.shooter2).toEqual({
      generation: true,
      replaceShooter: false,
      imageModel: 'meta:muse-image-2.0',
      music: 'generated',
    });
    for (const list of [undefined, [], OLDER_KIOSK])
      expect(kioskShooter2Config(shooter(list), KIOSKS)).toBeNull();
    for (const env of [{}, WEBSITE, { ...KIOSKS, SPARKADE_SHOOTER2_KIOSKS: '0' }])
      expect(kioskShooter2Config(shooter(NEW_KIOSK), env)).toBeNull();
    for (const requestedArchetype of OLDER_KIOSK.filter((id) => id !== 'shooter'))
      expect(
        kioskShooter2Config(
          { requestedArchetype, playableArchetypes: NEW_KIOSK } as CloudGenerationInput,
          KIOSKS,
        ),
      ).toBeNull();
  });

  it('the website’s is its own', () => {
    expect(websiteShooter2Config(WEBSITE)).not.toBeNull();
    expect(websiteShooter2Config(KIOSKS)).toBeNull();
    expect(websiteShooter2Config({})).toBeNull();
  });

  it('needs the painter’s key, and does without recorded music for want of the other', () => {
    expect(websiteShooter2Config({ ...WEBSITE, META_API_KEY: '' })).toBeNull();
    expect(websiteShooter2Config({ ...WEBSITE, FAL_KEY: '' })?.shooter2?.music).toBe('composed');
  });

  it('stays off, with a logged reason, for a value it does not understand', () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(websiteShooter2Config({ ...WEBSITE, SPARKADE_SHOOTER2_MUSIC: 'loud' })).toBeNull();
    expect(
      kioskShooter2Config(shooter(NEW_KIOSK), { ...KIOSKS, SPARKADE_SHOOTER2_KIOSKS: 'perhaps' }),
    ).toBeNull();
    expect(logged).toHaveBeenCalledTimes(2);
  });
});

describe('a Shooter job here', () => {
  const kioskInput = (playableArchetypes?: string[]): CloudGenerationInput =>
    validateCloudInput({
      promptText: 'A lighthouse keeper flies a brass seaplane through a storm of clockwork gulls.',
      idempotencyKey: 'kiosk-shooter2-test',
      sourceKind: 'typed',
      requestedArchetype: 'shooter',
      creationBrief: { version: 1, archetype: 'shooter' },
      ...(playableArchetypes ? { playableArchetypes } : {}),
    });
  const website = { key: 'website-shooter2-test', promptText: 'x', archetype: 'shooter' as const };

  it('is a plain shooter while the switch is off or the kiosk is older', () => {
    for (const job of [
      newKioskJob(kioskInput(NEW_KIOSK), undefined, {}),
      newKioskJob(kioskInput(OLDER_KIOSK), undefined, KIOSKS),
      newKioskJob(kioskInput(), undefined, KIOSKS),
      newWebsiteJob(website, KIOSKS),
      newWebsiteJob({ ...website, archetype: 'hshooter' }, WEBSITE),
    ]) {
      expect(job.state.job?.requestedArchetype).not.toBe('shooter2');
      expect(job.state.config).toEqual(defaultConfig());
      expect(roomKind(job.state.events)).toBeNull();
    }
  });

  it('asks for shooter2 with its settings while it is on; the brief still says shooter', () => {
    for (const job of [
      newKioskJob(kioskInput(NEW_KIOSK), undefined, KIOSKS),
      newWebsiteJob(website, WEBSITE),
    ]) {
      expect(job.state.job?.requestedArchetype).toBe('shooter2');
      expect(job.state.job?.creationBrief?.archetype).toBe('shooter');
      expect(job.state.config?.shooter2).toMatchObject({ generation: true, music: 'generated' });
      expect(job.state.config?.platformer2).toBeUndefined();
      // The building screen opens the hangar at once.
      expect(roomKind(job.state.events)).toBe('hangar');
    }
  });

  it('runs to a game both kiosks’ install checks accept, and the website can review (mock)', async () => {
    const config = kioskShooter2Config(shooter(NEW_KIOSK), {
      ...KIOSKS,
      SPARKADE_PROVIDER: 'mock',
    })!;
    const dir = mkdtempSync(join(tmpdir(), 'hosted-shooter2-'));
    try {
      const { checkpoint, gameId, read } = await runCloudPasses(
        config,
        { ...kioskInput(NEW_KIOSK), requestedArchetype: 'shooter2' },
        { dir },
      );
      const bundle: CloudGameBundle = {
        spec: read('game.json'),
        meta: read('meta.json'),
        manifest: read('assets/manifest.json'),
      };
      expect(bundle.spec.archetype).toBe('shooter2');
      const { assets } = bundle.manifest;
      const roles = assets.map((asset) => asset.role);
      for (const role of [SHOOTER2_ART_ROLE, ...Object.values(SHOOTER2_MUSIC_ROLES)])
        expect(roles).toContain(role);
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
      expect(shown.indexOf('Ship is ready')).toBeGreaterThan(-1);
      expect(shown.indexOf('Ship is ready')).toBeLessThan(shown.indexOf('Ship in flight is ready'));
      expect(shown).toContain('Ground of level 1 is ready');
      expect(shown.filter((message) => /shooter ?2/i.test(message))).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 120_000);
});
