// How a generation's events run the test track.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  GENERATED_GAME_ASSET_FILES,
  type GeneratedGameAssetRole,
  type GenerationFeedEvent,
  type Racing2ArtManifest,
  type Racing2Plan,
} from '@sparkade/shared';
import { STOPS, TrackState } from '@sparkade/archetypes';
import { createTrackFeed, type TrackFiles } from '../src/test-track/controller';

let ids = 0;
const event = (
  kind: GenerationFeedEvent['kind'],
  payload: Record<string, unknown> = {},
  patch: Partial<GenerationFeedEvent> = {},
): GenerationFeedEvent => ({
  id: ++ids,
  jobId: 'j',
  gameId: 'g',
  attempt: 1,
  kind,
  message: '',
  payload,
  at: new Date(0).toISOString(),
  ...patch,
});
const stored = (...roles: GeneratedGameAssetRole[]) =>
  roles.map((role) => event('asset', { role, filename: GENERATED_GAME_ASSET_FILES[role] }));

const plan = (patch: Partial<Racing2Plan> = {}): Racing2Plan => ({
  ride: 'kart',
  place: 'land',
  seeds: { level1: 1, level2: 2, level3: 3 },
  colors: ['#ffffff', '#ff0000', '#00ff00', '#0000ff', '#ffff00'],
  standIns: { inner: 'rock' },
  recorded: true,
  ...patch,
});
const sky = { haze: [0.5, 0.5, 0.5], horizon: 0.6, tall: 0.25 };
const manifest = {
  version: 1,
  ride: 'kart',
  place: 'land',
  wide: 0.5,
  wheels: true,
  colors: plan().colors,
  races: { level1: { seed: 1, sky }, level2: { seed: 2, sky }, level3: { seed: 3, sky } },
  sheet: {
    size: [2048, 2048],
    racers: [
      { blocks: [{ turns: [0], hangs: [0], frames: 1, cell: [100, 80], from: [0, 0], cuts: [] }] },
    ],
  },
} as unknown as Racing2ArtManifest;

const known = (patch?: Partial<Racing2Plan>) => event('progress', { racing2: plan(patch) });
const lit = () => event('progress', { racing2Sky: sky });
const LAND = ['racing2Rock', 'racing2Props', 'racing2Ground', 'racing2SkyLevel1'] as const;

function rig(options: { fails?: (url: string) => boolean; about?: unknown } = {}) {
  const state = new TrackState();
  /** What was handed to the room, in order. */
  const done: string[] = [];
  const loads: string[] = [];
  let open = 0;
  const bitmap = () => {
    open++;
    return { width: 1024, height: 512, close: () => void open-- } as unknown as ImageBitmap;
  };
  const files: TrackFiles = {
    async picture(url) {
      loads.push(url);
      if (options.fails?.(url)) throw new Error('HTTP 404');
      return { blob: null as never, bitmap: bitmap() };
    },
    bytes: async (url) => {
      loads.push(url);
      return new ArrayBuffer(4);
    },
    json: async (url) => {
      loads.push(url);
      return options.about ?? manifest;
    },
    cut: async () => ({ width: 92, height: 48 }) as ImageBitmap,
  };
  const kept = new Set<string>();
  const looks = {
    map: null as unknown,
    title: '',
    accent: '',
    colors: [] as readonly string[],
    keep: (name: string) => void kept.add(name),
    has: (name: string) => kept.has(name),
    renew: vi.fn(),
  };
  const boards = vi.fn();
  const maker = {
    land: vi.fn(async ({ what }: { what: string }) => what as never),
    map: vi.fn(async () => [[0, 0]] as never),
    dispose: vi.fn(),
  };
  const feed = createTrackFeed({
    room: {
      state,
      looks: looks as never,
      layTrack: (ask, laid) => void done.push(`track ${ask.ride} ${ask.place} ${String(laid)}`),
      layLand: (_ask, land) =>
        void done.push(`land ${String(land.laid)}${land.water ? ' and water' : ''}`),
      dress: ({ wheels, depths, beasts }) =>
        void done.push(
          `racers${wheels ? ' with wheels' : ''}${depths ? ' in the water' : ''}${beasts ? ` on ${beasts.join()}` : ''}`,
        ),
      then: (then) => then(),
      board: boards,
      record: () => void done.push('music'),
      sheetScale: 1,
    },
    maker,
    files,
    assetUrl: (name) => `/files/${name}`,
    retryMs: 100,
  });
  const settle = () => vi.advanceTimersByTimeAsync(0);
  return { state, feed, done, loads, looks, kept, boards, maker, settle, open: () => open };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('running the test track from events', () => {
  it('lays the track as soon as it is painted, then the land, then the racers', async () => {
    const r = rig();
    r.feed.accept([known(), ...stored('racing2Road')]);
    await r.settle();
    expect(r.done).toEqual(['track kart land track']);
    r.feed.accept([...stored(...LAND)]);
    await r.settle();
    // Its light is not known yet.
    expect(r.done).toHaveLength(1);
    r.feed.accept([lit()]);
    await r.settle();
    expect(r.done).toEqual(['track kart land track', 'land around']);
    r.feed.accept(stored('racing2Art'));
    await r.settle();
    expect(r.done.slice(2)).toEqual(['racers with wheels']);
    // Nothing decoded is left lying about.
    expect(r.open()).toBe(0);
  });

  it('hands over the depths and the animals of racers that swim', async () => {
    const beasts = ['dolphin', 'shark', 'whale', 'turtle', 'serpent'];
    const { wheels: _wheels, ...rest } = manifest;
    const swims = { ...rest, ride: 'swimmer', depths: true, beasts } as Racing2ArtManifest;
    const r = rig({ about: swims });
    r.feed.accept([known({ ride: 'swimmer' }), lit(), ...stored('racing2Water', ...LAND)]);
    await r.settle();
    expect(r.done).toEqual(['track swimmer land track', 'land around']);
    r.feed.accept(stored('racing2Art'));
    await r.settle();
    expect(r.done.slice(2)).toEqual([`racers in the water on ${beasts.join()}`]);
  });

  it('knows which picture stands in for one its place has none of', async () => {
    const r = rig();
    r.feed.accept([known({ standIns: {} }), lit(), ...stored('racing2Road', ...LAND)]);
    await r.settle();
    expect(r.done).toEqual(['track kart land track']);
    r.feed.accept(stored('racing2Inner'));
    await r.settle();
    expect(r.done).toHaveLength(2);
    expect(r.loads).toContain('/files/racing2-inner.webp');
  });

  it('races on water where that is the track, and waits for it beside a street', async () => {
    const wet = rig();
    wet.feed.accept([known({ ride: 'jetski' }), ...stored('racing2Water')]);
    await wet.settle();
    expect(wet.done).toEqual(['track jetski land track']);
    expect(wet.loads).toContain('/files/racing2-water.webp');

    const city = rig();
    const pieces = stored('racing2Road', 'racing2Inner', ...LAND);
    city.feed.accept([known({ place: 'city', standIns: {} }), lit(), ...pieces]);
    await city.settle();
    expect(city.done).toHaveLength(1);
    city.feed.accept(stored('racing2Water'));
    await city.settle();
    expect(city.done[1]).toBe('land around and water');
  });

  it('builds the game its own city, and waits for the towers of one in the air', async () => {
    const city = { rise: 'high' } as unknown as NonNullable<Racing2Plan['city']>;
    const liquid = { foam: [1, 0.6, 0.2], glow: 1, thick: 0.85 } as const;
    const r = rig();
    const air = { place: 'clouds', city, liquid } as const;
    r.feed.accept([known(air), lit(), ...stored('racing2Road', ...LAND)]);
    await r.settle();
    expect(r.done).toHaveLength(1);
    r.feed.accept(stored('racing2Towers'));
    await r.settle();
    expect(r.done).toHaveLength(2);
    expect(r.loads).toContain('/files/racing2-towers.webp');
    expect(r.maker.land).toHaveBeenLastCalledWith(
      expect.objectContaining({ what: 'around', city, liquid }),
    );
  });

  it('does not call lava water', async () => {
    const liquid = { foam: [1, 0.6, 0.2], glow: 1, thick: 0.85 } as const;
    for (const [about, label] of [
      [{ liquid }, 'The river'],
      [{}, 'The water'],
    ] as const) {
      const r = rig();
      r.feed.accept([known(about), ...stored('racing2Water')]);
      await r.settle();
      expect(r.state.news.map(({ label }) => label)).toContain(label);
    }
  });

  it('lays a plain city in the air when its towers could not be painted', async () => {
    const city = { rise: 'high' } as unknown as NonNullable<Racing2Plan['city']>;
    const r = rig({ about: { ...manifest, place: 'clouds' } });
    r.feed.accept([known({ place: 'clouds', city }), lit(), ...stored('racing2Road', ...LAND)]);
    await r.settle();
    r.feed.accept(stored('racing2Art'));
    await r.settle();
    expect(r.done).toContain('land around');
    expect(r.loads).not.toContain('/files/racing2-towers.webp');
    expect(r.maker.land).toHaveBeenLastCalledWith(expect.not.objectContaining({ city }));
  });

  it('needs none of the early notes: the art description says it all', async () => {
    const r = rig();
    r.feed.accept(stored('racing2Road', ...LAND, 'racing2Racers', 'racing2Art'));
    await r.settle();
    // In which order they are shown is the room's to say.
    expect([...r.done].sort()).toEqual([
      'land around',
      'racers with wheels',
      'track kart land track',
    ]);
    expect(r.state.has('racers')).toBe(true);
  });

  it('tries again what could not be loaded, and once more when the game is there', async () => {
    let broken = true;
    const r = rig({ fails: (url) => broken && url.endsWith('road.webp') });
    r.feed.accept([known(), ...stored('racing2Road')]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(r.done).toEqual([]);
    const tries = r.loads.length;
    await vi.advanceTimersByTimeAsync(5000);
    expect(r.loads).toHaveLength(tries);
    broken = false;
    r.feed.gameReady();
    await r.settle();
    expect(r.done).toEqual(['track kart land track']);
  });

  it('opens the doors to race 1 while the rest is made, and lights up the rest later', async () => {
    const r = rig();
    r.feed.accept([known(), lit(), ...stored('racing2Road')]);
    await r.settle();
    r.feed.gameReady({ finishing: true });
    expect(r.state.isPlayable).toBe(true);
    expect(r.state.has('story')).toBe(false);
    r.feed.gameReady({ finishing: false });
    for (const stop of STOPS) expect(r.state.has(stop), stop).toBe(true);
  });

  it('lets the player in whatever could not be shown', async () => {
    const r = rig({ fails: () => true, about: { version: 9 } });
    r.feed.accept([known(), lit(), ...stored('racing2Road', ...LAND, 'racing2Art')]);
    await vi.advanceTimersByTimeAsync(1000);
    r.feed.gameReady();
    for (let k = 0; k < 60 * 15; k++) r.state.step(1 / 60);
    expect(r.done).toEqual([]);
    expect(r.state.doorAt).not.toBeNull();
  });

  it('ignores an event it has had, and everything once it is closed', async () => {
    const r = rig();
    const events = [known(), ...stored('racing2Road')];
    r.feed.accept(events);
    r.feed.accept(events);
    await r.settle();
    expect(r.done).toHaveLength(1);
    r.feed.dispose();
    r.feed.accept(stored('racing2MusicLevel1'));
    await r.settle();
    expect(r.done).toHaveLength(1);
    expect(r.maker.dispose).toHaveBeenCalled();
  });

  it('plays the music of race 1 once it is recorded', async () => {
    const r = rig();
    r.feed.accept([known(), event('progress', { bpm: 140 })]);
    await r.settle();
    // Composed is not recorded yet.
    expect(r.state.has('music')).toBe(false);
    r.feed.accept(stored('racing2MusicLevel1', 'racing2MusicLevel2'));
    await r.settle();
    expect(r.done).toEqual(['music']);
    expect(r.state.has('music')).toBe(true);
  });
});

describe('what the display says', () => {
  const decision = () =>
    event('decision', {
      title: 'Honeycomb Grand Prix',
      levelNames: ['Petal Sweep', 'Clover Loop', 'Ratchet Crown'],
    });

  it('lights a billboard for each piece, with a line of news', async () => {
    const r = rig();
    r.feed.accept([decision()]);
    expect(r.state.title).toBe('Honeycomb Grand Prix');
    r.feed.accept([event('progress', { rivals: ['A', 'B', 'C', 'D'] })]);
    r.feed.accept([event('progress', { unitsDone: 1, unitsTotal: 3 })]);
    r.feed.accept([known(), lit(), ...stored('racing2Road', ...LAND, 'storyIntro')]);
    await r.settle();
    const stops = r.state.made.map(({ stop }) => stop);
    expect(new Set(stops)).toEqual(
      new Set(['name', 'rivals', 'courses', 'track', 'world', 'story']),
    );
    expect(r.state.news.map(({ label }) => label)).toContain('The track');
    // The first race's course is drawn from its seed, before it is raced.
    expect(r.maker.map).toHaveBeenCalledWith({ ride: 'kart', place: 'land', level: 0, seed: 1 });
    expect(r.boards).toHaveBeenCalled();
  });

  it('makes no news of what was there before the player came', async () => {
    const r = rig();
    r.feed.accept([decision(), known(), ...stored('racing2Road')], { past: true });
    expect(r.state.news).toEqual([]);
    expect(r.state.has('name')).toBe(true);
  });

  it('counts the time since this try began', () => {
    const r = rig();
    const at = (s: number, attempt: number) =>
      event('progress', {}, { at: new Date(s * 1000).toISOString(), attempt });
    r.feed.accept([at(0, 1), at(50, 1)]);
    expect(r.state.buildS).toBe(50);
    const again = rig();
    again.feed.accept([at(1000, 2), at(1012, 2)]);
    expect(again.state.buildS).toBe(12);
  });

  it('says what is left to do, by what is there', async () => {
    const r = rig();
    r.feed.accept([decision()]);
    expect(r.state.doing).toBe('Planning 3 races');
    r.feed.accept([event('progress', { rivals: ['A', 'B', 'C', 'D'] })]);
    expect(r.state.doing).toBe('Writing the music');
    r.feed.accept([event('progress', { bpm: 120 }), known()]);
    expect(r.state.doing).toBe('Painting the track');
    const all = stored(
      ...(['racing2Road', 'racing2SkyLevel2', 'racing2SkyLevel3', 'racing2MusicBoss'] as const),
      ...LAND,
      ...(['storyIntro', 'storyBoss', 'storyVictory', 'storyDefeat', 'racing2Art'] as const),
    );
    r.feed.accept(all);
    await r.settle();
    expect(r.state.doing).toBe('Last checks');
  });
});
