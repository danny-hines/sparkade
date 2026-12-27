// How a generation's events run the gym.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Fighter2ArtManifest, GenerationFeedEvent } from '@sparkade/shared';
import { GymState, type PaintedFighter } from '@sparkade/archetypes';
import { createGymFeed, gymActions, type GymFiles } from '../src/gym/controller';
import { roomKind } from '../src/loading-room/feed';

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
const asset = (role: string, filename: string) =>
  event('asset', { role, filename, width: 100, height: 50 });
const design = () =>
  event('decision', {
    title: 'Dumpling Duel',
    palette: [],
    levelNames: ['Bout 1: Pippa Pan', 'Bout 2: Desmond Ash', 'Bout 3: Sable Swift', 'Boss: Manto'],
  });
const PLAYER = () => asset('fighter2Player', 'fighter2-player.webp');
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('what an event means for the gym', () => {
  it('is the room of a painted fighter, and of no other', () => {
    expect(roomKind([event('progress', { makes: 'fighter2' })])).toBe('gym');
    expect(roomKind([event('progress', { archetype: 'fighter' })])).toBeNull();
  });

  it('puts every sheet and arena in its slot', () => {
    expect(gymActions(PLAYER())).toEqual([
      { type: 'sheet', slot: 'player', filename: 'fighter2-player.webp' },
    ]);
    expect(gymActions(asset('fighter2Opponent2', 'o.webp'))).toEqual([
      { type: 'sheet', slot: 'opponent2', filename: 'o.webp' },
    ]);
    expect(gymActions(asset('fighter2ArenaLevel3', 'a.webp'))).toEqual([
      { type: 'arena', slot: 'bout3', filename: 'a.webp' },
    ]);
    expect(gymActions(asset('fighter2ArenaBoss', 'b.webp'))).toEqual([
      { type: 'arena', slot: 'boss', filename: 'b.webp' },
    ]);
    expect(gymActions(asset('fighter2Art', 'art.json'))).toEqual([
      { type: 'list', filename: 'art.json' },
    ]);
  });

  it('reads the rivals off the design, however its bouts are written', () => {
    const names = (levelNames: unknown) => {
      const action = gymActions(event('decision', { title: 'T', levelNames })).find(
        ({ type }) => type === 'names',
      );
      return action?.type === 'names' ? action.names : null;
    };
    expect(gymActions(design())).toContainEqual({
      type: 'names',
      names: { bout1: 'Pippa Pan', bout2: 'Desmond Ash', bout3: 'Sable Swift', boss: 'Manto' },
    });
    expect(names(['Pippa', 'Round Two: Ash: the Grey', '', 7, 'Final: Manto'])).toEqual({
      bout1: 'Pippa',
      bout2: 'Ash: the Grey',
      boss: 'Manto',
    });
    expect(names(undefined)).toEqual({});
  });

  it('makes one piece of news of all the music, and none of the plan', () => {
    const track = (role: string) => gymActions(asset(role, `${role}.wav`));
    expect(track('fighter2MusicLevel1')).toEqual(track('fighter2MusicBoss'));
    expect(track('fighter2MusicBoss')).toMatchObject([{ type: 'news', filename: null }]);
  });
});

describe('the gym while a game is made', () => {
  const picture = {} as CanvasImageSource;
  const fighter = {} as PaintedFighter;
  afterEach(() => void vi.restoreAllMocks());

  function gym(files: Partial<GymFiles> = {}) {
    const state = new GymState();
    const showFighter = vi.fn();
    const showArena = vi.fn();
    const all = {
      sheet: vi.fn<GymFiles['sheet']>(async (_url, whole) => ({
        fighter: whole ? fighter : null,
        face: picture,
      })),
      arena: vi.fn<GymFiles['arena']>(async (_url, first) => ({
        card: picture,
        gate: first ? picture : null,
      })),
      list: vi.fn<GymFiles['list']>(
        async () => ({ version: 1, fighters: { player: {}, opponent1: {} } }) as never,
      ),
      picture: vi.fn<GymFiles['picture']>(async () => ({ picture, width: 4, height: 3 }) as never),
      ...files,
    };
    const feed = createGymFeed({
      room: { state, showFighter, showArena },
      assetUrl: (name) => `/${name}`,
      files: all,
      retryMs: 1,
    });
    const step = (seconds: number) => {
      const labels = new Set<string>();
      for (let n = 0; n < seconds * 20; n++) {
        state.step(0.05, { standing: true, entering: false, pressed: false });
        if (state.line) labels.add(state.line);
      }
      return [...labels];
    };
    return { state, showFighter, showArena, files: all, feed, step };
  }

  it('gives the player their fighter twice: the first version, then the finished one', async () => {
    const { feed, showFighter, files } = gym();
    const first = PLAYER();
    feed.accept([first]);
    await settle();
    feed.accept([first, PLAYER()]);
    await settle();
    expect(showFighter).toHaveBeenCalledTimes(2);
    expect(files.sheet).toHaveBeenCalledWith('/fighter2-player.webp', true, null);
  });

  it('never goes back to the first version when that one loads slower', async () => {
    const waiting: (() => void)[] = [];
    const made = [{ n: 1 }, { n: 2 }] as unknown as PaintedFighter[];
    const { feed, showFighter } = gym({
      sheet: () =>
        new Promise((resolve) => {
          const mine = made[waiting.length]!;
          waiting.push(() => resolve({ fighter: mine, face: picture }));
        }),
    });
    feed.accept([PLAYER(), PLAYER()]);
    waiting[1]!();
    await settle();
    waiting[0]!();
    await settle();
    expect(showFighter.mock.calls).toEqual([[made[1]]]);
  });

  it('fills the card with rivals and arenas, and the gate with the first one', async () => {
    const { feed, state, showFighter, showArena, step } = gym();
    feed.accept([design()]);
    expect(state.title).toBe('Dumpling Duel');
    expect(state.card.bout2.name).toBe('Desmond Ash');
    feed.accept([
      asset('fighter2ArenaLevel1', 'a1.webp'),
      asset('fighter2ArenaBoss', 'ab.webp'),
      asset('fighter2Opponent1', 'o1.webp'),
      asset('fighter2Boss', 'b.webp'),
    ]);
    await settle();
    expect(showArena).toHaveBeenCalledTimes(1);
    expect(showFighter).not.toHaveBeenCalled();
    expect(state.card.bout1).toMatchObject({ arena: picture, face: picture });
    expect(state.card.boss).toMatchObject({ arena: picture, face: picture });
    expect(step(14)).toEqual(
      expect.arrayContaining([
        'Arena 1 is painted',
        'The last arena is painted',
        'Pippa Pan is here!',
        'Manto is here!',
      ]),
    );
  });

  it('waits for the list of all where a sheet has none of its own', async () => {
    const { feed, showFighter, files } = gym({
      sheet: vi.fn<GymFiles['sheet']>(async (_url, _whole, list) =>
        list ? { fighter, face: picture } : { fighter: null, face: null },
      ),
    });
    feed.accept([PLAYER()]);
    await settle();
    expect(showFighter).not.toHaveBeenCalled();
    feed.accept([asset('fighter2Art', 'art.json')]);
    await settle();
    await settle();
    expect(showFighter).toHaveBeenCalledTimes(1);
    const list = (await files.list('')) as Fighter2ArtManifest;
    expect(files.sheet).toHaveBeenLastCalledWith(
      '/fighter2-player.webp',
      true,
      list.fighters.player,
    );
  });

  it('tries a file again that did not load, and once more when the game is here', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    let works = false;
    const { feed, state, showFighter } = gym({
      sheet: async () => {
        if (!works) throw new Error('HTTP 404');
        return { fighter, face: picture };
      },
    });
    feed.accept([PLAYER()]);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(showFighter).not.toHaveBeenCalled();
    works = true;
    feed.gameReady();
    await settle();
    expect(state.ready).toBe(true);
    expect(showFighter).toHaveBeenCalledTimes(1);
  });

  it('announces nothing that was made before the player came in, but has it', async () => {
    const { feed, state, showFighter, step } = gym();
    feed.accept(
      [design(), PLAYER(), asset('fighter2Opponent1', 'o1.webp'), asset('keyArt', 'key-art.png')],
      { past: true },
    );
    await settle();
    expect(showFighter).toHaveBeenCalledTimes(1);
    expect(state.card.bout1.face).toBe(picture);
    expect(step(8).filter((line) => /is here|cover/i.test(line))).toEqual([]);
  });

  it('keeps the time by the build’s own events, and does nothing once it is left', async () => {
    const { feed, state, showFighter } = gym();
    const at = (seconds: number, attempt = 1) =>
      event('progress', {}, { attempt, at: new Date(seconds * 1000).toISOString() });
    feed.accept([at(100), at(142)]);
    expect(state.buildS).toBe(42);
    feed.dispose();
    feed.accept([PLAYER(), at(500)]);
    feed.gameReady();
    await settle();
    expect(state.buildS).toBe(42);
    expect(state.ready).toBe(false);
    expect(showFighter).not.toHaveBeenCalled();
  });
});
