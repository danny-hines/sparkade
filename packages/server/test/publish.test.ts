// Atomic-publish behavior: a game in staging is NEVER visible as Ready; only
// the atomic rename publishes it; a discarded staging dir leaves no trace.
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runtimeArchetypes } from '@sparkade/archetypes';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Db } from '../src/storage/db';
import { GameFiles, reconcileGames, seedBuiltInGames, seedGoldenGames } from '../src/storage/files';
import { generatedAssetForRole, readGameAssetManifest } from '../src/assets/manifest';
import { securityScan, validateGameSchema } from '../src/pipeline/validate';
import { ensureDir, repoRoot } from '../src/util';

let dir: string;
let db: Db;
let files: GameFiles;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'sparkade-test-'));
  db = new Db(dir);
  files = new GameFiles(dir);
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

const FAKE_SPEC = JSON.stringify({
  specVersion: 1,
  archetype: 'platformer',
  seed: 1,
  meta: { title: 'Test Game', tagline: 'testing' },
  palette: new Array(16).fill('#123456'),
  sprites: { custom: {}, assign: { hero: 'lib:hero_squire', boss: 'lib:boss_titan' } },
});

const FAKE_META = (id: string) =>
  JSON.stringify({
    id,
    status: 'ready',
    createdAt: new Date().toISOString(),
    archetype: 'platformer',
    seed: 1,
    engineVersion: '1.0.0',
    archetypeVersion: '1.0.0',
    specVersion: 1,
    title: 'Test Game',
    tagline: 'testing',
    sourcePrompt: 'x',
    sourceKind: 'preset',
    hadPhoto: false,
    model: 'mock',
    provider: 'mock',
    costUsd: 0,
    costBreakdown: [],
    priceSnapshot: {},
  });

describe('atomic publish', () => {
  it('staging content is never visible in games/ before publish', () => {
    const staging = files.stagingFor('job1');
    writeFileSync(join(staging, 'game.json'), FAKE_SPEC);
    writeFileSync(join(staging, 'meta.json'), FAKE_META('game1'));
    ensureDir(join(staging, 'assets'));
    // not published: the game dir must not exist, and reconciliation must not index it
    expect(existsSync(files.gameDir('game1'))).toBe(false);
    reconcileGames(files, db);
    expect(db.getGame('game1')).toBeNull();
  });

  it('publish renames staging in one step and strips raw and retry-only private assets', () => {
    const staging = files.stagingFor('job2');
    writeFileSync(join(staging, 'game.json'), FAKE_SPEC);
    writeFileSync(join(staging, 'meta.json'), FAKE_META('game2'));
    writeFileSync(join(staging, 'photo.jpg'), Buffer.from([0xff, 0xd8])); // privacy: must not survive
    const assets = ensureDir(join(staging, 'assets'));
    const platformerReference = join(assets, '.platformer-player-reference.png');
    const platformerReferenceMeta = `${platformerReference}.json`;
    writeFileSync(platformerReference, Buffer.from('retry reference'));
    writeFileSync(platformerReferenceMeta, '{}');
    expect(existsSync(platformerReference)).toBe(true);
    expect(existsSync(platformerReferenceMeta)).toBe(true);

    files.publish('job2', 'game2');

    expect(existsSync(join(files.gameDir('game2'), 'game.json'))).toBe(true);
    expect(existsSync(join(files.gameDir('game2'), 'photo.jpg'))).toBe(false);
    expect(
      existsSync(join(files.gameDir('game2'), 'assets', '.platformer-player-reference.png')),
    ).toBe(false);
    expect(
      existsSync(join(files.gameDir('game2'), 'assets', '.platformer-player-reference.png.json')),
    ).toBe(false);
    expect(existsSync(staging)).toBe(false);
    expect(
      JSON.parse(readFileSync(join(files.gameDir('game2'), 'game.json'), 'utf8')).meta.title,
    ).toBe('Test Game');
  });

  it('reconciliation indexes published games and drops rows whose files vanished', () => {
    const staging = files.stagingFor('job3');
    writeFileSync(join(staging, 'game.json'), FAKE_SPEC);
    writeFileSync(join(staging, 'meta.json'), FAKE_META('game3'));
    files.publish('job3', 'game3');
    reconcileGames(files, db);
    expect(db.getGame('game3')?.status).toBe('ready');
    // delete files behind the DB's back → row disappears on next reconcile
    rmSync(files.gameDir('game3'), { recursive: true, force: true });
    reconcileGames(files, db);
    expect(db.getGame('game3')).toBeNull();
  });

  it('engine major-version mismatch surfaces needs-migration, never silent reinterpretation', () => {
    const staging = files.stagingFor('job4');
    writeFileSync(join(staging, 'game.json'), FAKE_SPEC);
    writeFileSync(
      join(staging, 'meta.json'),
      FAKE_META('game4').replace('"engineVersion":"1.0.0"', '"engineVersion":"0.9.0"'),
    );
    files.publish('job4', 'game4');
    reconcileGames(files, db);
    expect(db.getGame('game4')?.status).toBe('needs-migration');
  });

  it('discardStaging leaves no trace (cancel / power-loss cleanup)', () => {
    const staging = files.stagingFor('job5');
    writeFileSync(join(staging, 'photo.jpg'), Buffer.from([1]));
    files.discardStaging('job5');
    expect(existsSync(staging)).toBe(false);
  });
});

describe('playable golden seeding', () => {
  it('publishes all six complete golden games, including the Fighter and Racing art packs', () => {
    seedGoldenGames(files, db, {
      platformer: '1.0.0',
      shooter: '1.0.0',
      adventure: '1.0.0',
      hshooter: '1.0.0',
      fighter: '1.0.0',
      racing: '1.0.0',
    });

    for (const archetype of [
      'fighter',
      'platformer',
      'shooter',
      'adventure',
      'hshooter',
      'racing',
    ]) {
      expect(db.getGame(`golden-${archetype}`)?.status).toBe('ready');
      expect(existsSync(join(files.gameDir(`golden-${archetype}`), 'game.json'))).toBe(true);
    }
    expect(
      existsSync(join(files.gameDir('golden-fighter'), 'assets', 'fighter-player-atlas.png')),
    ).toBe(true);
    const racingAssets = join(files.gameDir('golden-racing'), 'assets');
    for (const role of [
      'keyArt',
      'storyIntro',
      'storyBoss',
      'storyVictory',
      'storyDefeat',
      'generatedPortrait',
      'generatedPortraitDefeat',
      'racingCraftPlayer',
      'racingCraftRival1',
      'racingCraftRival2',
      'racingCraftRival3',
      'racingCraftRival4',
      'racingPanorama1',
      'racingPanorama2',
      'racingPanorama3',
      'racingSceneryAtlas',
      'racingMaterialAtlas',
    ] as const) {
      expect(generatedAssetForRole(racingAssets, role), role).not.toBeNull();
    }
  });

  it.each(['fighter', 'racing'] as const)(
    're-seeds %s when its stored art no longer matches the source manifest',
    (archetype) => {
      const versions = {
        platformer: '1.0.0',
        shooter: '1.0.0',
        adventure: '1.0.0',
        hshooter: '1.0.0',
        fighter: '1.0.0',
        racing: '1.0.0',
      };
      seedGoldenGames(files, db, versions);
      const filename =
        archetype === 'fighter' ? 'fighter-player-atlas.png' : 'racing-craft-player.png';
      const atlas = join(files.gameDir(`golden-${archetype}`), 'assets', filename);
      const original = readFileSync(atlas);
      writeFileSync(atlas, Buffer.from('tampered'));

      seedGoldenGames(files, db, versions);

      expect(readFileSync(atlas)).toEqual(original);
    },
  );
});

describe('the built-in games a kiosk ships with', () => {
  const VERSIONS = Object.fromEntries(
    Object.values(runtimeArchetypes).map((a) => [a.id, a.version]),
  );
  const SOURCE = join(repoRoot(), 'packages', 'generation', 'built-ins');
  const BUILT_INS = {
    'built-in-connectagon': ['fighter2', 'The Connectagon'],
    'built-in-drawing-board': ['adventure2', 'The Drawing Board'],
    'built-in-leave-it-to-jolly': ['platformer2', 'Leave It to Jolly'],
    'built-in-longest-high-five': ['hshooter2', 'The Longest High Five'],
    'built-in-training-run': ['shooter2', 'Training Run'],
  } as const;
  const IDS = Object.keys(BUILT_INS);
  /** Every start of the server, as index.ts does it. */
  const start = (options?: Parameters<typeof seedBuiltInGames>[3]) => {
    seedBuiltInGames(files, db, VERSIONS, options);
    reconcileGames(files, db);
  };
  const installed = () =>
    db
      .listGames()
      .map((row) => row.id)
      .sort();
  const playersGame = (id: string) => {
    const game = files.gameDir(id);
    mkdirSync(game, { recursive: true });
    writeFileSync(join(game, 'game.json'), FAKE_SPEC);
    writeFileSync(join(game, 'meta.json'), FAKE_META(id));
  };

  it('installs the five on a new kiosk, whole, and none of the examples', () => {
    start();
    expect(installed()).toEqual(IDS);
    for (const [id, [archetype, title]] of Object.entries(BUILT_INS)) {
      expect(db.getGame(id)).toMatchObject({ archetype, title, status: 'ready', golden: true });
      const spec = files.readSpec(id)!;
      expect(validateGameSchema(archetype, spec), id).toEqual([]);
      expect(securityScan(spec), id).toEqual([]);
      expect(
        // A finished V2 platformer no longer holds the routes it was designed with.
        runtimeArchetypes[archetype]
          .lint(spec)
          .filter((error) => error.code !== 'PLAT_ENCOUNTER_MISSING'),
        id,
      ).toEqual([]);
      const assets = join(files.gameDir(id), 'assets');
      const manifest = readGameAssetManifest(assets)!;
      const roles = manifest.assets.map((asset) => asset.role);
      for (const role of ['keyArt', 'storyIntro', 'storyBoss', 'storyVictory', 'storyDefeat'])
        expect(roles, id).toContain(role);
      for (const role of roles)
        expect(generatedAssetForRole(assets, role), `${id} ${role}`).not.toBeNull();
      // Nothing beside what the manifest lists: it would only make the app bigger.
      expect(readdirSync(assets).sort()).toEqual(
        [...manifest.assets.map((asset) => asset.filename), 'manifest.json'].sort(),
      );
    }
  });

  it('fits in an app a Portal will accept as an update', () => {
    const bytes = readdirSync(SOURCE, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .reduce((sum, entry) => sum + statSync(join(entry.parentPath, entry.name)).size, 0);
    // PortalUpdater refuses an app of more than 100 MB; the rest of it is about 12.
    expect(bytes).toBeLessThan(75 * 1024 * 1024);
  });

  it('takes the earlier six from a used kiosk, and leaves the games of its players', () => {
    seedGoldenGames(files, db, VERSIONS);
    playersGame('g-mine');
    playersGame('golden-mine'); // named like one, but a player's
    reconcileGames(files, db);
    db.addScore('g-mine', 'DAN', 900);
    db.addScore('golden-racing', 'DAN', 500);
    // One whose row was lost still has its folder.
    db.deleteGame('golden-shooter');
    expect(installed()).toHaveLength(7);

    start();
    start();

    expect(installed()).toEqual([...IDS, 'g-mine', 'golden-mine'].sort());
    expect(readdirSync(files.gamesDir).sort()).toEqual([...IDS, 'g-mine', 'golden-mine'].sort());
    expect(db.topScores('g-mine', 1)).toHaveLength(1);
    expect(db.topScores('golden-racing', 1)).toEqual([]);
  });

  it('leaves an installed game alone, scores and all, and mends a damaged one', () => {
    start();
    const music = join(files.gameDir('built-in-connectagon'), 'assets', 'fighter2-music-boss.wav');
    const cover = join(files.gameDir('built-in-training-run'), 'assets', 'key-art.png');
    const kept = statSync(music).mtimeMs;
    const whole = readFileSync(cover);
    db.addScore('built-in-training-run', 'DAN', 700);
    writeFileSync(cover, 'half a file');
    start();
    expect(statSync(music).mtimeMs).toBe(kept);
    expect(readFileSync(cover)).toEqual(whole);
    expect(db.topScores('built-in-training-run', 1)).toHaveLength(1);
  });

  it('keeps the examples for the dev pages when asked, and only then', () => {
    start({ examples: true });
    expect(installed()).toHaveLength(11);
    start();
    expect(installed()).toEqual(IDS);
  });

  it('starts, and keeps what is there, when the new games cannot be installed', () => {
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
    seedGoldenGames(files, db, VERSIONS);
    const old = installed();
    start({ source: join(dir, 'nowhere') });
    expect(installed()).toEqual(old);

    // One game with a damaged picture is left out; the others still come.
    const source = join(dir, 'source');
    for (const id of ['built-in-connectagon', 'built-in-training-run'])
      for (const part of [`${id}.json`, `${id}.assets`])
        cpSync(join(SOURCE, part), join(source, part), { recursive: true });
    writeFileSync(join(source, 'built-in-connectagon.assets', 'key-art.png'), 'damaged');
    start({ source });
    expect(installed()).toEqual(['built-in-training-run']);
    expect(warned).toHaveBeenCalledWith(expect.stringContaining('built-in-connectagon'));
    warned.mockRestore();
  });
});

describe('jobs and the immutable cost ledger', () => {
  it('interrupted jobs become failed-retryable at boot, never stuck Generating', () => {
    db.insertJob(
      {
        id: 'j1',
        gameId: 'g1',
        status: 'running',
        stage: 'writing-spec',
        detail: 'working',
        promptText: 'a game',
        sourceKind: 'voice',
        seed: 7,
        idempotencyKey: 'ik1',
        hasPhoto: false,
        createdAt: new Date().toISOString(),
        costSoFarUsd: 0,
        attempt: 1,
      },
      {},
    );
    db.upsertGame({
      id: 'g1',
      title: 'x',
      tagline: '',
      archetype: 'platformer',
      status: 'generating',
      createdAt: new Date().toISOString(),
      golden: false,
      jobId: 'j1',
      costUsd: 0,
      cover: null,
      failure: null,
      engineVersion: '1.0.0',
      archetypeVersion: '1.0.0',
    });
    const interrupted = db.reconcileInterruptedJobs();
    expect(interrupted).toEqual(['j1']);
    expect(db.getJob('j1')?.status).toBe('failed');
    expect(db.getJob('j1')?.error?.code).toBe('interrupted');
    expect(db.getGame('g1')?.status).toBe('failed');
  });

  it('ledger keeps failed + repair calls and survives game deletion (lifetime spend)', () => {
    db.insertUsage({
      jobId: 'j2',
      gameId: 'g2',
      stage: 'design',
      model: 'm',
      provider: 'p',
      inputTokens: 100,
      outputTokens: 50,
      costUsd: 0.01,
      failed: false,
      repair: false,
    });
    db.insertUsage({
      jobId: 'j2',
      gameId: 'g2',
      stage: 'levels',
      model: 'm',
      provider: 'p',
      inputTokens: 0,
      outputTokens: 0,
      costUsd: 0,
      failed: true,
      repair: false,
    });
    db.insertUsage({
      jobId: 'j2',
      gameId: 'g2',
      stage: 'repair',
      model: 'm',
      provider: 'p',
      inputTokens: 40,
      outputTokens: 20,
      costUsd: 0.004,
      failed: false,
      repair: true,
    });
    expect(db.jobCost('j2')).toBeCloseTo(0.014, 9);
    db.deleteGame('g2');
    expect(db.lifetimeSpendUsd()).toBeCloseTo(0.014, 9);
  });

  it('retains duration evidence for audio-priced usage', () => {
    db.insertUsage({
      jobId: 'transcribe',
      gameId: '',
      stage: 'stt',
      model: 'muse-voice-transcribe-1.0',
      provider: 'meta',
      inputTokens: 0,
      outputTokens: 0,
      audioSeconds: 30,
      costUsd: 0.0015,
      failed: false,
      repair: false,
    });

    expect(db.usageForJob('transcribe')).toEqual([
      expect.objectContaining({
        model: 'muse-voice-transcribe-1.0',
        audioSeconds: 30,
        costUsd: 0.0015,
      }),
    ]);
  });

  it('unknown-price events poison job cost to null (cost unavailable, not $0)', () => {
    db.insertUsage({
      jobId: 'j3',
      gameId: 'g3',
      stage: 'design',
      model: 'm',
      provider: 'p',
      inputTokens: 1,
      outputTokens: 1,
      costUsd: null,
      failed: false,
      repair: false,
    });
    expect(db.jobCost('j3')).toBeNull();
  });

  it('retry resets the game to a blank slate but preserves the photo and cost ledger', () => {
    // A failed attempt left a fully-populated row + a preview snapshot in staging.
    db.upsertGame({
      id: 'gr',
      title: 'Danny: Neon Verge',
      tagline: 'Run the sleeping skyline.',
      archetype: 'platformer',
      status: 'failed',
      createdAt: new Date().toISOString(),
      golden: false,
      jobId: 'jr',
      costUsd: 0.15,
      cover: { palette: new Array(16).fill('#abcdef'), hero: null },
      failure: { code: 'validation-failed', message: 'nope' },
      engineVersion: '1.0.0',
      archetypeVersion: '1.0.0',
    });
    db.insertUsage({
      jobId: 'jr',
      gameId: 'gr',
      stage: 'design',
      model: 'm',
      provider: 'p',
      inputTokens: 500,
      outputTokens: 200,
      costUsd: 0.15,
      failed: false,
      repair: false,
    });
    const staging = files.stagingFor('jr');
    writeFileSync(join(staging, 'photo.jpg'), Buffer.from([0xff, 0xd8])); // must survive retry
    files.writePartial('jr', {
      archetype: 'platformer',
      title: 'Danny: Neon Verge',
      tagline: 'Run the sleeping skyline.',
      palette: new Array(16).fill('#abcdef'),
    });
    expect(files.readPartial('jr')).not.toBeNull();

    // Retry's blank-slate step (what retryJob performs before re-enqueueing).
    db.resetGameForRetry('gr', 'a fresh idea');
    files.clearPartial('jr');

    const row = db.getGame('gr')!;
    expect(row.status).toBe('queued');
    expect(row.title).toBe('a fresh idea');
    expect(row.tagline).toBe('Generating…'); // designLanded=false → reveal hidden
    expect(row.cover).toBeNull(); // no stale palette
    expect(row.failure).toBeNull();
    expect(files.readPartial('jr')).toBeNull(); // no stale sprites/music
    expect(existsSync(join(staging, 'photo.jpg'))).toBe(true); // photo preserved
    expect(db.jobCost('jr')).toBeCloseTo(0.15, 9); // cost history preserved
  });

  it('scores keep a top list per game', () => {
    for (let i = 0; i < 12; i++) db.addScore('g4', 'AAA', i * 100);
    const top = db.topScores('g4');
    expect(top).toHaveLength(10);
    expect(top[0]!.score).toBe(1100);
    expect(top[9]!.score).toBe(200);
  });
});
