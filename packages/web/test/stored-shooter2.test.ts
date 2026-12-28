// A stored shooter2 game's painted art: which files are asked for, and that a
// game whose art is missing or damaged is still played. Images are stubs (the
// test environment is node).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runtimeArchetypes } from '@sparkade/archetypes';
import type { Shooter2ArtManifest } from '@sparkade/shared';
import { storedShooter2, storedShooter2Archetype } from '../src/stored-shooter2';

const ABOUT: Shooter2ArtManifest = {
  version: 1,
  roll: { frameWidth: 96, frameHeight: 96 },
  cast: { frames: {}, glow: { enemy: '#ff5a3c', player: '#7fe9ff' } },
  boss: { w: 200, h: 120, core: { x: 100, y: 60 }, stages: 2 },
  grounds: {
    Level1: { width: 384, height: 2500, pieces: 3 },
    Boss: { width: 384, height: 1000, pieces: 1 },
  },
} as unknown as Shooter2ArtManifest;

let asked: string[] = [];
let broken = '';
let about: { status: number; body: string };

class StubImage {
  src = '';
  crossOrigin = '';
  naturalHeight = 1024;
  decode(): Promise<void> {
    // Stored on another host, as on the website, it can be shown but not read.
    if (this.crossOrigin !== 'anonymous')
      return Promise.reject(new Error('its pixels may not be read'));
    asked.push(this.src);
    return this.src === broken ? Promise.reject(new Error('cannot be decoded')) : Promise.resolve();
  }
}

beforeEach(() => {
  asked = [];
  broken = '';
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

const load = () => storedShooter2Archetype('g-test', (filename) => filename);

describe('a stored shooter2 game', () => {
  it('loads the ship, the fleet, the boss as it is wrecked and only the grounds it has', async () => {
    const archetype = await load();
    expect(archetype.id).toBe('shooter2');
    expect(archetype).not.toBe(runtimeArchetypes.shooter2);
    expect([...asked].sort()).toEqual(
      [
        'shooter2-roll.webp',
        'shooter2-cast.webp',
        'shooter2-boss-1.webp',
        'shooter2-boss-2.webp',
        'shooter2-ground-level-1-piece-1.webp',
        'shooter2-ground-level-1-piece-2.webp',
        'shooter2-ground-level-1-piece-3.webp',
        'shooter2-ground-boss-piece-1.webp',
      ].sort(),
    );
  });

  it('is played with a shooter’s own drawings when its art cannot be loaded', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    broken = 'shooter2-cast.webp';
    expect(await load()).toBe(runtimeArchetypes.shooter2);
    broken = '';
    about = { status: 404, body: '{}' };
    expect(await load()).toBe(runtimeArchetypes.shooter2);
    about = { status: 200, body: JSON.stringify({ ...ABOUT, version: 2 }) };
    expect(await load()).toBe(runtimeArchetypes.shooter2);
    expect(logged).toHaveBeenCalledTimes(3);
  });

  it('has level 1’s ground under a level whose own is still being painted, until it is there', async () => {
    const place = (more = {}) => ({ width: 384, height: 2500, pieces: 1, ...more });
    const part = (grounds: object, coming: string[], stages = 1) =>
      (about.body = JSON.stringify({
        ...ABOUT,
        boss: { ...ABOUT.boss, stages },
        grounds,
        coming,
      }));
    part({ Level1: place({ painted: 1200 }) }, ['Level1', 'Level2', 'Level3', 'Boss']);
    const names = (version: number) => (filename: string) => `${filename}?v=${version}`;
    const game = await storedShooter2('g-test', names(1));
    expect(game.archetype).not.toBe(runtimeArchetypes.shooter2);
    const has = () => [0, 1, 2, 3].map(game.hasLevel);
    expect(has()).toEqual([false, false, false, false]);

    // Level 2 could not be painted: it is as good as there.
    asked = [];
    part({ Level1: place(), Level3: place() }, ['Boss'], 2);
    await game.reload((filename) => names(filename.includes('level-1') ? 2 : 1)(filename));
    expect(has()).toEqual([true, true, true, false]);
    // Only what is new is loaded, by its new address.
    expect([...asked].sort()).toEqual([
      'shooter2-boss-2.webp?v=1',
      'shooter2-ground-level-1-piece-1.webp?v=2',
      'shooter2-ground-level-3-piece-1.webp?v=1',
    ]);

    // One that did not arrive is tried again.
    part({ Level1: place(), Level3: place(), Boss: place() }, [], 2);
    broken = 'shooter2-ground-boss-piece-1.webp?v=1';
    const latest = (filename: string) => names(filename.includes('level-1') ? 2 : 1)(filename);
    await expect(game.reload(latest)).rejects.toThrow('cannot be decoded');
    expect(has()[3]).toBe(false);
    broken = '';
    asked = [];
    await game.reload(latest);
    expect(has()).toEqual([true, true, true, true]);
    expect(asked).toEqual(['shooter2-ground-boss-piece-1.webp?v=1']);
  });
});
