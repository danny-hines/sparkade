// A stored hshooter2 game's painted art: which files are asked for, and that a
// game whose art is missing or damaged is still played. Images are stubs (the
// test environment is node).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runtimeArchetypes } from '@sparkade/archetypes';
import type { HShooter2ArtManifest } from '@sparkade/shared';
import { storedHShooter2, storedHShooter2Archetype } from '../src/stored-hshooter2';

const strip = (pieces: number) => ({ width: pieces * 512, height: 300, pieces });
const wall = (pieces: number) => ({ ...strip(pieces), rock: { cell: 2, columns: [] } });
const ABOUT = {
  version: 1,
  ship: { width: 480, height: 160 },
  cast: { frames: {}, glow: { enemy: '#ff5a3c', player: '#7fe9ff' } },
  boss: { w: 200, h: 120, core: { x: 40, y: 60 }, stages: 2 },
  walls: { Level1: wall(2), Level2: wall(1), Level3: wall(1), Boss: wall(1) },
  backdrops: { Level1: strip(2), Boss: strip(1) },
} as unknown as HShooter2ArtManifest;

let asked: string[] = [];
let broken: string[] = [];
let about: { status: number; body: string };

class StubImage {
  src = '';
  crossOrigin = '';
  naturalWidth = 1024;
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

const load = () => storedHShooter2Archetype('g-test', (filename) => filename);

describe('a stored hshooter2 game', () => {
  it('loads the ship, the fleet, the boss as it is wrecked, its caves and the views it has', async () => {
    const archetype = await load();
    expect(archetype.id).toBe('hshooter2');
    expect(archetype).not.toBe(runtimeArchetypes.hshooter2);
    expect([...asked].sort()).toEqual(
      [
        'hshooter2-ship.webp',
        'hshooter2-cast.webp',
        'hshooter2-boss-1.webp',
        'hshooter2-boss-2.webp',
        'hshooter2-walls-level-1-piece-1.webp',
        'hshooter2-walls-level-1-piece-2.webp',
        'hshooter2-walls-level-2-piece-1.webp',
        'hshooter2-walls-level-3-piece-1.webp',
        'hshooter2-walls-boss-piece-1.webp',
        'hshooter2-backdrop-level-1-piece-1.webp',
        'hshooter2-backdrop-level-1-piece-2.webp',
        'hshooter2-backdrop-boss-piece-1.webp',
      ].sort(),
    );
  });

  it('is painted all the same when only a far view is missing', async () => {
    broken = ['hshooter2-backdrop-level-1-piece-2.webp'];
    expect(await load()).not.toBe(runtimeArchetypes.hshooter2);
  });

  it('is played with an H-Shooter’s own drawings when its art cannot be loaded', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    broken = ['hshooter2-walls-level-2-piece-1.webp'];
    expect(await load()).toBe(runtimeArchetypes.hshooter2);
    broken = [];
    about = { status: 404, body: '{}' };
    expect(await load()).toBe(runtimeArchetypes.hshooter2);
    about = { status: 200, body: JSON.stringify({ ...ABOUT, version: 2 }) };
    expect(await load()).toBe(runtimeArchetypes.hshooter2);
    expect(logged).toHaveBeenCalledTimes(3);
  });

  it('has level 1’s cave for a level whose own is still being painted, until it is there', async () => {
    const part = (walls: object, backdrops: object, coming: string[]) =>
      (about.body = JSON.stringify({ ...ABOUT, walls, backdrops, coming }));
    const { Level1, Level2, Level3, Boss } = ABOUT.walls;
    const views = ABOUT.backdrops;
    part({ Level1, Boss }, views, ['Level2', 'Level3']);
    const game = await storedHShooter2('g-test', (filename) => filename);
    expect(game.archetype).not.toBe(runtimeArchetypes.hshooter2);
    const has = () => [0, 1, 2, 3].map(game.hasLevel);
    expect(has()).toEqual([true, false, false, true]);

    asked = [];
    part({ Level1, Boss, Level2 }, { ...views, Level2: strip(1) }, ['Level3']);
    await game.reload((filename) => filename);
    expect(has()).toEqual([true, true, false, true]);
    expect([...asked].sort()).toEqual([
      'hshooter2-backdrop-level-2-piece-1.webp',
      'hshooter2-walls-level-2-piece-1.webp',
    ]);
    asked = [];
    part({ Level1, Boss, Level2, Level3 }, { ...views, Level2: strip(1) }, []);
    await game.reload((filename) => filename);
    expect(has()).toEqual([true, true, true, true]);
    expect(asked).toEqual(['hshooter2-walls-level-3-piece-1.webp']);

    // Nothing stands in for the cave it opens in.
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    part({ Boss }, views, ['Level1']);
    expect(await load()).toBe(runtimeArchetypes.hshooter2);
    expect(logged).toHaveBeenCalledTimes(1);
  });
});
