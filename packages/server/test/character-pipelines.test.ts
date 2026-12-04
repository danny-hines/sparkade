import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import {
  CHARACTER_PIPELINE_IDS,
  characterPipeline,
  mockFaceSegment,
  mockHeadEdit,
  type BodyLayers,
  type CharacterPipelineInput,
  type FaceSegmentFn,
  type ImageEditFn,
  type ImageEditRequest,
} from '../src/assets/character-pipelines/index';

const here = dirname(fileURLToPath(import.meta.url));
const libraryBodies = join(here, '..', '..', '..', 'data', 'experiments', 'body-library', 'bodies');

// ---------------------------------------------------------------------------
// A tiny synthetic body: a blocky figure on a 40x50 canvas, head anchor at
// (20, 10) with radius 6, at scales 1 and 2, with a near-arm layer.

const CANVAS = { width: 40, height: 50, anchorX: 20, baseline: 49 };
const ANIMATIONS = { idle: 1, run: 2, jump: 2 } as const;

function syntheticBodyJson() {
  return {
    version: 'body-library-lab-v1',
    id: 'synthetic',
    standingHeight: 46,
    canvas: CANVAS,
    scales: { 'sheet.png': 1, 'sheet@2x.png': 2 },
    front: { 'sheet-front.png': 1, 'sheet-front@2x.png': 2 },
    animations: Object.fromEntries(
      Object.entries(ANIMATIONS).map(([name, count], row) => [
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
async function syntheticLayer(scale: number, front: boolean): Promise<Buffer> {
  const rows = Object.keys(ANIMATIONS).length;
  const columns = Math.max(...Object.values(ANIMATIONS));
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
  Object.values(ANIMATIONS).forEach((count, row) => {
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
  return sharp(data, { raw: { width, height, channels: 4 } })
    .png()
    .toBuffer();
}

async function syntheticLayers(): Promise<Record<number, BodyLayers>> {
  return {
    1: { sheet: await syntheticLayer(1, false), front: await syntheticLayer(1, true) },
    2: { sheet: await syntheticLayer(2, false), front: await syntheticLayer(2, true) },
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
): Promise<CharacterPipelineInput> {
  return {
    body: { json: syntheticBodyJson(), layers: await syntheticLayers() },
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
  it('lists head-edit and full-edit and rejects unknown ids', () => {
    expect(CHARACTER_PIPELINE_IDS).toEqual(['head-edit', 'full-edit']);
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
