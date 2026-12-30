// racing2 "open early" (racing2.openEarly): the game can be played as soon as
// race 1 can be raced; the skies of the later races, their songs, the cover and
// the story cards come while it is. As a cloud host's passes and as a local job.
// Mock provider throughout: no network, nothing paid.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  GENERATED_GAME_ASSET_FILES,
  RACING2_ART_ROLE,
  RACING2_MUSIC_ROLES,
  RACING2_PICTURE_ROLES,
  RACING2_SKY_ROLES,
  type GameMetaFile,
  type Racing2ArtManifest,
} from '@sparkade/shared';
import { readGameAssetManifest } from '../src/assets/manifest';
import type { ProviderTask } from '../src/pipeline/durable-pass';
import { executeProviderTask } from '../src/pipeline/durable-provider';
import { resolvedRacing2Settings } from '../src/pipeline/racing2-settings';
import { GenerationRunner } from '../src/pipeline/runner';
import { SseHub } from '../src/pipeline/sse';
import { ConfigStore, defaultConfig } from '../src/storage/config';
import { Db } from '../src/storage/db';
import { GameFiles } from '../src/storage/files';
import { runCloudPasses, type CloudWatch, type PassOutput } from '../testing/cloud-passes';

const cleanup: (() => void)[] = [];
afterEach(() => {
  while (cleanup.length) cleanup.pop()!();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
const tempDir = () => {
  const dir = mkdtempSync(join(tmpdir(), 'sparkade-r2-early-'));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};
const photo = () =>
  sharp({ create: { width: 200, height: 240, channels: 3, background: '#7b4d34' } })
    .jpeg()
    .toBuffer();
const inputs = {
  promptText: 'A baker enters the harbour town’s jet ski race.',
  sourceKind: 'typed' as const,
  requestedArchetype: 'racing2' as const,
};
const config = (openEarly: boolean) => ({
  ...defaultConfig(),
  racing2: resolvedRacing2Settings({ racing2: { openEarly } }, {}),
});
const roleOf = (task: ProviderTask): string =>
  task.kind === 'text' ? task.stage : task.request.role;
/** What race 1 does without. */
const later = (task: ProviderTask) =>
  (task.kind !== 'music' &&
    task.kind !== 'text' &&
    /sky-level[23]|cover|card|sad/.test(roleOf(task))) ||
  (task.kind === 'music' && roleOf(task) === 'level3');

const run = async (openEarly: boolean, watch: CloudWatch = {}, answer?: RegExp) =>
  runCloudPasses(
    config(openEarly),
    { ...inputs, photo: await photo(), idempotencyKey: `racing2-early-${openEarly}` },
    {
      dir: tempDir(),
      watch,
      ...(answer
        ? {
            answer: async (task: ProviderTask, gameId: string) => {
              if (answer.test(roleOf(task))) throw new Error('refused');
              return executeProviderTask(task, config(openEarly), gameId);
            },
          }
        : {}),
    },
  );
/** The stored game as a pass left it. */
const stored = ({ files, state }: Pick<PassOutput, 'files' | 'state'>) => {
  const read = <T>(name: string): T | null => {
    const raw = files[`games/${state.job!.gameId}/${name}`];
    return raw ? (JSON.parse(Buffer.from(raw, 'base64').toString()) as T) : null;
  };
  return {
    roles: (read<{ assets: { role: string }[] }>('assets/manifest.json')?.assets ?? []).map(
      ({ role }) => role,
    ),
    art: read<Racing2ArtManifest>(`assets/${GENERATED_GAME_ASSET_FILES[RACING2_ART_ROLE]}`),
    meta: read<GameMetaFile>('meta.json'),
  };
};

describe('a racing2 job as cloud passes that opens early (mock)', () => {
  it('offers the game once race 1 is whole, then with each later piece, then finished', async () => {
    const seen: (ReturnType<typeof stored> & { early: PassOutput['state']['early'] })[] = [];
    const { checkpoint, tasks } = await run(true, {
      hold: later,
      onPass: (output) =>
        seen.push({ ...stored(output), early: structuredClone(output.state.early) }),
    });
    const first = seen.findIndex(({ early }) => early);
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(seen.length - 3);
    for (const { roles } of seen.slice(0, first)) expect(roles).toEqual([]);

    // Race 1 whole: the racers, the place, its sky and its song.
    const { roles, art, early, meta } = seen[first]!;
    const {
      road: _road,
      wheels: _wheels,
      depths: _depths,
      // Only a city in the air has them.
      towers: _towers,
      ...pictures
    } = RACING2_PICTURE_ROLES;
    for (const role of [
      RACING2_ART_ROLE,
      ...Object.values(pictures),
      RACING2_SKY_ROLES.level1,
      RACING2_MUSIC_ROLES.level1,
      RACING2_MUSIC_ROLES.level2,
      RACING2_MUSIC_ROLES.boss,
    ])
      expect(roles, role).toContain(role);
    expect(roles).not.toContain('keyArt');
    expect(art!.things!.list.length).toBeGreaterThan(4);
    expect(art!.races.level1.sky.haze).toHaveLength(3);
    expect(art!.races.level2.sky).toBeUndefined();
    expect(art!.races.level3.sky).toBeUndefined();
    expect(art!.races.level2.seed).toBeGreaterThan(0);
    expect(early!.pending).toEqual(
      expect.arrayContaining([
        RACING2_SKY_ROLES.level2,
        RACING2_SKY_ROLES.level3,
        RACING2_MUSIC_ROLES.level3,
        'keyArt',
        'storyVictory',
      ]),
    );
    expect(early!.pending).not.toContain(RACING2_SKY_ROLES.level1);
    expect(meta!.earlyOpen).toMatchObject({ notReadyAtOpen: [] });
    expect(meta!.earlyOpen!.finishedAfterMs).toBeUndefined();

    // A race has its sky in the list as soon as the sky is there, and what was
    // there is never taken back.
    const offers = seen.slice(first, -1);
    offers.forEach((offer, n) => {
      for (const race of ['level2', 'level3'] as const)
        expect(!!offer.art!.races[race].sky, race).toBe(
          offer.roles.includes(RACING2_SKY_ROLES[race]),
        );
      const before = offers[n - 1];
      for (const role of before?.roles ?? []) expect(offer.roles).toContain(role);
      if (before && before.roles.length !== offer.roles.length)
        expect(offer.early!.version).not.toBe(before.early!.version);
    });
    expect(offers.some(({ art }) => !!art!.races.level2.sky !== !!art!.races.level3.sky)).toBe(
      true,
    );

    // The building screen is told once, and of each file no oftener than it changed.
    const { events } = checkpoint.state;
    expect(events.filter(({ message }) => /^Race 1 is ready/.test(message))).toHaveLength(1);
    expect(events.filter(({ kind }) => kind === 'complete')).toHaveLength(1);
    const told = (role: string) =>
      events.filter(({ kind, payload }) => kind === 'asset' && payload?.role === role);
    expect(told(RACING2_ART_ROLE).map(({ message }) => message.split(' ')[0])).toEqual([
      'First',
      'Finished',
    ]);
    expect(told(RACING2_SKY_ROLES.level2)).toHaveLength(1);
    expect(new Set(tasks.map(({ id }) => id)).size).toBe(tasks.length);

    const last = stored(checkpoint);
    expect(checkpoint.state.job?.status).toBe('done');
    expect(last.art!.races.level3.sky!.haze).toHaveLength(3);
    expect(last.meta!.earlyOpen!.finishedAfterMs).toBeGreaterThanOrEqual(
      last.meta!.earlyOpen!.playableAfterMs,
    );
  }, 150_000);

  it('is the same game, made with the same steps, as one that does not, which is never offered', async () => {
    const made = async (openEarly: boolean) => {
      let offered = false;
      const { checkpoint, tasks } = await run(openEarly, {
        onPass: (output) => (offered ||= !!output.state.early),
      });
      const { roles, art, meta } = stored(checkpoint);
      // The courses come from the title, which the mock model makes up each time.
      for (const race of Object.values(art!.races)) race.seed = 0;
      return {
        offered: offered || !!meta!.earlyOpen,
        game: { roles, art, asked: tasks.map((task) => `${task.kind}:${roleOf(task)}`).sort() },
      };
    };
    const [early, whole] = await Promise.all([made(true), made(false)]);
    expect(whole.offered).toBe(false);
    expect(early.offered).toBe(true);
    expect(early.game).toEqual(whole.game);
  }, 150_000);

  it('keeps race 1 to play when what comes later stops the attempt', async () => {
    let last: PassOutput | null = null;
    // Both the painter's card and the older picture in its place.
    await expect(
      run(true, { hold: later, onPass: (output) => (last = output) }, /card-victory|storyVictory/),
    ).rejects.toThrow(/job failed/);
    const { art, roles } = stored(last!);
    expect(roles).toContain(RACING2_ART_ROLE);
    expect(art!.races.level1.sky).toBeDefined();
    expect(last!.state.early).toBeDefined();
  }, 150_000);
});

describe('a local racing2 job that opens early (mock)', () => {
  it('is playable while the later races are still being painted, then gets them', async () => {
    vi.stubEnv('SPARKADE_PROVIDER', 'mock');
    vi.stubEnv('SPARKADE_MOCK_FAST', '1');
    vi.stubEnv('SPARKADE_RACING2_GENERATION', '1');
    vi.stubEnv('SPARKADE_RACING2_OPEN_EARLY', '1');
    vi.stubEnv('SPARKADE_MOCK_IMAGE_DELAY', 'racing2-sky-level[23]=6000;racing2-card=6000');
    const root = tempDir();
    const db = new Db(root);
    cleanup.push(() => db.close());
    const files = new GameFiles(root);
    const runner = new GenerationRunner(db, files, new ConfigStore(root), new SseHub());
    const { jobId, gameId } = runner.createJob({
      ...inputs,
      photo: await photo(),
      idempotencyKey: 'racing2-early-local',
    });
    const until = (check: () => void) => vi.waitFor(check, { timeout: 60_000, interval: 25 });
    const dir = join(files.gameDir(gameId), 'assets');
    const roles = () => readGameAssetManifest(dir)!.assets.map(({ role }) => role as string);
    const art = () =>
      JSON.parse(
        readFileSync(join(dir, GENERATED_GAME_ASSET_FILES[RACING2_ART_ROLE]), 'utf8'),
      ) as Racing2ArtManifest;

    await until(() => expect(db.getGame(gameId)?.status).toBe('ready'));
    expect(db.getJob(jobId)?.status).toBe('running');
    expect(roles()).toEqual(
      expect.arrayContaining([RACING2_ART_ROLE, RACING2_MUSIC_ROLES.level1, 'racing2Racers']),
    );
    expect(art().races.level2.sky).toBeUndefined();
    expect(runner.lateArt(gameId)?.pending).toEqual(
      expect.arrayContaining([RACING2_SKY_ROLES.level2, 'storyVictory']),
    );

    await until(() => expect(db.getJob(jobId)?.status).toBe('done'));
    expect(runner.lateArt(gameId)).toBeNull();
    expect(art().races.level2.sky).toBeDefined();
    expect(art().races.level3.sky).toBeDefined();
    expect(roles()).toEqual(
      expect.arrayContaining(['keyArt', 'storyVictory', ...Object.values(RACING2_MUSIC_ROLES)]),
    );
    expect(files.readMeta(gameId)?.earlyOpen?.finishedAfterMs).toBeGreaterThan(0);
  }, 90_000);
});
