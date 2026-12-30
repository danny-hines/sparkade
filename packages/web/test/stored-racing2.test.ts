// A stored racing2 game's painted art: which files are asked for, for each way
// of moving, and what happens when they cannot be loaded. Images are stubs (the
// test environment is node).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runtimeArchetypes } from '@sparkade/archetypes';
import { RACING2_MUSIC_ROLES, type Racing2ArtManifest } from '@sparkade/shared';
import { loadRecordedMusic } from '../src/recorded-music';
import { storedRacing2, storedRacing2Archetype } from '../src/stored-racing2';

const race = (seed: number) => ({ seed, sky: { haze: [0.6, 0.6, 0.7], horizon: 0.5, tall: 1 } });
const about = (ride: string, place: string) =>
  ({
    version: 1,
    ride,
    place,
    races: { level1: race(1), level2: race(2), level3: race(3) },
    sheet: { racers: [] },
    wide: 0.498,
    colors: ['#f28c28', '#2f6bdf', '#2f7a4a', '#e8e2d0', '#d8308f'],
  }) as unknown as Racing2ArtManifest;

let asked: string[] = [];
let broken: string[] = [];
let answer: { status: number; body: string };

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
  answer = { status: 200, body: JSON.stringify(about('kart', 'land')) };
  vi.stubGlobal('Image', StubImage);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(answer.body, { status: answer.status })),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const load = () => storedRacing2Archetype('g-test', (filename) => filename);
const ALWAYS = ['ground', 'rock', 'inner', 'props', 'racers', 'bits', 'pad'];
const SKIES = ['sky-level-1', 'sky-level-2', 'sky-level-3'];

describe('a stored racing2 game', () => {
  it.each([
    ['kart', 'land', ['road']],
    ['runner', 'space', ['road']],
    ['hover', 'city', ['road', 'water']],
    ['jetski', 'clouds', ['water']],
    ['jetski', 'city', ['water']],
    // Made with a picture of its wheels, it loads that too.
    ['moto', 'city', ['road', 'water', 'wheels']],
    // On the back of an animal; one that swims with how deep it lies.
    ['mount', 'land', ['road']],
    ['swimmer', 'city', ['water', 'depths']],
  ])('%s in %s loads what it is raced on, and the rest', async (ride, place, track) => {
    answer.body = JSON.stringify({
      ...about(ride, place),
      ...(track.includes('wheels') ? { wheels: true } : {}),
      ...(track.includes('depths') ? { depths: true } : {}),
    });
    const archetype = await load();
    expect(archetype.id).toBe('racing2');
    expect(archetype).not.toBe(runtimeArchetypes.racing2);
    expect([...asked].sort()).toEqual(
      [...ALWAYS, ...SKIES, ...track].map((name) => `racing2-${name}.webp`).sort(),
    );
  });

  describe('with a city, things and a liquid of its own', () => {
    const things = { size: [2048, 1024], list: [] };
    const city = { rise: 'high' };
    const own = (ride: string, place: string, more: object) =>
      JSON.stringify({ ...about(ride, place), ...more });

    it.each([
      ['a street', 'kart', 'city', ['road', 'water', 'things']],
      ['a city in the air', 'plane', 'clouds', ['road', 'things', 'towers']],
    ])('%s loads what its list names', async (_, ride, place, track) => {
      answer.body = own(ride, place, { things, city });
      expect(await load()).not.toBe(runtimeArchetypes.racing2);
      expect([...asked].sort()).toEqual(
        [...ALWAYS, ...SKIES, ...track].map((name) => `racing2-${name}.webp`).sort(),
      );
    });

    it('is played with the plainer pictures where these were never taken in', async () => {
      const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
      answer.body = own('plane', 'clouds', { things, city });
      broken = ['racing2-things.webp', 'racing2-towers.webp'];
      expect(await load()).not.toBe(runtimeArchetypes.racing2);
      expect(warned).toHaveBeenCalledTimes(2);
    });
  });

  it('is the type with no art of its own when its art cannot be loaded', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    broken = ['racing2-racers.webp'];
    expect(await load()).toBe(runtimeArchetypes.racing2);
    broken = [];
    answer = { status: 404, body: '{}' };
    expect(await load()).toBe(runtimeArchetypes.racing2);
    answer = { status: 200, body: JSON.stringify({ ...about('kart', 'land'), version: 2 }) };
    expect(await load()).toBe(runtimeArchetypes.racing2);
    expect(logged).toHaveBeenCalledTimes(3);
  });

  it('has race 1’s sky over a race whose own is still being painted, until it is there', async () => {
    const whole = about('kart', 'land');
    const { level1, level2, level3 } = whole.races;
    const part = (...races: object[]) => {
      const [second, third] = races;
      answer.body = JSON.stringify({ ...whole, races: { level1, level2: second, level3: third } });
    };
    part({ seed: 2 }, { seed: 3 });
    const game = await storedRacing2('g-test', (filename) => filename);
    expect(game.archetype).not.toBe(runtimeArchetypes.racing2);
    expect(asked.filter((name) => name.includes('sky'))).toEqual(['racing2-sky-level-1.webp']);
    const has = () => [0, 1, 2].map(game.hasRace);
    expect(has()).toEqual([true, false, false]);

    asked = [];
    part(level2, { seed: 3 });
    await game.reload((filename) => `${filename}?v=2`);
    expect(has()).toEqual([true, true, false]);
    // Only what is new is loaded, by its new address.
    expect(asked).toEqual(['racing2-sky-level-2.webp?v=2']);

    // One that did not arrive is tried again.
    part(level2, level3);
    broken = ['racing2-sky-level-3.webp'];
    await expect(game.reload((filename) => filename)).rejects.toThrow('cannot be decoded');
    expect(has()).toEqual([true, true, false]);
    broken = [];
    await game.reload((filename) => filename);
    expect(has()).toEqual([true, true, true]);
    asked = [];
    await game.reload((filename) => filename);
    expect(asked).toEqual([]);
  });

  it('plays the recorded music it has', async () => {
    const { level1, boss } = RACING2_MUSIC_ROLES;
    const made = await loadRecordedMusic(
      'g-test',
      { [level1]: true, [boss]: true } as never,
      (f) => f,
    );
    expect(Object.keys(made).sort()).toEqual(['boss', 'level1']);
    // Of a game that is being played already, only what is new.
    const later = await loadRecordedMusic(
      'g-test',
      { [level1]: true, [boss]: true } as never,
      (f) => f,
      new Set(['level1']),
    );
    expect(Object.keys(later)).toEqual(['boss']);
  });
});
