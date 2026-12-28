// Three platformer2 hero options (2026-12-16): Meta as a hero image model
// (`meta:<id>`), further pictures sent with each pose board to a model that
// takes several, and `platformer2.heroStyle`. Nothing here is sent anywhere:
// the provider call runs against a stand-in fetch, the hero on the mock painter.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CHARACTER_SHEET_LABEL,
  characterPipeline,
  characterSheetPrompt,
  sheetRepaintReferenceWords,
  type ImageEditRequest,
} from '../src/assets/character-pipelines/index';
import { PAINTED_STYLE, PIXEL_STYLE } from '../src/assets/character-pipelines/prompts';
import { platformer2GenerationEstimate } from '../src/pipeline/generation-estimate';
import {
  PLATFORMER2_HERO_PROMPT_VERSIONS,
  choosePlatformer2Body,
  heroBrief,
  makePlatformer2Hero,
  mockHeroCalls,
  repaintedHeroPromptVersion,
} from '../src/pipeline/platformer2-hero';
import {
  assertPlatformer2Settings,
  platformer2HeroImageModel,
  platformer2HeroStyle,
  resolvedPlatformer2Settings,
} from '../src/pipeline/platformer2-settings';
import { ProviderAuthError, ProviderHttpError } from '../src/providers/base';
import {
  GOOGLE_IMAGE_URL,
  META_IMAGE_EDIT_URL,
  META_IMAGE_MAX_PIXELS,
  editImageWith,
  imageEditExpectedCost,
  imageEditKeySet,
  imageEditTakesReferences,
  metaImageEditSize,
  parseImageEditModel,
} from '../src/providers/image-edit';
import { ConfigStore } from '../src/storage/config';
import {
  COURIER,
  writeSyntheticLibrary,
  type SyntheticBody,
} from './helpers/synthetic-body-library';

const dirs: string[] = [];
const tempDir = (prefix: string) => {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const MUSE2 = parseImageEditModel('meta:muse-image-2.0');
const NB3 = parseImageEditModel('google:gemini-nano-banana-3');
const picture = (width: number, height: number, background = '#336699') =>
  sharp({ create: { width, height, channels: 3, background } })
    .png()
    .toBuffer();

describe('a Meta image model', () => {
  it('is a known provider that takes further pictures, priced flat', () => {
    expect(MUSE2).toEqual({ id: 'meta:muse-image-2.0', provider: 'meta', model: 'muse-image-2.0' });
    expect(imageEditTakesReferences(MUSE2)).toBe(true);
    expect(imageEditTakesReferences(NB3)).toBe(false);
    expect(imageEditKeySet(MUSE2, { META_API_KEY: 'k' })).toBe(true);
    expect(imageEditKeySet(MUSE2, { GEMINI_API_KEY: 'k' })).toBe(false);
    expect(imageEditExpectedCost(MUSE2)).toBe(0.01);
    expect(imageEditExpectedCost(parseImageEditModel('meta:some-later-model'))).toBeNull();
    expect(platformer2HeroImageModel({ platformer2: { heroImageModel: MUSE2.id } }, {})).toEqual(
      MUSE2,
    );
  });

  it('is asked for one and a half times the size when that fits, and never past its limit', () => {
    // A hero board: painted larger and shrunk back.
    expect(metaImageEditSize(1536, 1024)).toEqual({ width: 2304, height: 1536 });
    expect(metaImageEditSize(1536, 1024, '1K')).toEqual({ width: 1536, height: 1024 });
    // A 2K level sheet only fits as it is.
    expect(metaImageEditSize(2720, 1530)).toEqual({ width: 2720, height: 1530 });
    // A 4K level sheet is over the limit: the largest size of its shape.
    const big = metaImageEditSize(5440, 3060, '4K');
    expect(big.width * big.height).toBeLessThanOrEqual(META_IMAGE_MAX_PIXELS);
    expect(big.width * big.height).toBeGreaterThan(META_IMAGE_MAX_PIXELS * 0.99);
    expect(big.width / big.height).toBeCloseTo(5440 / 3060, 2);
  });

  it('sends the board and the further pictures as image fields and returns the asked size', async () => {
    const sent: { url: string; headers: Record<string, string>; form: FormData }[] = [];
    const answer = (await picture(2304, 1536, '#aa5500')).toString('base64');
    vi.stubGlobal('fetch', async (url: string | URL | Request, init?: RequestInit) => {
      sent.push({
        url: String(url),
        headers: init?.headers as Record<string, string>,
        form: init?.body as FormData,
      });
      return new Response(JSON.stringify({ data: [{ b64_json: answer }] }), { status: 200 });
    });
    const board = await picture(1536, 1024);
    const sheet = await picture(1536, 1024, '#00ff00');
    const photo = await sharp(await picture(300, 400, '#7b4d34'))
      .jpeg()
      .toBuffer();
    const got = await editImageWith(
      MUSE2,
      { prompt: 'Repaint.', image: board, width: 1536, height: 1024, references: [sheet, photo] },
      { env: { META_API_KEY: 'meta-key' } },
    );
    expect(sent).toHaveLength(1);
    expect(sent[0]!.url).toBe(META_IMAGE_EDIT_URL);
    expect(sent[0]!.headers.Authorization).toBe('Bearer meta-key');
    const form = sent[0]!.form;
    expect(
      Object.fromEntries([...form.entries()].filter(([, value]) => typeof value === 'string')),
    ).toEqual({
      model: 'muse-image-2.0',
      prompt: 'Repaint.',
      n: '1',
      response_format: 'b64_json',
      output_format: 'png',
      size: '2304x1536',
    });
    const images = form.getAll('image') as File[];
    expect(images.map((file) => [file.name, file.type])).toEqual([
      ['image1.png', 'image/png'],
      ['image2.png', 'image/png'],
      ['image3.jpg', 'image/jpeg'],
    ]);
    expect(Buffer.from(await images[0]!.arrayBuffer()).equals(board)).toBe(true);
    expect(Buffer.from(await images[2]!.arrayBuffer()).equals(photo)).toBe(true);
    expect(await sharp(got.png).metadata()).toMatchObject({
      width: 1536,
      height: 1024,
      format: 'png',
    });
    expect(got.costUsd).toBe(0.01);
  });

  it('reports a missing key, a refused key and a busy server each as what it is', async () => {
    const board = await picture(64, 64);
    const request = { prompt: 'x', image: board, width: 64, height: 64 };
    await expect(editImageWith(MUSE2, request, { env: {} })).rejects.toBeInstanceOf(
      ProviderAuthError,
    );
    vi.stubGlobal('fetch', async () => new Response('no', { status: 401 }));
    await expect(
      editImageWith(MUSE2, request, { env: { META_API_KEY: 'k' } }),
    ).rejects.toBeInstanceOf(ProviderAuthError);
    vi.stubGlobal('fetch', async () => new Response('busy', { status: 503 }));
    const busy = await editImageWith(MUSE2, request, { env: { META_API_KEY: 'k' } }).catch(
      (error: unknown) => error,
    );
    expect(busy).toBeInstanceOf(ProviderHttpError);
    expect((busy as ProviderHttpError).transient).toBe(true);
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ data: [] }), { status: 200 }));
    await expect(editImageWith(MUSE2, request, { env: { META_API_KEY: 'k' } })).rejects.toThrow(
      /image response held no image/,
    );
  });

  it('leaves further pictures out of a request to a model that takes one', async () => {
    const bodies: string[] = [];
    const answer = (await picture(64, 64)).toString('base64');
    const fetchImpl = (async (_url: string | URL | Request, init?: RequestInit) => {
      bodies.push(String(init?.body));
      return new Response(
        JSON.stringify({
          steps: [{ type: 'model_output', content: [{ type: 'image', data: answer }] }],
        }),
        { status: 200 },
      );
    }) as typeof fetch;
    await editImageWith(
      NB3,
      {
        prompt: 'x',
        image: await picture(64, 64),
        width: 64,
        height: 64,
        references: [await picture(32, 32)],
      },
      { fetchImpl, env: { GEMINI_API_KEY: 'k' } },
    );
    const input = (JSON.parse(bodies[0]!) as { input: { type: string }[] }).input;
    expect(input.filter((part) => part.type === 'image')).toHaveLength(1);
    expect(GOOGLE_IMAGE_URL).toContain('googleapis.com');
  });
});

describe('the platformer2.heroStyle setting', () => {
  it('is pixel by default, and the environment wins over the config', () => {
    expect(platformer2HeroStyle({}, {})).toBe('pixel');
    expect(platformer2HeroStyle({ platformer2: { heroStyle: 'painted' } }, {})).toBe('painted');
    expect(
      platformer2HeroStyle(
        { platformer2: { heroStyle: 'painted' } },
        { SPARKADE_PLATFORMER2_HERO_STYLE: 'pixel' },
      ),
    ).toBe('pixel');
    expect(
      platformer2HeroStyle(
        { platformer2: { heroStyle: 'painted' } },
        { SPARKADE_PLATFORMER2_HERO_STYLE: '' },
      ),
    ).toBe('painted');
    expect(resolvedPlatformer2Settings({}, {}).heroStyle).toBe('pixel');
    expect(
      resolvedPlatformer2Settings({}, { SPARKADE_PLATFORMER2_HERO_STYLE: 'painted' }).heroStyle,
    ).toBe('painted');
  });

  it('refuses any other value, at server start too', () => {
    expect(() => platformer2HeroStyle({}, { SPARKADE_PLATFORMER2_HERO_STYLE: 'oil' })).toThrow(
      /SPARKADE_PLATFORMER2_HERO_STYLE must be one of pixel, painted/,
    );
    const bad = { platformer2: { heroStyle: 'oil' as never } };
    expect(() => assertPlatformer2Settings(bad, {})).toThrow(/platformer2.heroStyle/);
  });
});

describe("the hero prompts' style", () => {
  const head = { image: Buffer.alloc(0), kind: 'picture' as const };
  const board = (style?: 'pixel' | 'painted') =>
    characterPipeline('sheet-repaint').prompt(
      8,
      true,
      'They wear a coat.',
      head,
      undefined,
      undefined,
      ['run'],
      style,
    );
  const sheet = (style?: 'pixel' | 'painted') =>
    characterSheetPrompt({
      source: 'photo',
      outfit: 'They wear a coat.',
      ...(style ? { style } : {}),
    });

  it('is pixel art unless painted is asked for, word for word as before', () => {
    expect(board()).toBe(board('pixel'));
    expect(sheet()).toBe(sheet('pixel'));
    expect(board()).toContain(PIXEL_STYLE);
    expect(board()).toContain(
      "Every frame is drawn in this same pixel-art rendering, with the same outline weight and the same shading, like the frames of one SNES game's sprite.",
    );
    expect(sheet()).toContain(`Art style: ${PIXEL_STYLE}.`);
  });

  it('drops every pixel-art word when painted', () => {
    for (const prompt of [board('painted'), sheet('painted')]) {
      expect(prompt).toContain(PAINTED_STYLE);
      expect(prompt).not.toContain(PIXEL_STYLE);
      expect(prompt).not.toMatch(/pixel-art|SNES|16-bit/);
    }
    expect(board('painted')).toContain('the same painted rendering, outline weight and shading');
    // Everything but the style is the same request.
    expect(board('painted').split('\n\n').slice(0, 3)[2]).toBe(board().split('\n\n')[2]);
  });

  it('names the further pictures, with or without a photo', () => {
    expect(sheetRepaintReferenceWords(true)).toMatch(/@Image2 .*model sheet.*@Image3 .*photo/s);
    expect(sheetRepaintReferenceWords(false)).toContain('@Image2');
    expect(sheetRepaintReferenceWords(false)).not.toContain('@Image3');
  });
});

describe('a sheet-repaint hero with a model that takes further pictures', () => {
  const MANNEQUIN: SyntheticBody = {
    id: 'mannequin-01',
    name: 'Mannequin',
    keywords: ['mannequin'],
    outfit: '',
  };
  const GREEN = { r: 0, g: 255, b: 0 };
  const kit = { heroConcept: 'You wear a crimson captain coat', playStyle: 'acrobat' as const };
  const options = (library: string) => ({
    library,
    pipelineId: 'sheet-repaint',
    model: 'mock',
    seed: 's',
    mock: false,
  });
  const sheetPng = () =>
    sharp({ create: { width: 900, height: 600, channels: 3, background: GREEN } })
      .composite(
        [0, 1, 2].map((i) => ({
          input: {
            create: { width: 120, height: 400, channels: 3 as const, background: '#7a2f3a' },
          },
          left: 100 + i * 280,
          top: 100,
        })),
      )
      .png()
      .toBuffer();
  function calls() {
    const mock = mockHeroCalls(null);
    const sent: ImageEditRequest[] = [];
    let sheet: Buffer | null = null;
    return {
      sent,
      sheet: () => sheet,
      segment: mock.segment,
      edit: async (request: ImageEditRequest) => {
        sent.push(request);
        if (request.label === CHARACTER_SHEET_LABEL) return (sheet = await sheetPng());
        return mock.edit(request);
      },
    };
  }
  const make = async (
    kind: 'photo' | 'picture',
    extra: { references?: boolean; style?: 'pixel' | 'painted' },
  ) => {
    const lib = await writeSyntheticLibrary(tempDir('sparkade-p2ref-'), [COURIER, MANNEQUIN]);
    const pick = await choosePlatformer2Body(
      heroBrief('A courier', kit.heroConcept, kit),
      options(lib),
    );
    const deps = calls();
    const hero = await makePlatformer2Hero(
      pick,
      { image: await picture(64, 64, '#8090a0'), kind },
      kit,
      { ...options(lib), ...extra },
      deps,
    );
    return { hero, deps };
  };

  it('sends every board with the whole sheet and the photo, and the sheet call with neither', async () => {
    const { hero, deps } = await make('photo', { references: true });
    expect(hero.record.outcome).toBe('generated');
    expect(deps.sent[0]!.label).toBe(CHARACTER_SHEET_LABEL);
    expect(deps.sent[0]!.references).toBeUndefined();
    const boards = deps.sent.slice(1);
    expect(boards.length).toBeGreaterThanOrEqual(2);
    for (const board of boards) {
      expect(board.references?.words).toBe(sheetRepaintReferenceWords(true));
      // The prompt itself is the one a single-picture model gets.
      expect(board.prompt).not.toContain('@Image2');
      const [sheet, photo] = board.references!.pictures;
      expect(board.references!.pictures).toHaveLength(2);
      expect(sheet!.equals(deps.sheet()!)).toBe(true);
      expect((await sharp(photo!).metadata()).format).toBe('jpeg');
    }
    expect(hero.promptVersion).toBe(`${PLATFORMER2_HERO_PROMPT_VERSIONS.repainted}+references`);
  });

  it('sends a key-art hero with the sheet alone', async () => {
    const { deps } = await make('picture', { references: true });
    for (const board of deps.sent.slice(1)) {
      expect(board.references!.pictures).toHaveLength(1);
      expect(board.references!.words).toBe(sheetRepaintReferenceWords(false));
    }
  });

  it('sends the board alone, as before, to a model that takes one picture', async () => {
    const { hero, deps } = await make('photo', {});
    for (const request of deps.sent) expect(request.references).toBeUndefined();
    expect(hero.promptVersion).toBe(PLATFORMER2_HERO_PROMPT_VERSIONS.repainted);
  });

  it('draws the sheet and every board in the painted style when asked', async () => {
    const { hero, deps } = await make('photo', { style: 'painted', references: true });
    for (const request of deps.sent) {
      expect(request.prompt).toContain(PAINTED_STYLE);
      expect(request.prompt).not.toContain(PIXEL_STYLE);
    }
    expect(hero.promptVersion).toBe(
      `${PLATFORMER2_HERO_PROMPT_VERSIONS.repainted}+painted+references`,
    );
    expect(repaintedHeroPromptVersion('painted')).toBe(
      `${PLATFORMER2_HERO_PROMPT_VERSIONS.repainted}+painted`,
    );
    expect(repaintedHeroPromptVersion()).toBe(PLATFORMER2_HERO_PROMPT_VERSIONS.repainted);
  });
});

describe('the cost shown before a platformer2 game with a Meta hero model', () => {
  it("is seven pictures at Meta's price in place of six by the server's model", () => {
    const root = tempDir('sparkade-p2-estimate-meta-');
    const estimate = (env: Record<string, string>) =>
      platformer2GenerationEstimate(new ConfigStore(root).get(), true, false, env).usd!;
    const plain = estimate({ SPARKADE_PLATFORMER2_HERO_IMAGE_MODEL: 'server' });
    const meta = estimate({
      SPARKADE_PLATFORMER2_HERO_IMAGE_MODEL: 'meta:muse-image-2.0',
      META_API_KEY: 'k',
    });
    expect(meta - plain).toBeCloseTo(7 * 0.01 - 6 * 0.01, 10);
  });
});
