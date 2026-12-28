// A stored fighter2 game's painted art: which files are asked for, and that a
// game whose fighters cannot be loaded says so instead of showing nobody.
// Images are stubs (the test environment is node).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FIGHTER2_PLACES, FIGHTER2_SLOTS } from '@sparkade/shared';
import { runtimeArchetypes } from '@sparkade/archetypes';
import { loadFightSounds } from '../src/fight-sounds/load';
import { storedFighter2Archetype } from '../src/stored-fighter2';

vi.mock('../src/fight-sounds/load', () => ({ loadFightSounds: vi.fn(async () => null) }));

const fighter = { frames: {}, moves: {}, face: { x: 1, y: 2, size: 96 }, mix: {} };
const arena = { width: 2048, height: 640, floorTop: 520, feet: 592 };
const ABOUT = {
  version: 1,
  fighters: Object.fromEntries(FIGHTER2_SLOTS.map((slot) => [slot, fighter])),
  arenas: Object.fromEntries(FIGHTER2_PLACES.map((place) => [place, arena])),
};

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

const load = () => storedFighter2Archetype('g-test', (filename) => filename);

describe('a stored fighter2 game', () => {
  it('loads its five fighters and the arena of every bout', async () => {
    const archetype = await load();
    expect(archetype.id).toBe('fighter2');
    expect(archetype.painted).toBe(true);
    expect([...asked].sort()).toEqual(
      [
        'fighter2-player.webp',
        'fighter2-opponent-1.webp',
        'fighter2-opponent-2.webp',
        'fighter2-opponent-3.webp',
        'fighter2-boss.webp',
        'fighter2-arena-level-1.webp',
        'fighter2-arena-level-2.webp',
        'fighter2-arena-level-3.webp',
        'fighter2-arena-boss.webp',
      ].sort(),
    );
  });

  it('asks for its fighters’ voices, and plays without any that has none', async () => {
    const voiced = {
      ...ABOUT,
      fighters: {
        ...ABOUT.fighters,
        player: { ...fighter, voice: 'womanLow' },
        boss: { ...fighter, voice: 'giant' },
      },
    };
    about = { status: 200, body: JSON.stringify(voiced) };
    await load();
    expect(loadFightSounds).toHaveBeenLastCalledWith(['womanLow', 'giant']);
    about = { status: 200, body: JSON.stringify(ABOUT) };
    expect((await load()).id).toBe('fighter2');
    expect(loadFightSounds).toHaveBeenLastCalledWith([]);
  });

  it('is not played without them', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    broken = ['fighter2-opponent-2.webp'];
    await expect(load()).rejects.toThrow(/painted fighters could not be loaded/);
    broken = [];
    about = { status: 404, body: '' };
    await expect(load()).rejects.toThrow(/painted fighters could not be loaded/);
    about = { status: 200, body: JSON.stringify({ ...ABOUT, version: 2 }) };
    await expect(load()).rejects.toThrow(/painted fighters could not be loaded/);
    expect(logged).toHaveBeenCalledTimes(3);
    expect(() => runtimeArchetypes.fighter2.create({} as never, {} as never)).toThrow(
      /could not be loaded/,
    );
  });
});
