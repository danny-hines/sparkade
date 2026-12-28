// Loading a platformer2 hero sheet: every failure names the file, a sheet
// smaller than its manifest needs is refused, and a hero that fails to load
// falls back to the built-in hero. Images and canvases are stubs (the test
// environment is node); nothing is read from disk.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BUILTIN_HERO_MANIFEST } from '../src/platformer2/builtin-hero.generated';
import {
  checkHeroSheetSize,
  compositeHeroLayers,
  heroSheetSizeNeeded,
  loadBuiltinHero,
  loadHeroImage,
  loadHeroOrBuiltin,
  loadHeroSheet,
} from '../src/platformer2/load';
import type { HeroCharacter, HeroManifest } from '../src/platformer2/manifest';

const MANIFEST: HeroManifest = {
  version: 1,
  id: 'stub-hero',
  frame: { width: 40, height: 50, anchorX: 20, baseline: 49 },
  standingHeight: 30,
  scales: [1, 2],
  animations: {
    idle: { row: 0, frames: 1, frameMs: 1000, loop: true },
    run: { row: 1, frames: 8, frameMs: 83, loop: true },
    jump: { row: 4, frames: 6, frameMs: 150, loop: false },
  },
};
// 8 columns x 40, rows 0..4 x 50.
const FULL = { width: 320, height: 250 };

/** Stub images: `sizes` gives each src its decoded size; a src not listed
 * fails to decode, as a missing file does. */
let sizes: Record<string, { width: number; height: number }> = {};
class StubImage {
  src = '';
  crossOrigin = '';
  width = 0;
  height = 0;
  decode(): Promise<void> {
    // Stored on another host, as on the website, it can be shown but not read.
    if (this.crossOrigin !== 'anonymous')
      return Promise.reject(new Error('its pixels may not be read'));
    const size = sizes[this.src];
    if (!size) return Promise.reject(new Error('The source image cannot be decoded.'));
    this.width = size.width;
    this.height = size.height;
    return Promise.resolve();
  }
}
const drawn: unknown[] = [];
const stubDocument = {
  createElement: () => ({
    width: 0,
    height: 0,
    getContext: () => ({ drawImage: (layer: unknown) => drawn.push(layer) }),
  }),
};

beforeEach(() => {
  sizes = {};
  drawn.length = 0;
  vi.stubGlobal('Image', StubImage);
  vi.stubGlobal('document', stubDocument);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const image = (width: number, height: number) => ({ width, height }) as unknown as HTMLImageElement;

describe('platformer2 hero sheet loading', () => {
  it('names the file when a sheet is missing or cannot be decoded', async () => {
    await expect(loadHeroImage('/api/dev/body-library/x/sheet@2x.png')).rejects.toThrow(
      'Hero sheet /api/dev/body-library/x/sheet@2x.png could not be loaded: The source image cannot be decoded.',
    );
  });

  it('does not print an inline data URL in the message', async () => {
    await expect(loadHeroImage('data:image/png;base64,AAAA')).rejects.toThrow(
      'Hero sheet (inline data URL) could not be loaded',
    );
  });

  it('names the failing layer when one of several is missing', async () => {
    sizes = { 'body/sheet.png': FULL };
    await expect(
      loadHeroSheet(['body/sheet.png', 'body/characters/a/b/sheet.png']),
    ).rejects.toThrow('Hero sheet body/characters/a/b/sheet.png could not be loaded');
  });

  it('works out the size a manifest needs from its widest animation and highest row', () => {
    expect(heroSheetSizeNeeded(MANIFEST, 1)).toEqual({ width: 320, height: 250 });
    expect(heroSheetSizeNeeded(MANIFEST, 2)).toEqual({ width: 640, height: 500 });
    expect(heroSheetSizeNeeded(BUILTIN_HERO_MANIFEST, 1)).toEqual({ width: 1248, height: 994 });
  });

  it('accepts a sheet of exactly or more than the needed size', () => {
    expect(() => checkHeroSheetSize(image(320, 250), MANIFEST, 1)).not.toThrow();
    expect(() => checkHeroSheetSize(image(400, 300), MANIFEST, 1)).not.toThrow();
  });

  it('refuses a sheet that is too narrow, stating actual and needed size', () => {
    expect(() => checkHeroSheetSize(image(280, 250), MANIFEST, 1, 'b/sheet.png')).toThrow(
      'Hero sheet b/sheet.png is 280x250 but hero stub-hero at scale 1 needs at least 320x250',
    );
  });

  it('refuses a sheet that is missing rows', () => {
    expect(() => checkHeroSheetSize(image(320, 200), MANIFEST, 1)).toThrow(
      'Hero sheet sheet is 320x200 but hero stub-hero at scale 1 needs at least 320x250',
    );
  });

  it('refuses a scale-1 sheet used as the scale-2 sheet', () => {
    expect(() => checkHeroSheetSize(image(320, 250), MANIFEST, 2)).toThrow(
      'is 320x250 but hero stub-hero at scale 2 needs at least 640x500',
    );
  });

  it('checks every layer against the manifest and names the short one', async () => {
    sizes = { 'body/sheet.png': FULL, 'head/sheet.png': { width: 320, height: 100 } };
    await expect(
      loadHeroSheet(['body/sheet.png', 'head/sheet.png'], { manifest: MANIFEST, scale: 1 }),
    ).rejects.toThrow('Hero sheet head/sheet.png is 320x100 but hero stub-hero at scale 1');
  });

  it('loads and composites layers that fit, bottom first', async () => {
    sizes = { 'body/sheet.png': FULL, 'head/sheet.png': FULL };
    const sheet = (await loadHeroSheet(['body/sheet.png', 'head/sheet.png'], {
      manifest: MANIFEST,
      scale: 1,
    })) as unknown as { width: number; height: number };
    expect(sheet).toMatchObject(FULL);
    expect((drawn as StubImage[]).map((layer) => layer.src)).toEqual([
      'body/sheet.png',
      'head/sheet.png',
    ]);
  });

  it('returns a single layer as is, and refuses an empty layer list', async () => {
    sizes = { 'body/sheet.png': FULL };
    const sheet = await loadHeroSheet(['body/sheet.png'], { manifest: MANIFEST, scale: 1 });
    expect((sheet as unknown as StubImage).src).toBe('body/sheet.png');
    expect(drawn).toEqual([]);
    await expect(loadHeroSheet([])).rejects.toThrow('Hero sheet: no layer files given');
    expect(() => compositeHeroLayers([])).toThrow('Hero sheet: no layers to composite');
  });
});

describe('platformer2 hero fallback', () => {
  const fallbackHero: HeroCharacter = {
    manifest: { ...MANIFEST, id: 'fallback' },
    sheet: image(320, 250),
    scale: 1,
  };

  it('keeps a hero that loads, with no error and nothing reported', async () => {
    const report = vi.fn();
    const result = await loadHeroOrBuiltin(
      async () => ({ manifest: MANIFEST, sheet: Promise.resolve(image(320, 250)), scale: 1 }),
      { fallback: async () => fallbackHero, report },
    );
    expect(result.error).toBeNull();
    expect(result.hero.manifest.id).toBe('stub-hero');
    expect(result.hero.sheet).not.toBeInstanceOf(Promise);
    expect(report).not.toHaveBeenCalled();
  });

  it('plays the fallback hero and reports why when the sheet is too small', async () => {
    sizes = { 'body/sheet.png': { width: 320, height: 100 } };
    const report = vi.fn();
    const result = await loadHeroOrBuiltin(
      async () => ({
        manifest: MANIFEST,
        sheet: await loadHeroSheet(['body/sheet.png'], { manifest: MANIFEST, scale: 1 }),
        scale: 1,
      }),
      { fallback: async () => fallbackHero, report },
    );
    expect(result.hero).toEqual(fallbackHero);
    expect(result.error?.message).toBe(
      'Hero sheet body/sheet.png is 320x100 but hero stub-hero at scale 1 needs at least 320x250',
    );
    expect(report).toHaveBeenCalledOnce();
    expect(report.mock.calls[0]![0].message).toBe(
      `${result.error!.message} (playing the built-in hero instead)`,
    );
  });

  it('falls back when the sheet promise itself rejects after the manifest arrives', async () => {
    const report = vi.fn();
    const result = await loadHeroOrBuiltin(
      async () => ({ manifest: MANIFEST, sheet: loadHeroImage('gone/sheet.png'), scale: 1 }),
      { fallback: async () => fallbackHero, report },
    );
    expect(result.hero.manifest.id).toBe('fallback');
    expect(result.error?.message).toContain('Hero sheet gone/sheet.png could not be loaded');
  });

  it('falls back to the real built-in hero by default', async () => {
    // The stub decodes the built-in data URL at the built-in sheet's size.
    const builtinSize = heroSheetSizeNeeded(BUILTIN_HERO_MANIFEST, 1);
    const RealImage = StubImage;
    vi.stubGlobal(
      'Image',
      class extends RealImage {
        override decode() {
          if (this.src.startsWith('data:')) sizes[this.src] = builtinSize;
          return super.decode();
        }
      },
    );
    const report = vi.fn();
    const result = await loadHeroOrBuiltin(
      async () => {
        throw new Error('Body library: no-such-body/body.json could not be loaded (404)');
      },
      { report },
    );
    expect(result.hero.manifest).toBe(BUILTIN_HERO_MANIFEST);
    expect(result.hero.scale).toBe(1);
    expect(result.hero.sheet).toMatchObject(builtinSize);
    expect(result.error?.message).toBe(
      'Body library: no-such-body/body.json could not be loaded (404)',
    );
    expect(report).toHaveBeenCalledOnce();
  });

  it('reports through reportError when no reporter is given', async () => {
    const reportError = vi.fn();
    vi.stubGlobal('reportError', reportError);
    await loadHeroOrBuiltin(
      async () => {
        throw new Error('broken');
      },
      { fallback: async () => fallbackHero },
    );
    expect(reportError).toHaveBeenCalledOnce();
    expect(reportError.mock.calls[0]![0].message).toBe(
      'broken (playing the built-in hero instead)',
    );
  });

  it('throws when the fallback cannot load either', async () => {
    await expect(
      loadHeroOrBuiltin(
        async () => {
          throw new Error('broken');
        },
        {
          fallback: () =>
            Promise.reject(new Error('Hero sheet (inline data URL) could not be loaded')),
          report: () => undefined,
        },
      ),
    ).rejects.toThrow('Hero sheet (inline data URL) could not be loaded');
  });

  it('refuses a built-in sheet that does not match its manifest', async () => {
    vi.stubGlobal(
      'Image',
      class extends StubImage {
        override decode() {
          sizes[this.src] = { width: 156, height: 142 };
          return super.decode();
        }
      },
    );
    await expect(loadBuiltinHero()).rejects.toThrow(
      'Hero sheet built-in is 156x142 but hero mannequin-01 at scale 1 needs at least 1248x994',
    );
  });
});
