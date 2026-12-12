// platformer2 recorded music (platformer2.music: generated): a level theme and
// a boss theme from a music model, cut into loops and stored with the game.
// Mock mode: the mock provider synthesises its own clips, nothing is sent.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  GENERATED_GAME_ASSET_FILES,
  PLATFORMER2_MUSIC_ROLES,
  generatedGameAssetMimeType,
  type JobRecord,
} from '@sparkade/shared';
import {
  GameAssetWorkspace,
  generatedAssetForFilename,
  readGameAssetManifest,
} from '../src/assets/manifest';
import { encodeWav16, storedTrackInfo } from '../src/assets/music-loop';
import {
  MOCK_MUSIC_MODEL,
  PLATFORMER2_MUSIC_SECONDS,
  makePlatformer2MusicTrack,
  platformer2MusicIdentity,
  platformer2MusicPrompt,
  type MusicTrackAttempt,
} from '../src/pipeline/platformer2-music';
import { assertPlatformer2Settings, platformer2Music } from '../src/pipeline/platformer2-settings';
import { GenerationRunner } from '../src/pipeline/runner';
import { SseHub } from '../src/pipeline/sse';
import * as falMusic from '../src/providers/fal-music';
import { ConfigStore } from '../src/storage/config';
import { Db } from '../src/storage/db';
import { GameFiles } from '../src/storage/files';

const cleanup: (() => void)[] = [];
beforeEach(() => {
  vi.stubEnv('SPARKADE_PROVIDER', 'mock');
  vi.stubEnv('SPARKADE_MOCK_FAST', '1');
  vi.stubEnv('SPARKADE_PLATFORMER2_GENERATION', '1');
  vi.stubEnv('SPARKADE_PLATFORMER2_OPEN_EARLY', '');
  vi.stubEnv('SPARKADE_PLATFORMER2_MUSIC', '');
  vi.stubEnv('SPARKADE_BODY_LIBRARY', '');
  vi.stubEnv('SPARKADE_MOCK_IMAGE_DELAY', '');
  vi.stubEnv('SPARKADE_MOCK_TEXT_DELAY', '');
});
afterEach(() => {
  while (cleanup.length) cleanup.pop()!();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const brief = {
  key: 'G major',
  bpm: 138,
  themeMood: 'cheerful marimba bounce',
  bossMood: 'looming',
};
const steady = (seconds = PLATFORMER2_MUSIC_SECONDS) =>
  falMusic.mockMusicWav(platformer2MusicPrompt(brief, 'level'), seconds);
const silence = () => encodeWav16(new Float32Array(32000 * 30), 32000);

describe('the platformer2.music setting', () => {
  it('is composed by default and reads the environment over the config', () => {
    expect(platformer2Music({}, {})).toBe('composed');
    expect(platformer2Music({ platformer2: { music: 'generated' } }, {})).toBe('generated');
    expect(
      platformer2Music(
        { platformer2: { music: 'generated' } },
        { SPARKADE_PLATFORMER2_MUSIC: 'composed' },
      ),
    ).toBe('composed');
    expect(platformer2Music({}, { SPARKADE_PLATFORMER2_MUSIC: 'generated' })).toBe('generated');
  });

  it('stops the server at start on a value it does not know', () => {
    expect(() => platformer2Music({}, { SPARKADE_PLATFORMER2_MUSIC: 'loud' })).toThrow(
      /SPARKADE_PLATFORMER2_MUSIC must be one of composed, generated/,
    );
    expect(() => assertPlatformer2Settings({ platformer2: { music: 'mp3' as never } }, {})).toThrow(
      /platformer2\.music must be one of/,
    );
  });
});

describe('the music prompt', () => {
  it('carries the brief and asks for a loopable instrumental', () => {
    const level = platformer2MusicPrompt(brief, 'level');
    expect(level).toContain('level theme');
    expect(level).toContain('cheerful marimba bounce');
    expect(level).toContain('138 BPM');
    expect(level).toContain('Key of G major');
    expect(level).toContain('No vocals');
    const boss = platformer2MusicPrompt(brief, 'boss');
    expect(boss).toContain('boss battle theme');
    expect(boss).toContain('looming');
    expect(boss).not.toContain('cheerful marimba bounce');
  });

  it('gives the two tracks, and the mock and the real model, different identities', () => {
    const ids = [
      platformer2MusicIdentity(brief, 'level', true),
      platformer2MusicIdentity(brief, 'boss', true),
      platformer2MusicIdentity(brief, 'level', false),
    ].map((identity) => identity.promptSha256);
    expect(new Set(ids).size).toBe(3);
    expect(platformer2MusicIdentity(brief, 'level', true).model).toBe(MOCK_MUSIC_MODEL);
    expect(platformer2MusicIdentity(brief, 'level', false).model).toBe(
      falMusic.FAL_MUSIC_DEFAULT_MODEL,
    );
  });
});

describe('making one track', () => {
  it('returns a bar-aligned loop from a steady clip, with one paid attempt', async () => {
    const attempts: MusicTrackAttempt[] = [];
    const made = await makePlatformer2MusicTrack({
      track: 'level',
      brief,
      mock: false,
      generate: async () => steady(),
      onAttempt: (attempt) => attempts.push(attempt),
    });
    expect(made?.track).toBe('level');
    expect(made?.bars).toBe(16);
    expect(storedTrackInfo(made!.wav)?.sampleRate).toBe(32000);
    expect(attempts).toEqual([
      {
        track: 'level',
        model: falMusic.FAL_MUSIC_DEFAULT_MODEL,
        costUsd: falMusic.FAL_MUSIC_CLIP_USD,
        failed: false,
      },
    ]);
  });

  it('tries once more after a clip that will not loop, and pays for both', async () => {
    const attempts: MusicTrackAttempt[] = [];
    const clips = [silence(), steady()];
    const made = await makePlatformer2MusicTrack({
      track: 'boss',
      brief,
      mock: false,
      generate: async () => clips.shift()!,
      onAttempt: (attempt) => attempts.push(attempt),
    });
    expect(made).not.toBeNull();
    expect(attempts.map((a) => [a.failed, a.costUsd])).toEqual([
      [true, falMusic.FAL_MUSIC_CLIP_USD],
      [false, falMusic.FAL_MUSIC_CLIP_USD],
    ]);
    expect(attempts[0]!.reason).toMatch(/rhythm/);
  });

  it('gives up after two tries; a failed call is not billed', async () => {
    const attempts: MusicTrackAttempt[] = [];
    let calls = 0;
    const made = await makePlatformer2MusicTrack({
      track: 'level',
      brief,
      mock: false,
      generate: async () => {
        calls++;
        throw new Error('fal music call failed (HTTP 500)');
      },
      onAttempt: (attempt) => attempts.push(attempt),
    });
    expect(made).toBeNull();
    expect(calls).toBe(2);
    expect(attempts.map((a) => [a.failed, a.costUsd])).toEqual([
      [true, 0],
      [true, 0],
    ]);
  });

  it('does not try again when the key is refused, or when the clip is not a WAV', async () => {
    let calls = 0;
    const refused = await makePlatformer2MusicTrack({
      track: 'level',
      brief,
      mock: false,
      generate: async () => {
        calls++;
        throw new falMusic.FalMusicError('fal refused FAL_KEY (HTTP 401)', true);
      },
    });
    expect(refused).toBeNull();
    expect(calls).toBe(1);
    const attempts: MusicTrackAttempt[] = [];
    const notWav = await makePlatformer2MusicTrack({
      track: 'level',
      brief,
      mock: false,
      generate: async () => Buffer.from('ID3 this is an mp3, not what was asked for......'),
      onAttempt: (attempt) => attempts.push(attempt),
    });
    expect(notWav).toBeNull();
    expect(attempts.map((a) => a.reason)).toEqual(['not a WAV file', 'not a WAV file']);
  });
});

describe('the fal music call', () => {
  const answer = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

  it('posts the prompt and length alone, asks for WAV, and fetches the file', async () => {
    const wav = steady(2);
    const calls: { url: string; init?: RequestInit }[] = [];
    const fetchImpl = (async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      return calls.length === 1
        ? answer({ audio: { url: 'https://files.example/clip.wav' } })
        : new Response(new Uint8Array(wav));
    }) as typeof fetch;
    const out = await falMusic.generateFalMusic({
      prompt: 'a theme',
      seconds: 40,
      fetchImpl,
      env: { FAL_KEY: 'test-key' },
    });
    expect(out.equals(wav)).toBe(true);
    expect(calls[0]!.url).toBe(`https://fal.run/${falMusic.FAL_MUSIC_DEFAULT_MODEL}`);
    expect(JSON.parse(String(calls[0]!.init!.body))).toEqual({
      prompt: 'a theme',
      duration: 40,
      output_format: 'wav',
    });
    expect((calls[0]!.init!.headers as Record<string, string>).Authorization).toBe('Key test-key');
    expect(calls[1]!.url).toBe('https://files.example/clip.wav');
    // The file request carries no key.
    expect(calls[1]!.init?.headers).toBeUndefined();
  });

  it('reports a missing or refused key as such, and other failures plainly', async () => {
    await expect(
      falMusic.generateFalMusic({ prompt: 'x', seconds: 1, env: {} }),
    ).rejects.toMatchObject({ auth: true, message: 'FAL_KEY is not set' });
    const refuse = (async () => answer({ detail: 'no' }, 401)) as typeof fetch;
    await expect(
      falMusic.generateFalMusic({
        prompt: 'x',
        seconds: 1,
        fetchImpl: refuse,
        env: { FAL_KEY: 'k' },
      }),
    ).rejects.toMatchObject({ auth: true });
    const broken = (async () => answer({ detail: 'overloaded' }, 500)) as typeof fetch;
    await expect(
      falMusic.generateFalMusic({
        prompt: 'x',
        seconds: 1,
        fetchImpl: broken,
        env: { FAL_KEY: 'k' },
      }),
    ).rejects.toMatchObject({ auth: false, message: expect.stringContaining('HTTP 500') });
    const empty = (async () => answer({ seed: 1 })) as typeof fetch;
    await expect(
      falMusic.generateFalMusic({
        prompt: 'x',
        seconds: 1,
        fetchImpl: empty,
        env: { FAL_KEY: 'k' },
      }),
    ).rejects.toThrow('no audio file');
  });
});

describe('storing a track', () => {
  const workspace = () => {
    const dir = mkdtempSync(join(tmpdir(), 'sparkade-p2-music-store-'));
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
    return { dir, assets: new GameAssetWorkspace(dir, 'mock-image') };
  };
  const input = (wav: Buffer) => ({
    wav,
    model: MOCK_MUSIC_MODEL,
    promptVersion: 'platformer2-music-v1',
    promptSha256: 'a'.repeat(64),
  });
  const loop = () => encodeWav16(new Float32Array(32000 * 3).fill(0.1), 32000);

  it('writes the WAV and a manifest entry that is served as audio', async () => {
    const { dir, assets } = workspace();
    const entry = await assets.storePlatformer2Music('platformer2', 'boss', input(loop()));
    expect(entry).toMatchObject({
      role: 'platformer2MusicBoss',
      filename: 'platformer2-music-boss.wav',
      mimeType: 'audio/wav',
      width: 3000, // milliseconds
      height: 32000, // sample rate
      model: MOCK_MUSIC_MODEL,
    });
    expect(readGameAssetManifest(dir)?.assets.map((a) => a.role)).toEqual(['platformer2MusicBoss']);
    expect(generatedAssetForFilename(dir, 'platformer2-music-boss.wav')?.mimeType).toBe(
      'audio/wav',
    );
    expect(generatedGameAssetMimeType('platformer2MusicLevel')).toBe('audio/wav');
    expect(generatedGameAssetMimeType('platformerBoss')).toBe('image/png');
  });

  it('refuses another archetype, a file that is not a stored track, and store()', async () => {
    const { assets } = workspace();
    await expect(
      assets.storePlatformer2Music('platformer', 'level', input(loop())),
    ).rejects.toThrow('cannot be stored in a platformer game');
    await expect(
      assets.storePlatformer2Music('platformer2', 'level', input(steady(2))),
    ).rejects.toThrow('16-bit mono WAV');
    await expect(
      assets.store('platformer2MusicLevel', loop(), 'v1', 'a'.repeat(64)),
    ).rejects.toThrow('storePlatformer2Music');
  });
});

// ---- whole mock jobs ---------------------------------------------------------

function harness() {
  const root = mkdtempSync(join(tmpdir(), 'sparkade-p2-music-'));
  cleanup.push(() => rmSync(root, { recursive: true, force: true }));
  const db = new Db(root);
  cleanup.push(() => db.close());
  const files = new GameFiles(root);
  const hub = new SseHub();
  const runner = new GenerationRunner(db, files, new ConfigStore(root), hub);
  return { root, db, files, runner, hub };
}

const photo = () =>
  sharp({ create: { width: 200, height: 240, channels: 3, background: '#7b4d34' } })
    .jpeg()
    .toBuffer();

async function start(h: ReturnType<typeof harness>, key: string) {
  return h.runner.createJob({
    promptText: 'A gardener bounces through an overgrown greenhouse, stomping giant weeds.',
    sourceKind: 'typed',
    requestedArchetype: 'platformer2',
    creationBrief: { version: 1, archetype: 'platformer' },
    photo: await photo(),
    idempotencyKey: key,
  });
}

const until = (check: () => void, timeout = 120_000) =>
  vi.waitFor(check, { timeout, interval: 25 });
async function finished(db: Db, jobId: string): Promise<JobRecord> {
  await until(() => expect(['done', 'failed', 'canceled']).toContain(db.getJob(jobId)?.status));
  return db.getJob(jobId)!;
}
const assetsDir = (files: GameFiles, gameId: string) => join(files.gameDir(gameId), 'assets');
const entries = (files: GameFiles, gameId: string) =>
  readGameAssetManifest(assetsDir(files, gameId))?.assets ?? [];
const musicRoles = Object.values(PLATFORMER2_MUSIC_ROLES) as string[];
const trackRows = (db: Db, gameId: string) =>
  db.usageForGame(gameId).filter((row) => row.stage.startsWith('music-track:'));

describe('a platformer2 job with platformer2.music generated (mock)', () => {
  it('stores a looping level theme and boss theme beside the composed music', async () => {
    vi.stubEnv('SPARKADE_PLATFORMER2_MUSIC', 'generated');
    const h = harness();
    const { jobId, gameId } = await start(h, 'music-generated');
    expect((await finished(h.db, jobId)).status).toBe('done');

    const stored = entries(h.files, gameId).filter((entry) => musicRoles.includes(entry.role));
    expect(stored.map((entry) => entry.role).sort()).toEqual([...musicRoles].sort());
    for (const entry of stored) {
      expect(entry.mimeType).toBe('audio/wav');
      expect(entry.model).toBe(MOCK_MUSIC_MODEL);
      const wav = readFileSync(join(assetsDir(h.files, gameId), entry.filename));
      const info = storedTrackInfo(wav)!;
      expect(info.sampleRate).toBe(32000);
      expect(info.seconds).toBeGreaterThanOrEqual(8);
      expect(info.seconds).toBeLessThanOrEqual(32);
      expect(entry.width).toBe(Math.round(info.seconds * 1000));
      expect(generatedAssetForFilename(assetsDir(h.files, gameId), entry.filename)?.mimeType).toBe(
        'audio/wav',
      );
    }
    expect(stored.map((e) => e.filename).sort()).toEqual(
      musicRoles.map((role) => GENERATED_GAME_ASSET_FILES[role as never]).sort(),
    );

    // One unpaid mock call per track in the cost ledger.
    expect(
      trackRows(h.db, gameId)
        .map((row) => [row.stage, row.model, row.costUsd, row.failed])
        .sort(),
    ).toEqual([
      ['music-track:boss', MOCK_MUSIC_MODEL, 0, false],
      ['music-track:level', MOCK_MUSIC_MODEL, 0, false],
    ]);

    // The spec still carries its own composed songs, for anything without a track.
    const game = JSON.parse(readFileSync(join(h.files.gameDir(gameId), 'game.json'), 'utf8'));
    expect(game.archetype).toBe('platformer2');
    expect(Object.keys(game.music.songs).length).toBeGreaterThan(0);
  }, 180_000);

  it('stores no track and makes no music call with the setting at its default', async () => {
    const h = harness();
    const { jobId, gameId } = await start(h, 'music-composed');
    expect((await finished(h.db, jobId)).status).toBe('done');
    expect(entries(h.files, gameId).some((entry) => musicRoles.includes(entry.role))).toBe(false);
    expect(trackRows(h.db, gameId)).toEqual([]);
  }, 180_000);

  it('finishes with the composed music alone when no clip will loop', async () => {
    vi.stubEnv('SPARKADE_PLATFORMER2_MUSIC', 'generated');
    vi.spyOn(falMusic, 'mockMusicWav').mockImplementation(() => silence());
    const h = harness();
    const { jobId, gameId } = await start(h, 'music-no-loop');
    expect((await finished(h.db, jobId)).status).toBe('done');
    expect(entries(h.files, gameId).some((entry) => musicRoles.includes(entry.role))).toBe(false);
    // Two tries per track, each recorded as failed.
    const rows = trackRows(h.db, gameId);
    expect(rows).toHaveLength(4);
    expect(rows.every((row) => row.failed)).toBe(true);
    const game = JSON.parse(readFileSync(join(h.files.gameDir(gameId), 'game.json'), 'utf8'));
    expect(Object.keys(game.music.songs).length).toBeGreaterThan(0);
  }, 180_000);

  it('opens early on its recorded tracks without waiting for a slow composed song', async () => {
    vi.stubEnv('SPARKADE_PLATFORMER2_MUSIC', 'generated');
    vi.stubEnv('SPARKADE_PLATFORMER2_OPEN_EARLY', '1');
    // The composed music arrives long after the hero and level 1 art.
    vi.stubEnv('SPARKADE_MOCK_TEXT_DELAY', 'music=12000');
    const h = harness();
    const { jobId, gameId } = await start(h, 'music-open-early');
    await until(() => expect(h.db.getGame(gameId)?.status).toBe('ready'));
    // Open, with both tracks, before the composed music was written.
    expect(h.db.usageForGame(gameId).some((row) => row.stage === 'music')).toBe(false);
    const early = entries(h.files, gameId).map((entry) => entry.role);
    for (const role of musicRoles) expect(early).toContain(role);
    const opened = JSON.parse(readFileSync(join(h.files.gameDir(gameId), 'game.json'), 'utf8'));
    expect(Object.keys(opened.music.songs).length).toBeGreaterThan(0);

    // The composed music is written afterwards and the job finishes with it.
    // (The mock provider composes the built-in song, so the notes are equal.)
    expect((await finished(h.db, jobId)).status).toBe('done');
    expect(h.db.usageForGame(gameId).some((row) => row.stage === 'music')).toBe(true);
    const final = JSON.parse(readFileSync(join(h.files.gameDir(gameId), 'game.json'), 'utf8'));
    expect(Object.keys(final.music.songs).length).toBeGreaterThan(0);
  }, 180_000);
});
