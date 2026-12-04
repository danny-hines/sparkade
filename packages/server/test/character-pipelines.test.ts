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
  MOCK_SKIN,
} from '../src/assets/character-pipelines/index';
import { headColor } from '../src/assets/character-pipelines/engine';
import { SMALL_HEAD_PIXELS } from '../src/assets/character-pipelines/prompts';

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
    expect(small).toContain('the hair frames it without covering it');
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
