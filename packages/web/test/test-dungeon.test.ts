// How a generation's events run the test dungeon.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Adventure2ArtManifest, GenerationFeedEvent } from '@sparkade/shared';
import { DungeonState, testDungeonKey, type PaintedRooms } from '@sparkade/archetypes';
import { roomKind } from '../src/loading-room/feed';
import {
  createDungeonFeed,
  dungeonActions,
  dungeonIdea,
  portraitBox,
  type DungeonFiles,
} from '../src/test-dungeon/controller';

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
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('what an event means for the test dungeon', () => {
  it('is the room of a painted adventure, and of no other', () => {
    expect(roomKind([event('progress', { makes: 'adventure2' })])).toBe('test-dungeon');
    expect(roomKind([event('progress', { archetype: 'adventure' })])).toBeNull();
  });

  it('is told by the first event which kind of adventure is made', () => {
    expect(dungeonIdea([event('progress', { idea: 'worlds' }), event('progress')])).toBe('worlds');
    expect(dungeonIdea([event('progress', { idea: 'hook' })])).toBe('hook');
    // An older server does not say: a hook needs no second room.
    expect(dungeonIdea([event('progress')])).toBe('hook');
  });

  it('knows every painting it has a place for', () => {
    const meant = (role: string) => dungeonActions(asset(role, 'f.webp'));
    const filename = 'f.webp';
    expect(meant('adventure2HeroWalk')).toEqual([{ type: 'figure', name: 'heroWalk', filename }]);
    expect(meant('adventure2Foe2')).toEqual([{ type: 'figure', name: 'foe2', filename }]);
    expect(meant('adventure2Props')).toEqual([{ type: 'gear', filename }]);
    expect(meant('adventure2RoomWorld1')).toEqual([{ type: 'room', world: 0, filename }]);
    expect(meant('adventure2RoomWorld2')).toEqual([{ type: 'room', world: 1, filename }]);
    expect(meant('adventure2GroundArea2World1')).toEqual([
      { type: 'card', piece: 'area2', filename },
    ]);
    expect(meant('storyIntro')).toEqual([{ type: 'card', piece: 'story', filename }]);
    expect(meant('keyArt')).toEqual([{ type: 'card', piece: 'cover', filename }]);
    expect(meant('adventure2MusicLevel1')).toEqual([{ type: 'music', filename }]);
    expect(meant('adventure2Art')).toEqual([{ type: 'list', filename }]);
  });

  it('has no place for the rest', () => {
    for (const role of [
      'adventure2GroundArea2World2',
      'adventure2MusicBoss',
      'storyVictory',
      'generatedPortrait',
    ])
      expect(dungeonActions(asset(role, 'f.webp'))).toEqual([]);
    expect(dungeonActions(event('asset', { role: 'keyArt' }))).toEqual([]);
  });
});

describe('the test dungeon while a game is made', () => {
  const picture = {} as CanvasImageSource;
  const sheet = {} as Parameters<Parameters<typeof createDungeonFeed>[0]['room']['showFigure']>[1];
  const painted = { done: () => {} } as unknown as PaintedRooms;
  afterEach(() => void vi.restoreAllMocks());

  function dungeon(files: Partial<DungeonFiles> = {}, idea: 'hook' | 'worlds' = 'hook') {
    const state = new DungeonState();
    const shown = { showGear: vi.fn(), showRooms: vi.fn(), showFigure: vi.fn(), record: vi.fn() };
    const all = {
      figure: vi.fn<DungeonFiles['figure']>(async () => ({ sheet, card: picture })),
      gear: vi.fn<DungeonFiles['gear']>(async () => ({ props: {}, card: picture })),
      rooms: vi.fn<DungeonFiles['rooms']>(async () => painted),
      card: vi.fn<DungeonFiles['card']>(async () => picture),
      music: vi.fn<DungeonFiles['music']>(async () => new ArrayBuffer(1)),
      list: vi.fn<DungeonFiles['list']>(
        async () =>
          ({ version: 1, figures: { foe1: { n: 1 } }, props: { stone: { n: 2 } } }) as never,
      ),
      ...files,
    };
    const feed = createDungeonFeed({
      room: { state, ...shown },
      idea,
      assetUrl: (name) => `/${name}`,
      files: all,
      retryMs: 1,
    });
    return { state, ...shown, files: all, feed };
  }

  it('hands the dungeon each thing once, and fills the map', async () => {
    const { feed, state, files, showFigure, showGear, showRooms, record } = dungeon();
    const events = [
      event('decision', { title: 'Drowned Light', levelNames: ['The Stacks', 'The Vault', 'Up'] }),
      asset('adventure2Props', 'props.webp'),
      asset('adventure2RoomWorld1', 'room.webp'),
      asset('adventure2GroundArea1World1', 'one.webp'),
      asset('adventure2MusicLevel1', 'one.mp3'),
      asset('adventure2Foe1', 'foe.webp'),
      asset('adventure2HeroWalk', 'walk.webp'),
    ];
    feed.accept(events);
    feed.accept(events);
    await settle();
    expect(state.title).toBe('Drowned Light');
    expect(state.nameOf('area2')).toBe('The Vault');
    expect(showGear).toHaveBeenCalledTimes(1);
    expect(showRooms).toHaveBeenCalledExactlyOnceWith(painted);
    expect(files.rooms).toHaveBeenCalledWith(['/room.webp'], testDungeonKey('hook'));
    expect(record).toHaveBeenCalledTimes(1);
    expect(showFigure.mock.calls.map(([name]) => name)).toEqual(['foe1', 'heroWalk']);
    // The hero is on the map once the robot has turned into them.
    expect(Object.keys(state.pieces).sort()).toEqual(['area1', 'foes', 'gear']);
  });

  it('shows two worlds only once both are painted', async () => {
    const { feed, files, showRooms } = dungeon({}, 'worlds');
    feed.accept([asset('adventure2RoomWorld2', 'there.webp')]);
    await settle();
    expect(files.rooms).not.toHaveBeenCalled();
    feed.accept([asset('adventure2RoomWorld1', 'here.webp')]);
    await settle();
    expect(files.rooms).toHaveBeenCalledWith(
      ['/here.webp', '/there.webp'],
      testDungeonKey('worlds'),
    );
    expect(showRooms).toHaveBeenCalledTimes(1);
  });

  it('stays the workshop when the rooms were painted for others', async () => {
    const { feed, showRooms } = dungeon({ rooms: async () => null });
    feed.accept([asset('adventure2RoomWorld1', 'room.webp')]);
    await settle();
    expect(showRooms).not.toHaveBeenCalled();
  });

  it('leaves the charge of the last fight to the game', async () => {
    const { feed, files } = dungeon();
    feed.accept([asset('adventure2GuardianCharge', 'charge.webp')]);
    await settle();
    expect(files.figure).not.toHaveBeenCalled();
  });

  it('waits for the list of all where a picture has none of its own', async () => {
    const { feed, files, showFigure, showGear } = dungeon({
      figure: vi.fn<DungeonFiles['figure']>(async (_url, _name, list) =>
        list ? { sheet, card: null } : null,
      ),
      gear: vi.fn<DungeonFiles['gear']>(async (_url, list) =>
        list ? { props: {}, card: null } : null,
      ),
    });
    feed.accept([asset('adventure2Foe1', 'foe.webp'), asset('adventure2Props', 'props.webp')]);
    await settle();
    expect(showFigure).not.toHaveBeenCalled();
    feed.accept([asset('adventure2Art', 'art.json')]);
    await settle();
    await settle();
    const { figures, props } = (await files.list('')) as Adventure2ArtManifest;
    expect(files.figure).toHaveBeenLastCalledWith('/foe.webp', 'foe1', figures.foe1);
    expect(files.gear).toHaveBeenLastCalledWith('/props.webp', props);
    expect(showFigure).toHaveBeenCalledTimes(1);
    expect(showGear).toHaveBeenCalledTimes(1);
  });

  it('tries a file again that did not load, and once more when the game is here', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    let works = false;
    const { feed, showGear } = dungeon({
      gear: async () => {
        if (!works) throw new Error('HTTP 404');
        return { props: {}, card: picture };
      },
    });
    feed.accept([asset('adventure2Props', 'props.webp')]);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(showGear).not.toHaveBeenCalled();
    works = true;
    feed.gameReady();
    await settle();
    expect(showGear).toHaveBeenCalledTimes(1);
  });

  it('shows no card for what was made before the player came in', async () => {
    const { feed, state } = dungeon();
    feed.accept([asset('keyArt', 'cover.webp')], { past: true });
    feed.accept([asset('storyIntro', 'intro.webp')]);
    await settle();
    expect(state.pieces.cover).toEqual({ at: null, picture });
    expect(state.pieces.story!.at).not.toBeNull();
  });

  it('keeps the time by the build’s own events, and does nothing once it is left', async () => {
    const { feed, state, showGear } = dungeon();
    const at = (seconds: number, attempt = 1) =>
      event('progress', {}, { attempt, at: new Date(seconds * 1000).toISOString() });
    feed.accept([at(100), at(142)]);
    expect(state.buildS).toBe(42);
    feed.dispose();
    feed.accept([asset('adventure2Props', 'props.webp'), at(500)]);
    feed.gameReady();
    await settle();
    expect(state.buildS).toBe(42);
    expect(state.gateAt).toBeNull();
    expect(showGear).not.toHaveBeenCalled();
  });
});

describe('how a figure is shown on the map', () => {
  const about = { columns: 4, rows: 2, cell: [60, 70] } as never;

  it('is a part of one frame, in the shape of a card, at any size of the sheet', () => {
    for (const name of ['heroWalk', 'foe1', 'foe2', 'guardian'] as const)
      for (const k of [2, 4]) {
        const box = portraitBox(name, about, { width: 240 * k, height: 140 * k })!;
        const column = name === 'guardian' ? 1 : 0;
        expect(box.x).toBeGreaterThanOrEqual(column * 60 * k);
        expect(box.x + box.w).toBeLessThanOrEqual((column + 1) * 60 * k + 1);
        expect(box.y + box.h).toBeLessThanOrEqual(70 * k + 1);
        expect(box.w / box.h).toBeCloseTo(200 / 124, 1);
      }
  });

  it('has none for what is no portrait', () => {
    expect(portraitBox('heroAct', about, { width: 480, height: 280 })).toBeNull();
  });
});
