import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deserialize, serialize } from 'node:v8';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import {
  CHARACTER_PIPELINE_IDS,
  characterPipeline,
  mockFaceSegment,
  mockHeadEdit,
  type BodyLayers,
  type CharacterPipelineInput,
  type FaceMask,
  type FaceSegmentFn,
  type ImageEditFn,
  type ImageEditRequest,
  MOCK_SKIN,
} from '../src/assets/character-pipelines/index';
import {
  BORROW_SHARE,
  chooseHeadDonors,
  faceMosaic,
  headColor,
  masksForSources,
  NECK_LIMIT,
  relativeFitLimit,
} from '../src/assets/character-pipelines/engine';
import {
  DEFAULT_HEAD_FINISH,
  NO_HEAD_FINISH,
  bodyOutlineColour,
  finishHeadLayer,
  headPalette,
  type RgbaImage,
} from '../src/assets/character-pipelines/head-finish';
import { SMALL_HEAD_PIXELS } from '../src/assets/character-pipelines/prompts';
import {
  drawnHeadTones,
  labDistance,
  photoTones,
  photoWords,
  shiftHeadTones,
  type HeadParts,
} from '../src/assets/character-pipelines/head-tones';
import { oklab } from '../src/assets/character-pipelines/head-finish';

const here = dirname(fileURLToPath(import.meta.url));
const libraryBodies = join(here, '..', '..', '..', 'data', 'experiments', 'body-library', 'bodies');

// ---------------------------------------------------------------------------
// A tiny synthetic body: a blocky figure on a 40x50 canvas, head anchor at
// (20, 10) with radius 6, at scales 1 and 2, with a near-arm layer.

const CANVAS = { width: 40, height: 50, anchorX: 20, baseline: 49 };
const ANIMATIONS: Readonly<Record<string, number>> = { idle: 1, run: 2, jump: 2 };
/** Four boards: run alone, then three animations of eight frames each. */
const FOUR_BOARDS: Readonly<Record<string, number>> = { run: 2, idle: 8, jump: 8, attack: 8 };

function syntheticBodyJson(animations = ANIMATIONS) {
  return {
    version: 'body-library-lab-v1',
    id: 'synthetic',
    standingHeight: 46,
    canvas: CANVAS,
    scales: { 'sheet.png': 1, 'sheet@2x.png': 2 },
    front: { 'sheet-front.png': 1, 'sheet-front@2x.png': 2 },
    animations: Object.fromEntries(
      Object.entries(animations).map(([name, count], row) => [
        name,
        {
          row,
          file: `${name}.mp4`,
          frameMs: 100,
          loop: name !== 'jump',
          frames: Array.from({ length: count }, (_, column) => ({
            column,
            sourceFrame: column * 3,
            native: { x: 0, y: 0, scale: 1 },
            head: { x: 20, y: 10 - (name === 'jump' ? column : 0), r: 6 },
            tip: null,
          })),
        },
      ]),
    ),
  };
}

type Rgb = [number, number, number];
async function syntheticLayer(
  scale: number,
  front: boolean,
  animations = ANIMATIONS,
  pattern = false,
): Promise<Buffer> {
  const rows = Object.keys(animations).length;
  const columns = Math.max(...Object.values(animations));
  const width = columns * CANVAS.width * scale;
  const height = rows * CANVAS.height * scale;
  const data = Buffer.alloc(width * height * 4);
  const fill = (cx: number, cy: number, x0: number, y0: number, x1: number, y1: number, c: Rgb) => {
    for (let y = y0 * scale; y < y1 * scale; y++)
      for (let x = x0 * scale; x < x1 * scale; x++) {
        const p = ((cy + y) * width + cx + x) * 4;
        data[p] = c[0];
        data[p + 1] = c[1];
        data[p + 2] = c[2];
        data[p + 3] = 255;
      }
  };
  Object.values(animations).forEach((count, row) => {
    for (let column = 0; column < count; column++) {
      const cx = column * CANVAS.width * scale;
      const cy = row * CANVAS.height * scale;
      if (front) {
        fill(cx, cy, 22, 20, 31, 24, [200, 160, 20]);
        continue;
      }
      fill(cx, cy, 18, 15, 22, 18, [70, 70, 80]); // neck
      fill(cx, cy, 13, 18, 27, 36, [20, 70, 220]); // torso

      fill(cx, cy, 13, 30, 27, 32, [230, 190, 20]); // belt
      fill(cx, cy, 14 + column, 36, 19 + column, 50, [60, 60, 70]); // legs
      fill(cx, cy, 21 - column, 36, 26 - column, 50, [90, 90, 100]);
    }
  });
  // A busy, high-contrast suit: every body pixel black or white at random
  // (the same pattern at every scale).
  if (pattern)
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const p = (y * width + x) * 4;
        if (!data[p + 3]) continue;
        const sx = Math.floor(x / scale);
        const sy = Math.floor(y / scale);
        const v = ((sx * 2654435761) ^ (sy * 40503)) >>> 0;
        const white = ((v >>> 7) ^ (v >>> 13)) & 1;
        data[p] = data[p + 1] = data[p + 2] = white ? 245 : 15;
      }
  return sharp(data, { raw: { width, height, channels: 4 } })
    .png()
    .toBuffer();
}

async function syntheticLayers(
  animations = ANIMATIONS,
  pattern = false,
): Promise<Record<number, BodyLayers>> {
  return {
    1: {
      sheet: await syntheticLayer(1, false, animations, pattern),
      front: await syntheticLayer(1, true, animations),
    },
    2: {
      sheet: await syntheticLayer(2, false, animations, pattern),
      front: await syntheticLayer(2, true, animations),
    },
  };
}

/** A stand-in reference picture (never a real photo). */
const reference = () =>
  sharp({ create: { width: 120, height: 160, channels: 3, background: { r: 90, g: 60, b: 40 } } })
    .png()
    .toBuffer();

async function magentaPixels(png: Buffer): Promise<number> {
  const { data } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let count = 0;
  for (let p = 0; p < data.length; p += 4)
    if (data[p + 3]! > 0 && Math.min(data[p]!, data[p + 2]!) - data[p + 1]! > 50) count++;
  return count;
}

async function syntheticInput(
  extra: Partial<CharacterPipelineInput> = {},
  animations = ANIMATIONS,
  pattern = false,
): Promise<CharacterPipelineInput> {
  return {
    body: {
      json: syntheticBodyJson(animations),
      layers: await syntheticLayers(animations, pattern),
    },
    head: { image: await reference(), kind: 'picture', description: 'a test hero' },
    name: 'test',
    model: 'mock',
    ...extra,
  };
}

const recording = (edit: ImageEditFn) => {
  const calls: ImageEditRequest[] = [];
  const fn: ImageEditFn = (request) => {
    calls.push(request);
    return edit(request);
  };
  return { calls, fn };
};

describe('character pipeline registry', () => {
  it('lists head-edit, full-edit and sheet-repaint and rejects unknown ids', () => {
    expect(CHARACTER_PIPELINE_IDS).toEqual(['head-edit', 'full-edit', 'sheet-repaint']);
    expect(characterPipeline().id).toBe('head-edit');
    expect(characterPipeline('full-edit').keeps).toBe('figure');
    expect(() => characterPipeline('nope')).toThrow(/Unknown character pipeline/);
  });

  it('keeps the lab prompt for a photo and names a picture otherwise', async () => {
    const pipeline = characterPipeline('head-edit');
    const image = await reference();
    const photo = pipeline.prompt(8, true, '', { image, kind: 'photo' });
    expect(photo).toContain('TOP LEFT is a reference photo of the player. BELOW THE PHOTO');
    expect(photo).toContain('the head of the person in the photo');
    const picture = pipeline.prompt(8, false, '', {
      image,
      kind: 'picture',
      description: 'a knight with a red beard',
    });
    expect(picture).toContain('reference picture of the hero: a knight with a red beard.');
    expect(picture).toContain('The picture stays where it is.');
  });

  it('asks for a face that reads at game size only when the heads are small', async () => {
    const pipeline = characterPipeline('head-edit');
    const head = { image: await reference(), kind: 'photo' as const };
    const plain = pipeline.prompt(8, true, '', head);
    // ninja-01's heads (23.5 px across) keep the lab's prompt.
    expect(pipeline.prompt(8, true, '', head, 23.5)).toBe(plain);
    expect(plain).not.toContain('pixels across');
    const small = pipeline.prompt(8, true, '', head, 17.1);
    expect(SMALL_HEAD_PIXELS).toBe(20);
    expect(small).toContain('In the game each head is shown only about 17 pixels across');
    expect(small).toContain('the hair frames the face without covering it');
    expect(small).toContain('exactly as light and as full as in the reference, no heavier');
    expect(small).toContain('with the neck joining the body below it');
    expect(small).not.toContain('largest and clearest');
    expect(small.replace(/ In the game each head[^]*?puffing out around it\./, '')).toBe(plain);
  });

  it("turns a standing body's head toward the right, not to the camera", async () => {
    const image = await reference();
    for (const id of ['head-edit', 'full-edit']) {
      const prompt = characterPipeline(id).prompt(8, false, 'a hero', { image, kind: 'photo' });
      expect(prompt).toContain('also when the body stands turned partly toward the camera');
      expect(prompt).toContain('no face looks straight out of the image');
      expect(prompt).not.toContain('has its face turned toward the camera too');
    }
  });
});

describe('the work kept between the passes of a cloud job', () => {
  it('is done once, and leaves the hero as it is without', async () => {
    const input = await syntheticInput({ character: 'a test hero', tries: 1 });
    const deps = { edit: mockHeadEdit, segment: mockFaceSegment };
    const files = new Map<string, Buffer>();
    const made: string[] = [];
    const keep = async <T>(key: string, make: () => Promise<T>): Promise<T> => {
      const saved = files.get(key);
      if (saved) return deserialize(saved) as T;
      made.push((JSON.parse(key) as string[])[0]!);
      const result = await make();
      files.set(key, serialize(result));
      return result;
    };
    for (const id of ['head-edit', 'full-edit']) {
      const pipeline = characterPipeline(id);
      const plain = await pipeline.run(input, deps);
      made.length = 0;
      const first = await pipeline.run(input, { ...deps, keep });
      expect(new Set(made)).toEqual(new Set(['board', 'line-up']));
      made.length = 0;
      const second = await pipeline.run(input, { ...deps, keep });
      expect(made).toEqual([]);
      for (const kept of [first, second]) {
        expect(kept.usable).toBe(plain.usable);
        expect(kept.boards).toEqual(plain.boards);
        expect(kept.hero).toEqual(plain.hero);
      }
    }
  }, 60_000);
});

describe('carrying a head to the sprite canvas', () => {
  // A 12x12 RGBA patch: left half dark (40), right half light (200), with the
  // top row transparent; sampled 3 board pixels to a sprite pixel.
  const patch = (fill: (x: number, y: number) => [number, number] | null) => {
    const rgba = Buffer.alloc(12 * 12 * 4);
    for (let y = 0; y < 12; y++)
      for (let x = 0; x < 12; x++) {
        const value = fill(x, y);
        if (!value) continue;
        const p = (y * 12 + x) * 4;
        rgba.fill(value[0], p, p + 3);
        rgba[p + 3] = value[1];
      }
    return rgba;
  };
  const edge = patch((x, y) => (y === 0 ? null : [x < 6 ? 40 : 200, 255]));

  it('keeps more of an edge than an average does, and adds no ringing', () => {
    // Sprite pixels one either side of the edge (board x 6) keep their own
    // side's tone more than a plain average of the board pixels under them.
    const at = (x: number, kernel?: 'box') => headColor(edge, x, 6, 3, 12, 12, kernel)[0];
    expect(at(5)).toBeLessThan(at(5, 'box'));
    expect(at(7)).toBeGreaterThan(at(7, 'box'));
    // Within what the board pixels under it hold: never darker than the dark
    // side, never lighter than the light side.
    for (let x = 1.5; x <= 10.5; x += 0.5) {
      const [value] = headColor(edge, x, 6, 3, 12, 12);
      expect(value).toBeGreaterThanOrEqual(40);
      expect(value).toBeLessThanOrEqual(200);
    }
    // Deep inside one side the colour is that side's.
    expect(headColor(edge, 1.5, 6, 3, 12, 12)).toEqual([40, 40, 40]);
    expect(headColor(edge, 10.5, 6, 3, 12, 12)).toEqual([200, 200, 200]);
  });

  it('is not tinted by what lies beyond the head', () => {
    // Next to the transparent top row: still the head's own colour.
    expect(headColor(edge, 10.5, 1.5, 3, 12, 12)).toEqual([200, 200, 200]);
    // Nothing of the head under the sprite pixel: black, as before.
    const empty = patch(() => null);
    expect(headColor(empty, 6, 6, 3, 12, 12)).toEqual([0, 0, 0]);
  });
});

describe('finishing a head layer', () => {
  type Px = [number, number, number, number];
  const SKIN: Px = [226, 180, 140, 255];
  const HAIR: Px = [150, 110, 60, 255];
  const OUTLINE: Rgb = [10, 14, 26];
  /** A 24x24 layer: a round head (radius 8 at 12,12) of noisy skin under
   * noisy hair, a 2-pixel grey eye, soft alpha at its rim. */
  const head = (): RgbaImage => {
    const width = 24;
    const height = 24;
    const data = Buffer.alloc(width * height * 4);
    let seed = 7;
    const noise = () => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return (seed % 21) - 10;
    };
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const d = Math.hypot(x + 0.5 - 12, y + 0.5 - 12);
        if (d > 8.5) continue;
        const base = y < 9 ? HAIR : SKIN;
        const p = (y * width + x) * 4;
        for (let c = 0; c < 3; c++) data[p + c] = base[c]! + noise();
        data[p + 3] = d > 7.5 ? 100 + ((x * 37 + y * 11) % 150) : 255;
      }
    for (const x of [15, 16]) data.set([120, 125, 130, 255], (12 * width + x) * 4);
    return { data, width, height };
  };
  const alphaMask = (image: RgbaImage) =>
    [...image.data.filter((_, i) => i % 4 === 3)].map((a) => (a >= 128 ? 1 : 0));
  const colours = (image: RgbaImage) => {
    const found = new Set<string>();
    for (let p = 0; p < image.data.length; p += 4)
      if (image.data[p + 3]) found.add(image.data.subarray(p, p + 3).join(','));
    return found;
  };
  const finishAll = (image: RgbaImage, finish = DEFAULT_HEAD_FINISH, body?: RgbaImage) =>
    finishHeadLayer(image, finish, headPalette([image], finish.palette, OUTLINE), OUTLINE, body);

  it('leaves alpha only 0 or 255, the head where it was', () => {
    const image = head();
    const before = alphaMask(image);
    finishAll(image);
    expect(image.data.filter((_, i) => i % 4 === 3).every((a) => a === 0 || a === 255)).toBe(true);
    expect(alphaMask(image)).toEqual(before);
  });

  it('keeps no more tones than asked, plus the outline colour', () => {
    const image = head();
    expect(colours(image).size).toBeGreaterThan(100);
    finishAll(image, { ...DEFAULT_HEAD_FINISH, palette: 6 });
    expect(colours(image).size).toBeLessThanOrEqual(7);
    expect(colours(image).has(OUTLINE.join(','))).toBe(true);
  });

  it('keeps a small grey eye apart from the skin', () => {
    const image = head();
    finishAll(image, { ...DEFAULT_HEAD_FINISH, palette: 8 });
    const at = (x: number, y: number) =>
      image.data.subarray((y * 24 + x) * 4, (y * 24 + x) * 4 + 3).join(',');
    expect(at(15, 12)).not.toBe(at(13, 14));
    expect(at(15, 12)).not.toBe(at(12, 6));
  });

  it("outlines the head's outer edge in the outline colour, not where it meets the body", () => {
    const image = head();
    // A body below the head: rows 18 and down are opaque.
    const body = { data: Buffer.alloc(24 * 24 * 4), width: 24, height: 24 };
    for (let y = 18; y < 24; y++)
      for (let x = 0; x < 24; x++) body.data[(y * 24 + x) * 4 + 3] = 255;
    finishAll(image, DEFAULT_HEAD_FINISH, body);
    const at = (x: number, y: number) =>
      image.data.subarray((y * 24 + x) * 4, (y * 24 + x) * 4 + 3).join(',');
    const opaque = (x: number, y: number) => image.data[(y * 24 + x) * 4 + 3] === 255;
    const top = [...Array(24).keys()].find((y) => opaque(12, y))!;
    const left = [...Array(24).keys()].find((x) => opaque(x, 12))!;
    const bottom = [...Array(24).keys()].reverse().find((y) => opaque(12, y))!;
    expect(at(12, top)).toBe(OUTLINE.join(',')); // top of the head
    expect(at(left, 12)).toBe(OUTLINE.join(',')); // left side
    expect(bottom).toBeGreaterThanOrEqual(18);
    expect(at(12, bottom)).not.toBe(OUTLINE.join(',')); // bottom, over the body
    expect(at(12, 12)).not.toBe(OUTLINE.join(',')); // inside
    // With no body every edge is outer.
    const bare = head();
    finishAll(bare);
    const bareBottom = [...Array(24).keys()]
      .reverse()
      .find((y) => bare.data[(y * 24 + 12) * 4 + 3] === 255)!;
    expect(
      bare.data.subarray((bareBottom * 24 + 12) * 4, (bareBottom * 24 + 12) * 4 + 3).join(','),
    ).toBe(OUTLINE.join(','));
  });

  it('changes nothing when finished twice', () => {
    const once = finishAll(head());
    const copy = Buffer.from(once.data);
    finishAll(once);
    expect(once.data.equals(copy)).toBe(true);
  });

  it('can be switched off part by part', () => {
    const image = head();
    const original = Buffer.from(image.data);
    finishAll(image, NO_HEAD_FINISH);
    expect(image.data.equals(original)).toBe(true);
    const outlined = head();
    finishAll(outlined, { ...NO_HEAD_FINISH, outline: true });
    expect(colours(outlined).size).toBeGreaterThan(100);
    expect(colours(outlined).has(OUTLINE.join(','))).toBe(true);
  });

  it("takes the body's outline colour from its rim", () => {
    const body = { data: Buffer.alloc(10 * 10 * 4), width: 10, height: 10 };
    for (let y = 2; y < 8; y++)
      for (let x = 2; x < 8; x++) {
        const rim = x === 2 || x === 7 || y === 2 || y === 7;
        body.data.set(
          rim ? (x === 2 ? [5, 5, 30, 255] : [20, 20, 60, 255]) : [80, 80, 200, 255],
          (y * 10 + x) * 4,
        );
      }
    expect(bodyOutlineColour(body)).toEqual([5, 5, 30]);
  });
});

describe('head-edit on a synthetic body with the mock stand-ins', () => {
  it('makes a clean head sheet, flat hero sheets and a manifest offline', async () => {
    const edit = recording(mockHeadEdit);
    const segmentLabels: string[] = [];
    const segment: FaceSegmentFn = (request) => {
      segmentLabels.push(request.label);
      return mockFaceSegment(request);
    };
    const result = await characterPipeline('head-edit').run(await syntheticInput(), {
      edit: edit.fn,
      segment,
    });

    expect(result.ok).toBe(true);
    expect(result.usable).toBe(true);
    expect(result.reasons).toEqual([]);
    // Run first on its own board, then idle and jump together.
    expect(edit.calls.map((call) => call.label)).toEqual([
      'hero-head:run/try-0',
      'hero-head:idle+jump/try-0',
    ]);
    expect(segmentLabels).toEqual(['hero-head:run/try-0/face', 'hero-head:idle+jump/try-0/face']);
    expect(result.boards.map((board) => board.tries)).toEqual([1, 1]);
    expect(result.frames).toHaveLength(5);
    expect(result.frames.every((frame) => !frame.noHead && !frame.magenta)).toBe(true);

    // The character layer: the head alone, at each scale.
    expect(result.sheets.map((sheet) => sheet.scale)).toEqual([1, 2]);
    const head = await sharp(result.sheets[0]!.png)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    expect([head.info.width, head.info.height]).toEqual([80, 150]);
    const at = (x: number, y: number) => head.data[(y * head.info.width + x) * 4 + 3]!;
    expect(at(20, 10)).toBe(255); // idle head
    expect(at(60, 60)).toBe(255); // run frame 1 head
    expect(at(20, 45)).toBe(0); // no body in the head layer
    const meta2 = await sharp(result.sheets[1]!.png).metadata();
    expect([meta2.width, meta2.height]).toEqual([160, 300]);

    // character.json as the lab writes it.
    const json = result.characterJson;
    expect(Object.keys(json)).toEqual([
      'version',
      'body',
      'name',
      'pipeline',
      'over',
      'character',
      'model',
      'boards',
      'calls',
      'samCalls',
      'costUsd',
      'seconds',
      'scales',
      'warnings',
      'frames',
    ]);
    expect(json).toMatchObject({
      version: 'character-lab-v1',
      body: 'synthetic',
      name: 'test',
      pipeline: 'head-edit',
      over: 'body',
      character: null,
      boards: 2,
      calls: 2,
      samCalls: 2,
      scales: { 'sheet.png': 1, 'sheet@2x.png': 2 },
    });

    // One flat sheet per scale, body + head + near arm, with its manifest.
    expect(result.hero?.manifest).toMatchObject({
      id: 'synthetic/head-edit/test',
      scales: [1, 2],
      frame: { width: 40, height: 50, anchorX: 20, baseline: 49 },
    });
    expect(result.hero!.sheets.map((sheet) => sheet.scale)).toEqual([1, 2]);
    for (const sheet of result.hero!.sheets) expect(await magentaPixels(sheet.png)).toBe(0);
    const flat = await sharp(result.hero!.sheets[0]!.png)
      .raw()
      .toBuffer({ resolveWithObject: true });
    const pixel = (x: number, y: number) => [
      ...flat.data.subarray((y * 80 + x) * 4, (y * 80 + x) * 4 + 3),
    ];
    expect(pixel(15, 25)).toEqual([20, 70, 220]); // body
    expect(pixel(25, 22)).toEqual([200, 160, 20]); // near arm on top
    expect(pixel(20, 10)[0]).toBeGreaterThan(150); // head (skin)
  }, 60_000);

  it("takes the background's green out of the edge of a head", async () => {
    // The model blends a head's outline into the green: a fringe one pixel
    // wide, green but not green enough to count as background.
    const FRINGE = [150, 185, 90];
    const fringed: ImageEditFn = async (request) => {
      const painted = await mockHeadEdit(request);
      const { data, info } = await sharp(painted).raw().toBuffer({ resolveWithObject: true });
      const { width, height } = info;
      const skin = (q: number) =>
        data[q] === MOCK_SKIN[0] && data[q + 1] === MOCK_SKIN[1] && data[q + 2] === MOCK_SKIN[2];
      const ring: number[] = [];
      for (let y = 1; y < height - 1; y++)
        for (let x = 1; x < width - 1; x++) {
          const q = (y * width + x) * 3;
          if (skin(q)) continue;
          if ([q - 3, q + 3, q - width * 3, q + width * 3].some(skin)) ring.push(q);
        }
      for (const q of ring)
        if (data[q + 1]! - Math.max(data[q]!, data[q + 2]!) > 40) data.set(FRINGE, q);
      return sharp(data, { raw: { width, height, channels: 3 } })
        .png()
        .toBuffer();
    };
    const result = await characterPipeline('head-edit').run(await syntheticInput(), {
      edit: fringed,
      segment: mockFaceSegment,
    });
    expect(result.usable).toBe(true);
    for (const sheet of result.sheets) {
      const { data } = await sharp(sheet.png)
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      let head = 0;
      let green = 0;
      for (let p = 0; p < data.length; p += 4) {
        if (!data[p + 3]) continue;
        head++;
        if (data[p + 1]! > Math.max(data[p]!, data[p + 2]!)) green++;
      }
      expect(head).toBeGreaterThan(0);
      expect(green).toBe(0);
    }
  }, 60_000);

  it('returns ok: false with the best attempt when no try removes the ball', async () => {
    // An "edit" that changes nothing: the ball is still there on every try.
    const edit = recording(async (request) => request.image);
    const result = await characterPipeline('head-edit').run(await syntheticInput({ tries: 2 }), {
      edit: edit.fn,
      segment: async () => [],
    });
    expect(result.ok).toBe(false);
    expect(result.usable).toBe(false);
    expect(result.reasons.some((reason) => reason.includes('magenta left'))).toBe(true);
    expect(result.frames.every((frame) => frame.magenta)).toBe(true);
    // Each try is its own paid call, asked once.
    expect(edit.calls.map((call) => call.label)).toEqual([
      'hero-head:run/try-0',
      'hero-head:run/try-1',
      'hero-head:idle+jump/try-0',
      'hero-head:idle+jump/try-1',
    ]);
    expect(result.boards.map((board) => board.tries)).toEqual([2, 2]);
    expect(result.boards[0]!.attempts[0]!.flagged[0]!.faults).toContain('magenta left');
    expect(result.sheets).toHaveLength(2);
  }, 60_000);

  it('keeps the edit when segmentation fails and records the failure', async () => {
    const edit = recording(mockHeadEdit);
    const result = await characterPipeline('head-edit').run(await syntheticInput(), {
      edit: edit.fn,
      segment: async () => {
        throw new Error('network down');
      },
    });
    expect(edit.calls).toHaveLength(2);
    expect(result.usable).toBe(true);
    expect(result.boards[0]!.attempts[0]!.segmentError).toBe('network down');
    expect(result.characterJson.frames.every((frame) => frame.face === null)).toBe(true);
  }, 60_000);

  it("finishes the heads in the body's outline colour, one size in every frame", async () => {
    // jump frame 1's head anchor is half as large again as the others'.
    const json = syntheticBodyJson();
    json.animations.jump!.frames[1]!.head.r = 9;
    const run = (finish?: CharacterPipelineInput['finish']) =>
      syntheticInput({ ...(finish ? { finish } : {}) }).then((input) =>
        characterPipeline('head-edit').run(
          { ...input, body: { ...input.body, json } },
          { edit: mockHeadEdit, segment: mockFaceSegment },
        ),
      );
    const [finished, plain] = await Promise.all([run(), run(NO_HEAD_FINISH)]);
    const layers = await syntheticLayers();
    const flat = await sharp(layers[1]!.sheet)
      .composite([{ input: layers[1]!.front! }])
      .raw()
      .toBuffer({ resolveWithObject: true });
    const outline = bodyOutlineColour({ data: flat.data, width: 80, height: 150 })!;
    const sheetOf = async (result: typeof finished) =>
      sharp(result.sheets[0]!.png).ensureAlpha().raw().toBuffer();
    const done = await sheetOf(finished);
    const raw = await sheetOf(plain);
    const pixel = (data: Buffer, x: number, y: number) => [
      ...data.subarray((y * 80 + x) * 4, (y * 80 + x) * 4 + 4),
    ];
    // The idle head's top: the body's outline colour once finished, skin before.
    const top = [...Array(50).keys()].find((y) => pixel(done, 20, y)[3] === 255)!;
    expect(pixel(done, 20, top)).toEqual([...outline, 255]);
    expect(pixel(raw, 20, top).slice(0, 3)).toEqual([...MOCK_SKIN]);
    // Same head pixels finished or not, in a frame of typical size.
    const alphaIn = (data: Buffer, cx: number, cy: number) => {
      let n = 0;
      for (let y = cy; y < cy + 50; y++)
        for (let x = cx; x < cx + 40; x++) if (data[(y * 80 + x) * 4 + 3]) n++;
      return n;
    };
    expect(alphaIn(done, 0, 0)).toBe(alphaIn(raw, 0, 0));
    // The large anchor's head (jump, column 1) is brought to the others' size.
    const typical = alphaIn(done, 0, 100);
    expect(alphaIn(raw, 40, 100)).toBeGreaterThan(typical * 1.6);
    expect(alphaIn(done, 40, 100) / typical).toBeGreaterThan(0.75);
    expect(alphaIn(done, 40, 100) / typical).toBeLessThan(1.3);
  }, 60_000);

  it('throws only for bad inputs', async () => {
    const deps = { edit: mockHeadEdit, segment: mockFaceSegment };
    const input = await syntheticInput();
    await expect(
      characterPipeline('head-edit').run(
        { ...input, head: { image: Buffer.alloc(0), kind: 'photo' } },
        deps,
      ),
    ).rejects.toThrow(TypeError);
    await expect(characterPipeline('full-edit').run(input, deps)).rejects.toThrow(
      /needs a character description/,
    );
    await expect(
      characterPipeline('head-edit').run({ ...input, body: { json: syntheticBodyJson() } }, deps),
    ).rejects.toThrow(/neither source frames nor sheet layers/);
  });
});

// ---------------------------------------------------------------------------
// Call budget, tiled face segmentation and the relative body-fit check.

/** Board geometry (engine.ts): the reference panel, then 4 x 2 cells. */
const PANEL_W = 256;
const CELL_W = 320;
const CELL_H = 512;
type Plan = (board: number, attempt: number) => 'magenta' | number[];
/** An edit that follows a plan for each board and try: 'magenta' returns the
 * board as sent (every ball still magenta, the board unusable); a list of
 * cells has the body below those cells' heads repainted (inverted), which the
 * body-fit check flags (a soft fault). */
const plannedEdit =
  (plan: Plan): ImageEditFn =>
  async (request) => {
    const what = plan(request.board, request.attempt);
    if (what === 'magenta')
      // The board as sent, but never twice the same bytes (a repeated answer
      // is how the caller's time limit answers a retry).
      return sharp(request.image)
        .composite([{ input: Buffer.from([request.attempt * 40, 0, 0, 255]), raw: { width: 1, height: 1, channels: 4 }, left: 0, top: 0 }])
        .png()
        .toBuffer();
    const painted = await mockHeadEdit(request);
    if (!what.length) return painted;
    const { data, info } = await sharp(painted)
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    for (const cell of what) {
      const x0 = PANEL_W + (cell % 4) * CELL_W;
      const y0 = Math.floor(cell / 4) * CELL_H + 200;
      for (let y = y0; y < y0 + CELL_H - 200; y++)
        for (let x = x0; x < x0 + CELL_W; x++) {
          const p = (y * info.width + x) * 3;
          if (data[p + 1]! - Math.max(data[p]!, data[p + 2]!) > 40) continue; // background
          for (let c = 0; c < 3; c++) data[p + c] = 255 - data[p + c]!;
        }
    }
    return sharp(data, { raw: { width: info.width, height: info.height, channels: 3 } })
      .png()
      .toBuffer();
  };
/** The deps with every paid call recorded by label. */
const counted = (edit: ImageEditFn, segment: FaceSegmentFn = mockFaceSegment) => {
  const edits: string[] = [];
  const segments: string[] = [];
  return {
    edits,
    segments,
    deps: {
      edit: (request: ImageEditRequest) => {
        edits.push(request.label);
        return edit(request);
      },
      segment: ((request) => {
        segments.push(request.label);
        return segment(request);
      }) as FaceSegmentFn,
    },
  };
};
const retried = (edits: readonly string[]) =>
  edits.filter((label) => !label.endsWith('/try-0')).map((label) => label.split(':')[1]);

describe('head-edit call budget and tiled faces (four boards, mock stand-ins)', () => {
  it('lays the four boards out as run, idle, jump and attack', async () => {
    const result = await characterPipeline('head-edit').run(
      await syntheticInput({ tries: 1 }, FOUR_BOARDS),
      { edit: mockHeadEdit, segment: mockFaceSegment },
    );
    expect(result.boards.map((board) => board.label)).toEqual([
      'hero-head:run',
      'hero-head:idle',
      'hero-head:jump',
      'hero-head:attack',
    ]);
    // Today's behaviour without a budget or tiling: one segmentation per edit.
    expect(result.paidCalls).toEqual({ edits: 4, segmentations: 4, counted: 8 });
  }, 60_000);

  it('never makes more paid calls than its budget, whatever the checks find', async () => {
    const plans: Record<string, Plan> = {
      'every board left magenta on every try': () => 'magenta',
      'every frame repainted on every try': () => [0, 1, 2, 3, 4, 5, 6, 7],
    };
    for (const [name, plan] of Object.entries(plans))
      for (const tileFaces of [true, false])
        for (const budget of [8, 9, 10]) {
          const calls = counted(plannedEdit(plan));
          const result = await characterPipeline('head-edit').run(
            await syntheticInput({ budget, tileFaces }, FOUR_BOARDS),
            calls.deps,
          );
          const made = calls.edits.length + calls.segments.length;
          expect(made, `${name}, tiled ${tileFaces}, budget ${budget}`).toBeLessThanOrEqual(budget);
          expect(result.paidCalls.counted).toBe(made);
          // Every first try is made; retries only as far as the budget goes.
          expect(calls.edits.filter((label) => label.endsWith('/try-0'))).toHaveLength(4);
          expect(result.retries.made).toBe(retried(calls.edits).length);
          expect(result.retries.wanted).toBe(result.retries.made + result.retries.skippedForBudget);
          expect(result.retries.skippedForBudget).toBeGreaterThan(0);
          // A board still magenta is never accepted because the budget ran out.
          if (name.includes('magenta')) expect(result.usable).toBe(false);
          else expect(result.usable).toBe(true);
        }
  }, 180_000);

  it('spends the budget on the worst board first', async () => {
    // First tries: run clean, idle 1 frame repainted, jump left magenta
    // (unusable), attack 3 frames repainted. Every retry comes back clean.
    const plan: Plan = (board, attempt) =>
      attempt > 0 ? [] : board === 2 ? 'magenta' : board === 1 ? [0] : board === 3 ? [0, 1, 2] : [];
    const run = async (budget: number) => {
      const calls = counted(plannedEdit(plan));
      const result = await characterPipeline('head-edit').run(
        await syntheticInput({ budget, tileFaces: true }, FOUR_BOARDS),
        calls.deps,
      );
      return { calls, result };
    };
    // First tries: 4 edits + 2 tiled segmentations = 6. Budget 8: one retry
    // (an edit and its segmentation), for the unusable board.
    const one = await run(8);
    expect(retried(one.calls.edits)).toEqual(['jump/try-1']);
    expect(one.result.usable).toBe(true);
    expect(one.result.retries).toEqual({ wanted: 3, made: 1, skippedForBudget: 2 });
    // Budget 9: two retries share one segmentation; then the board with more
    // frames at fault. The board with one soft fault is left as it is.
    const two = await run(9);
    expect(retried(two.calls.edits).sort()).toEqual(['attack/try-1', 'jump/try-1']);
    expect(two.calls.segments).toEqual([
      'hero-head:run/try-0/face',
      'hero-head:faces/1.0+2.0+3.0/face',
      'hero-head:faces/2.1+3.1/face',
    ]);
    expect(two.result.boards.map((board) => board.chosen)).toEqual([0, 0, 1, 1]);
    expect(two.result.reasons.join('; ')).toMatch(/^idle frame 0: body does not line up$/);
  }, 120_000);

  it('retries an unusable first board before the others, when the budget leaves their first tries', async () => {
    const calls = counted(plannedEdit((board, attempt) => (board === 0 && attempt === 0 ? 'magenta' : [])));
    const result = await characterPipeline('head-edit').run(
      await syntheticInput({ budget: 10, tileFaces: true }, FOUR_BOARDS),
      calls.deps,
    );
    expect(calls.edits.slice(0, 3)).toEqual([
      'hero-head:run/try-0',
      'hero-head:run/try-1',
      'hero-head:idle/try-0',
    ]);
    expect(result.usable).toBe(true);
    // The retry's faces are found with the other boards' (one mosaic): 7 calls.
    expect(calls.segments).toEqual(['hero-head:run/try-0/face', 'hero-head:faces/0.1+1.0+2.0+3.0/face']);
    expect(calls.edits.length + calls.segments.length).toBe(7);
    expect(result.boards[0]!.chosen).toBe(1);
    expect(result.boards[0]!.attempts.map((attempt) => attempt.attempt)).toEqual([0, 1]);
  }, 60_000);

  it('segments every board of a round in one call and finds the same faces as one call per board', async () => {
    const tiled = counted(mockHeadEdit);
    const single = counted(mockHeadEdit);
    const [a, b] = await Promise.all([
      syntheticInput({ tileFaces: true }, FOUR_BOARDS).then((input) =>
        characterPipeline('head-edit').run(input, tiled.deps),
      ),
      syntheticInput({}, FOUR_BOARDS).then((input) =>
        characterPipeline('head-edit').run(input, single.deps),
      ),
    ]);
    expect(tiled.segments).toEqual(['hero-head:run/try-0/face', 'hero-head:faces/1.0+2.0+3.0/face']);
    expect(single.segments).toHaveLength(4);
    const faces = (result: typeof a) =>
      result.characterJson.frames.map((frame) => [frame.animation, frame.sourceFrame, frame.facing, frame.face]);
    expect(faces(a)).toEqual(faces(b));
    expect(a.characterJson.frames.every((frame) => frame.face !== null)).toBe(true);
  }, 120_000);

  it('maps faces found in a mosaic back to the window and image they came from', async () => {
    const image = (color: { r: number; g: number; b: number }) =>
      sharp({ create: { width: 300, height: 200, channels: 3, background: color } })
        .raw()
        .toBuffer()
        .then((data) => ({ data, width: 300, height: 200 }));
    const mosaic = await faceMosaic(
      [
        { key: 'a', image: await image({ r: 200, g: 0, b: 0 }), windows: [{ left: 10, top: 20, width: 40, height: 40 }] },
        {
          key: 'b',
          image: await image({ r: 0, g: 0, b: 200 }),
          windows: [
            { left: 100, top: 50, width: 60, height: 50 },
            { left: 200, top: 120, width: 30, height: 30 },
          ],
        },
      ],
      { r: 0, g: 255, b: 0 },
    );
    expect(mosaic.pieces.map((piece) => [piece.key, piece.x, piece.y])).toEqual([
      ['a', 8, 8],
      ['b', 56, 8],
      ['b', 124, 8],
    ]);
    const { data } = await sharp(mosaic.png).raw().toBuffer({ resolveWithObject: true });
    const at = (x: number, y: number) => [...data.subarray((y * mosaic.width + x) * 3, (y * mosaic.width + x) * 3 + 3)];
    expect(at(20, 20)).toEqual([200, 0, 0]);
    expect(at(70, 20)).toEqual([0, 0, 200]);
    expect(at(52, 20)).toEqual([0, 255, 0]); // the gap
    const square = (left: number, top: number, size: number): FaceMask => ({
      bounds: { left, top, right: left + size, bottom: top + size },
      width: size,
      height: size,
      raster: new Uint8Array(size * size).fill(1),
    });
    const back = masksForSources(
      [square(60, 10, 10), square(14, 14, 6), square(126, 12, 4), square(50, 30, 4)],
      mosaic.pieces,
    );
    expect(back.get('a')!.map((m) => m.bounds)).toEqual([{ left: 16, top: 26, right: 22, bottom: 32 }]);
    expect(back.get('b')!.map((m) => m.bounds)).toEqual([
      { left: 104, top: 52, right: 114, bottom: 62 },
      { left: 202, top: 124, right: 206, bottom: 128 },
    ]); // the mask in the gap (50, 30) is dropped
  });
});

describe('head-edit body fit, relative to the body', () => {
  it('raises the limit only for a body with more detail than the bodies it was set on', () => {
    expect(relativeFitLimit(20)).toBe(70); // pirate-01
    expect(relativeFitLimit(30)).toBe(70); // ninja-02
    expect(relativeFitLimit(38)).toBeCloseTo(88.7, 1); // brawler-02
    expect(relativeFitLimit(72)).toBeCloseTo(168, 5); // astronaut-01
  });

  it('flags a body that does not line up only when the head would land off its neck', async () => {
    // The model redraws the whole board a little soft: every frame of a busy
    // body measures far off as a whole, but its neck is where it was sent.
    const soft: ImageEditFn = async (request) =>
      sharp(await mockHeadEdit(request)).blur(3).png().toBuffer();
    // The model moves the body below the shoulders 16 pixels to the right and
    // leaves the head and neck where they were: the body lines up 16 pixels
    // off, and a head carried with it would sit off its neck.
    const moved: ImageEditFn = async (request) => {
      const { data, info } = await sharp(await mockHeadEdit(request))
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      const out = Buffer.from(data);
      for (let row = 0; row < 2; row++)
        for (let y = row * CELL_H + 285; y < (row + 1) * CELL_H; y++)
          for (let x = PANEL_W; x < info.width; x++) {
            const from = Math.max(PANEL_W, x - 16);
            for (let c = 0; c < 3; c++) out[(y * info.width + x) * 3 + c] = data[(y * info.width + from) * 3 + c]!;
          }
      return sharp(out, { raw: { width: info.width, height: info.height, channels: 3 } }).png().toBuffer();
    };
    const run = (relativeFit: boolean, pattern: boolean, edit: ImageEditFn) =>
      syntheticInput({ tries: 1, relativeFit }, ANIMATIONS, pattern).then((input) =>
        characterPipeline('head-edit').run(input, { edit, segment: mockFaceSegment }),
      );
    const lined = (result: Awaited<ReturnType<typeof run>>) =>
      result.frames.filter((frame) => frame.faults.includes('body does not line up')).length;
    const fixed = await run(false, true, soft);
    const relative = await run(true, true, soft);
    const fits = fixed.characterJson.frames.map((frame) => [frame.fit, frame.neckOff]);
    // Over the fixed limit of 70 as a whole, yet lined up at the neck: no fault.
    expect(fixed.characterJson.frames.every((frame) => frame.fit > 70), JSON.stringify(fits)).toBe(true);
    expect(fixed.characterJson.frames.every((frame) => frame.neckOff! <= NECK_LIMIT), JSON.stringify(fits)).toBe(true);
    expect(lined(fixed)).toBe(0);
    expect(lined(relative)).toBe(0);
    expect(relative.characterJson.frames.every((frame) => frame.fitLimit! > 70)).toBe(true);
    expect(fixed.characterJson.frames.every((frame) => frame.fitLimit === undefined)).toBe(true);
    // A plain body keeps the limit of 70.
    const plain = await run(true, false, plannedEdit(() => [0, 1]));
    expect(plain.characterJson.frames.every((frame) => frame.fitLimit === 70)).toBe(true);
    // The head would land off its neck: flagged.
    const off = await run(false, true, moved);
    const offs = off.characterJson.frames.map((frame) => [frame.shift, frame.fit, frame.neckOff]);
    expect(lined(off), JSON.stringify(offs)).toBe(off.frames.length);
    expect(off.characterJson.frames.every((frame) => frame.neckOff! > NECK_LIMIT)).toBe(true);
  }, 120_000);
});

// ---------------------------------------------------------------------------
// A real library body, when the (git-ignored) library is on this machine.

const realBody = (() => {
  if (!existsSync(libraryBodies)) return null;
  const ids = readdirSync(libraryBodies).filter((id) =>
    ['body.json', 'sheet.png', 'sheet@2x.png'].every((file) =>
      existsSync(join(libraryBodies, id, file)),
    ),
  );
  return ids.includes('ninja-01') ? 'ninja-01' : (ids[0] ?? null);
})();

describe.skipIf(!realBody)('head-edit on a library body with the mock stand-ins', () => {
  it('runs offline and yields sheets with no magenta', async () => {
    const dir = join(libraryBodies, realBody!);
    const json = JSON.parse(readFileSync(join(dir, 'body.json'), 'utf8')) as {
      front?: Record<string, number>;
    };
    const layers: Record<number, BodyLayers> = {};
    for (const scale of [1, 2]) {
      const suffix = scale === 1 ? '' : `@${scale}x`;
      const front = join(dir, `sheet-front${suffix}.png`);
      layers[scale] = {
        sheet: readFileSync(join(dir, `sheet${suffix}.png`)),
        ...(json.front && existsSync(front) ? { front: readFileSync(front) } : {}),
      };
    }
    const result = await characterPipeline('head-edit').run(
      {
        body: { json, layers },
        head: { image: await reference(), kind: 'picture', description: 'a test hero' },
        name: 'mock-test',
        model: 'mock',
      },
      { edit: mockHeadEdit, segment: mockFaceSegment },
    );
    expect(result.usable).toBe(true);
    expect(result.frames.length).toBeGreaterThan(0);
    expect(result.frames.every((frame) => !frame.noHead && !frame.magenta)).toBe(true);
    for (const sheet of result.sheets) expect(await magentaPixels(sheet.png)).toBe(0);
    expect(result.hero?.sheets.map((sheet) => sheet.scale)).toEqual([1, 2]);
    for (const sheet of result.hero!.sheets) expect(await magentaPixels(sheet.png)).toBe(0);
    expect(result.hero!.manifest.id).toBe(`${realBody}/head-edit/mock-test`);
  }, 180_000);
});

// ---------------------------------------------------------------------------
// Likeness tones (head-tones.ts, `photoLikeness`)

/** A drawn stand-in for a portrait photo (never a real photo): a face with
 * eyes, brows and a mouth under a cap of hair, shoulders below. */
const portrait = (hair: string, skin: string) =>
  sharp(
    Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="480" height="680">
<rect width="480" height="680" fill="#d8dadf"/>
<ellipse cx="240" cy="170" rx="120" ry="95" fill="${hair}"/>
<rect x="200" y="330" width="80" height="120" fill="${skin}"/>
<rect x="60" y="440" width="360" height="240" rx="40" fill="#3a5a9a"/>
<ellipse cx="240" cy="250" rx="95" ry="125" fill="${skin}"/>
<ellipse cx="205" cy="235" rx="11" ry="7" fill="#2a2020"/><ellipse cx="275" cy="235" rx="11" ry="7" fill="#2a2020"/>
<rect x="190" y="212" width="32" height="6" fill="#5a4030"/><rect x="258" y="212" width="32" height="6" fill="#5a4030"/>
<ellipse cx="240" cy="315" rx="26" ry="7" fill="#b05a5a"/>
</svg>`),
  )
    .png()
    .toBuffer();
const labOf = (hex: string) =>
  oklab(parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16));

describe('likeness tones measured from the photo and the drawn heads', () => {
  it("finds a portrait's hair and skin and names the hair, with no call", async () => {
    for (const [hair, skin, name] of [
      ['#8a5a2e', '#e0b090', 'medium brown'],
      ['#2a1a10', '#8a5a40', 'black'],
    ] as const) {
      const tones = await photoTones(await portrait(hair, skin));
      expect(labDistance(tones.hairLight!, labOf(hair))).toBeLessThan(0.02);
      expect(labDistance(tones.skin!, labOf(skin))).toBeLessThan(0.02);
      expect(photoWords(tones)).toEqual({ hairColour: name });
    }
    // No face to find: nothing measured, nothing said.
    const flat = await sharp({ create: { width: 200, height: 240, channels: 3, background: '#7b4d34' } })
      .png()
      .toBuffer();
    const none = await photoTones(flat);
    expect([none.hair, none.skin]).toEqual([null, null]);
    expect(photoWords(none)).toEqual({});
  });

  it('names only what was measured in the small-head words, and the lab prompt is unchanged', async () => {
    const pipeline = characterPipeline('head-edit');
    const head = { image: await reference(), kind: 'photo' as const };
    const plain = pipeline.prompt(8, true, '', head, 17.1);
    expect(pipeline.prompt(8, true, '', head, 17.1, {})).toBe(plain);
    const said = pipeline.prompt(8, true, '', head, 17.1, {
      hairColour: 'golden blond',
      stubble: true,
      longHair: true,
    });
    expect(said).toContain('the hair golden blond as in the reference, the same hue and lightness');
    expect(said).toContain('one soft, even shade, clearly darker than the skin but far lighter than the outline');
    expect(said).toContain('not a dark band or line along the jaw');
    expect(said).toContain('in locks in front of the shoulder that frame the face');
    expect(said).not.toContain('lies close to the head instead of puffing out');
    // Large heads (the lab's ninja-01) never get the small-head words.
    expect(pipeline.prompt(8, true, '', head, 23.5, { hairColour: 'black' })).not.toContain('black');
  });

  it("measures a drawn head's hair and skin, and moves one ramp onto another without touching the rest", () => {
    // A 40x40 head: hair cap (two tones) over a skin disc with a dark eye,
    // a dark outline around it.
    const width = 40;
    const height = 40;
    const data = Buffer.alloc(width * height * 4);
    const paint = (x: number, y: number, rgb: readonly number[]) => {
      const p = (y * width + x) * 4;
      data[p] = rgb[0]!;
      data[p + 1] = rgb[1]!;
      data[p + 2] = rgb[2]!;
      data[p + 3] = 255;
    };
    const hairLit = [170, 110, 50];
    const hairShade = [120, 75, 35];
    const skin = [235, 190, 160];
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const d = Math.hypot(x - 20, y - 20);
        if (d > 18) continue;
        if (d > 16.5) paint(x, y, [15, 12, 20]);
        else if (y < 15) paint(x, y, y === 8 && x % 3 === 0 ? hairShade : hairLit);
        else if (x < 9) paint(x, y, hairShade);
        else paint(x, y, (x === 26 || x === 27) && y === 20 ? [30, 25, 25] : skin);
      }
    const image = { data, width, height };
    const region = { left: 0, top: 0, right: 39, bottom: 39 };
    const ball = { x: 20, y: 20, r: 18 };
    const parts: HeadParts = { hair: [], skin: [] };
    const tones = drawnHeadTones(image, region, { x: 22, y: 26 }, ball, 1, parts);
    expect(labDistance(tones.skin!, oklab(skin[0]!, skin[1]!, skin[2]!))).toBeLessThan(0.01);
    expect(labDistance(tones.hairLight!, oklab(hairLit[0]!, hairLit[1]!, hairLit[2]!))).toBeLessThan(0.03);
    expect(parts.hair.length).toBeGreaterThan(50);
    const eye = (20 * width + 26) * 4;
    const rim = (20 * width + 2) * 4;
    const before = { eye: [...data.subarray(eye, eye + 3)], rim: [...data.subarray(rim, rim + 3)] };
    shiftHeadTones(image, parts, { hair: [0.05, 0, 0], skin: null });
    const after = drawnHeadTones(image, region, { x: 22, y: 26 }, ball, 1);
    expect(after.hairLight![0] - tones.hairLight![0]).toBeCloseTo(0.05, 2);
    expect(labDistance(after.skin!, tones.skin!)).toBeLessThan(0.002);
    expect([...data.subarray(eye, eye + 3)]).toEqual(before.eye);
    expect([...data.subarray(rim, rim + 3)]).toEqual(before.rim);
  });
});

describe('head-edit tone check within the call budget (four boards, mock stand-ins)', () => {
  /** Every head painted a colour far from the photo's skin, and different on
   * every board and try, so the first board misses the photo and every other
   * board misses the first board on every try. */
  const offTone: ImageEditFn = async (request) => {
    const { data, info } = await sharp(await mockHeadEdit(request))
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const colour = [30 + request.board * 70, 170, 200 - request.attempt * 40];
    for (let p = 0; p < data.length; p += 3)
      if (data[p] === MOCK_SKIN[0] && data[p + 1] === MOCK_SKIN[1] && data[p + 2] === MOCK_SKIN[2])
        for (let c = 0; c < 3; c++) data[p + c] = colour[c]!;
    return sharp(data, { raw: { width: info.width, height: info.height, channels: 3 } })
      .png()
      .toBuffer();
  };

  it('never makes more paid calls than its budget when every board misses the tones on every try', async () => {
    const photo = await portrait('#8a5a2e', '#e0b090');
    for (const budget of [7, 8, 9, 10]) {
      const calls = counted(offTone);
      const result = await characterPipeline('head-edit').run(
        await syntheticInput(
          { budget, tileFaces: true, photoLikeness: true, head: { image: photo, kind: 'photo' } },
          FOUR_BOARDS,
        ),
        calls.deps,
      );
      const made = calls.edits.length + calls.segments.length;
      expect(made, `budget ${budget}`).toBeLessThanOrEqual(budget);
      expect(result.paidCalls.counted).toBe(made);
      expect(calls.edits.filter((label) => label.endsWith('/try-0'))).toHaveLength(4);
      expect(result.retries.made).toBe(retried(calls.edits).length);
      expect(result.retries.wanted).toBe(result.retries.made + result.retries.skippedForBudget);
      expect(result.retries.skippedForBudget).toBeGreaterThan(0);
      // A tone miss is a soft fault: the sheet is still used.
      expect(result.usable).toBe(true);
      expect(result.boards[0]!.attempts[0]!.tone!.faults.join()).toMatch(/far from the photo's/);
      expect(result.boards[1]!.attempts[0]!.tone!.faults.join()).toMatch(/unlike the first board's/);
      expect(result.reasons.join('; ')).toMatch(/hero-head:run: skin tone far from the photo's/);
      // The first board is retried for its tones before the others only when
      // the budget leaves their first tries and one retry round for a later
      // board that comes back unusable: 2 + 1 (the retry's faces ride with the
      // next round's) + 4 + 2 calls, and never otherwise.
      expect(calls.edits[1] === 'hero-head:run/try-1', `budget ${budget}`).toBe(budget >= 9);
    }
  }, 240_000);

  it('keeps the closer try and records the tones and the words', async () => {
    const photo = await portrait('#8a5a2e', '#e0b090');
    // The first board's first try is far off; its retry is the photo's skin.
    const edit: ImageEditFn = async (request) =>
      request.board === 0 && request.attempt === 0 ? offTone(request) : mockHeadEdit(request);
    const calls = counted(edit);
    const result = await characterPipeline('head-edit').run(
      await syntheticInput(
        { budget: 10, tileFaces: true, photoLikeness: true, head: { image: photo, kind: 'photo' } },
        FOUR_BOARDS,
      ),
      calls.deps,
    );
    expect(result.boards[0]!.chosen).toBe(1);
    expect(result.boards[0]!.attempts[1]!.tone!.faults).toEqual([]);
    expect(result.characterJson.likeness?.words).toEqual({ hairColour: 'medium brown' });
    expect(result.characterJson.frames.every((frame) => frame.tones && frame.finishedTones)).toBe(true);
    // Without photoLikeness (the lab) nothing is measured or checked.
    const lab = await characterPipeline('head-edit').run(
      await syntheticInput({ budget: 10, tileFaces: true, head: { image: photo, kind: 'photo' } }, FOUR_BOARDS),
      counted(edit).deps,
    );
    expect(lab.characterJson.likeness).toBeUndefined();
    expect(lab.boards[0]!.attempts.every((attempt) => attempt.tone === undefined)).toBe(true);
  }, 120_000);

  it('measures, names, checks and pulls nothing for a key-art picture, whatever its skin tone', async () => {
    // A dark-skinned, black-haired hero cut from key art: the photo likeness
    // step is a photo's alone, so no tone is measured, named or pulled toward.
    const picture = await portrait('#141010', '#5a3825');
    const prompts: string[] = [];
    const edit: ImageEditFn = async (request) => {
      prompts.push(request.prompt);
      return request.board === 0 && request.attempt === 0 ? offTone(request) : mockHeadEdit(request);
    };
    const result = await characterPipeline('head-edit').run(
      await syntheticInput(
        { budget: 10, tileFaces: true, photoLikeness: true, head: { image: picture, kind: 'picture' } },
        FOUR_BOARDS,
      ),
      counted(edit).deps,
    );
    expect(result.characterJson.likeness).toBeUndefined();
    expect(result.boards.every((b) => b.attempts.every((attempt) => attempt.tone === undefined))).toBe(true);
    expect(result.reasons.join('; ')).not.toMatch(/tone/);
    for (const prompt of prompts) expect(prompt).not.toMatch(/the hair (black|brown|medium brown|blond|red|grey)/);
  }, 120_000);
});

// ---------------------------------------------------------------------------
// Frames with no usable head borrow one (engine.ts chooseHeadDonors).

describe('borrowing a head for a frame the model left without one', () => {
  const frame = (animation: string, n: number, board: number, hard = false, backwards = false) => ({
    animation,
    frame: n,
    board,
    hard: hard ? ['magenta left'] : [],
    backwards,
  });
  /** A run board of 8, then idle (1) + jump (6) on one board, attack (5) alone. */
  const hero = (bad: (animation: string, n: number) => boolean, backwards = () => false) => [
    ...[0, 1, 2, 3, 4, 5, 6, 7].map((n) => frame('run', n, 0, bad('run', n))),
    frame('idle', 0, 1, bad('idle', 0)),
    ...[0, 1, 2, 3, 4, 5].map((n) => frame('jump', n, 1, bad('jump', n), backwards())),
    ...[0, 1, 2, 3, 4].map((n) => frame('attack', n, 2, bad('attack', n))),
  ];
  const named = (frames: ReturnType<typeof hero>, donors: Map<number, number>) =>
    [...donors].map(([i, j]) => `${frames[i]!.animation}/${frames[i]!.frame}<-${frames[j]!.animation}/${frames[j]!.frame}`);

  it('takes the nearest usable frame of the same animation, then the same board, then the run board', () => {
    let frames = hero((a, n) => a === 'jump' && n === 3);
    expect(named(frames, chooseHeadDonors(frames).donors)).toEqual(['jump/3<-jump/2']); // the earlier of two as near
    frames = hero((a, n) => a === 'jump' && (n === 2 || n === 3));
    expect(named(frames, chooseHeadDonors(frames).donors)).toEqual(['jump/2<-jump/1', 'jump/3<-jump/4']);
    // idle has one frame: its board's nearest frame (jump 0).
    frames = hero((a) => a === 'idle');
    expect(named(frames, chooseHeadDonors(frames).donors)).toEqual(['idle/0<-jump/0']);
    // A head drawn facing backwards is never lent.
    frames = hero((a) => a === 'idle', () => true);
    expect(chooseHeadDonors(frames).donors.size).toBe(0);
    expect(chooseHeadDonors(frames).refused).toMatch(/idle frame 0 has no usable head and no frame to borrow one from/);
  });

  it('borrows for a whole animation only from its own board, and at most a quarter of the frames', () => {
    // Every jump frame (with a share that allows six): idle on the same board lends.
    let frames = hero((a) => a === 'jump');
    expect(new Set([...chooseHeadDonors(frames, 0.5).donors.values()].map((j) => frames[j]!.animation))).toEqual(
      new Set(['idle']),
    );
    // Every attack frame: alone on its board, so nothing is borrowed (not the run board's).
    frames = hero((a) => a === 'attack');
    const attack = chooseHeadDonors(frames, 0.5);
    expect(attack.donors.size).toBe(0);
    expect(attack.refused).toMatch(/attack frame 0/);
    // With one attack frame usable, the others borrow it.
    frames = hero((a, n) => a === 'attack' && n > 0);
    expect(named(frames, chooseHeadDonors(frames, 0.5).donors)).toEqual([
      'attack/1<-attack/0',
      'attack/2<-attack/0',
      'attack/3<-attack/0',
      'attack/4<-attack/0',
    ]);
    // 20 frames: 5 may borrow, 6 may not.
    frames = hero((a, n) => (a === 'run' && n < 5) || (a === 'attack' && n === 4));
    expect(chooseHeadDonors(frames).donors.size).toBe(0);
    expect(chooseHeadDonors(frames).refused).toMatch(/6 of 20 frames have no usable head, more than the 5/);
    frames = hero((a, n) => a === 'run' && n < 5);
    expect(chooseHeadDonors(frames).donors.size).toBe(5);
    expect(BORROW_SHARE).toBe(0.25);
  });

  /** The mock edit with the ball left showing (magenta) on the given cells of
   * a board's first try, and a dark mark on the front (right) of every head,
   * so a mirrored head can be told apart. */
  const brokenEdit =
    (broken: (board: number, attempt: number) => number[]): ImageEditFn =>
    async (request) => {
      const sent = await sharp(request.image).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      const painted = await sharp(await mockHeadEdit(request)).removeAlpha().raw().toBuffer();
      const { width, height } = sent.info;
      const cells = broken(request.board, request.attempt);
      for (let i = 0; i < 8; i++) {
        const x0 = PANEL_W + (i % 4) * CELL_W;
        const y0 = Math.floor(i / 4) * CELL_H;
        let sx = 0;
        let sy = 0;
        let n = 0;
        for (let y = y0; y < Math.min(height, y0 + CELL_H); y++)
          for (let x = x0; x < Math.min(width, x0 + CELL_W); x++) {
            const p = (y * width + x) * 3;
            if (Math.min(sent.data[p]!, sent.data[p + 2]!) - sent.data[p + 1]! <= 50) continue;
            sx += x;
            sy += y;
            n++;
            if (cells.includes(i)) for (let c = 0; c < 3; c++) painted[p + c] = sent.data[p + c]!;
          }
        if (!n || cells.includes(i)) continue;
        const r = Math.sqrt(n / Math.PI);
        const [cx, cy] = [sx / n, sy / n];
        for (let y = Math.round(cy - r * 0.5); y < cy - r * 0.1; y++)
          for (let x = Math.round(cx + r * 0.35); x < cx + r * 0.75; x++)
            painted.fill(20, (y * width + x) * 3, (y * width + x) * 3 + 3);
      }
      return sharp(painted, { raw: { width, height, channels: 3 } }).png().toBuffer();
    };
  /** Opaque pixels of a sheet cell, their bounds and how many are dark. */
  const cellOf = async (png: Buffer, scale: number, row: number, column: number) => {
    const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const w = CANVAS.width * scale;
    const h = CANVAS.height * scale;
    const box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity, count: 0, darkX: 0, dark: 0 };
    for (let y = row * h; y < (row + 1) * h; y++)
      for (let x = column * w; x < (column + 1) * w; x++) {
        const p = (y * info.width + x) * 4;
        if (!data[p + 3]) continue;
        box.count++;
        box.left = Math.min(box.left, x - column * w);
        box.right = Math.max(box.right, x - column * w);
        box.top = Math.min(box.top, y - row * h);
        box.bottom = Math.max(box.bottom, y - row * h);
        if (data[p]! < 60 && data[p + 1]! < 60 && data[p + 2]! < 60) {
          box.dark++;
          box.darkX += x - column * w;
        }
      }
    return box;
  };

  it('gives a frame left magenta the nearest head, at its own anchor and size, with no magenta and no retry', async () => {
    // jump's frames have their head anchors one pixel apart (y 10, 9);
    // jump frame 1 (cell 2 of the idle+jump board) is left magenta.
    const json = syntheticBodyJson();
    json.animations.jump!.frames[1]!.head.r = 7; // a larger anchor than its donor's
    const input = await syntheticInput({ budget: 10, tileFaces: true, finish: NO_HEAD_FINISH });
    const calls = counted(brokenEdit((board) => (board === 1 ? [2] : [])));
    const result = await characterPipeline('head-edit').run(
      { ...input, body: { ...input.body, json } },
      calls.deps,
    );
    expect(retried(calls.edits)).toEqual([]);
    expect(result.usable).toBe(true);
    expect(result.borrowedHeads).toEqual([
      { animation: 'jump', frame: 3, fromAnimation: 'jump', fromFrame: 0, why: 'magenta left' },
    ]);
    expect(result.frames.find((f) => f.animation === 'jump' && f.sourceFrame === 3)).toMatchObject({
      magenta: true,
      borrowedFrom: { animation: 'jump', sourceFrame: 0 },
    });
    expect(result.characterJson.borrowedHeads).toHaveLength(1);
    expect(result.reasons).toContain('jump frame 3: magenta left (head borrowed from jump frame 0)');
    for (const sheet of [...result.sheets, ...result.hero!.sheets]) expect(await magentaPixels(sheet.png)).toBe(0);
    // Placed at its own anchor (one pixel higher than the donor's), at its
    // own size (7/6 of the donor's) with sameSize off.
    const donor = await cellOf(result.sheets[1]!.png, 2, 2, 0);
    const borrowed = await cellOf(result.sheets[1]!.png, 2, 2, 1);
    expect(borrowed.count / donor.count).toBeGreaterThan((7 / 6) ** 2 * 0.85);
    expect(borrowed.count / donor.count).toBeLessThan((7 / 6) ** 2 * 1.15);
    // The bottom of the neck is at each frame's own anchor: y + 0.9 r (at 2x).
    expect(Math.abs((borrowed.bottom + donor.bottom) / 2 - 2 * (9 + 0.9 * 7 + 10 + 0.9 * 6) / 2)).toBeLessThan(3);
    expect(Math.abs(borrowed.bottom - donor.bottom - 2 * (9 + 6.3 - 10 - 5.4))).toBeLessThanOrEqual(2);
    // Facing the same way as its donor: the mark on the right.
    expect(borrowed.darkX / borrowed.dark).toBeGreaterThan(2 * 20);
  }, 60_000);

  it('mirrors the head when the frame faces the other way, and keeps a lone bad frame from the plain head', async () => {
    const json = syntheticBodyJson() as ReturnType<typeof syntheticBodyJson> & {
      animations: Record<string, { facing?: string }>;
    };
    json.animations.idle!.facing = 'left';
    const input = await syntheticInput({ budget: 10, tileFaces: true, finish: NO_HEAD_FINISH });
    const result = await characterPipeline('head-edit').run(
      { ...input, body: { ...input.body, json } },
      { edit: brokenEdit((board) => (board === 1 ? [0] : [])), segment: mockFaceSegment },
    );
    expect(result.usable).toBe(true);
    expect(result.borrowedHeads).toEqual([
      { animation: 'idle', frame: 0, fromAnimation: 'jump', fromFrame: 0, why: 'magenta left' },
    ]);
    const idle = await cellOf(result.sheets[1]!.png, 2, 0, 0);
    const jump = await cellOf(result.sheets[1]!.png, 2, 2, 0);
    // Anchor x is 20 (40 at 2x): the mark is left of it on idle, right on jump.
    expect(jump.darkX / jump.dark).toBeGreaterThan(40);
    expect(idle.darkX / idle.dark).toBeLessThan(40);
    expect(idle.count).toBeGreaterThan(jump.count * 0.85);
  }, 60_000);

  it('retries an unusable board, not a lone bad frame, after the first board’s tone retry, within 10 calls', async () => {
    const photo = await portrait('#8a5a2e', '#e0b090');
    // First try of the run board: every head far from the photo's tones (a
    // soft fault, retried early); idle's board: one frame left magenta; jump's
    // board: every frame left magenta (unusable); attack: clean.
    const offTone = async (request: ImageEditRequest) => {
      const { data, info } = await sharp(await mockHeadEdit(request)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      for (let p = 0; p < data.length; p += 3)
        if (data[p] === MOCK_SKIN[0] && data[p + 1] === MOCK_SKIN[1] && data[p + 2] === MOCK_SKIN[2])
          data.set([40, 170, 200], p);
      return sharp(data, { raw: { width: info.width, height: info.height, channels: 3 } }).png().toBuffer();
    };
    const lone = brokenEdit((board, attempt) => (board === 1 && attempt === 0 ? [3] : []));
    const edit: ImageEditFn = (request) =>
      request.board === 0 && request.attempt === 0
        ? offTone(request)
        : request.board === 2 && request.attempt === 0
          ? plannedEdit(() => 'magenta')(request)
          : lone(request);
    const calls = counted(edit);
    const result = await characterPipeline('head-edit').run(
      await syntheticInput(
        { budget: 10, tileFaces: true, photoLikeness: true, head: { image: photo, kind: 'photo' } },
        FOUR_BOARDS,
      ),
      calls.deps,
    );
    expect(calls.edits.length + calls.segments.length).toBeLessThanOrEqual(10);
    // Four boards leave room for two tone retries of the run board (each an
    // edit alone, 2 + 1 + 1 calls) and still the reserved round (an edit and
    // its faces) for the board that came back unusable; the lone magenta
    // frame is never retried.
    expect(retried(calls.edits)).toEqual(['run/try-1', 'run/try-2', 'jump/try-1']);
    expect(calls.segments).toHaveLength(3);
    expect(result.boards[2]!.chosen).toBe(1);
    expect(result.usable).toBe(true);
    expect(result.borrowedHeads.map((b) => `${b.animation}/${b.frame}`)).toEqual(['idle/9']);
  }, 120_000);
});
