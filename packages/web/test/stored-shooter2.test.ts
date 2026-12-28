// A stored shooter2 game's painted art: which files are asked for, and that a
// game whose art is missing or damaged is still played. Images are stubs (the
// test environment is node).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runtimeArchetypes } from '@sparkade/archetypes';
import type { Shooter2ArtManifest } from '@sparkade/shared';
import { storedShooter2Archetype } from '../src/stored-shooter2';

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
});
