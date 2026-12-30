import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ENGINE_VERSION,
  GENERATED_GAME_ASSET_FILES,
  RACING2_CREATURES,
  RACING2_PLANES,
  RACING2_TAILORED,
  SPEC_VERSION,
  type CloudGameBundle,
  type CloudGenerationSnapshot,
  type GameSpec,
} from '@sparkade/shared';
import { archetypes, runtimeArchetypes } from '@sparkade/archetypes';
import type { GameDetail } from '../src/api';
import { defaultConfig } from '../../server/src/storage/config';
import {
  PortalRuntime,
  validatePortalBundle,
  type NativeCall,
  type PortalBootstrap,
  type PortalState,
} from '../src/portal-runtime';

function fixture() {
  const spec = JSON.parse(
    readFileSync('packages/generation/golden/golden-shooter.json', 'utf8'),
  ) as GameSpec;
  const meta: CloudGameBundle['meta'] = {
    id: 'g-test',
    status: 'ready',
    createdAt: '2026-09-20T00:00:00Z',
    archetype: spec.archetype,
    seed: spec.seed,
    engineVersion: ENGINE_VERSION,
    archetypeVersion: archetypes[spec.archetype].version,
    specVersion: SPEC_VERSION,
    title: 'Portal Test',
    tagline: 'Offline',
    sourcePrompt: 'a game',
    sourceKind: 'preset',
    hadPhoto: false,
    model: 'test',
    provider: 'mock',
    costUsd: 0,
    costBreakdown: [],
    priceSnapshot: {},
  };
  const bundle: CloudGameBundle = { spec, meta, manifest: { version: 1, assets: [] } };
  const snapshot: CloudGenerationSnapshot = {
    game: { ...meta, golden: false, jobId: 'j-test', cover: null, failure: null },
    job: {
      id: 'j-test',
      gameId: 'g-test',
      status: 'done',
      stage: 'done',
      detail: 'Ready',
      attempt: 1,
      createdAt: meta.createdAt,
      startedAt: meta.createdAt,
      finishedAt: meta.createdAt,
      promptText: 'A test game',
      sourceKind: 'preset',
      seed: spec.seed,
      idempotencyKey: 'portal-test',
      hasPhoto: false,
      costSoFarUsd: 0,
      error: undefined,
    },
    events: [],
  };
  return { snapshot, bundle };
}
async function setup() {
  const { snapshot, bundle } = fixture();
  let disk: PortalState | null = null;
  let installed: CloudGameBundle | null = null;
  let installFails = false;
  let blockInstall: Promise<void> | null = null;
  let registrationState = 'registered';
  let syncStatus = 200;
  const calls: Array<{ operation: string; args: Record<string, unknown> }> = [];
  const native: NativeCall = async <T>(
    operation: string,
    args: Record<string, unknown> = {},
  ): Promise<T> => {
    calls.push({ operation, args: structuredClone(args) });
    let result: unknown = {};
    if (operation === 'state.load') result = structuredClone(disk);
    if (operation === 'state.save') disk = structuredClone(args.state) as PortalState;
    if (operation === 'registration.cached' || operation === 'registration.status') {
      result = {
        state: registrationState,
        origin: 'https://sparkade.dev',
        displayCopy: { title: 'Portal Party', tagline: 'Welcome!' },
      };
    }
    if (operation === 'cloud') {
      const path = String(args.path);
      if (path === '/v1/sync' && syncStatus !== 200)
        result = { status: syncStatus, body: JSON.stringify({ error: 'Session expired' }) };
      else if (path === '/v1/sync')
        result = { status: 200, body: JSON.stringify({ cursor: 1, jobs: [snapshot] }) };
      else if (path.endsWith('/bundle')) result = { status: 200, body: JSON.stringify(bundle) };
      else if (path.endsWith('/cancel')) result = { status: 200, body: JSON.stringify(snapshot) };
      else if (path === '/v1/jobs') result = { status: 202, body: JSON.stringify(snapshot) };
      else if (path.startsWith('/v1/estimate'))
        result = { status: 200, body: JSON.stringify({ usd: 0.1, label: 'about $0.10' }) };
      else if (path === '/v1/transcribe')
        result = { status: 200, body: JSON.stringify({ text: 'My actual speech' }) };
      else throw new Error(`Unexpected cloud call ${path}`);
    }
    if (operation === 'game.install') {
      if (blockInstall) await blockInstall;
      if (installFails) throw new Error('Connection interrupted');
      installed = structuredClone(args.bundle) as CloudGameBundle;
    }
    if (operation === 'wifi.status')
      result = { connected: true, ssid: 'Office Guest', ip: '10.0.0.7', signal: 3 };
    if (operation === 'wifi.settings') result = true;
    if (operation === 'game.read') result = installed;
    if (operation === 'game.remove') installed = null;
    return result as T;
  };
  const config = defaultConfig();
  const bootstrap: PortalBootstrap = {
    version: 'test',
    buildCommit: null,
    settings: config,
    games: [],
  };
  const create = async () => {
    const r = new PortalRuntime(native, bootstrap, async () => {
      throw new Error('No golden fixture');
    });
    await r.initialize();
    return r;
  };
  return {
    runtime: await create(),
    create,
    calls,
    snapshot,
    bundle,
    failInstall: (value: boolean) => {
      installFails = value;
    },
    blockInstall: (promise: Promise<void>) => {
      blockInstall = promise;
    },
    setRegistration: (state: string) => {
      registrationState = state;
    },
    failSync: (status: number) => {
      syncStatus = status;
    },
    count: (operation: string, path?: string) =>
      calls.filter((c) => c.operation === operation && (!path || c.args.path === path)).length,
    getDisk: () => disk,
    getInstalled: () => installed,
  };
}

it('serves saved display copy at startup without waiting on cloud registration', async () => {
  const { runtime, calls } = await setup();
  expect(calls.filter((call) => call.operation.startsWith('registration.'))).toEqual([
    { operation: 'registration.cached', args: {} },
  ]);
  expect(await (await runtime.handle('/api/cloud/registration?cached=1')).json()).toMatchObject({
    displayCopy: { title: 'Portal Party', tagline: 'Welcome!' },
  });
  expect(calls.some((call) => call.operation === 'registration.status')).toBe(false);
  expect(await (await runtime.handle('/api/cloud/registration')).json()).toMatchObject({
    displayCopy: { title: 'Portal Party', tagline: 'Welcome!' },
  });
  expect(calls.some((call) => call.operation === 'registration.status')).toBe(true);
});

it('persists independent device settings and scores across offline restarts', async () => {
  const first = await setup(),
    second = await setup();
  await first.runtime.handle('/api/settings', {
    method: 'PUT',
    body: JSON.stringify({ input: { gamepad: { b9: 'START' } } }),
  });
  const rebooted = await first.create();
  expect((await (await rebooted.handle('/api/settings')).json()).input.gamepad).toEqual({
    b9: 'START',
  });
  expect((await (await second.runtime.handle('/api/settings')).json()).input.gamepad).toEqual({});
  expect(first.calls.filter((c) => c.operation === 'cloud')).toHaveLength(0);
});
it('does not announce a cloud-complete game as playable until installation commits', async () => {
  const test = await setup();
  let release!: () => void;
  test.blockInstall(
    new Promise<void>((resolve) => {
      release = resolve;
    }),
  );
  const events: string[] = [];
  test.runtime.subscribe('j-test', (event) => events.push(event.type));
  await test.runtime.sync();
  expect((await (await test.runtime.handle('/api/games')).json())[0].status).toBe('generating');
  expect(events).not.toContain('done');
  release();
  await test.runtime.settled();
  expect(events).toContain('done');
  const restarted = await test.create();
  expect((await (await restarted.handle('/api/games/g-test')).json()).spec).toEqual(
    test.bundle.spec,
  );
});
it('retries a failed download without creating or regenerating a cloud job', async () => {
  const test = await setup();
  test.failInstall(true);
  await test.runtime.sync();
  await test.runtime.settled();
  expect((await (await test.runtime.handle('/api/games')).json())[0].status).toBe('failed');
  test.failInstall(false);
  await test.runtime.handle('/api/games/g-test/retry', { method: 'POST' });
  await test.runtime.settled();
  expect((await (await test.runtime.handle('/api/games')).json())[0].status).toBe('ready');
  expect(
    test.calls.some((c) => c.args.path === '/v1/jobs' || String(c.args.path).endsWith('/retry')),
  ).toBe(false);
});
it('does not resurrect a game deleted during its download, including after reboot', async () => {
  const test = await setup();
  let release!: () => void;
  test.blockInstall(
    new Promise<void>((resolve) => {
      release = resolve;
    }),
  );
  await test.runtime.sync();
  await vi.waitFor(() => expect(test.calls.some((c) => c.operation === 'game.install')).toBe(true));
  await test.runtime.handle('/api/games/g-test', { method: 'DELETE' });
  release();
  await test.runtime.settled();
  const restarted = await test.create();
  await restarted.sync();
  await restarted.settled();
  expect(await (await restarted.handle('/api/games')).json()).toEqual([]);
  expect(test.getInstalled()).toBeNull();
});
it('saves and re-announces a polled job only when its cloud snapshot changes', async () => {
  const test = await setup();
  Object.assign(test.snapshot.job, { status: 'running', stage: 'building-assets' });
  const statuses: string[] = [];
  test.runtime.subscribe('j-test', (event) => {
    if (event.type !== 'feed') statuses.push(event.type);
  });
  const saves = () => test.calls.filter((c) => c.operation === 'state.save').length;
  await test.runtime.sync();
  await test.runtime.sync();
  await test.runtime.sync();
  expect(saves()).toBe(1);
  expect(statuses).toEqual(['progress']);
  test.snapshot.events = [
    {
      id: 1,
      jobId: 'j-test',
      gameId: 'g-test',
      attempt: 1,
      kind: 'progress',
      stage: 'building-assets',
      message: 'Key art',
      at: '2026-09-20T00:00:01Z',
    },
  ];
  await test.runtime.sync();
  expect(saves()).toBe(2);
  expect(statuses).toEqual(['progress', 'progress']);
});
describe('a cloud game that opens at level 1', () => {
  const asset = (role: 'keyArt' | 'platformerBoss', text: string) => ({
    role,
    filename: GENERATED_GAME_ASSET_FILES[role],
    mimeType: 'image/png' as const,
    width: 1,
    height: 1,
    model: 'mock',
    promptVersion: 'v1',
    promptSha256: 'a'.repeat(64),
    sha256: text.repeat(64).slice(0, 64),
  });
  /** A game being made, whose first level can be played already. */
  const opened = async () => {
    const test = await setup();
    Object.assign(test.snapshot.job, { status: 'running', stage: 'building-assets' });
    Object.assign(test.snapshot.game, { status: 'generating' });
    test.snapshot.early = { version: 'one', pending: ['platformerBoss'] };
    test.bundle.meta.earlyOpen = { playableAfterMs: 60_000, notReadyAtOpen: [] };
    test.bundle.manifest.assets = [asset('keyArt', 'a')];
    const said: string[] = [];
    test.runtime.subscribe('j-test', (event) =>
      said.push(event.type === 'done' && event.finishing ? 'open' : event.type),
    );
    const look = async (runtime = test.runtime) => {
      test.calls.length = 0;
      await runtime.sync();
      await runtime.settled();
    };
    const detail = async (runtime = test.runtime): Promise<GameDetail> =>
      (await runtime.handle('/api/games/g-test')).json() as Promise<GameDetail>;
    const finish = () => {
      Object.assign(test.snapshot.job, { status: 'done', stage: 'done' });
      delete test.snapshot.early;
      test.bundle.meta.earlyOpen = { ...test.bundle.meta.earlyOpen!, finishedAfterMs: 90_000 };
      test.bundle.manifest.assets = [asset('keyArt', 'a'), asset('platformerBoss', 'b')];
    };
    return { ...test, said, look, detail, finish };
  };

  it('is playable at once, takes on each later piece, and ends as the finished game', async () => {
    const test = await opened();
    await test.look();
    let detail = await test.detail();
    expect(detail.item).toMatchObject({ status: 'ready', title: 'Portal Test' });
    expect(detail.spec).toEqual(test.bundle.spec);
    expect(detail.job).toMatchObject({ status: 'running' });
    expect(detail.lateArt).toEqual({
      finishing: true,
      pending: ['platformerBoss'],
      versions: { keyArt: 'a'.repeat(12) },
    });
    // The play screen asks every few seconds: that never reads the file back
    // over the bridge, which shares a thread with drawing.
    expect(test.count('game.read')).toBe(0);

    // Nothing new: nothing is fetched or said again.
    await test.look();
    expect(test.count('cloud')).toBe(1);
    expect(test.count('game.install')).toBe(0);

    test.snapshot.early = { version: 'two', pending: ['platformerBoss'] };
    test.bundle.manifest.assets = [asset('keyArt', 'c')];
    await test.look();
    expect(test.count('game.install')).toBe(1);
    detail = await test.detail();
    expect(detail.lateArt?.versions).toEqual({ keyArt: 'c'.repeat(12) });

    test.finish();
    await test.look();
    detail = await test.detail();
    expect(detail.lateArt).toMatchObject({ finishing: false, pending: [] });
    expect(detail.assets.platformerBoss).toBe(true);
    expect(detail.job).toMatchObject({ status: 'done' });
    expect(test.said).toEqual(['progress', 'open', 'done']);
  });

  it('is still there after a restart without the cloud, and is finished later', async () => {
    const test = await opened();
    await test.look();
    test.failSync(503);
    const restarted = await test.create();
    await expect(restarted.sync()).rejects.toThrow();
    const detail = await test.detail(restarted);
    expect(detail.item.status).toBe('ready');
    expect(detail.lateArt?.finishing).toBe(true);
    test.failSync(200);
    test.finish();
    await test.look(restarted);
    expect((await test.detail(restarted)).lateArt?.finishing).toBe(false);
  });

  it('stays as it is when the cloud gives up on the rest', async () => {
    const test = await opened();
    await test.look();
    Object.assign(test.snapshot.job, {
      status: 'failed',
      stage: 'failed',
      error: { code: 'x', message: 'the cloud gave up', stage: 'failed' },
    });
    Object.assign(test.snapshot.game, {
      status: 'failed',
      failure: { code: 'x', message: 'the cloud gave up' },
    });
    await test.look();
    const detail = await test.detail();
    expect(detail.item.status).toBe('ready');
    expect(detail.item.failure).toBeUndefined();
    expect(detail.job).toMatchObject({ status: 'done' });
    expect(detail.job?.error).toBeUndefined();
    expect(detail.lateArt?.finishing).toBe(false);
    expect(test.said).toEqual(['progress', 'open', 'done']);
  });

  it('waits for the finished game when the offer will not install', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const test = await opened();
    test.failInstall(true);
    for (let poll = 0; poll < 5; poll++) await test.look();
    expect(test.count('game.install')).toBe(0); // given up after three
    expect((await test.detail()).item.status).toBe('generating');
    test.failInstall(false);
    test.finish();
    await test.look();
    expect((await test.detail()).item.status).toBe('ready');
    expect(test.said).not.toContain('failed');
    warn.mockRestore();
  });

  it('keeps an opened game playable when its finished version will not install', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const test = await opened();
    await test.look();
    test.finish();
    test.failInstall(true);
    for (let poll = 0; poll < 4; poll++) {
      await test.look();
      expect((await test.detail()).item.status).toBe('ready');
      expect((await test.detail()).lateArt?.finishing).toBe(true);
    }
    await test.look();
    expect((await test.detail()).item.status).toBe('ready');
    expect((await test.detail()).lateArt?.finishing).toBe(false);
    await test.look();
    expect(test.count('game.install')).toBe(0);
    expect(test.said).toEqual(['progress', 'open', 'done']);
    warn.mockRestore();
  });

  it('does not come back when it is deleted while it is opened', async () => {
    const test = await opened();
    let release!: () => void;
    test.blockInstall(new Promise<void>((resolve) => (release = resolve)));
    await test.runtime.sync();
    await vi.waitFor(() => expect(test.count('game.install')).toBe(1));
    await test.runtime.handle('/api/games/g-test', { method: 'DELETE' });
    release();
    await test.runtime.settled();
    await test.look();
    expect(await (await test.runtime.handle('/api/games')).json()).toEqual([]);
    expect(test.getInstalled()).toBeNull();
  });
});
describe('cloud polling', () => {
  // Each request wakes Sparkade's database; an idle kiosk must let it suspend.
  const runtimes: PortalRuntime[] = [];
  const start = async (test: Awaited<ReturnType<typeof setup>>) => {
    runtimes.push(test.runtime);
    test.runtime.start();
    await vi.waitFor(() => expect(test.count('cloud', '/v1/sync')).toBe(1));
  };
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    runtimes.splice(0).forEach((runtime) => runtime.stop());
    vi.useRealTimers();
  });

  it('syncs once at startup and then makes no cloud requests while idle', async () => {
    const test = await setup();
    await start(test);
    await vi.waitFor(() => expect(test.getInstalled()).not.toBeNull());
    await test.runtime.settled();
    const requests = test.count('cloud');
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(test.count('cloud')).toBe(requests);
    expect(test.count('registration.status')).toBe(0);
  });

  it('follows a building game every five seconds and stops once it fails', async () => {
    const test = await setup();
    Object.assign(test.snapshot.job, { status: 'running', stage: 'building-assets' });
    await start(test);
    await vi.advanceTimersByTimeAsync(5000);
    expect(test.count('cloud', '/v1/sync')).toBe(2);
    Object.assign(test.snapshot.job, { status: 'failed', stage: 'failed' });
    await vi.advanceTimersByTimeAsync(5000);
    expect(test.count('cloud', '/v1/sync')).toBe(3);
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(test.count('cloud', '/v1/sync')).toBe(3);
  });

  it('stops following a building game once a failed sync shows the kiosk was revoked', async () => {
    const test = await setup();
    Object.assign(test.snapshot.job, { status: 'running', stage: 'building-assets' });
    await start(test);
    test.failSync(401);
    test.setRegistration('revoked');
    await vi.advanceTimersByTimeAsync(5000);
    expect(test.count('registration.status')).toBe(1);
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(test.count('cloud', '/v1/sync')).toBe(2);
    expect(test.count('registration.status')).toBe(1);
  });

  it('keeps following a building game through an outage without rechecking every poll', async () => {
    const test = await setup();
    Object.assign(test.snapshot.job, { status: 'running', stage: 'building-assets' });
    await start(test);
    test.failSync(503);
    await vi.advanceTimersByTimeAsync(55_000);
    expect(test.count('cloud', '/v1/sync')).toBe(12);
    expect(test.count('registration.status')).toBe(1);
    test.failSync(200);
    await vi.advanceTimersByTimeAsync(5000);
    expect(test.count('cloud', '/v1/sync')).toBe(13);
  });

  it('picks up its games once pairing completes', async () => {
    const test = await setup();
    test.setRegistration('unregistered');
    const runtime = await test.create();
    runtimes.push(runtime);
    runtime.start();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(test.count('cloud')).toBe(0);
    test.setRegistration('registered');
    await runtime.handle('/api/cloud/registration');
    await vi.waitFor(() => expect(test.count('cloud', '/v1/sync')).toBe(1));
  });
});

it('reads Wi-Fi status and opens the Portal Wi-Fi screen without handling credentials', async () => {
  const { runtime, calls } = await setup();
  const status = await (await runtime.handle('/api/system/wifi/status')).json();
  expect(status).toEqual({
    connected: true,
    ssid: 'Office Guest',
    ip: '10.0.0.7',
    signal: 3,
    mock: false,
  });
  expect(await (await runtime.handle('/api/system/wifi/settings', { method: 'POST' })).json()).toBe(
    true,
  );
  // Only these two read/open operations exist; no network list or password crosses the bridge.
  expect(
    calls.filter((c) => c.operation.startsWith('wifi.')).map((c) => [c.operation, c.args]),
  ).toEqual([
    ['wifi.status', {}],
    ['wifi.settings', {}],
  ]);
});

it('uses the real cloud transcription operation and returns its text', async () => {
  const test = await setup();
  const form = new FormData();
  form.append('audio', new Blob(['recording'], { type: 'audio/webm' }), 'recording.webm');
  expect(
    await (await test.runtime.handle('/api/transcribe', { method: 'POST', body: form })).json(),
  ).toEqual({ text: 'My actual speech' });
  expect(test.calls.find((c) => c.operation === 'cloud')?.args).toMatchObject({
    path: '/v1/transcribe',
    method: 'POST',
    form: { file: { name: 'audio', mime: 'audio/webm' } },
  });
});
it('rejects incompatible bundles, asset path traversal and duplicate assets', () => {
  const { bundle } = fixture();
  expect(() => validatePortalBundle(bundle, 'g-test')).not.toThrow();
  expect(() =>
    validatePortalBundle(
      { ...bundle, meta: { ...bundle.meta, engineVersion: '999.0.0' } },
      'g-test',
    ),
  ).toThrow(/update/);
  const asset = {
    role: 'keyArt' as const,
    filename: 'key-art.png' as const,
    mimeType: 'image/png' as const,
    width: 480,
    height: 320,
    model: 'test',
    promptVersion: 'v1',
    promptSha256: 'a'.repeat(64),
    sha256: 'b'.repeat(64),
  };
  expect(() =>
    validatePortalBundle({ ...bundle, manifest: { version: 1, assets: [asset] } }, 'g-test'),
  ).not.toThrow();
  expect(() =>
    validatePortalBundle({ ...bundle, manifest: { version: 1, assets: [asset, asset] } }, 'g-test'),
  ).toThrow(/manifest/);
  // Roles a newer cloud added are dropped, so they are never downloaded.
  const future = { ...asset, role: 'futureThing', filename: 'future-thing.png' };
  expect(
    validatePortalBundle(
      {
        ...bundle,
        manifest: {
          version: 1,
          assets: [asset, future as unknown as typeof asset],
        },
      },
      'g-test',
    ).manifest.assets,
  ).toEqual([asset]);
  expect(() =>
    validatePortalBundle(
      {
        ...bundle,
        manifest: { version: 1, assets: [{ ...asset, filename: '../secret' as 'key-art.png' }] },
      },
      'g-test',
    ),
  ).toThrow(/manifest/);
});

/** The starter platformer as a platformer2 bundle, as the cloud would send one. */
function platformer2Bundle(base: CloudGameBundle): CloudGameBundle {
  const platformer = JSON.parse(
    readFileSync('packages/generation/golden/golden-platformer.json', 'utf8'),
  ) as GameSpec;
  return {
    ...base,
    spec: { ...platformer, archetype: 'platformer2' },
    meta: {
      ...base.meta,
      archetype: 'platformer2',
      archetypeVersion: runtimeArchetypes.platformer2.version,
    },
  } as unknown as CloudGameBundle;
}
const heroManifest = {
  role: 'platformer2HeroManifest',
  filename: 'platformer2-hero.json',
  mimeType: 'application/json',
  width: 1,
  height: 1,
  model: 'test',
  promptVersion: 'v1',
  promptSha256: 'a'.repeat(64),
  sha256: 'b'.repeat(64),
} as unknown as CloudGameBundle['manifest']['assets'][number];
const levelMusic = {
  ...heroManifest,
  role: 'platformer2MusicLevel',
  filename: 'platformer2-music-level.wav',
  mimeType: 'audio/wav',
} as unknown as CloudGameBundle['manifest']['assets'][number];

it('accepts a platformer2 bundle with its hero data and music, and no type it cannot run', () => {
  const { bundle } = fixture();
  const p2 = platformer2Bundle(bundle);
  expect(() => validatePortalBundle(p2, 'g-test')).not.toThrow();
  const assets = [heroManifest, levelMusic];
  expect(
    validatePortalBundle({ ...p2, manifest: { version: 1, assets } }, 'g-test').manifest.assets,
  ).toEqual(assets);
  // The platformer2 files belong to platformer2 games only.
  expect(() =>
    validatePortalBundle({ ...bundle, manifest: { version: 1, assets } }, 'g-test'),
  ).toThrow(/manifest/);
  const unknown = {
    ...p2,
    spec: { ...p2.spec, archetype: 'puzzle2' },
    meta: { ...p2.meta, archetype: 'puzzle2' },
  } as unknown as CloudGameBundle;
  expect(() => validatePortalBundle(unknown, 'g-test')).toThrow(
    'This game requires a Sparkade app update before installation.',
  );
});

it('names every game type it can play with each job, the same ones its bundle check accepts', async () => {
  const test = await setup();
  const form = new FormData();
  form.set('promptText', 'A ninja courier');
  form.set('idempotencyKey', 'key-1');
  form.set('sourceKind', 'typed');
  form.set('requestedArchetype', 'platformer');
  expect((await test.runtime.handle('/api/games', { method: 'POST', body: form })).status).toBe(
    200,
  );
  const call = test.calls.find((c) => c.args.path === '/v1/jobs')!;
  const sent = JSON.parse((call.args.form as { fields: { input: string } }).fields.input);
  expect(sent.requestedArchetype).toBe('platformer');
  expect(sent.playableArchetypes).toEqual([
    ...Object.keys(runtimeArchetypes),
    RACING2_PLANES,
    RACING2_TAILORED,
    RACING2_CREATURES,
  ]);
  expect(sent.playableArchetypes).toContain('platformer2');
  // And which of them it can open before they are finished.
  expect(sent.opensEarly).toEqual([
    'platformer2',
    'shooter2',
    'hshooter2',
    'racing2',
    'adventure2',
  ]);
});

it('names the game types it can play with an estimate too, in the text the native layer allows', async () => {
  const test = await setup();
  // CloudPolicy.cloudRequest (Java): photo, archetype and playable, plain commas.
  const allowed =
    /^\/v1\/estimate(?:\?(?:photo=[01]|archetype=[a-z]+|playable=[a-z][a-z0-9]{0,31}(?:,[a-z][a-z0-9]{0,31}){0,31})(?:&(?:photo=[01]|archetype=[a-z]+|playable=[a-z][a-z0-9]{0,31}(?:,[a-z][a-z0-9]{0,31}){0,31}))*)?$/;
  const playable = `playable=${[...Object.keys(runtimeArchetypes), RACING2_PLANES, RACING2_TAILORED, RACING2_CREATURES].join(',')}`;
  for (const [asked, sent] of [
    [
      '/api/generation/estimate?photo=1&archetype=platformer',
      `?photo=1&archetype=platformer&${playable}`,
    ],
    ['/api/generation/estimate', `?${playable}`],
  ] as const) {
    expect((await test.runtime.handle(asked)).status).toBe(200);
    const path = String(test.calls.at(-1)!.args.path);
    expect(path).toBe(`/v1/estimate${sent}`);
    expect(path).toMatch(allowed);
  }
});

it('installs a Platformer request the cloud made as platformer2, and lists it as that', async () => {
  const test = await setup();
  Object.assign(test.bundle, platformer2Bundle(test.bundle), {
    manifest: { version: 1, assets: [heroManifest, levelMusic] },
  });
  test.snapshot.game.archetype = 'platformer';
  await test.runtime.sync();
  await test.runtime.settled();
  expect(test.getInstalled()?.manifest.assets.map((asset) => asset.filename)).toEqual([
    'platformer2-hero.json',
    'platformer2-music-level.wav',
  ]);
  const [item] = await (await test.runtime.handle('/api/games')).json();
  expect(item).toMatchObject({ status: 'ready', archetype: 'platformer2' });
  const detail = await (await test.runtime.handle('/api/games/g-test')).json();
  expect(detail.spec.archetype).toBe('platformer2');
  expect(detail.assets).toMatchObject({
    platformer2HeroManifest: true,
    platformer2MusicLevel: true,
  });
});
