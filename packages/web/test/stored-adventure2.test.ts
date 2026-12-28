// A stored adventure2 game's painted art: which files are asked for, and that a
// game whose art is missing or damaged is still played. Images are stubs (the
// test environment is node).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runtimeArchetypes } from '@sparkade/archetypes';
import type { Adventure2ArtManifest } from '@sparkade/shared';
import { storedAdventure2Archetype } from '../src/stored-adventure2';

const sheet = { columns: 6, rows: 3, cell: [45, 48], foot: [22, 37] };
const place = { x: 0, y: 0, w: 10, h: 10 };
const ABOUT = {
  version: 1,
  glow: ['#ffcc66', '#88ccff'],
  figures: { heroWalk: sheet, heroAct: sheet, foe1: sheet, foe2: sheet, guardian: sheet },
  props: { pool: place, stone: place, tool: place, shard: place },
  grounds: [
    [true, true],
    [true, false],
    [false, true],
  ],
} as unknown as Adventure2ArtManifest;

let asked: string[] = [];
let broken: string[] = [];
let about: { status: number; body: string };

class StubImage {
  src = '';
  crossOrigin = '';
  decode(): Promise<void> {
    // Stored on another host, as on the website, it can be shown but not read.
    if (this.crossOrigin !== 'anonymous')
      return Promise.reject(new Error('its pixels may not be read'));
    asked.push(this.src);
    return broken.includes(this.src)
      ? Promise.reject(new Error('cannot be decoded'))
      : Promise.resolve();
  }
}
beforeEach(() => {
  asked = [];
  broken = [];
  about = { status: 200, body: JSON.stringify(ABOUT) };
  vi.stubGlobal('Image', StubImage);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(about.body, { status: about.status })),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
const load = () => storedAdventure2Archetype('g-test', (filename) => filename);

describe('a stored adventure2 game', () => {
  it('loads its figures, its objects and the grounds it has', async () => {
    const archetype = await load();
    expect(archetype.id).toBe('adventure2');
    expect(archetype).not.toBe(runtimeArchetypes.adventure2);
    expect([...asked].sort()).toEqual(
      [
        'adventure2-hero-walk.webp',
        'adventure2-hero-act.webp',
        'adventure2-foe-1.webp',
        'adventure2-foe-2.webp',
        'adventure2-guardian.webp',
        'adventure2-props.webp',
        'adventure2-ground-area-1-world-1.webp',
        'adventure2-ground-area-1-world-2.webp',
        'adventure2-ground-area-2-world-1.webp',
        'adventure2-ground-area-3-world-2.webp',
      ].sort(),
    );
  });

  it('keeps the rest of its paintings when some cannot be loaded', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    broken = ['adventure2-ground-area-1-world-1.webp', 'adventure2-foe-2.webp'];
    expect(await load()).not.toBe(runtimeArchetypes.adventure2);
    expect(logged).toHaveBeenCalledTimes(2);
  });

  it('is played all the same, drawn plainly, without the list of its art', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    about = { status: 404, body: '{}' };
    expect(await load()).toBe(runtimeArchetypes.adventure2);
    about = { status: 200, body: JSON.stringify({ ...ABOUT, version: 2 }) };
    expect(await load()).toBe(runtimeArchetypes.adventure2);
    expect(logged).toHaveBeenCalledTimes(2);
  });
});
