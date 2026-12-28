// A cabinet's cloud game that can be played before it is finished: the cloud
// offers it (`snapshot.early`) once level 1 is whole, the cabinet installs it,
// keeps it up to date, and ends with the finished game. Fake cloud: no
// network, nothing paid.
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadGolden } from '@sparkade/generation';
import { runtimeArchetypes } from '@sparkade/archetypes';
import {
  ENGINE_VERSION,
  GENERATED_GAME_ASSET_FILES,
  SPEC_VERSION,
  type CloudGenerationSnapshot,
  type GameMetaFile,
  type JobEvent,
} from '@sparkade/shared';
import { CloudGenerationClient } from '../src/cloud/generation-client';
import { SseHub } from '../src/pipeline/sse';
import { Db } from '../src/storage/db';
import { GameFiles } from '../src/storage/files';

const JOB = 'j-early';
const GAME = 'g-early';
type Role = 'keyArt' | 'platformerBackdropLevel1' | 'platformerBackdropLevel2' | 'platformerBoss';
const FILES: Record<Role, string> = {
  keyArt: GENERATED_GAME_ASSET_FILES.keyArt,
  platformerBackdropLevel1: GENERATED_GAME_ASSET_FILES.platformerBackdropLevel1,
  platformerBackdropLevel2: GENERATED_GAME_ASSET_FILES.platformerBackdropLevel2,
  platformerBoss: GENERATED_GAME_ASSET_FILES.platformerBoss,
};
const LEVEL_1: Role[] = ['keyArt', 'platformerBackdropLevel1'];

const cleanup: Array<() => void> = [];
afterEach(() => {
  for (const fn of cleanup.splice(0).reverse()) fn();
  vi.restoreAllMocks();
});

/** What the cloud has of the game, and what it says about it. */
function cloud() {
  const art = new Map<Role, Buffer>(LEVEL_1.map((role) => [role, Buffer.from(`${role} one`)]));
  const fake = {
    status: 'running' as CloudGenerationSnapshot['job']['status'],
    early: null as CloudGenerationSnapshot['early'] | null,
    earlyOpen: { playableAfterMs: 60_000, notReadyAtOpen: [] } as GameMetaFile['earlyOpen'],
    art,
    offline: false,
    costUsd: 0.5,
    /** Files that arrive damaged. */
    damaged: new Set<string>(),
    /** Every request since the last look. */
    asked: [] as string[],
    onRequest: null as ((path: string) => void | Promise<void>) | null,
    offer(version: string, pending: string[]) {
      fake.early = { version, pending };
    },
    finish() {
      for (const role of Object.keys(FILES) as Role[])
        if (!art.has(role)) art.set(role, Buffer.from(`${role} one`));
      fake.status = 'done';
      fake.early = null;
      fake.earlyOpen = { ...fake.earlyOpen!, finishedAfterMs: 90_000 };
    },
    snapshot(): CloudGenerationSnapshot {
      const at = '2026-12-21T00:00:00.000Z';
      return {
        game: {
          id: GAME,
          title: 'A game in the making',
          tagline: '',
          archetype: 'platformer',
          status:
            fake.status === 'done' ? 'ready' : fake.status === 'failed' ? 'failed' : 'generating',
          createdAt: at,
          golden: false,
          jobId: JOB,
          costUsd: fake.costUsd,
          cover: null,
          failure: fake.status === 'failed' ? { code: 'x', message: 'the cloud gave up' } : null,
          engineVersion: ENGINE_VERSION,
          archetypeVersion: '1.0.0',
        },
        job: {
          id: JOB,
          gameId: GAME,
          status: fake.status,
          stage: fake.status === 'done' ? 'done' : 'building-assets',
          detail: 'Painting',
          attempt: 1,
          createdAt: at,
          startedAt: at,
          promptText: 'a moon garden',
          sourceKind: 'voice',
          seed: 1,
          idempotencyKey: 'early-1',
          hasPhoto: false,
          costSoFarUsd: fake.costUsd,
          ...(fake.status === 'failed'
            ? { error: { code: 'x', message: 'the cloud gave up', stage: 'failed' } }
            : {}),
        },
        events: [],
        ...(fake.early ? { early: fake.early } : {}),
      } as unknown as CloudGenerationSnapshot;
    },
    bundle() {
      return {
        meta: {
          id: GAME,
          status: 'ready',
          engineVersion: ENGINE_VERSION,
          archetypeVersion: runtimeArchetypes.platformer2.version,
          specVersion: SPEC_VERSION,
          archetype: 'platformer2',
          title: 'Moon Garden',
          tagline: 'Grow the light',
          createdAt: '2026-12-21T00:00:00.000Z',
          costUsd: fake.costUsd,
          ...(fake.earlyOpen ? { earlyOpen: fake.earlyOpen } : {}),
        },
        spec: { ...loadGolden('platformer'), archetype: 'platformer2' },
        manifest: {
          version: 1,
          assets: [...art].map(([role, bytes]) => ({
            role,
            filename: FILES[role],
            mimeType: 'image/png',
            width: 1,
            height: 1,
            model: 'mock',
            promptVersion: 'v1',
            promptSha256: 'a'.repeat(64),
            sha256: createHash('sha256').update(bytes).digest('hex'),
          })),
        },
      };
    },
    fetch: (async (url) => {
      const path = new URL(String(url)).pathname;
      if (fake.offline) throw new TypeError('fetch failed');
      if (path === '/api/generation/session')
        return Response.json({
          origin: 'https://generation.example',
          token: 'session',
          expiresAt: Date.now() + 300_000,
        });
      fake.asked.push(path);
      await fake.onRequest?.(path);
      if (path === '/v1/sync') return Response.json({ cursor: 1, jobs: [fake.snapshot()] });
      if (path.endsWith('/cancel')) return Response.json(fake.snapshot());
      if (path.endsWith('/bundle')) return Response.json(fake.bundle());
      const name = path.split('/').at(-1)!;
      const role = (Object.keys(FILES) as Role[]).find((key) => FILES[key] === name);
      const bytes = role && art.get(role);
      if (!bytes) return Response.json({ error: 'no such file' }, { status: 404 });
      return new Response(new Uint8Array(fake.damaged.has(name) ? Buffer.from('cut off') : bytes));
    }) as typeof fetch,
  };
  return fake;
}

function cabinet(fake: ReturnType<typeof cloud>) {
  const dir = mkdtempSync(join(tmpdir(), 'sparkade-early-'));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  const db = new Db(dir);
  cleanup.push(() => db.close());
  const files = new GameFiles(dir);
  const events: JobEvent[] = [];
  const boot = () => {
    const hub = new SseHub();
    hub.subscribe(JOB, (event) => events.push(event));
    const client = new CloudGenerationClient(
      'https://portal.example',
      () => 'device-token',
      db,
      files,
      hub,
      fake.fetch,
    );
    cleanup.push(() => client.stop());
    return client;
  };
  const assets = (folder = files.gameDir(GAME)) =>
    existsSync(join(folder, 'assets')) ? readdirSync(join(folder, 'assets')).sort() : [];
  return {
    db,
    files,
    events,
    boot,
    assets,
    /** One look at the cloud, with whatever it sets off. */
    look: async (client: CloudGenerationClient) => {
      fake.asked.length = 0;
      await client.sync();
      await client.settled();
    },
    said: () =>
      events.map((event) => (event.type === 'done' && event.finishing ? 'open' : event.type)),
    staging: () => existsSync(join(files.stagingDir, JOB)),
  };
}
const withManifest = (roles: Role[]) =>
  [...roles.map((role) => FILES[role]), 'manifest.json'].sort();

describe('a cloud game that opens at level 1 on a cabinet', () => {
  it('is playable at once, takes on each later piece, and ends as the finished game', async () => {
    const fake = cloud();
    const box = cabinet(fake);
    const client = box.boot();
    await box.look(client);
    expect(box.db.getGame(GAME)?.status).toBe('generating');
    expect(client.lateArt(GAME)).toBeNull();

    fake.offer('one', ['platformerBackdropLevel2', 'platformerBoss']);
    await box.look(client);
    expect(box.db.getGame(GAME)).toMatchObject({
      status: 'ready',
      archetype: 'platformer2',
      title: 'Moon Garden',
    });
    expect(box.db.getJob(JOB)?.status).toBe('running');
    expect(box.assets()).toEqual(withManifest(LEVEL_1));
    expect(client.lateArt(GAME)).toEqual({
      finishing: true,
      pending: ['platformerBackdropLevel2', 'platformerBoss'],
    });
    expect(client.state(JOB)).toMatchObject({ installed: false, opened: { version: 'one' } });

    // Nothing new: nothing is fetched, nothing is said again.
    await box.look(client);
    expect(fake.asked).toEqual(['/v1/sync']);
    // The list keeps the title the game came with.
    expect(box.db.getGame(GAME)?.title).toBe('Moon Garden');

    // Level 2 lands: only that is downloaded.
    fake.art.set('platformerBackdropLevel2', Buffer.from('level two'));
    fake.costUsd = 0.6;
    fake.offer('two', ['platformerBoss']);
    await box.look(client);
    expect(box.db.getGame(GAME)?.costUsd).toBe(0.6);
    expect(fake.asked).toEqual([
      '/v1/sync',
      `/v1/jobs/${JOB}/bundle`,
      `/v1/jobs/${JOB}/assets/${FILES.platformerBackdropLevel2}`,
    ]);
    expect(box.assets()).toEqual(withManifest([...LEVEL_1, 'platformerBackdropLevel2']));
    expect(client.lateArt(GAME)?.pending).toEqual(['platformerBoss']);

    fake.costUsd = 0.7;
    fake.finish();
    await box.look(client);
    // What the pieces made behind the player cost is in the list as well.
    expect(box.db.getGame(GAME)?.costUsd).toBe(0.7);
    expect(fake.asked).toEqual([
      '/v1/sync',
      `/v1/jobs/${JOB}/bundle`,
      `/v1/jobs/${JOB}/assets/${FILES.platformerBoss}`,
    ]);
    expect(box.assets()).toEqual(withManifest(Object.keys(FILES) as Role[]));
    expect(box.db.getJob(JOB)?.status).toBe('done');
    expect(box.db.getGame(GAME)?.status).toBe('ready');
    expect(client.lateArt(GAME)).toBeNull();
    expect(client.state(JOB)).toMatchObject({ installed: true });
    expect(client.state(JOB)?.opened).toBeUndefined();
    expect(box.files.readMeta(GAME)?.earlyOpen?.finishedAfterMs).toBe(90_000);
    expect(box.staging()).toBe(false);
    // Whoever follows the job hears of it twice: playable, then finished.
    expect(box.said()).toEqual(['progress', 'open', 'done']);
  });

  it('shares the files of the opened game with the download folder, and never writes over them', async () => {
    const fake = cloud();
    const box = cabinet(fake);
    const client = box.boot();
    fake.offer('one', ['platformerBoss']);
    await box.look(client);
    const inGame = join(box.files.gameDir(GAME), 'assets', FILES.keyArt);
    expect(statSync(inGame).nlink).toBe(2);
    const before = statSync(inGame).ino;
    // The same role is made again: the new file replaces it whole.
    fake.art.set('keyArt', Buffer.from('keyArt, better'));
    fake.offer('two', ['platformerBoss']);
    await box.look(client);
    expect(statSync(inGame).ino).not.toBe(before);
    expect(statSync(inGame).size).toBe('keyArt, better'.length);
  });

  it('waits for the finished game when the offer does not arrive whole', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fake = cloud();
    const box = cabinet(fake);
    const client = box.boot();
    fake.offer('one', ['platformerBoss']);
    fake.damaged.add(FILES.keyArt);
    for (let poll = 0; poll < 5; poll++) await box.look(client);
    expect(box.db.getGame(GAME)?.status).toBe('generating');
    expect(box.db.getJob(JOB)?.status).toBe('running');
    // It gives this version up after three tries: a cabinet does not hammer the cloud.
    expect(fake.asked).toEqual(['/v1/sync']);
    // The next version is a new chance.
    fake.damaged.clear();
    fake.offer('two', ['platformerBoss']);
    await box.look(client);
    expect(box.db.getGame(GAME)?.status).toBe('ready');
    fake.finish();
    await box.look(client);
    expect(box.db.getJob(JOB)?.status).toBe('done');
    expect(box.said()).toEqual(['progress', 'open', 'done']);
  });

  it('stays playable without the cloud, and through a restart, until the rest is there', async () => {
    const fake = cloud();
    const box = cabinet(fake);
    fake.offer('one', ['platformerBoss']);
    const first = box.boot();
    await box.look(first);
    fake.offline = true;
    await expect(first.sync()).rejects.toThrow();
    expect(box.db.getGame(GAME)?.status).toBe('ready');
    first.stop();

    // The restart, with the clean-up every start does.
    expect(box.db.closeInterruptedOpenJobs()).toEqual([]);
    box.db.reconcileInterruptedJobs();
    const second = box.boot();
    expect(box.db.getGame(GAME)?.status).toBe('ready');
    expect(box.db.getJob(JOB)?.status).toBe('running');
    expect(second.state(JOB)?.installed).toBeFalsy();
    expect(second.lateArt(GAME)?.pending).toEqual(['platformerBoss']);

    fake.offline = false;
    fake.finish();
    await box.look(second);
    expect(second.state(JOB)?.installed).toBe(true);
    // What was here already was not downloaded again.
    expect(fake.asked).not.toContain(`/v1/jobs/${JOB}/assets/${FILES.keyArt}`);
    expect(box.assets()).toEqual(withManifest(Object.keys(FILES) as Role[]));
  });

  it('keeps the game as it is when the cloud gives up on the rest', async () => {
    for (const status of ['failed', 'canceled'] as const) {
      const fake = cloud();
      const box = cabinet(fake);
      const client = box.boot();
      fake.offer('one', ['platformerBoss']);
      await box.look(client);
      fake.status = status;
      await box.look(client);
      expect(box.db.getGame(GAME)?.status, status).toBe('ready');
      expect(box.db.getGame(GAME)?.failure ?? null, status).toBeNull();
      expect(box.db.getJob(JOB), status).toMatchObject({
        status: 'done',
        detail: 'Ready to play (some art was not finished)',
      });
      expect(client.lateArt(GAME), status).toBeNull();
      expect(box.staging(), status).toBe(false);
      expect(box.said(), status).toEqual(['progress', 'open', 'done']);
      await box.look(client);
      expect(box.db.getGame(GAME)?.status, status).toBe('ready');
    }
  });

  it('keeps an opened game playable when its finished version will not download', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fake = cloud();
    const box = cabinet(fake);
    const client = box.boot();
    fake.offer('one', ['platformerBackdropLevel2', 'platformerBoss']);
    await box.look(client);
    fake.finish();
    fake.damaged.add(FILES.platformerBoss);
    for (let poll = 1; poll <= 4; poll++) {
      await box.look(client);
      expect(box.db.getGame(GAME)?.status).toBe('ready');
      expect(box.db.getJob(JOB)?.status).toBe('running');
    }
    await box.look(client);
    expect(box.db.getJob(JOB)).toMatchObject({
      status: 'done',
      detail: 'Ready to play (some art was not finished)',
    });
    expect(box.assets()).toEqual(withManifest(LEVEL_1));
    expect(box.said()).not.toContain('failed');
    // And then it is left alone.
    await box.look(client);
    expect(fake.asked).toEqual(['/v1/sync']);
  });

  it('never brings back a game deleted while it is opened', async () => {
    const fake = cloud();
    const box = cabinet(fake);
    const client = box.boot();
    fake.offer('one', ['platformerBoss']);
    let gone: Promise<void> | null = null;
    fake.onRequest = async (path) => {
      if (!path.endsWith(FILES.keyArt)) return;
      fake.onRequest = null;
      gone = client.cancelForGame(GAME);
      await gone;
      box.files.deleteGame(GAME);
      box.db.deleteGame(GAME);
    };
    await box.look(client);
    expect(gone).not.toBeNull();
    expect(box.staging()).toBe(false);
    for (let poll = 0; poll < 2; poll++) await box.look(client);
    expect(box.db.getGame(GAME)).toBeNull();
    expect(existsSync(box.files.gameDir(GAME))).toBe(false);
    fake.finish();
    await box.look(client);
    expect(box.db.getGame(GAME)).toBeNull();
    expect(existsSync(box.files.gameDir(GAME))).toBe(false);
  });

  it('installs the finished game as before when none was offered', async () => {
    const fake = cloud();
    fake.earlyOpen = undefined;
    const box = cabinet(fake);
    const client = box.boot();
    await box.look(client);
    fake.finish();
    fake.earlyOpen = undefined;
    await box.look(client);
    expect(box.db.getJob(JOB)?.status).toBe('done');
    expect(client.state(JOB)).toMatchObject({ installed: true });
    expect(box.said()).toEqual(['progress', 'progress', 'done']);
  });
});
