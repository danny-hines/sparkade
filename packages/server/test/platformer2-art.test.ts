// platformer2 presentation art draws the hero the game plays: the key art,
// the player portraits and every story scene are told the chosen body's
// outfit (in place of the design's costume) under the player's own head, or a bare one, and the key art
// is shown the body's idle frame (beside the photo when there is one). Mock
// mode; every image call's prompt and reference is read back through
// SPARKADE_MOCK_IMAGE_DUMP.
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JobRecord } from '@sparkade/shared';
import { loadBodyCatalogue, describeBodyForArt } from '../src/assets/body-library';
import {
  bodyReferenceFrame,
  libraryHeroArt,
  libraryHeroArtConcept,
  libraryHeroPersonWords,
} from '../src/assets/platformer2-art';
import { GenerationRunner } from '../src/pipeline/runner';
import { MockProvider } from '../src/providers/mock';
import { SseHub } from '../src/pipeline/sse';
import { ConfigStore } from '../src/storage/config';
import { Db } from '../src/storage/db';
import { GameFiles } from '../src/storage/files';
import { ASTRONAUT, COURIER, writeSyntheticLibrary } from './helpers/synthetic-body-library';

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
  const root = tempDir('sparkade-p2-art-');
  const db = new Db(root);
  cleanup.push(() => db.close());
  const files = filesFactory?.(root) ?? new GameFiles(root);
  const runner = new GenerationRunner(db, files, new ConfigStore(root), new SseHub());
  return { root, db, files, runner };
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

// The design's costume: distinctive items no body has.
const COSTUME = /breastplate|plumed|tabard|scimitar|feathered/i;
const PHOTO_CONCEPT =
  'From the neck down: a gilded breastplate over a violet tabard, a feathered cape and a jeweled scimitar.';
const NO_PHOTO_CONCEPT =
  'Adult astronaut Kai Moss with curly red hair, wearing a gilded breastplate, a plumed helmet and a feathered cape.';

/** Every design answer gets `heroConcept`. */
function designHeroConcept(heroConcept: string) {
  const original = MockProvider.prototype.complete;
  vi.spyOn(MockProvider.prototype, 'complete').mockImplementation(async function (
    this: MockProvider,
    req,
  ) {
    const res = await original.call(this, req);
    try {
      const doc = JSON.parse(res.text) as Record<string, unknown>;
      if (typeof doc['heroConcept'] === 'string' && Array.isArray(doc['levelPlan']))
        return { ...res, text: JSON.stringify({ ...doc, heroConcept }) };
    } catch {
      // not JSON: not the design
    }
    return res;
  });
}

type Call = { role: string; prompt: string; reference: Buffer | null };
function dumpedCalls(dir: string): Call[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith('.txt'))
    .sort()
    .map((f) => {
      const name = f.slice(0, -4);
      const ref = join(dir, `${name}-reference.png`);
      let reference: Buffer | null = null;
      try {
        reference = readFileSync(ref);
      } catch {
        reference = null;
      }
      return {
        role: name.replace(/^\d+-/, ''),
        prompt: readFileSync(join(dir, f), 'utf8'),
        reference,
      };
    });
}

async function magentaPixels(png: Buffer): Promise<number> {
  const { data } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let count = 0;
  for (let p = 0; p < data.length; p += 4)
    if (data[p + 3]! > 0 && Math.min(data[p]!, data[p + 2]!) - data[p + 1]! > 50) count++;
  return count;
}

async function run(options: {
  photo: boolean;
  prompt: string;
  key: string;
  files?: (root: string) => GameFiles;
}) {
  const library = await writeSyntheticLibrary(tempDir('sparkade-p2-art-library-'));
  vi.stubEnv('SPARKADE_BODY_LIBRARY', library);
  const dump = tempDir('sparkade-p2-art-dump-');
  vi.stubEnv('SPARKADE_MOCK_IMAGE_DUMP', dump);
  const h = harness(options.files);
  const { jobId, gameId } = h.runner.createJob({
    promptText: options.prompt,
    sourceKind: 'typed',
    requestedArchetype: 'platformer2',
    creationBrief: { version: 1, archetype: 'platformer' },
    ...(options.photo ? { photo: await photo() } : {}),
    idempotencyKey: options.key,
  });
  const job = await finished(h.db, jobId);
  const catalogue = await loadBodyCatalogue(library);
  return { h, jobId, gameId, job, dump, catalogue };
}

const ART_ROLES =
  /^(keyArt|storyIntro|storyBoss|storyVictory|storyDefeat|portrait|portrait-defeat)$/;

describe('platformer2 art words', () => {
  it('keeps the person from a no-photo concept and drops the costume', () => {
    expect(libraryHeroPersonWords(NO_PHOTO_CONCEPT, false)).toBe(
      'adult astronaut Kai Moss with curly red hair',
    );
    expect(
      libraryHeroPersonWords(
        'Adult astronaut Mira Voss with short dark hair, wearing a white hard-shell spacesuit with orange chest stripes.',
        false,
      ),
    ).toBe('adult astronaut Mira Voss with short dark hair');
    expect(libraryHeroPersonWords('You wear a scarlet coat and a plumed hat.', false)).toBe('');
    expect(libraryHeroPersonWords('A hooded ranger with red hair in a green cloak', false)).toBe(
      'a ranger with red hair',
    );
    // A photo rules the person; a neck-down concept is all costume.
    expect(libraryHeroPersonWords(NO_PHOTO_CONCEPT, true)).toBe('');
    expect(libraryHeroPersonWords(PHOTO_CONCEPT, false)).toBe('');
  });

  it('describes the body’s outfit, the exact-outfit rule and the head, under 500 characters', () => {
    const artDescription = describeBodyForArt({
      outfit:
        'an astronaut in a bulky white space suit with light gray ribbed joints at the elbows and knees, an orange stripe down each arm and each leg, an orange chest panel, white gloves and white boots with dark gray soles',
    })!;
    for (const hasPhoto of [true, false]) {
      const concept = libraryHeroArtConcept({
        heroConcept: hasPhoto ? PHOTO_CONCEPT : NO_PHOTO_CONCEPT,
        hasPhoto,
        artDescription,
        playStyle: 'runAndGun',
      });
      expect(concept).toContain(artDescription.replace(/\.$/, ''));
      expect(concept).toMatch(/Exactly this outfit in every picture, nothing added/);
      // A player keeps what they wear on their head; a made-up hero wears nothing there.
      if (hasPhoto) {
        expect(concept).toMatch(/Head as in the photo: headwear stays on/);
        expect(concept).not.toMatch(/Head bare/);
      } else expect(concept).toMatch(/Head bare, face clearly visible: no helmet/);
      expect(concept).toMatch(/shots fire from an open hand/);
      expect(concept).not.toMatch(COSTUME);
      // The portrait prompts keep the first 500 characters of a hero concept.
      if (hasPhoto) expect(concept.length).toBeLessThanOrEqual(500);
      else expect(concept).toMatch(/^The hero is adult astronaut Kai Moss with curly red hair\./);
    }
  });

  it('keeps the design’s concept and today’s reference for a body with no outfit', async () => {
    const art = await libraryHeroArt({
      entry: null,
      artDescription: null,
      heroConcept: PHOTO_CONCEPT,
      photo: await photo(),
    });
    expect(art).toEqual({ heroConcept: PHOTO_CONCEPT, reference: null });
  });
});

describe('the body reference frame', () => {
  it('is the idle frame enlarged without smoothing, with a blank head and no magenta', async () => {
    const library = await writeSyntheticLibrary(tempDir('sparkade-p2-art-frame-'));
    const catalogue = await loadBodyCatalogue(library);
    const entry = catalogue.entries.find((e) => e.id === COURIER.id)!;
    const frame = await bodyReferenceFrame(entry);
    const meta = await sharp(frame).metadata();
    expect([meta.width, meta.height]).toEqual([1024, 1024]);
    const panel = await sharp(
      await bodyReferenceFrame(entry, { width: 480, height: 880 }),
    ).metadata();
    expect([panel.width, panel.height]).toEqual([480, 880]);
    expect(await magentaPixels(frame)).toBe(0);
    // The courier's blue torso is there, in hard-edged pixels (few colours).
    const { data } = await sharp(frame).raw().toBuffer({ resolveWithObject: true });
    const colours = new Set<number>();
    let torso = 0;
    for (let p = 0; p < data.length; p += 3) {
      colours.add((data[p]! << 16) | (data[p + 1]! << 8) | data[p + 2]!);
      if (data[p] === 20 && data[p + 1] === 70 && data[p + 2] === 220) torso++;
    }
    expect(torso).toBeGreaterThan(1000);
    expect(colours.size).toBeLessThan(16);
    // Deterministic, so a retried job's key art has the same reference.
    expect((await bodyReferenceFrame(entry)).equals(frame)).toBe(true);
  });
});

describe('platformer2 art prompts and references (mock)', () => {
  it('with a photo: the body’s outfit and the player’s own head everywhere; the key art sees photo and body', async () => {
    designHeroConcept(PHOTO_CONCEPT);
    const { job, gameId, h, dump, catalogue } = await run({
      photo: true,
      key: 'p2-art-photo',
      prompt:
        'A ninja courier races across moonlit rooftops to deliver a secret letter, fighting hand to hand.',
    });
    expect(job.status).toBe('done');
    const record = h.files.readMeta(gameId)!.platformer2Hero!;
    expect(record.body?.id).toBe(COURIER.id);
    const outfit = describeBodyForArt({ outfit: COURIER.outfit })!;
    // meta still records the outfit sentence the art was told.
    expect(record.artDescription).toBe(outfit);
    const calls = dumpedCalls(dump).filter((c) => ART_ROLES.test(c.role));
    expect(calls.map((c) => c.role).sort()).toEqual([
      'keyArt',
      'portrait',
      'portrait-defeat',
      'storyBoss',
      'storyDefeat',
      'storyIntro',
      'storyVictory',
    ]);
    for (const call of calls) {
      expect(call.prompt, call.role).toContain(outfit.replace(/\.$/, ''));
      expect(call.prompt, call.role).toMatch(/headwear stays on, no hair guessed under it/);
      expect(call.prompt, call.role).not.toMatch(/Head bare/);
      expect(call.prompt, call.role).toMatch(/Exactly this outfit in every picture, nothing added/);
      expect(call.prompt, call.role).not.toMatch(COSTUME);
    }
    // The key art: an edit with the photo beside the body frame.
    const keyArt = calls.find((c) => c.role === 'keyArt')!;
    expect(keyArt.prompt).toMatch(/^The reference board has two panels\. LEFT: the player's photo/);
    const entry = catalogue.entries.find((e) => e.id === COURIER.id)!;
    const expected = await libraryHeroArt({
      entry,
      artDescription: outfit,
      heroConcept: PHOTO_CONCEPT,
      photo: await photo(),
    });
    expect(expected.reference?.kind).toBe('photo-board');
    expect(keyArt.reference?.equals(expected.reference!.image)).toBe(true);
    expect(await magentaPixels(keyArt.reference!)).toBe(0);
  }, 200_000);

  it('without a photo: the person kept, the costume dropped; the key art is an edit of the body frame', async () => {
    designHeroConcept(NO_PHOTO_CONCEPT);
    const { job, gameId, h, dump, catalogue, jobId } = await run({
      photo: false,
      key: 'p2-art-nophoto',
      prompt: 'An astronaut explores an abandoned moon base, armed with a laser pistol.',
    });
    expect(job.status).toBe('done');
    const record = h.files.readMeta(gameId)!.platformer2Hero!;
    expect(record).toMatchObject({ body: { id: ASTRONAUT.id }, headReference: 'picture' });
    const outfit = describeBodyForArt({ outfit: ASTRONAUT.outfit })!;
    const calls = dumpedCalls(dump).filter((c) => ART_ROLES.test(c.role));
    // No photo: no player portraits, as today.
    expect(calls.map((c) => c.role).sort()).toEqual([
      'keyArt',
      'storyBoss',
      'storyDefeat',
      'storyIntro',
      'storyVictory',
    ]);
    for (const call of calls) {
      expect(call.prompt, call.role).toContain(
        'The hero is adult astronaut Kai Moss with curly red hair',
      );
      expect(call.prompt, call.role).toContain(outfit.replace(/\.$/, ''));
      expect(call.prompt, call.role).toMatch(/no helmet \(it is off and out of sight\)/);
      expect(call.prompt, call.role).not.toMatch(COSTUME);
    }
    const keyArt = calls.find((c) => c.role === 'keyArt')!;
    expect(keyArt.prompt).toMatch(/^The reference image is the game's pixel-art hero body/);
    const frame = await bodyReferenceFrame(catalogue.entries.find((e) => e.id === ASTRONAUT.id)!);
    expect(keyArt.reference?.equals(frame)).toBe(true);
    // The early key art is kept, and the head still comes from it.
    const keyArtEvents = h.db
      .generationEventsForJob(jobId)
      .map((e) => e.payload?.keyArt)
      .filter(Boolean);
    expect(keyArtEvents).toEqual(['early-start', 'early-kept']);
    expect(h.db.usageForGame(gameId).filter((r) => r.stage === 'image:keyArt')).toHaveLength(1);
  }, 200_000);

  it('a retried job repeats no art call', async () => {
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
    designHeroConcept(PHOTO_CONCEPT);
    const { job, gameId, h, jobId } = await run({
      photo: true,
      key: 'p2-art-retry',
      prompt:
        'A ninja courier races across moonlit rooftops to deliver a secret letter, fighting hand to hand.',
      files: (root) => new FailFirstPublishFiles(root),
    });
    expect(job).toMatchObject({ status: 'failed', attempt: 1 });
    const artCalls = () =>
      h.db.usageForGame(gameId).filter((r) => /^image:(keyArt|story|portrait)/.test(r.stage))
        .length;
    const before = artCalls();
    expect(before).toBe(7);
    expect(h.runner.retryJob(gameId)).toEqual({ jobId });
    expect(await finished(h.db, jobId)).toMatchObject({ status: 'done', attempt: 2 });
    expect(artCalls()).toBe(before);
  }, 200_000);
});
