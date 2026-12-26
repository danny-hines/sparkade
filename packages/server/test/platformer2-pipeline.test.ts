// A platformer2 job end to end in mock mode: designed, validated and painted
// as a platformer; stored as platformer2 with a library body and the player's
// head; every fallback defined; never published; retries never pay twice.
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BUILTIN_PLAIN_HERO,
  HERO_ANIMATIONS,
  heroAnimationSpec,
  parseHeroManifest,
  type HeroManifest,
} from '@sparkade/archetypes';
import {
  PLATFORMER2_HERO_ROLES,
  PLATFORMER_PLAY_STYLES,
  PLATFORMER_ABILITY_KINDS,
  mechanicalFingerprint,
  type GameMetaFile,
  type JobRecord,
  type PlatformerSpec,
} from '@sparkade/shared';
import {
  generatedAssetForRole,
  imagePromptHash,
  readGameAssetManifest,
} from '../src/assets/manifest';
import {
  buildKeyArtPrompt,
  buildStoryArtPrompt,
  prepareImageReference,
} from '../src/assets/game-art';
import {
  bodyAskNeed,
  heroAnimationPlan,
  PLATFORMER_PLAYER_ROLES,
  choosePlatformer2Body,
  heroBrief,
  heroUsageTotals,
  makePlatformer2Hero,
  mockHeroCalls,
  neededHeroAnimations,
} from '../src/pipeline/platformer2-hero';
import { loadBodyCatalogue } from '../src/assets/body-library';
import { libraryHeroArt, type LibraryHeroReferenceKind } from '../src/assets/platformer2-art';
import { estimateImageCount, estimatePlatformer2ImageCount } from '../src/pipeline/cost';
import {
  generationEstimate,
  platformer2GenerationEstimate,
} from '../src/pipeline/generation-estimate';
import {
  GenerationRunner,
  earlyKeyArtChanges,
  designedSpecForHistory,
} from '../src/pipeline/runner';
import { MockProvider } from '../src/providers/mock';
import { SseHub } from '../src/pipeline/sse';
import { ConfigStore } from '../src/storage/config';
import { Db } from '../src/storage/db';
import { GameFiles } from '../src/storage/files';
import { writeSyntheticLibrary } from './helpers/synthetic-body-library';

// Today's platformer player stages: none may appear in a platformer2 job.
const TODAYS_HERO_STAGE =
  /^image:platformer-(?!boss|enemy|prop|backdrop)|^image:platformer-action|^segment:platformer-run-rig/;

const cleanup: (() => void)[] = [];
beforeEach(() => {
  vi.stubEnv('SPARKADE_PROVIDER', 'mock');
  vi.stubEnv('SPARKADE_MOCK_FAST', '1');
  vi.stubEnv('SPARKADE_PLATFORMER2_GENERATION', '1');
  vi.stubEnv('SPARKADE_BODY_LIBRARY', '');
  // These tests are about the head-on-a-library-body pipeline.
  vi.stubEnv('SPARKADE_PLATFORMER2_HEAD_PIPELINE', 'head-edit');
  vi.stubEnv('SPARKADE_MOCK_HERO_FAIL', '');
});
afterEach(() => {
  while (cleanup.length) cleanup.pop()!();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function harness(filesFactory?: (root: string) => GameFiles) {
  const root = tempDir('sparkade-p2-pipeline-');
  const db = new Db(root);
  cleanup.push(() => db.close());
  const files = filesFactory?.(root) ?? new GameFiles(root);
  const hub = new SseHub();
  const runner = new GenerationRunner(db, files, new ConfigStore(root), hub);
  return { root, db, files, runner, hub };
}

async function library(): Promise<string> {
  return writeSyntheticLibrary(tempDir('sparkade-p2-library-'));
}

/** A stand-in photo (flat colours, never a real person). */
const photo = () =>
  sharp({ create: { width: 200, height: 240, channels: 3, background: '#7b4d34' } })
    .jpeg()
    .toBuffer();

async function finished(db: Db, jobId: string, timeoutMs = 120_000): Promise<JobRecord> {
  let job: JobRecord | null = null;
  await vi.waitFor(
    () => {
      job = db.getJob(jobId);
      expect(['done', 'failed', 'canceled']).toContain(job?.status);
    },
    { timeout: timeoutMs, interval: 50 },
  );
  return job!;
}

const stages = (db: Db, gameId: string) => db.usageForGame(gameId).map((row) => row.stage);

async function magentaPixels(png: Buffer): Promise<number> {
  const { data } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let count = 0;
  for (let p = 0; p < data.length; p += 4)
    if (data[p + 3]! > 0 && Math.min(data[p]!, data[p + 2]!) - data[p + 1]! > 50) count++;
  return count;
}

function storedHero(files: GameFiles, gameId: string) {
  const assets = join(files.gameDir(gameId), 'assets');
  const manifestEntry = generatedAssetForRole(assets, 'platformer2HeroManifest');
  const sheetEntry = generatedAssetForRole(assets, 'platformer2HeroSheet1x');
  return {
    assets,
    manifest: manifestEntry
      ? parseHeroManifest(JSON.parse(readFileSync(join(assets, manifestEntry.filename), 'utf8')))
      : null,
    sheet: sheetEntry ? readFileSync(join(assets, sheetEntry.filename)) : null,
    roles: readGameAssetManifest(assets)?.assets.map((a) => a.role) ?? [],
  };
}

async function runP2(
  h: ReturnType<typeof harness>,
  options: { prompt?: string; photo?: boolean; key: string },
) {
  const { jobId, gameId } = h.runner.createJob({
    promptText:
      options.prompt ??
      'A ninja courier races across moonlit rooftops to deliver a secret letter, fighting hand to hand.',
    sourceKind: 'typed',
    requestedArchetype: 'platformer2',
    creationBrief: { version: 1, archetype: 'platformer' },
    ...(options.photo === false ? {} : { photo: await photo() }),
    idempotencyKey: options.key,
  });
  const job = await finished(h.db, jobId);
  return { jobId, gameId, job };
}

describe('a platformer2 job with a body library (mock)', () => {
  it('stores a platformer2 game with the library body and the photo head', async () => {
    vi.stubEnv('SPARKADE_BODY_LIBRARY', await library());
    const h = harness();
    const { gameId, job } = await runP2(h, { key: 'p2-library' });
    expect(job.error).toBeUndefined();
    expect(job.status).toBe('done');

    // Stored as platformer2 everywhere stored things must agree.
    const spec = h.files.readSpec(gameId)!;
    expect(spec.archetype).toBe('platformer2');
    const meta = h.files.readMeta(gameId)!;
    expect(meta.archetype).toBe('platformer2');
    expect(meta.requestedArchetype).toBe('platformer2');
    expect(h.db.getGame(gameId)?.archetype).toBe('platformer2');
    // Plain ground: the mock level writer asks for ice and conveyors (the
    // ordinary job below keeps them); a platformer2 game has neither.
    const levels = (spec as unknown as PlatformerSpec).levels;
    const surfaces = (all: PlatformerSpec['levels']) => ({
      tiles: all.flatMap((level) =>
        Object.values(level.legend ?? {}).filter((kind) => /^(ice|conveyor)/.test(kind)),
      ),
      modifiers: all.flatMap((level) =>
        (level.encounters?.sections ?? [])
          .map((section) => section.modifier)
          .filter((modifier) => /^(ice|conveyor)/.test(modifier ?? '')),
      ),
    });
    expect(levels.some((level) => level.encounters)).toBe(true);
    expect(surfaces(levels)).toEqual({ tiles: [], modifiers: [] });
    const fingerprint = JSON.parse(
      readFileSync(join(h.files.gameDir(gameId), 'mechanics.json'), 'utf8'),
    );
    expect(fingerprint).toEqual(
      mechanicalFingerprint({ ...spec, archetype: 'platformer' } as PlatformerSpec),
    );

    // The hero: roles present, a real sheet with no magenta, no generated player poses.
    const hero = storedHero(h.files, gameId);
    for (const role of PLATFORMER2_HERO_ROLES) expect(hero.roles).toContain(role);
    expect(
      hero.roles.filter((r) => (PLATFORMER_PLAYER_ROLES as readonly string[]).includes(r)),
    ).toEqual([]);
    expect(hero.manifest?.id).toMatch(/^courier-01\//);
    expect(await magentaPixels(hero.sheet!)).toBe(0);

    // Usage: the head step's calls, none of today's hero stages.
    const used = stages(h.db, gameId);
    expect(used.filter((s) => TODAYS_HERO_STAGE.test(s))).toEqual([]);
    expect(used.some((s) => s.startsWith('image:hero-head:'))).toBe(true);
    expect(used.some((s) => s.startsWith('segment:hero-head:'))).toBe(true);
    expect(used).not.toContain('hero-body'); // no text call in mock mode

    const record = meta.platformer2Hero!;
    expect(record).toMatchObject({
      pipeline: 'head-edit',
      body: { id: 'courier-01', name: 'Courier', method: 'keywords', fit: 'good' },
      artDescription: 'The hero is dressed as a dark indigo courier jacket with a yellow sash.',
      headReference: 'photo',
      outcome: 'generated',
      fallback: { used: false, reason: null },
      website: { published: false },
    });
    expect(record.body.candidates.map((c) => c.bodyId).sort()).toEqual([
      'astronaut-01',
      'courier-01',
    ]);
    expect(record.boards.length).toBeGreaterThan(0);
    expect(record.paidCalls).toBe(
      used.filter((s) => s.startsWith('image:hero-head:') || s.startsWith('segment:hero-head:'))
        .length,
    );
    expect(record.costUsd).toBe(0);
    expect(Date.parse(record.finishedAt)).toBeGreaterThanOrEqual(Date.parse(record.startedAt));
  }, 150_000);
});

describe('platformer2 fallbacks (mock)', () => {
  it('no body library: the built-in plain mannequin, recorded, job done', async () => {
    const h = harness();
    const { gameId, job } = await runP2(h, { key: 'p2-nolib' });
    expect(job.status).toBe('done');
    const record = h.files.readMeta(gameId)!.platformer2Hero!;
    expect(record).toMatchObject({
      body: { id: null, method: 'builtin', library: null },
      outcome: 'builtin-plain',
      fallback: { used: true },
      headReference: null,
      artDescription: null,
      paidCalls: 0,
    });
    expect(record.fallback.reason).toMatch(/No player body library/);
    const hero = storedHero(h.files, gameId);
    expect(hero.manifest).toEqual(parseHeroManifest(BUILTIN_PLAIN_HERO.manifest));
    expect(await magentaPixels(hero.sheet!)).toBe(0);
    expect(stages(h.db, gameId).filter((s) => TODAYS_HERO_STAGE.test(s))).toEqual([]);
  }, 150_000);

  it('an empty library folder is the built-in mannequin too', async () => {
    vi.stubEnv('SPARKADE_BODY_LIBRARY', tempDir('sparkade-p2-empty-'));
    const h = harness();
    const { gameId, job } = await runP2(h, { key: 'p2-empty' });
    expect(job.status).toBe('done');
    expect(h.files.readMeta(gameId)!.platformer2Hero).toMatchObject({
      body: { id: null, method: 'builtin' },
      outcome: 'builtin-plain',
    });
  }, 150_000);

  it('SPARKADE_MOCK_HERO_FAIL=head: the chosen body with a plain head, job done', async () => {
    vi.stubEnv('SPARKADE_BODY_LIBRARY', await library());
    vi.stubEnv('SPARKADE_MOCK_HERO_FAIL', 'head');
    const h = harness();
    const { gameId, job } = await runP2(h, { key: 'p2-fail-head' });
    expect(job.status).toBe('done');
    const record = h.files.readMeta(gameId)!.platformer2Hero!;
    expect(record).toMatchObject({
      body: { id: 'courier-01' },
      outcome: 'plain-head',
      fallback: { used: true },
      headReference: 'photo',
    });
    expect(record.fallback.reason).toMatch(/not usable/);
    expect(record.flaggedFrames.some((f) => f.faults.some((x) => /magenta/.test(x)))).toBe(true);
    const hero = storedHero(h.files, gameId);
    expect(hero.manifest?.id).toMatch(/^courier-01\//);
    expect(await magentaPixels(hero.sheet!)).toBe(0);
  }, 150_000);

  it('SPARKADE_MOCK_HERO_FAIL=all: the built-in plain mannequin, job done', async () => {
    vi.stubEnv('SPARKADE_BODY_LIBRARY', await library());
    vi.stubEnv('SPARKADE_MOCK_HERO_FAIL', 'all');
    const h = harness();
    const { gameId, job } = await runP2(h, { key: 'p2-fail-all' });
    expect(job.status).toBe('done');
    const record = h.files.readMeta(gameId)!.platformer2Hero!;
    expect(record).toMatchObject({ body: { id: 'courier-01' }, outcome: 'builtin-plain' });
    expect(record.fallback.reason).toMatch(/head step failed.*plain head could not be made/s);
    expect(storedHero(h.files, gameId).manifest).toEqual(
      parseHeroManifest(BUILTIN_PLAIN_HERO.manifest),
    );
  }, 150_000);

  it('without a photo the head is drawn from the key art', async () => {
    vi.stubEnv('SPARKADE_BODY_LIBRARY', await library());
    const h = harness();
    const { gameId, job } = await runP2(h, {
      key: 'p2-nophoto',
      photo: false,
      prompt: 'An astronaut explores an abandoned moon base, armed with a laser pistol.',
    });
    expect(job.status).toBe('done');
    const record = h.files.readMeta(gameId)!.platformer2Hero!;
    expect(record).toMatchObject({
      body: { id: 'astronaut-01' },
      headReference: 'picture',
      outcome: 'generated',
    });
    // The head step started only after the key art existed.
    const usage = h.db.usageForGame(gameId);
    const keyArtAt = Date.parse(usage.find((r) => r.stage === 'image:keyArt')!.at);
    const firstHead = Date.parse(usage.find((r) => r.stage.startsWith('image:hero-head:'))!.at);
    expect(firstHead).toBeGreaterThanOrEqual(keyArtAt);
  }, 150_000);
});

class FailFirstPublishFiles extends GameFiles {
  private shouldFail = true;
  override publish(jobId: string, gameId: string): void {
    if (this.shouldFail) {
      this.shouldFail = false;
      throw new Error('synthetic late publish failure');
    }
    super.publish(jobId, gameId);
  }
}

describe('platformer2 retry and timing (mock)', () => {
  it('a retry after a late failure repeats none of the hero’s answered calls', async () => {
    vi.stubEnv('SPARKADE_BODY_LIBRARY', await library());
    const h = harness((root) => new FailFirstPublishFiles(root));
    const { jobId, gameId, job } = await runP2(h, { key: 'p2-retry' });
    expect(job).toMatchObject({ status: 'failed', attempt: 1 });
    const heroCalls = () =>
      stages(h.db, gameId).filter((s) => /^(image|segment):hero-head:/.test(s)).length;
    const before = heroCalls();
    expect(before).toBeGreaterThan(0);
    expect(h.runner.retryJob(gameId)).toEqual({ jobId });
    expect(await finished(h.db, jobId)).toMatchObject({ status: 'done', attempt: 2 });
    expect(heroCalls()).toBe(before);
    expect(h.files.readMeta(gameId)!.platformer2Hero).toMatchObject({
      outcome: 'generated',
      paidCalls: before,
    });
  }, 200_000);

  it('with a photo the head step starts right after the design, before the spec passes finish', async () => {
    vi.stubEnv('SPARKADE_BODY_LIBRARY', await library());
    // The key art is held back, so a head step that waited for it would
    // show: every mock call is otherwise instant, and on a busy machine
    // their order says nothing.
    vi.stubEnv('SPARKADE_MOCK_IMAGE_DELAY', '^keyArt$=20000');
    const h = harness();
    const { jobId, gameId } = await runP2(h, { key: 'p2-early' });
    const usage = h.db.usageForGame(gameId);
    const designAt = Date.parse(usage.find((r) => r.stage === 'design')!.at);
    const firstHead = Date.parse(usage.find((r) => r.stage.startsWith('image:hero-head:'))!.at);
    const keyArtAt = Date.parse(usage.find((r) => r.stage === 'image:keyArt')!.at);
    expect(firstHead).toBeGreaterThanOrEqual(designAt);
    expect(firstHead).toBeLessThan(keyArtAt);
    // Feed: the hero's start and its written sheet are both on the timeline.
    const events = h.db.generationEventsForJob(jobId);
    const start = events.find((e) => e.payload?.hero === 'start');
    const written = events.find((e) => e.payload?.hero === 'written');
    expect(start).toBeTruthy();
    expect(written).toBeTruthy();
    expect(written!.id).toBeGreaterThan(start!.id);
    expect(events.find((e) => e.payload?.hero === 'body')?.payload).toMatchObject({
      bodyId: 'courier-01',
    });
  }, 150_000);
});

/** What the platformer2 art is told and shown for a body of the test library. */
async function libraryArtFor(
  bodyId: string,
  spec: PlatformerSpec,
  artDescription: string | null,
  withPhoto = false,
) {
  const catalogue = await loadBodyCatalogue(process.env.SPARKADE_BODY_LIBRARY!);
  return libraryHeroArt({
    entry: catalogue.entries.find((e) => e.id === bodyId) ?? null,
    artDescription,
    heroConcept: spec.meta.heroConcept!,
    ...(spec.playStyle ? { playStyle: spec.playStyle } : {}),
    ...(withPhoto ? { photo: await photo() } : {}),
  });
}

describe('platformer2 critical path (mock)', () => {
  /** Hold the music pass back, so "before the spec passes finish" is observable. */
  const slowMusic = (ms = 2500) => {
    const original = MockProvider.prototype.complete;
    vi.spyOn(MockProvider.prototype, 'complete').mockImplementation(async function (
      this: MockProvider,
      req,
    ) {
      if (/music stage/i.test(req.system.slice(0, 400))) await new Promise((r) => setTimeout(r, ms));
      return original.call(this, req);
    });
  };
  const at = (db: Db, gameId: string, test: (stage: string) => boolean) => {
    const row = db.usageForGame(gameId).find((r) => test(r.stage));
    return row ? Date.parse(row.at) : NaN;
  };
  const keyArtEvents = (db: Db, jobId: string) =>
    db
      .generationEventsForJob(jobId)
      .map((e) => e.payload?.keyArt)
      .filter(Boolean);

  it('a platformer2 job paints its key art before the spec passes finish', async () => {
    vi.stubEnv('SPARKADE_BODY_LIBRARY', await library());
    slowMusic();
    const h = harness();
    const { jobId, gameId, job } = await runP2(h, { key: 'p2-early-keyart' });
    expect(job.status).toBe('done');
    const keyArt = at(h.db, gameId, (s) => s === 'image:keyArt');
    expect(keyArt).toBeLessThan(at(h.db, gameId, (s) => s === 'music'));
    expect(keyArt).toBeGreaterThanOrEqual(at(h.db, gameId, (s) => s === 'entities'));
    expect(stages(h.db, gameId).filter((s) => s === 'image:keyArt')).toHaveLength(1);
    expect(keyArtEvents(h.db, jobId)).toEqual(['early-start', 'early-kept']);
  }, 150_000);

  it('an ordinary platformer job still paints its key art after the spec passes', async () => {
    slowMusic();
    const h = harness();
    const { jobId, gameId } = h.runner.createJob({
      promptText: 'A ninja courier races across moonlit rooftops to deliver a secret letter.',
      sourceKind: 'typed',
      requestedArchetype: 'platformer',
      photo: await photo(),
      idempotencyKey: 'plain-late-keyart',
    });
    expect((await finished(h.db, jobId)).status).toBe('done');
    expect(at(h.db, gameId, (s) => s === 'image:keyArt')).toBeGreaterThan(
      at(h.db, gameId, (s) => s === 'music'),
    );
    expect(keyArtEvents(h.db, jobId)).toEqual([]);
  }, 150_000);

  it('without a photo the head starts as soon as the early key art exists', async () => {
    vi.stubEnv('SPARKADE_BODY_LIBRARY', await library());
    slowMusic();
    const h = harness();
    const { jobId, gameId, job } = await runP2(h, {
      key: 'p2-nophoto-early',
      photo: false,
      prompt: 'An astronaut explores an abandoned moon base, armed with a laser pistol.',
    });
    expect(job.status).toBe('done');
    const keyArt = at(h.db, gameId, (s) => s === 'image:keyArt');
    const firstHead = at(h.db, gameId, (s) => s.startsWith('image:hero-head:'));
    expect(firstHead).toBeGreaterThanOrEqual(keyArt);
    const record = h.files.readMeta(gameId)!.platformer2Hero!;
    expect(record).toMatchObject({ headReference: 'picture', outcome: 'generated' });
    expect(Date.parse(record.headStartedAt!)).toBeGreaterThanOrEqual(Date.parse(record.startedAt));
    // The hero's own work is timed from the body choice.
    const events = h.db.generationEventsForJob(jobId);
    const bodyStart = events.find((e) => e.payload?.hero === 'body-start');
    const headStart = events.find((e) => e.payload?.hero === 'start');
    expect(bodyStart!.id).toBeLessThan(headStart!.id);
    // The head step starts without waiting for the music pass. (Its first
    // image may be stored after the music answers: the level art no longer
    // waits for the music either, and in mock mode it is drawn on this machine.)
    expect(headStart!.id).toBeLessThan(events.find((e) => e.message === 'Theme composed')!.id);
    expect(keyArtEvents(h.db, jobId)).toEqual(['early-start', 'early-kept']);
  }, 150_000);

  it('a retried no-photo job repeats neither the key art nor the head step', async () => {
    vi.stubEnv('SPARKADE_BODY_LIBRARY', await library());
    const h = harness((root) => new FailFirstPublishFiles(root));
    const { jobId, gameId, job } = await runP2(h, {
      key: 'p2-nophoto-retry',
      photo: false,
      prompt: 'An astronaut explores an abandoned moon base, armed with a laser pistol.',
    });
    expect(job).toMatchObject({ status: 'failed', attempt: 1 });
    const paid = () =>
      stages(h.db, gameId).filter((s) => s === 'image:keyArt' || /^(image|segment):hero-head:/.test(s))
        .length;
    const before = paid();
    expect(before).toBeGreaterThan(1);
    expect(h.runner.retryJob(gameId)).toEqual({ jobId });
    expect(await finished(h.db, jobId)).toMatchObject({ status: 'done', attempt: 2 });
    expect(paid()).toBe(before);
  }, 200_000);

  it('validation that changes a key-art input repaints the key art and the head', async () => {
    vi.stubEnv('SPARKADE_BODY_LIBRARY', await library());
    slowMusic(800);
    type Validate = (...args: unknown[]) => Promise<PlatformerSpec>;
    const proto = GenerationRunner.prototype as unknown as { validateAndRepair: Validate };
    const original = proto.validateAndRepair;
    vi.spyOn(proto, 'validateAndRepair').mockImplementation(async function (
      this: unknown,
      ...args: unknown[]
    ) {
      const spec = await original.apply(this, args);
      return { ...spec, boss: { ...spec.boss, name: `${spec.boss.name} Prime` } };
    });
    const h = harness();
    const { jobId, gameId, job } = await runP2(h, {
      key: 'p2-early-replaced',
      photo: false,
      prompt: 'An astronaut explores an abandoned moon base, armed with a laser pistol.',
    });
    expect(job.status).toBe('done');
    expect(keyArtEvents(h.db, jobId)).toEqual(['early-start', 'early-replaced']);
    const replaced = h.db
      .generationEventsForJob(jobId)
      .find((e) => e.payload?.keyArt === 'early-replaced');
    expect(replaced?.payload?.changed).toEqual(['boss name']);
    expect(stages(h.db, gameId).filter((s) => s === 'image:keyArt')).toHaveLength(2);
    // The stored key art is the validated spec's, and the stored hero's head
    // was drawn after it (from it), not from the early picture.
    const spec = { ...h.files.readSpec(gameId)!, archetype: 'platformer' } as PlatformerSpec;
    const record = h.files.readMeta(gameId)!.platformer2Hero!;
    const keyArtEntry = readGameAssetManifest(join(h.files.gameDir(gameId), 'assets'))!.assets.find(
      (a) => a.role === 'keyArt',
    )!;
    const art = await libraryArtFor(record.body!.id!, spec, record.artDescription);
    expect(keyArtEntry.promptSha256).toBe(
      imagePromptHash(
        buildKeyArtPrompt(spec, false, art.heroConcept, undefined, art.reference!.kind),
        art.reference!.image,
      ),
    );
    const keyArtRows = h.db.usageForGame(gameId).filter((r) => r.stage === 'image:keyArt');
    expect(Date.parse(record.headStartedAt!)).toBeGreaterThanOrEqual(Date.parse(keyArtRows[1]!.at));
    expect(record).toMatchObject({ headReference: 'picture', outcome: 'generated' });
  }, 150_000);

  it('names the key-art inputs validation changed', () => {
    const base = {
      meta: { title: 'T', tagline: 'G' },
      story: { intro: ['i'], bossIntro: 'b' },
      boss: { name: 'Boss' },
      palette: ['#000000'],
    } as unknown as PlatformerSpec;
    expect(earlyKeyArtChanges(base, structuredClone(base), 'h', 'h')).toEqual([]);
    const renamed = { ...structuredClone(base), boss: { name: 'Other' } } as unknown as PlatformerSpec;
    expect(earlyKeyArtChanges(base, renamed, 'h', 'h2')).toEqual(['boss name', 'hero concept']);
  });
});

describe('ordinary platformer jobs are unchanged', () => {
  const platformerJob = async (key: string) => {
    const dump = tempDir('sparkade-p2-image-dump-');
    vi.stubEnv('SPARKADE_MOCK_IMAGE_DUMP', dump);
    const h = harness();
    const { jobId, gameId } = h.runner.createJob({
      promptText:
        'A ninja courier races across moonlit rooftops to deliver a secret letter, fighting hand to hand.',
      sourceKind: 'typed',
      requestedArchetype: 'platformer',
      photo: await photo(),
      idempotencyKey: key,
    });
    expect((await finished(h.db, jobId)).status).toBe('done');
    const counts: Record<string, number> = {};
    for (const s of stages(h.db, gameId).filter((s) => s.includes(':') || !s.startsWith('repair')))
      counts[s] = (counts[s] ?? 0) + 1;
    const manifest = readGameAssetManifest(join(h.files.gameDir(gameId), 'assets'))!;
    const prompts = Object.fromEntries(
      manifest.assets
        .filter((a) => /^(keyArt|story|generatedPortrait)/.test(a.role))
        .map((a) => [a.role, a.promptSha256]),
    );
    // The portrait prompts as sent (mock mode writes every image call's prompt).
    // Neutral first, then defeat, whichever was asked first.
    const portraitPrompts = ['portrait', 'portrait-defeat'].flatMap((role) =>
      readdirSync(dump)
        .filter((f) => f.endsWith(`-${role}.txt`))
        .map((f) => readFileSync(join(dump, f), 'utf8')),
    );
    return { h, gameId, counts, prompts, portraitPrompts };
  };

  /** The prompt hashes key art and story scenes were stored under, recomputed
   * from the stored spec with the given hero concept (the stored hash covers
   * the exact prompt text and its reference image). */
  const expectedArtHashes = async (
    files: GameFiles,
    gameId: string,
    heroConcept: string,
    /** platformer2: the key art's lead and reference (libraryHeroArt). */
    library?: { kind: LibraryHeroReferenceKind; image: Buffer },
  ) => {
    const spec = files.readSpec(gameId)! as PlatformerSpec;
    const asPlatformer = { ...spec, archetype: 'platformer' } as PlatformerSpec;
    const assets = join(files.gameDir(gameId), 'assets');
    const keyArt = readFileSync(join(assets, 'key-art.png'));
    const out: Record<string, string> = {
      keyArt: imagePromptHash(
        buildKeyArtPrompt(asPlatformer, true, heroConcept, undefined, library?.kind),
        library?.image ?? (await prepareImageReference(await photo())),
      ),
    };
    for (const [role, assetRole] of [
      ['intro', 'storyIntro'],
      ['boss', 'storyBoss'],
      ['victory', 'storyVictory'],
      ['defeat', 'storyDefeat'],
    ] as const)
      out[assetRole] = imagePromptHash(
        buildStoryArtPrompt(asPlatformer, role, heroConcept, undefined, false),
        keyArt,
      );
    return out;
  };
  const storedArtHashes = (files: GameFiles, gameId: string) =>
    Object.fromEntries(
      readGameAssetManifest(join(files.gameDir(gameId), 'assets'))!
        .assets.filter((a) => /^(keyArt|story)/.test(a.role))
        .map((a) => [a.role, a.promptSha256]),
    );

  it('same stages and byte-identical art prompts with the platformer2 switch and a library set', async () => {
    vi.stubEnv('SPARKADE_PLATFORMER2_GENERATION', '0');
    const off = await platformerJob('plain-off');
    vi.stubEnv('SPARKADE_PLATFORMER2_GENERATION', '1');
    vi.stubEnv('SPARKADE_BODY_LIBRARY', await library());
    const on = await platformerJob('plain-on');
    expect(on.counts).toEqual(off.counts);
    // Both portraits are dressed in the design's hero concept unchanged; the
    // neutral one, which reads nothing else of the game, is asked identically
    // (the defeat one also carries each run's own defeat story).
    expect(on.portraitPrompts).toHaveLength(2);
    expect(on.portraitPrompts[0]).toEqual(off.portraitPrompts[0]);
    for (const run of [off, on])
      for (const prompt of run.portraitPrompts)
        expect(prompt).toContain(
          `canonical game-world outfit: ${run.h.files.readSpec(run.gameId)!.meta.heroConcept}.`,
        );
    for (const run of [off, on]) {
      const spec = run.h.files.readSpec(run.gameId)!;
      // The prompts are exactly what the unchanged hero concept gives.
      expect(storedArtHashes(run.h.files, run.gameId)).toEqual(
        await expectedArtHashes(run.h.files, run.gameId, spec.meta.heroConcept!),
      );
    }
    // Today's hero stages are all there; none of platformer2's.
    for (const stage of [
      'image:platformer-I1',
      'image:platformer-side-anchor',
      'image:platformer-A1',
      'image:platformer-B1',
      'image:platformer-J1',
    ])
      expect(on.counts[stage]).toBe(1);
    expect(Object.keys(on.counts).filter((s) => /hero-head|hero-body/.test(s))).toEqual([]);
    expect(on.h.files.readSpec(on.gameId)?.archetype).toBe('platformer');
    expect(on.h.files.readMeta(on.gameId)?.platformer2Hero).toBeUndefined();
    expect(on.h.files.readMeta(on.gameId)?.platformerPlayerArt).toEqual({
      mode: 'generated',
      attempted: true,
    });
  }, 200_000);

  it('a platformer2 job’s key art and story scenes are asked for the body’s costume', async () => {
    vi.stubEnv('SPARKADE_BODY_LIBRARY', await library());
    const h = harness();
    const { gameId } = await runP2(h, { key: 'costume-p2' });
    const spec = h.files.readSpec(gameId)!;
    const record = h.files.readMeta(gameId)!.platformer2Hero!;
    expect(record.artDescription).toMatch(/courier jacket/);
    const art = await libraryArtFor(
      record.body!.id!,
      { ...spec, archetype: 'platformer' } as PlatformerSpec,
      record.artDescription,
      true,
    );
    // The body's outfit replaces the design's costume (platformer2-art.test.ts).
    expect(art.heroConcept).toContain(record.artDescription!.replace(/\.$/, ''));
    expect(art.heroConcept).not.toContain(spec.meta.heroConcept!);
    expect(storedArtHashes(h.files, gameId)).toEqual(
      await expectedArtHashes(h.files, gameId, art.heroConcept, art.reference!),
    );
  }, 200_000);

  it('a platformer job after a stored platformer2 game reads it as platformer history', async () => {
    vi.stubEnv('SPARKADE_BODY_LIBRARY', await library());
    const h = harness();
    const { gameId } = await runP2(h, { key: 'history-p2' });
    expect(h.db.getGame(gameId)?.archetype).toBe('platformer2');
    const second = h.runner.createJob({
      promptText: 'A gardener hops across floating islands.',
      sourceKind: 'typed',
      requestedArchetype: 'platformer',
      idempotencyKey: 'history-next',
    });
    expect((await finished(h.db, second.jobId)).status).toBe('done');
    const stored = h.files.readSpec(gameId)!;
    expect(designedSpecForHistory(stored)?.archetype).toBe('platformer');
    expect(mechanicalFingerprint(designedSpecForHistory(stored)!).playStyle).toBeTruthy();
  }, 200_000);
});

describe('play styles and abilities against the hero’s animations (floor)', () => {
  const builtinAnimations = Object.keys((BUILTIN_PLAIN_HERO.manifest as HeroManifest).animations);
  const minimal = ['idle', 'run', 'jump'];
  const kits = PLATFORMER_PLAY_STYLES.flatMap((playStyle) =>
    [[], ...PLATFORMER_ABILITY_KINDS.map((kind) => [{ kind }])].map((abilityLoadout) => ({
      playStyle,
      abilityLoadout,
    })),
  );

  it.each([
    ['the built-in hero', builtinAnimations],
    ['a body with only idle, run and jump', minimal],
  ])('every style and ability has a defined animation on %s', (_, available) => {
    for (const kit of kits) {
      const needed = neededHeroAnimations(kit);
      expect(needed.slice(0, 3)).toEqual(minimal);
      const plan = heroAnimationPlan(needed, available);
      const manifest = {
        animations: Object.fromEntries(available.map((a) => [a, {}])),
      } as unknown as HeroManifest;
      for (const name of needed) {
        const plays = heroAnimationSpec(manifest, name).name;
        expect(
          available,
          `${kit.playStyle}+${kit.abilityLoadout[0]?.kind ?? 'none'}: ${name}`,
        ).toContain(plays);
        expect(plan.fallbacks[name] ?? name).toBe(plays);
      }
    }
  });

  it('names the animations each style uses', () => {
    expect(neededHeroAnimations({ playStyle: 'meleeAction' })).toContain('attack');
    expect(neededHeroAnimations({ playStyle: 'runAndGun' })).toEqual(
      expect.arrayContaining(['shoot', 'run-shoot', 'jump-shoot']),
    );
    expect(neededHeroAnimations({ playStyle: 'armedClimber' })).toContain('shoot');
    expect(
      neededHeroAnimations({ playStyle: 'acrobat', abilityLoadout: [{ kind: 'projectile' }] }),
    ).toContain('shoot');
    expect(neededHeroAnimations({ playStyle: 'towerClimber' })).toEqual(minimal);
    expect(HERO_ANIMATIONS).toEqual(expect.arrayContaining(minimal));
    expect(heroAnimationPlan(['idle', 'run', 'jump', 'attack'], minimal).fallbacks).toEqual({
      attack: 'idle',
    });
  });
});

describe('hero usage totals', () => {
  it('counts the body choice and the head step’s calls, not other art', () => {
    const rows = [
      { stage: 'hero-body', costUsd: 0.001, failed: false },
      { stage: 'image:hero-head:run/try-0', costUsd: 0.04, failed: false },
      { stage: 'segment:hero-head:run/try-0/face', costUsd: 0.0025, failed: false },
      { stage: 'image:hero-head:run/try-1', costUsd: 0, failed: true },
      { stage: 'image:keyArt', costUsd: 0.04, failed: false },
    ];
    expect(heroUsageTotals(rows, 'hero-head')).toEqual({ paidCalls: 3, costUsd: 0.0435 });
  });
});

export type { GameMetaFile };

describe('the hero module on its own', () => {
  const kit = { playStyle: 'meleeAction' as const };
  const setup = async () => {
    const lib = await library();
    const options = {
      library: lib,
      pipelineId: 'head-edit',
      model: 'mock',
      seed: 'j-1',
      mock: false,
    };
    const pick = await choosePlatformer2Body(
      heroBrief('A rooftop courier', 'a courier', kit),
      options,
    );
    const head = { image: await photo(), kind: 'photo' as const };
    return { options, pick, head };
  };

  it('ignores the forced-failure hook outside mock mode', async () => {
    const { options, pick, head } = await setup();
    const hero = await makePlatformer2Hero(
      pick,
      head,
      kit,
      { ...options, mockFail: 'all' },
      mockHeroCalls(null),
    );
    expect(hero.record.outcome).toBe('generated');
    expect(hero.record.animations).toMatchObject({
      needed: ['idle', 'run', 'jump', 'attack'],
      fallbacks: { attack: 'idle' },
    });
  });

  it('an edit that throws: the plain-head fallback, with the reason', async () => {
    const { options, pick, head } = await setup();
    const hero = await makePlatformer2Hero(pick, head, kit, options, {
      ...mockHeroCalls(null),
      edit: async () => {
        throw new Error('provider down');
      },
    });
    expect(hero.record).toMatchObject({ outcome: 'plain-head', fallback: { used: true } });
    expect(hero.record.fallback.reason).toMatch(/provider down/);
    expect(await magentaPixels(hero.sheets.get(1)!)).toBe(0);
  });

  it('a head step that takes too long: the plain-head fallback', async () => {
    const { options, pick, head } = await setup();
    const hero = await makePlatformer2Hero(
      pick,
      head,
      kit,
      { ...options, timeoutMs: 50 },
      {
        ...mockHeroCalls(null),
        edit: () => new Promise<Buffer>(() => {}),
      },
    );
    expect(hero.record.outcome).toBe('plain-head');
    expect(hero.record.fallback.reason).toMatch(/took longer than/);
  });

  it('an unreadable library: the built-in mannequin, never a throw', async () => {
    const pick = await choosePlatformer2Body(heroBrief('x', 'y', kit), {
      library: join(tempDir('sparkade-p2-bad-'), 'missing'),
      seed: 's',
    });
    expect(pick.entry).toBeNull();
    const hero = await makePlatformer2Hero(
      pick,
      null,
      kit,
      { library: null, pipelineId: 'head-edit', model: 'm', seed: 's', mock: true },
      mockHeroCalls(null),
    );
    expect(hero.record.outcome).toBe('builtin-plain');
  });

  it('asks the model once when the brief points to no body, and records its choice', async () => {
    const lib = await library();
    const ask = vi.fn(async () =>
      JSON.stringify({ bodyId: 'astronaut-01', reason: 'Space suit.' }),
    );
    const pick = await choosePlatformer2Body(
      heroBrief('A wobbly jelly bounces about', 'a wobbly green jelly', kit),
      { library: lib, seed: 's' },
      { ask },
    );
    expect(ask).toHaveBeenCalledTimes(1);
    expect(pick.choice).toMatchObject({
      bodyId: 'astronaut-01',
      method: 'model',
      reason: 'Space suit.',
    });
    expect(pick.ask).toEqual({ asked: true, reason: expect.stringMatching(/poor fit/) });
    expect(pick.artDescription).toMatch(/white space suit/);
  });

  it('skips the text call when the keyword scorer’s choice is a good fit', async () => {
    const lib = await library();
    const ask = vi.fn(async () =>
      JSON.stringify({ bodyId: 'astronaut-01', reason: 'Space suit.' }),
    );
    const pick = await choosePlatformer2Body(
      heroBrief('A courier', 'a courier', kit),
      { library: lib, seed: 's' },
      { ask },
    );
    expect(ask).not.toHaveBeenCalled();
    expect(pick.choice).toMatchObject({ bodyId: 'courier-01', method: 'keywords', fit: 'good' });
    expect(pick.ask).toEqual({ asked: false, reason: expect.stringMatching(/good fit/) });
    expect(Date.parse(pick.chosenAt)).toBeGreaterThanOrEqual(Date.parse(pick.startedAt));
    // The record carries which happened.
    const hero = await makePlatformer2Hero(
      pick,
      { image: await photo(), kind: 'photo' },
      kit,
      { library: lib, pipelineId: 'head-edit', model: 'mock', seed: 's', mock: false },
      mockHeroCalls(null),
    );
    expect(hero.record.body.ask).toEqual(pick.ask);
    expect(hero.record.bodyChosenAt).toBe(pick.chosenAt);
    expect(Date.parse(hero.record.headStartedAt!)).toBeGreaterThanOrEqual(
      Date.parse(pick.chosenAt),
    );
  });

  it('settles a gardener without a call: the nearest look rests on the brief', async () => {
    const lib = await library();
    const ask = vi.fn(async () => JSON.stringify({ bodyId: 'astronaut-01', reason: 'x' }));
    const brief = heroBrief('A gardener tends a glasshouse', 'a gardener in overalls', kit);
    const pick = await choosePlatformer2Body(brief, { library: lib, seed: 's' }, { ask });
    expect(ask).not.toHaveBeenCalled();
    expect(pick.choice).toMatchObject({ method: 'nearest', fit: 'poor', settled: true });
    expect(pick.ask).toEqual({ asked: false, reason: expect.stringMatching(/settled without a call/) });
    const again = await choosePlatformer2Body(brief, { library: lib, seed: 's' }, { ask });
    expect(again.choice.bodyId).toBe(pick.choice.bodyId);
  });

  // The old rule asked the model on a tie between two named bodies; ties now
  // follow bodyTieRule (no call), so the same brief and seed give the same body.
  it('never asks on a tie or a clear winner; asks only on an unsettled poor fit', () => {
    const candidate = (bodyId: string, score: number, named: boolean) => ({
      bodyId,
      score,
      matched: [named ? 'courier (name)' : 'jacket (outfit)'],
      missing: [],
    });
    const good = { method: 'keywords' as const, fit: 'good' as const };
    expect(bodyAskNeed({ ...good, candidates: [candidate('a', 9, true), candidate('b', 4, true)] })).toBeNull();
    expect(bodyAskNeed({ ...good, candidates: [candidate('a', 9, true), candidate('b', 9, false)] })).toBeNull();
    expect(
      bodyAskNeed({ ...good, candidates: [candidate('a', 9, true), candidate('b', 9, true)] }),
    ).toBeNull();
    expect(
      bodyAskNeed({ method: 'nearest', fit: 'poor', candidates: [candidate('a', 3, false)] }),
    ).toMatch(/poor fit/);
    expect(
      bodyAskNeed({
        method: 'nearest',
        fit: 'poor',
        settled: true,
        candidates: [candidate('a', 3, false)],
      }),
    ).toBeNull();
    expect(bodyAskNeed({ method: 'builtin', fit: 'poor', candidates: [] })).toBeNull();
  });
});

describe('the platformer2 estimate', () => {
  it("drops today's player art and adds the head step", () => {
    expect(estimatePlatformer2ImageCount(true)).toBe(
      estimateImageCount(true, 'platformer') - 17 + 5,
    );
    expect(estimatePlatformer2ImageCount(false)).toBe(
      estimateImageCount(false, 'platformer') - 17 + 5,
    );
    const config = new ConfigStore(tempDir('sparkade-p2-estimate-')).get();
    const p2 = platformer2GenerationEstimate(config, true, false);
    const platformer = generationEstimate(config, true, 'platformer', false);
    expect(p2.usd).not.toBeNull();
    expect(p2.usd!).toBeLessThan(platformer.usd!);
  });
});
