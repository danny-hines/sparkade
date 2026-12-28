// A stored platformer2 game's hero: each damaged or missing asset is reported
// with its file name and its real cause (a missing sheet is "not found", not
// "cannot be decoded"). Images are stubs (the test environment is node).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BUILTIN_PLAIN_HERO } from '@sparkade/archetypes';
import type { Platformer2Spec } from '@sparkade/shared';
import { loadStoredPlatformer2Hero } from '../src/platformer2-hero';

// The built-in mannequin's manifest: a manifest the parser accepts.
const MANIFEST = BUILTIN_PLAIN_HERO.manifest;
const SPEC = {} as Platformer2Spec;

/** What the server answers per asset file name (status, body). */
let served: Record<string, { status: number; body?: string }> = {};
const fetched: string[] = [];

class StubImage {
  src = '';
  crossOrigin = '';
  width = 100_000;
  height = 100_000;
  /** The real browser message for both a 404 and a damaged file. */
  decode(): Promise<void> {
    // Stored on another host, as on the website, it can be shown but not read.
    if (this.crossOrigin !== 'anonymous')
      return Promise.reject(new Error('its pixels may not be read'));
    const file = this.src.split('/').pop() ?? '';
    return served[file]?.body === 'png'
      ? Promise.resolve()
      : Promise.reject(new Error('The source image cannot be decoded.'));
  }
}

beforeEach(() => {
  served = { 'platformer2-hero.json': { status: 200, body: JSON.stringify(MANIFEST) } };
  fetched.length = 0;
  vi.stubGlobal('Image', StubImage);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const file = String(input).split('/').pop() ?? '';
      fetched.push(file);
      const entry = served[file] ?? { status: 404, body: '{"error":"unknown asset"}' };
      return new Response(entry.body ?? '', { status: entry.status });
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

const load = () => loadStoredPlatformer2Hero('g-test', SPEC);

describe('loadStoredPlatformer2Hero names the asset and the real cause', () => {
  it('a missing sheet is reported as not found (HTTP 404), not as undecodable', async () => {
    await expect(load()).rejects.toThrow(
      /^Hero sheet platformer2-hero-sheet-[12]x\.png was not found \(HTTP 404: unknown asset\)$/,
    );
  });

  it('a sheet served with another error status reports that status', async () => {
    served['platformer2-hero-sheet-1x.png'] = { status: 500 };
    served['platformer2-hero-sheet-2x.png'] = { status: 500 };
    await expect(load()).rejects.toThrow(
      /^Hero sheet platformer2-hero-sheet-[12]x\.png could not be loaded \(HTTP 500\)$/,
    );
  });

  it('a sheet that is served but damaged is reported as undecodable', async () => {
    served['platformer2-hero-sheet-1x.png'] = { status: 200, body: 'truncated' };
    served['platformer2-hero-sheet-2x.png'] = { status: 200, body: 'truncated' };
    await expect(load()).rejects.toThrow(
      /^Hero sheet platformer2-hero-sheet-[12]x\.png is served but cannot be decoded: The source image cannot be decoded\.$/,
    );
  });

  it('a good sheet loads with one request for it (no status check on success)', async () => {
    served['platformer2-hero-sheet-1x.png'] = { status: 200, body: 'png' };
    served['platformer2-hero-sheet-2x.png'] = { status: 200, body: 'png' };
    const hero = await load();
    expect(hero.manifest.id).toBe(MANIFEST.id);
    expect(fetched).toEqual(['platformer2-hero.json']);
  });

  it('a missing manifest is reported as not found (HTTP 404)', async () => {
    delete served['platformer2-hero.json'];
    await expect(load()).rejects.toThrow(
      /^Hero manifest platformer2-hero\.json was not found \(HTTP 404: unknown asset\)$/,
    );
  });

  it('an invalid manifest is reported with the file and what the parser rejected', async () => {
    served['platformer2-hero.json'] = { status: 200, body: '{"version":1,"id":"x"}' };
    await expect(load()).rejects.toThrow(
      /^Hero manifest platformer2-hero\.json is invalid: frame is missing$/,
    );
  });

  it('a manifest that is not JSON is reported as such', async () => {
    served['platformer2-hero.json'] = { status: 200, body: '{"version":' };
    await expect(load()).rejects.toThrow(
      /^Hero manifest platformer2-hero\.json is not valid JSON$/,
    );
  });
});
