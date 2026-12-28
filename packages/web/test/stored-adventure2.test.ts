// A stored adventure2 game's painted art: which files are asked for, and that a
// game whose art is missing or damaged is still played. Images are stubs (the
// test environment is node).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as archetypes from '@sparkade/archetypes';
import type { Adventure2ArtManifest } from '@sparkade/shared';
import { storedAdventure2, storedAdventure2Archetype } from '../src/stored-adventure2';

const { runtimeArchetypes } = archetypes;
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

vi.mock('@sparkade/archetypes', async (original) => ({ ...(await original<object>()) }));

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
    // And whatever is waited for is as good as there: it is drawn plainly too.
    const game = await storedAdventure2('g-test', (filename) => filename);
    expect([0, 1, 2].map(game.hasLevel)).toEqual([true, true, true]);
  });

  it('takes in what is painted while it is played, and only that', async () => {
    const part = (names: string[], grounds: boolean[][], coming: number[]) =>
      (about.body = JSON.stringify({
        ...ABOUT,
        figures: Object.fromEntries(names.map((name) => [name, sheet])),
        grounds,
        ...(coming.length ? { coming } : {}),
      }));
    const versions: Record<string, number> = {};
    const urlFor = (filename: string) => `${filename}?v=${versions[filename] ?? 1}`;
    const none = [false, false];
    const both = [true, true];
    part(['heroWalk', 'heroAct'], [both, none, none], [1, 2]);
    const game = await storedAdventure2('g-test', urlFor);
    const has = () => [0, 1, 2].map(game.hasLevel);
    expect(has()).toEqual([true, false, false]);

    // A better hero, foes, and one side of the second area.
    asked = [];
    versions['adventure2-hero-act.webp'] = 2;
    part(['heroWalk', 'heroAct', 'foe1'], [both, [true, false], none], [1, 2]);
    await game.reload(urlFor);
    expect(has()).toEqual([true, false, false]);
    expect([...asked].sort()).toEqual([
      'adventure2-foe-1.webp?v=1',
      'adventure2-ground-area-2-world-1.webp?v=1',
      'adventure2-hero-act.webp?v=2',
    ]);

    // One that did not arrive is tried again, and waited for till then.
    asked = [];
    part(['heroWalk', 'heroAct', 'foe1', 'foe2'], [both, both, none], [2]);
    broken = ['adventure2-ground-area-2-world-2.webp?v=1'];
    await expect(game.reload(urlFor)).rejects.toThrow('cannot be decoded');
    expect(has()).toEqual([true, false, false]);
    broken = [];
    asked = [];
    await game.reload(urlFor);
    expect(has()).toEqual([true, true, false]);
    expect(asked).toEqual(['adventure2-ground-area-2-world-2.webp?v=1']);
  });

  it('shares its pictures with the game, which sees by them what is new', async () => {
    type Pictures = Record<string, { image: { src: string } }>;
    let shared!: { figures: Pictures; props: Pictures; grounds: ({ src: string } | null)[][] };
    vi.spyOn(archetypes, 'adventure2Archetype').mockImplementation((art) => {
      shared = art as unknown as typeof shared;
      return runtimeArchetypes.adventure2;
    });
    const version = { 'adventure2-foe-1.webp': 1, 'adventure2-ground-area-1-world-2.webp': 1 };
    const urlFor = (name: string) => `${name}?v=${version[name as keyof typeof version] ?? 0}`;
    const game = await storedAdventure2('g-test', urlFor);
    const { figures, props, grounds } = shared;
    const { foe2 } = figures;
    const { stone } = props;
    const [first, second] = grounds;
    version['adventure2-foe-1.webp'] = 2;
    version['adventure2-ground-area-1-world-2.webp'] = 2;
    await game.reload(urlFor);
    expect(shared.figures).toBe(figures);
    expect(figures.foe1!.image.src).toBe('adventure2-foe-1.webp?v=2');
    expect(figures.foe2).toBe(foe2);
    expect(props.stone).toBe(stone);
    expect(grounds[0]).not.toBe(first);
    expect(grounds[0]!.map((image) => image?.src)).toEqual([
      'adventure2-ground-area-1-world-1.webp?v=0',
      'adventure2-ground-area-1-world-2.webp?v=2',
    ]);
    expect(grounds[1]).toBe(second);
  });
});
