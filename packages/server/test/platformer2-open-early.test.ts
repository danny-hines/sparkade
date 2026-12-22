// platformer2 "open early" (platformer2.openEarly): the game is playable as
// soon as its hero and level 1 art exist; the rest is finished in the
// background and copied into the stored game as it lands. Mock mode, with
// chosen image calls held back by SPARKADE_MOCK_IMAGE_DELAY.
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameMetaFile, JobEvent, JobRecord } from '@sparkade/shared';
import { readGameAssetManifest } from '../src/assets/manifest';
import { platformer2OpensEarly } from '../src/pipeline/platformer2-settings';
import { GenerationRunner } from '../src/pipeline/runner';
import { SseHub } from '../src/pipeline/sse';
import { MockProvider } from '../src/providers/mock';
import { ConfigStore } from '../src/storage/config';
import { Db } from '../src/storage/db';
import { GameFiles } from '../src/storage/files';
import { COURIER, writeSyntheticLibrary } from './helpers/synthetic-body-library';

const cleanup: (() => void)[] = [];
beforeEach(() => {
  vi.stubEnv('SPARKADE_PROVIDER', 'mock');
  vi.stubEnv('SPARKADE_MOCK_FAST', '1');
  vi.stubEnv('SPARKADE_PLATFORMER2_GENERATION', '1');
  vi.stubEnv('SPARKADE_PLATFORMER2_OPEN_EARLY', '1');
  vi.stubEnv('SPARKADE_BODY_LIBRARY', '');
  vi.stubEnv('SPARKADE_MOCK_IMAGE_DELAY', '');
  vi.stubEnv('SPARKADE_MOCK_TEXT_DELAY', '');
  vi.stubEnv('SPARKADE_PLATFORMER2_OPEN_GRACE_MS', '');
});
afterEach(() => {
  while (cleanup.length) cleanup.pop()!();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function harness() {
  const root = mkdtempSync(join(tmpdir(), 'sparkade-p2-early-'));
  cleanup.push(() => rmSync(root, { recursive: true, force: true }));
  const db = new Db(root);
  cleanup.push(() => db.close());
  const files = new GameFiles(root);
  const hub = new SseHub();
  const runner = new GenerationRunner(db, files, new ConfigStore(root), hub);
  return { root, db, files, runner, hub };
}

/** A body library, so the hero is drawn (not the built-in mannequin). */
async function library(): Promise<string> {
  const dir = mkdtempSync(join(tmpdir(), 'sparkade-p2-early-library-'));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  // The default hero method redraws a plain mannequin body.
  return writeSyntheticLibrary(dir, [
    COURIER,
    { id: 'mannequin-01', name: 'Mannequin', keywords: ['mannequin'], outfit: '' },
  ]);
}

/** A stand-in photo (flat colours, never a real person). */
const photo = () =>
  sharp({ create: { width: 200, height: 240, channels: 3, background: '#7b4d34' } })
    .jpeg()
    .toBuffer();

async function start(h: ReturnType<typeof harness>, key: string) {
  const { jobId, gameId } = h.runner.createJob({
    promptText: 'A gardener bounces through an overgrown greenhouse, stomping giant weeds.',
    sourceKind: 'typed',
    requestedArchetype: 'platformer2',
    creationBrief: { version: 1, archetype: 'platformer' },
    photo: await photo(),
    idempotencyKey: key,
  });
  const events: JobEvent[] = [];
  h.hub.subscribe(jobId, (event) => events.push(event));
  return { jobId, gameId, events };
}

const until = (check: () => void, timeout = 120_000) =>
  vi.waitFor(check, { timeout, interval: 25 });

async function finished(db: Db, jobId: string): Promise<JobRecord> {
  await until(() => expect(['done', 'failed', 'canceled']).toContain(db.getJob(jobId)?.status));
  return db.getJob(jobId)!;
}

const roles = (files: GameFiles, gameId: string) =>
  readGameAssetManifest(join(files.gameDir(gameId), 'assets'))?.assets.map((a) => a.role) ?? [];
const meta = (files: GameFiles, gameId: string) =>
  JSON.parse(readFileSync(join(files.gameDir(gameId), 'meta.json'), 'utf8')) as GameMetaFile;

describe('the platformer2.openEarly setting', () => {
  it('is off by default and reads the environment over the config', () => {
    expect(platformer2OpensEarly({}, {})).toBe(false);
    expect(platformer2OpensEarly({ platformer2: { openEarly: true } }, {})).toBe(true);
    expect(
      platformer2OpensEarly(
        { platformer2: { openEarly: true } },
        { SPARKADE_PLATFORMER2_OPEN_EARLY: '0' },
      ),
    ).toBe(false);
    expect(() => platformer2OpensEarly({}, { SPARKADE_PLATFORMER2_OPEN_EARLY: 'maybe' })).toThrow();
  });
});

describe('a platformer2 job that opens early (mock)', () => {
  it('is playable while the later art is still being made, then gets it', async () => {
    // Level 2, level 3, the boss arena and the boss candidates arrive late.
    vi.stubEnv(
      'SPARKADE_MOCK_IMAGE_DELAY',
      'platformerBackdrop(Level[23]|Boss)=9000;platformer-boss=9000',
    );
    const h = harness();
    const { jobId, gameId, events } = await start(h, 'open-early');

    // Ready and playable, with the job still running.
    await until(() => expect(h.db.getGame(gameId)?.status).toBe('ready'));
    expect(h.db.getJob(jobId)?.status).toBe('running');
    expect(events.some((event) => event.type === 'done')).toBe(true);
    const early = roles(h.files, gameId);
    expect(early).toContain('platformer2HeroManifest');
    expect(early).toContain('keyArt');
    expect(early).toContain('platformerBackdropLevel1');
    expect(early).toContain('platformerEnemyWalker');
    expect(early).not.toContain('platformerBackdropLevel2');
    expect(early).not.toContain('platformerBoss');
    expect(meta(h.files, gameId).status).toBe('ready');
    expect(meta(h.files, gameId).earlyOpen?.notReadyAtOpen).toEqual([]);
    expect(meta(h.files, gameId).earlyOpen?.finishedAfterMs).toBeUndefined();
    // The stored game never holds the photo; staging still does, for the portraits.
    expect(existsSync(join(h.files.gameDir(gameId), 'photo.jpg'))).toBe(false);
    const late = h.runner.lateArt(gameId);
    expect(late?.finishing).toBe(true);
    expect(late?.pending).toEqual(
      expect.arrayContaining([
        'platformerBackdropLevel2',
        'platformerBackdropLevel3',
        'platformerBackdropBoss',
        'platformerBoss',
      ]),
    );
    expect(late?.pending).not.toContain('platformerBackdropLevel1');
    // No live "progress" event follows the "done" a client acted on.
    const doneAt = events.findIndex((event) => event.type === 'done');
    await finished(h.db, jobId);
    expect(events.slice(doneAt).some((event) => event.type === 'progress')).toBe(false);

    // Finished: everything is in the stored game and nothing is pending.
    const job = h.db.getJob(jobId)!;
    expect(job.status).toBe('done');
    expect(job.error).toBeUndefined();
    expect(h.db.getGame(gameId)?.status).toBe('ready');
    const final = roles(h.files, gameId);
    for (const role of [
      'platformerBackdropLevel2',
      'platformerBackdropLevel3',
      'platformerBackdropBoss',
      'platformerBoss',
      'storyBoss',
      'storyVictory',
      'storyDefeat',
    ])
      expect(final).toContain(role);
    expect(h.runner.lateArt(gameId)).toBeNull();
    const stored = meta(h.files, gameId);
    expect(stored.earlyOpen?.finishedAfterMs).toBeGreaterThanOrEqual(
      stored.earlyOpen!.playableAfterMs,
    );
    expect(stored.earlyOpen?.stopped).toBeUndefined();
    expect(existsSync(join(h.root, 'staging', jobId))).toBe(false);
    expect(h.db.getGame(gameId)?.costUsd).toBe(stored.costUsd);
  });

  it('opens with stand-in art when level 1 art is later than the grace period', async () => {
    vi.stubEnv('SPARKADE_PLATFORMER2_OPEN_GRACE_MS', '2500');
    vi.stubEnv('SPARKADE_MOCK_IMAGE_DELAY', 'platformer-enemy-[a-z]+-[A-Z]=9000');
    const h = harness();
    const { jobId, gameId } = await start(h, 'open-early-stand-in');
    await until(() => expect(h.db.getGame(gameId)?.status).toBe('ready'));
    expect(h.db.getJob(jobId)?.status).toBe('running');
    expect(roles(h.files, gameId)).not.toContain('platformerEnemyWalker');
    expect(meta(h.files, gameId).earlyOpen?.notReadyAtOpen).toEqual(['enemies']);
    expect(h.runner.lateArt(gameId)?.pending).toContain('platformerEnemyWalker');
    await finished(h.db, jobId);
    expect(roles(h.files, gameId)).toContain('platformerEnemyWalker');
  });

  it('copies each late piece into the stored game as it lands', async () => {
    vi.stubEnv(
      'SPARKADE_MOCK_IMAGE_DELAY',
      'platformerBackdropLevel2=7000;platformerBackdrop(Level3|Boss)=12000',
    );
    const h = harness();
    const { jobId, gameId } = await start(h, 'open-early-copies');
    await until(() => expect(h.db.getGame(gameId)?.status).toBe('ready'));
    await until(() => expect(roles(h.files, gameId)).toContain('platformerBackdropLevel2'));
    expect(h.db.getJob(jobId)?.status).toBe('running');
    expect(roles(h.files, gameId)).not.toContain('platformerBackdropLevel3');
    await until(() =>
      expect(h.runner.lateArt(gameId)?.pending).not.toContain('platformerBackdropLevel2'),
    );
    expect(h.runner.lateArt(gameId)?.pending).toContain('platformerBackdropLevel3');
    await finished(h.db, jobId);
  });

  it('opens on the hero’s first tries and makes the retry they wanted afterwards', async () => {
    // The second board's first try loses three frames: usable, one retry wanted.
    vi.stubEnv('SPARKADE_MOCK_HERO_FAIL', 'first-try');
    vi.stubEnv('SPARKADE_BODY_LIBRARY', await library());
    const h = harness();
    const { jobId, gameId } = await start(h, 'open-early-hero-second-pass');
    await finished(h.db, jobId);
    const heroEvents = h.db
      .generationEventsForJob(jobId)
      .map((e) => e.payload?.hero)
      .filter((tag) =>
        ['made', 'written', 'repair-start', 'repair-made', 'rewritten'].includes(String(tag)),
      );
    // First pass made and stored before the second pass begins.
    expect(heroEvents).toEqual(['made', 'written', 'repair-start', 'repair-made', 'rewritten']);
    const hero = meta(h.files, gameId).platformer2Hero!;
    expect(hero.outcome).toBe('generated');
    expect(hero.retries).toMatchObject({ wanted: 1, made: 1, skippedForTime: 0 });
    expect(h.db.getGame(gameId)?.status).toBe('ready');
    // The second pass made one more edit and none of the first tries again:
    // the sheet, this library's two boards and the one retry.
    const edits = h.db.usageForGame(gameId).filter((u) => /^image:hero-repaint:/.test(u.stage));
    expect(edits.map((u) => u.stage.replace('image:hero-repaint:', ''))).toEqual([
      'character-sheet',
      'run/try-0',
      'jump+idle/try-0',
      'jump+idle/try-1',
    ]);
  });

  it('with the setting off the same hero makes its retry before the game is ready', async () => {
    vi.stubEnv('SPARKADE_PLATFORMER2_OPEN_EARLY', '');
    vi.stubEnv('SPARKADE_MOCK_HERO_FAIL', 'first-try');
    vi.stubEnv('SPARKADE_BODY_LIBRARY', await library());
    const h = harness();
    const { jobId, gameId } = await start(h, 'open-early-off-hero');
    await finished(h.db, jobId);
    const tags = h.db.generationEventsForJob(jobId).map((e) => e.payload?.hero);
    expect(tags).not.toContain('repair-start');
    expect(meta(h.files, gameId).platformer2Hero!.retries).toMatchObject({ wanted: 1, made: 1 });
  });

  it('stores the enemies before their judge answers, so level 1 has them at the open', async () => {
    vi.stubEnv('SPARKADE_MOCK_IMAGE_DELAY', 'platformer-enemy-judge=8000');
    const h = harness();
    const { jobId, gameId } = await start(h, 'open-early-enemy-judge');
    await until(() => expect(h.db.getGame(gameId)?.status).toBe('ready'));
    expect(h.db.getJob(jobId)?.status).toBe('running');
    expect(meta(h.files, gameId).earlyOpen?.notReadyAtOpen).toEqual([]);
    expect(roles(h.files, gameId)).toEqual(
      expect.arrayContaining([
        'platformerEnemyWalker',
        'platformerEnemyChaser',
        'platformerEnemyFlyer',
        'platformerEnemyShooter',
      ]),
    );
    expect(h.runner.lateArt(gameId)?.pending).not.toContain('platformerEnemyWalker');
    await finished(h.db, jobId);
    expect(meta(h.files, gameId).platformerEnemyArt).toMatchObject({ mode: 'generated' });
  });

  it('with the setting off the game is ready only when the job is done', async () => {
    vi.stubEnv('SPARKADE_PLATFORMER2_OPEN_EARLY', '0');
    vi.stubEnv('SPARKADE_MOCK_IMAGE_DELAY', 'platformerBackdropLevel3=1500');
    const h = harness();
    const { jobId, gameId } = await start(h, 'open-early-off');
    let readyWhileRunning = false;
    await until(() => {
      const job = h.db.getJob(jobId);
      if (job?.status === 'running' && h.db.getGame(gameId)?.status === 'ready')
        readyWhileRunning = true;
      expect(['done', 'failed', 'canceled']).toContain(job?.status);
    });
    expect(readyWhileRunning).toBe(false);
    expect(h.db.getJob(jobId)?.status).toBe('done');
    expect(meta(h.files, gameId).earlyOpen).toBeUndefined();
    expect(h.runner.lateArt(gameId)).toBeNull();
  });

  it('a deleted game stops its background work and is not copied back', async () => {
    vi.stubEnv('SPARKADE_MOCK_IMAGE_DELAY', 'platformerBackdrop(Level[23]|Boss)=9000');
    const h = harness();
    const { jobId, gameId } = await start(h, 'open-early-delete');
    await until(() => expect(h.db.getGame(gameId)?.status).toBe('ready'));
    h.runner.cancelForGame(gameId);
    h.files.deleteGame(gameId);
    await finished(h.db, jobId);
    expect(h.db.getJob(jobId)?.status).toBe('canceled');
    await new Promise((resolve) => setTimeout(resolve, 800));
    expect(existsSync(h.files.gameDir(gameId))).toBe(false);
    expect(h.runner.lateArt(gameId)).toBeNull();
  });
});

describe('platformer2 music composed behind the art (mock)', () => {
  it('starts the art before a slow music pass and opens only with the music in', async () => {
    // Without recorded tracks; a game that has both opens before its notes.
    vi.stubEnv('SPARKADE_PLATFORMER2_MUSIC', 'composed');
    vi.stubEnv('SPARKADE_MOCK_TEXT_DELAY', '^music$=4000');
    const h = harness();
    const { jobId, gameId } = await start(h, 'music-behind-art');

    await until(() => expect(h.db.getGame(gameId)?.status).toBe('ready'));
    // The music call had answered before the game opened, and level art was
    // being painted before it answered.
    const stages = h.db.usageForGame(gameId).map((u) => u.stage);
    expect(stages).toContain('music');
    expect(stages.indexOf('image:platformerBackdropLevel1')).toBeGreaterThan(-1);
    expect(stages.indexOf('image:platformerBackdropLevel1')).toBeLessThan(stages.indexOf('music'));
    const game = JSON.parse(readFileSync(join(h.files.gameDir(gameId), 'game.json'), 'utf8'));
    expect(Object.keys(game.music.songs).length).toBeGreaterThan(0);

    expect((await finished(h.db, jobId)).status).toBe('done');
    expect(h.db.getGame(gameId)?.status).toBe('ready');
  }, 180_000);

  it('a late song that fails its checks is composed again before the game opens', async () => {
    vi.stubEnv('SPARKADE_PLATFORMER2_MUSIC', 'composed');
    const original = MockProvider.prototype.complete;
    let musicCalls = 0;
    vi.spyOn(MockProvider.prototype, 'complete').mockImplementation(async function (
      this: MockProvider,
      req,
    ) {
      const res = await original.call(this, req);
      if (!/music stage/i.test(req.system.slice(0, 400)) || musicCalls++ > 0) return res;
      // The first music answer is late and has no songs.
      await new Promise((resolve) => setTimeout(resolve, 3000));
      const answer = JSON.parse(res.text) as { music: { songs?: unknown } };
      delete answer.music.songs;
      return { ...res, text: JSON.stringify(answer) };
    });
    const h = harness();
    const { jobId, gameId } = await start(h, 'music-behind-art-repair');

    await until(() => expect(h.db.getGame(gameId)?.status).toBe('ready'));
    expect(musicCalls).toBeGreaterThan(1);
    const game = JSON.parse(readFileSync(join(h.files.gameDir(gameId), 'game.json'), 'utf8'));
    expect(Object.keys(game.music.songs).length).toBeGreaterThan(0);
    expect(h.db.repairEventsForGame(gameId).some((event) => event.owner === 'music')).toBe(true);
    expect((await finished(h.db, jobId)).status).toBe('done');
  }, 180_000);

  it('with open early off, the art still starts before a slow music pass', async () => {
    vi.stubEnv('SPARKADE_PLATFORMER2_OPEN_EARLY', '0');
    vi.stubEnv('SPARKADE_MOCK_TEXT_DELAY', '^music$=4000');
    const h = harness();
    const { jobId, gameId } = await start(h, 'music-behind-art-plain');

    expect((await finished(h.db, jobId)).status).toBe('done');
    const stages = h.db.usageForGame(gameId).map((u) => u.stage);
    expect(stages.indexOf('image:platformerBackdropLevel1')).toBeGreaterThan(-1);
    expect(stages.indexOf('image:platformerBackdropLevel1')).toBeLessThan(stages.indexOf('music'));
    const game = JSON.parse(readFileSync(join(h.files.gameDir(gameId), 'game.json'), 'utf8'));
    expect(Object.keys(game.music.songs).length).toBeGreaterThan(0);
    // The job's stage was not moved back to the spec passes by the late music.
    const progress = h.db
      .generationEventsForJob(jobId)
      .filter((event) => event.kind === 'progress')
      .map((event) => event.stage);
    expect(progress.lastIndexOf('writing-spec')).toBeLessThan(progress.indexOf('building-assets'));
  }, 180_000);
});

describe('a restart while an opened game is being finished', () => {
  it('closes the job and leaves the game playable', async () => {
    const h = harness();
    const make = async (key: string) =>
      h.runner.createJob(
        {
          promptText: 'A gardener bounces through an overgrown greenhouse.',
          sourceKind: 'typed',
          requestedArchetype: 'platformer2',
          creationBrief: { version: 1, archetype: 'platformer' },
          photo: await photo(),
          idempotencyKey: key,
        },
        { defer: true },
      );
    // One job cut off after its game was opened, one cut off before.
    const open = await make('restart-open');
    const plain = await make('restart-plain');
    for (const job of [open, plain]) h.db.updateJob(job.jobId, { status: 'running' });
    h.db.setGameStatus(open.gameId, 'ready');
    h.db.setGameStatus(plain.gameId, 'generating');
    const staging = join(h.root, 'staging', open.jobId);
    expect(existsSync(join(staging, 'photo.jpg'))).toBe(true);

    h.runner.reconcile();
    expect(h.db.getJob(open.jobId)?.status).toBe('done');
    expect(h.db.getGame(open.gameId)?.status).toBe('ready');
    expect(existsSync(staging)).toBe(false);
    expect(h.db.getJob(plain.jobId)?.status).toBe('failed');
    expect(h.db.getGame(plain.gameId)?.status).toBe('failed');
  });
});

describe('GameFiles.publishCopy', () => {
  it('publishes a whole copy, keeps staging, and leaves the photo out', () => {
    const h = harness();
    const staging = h.files.stagingFor('j1');
    writeFileSync(join(staging, 'game.json'), JSON.stringify({ archetype: 'platformer' }));
    writeFileSync(join(staging, 'meta.json'), '{"n":1}');
    writeFileSync(join(staging, 'photo.jpg'), 'private');
    writeFileSync(join(staging, 'partial.json'), '{}');
    h.files.publishCopy('j1', 'g1');
    const game = h.files.gameDir('g1');
    expect(readFileSync(join(game, 'meta.json'), 'utf8')).toBe('{"n":1}');
    expect(existsSync(join(game, 'photo.jpg'))).toBe(false);
    expect(existsSync(join(game, 'partial.json'))).toBe(false);
    expect(existsSync(join(staging, 'photo.jpg'))).toBe(true);
    // A second copy replaces the first as a whole.
    writeFileSync(join(game, 'stale.txt'), 'old');
    writeFileSync(join(staging, 'meta.json'), '{"n":2}');
    h.files.publishCopy('j1', 'g1');
    expect(readFileSync(join(game, 'meta.json'), 'utf8')).toBe('{"n":2}');
    expect(existsSync(join(game, 'stale.txt'))).toBe(false);
    expect(existsSync(join(h.root, 'staging', 'j1.next'))).toBe(false);
    expect(existsSync(join(h.root, 'staging', 'j1.previous'))).toBe(false);
  });
});
