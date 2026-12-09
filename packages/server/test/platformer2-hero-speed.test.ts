// The platformer2 hero's speed work: the key-art reference prepared for the
// head step, the hero's lane in the image queue, the head step's time limit,
// and the staging folder of an ordinary job that fails in the spec passes.
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JobRecord } from '@sparkade/shared';
import {
  mockFaceSegment,
  type FaceSegmentFn,
  type ImageEditFn,
} from '../src/assets/character-pipelines/index';
import {
  PICTURE_HEAD_ONLY,
  bodyInput,
  PLATFORMER2_HERO_CALL_BUDGET,
  choosePlatformer2Body,
  findPictureFace,
  headDeadline,
  pictureHeadCrop,
  heroBrief,
  makePlatformer2Hero,
  mockHeroCalls,
  pictureReference,
} from '../src/pipeline/platformer2-hero';
import { GenerationRunner } from '../src/pipeline/runner';
import { SseHub } from '../src/pipeline/sse';
import { MockProvider } from '../src/providers/mock';
import { ProviderAuthError } from '../src/providers/base';
import { ConfigStore } from '../src/storage/config';
import { Db } from '../src/storage/db';
import { GameFiles } from '../src/storage/files';
import { writeSyntheticLibrary } from './helpers/synthetic-body-library';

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
const tempDir = (prefix: string) => {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};

/** A 480x270 stand-in key art: dark scenery, a hero with a skin-coloured face
 * (dark eyes and hair) at (232, 70), an orange suit below it, and a skin-
 * coloured glow far to the right where a villain would stand. */
async function keyArt(withFace = true): Promise<Buffer> {
  const box = (w: number, h: number, color: string) =>
    sharp({ create: { width: w, height: h, channels: 3, background: color } }).png().toBuffer();
  const layers = [
    { input: await box(40, 90, '#e2702a'), left: 212, top: 88 }, // suit
    { input: await box(26, 26, '#e0ac8a'), left: 420, top: 120 }, // a skin-coloured glow, off to the side
  ];
  if (withFace)
    layers.push(
      { input: await box(28, 10, '#2a1a10'), left: 218, top: 50 }, // hair
      { input: await box(24, 26, '#e0ac8a'), left: 220, top: 58 }, // face
      { input: await box(4, 3, '#1a1010'), left: 236, top: 66 }, // eye
    );
  return sharp({ create: { width: 480, height: 270, channels: 3, background: '#1b2340' } })
    .composite(layers)
    .png()
    .toBuffer();
}

describe('the key-art reference for the head step', () => {
  it('finds the hero’s face in the middle of the key art, not the glow at the side', async () => {
    const face = await findPictureFace(await keyArt());
    expect(face).not.toBeNull();
    expect(Math.abs(face!.x - 232)).toBeLessThan(12);
    expect(Math.abs(face!.y - 71)).toBeLessThan(12);
    expect(await findPictureFace(await keyArt(false))).toBeNull();
  });

  it('cuts the head and shoulders out, enlarged without smoothing, and asks for the head alone', async () => {
    const image = await keyArt();
    const ref = await pictureReference({ image, kind: 'picture', description: 'the hero of this game, Mara' });
    expect(ref.kind).toBe('picture');
    // The design's words are left out: the picture alone says what the hero looks like.
    expect(ref.description).toBe(
      `a close-up of the head and shoulders of the hero of this game, exactly as drawn in this picture; ${PICTURE_HEAD_ONLY}`,
    );
    const meta = await sharp(ref.image).metadata();
    expect([meta.width, meta.height]).toEqual([240, 340]);
    // Pixel-preserving: only the key art's own colours, no blended edges.
    const own = new Set(['1b2340', 'e2702a', 'e0ac8a', '2a1a10', '1a1010']);
    const { data } = await sharp(ref.image).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const seen = new Set<string>();
    for (let p = 0; p < data.length; p += 3)
      seen.add([data[p]!, data[p + 1]!, data[p + 2]!].map((v) => v.toString(16).padStart(2, '0')).join(''));
    for (const color of seen) expect(own).toContain(color);
    // The face is in the upper half of the crop.
    expect(seen).toContain('e0ac8a');
  });

  it('keeps the whole picture when no face is found', async () => {
    const image = await keyArt(false);
    const ref = await pictureReference({ image, kind: 'picture', description: 'the hero' });
    expect(ref.image).toBe(image);
    expect(ref.description).toBe(`the hero of this game, exactly as drawn in this picture; ${PICTURE_HEAD_ONLY}`);
  });

  it('the head step’s boards carry the prepared crop in the reference corner', async () => {
    const lib = await writeSyntheticLibrary(tempDir('sparkade-p2s-lib-'));
    const options = { library: lib, pipelineId: 'head-edit', model: 'mock', seed: 's', mock: false };
    const kit = { playStyle: 'meleeAction' as const };
    const pick = await choosePlatformer2Body(heroBrief('A rooftop courier', 'a courier', kit), options);
    const head = { image: await keyArt(), kind: 'picture' as const, description: 'the hero of this game, Mara' };
    const sent: { image: Buffer; prompt: string }[] = [];
    const calls = mockHeroCalls(null);
    const hero = await makePlatformer2Hero(pick, head, kit, options, {
      ...calls,
      edit: async (request) => {
        sent.push(request);
        return calls.edit(request);
      },
    });
    expect(hero.record).toMatchObject({ outcome: 'generated', headReference: 'picture' });
    expect(hero.record.headReferenceCrop?.method).toMatch(/^(outfit|outfit\+face|face)$/);
    const sheet = (await bodyInput(pick.entry!)).layers?.[1]?.sheet;
    const crop = await sharp((await pictureReference(head, sheet)).image).removeAlpha().raw().toBuffer();
    const corner = await sharp(sent[0]!.image)
      .extract({ left: 8, top: 8, width: 240, height: 340 })
      .removeAlpha()
      .raw()
      .toBuffer();
    let diff = 0;
    for (let i = 0; i < corner.length; i++) diff += Math.abs(corner[i]! - crop[i]!);
    expect(diff / corner.length).toBeLessThan(2);
    expect(sent[0]!.prompt).toContain('a close-up of the head and shoulders of the hero of this game');
    expect(sent[0]!.prompt).not.toContain('Mara');
  });
});

/** A body sheet stand-in: a white suit with orange stripes on transparency. */
async function outfitSheet(): Promise<Buffer> {
  const box = (w: number, h: number, color: string) =>
    sharp({ create: { width: w, height: h, channels: 4, background: color } }).png().toBuffer();
  return sharp({ create: { width: 64, height: 96, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([
      { input: await box(30, 70, '#f8f8f8'), left: 17, top: 20 },
      { input: await box(4, 70, '#f85a04'), left: 20, top: 20 },
      { input: await box(4, 70, '#f85a04'), left: 40, top: 20 },
      { input: await box(20, 20, '#ff00ff'), left: 22, top: 0 }, // the magenta ball
    ])
    .png()
    .toBuffer();
}

/** A 480x270 busy key art: scattered scenery blocks in many colours, a bare
 * skin-coloured hand with dark sparks low in the middle (where the old face
 * finder looked), and the hero in the outfit with a head of the given skin
 * and hair at (240, 60). */
async function busyKeyArt(skin: string, hair: string): Promise<Buffer> {
  const box = (w: number, h: number, color: string) =>
    sharp({ create: { width: w, height: h, channels: 3, background: color } }).png().toBuffer();
  const scenery = ['#2b3a55', '#3f5d4a', '#6b5b3e', '#1e2a2a', '#55606e', '#7a4030', '#28406a', '#4a6a3a'];
  const layers: { input: Buffer; left: number; top: number }[] = [];
  let seed = 7;
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let i = 0; i < 160; i++)
    layers.push({
      input: await box(6 + Math.floor(rand() * 30), 6 + Math.floor(rand() * 24), scenery[i % scenery.length]!),
      left: Math.floor(rand() * 440),
      top: Math.floor(rand() * 240),
    });
  layers.push(
    { input: await box(60, 150, '#f6f4f0'), left: 210, top: 92 }, // suit
    { input: await box(6, 150, '#f45c08'), left: 216, top: 92 }, // stripes
    { input: await box(6, 150, '#f45c08'), left: 258, top: 92 },
    { input: await box(30, 10, hair), left: 225, top: 42 }, // hair
    { input: await box(26, 36, skin), left: 227, top: 50 }, // face
    { input: await box(4, 3, '#0c0808'), left: 242, top: 62 }, // eye
    { input: await box(12, 12, '#e0ac8a'), left: 160, top: 170 }, // a bare hand
    { input: await box(3, 3, '#201010'), left: 164, top: 174 }, // sparks on it
    { input: await box(3, 3, '#201010'), left: 158, top: 180 },
  );
  return sharp({ create: { width: 480, height: 270, channels: 3, background: '#141a2c' } })
    .composite(layers)
    .png()
    .toBuffer();
}

describe('finding the hero’s head from the outfit, any skin tone', () => {
  for (const [who, skin, hair] of [
    ['a dark-skinned hero with black hair', '#5a3825', '#141010'],
    ['a light-skinned hero with blond hair', '#f0c8a8', '#d8a848'],
  ] as const)
    it(`cuts the head and shoulders of ${who} on a busy background`, async () => {
      const image = await busyKeyArt(skin, hair);
      const { reference, crop } = await pictureHeadCrop(
        { image, kind: 'picture', description: 'the hero of this game, a blond astronaut' },
        await outfitSheet(),
      );
      expect(crop.method).toMatch(/^outfit/);
      expect(Math.abs(crop.head!.x - 240)).toBeLessThan(14);
      expect(Math.abs(crop.head!.y - 66)).toBeLessThan(16);
      // The whole head is inside the crop, and the crop is a head and shoulders, not the scene.
      const c = crop.crop!;
      expect(c.left).toBeLessThanOrEqual(225);
      expect(c.left + c.width).toBeGreaterThanOrEqual(255);
      expect(c.top).toBeLessThanOrEqual(42);
      expect(c.top + c.height).toBeGreaterThanOrEqual(92);
      expect(c.width).toBeLessThan(200);
      expect(crop.figure).not.toBeNull();
      expect(reference.description).not.toContain('blond');
      // The reference shows the hero's own skin.
      const { data } = await sharp(reference.image).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      const want = [1, 3, 5].map((i) => parseInt(skin.slice(i, i + 2), 16));
      let skinPixels = 0;
      for (let p = 0; p < data.length; p += 3)
        if (data[p] === want[0] && data[p + 1] === want[1] && data[p + 2] === want[2]) skinPixels++;
      expect(skinPixels / (data.length / 3)).toBeGreaterThan(0.03);
    });

  it('without the outfit in the picture falls back to a wider crop, then the whole picture', async () => {
    const plain = await pictureHeadCrop({ image: await keyArt(), kind: 'picture' }, await outfitSheet());
    expect(plain.crop.method).toBe('face');
    const none = await pictureHeadCrop({ image: await keyArt(false), kind: 'picture' }, await outfitSheet());
    expect(none.crop.method).toBe('whole');
    expect(none.reference.image).toBeInstanceOf(Buffer);
  });
});

// ---------------------------------------------------------------------------

type SlotRunner = {
  withImageCallSlot<T>(signal: AbortSignal, call: () => Promise<T>, lane?: 'shared' | 'hero'): Promise<T>;
};
const slotRunner = (limit: number, heroSlots?: number): SlotRunner => {
  vi.stubEnv('SPARKADE_IMAGE_CONCURRENCY', String(limit));
  if (heroSlots !== undefined) vi.stubEnv('SPARKADE_HERO_IMAGE_SLOTS', String(heroSlots));
  return new GenerationRunner({} as never, {} as never, {} as never, {} as never) as unknown as SlotRunner;
};
const settle = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};
/** Calls that start, log their name and hold their slot until released. */
function held(runner: SlotRunner, signal: AbortSignal) {
  const started: string[] = [];
  const releases = new Map<string, () => void>();
  const call = (name: string, lane?: 'hero') =>
    runner.withImageCallSlot(
      signal,
      () =>
        new Promise<void>((resolve) => {
          started.push(name);
          releases.set(name, resolve);
        }),
      lane,
    );
  return { started, call, release: (name: string) => releases.get(name)!() };
}

describe('the hero’s lane in the image queue', () => {
  it('a hero call starts at once while bulk art fills the shared slots', async () => {
    const q = held(slotRunner(2), new AbortController().signal);
    void q.call('art-1');
    void q.call('art-2');
    void q.call('art-3');
    void q.call('hero-1', 'hero');
    await settle();
    expect(q.started).toEqual(['art-1', 'art-2', 'hero-1']);
  });

  it('beyond its own slots a hero call takes the next shared slot ahead of waiting art', async () => {
    const q = held(slotRunner(1, 1), new AbortController().signal);
    void q.call('art-1');
    void q.call('art-2');
    void q.call('hero-1', 'hero');
    void q.call('hero-2', 'hero');
    await settle();
    expect(q.started).toEqual(['art-1', 'hero-1']);
    q.release('art-1');
    await settle();
    expect(q.started).toEqual(['art-1', 'hero-1', 'hero-2']);
    q.release('hero-1'); // its lane slot has no hero waiter left: art-2 still waits for a shared slot
    await settle();
    expect(q.started).toEqual(['art-1', 'hero-1', 'hero-2']);
    q.release('hero-2');
    await settle();
    expect(q.started).toEqual(['art-1', 'hero-1', 'hero-2', 'art-2']);
  });

  it('without hero calls the shared queue is first come, first served at the limit', async () => {
    const q = held(slotRunner(2), new AbortController().signal);
    for (const name of ['a', 'b', 'c', 'd', 'e']) void q.call(name);
    await settle();
    expect(q.started).toEqual(['a', 'b']);
    q.release('b');
    await settle();
    q.release('a');
    await settle();
    expect(q.started).toEqual(['a', 'b', 'c', 'd']);
  });

  it('an ordinary platformer job never uses the hero lane', async () => {
    const root = tempDir('sparkade-p2s-plain-');
    const db = new Db(root);
    cleanup.push(() => db.close());
    const runner = new GenerationRunner(db, new GameFiles(root), new ConfigStore(root), new SseHub());
    const spy = vi.spyOn(
      runner as unknown as { withImageCallSlot: SlotRunner['withImageCallSlot'] },
      'withImageCallSlot',
    );
    const { jobId } = runner.createJob({
      promptText: 'A ninja courier races across moonlit rooftops to deliver a secret letter.',
      sourceKind: 'typed',
      requestedArchetype: 'platformer',
      idempotencyKey: 'p2s-plain-lane',
    });
    const job = await finished(db, jobId);
    expect(job.status).toBe('done');
    expect(spy.mock.calls.length).toBeGreaterThan(10);
    expect(spy.mock.calls.filter((args) => args[2] === 'hero')).toEqual([]);
  }, 150_000);
});

// ---------------------------------------------------------------------------

describe('the head step’s time limit', () => {
  const png = (color: string) =>
    sharp({ create: { width: 4, height: 4, channels: 3, background: color } }).png().toBuffer();
  const request = (board: number, attempt: number, image: Buffer) => ({
    label: `hero-head:b${board}/try-${attempt}`,
    image,
    prompt: 'p',
    width: 4,
    height: 4,
    board,
    attempt,
  });

  it('before the limit every call is made; after it a retry repeats the last answer, unpaid', async () => {
    const answers = [await png('#ff0000'), await png('#00ff00'), await png('#0000ff')];
    let edits = 0;
    let segments = 0;
    const edit: ImageEditFn = async () => answers[edits++]!;
    const segment: FaceSegmentFn = async () => {
      segments++;
      return [];
    };
    const open = headDeadline({ edit, segment }, 60_000);
    const board = await png('#808080');
    expect(await open.edit(request(0, 0, board))).toBe(answers[0]);
    expect(await open.edit(request(0, 1, board))).toBe(answers[1]);
    expect(open.cut.size).toBe(0);
    open.stop();

    const closed = headDeadline({ edit, segment }, 0);
    const first = await closed.edit(request(1, 0, board)); // a first try is always made
    expect(first).toBe(answers[2]);
    await closed.segment({ label: 'hero-head:b1/try-0/face', image: first, concept: 'face', board: 1, attempt: 0 });
    expect(await closed.edit(request(1, 1, board))).toBe(first);
    expect(await closed.segment({ label: 'hero-head:b1/try-1/face', image: first, concept: 'face', board: 1, attempt: 1 })).toEqual([]);
    expect([edits, segments]).toEqual([3, 1]);
    expect([...closed.cut]).toEqual(['hero-head:b1/try-1']);
    closed.stop();
  });

  it('the first board is retried before the others only when their first tries would still fit before the limit', async () => {
    const first = await png('#ff0000');
    const second = await png('#00ff00');
    let edits = 0;
    const edit: ImageEditFn = async (r) => {
      edits++;
      await new Promise((resolve) => setTimeout(resolve, 60));
      return r.attempt === 0 ? first : second;
    };
    const board = await png('#808080');
    // ~60 ms per edit, limit 150 ms: a retry at ~60 ms would answer at ~120
    // ms, but the other boards' first tries after it not before ~180 ms.
    const tight = headDeadline({ edit, segment: async () => [] }, 150);
    await tight.edit(request(0, 0, board));
    expect(await tight.edit(request(0, 1, board))).toBe(first);
    expect(edits).toBe(1);
    expect([...tight.cut]).toEqual(['hero-head:b0/try-1']);
    tight.stop();
    // Once another board has begun, the same retry needs only its own time.
    edits = 0;
    const late = headDeadline({ edit, segment: async () => [] }, 150);
    await Promise.all([late.edit(request(0, 0, board)), late.edit(request(1, 0, board))]);
    expect(await late.edit(request(0, 1, board))).toBe(second);
    expect(edits).toBe(3);
    late.stop();
  });

  it('a retry still out when the limit passes is not waited for', async () => {
    const first = await png('#ff0000');
    const edit: ImageEditFn = async (r) => (r.attempt === 0 ? first : new Promise<Buffer>(() => {}));
    const limit = headDeadline({ edit, segment: async () => [] }, 40);
    const board = await png('#808080');
    await limit.edit(request(0, 0, board));
    expect(await limit.edit(request(0, 1, board))).toBe(first);
    expect([...limit.cut]).toEqual(['hero-head:b0/try-1']);
    limit.stop();
  });

  it('a retry that could not answer before the limit is not started (nothing paid and left behind)', async () => {
    const first = await png('#ff0000');
    let edits = 0;
    const edit: ImageEditFn = async () => {
      edits++;
      await new Promise((r) => setTimeout(r, 80));
      return first;
    };
    const limit = headDeadline({ edit, segment: async () => [] }, 120);
    const board = await png('#808080');
    await limit.edit(request(0, 0, board)); // answers at ~80 ms; another 80 ms would pass the limit
    expect(await limit.edit(request(0, 1, board))).toBe(first);
    expect(edits).toBe(1);
    expect([...limit.cut]).toEqual(['hero-head:b0/try-1']);
    limit.stop();
  });

  it('judged by the usual edit, one hung edit does not stop a retry that would fit', async () => {
    const first = await png('#ff0000');
    const second = await png('#00ff00');
    const board = await png('#808080');
    // Boards 0 and 1 answer in ~10 ms, board 2 hangs for ~200 ms; limit 400 ms.
    const edit: ImageEditFn = async (r) => {
      await new Promise((resolve) => setTimeout(resolve, r.board === 2 && r.attempt === 0 ? 200 : 10));
      return r.attempt === 0 ? first : second;
    };
    const firstTries = (limit: ReturnType<typeof headDeadline>) =>
      Promise.all([0, 1, 2].map((b) => limit.edit(request(b, 0, board))));
    // By the slowest edit a retry at ~200 ms would answer at ~400 ms: not started.
    const slowest = headDeadline({ edit, segment: async () => [] }, 400);
    await firstTries(slowest);
    expect(await slowest.edit(request(0, 1, board))).toBe(first);
    slowest.stop();
    // By the usual edit (~10 ms) it fits, and is made.
    const usual = headDeadline({ edit, segment: async () => [] }, 400, 'usual');
    await firstTries(usual);
    expect(await usual.edit(request(0, 1, board))).toBe(second);
    expect([...usual.cut]).toEqual([]);
    usual.stop();
  });

  const setup = async () => {
    const lib = await writeSyntheticLibrary(tempDir('sparkade-p2s-lib-'));
    const options = { library: lib, pipelineId: 'head-edit', model: 'mock', seed: 's', mock: false };
    const kit = { playStyle: 'meleeAction' as const };
    const pick = await choosePlatformer2Body(heroBrief('A rooftop courier', 'a courier', kit), options);
    const head = {
      image: await sharp({ create: { width: 200, height: 240, channels: 3, background: '#7b4d34' } })
        .jpeg()
        .toBuffer(),
      kind: 'photo' as const,
    };
    return { options, kit, pick, head };
  };
  /** Faces a quarter of their size: every board's heads read far off size (a
   * soft fault, the sheet stays usable), so every board is tried again. */
  const smallFaces: FaceSegmentFn = async (request) =>
    ((await mockFaceSegment(request)) ?? []).map((mask) => {
      const { left, top, right, bottom } = mask.bounds;
      const cx = (left + right) / 2;
      const cy = (top + bottom) / 2;
      const w = (right - left) / 4;
      const h = (bottom - top) / 4;
      return { ...mask, bounds: { left: cx - w, top: cy - h, right: cx + w, bottom: cy + h } };
    });

  it('at the limit a usable best attempt is kept instead of trying again', async () => {
    const { options, kit, pick, head } = await setup();
    const count = (calls: { edits: number; segments: number }) => {
      const mock = mockHeroCalls(null);
      return {
        edit: async (r: Parameters<ImageEditFn>[0]) => {
          calls.edits++;
          return mock.edit(r);
        },
        segment: async (r: Parameters<FaceSegmentFn>[0]) => {
          calls.segments++;
          return smallFaces(r);
        },
      };
    };
    const slow = { edits: 0, segments: 0 };
    // No call budget here (it is tested below): every flagged board takes all its tries.
    const unlimited = await makePlatformer2Hero(
      pick,
      head,
      kit,
      { ...options, deadlineMs: 600_000, callBudget: Infinity },
      count(slow),
    );
    const boards = unlimited.record.boards.length;
    expect(unlimited.record.boards.every((b) => b.tries === 3)).toBe(true);
    expect(slow.edits).toBe(boards * 3);

    const fast = { edits: 0, segments: 0 };
    const limited = await makePlatformer2Hero(pick, head, kit, { ...options, deadlineMs: 0 }, count(fast));
    expect(limited.record.outcome).toBe('generated');
    expect(limited.record.boards.map((b) => [b.tries, b.chosen])).toEqual(
      Array.from({ length: boards }, () => [1, 0]),
    );
    // The first board's heads alone, then every other board's in one tiled call.
    expect(fast).toEqual({ edits: boards, segments: 2 });
    expect(limited.record.reasons.at(-1)).toMatch(/^time limit: .*kept the best attempt so far \(\d+ retries not made\)$/);
  }, 60_000);

  it('at the limit an unusable board is never kept: the plain-head fallback', async () => {
    const { options, kit, pick, head } = await setup();
    let edits = 0;
    const magenta = mockHeroCalls('head');
    const hero = await makePlatformer2Hero(pick, head, kit, { ...options, deadlineMs: 0 }, {
      edit: async (r) => {
        edits++;
        return magenta.edit(r);
      },
      segment: magenta.segment,
    });
    expect(hero.record.outcome).toBe('plain-head');
    expect(edits).toBe(hero.record.boards.length);
    expect(hero.record.fallback.reason).toMatch(/not usable/);
  }, 60_000);
});

describe('the hero’s call budget', () => {
  const setup = async () => {
    const lib = await writeSyntheticLibrary(tempDir('sparkade-p2b-lib-'));
    const options = {
      library: lib,
      pipelineId: 'head-edit',
      model: 'mock',
      seed: 's',
      mock: false,
      deadlineMs: 600_000,
    };
    const kit = { playStyle: 'meleeAction' as const };
    const pick = await choosePlatformer2Body(heroBrief('A rooftop courier', 'a courier', kit), options);
    const head = {
      image: await sharp({ create: { width: 200, height: 240, channels: 3, background: '#7b4d34' } })
        .jpeg()
        .toBuffer(),
      kind: 'photo' as const,
    };
    return { options, kit, pick, head };
  };
  /** Every face a quarter of its size: every board of every try is flagged
   * (heads far off size, a soft fault: the sheet stays usable). */
  const smallFaces: FaceSegmentFn = async (request) =>
    ((await mockFaceSegment(request)) ?? []).map((mask) => {
      const { left, top, right, bottom } = mask.bounds;
      const cx = (left + right) / 2;
      const cy = (top + bottom) / 2;
      const w = (right - left) / 4;
      const h = (bottom - top) / 4;
      return { ...mask, bounds: { left: cx - w, top: cy - h, right: cx + w, bottom: cy + h } };
    });
  /** A different answer on every try (a real model never answers twice the same). */
  const marked = async (png: Buffer, attempt: number) =>
    sharp(png)
      .composite([
        {
          input: Buffer.from([attempt * 40, 0, 0, 255]),
          raw: { width: 1, height: 1, channels: 4 },
          left: 0,
          top: 0,
        },
      ])
      .png()
      .toBuffer();
  /** Every board left magenta on every try (never twice the same bytes). */
  const magentaEdit: ImageEditFn = (request) =>
    sharp(request.image)
      .composite([
        {
          input: Buffer.from([request.attempt * 40, 0, 0, 255]),
          raw: { width: 1, height: 1, channels: 4 },
          left: 0,
          top: 0,
        },
      ])
      .png()
      .toBuffer();
  const counting = (edit: ImageEditFn, segment: FaceSegmentFn) => {
    const calls = { edits: 0, segments: 0 };
    return {
      calls,
      deps: {
        edit: async (r: Parameters<ImageEditFn>[0]) => {
          calls.edits++;
          return edit(r);
        },
        segment: async (r: Parameters<FaceSegmentFn>[0]) => {
          calls.segments++;
          return segment(r);
        },
      },
    };
  };

  it('never makes more than 10 paid calls, whatever the checks return', async () => {
    const { options, kit, pick, head } = await setup();
    const mock = mockHeroCalls(null);
    const cases = {
      'soft faults on every board and try': [
        async (r: Parameters<ImageEditFn>[0]) => marked(await mock.edit(r), r.attempt),
        smallFaces,
      ],
      'every board unusable on every try': [magentaEdit, mockFaceSegment],
    } as const;
    for (const [name, [edit, segment]] of Object.entries(cases))
      for (const callBudget of [PLATFORMER2_HERO_CALL_BUDGET, 8])
        for (const asked of [false, true]) {
          // A body-choice text call leaves the head step one call fewer.
          const chosen = asked ? { ...pick, ask: { asked: true, reason: 'test' } } : pick;
          const { calls, deps } = counting(edit, segment);
          const hero = await makePlatformer2Hero(chosen, head, kit, { ...options, callBudget }, deps);
          const total = calls.edits + calls.segments + (asked ? 1 : 0);
          const what = `${name}, budget ${callBudget}, asked ${asked}`;
          expect(total, what).toBeLessThanOrEqual(callBudget);
          const { retries } = hero.record;
          expect(retries.wanted).toBe(retries.made + retries.skippedForBudget + retries.skippedForTime);
          // (Every board unusable at the full budget: the first board's retries
          // ride with the next round's segmentation, so 10 calls cover every
          // try of this two-board body.)
          if (callBudget < PLATFORMER2_HERO_CALL_BUDGET || asked) {
            expect(retries.skippedForBudget, what).toBeGreaterThan(0);
            expect(hero.record.reasons.join('; ')).toMatch(/call budget: \d+ retr(y|ies) not made/);
          }
          if (name.includes('unusable')) {
            // Never accepted because the budget ran out: the plain head.
            expect(hero.record.outcome).toBe('plain-head');
            expect(hero.record.fallback.reason).toMatch(/not usable/);
          } else expect(hero.record.outcome).toBe('generated');
        }
  }, 120_000);

  it('never makes more than 10 paid calls when every board misses the photo’s tones on every try', async () => {
    const { options, kit, pick } = await setup();
    // A drawn stand-in for a portrait photo (never a real one): the tone
    // check can read its hair and skin.
    const photo = await sharp(
      Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="480" height="680">
<rect width="480" height="680" fill="#d8dadf"/>
<ellipse cx="240" cy="170" rx="120" ry="95" fill="#8a5a2e"/>
<rect x="200" y="330" width="80" height="120" fill="#e0b090"/>
<rect x="60" y="440" width="360" height="240" rx="40" fill="#3a5a9a"/>
<ellipse cx="240" cy="250" rx="95" ry="125" fill="#e0b090"/>
<ellipse cx="205" cy="235" rx="11" ry="7" fill="#2a2020"/><ellipse cx="275" cy="235" rx="11" ry="7" fill="#2a2020"/>
<ellipse cx="240" cy="315" rx="26" ry="7" fill="#b05a5a"/>
</svg>`),
    )
      .png()
      .toBuffer();
    const mock = mockHeroCalls(null);
    // Every head a colour far from the photo's skin, different on every
    // board and try: the first board misses the photo, every other board the
    // first board, on every try.
    const offTone: ImageEditFn = async (r) => {
      const { data, info } = await sharp(await mock.edit(r))
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      const skin = [224, 172, 135];
      const colour = [30 + r.board * 90, 170, 200 - r.attempt * 40];
      for (let p = 0; p < data.length; p += 3)
        if (data[p] === skin[0] && data[p + 1] === skin[1] && data[p + 2] === skin[2])
          for (let c = 0; c < 3; c++) data[p + c] = colour[c]!;
      return sharp(data, { raw: { width: info.width, height: info.height, channels: 3 } })
        .png()
        .toBuffer();
    };
    for (const asked of [false, true]) {
      const chosen = asked ? { ...pick, ask: { asked: true, reason: 'test' } } : pick;
      const { calls, deps } = counting(offTone, mockFaceSegment);
      const hero = await makePlatformer2Hero(chosen, { image: photo, kind: 'photo' }, kit, options, deps);
      const total = calls.edits + calls.segments + (asked ? 1 : 0);
      expect(total, `asked ${asked}`).toBeLessThanOrEqual(PLATFORMER2_HERO_CALL_BUDGET);
      expect(hero.record.outcome).toBe('generated');
      expect(hero.record.reasons.join('; ')).toMatch(/far from the photo's/);
      const { retries } = hero.record;
      expect(retries.wanted).toBe(retries.made + retries.skippedForBudget + retries.skippedForTime);
      // The first board is retried before the others (the synthetic body
      // has two boards: its first tries take 4 calls, so the budget covers
      // two retries of the first board), and the second board misses it.
      expect(hero.record.boards[0]!.tries).toBe(3);
      expect(retries.made).toBeGreaterThanOrEqual(2);
      expect(hero.record.reasons.join('; ')).toMatch(/unlike the first board's/);
    }
  }, 120_000);

  it('makes the first tries in 5 edits and 2 tiled segmentations when nothing is flagged', async () => {
    const { options, kit, pick, head } = await setup();
    const { calls, deps } = counting(mockHeroCalls(null).edit, mockFaceSegment);
    const hero = await makePlatformer2Hero(pick, head, kit, options, deps);
    expect(hero.record.outcome).toBe('generated');
    expect(calls.edits).toBe(hero.record.boards.length);
    expect(calls.segments).toBe(2);
    expect(hero.record.retries).toEqual({ wanted: 0, made: 0, skippedForBudget: 0, skippedForTime: 0 });
  }, 60_000);

  it('one frame left magenta borrows a neighbour’s head: no retry, no plain head', async () => {
    const { options, kit, pick, head } = await setup();
    const mock = mockHeroCalls(null);
    // The second board's first cell keeps its magenta ball, on every try.
    const lone: ImageEditFn = async (request) => {
      const painted = await mock.edit(request);
      if (request.board !== 1) return painted;
      const sent = await sharp(request.image).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      const out = await sharp(painted).removeAlpha().raw().toBuffer();
      const { width, height } = sent.info;
      for (let y = 0; y < 512; y++)
        for (let x = 256; x < 576; x++) {
          const p = (y * width + x) * 3;
          if (Math.min(sent.data[p]!, sent.data[p + 2]!) - sent.data[p + 1]! > 50)
            for (let c = 0; c < 3; c++) out[p + c] = sent.data[p + c]!;
        }
      return sharp(out, { raw: { width, height, channels: 3 } }).png().toBuffer();
    };
    const { calls, deps } = counting(lone, mockFaceSegment);
    const hero = await makePlatformer2Hero(pick, head, kit, options, deps);
    expect(hero.record.outcome).toBe('generated');
    expect(calls.edits).toBe(hero.record.boards.length);
    expect(hero.record.retries.wanted).toBe(0);
    expect(hero.record.borrowedHeads).toHaveLength(1);
    expect(hero.record.borrowedHeads[0]!.why).toBe('magenta left');
    // The finished hero shows no magenta frame: it is listed as borrowed.
    expect(hero.record.flaggedFrames).toEqual([]);
    expect(hero.record.reasons.join('; ')).toMatch(/magenta left \(head borrowed from /);
    for (const png of hero.sheets.values()) {
      const { data } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      let magenta = 0;
      for (let p = 0; p < data.length; p += 4)
        if (data[p + 3]! && Math.min(data[p]!, data[p + 2]!) - data[p + 1]! > 50) magenta++;
      expect(magenta).toBe(0);
    }
  }, 60_000);

  it('a retried job repeats none of the head step’s paid calls', async () => {
    const { options, kit, pick, head } = await setup();
    // Answers kept per call the way the runner keeps them (label, what was sent).
    const kept = new Map<string, unknown>();
    const hash = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');
    const mock = mockHeroCalls(null);
    let paid = 0;
    const deps = {
      edit: async (r: Parameters<ImageEditFn>[0]) => {
        const key = JSON.stringify(['edit', r.label, hash(r.image), hash(r.prompt)]);
        if (!kept.has(key)) {
          paid++;
          kept.set(key, await mock.edit(r));
        }
        return kept.get(key) as Buffer;
      },
      segment: async (r: Parameters<FaceSegmentFn>[0]) => {
        const key = JSON.stringify(['face', r.label, hash(r.image)]);
        if (!kept.has(key)) {
          paid++;
          kept.set(key, await smallFaces(r));
        }
        return kept.get(key) as Awaited<ReturnType<FaceSegmentFn>>;
      },
    };
    const first = await makePlatformer2Hero(pick, head, kit, options, deps);
    const paidFirst = paid;
    expect(paidFirst).toBeLessThanOrEqual(PLATFORMER2_HERO_CALL_BUDGET);
    expect(first.record.retries.made).toBeGreaterThan(0);
    const again = await makePlatformer2Hero(pick, head, kit, options, deps);
    expect(paid).toBe(paidFirst);
    expect(again.record.boards).toEqual(first.record.boards);
    expect(again.record.retries).toEqual(first.record.retries);
  }, 120_000);
});

// ---------------------------------------------------------------------------

async function finished(db: Db, jobId: string): Promise<JobRecord> {
  let job: JobRecord | null = null;
  await vi.waitFor(
    () => {
      job = db.getJob(jobId);
      expect(['done', 'failed', 'canceled']).toContain(job?.status);
    },
    { timeout: 120_000, interval: 50 },
  );
  return job!;
}

describe('the staging folder of a job that fails in the spec passes', () => {
  const failInMusic = () => {
    const original = MockProvider.prototype.complete;
    vi.spyOn(MockProvider.prototype, 'complete').mockImplementation(async function (this: MockProvider, req) {
      if (/music stage/i.test(req.system.slice(0, 400))) throw new ProviderAuthError('synthetic: music refused');
      return original.call(this, req);
    });
  };
  const run = async (requestedArchetype: 'platformer' | 'platformer2', key: string) => {
    const root = tempDir('sparkade-p2s-staging-');
    const db = new Db(root);
    cleanup.push(() => db.close());
    const files = new GameFiles(root);
    const runner = new GenerationRunner(db, files, new ConfigStore(root), new SseHub());
    const { jobId } = runner.createJob({
      promptText: 'An astronaut explores an abandoned moon base, armed with a laser pistol.',
      sourceKind: 'typed',
      requestedArchetype,
      ...(requestedArchetype === 'platformer2'
        ? { creationBrief: { version: 1, archetype: 'platformer' } as const }
        : {}),
      idempotencyKey: key,
    });
    const job = await finished(db, jobId);
    const staging = join(files.stagingDir, jobId);
    return { job, entries: existsSync(staging) ? readdirSync(staging).sort() : [] };
  };

  it('an ordinary platformer job leaves no assets folder (as before platformer2)', async () => {
    failInMusic();
    const { job, entries } = await run('platformer', 'p2s-fail-plain');
    expect(job.status).toBe('failed');
    expect(entries).not.toContain('assets');
  }, 150_000);

  it('a platformer2 job opens its asset workspace before the spec passes (early key art)', async () => {
    vi.stubEnv('SPARKADE_BODY_LIBRARY', await writeSyntheticLibrary(tempDir('sparkade-p2s-lib-')));
    failInMusic();
    const { job, entries } = await run('platformer2', 'p2s-fail-p2');
    expect(job.status).toBe('failed');
    expect(entries).toContain('assets');
  }, 150_000);
});
