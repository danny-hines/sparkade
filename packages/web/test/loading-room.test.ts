// How a generation's events run the loading room.
import { describe, expect, it, vi } from 'vitest';
import type { GenerationFeedEvent, JobEvent } from '@sparkade/shared';
import { LoadingRoomState, TANK_SHOWS, type HeroCharacter } from '@sparkade/archetypes';
import { createLoadingRoomFeed } from '../src/loading-room/controller';
import {
  accentColor,
  roomKind,
  roomActions,
  roomPieceLabel,
  roomUndecided,
} from '../src/loading-room/feed';
import {
  opaqueBox,
  pictureCrop,
  pictureSize,
  type RoomPicture,
} from '../src/loading-room/pictures';
import { createFeedReplay } from '../src/loading-room/replay';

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

describe('which builds have a room', () => {
  const brief = (payload: Record<string, unknown>) => event('progress', payload);

  it('is told by the first event of a painted game', () => {
    expect(roomKind([brief({ archetype: 'platformer', makes: 'platformer2' })])).toBe('workshop');
    expect(roomKind([brief({ archetype: 'shooter', makes: 'shooter2' })])).toBe('hangar');
    expect(roomKind([brief({ archetype: 'hshooter', makes: 'hshooter2' })])).toBe('side-hangar');
    expect(roomKind([brief({ archetype: 'racing', makes: 'racing2' })])).toBe('test-track');
    expect(roomKind([brief({ archetype: 'adventure', makes: 'adventure2' })])).toBe('test-dungeon');
  });

  it('is told by the hero of one when the cloud does not say it at once', () => {
    const older = [brief({ archetype: 'platformer' }), event('decision', { title: 'Frostfall' })];
    expect(roomKind(older)).toBe(null);
    expect(roomKind([...older, brief({ hero: 'body-start' })])).toBe('workshop');
  });

  it('is no other kind of game', () => {
    for (const archetype of ['platformer', 'fighter', 'shooter', 'hshooter', 'racing', 'adventure'])
      expect(roomKind([brief({ archetype }), event('complete')])).toBe(null);
    expect(roomKind([])).toBe(null);
  });
});

describe('before the building screen knows if there is a room', () => {
  const painted = [event('progress', { makes: 'platformer2' })];
  const other = [event('progress', { archetype: 'racing' })];
  const running = { type: 'progress' } as JobEvent;

  it('waits for the history, whichever of the two arrives first', () => {
    expect(roomUndecided(null, [], false)).toBe(true);
    expect(roomUndecided(running, [], false)).toBe(true);
    expect(roomUndecided(null, painted, true)).toBe(true);
  });

  it('is settled once a job that runs is known to have one', () => {
    expect(roomUndecided(running, painted, false)).toBe(false);
    expect(roomUndecided(running, painted, true)).toBe(false);
  });

  it('goes to the list for any other game, an unknown one, and a job that is over', () => {
    expect(roomUndecided(running, other, true)).toBe(false);
    expect(roomUndecided(null, other, true)).toBe(false);
    expect(roomUndecided(running, [], true)).toBe(false);
    expect(roomUndecided({ type: 'done' } as JobEvent, [], false)).toBe(false);
    expect(roomUndecided({ type: 'failed' } as JobEvent, painted, false)).toBe(false);
  });
});

describe('what an event means for the room', () => {
  it('shows work that is starting, not the notes on what is done', () => {
    expect(
      roomActions(event('progress', {}, { message: 'Painting each level’s ground…' })),
    ).toEqual([{ type: 'status', text: "Painting each level's ground" }]);
    expect(roomActions(event('progress', {}, { message: 'flyer candidate F2' }))).toEqual([]);
  });

  it('puts pictures and music on the belt, cut-outs without a frame', () => {
    const look = (role: string, filename: string) => {
      const [action] = roomActions(asset(role, filename));
      return action?.type === 'piece' ? action.look : action?.type;
    };
    expect(look('platformerPropSpring', 'platformer-prop-spring.png')).toBe('sprite');
    expect(look('platformerBoss', 'platformer-boss.png')).toBe('sprite');
    expect(look('platformerBackdropBoss', 'platformer-backdrop-boss.png')).toBe('picture');
    expect(look('platformer2MusicLevel', 'platformer2-music-level.wav')).toBe('record');
  });

  it('sizes what you meet in the game as it is there, not as it was painted', () => {
    const size = (role: string) => {
      const [action] = roomActions(asset(role, 'art.png'));
      return action?.type === 'piece' ? action.size : null;
    };
    const HERO = 28;
    for (const role of ['Collectible', 'Health', 'PowerupShield', 'Spring', 'EnemyProjectile'])
      expect(size(`platformerProp${role}`), role).toBeLessThan(HERO * 0.6);
    expect(size('platformerEnemyWalker')).toBeLessThan(HERO);
    expect(size('platformerPropExitGate')).toBe(HERO);
    // A framed picture is not a thing in the game.
    expect(size('keyArt')).toBeUndefined();
  });

  it('keeps the hero off the belt and calls them once their last file is in', () => {
    expect(roomActions(asset('platformer2HeroSheet1x', 'platformer2-hero-sheet-1x.png'))).toEqual(
      [],
    );
    expect(roomActions(asset('platformer2HeroManifest', 'platformer2-hero.json'))).toEqual([
      { type: 'hero' },
    ]);
  });

  it('names the game from its design, in its liveliest colour', () => {
    const [game, plan] = roomActions(
      event('decision', { title: 'Frostfall', palette: ['#000000', '#46648f', '#ef7d24', 7] }),
    );
    expect(game).toEqual({ type: 'game', title: 'Frostfall', accent: '#ef7d24' });
    expect(plan).toMatchObject({ type: 'piece', look: 'plan', filename: null });
    expect(accentColor(['#101010', 'red'])).toBeNull();
    expect(roomActions(event('decision', { bpm: 120 }))).toEqual([]);
  });

  it('gives every piece a short name', () => {
    expect(roomPieceLabel('platformer2TerrainLevel2')).toBe('Level 2 ground');
    expect(roomPieceLabel('platformerPropExitGate')).toBe('Exit gate');
    expect(roomPieceLabel('platformerEnemyWalker')).toBe('Walker');
    expect(roomPieceLabel('somethingNew3')).toBe('Something new 3');
  });
});

describe('running the room from events', () => {
  function rig(
    options: { picture?: () => Promise<RoomPicture>; hero?: () => Promise<HeroCharacter> } = {},
  ) {
    const state = new LoadingRoomState();
    const showHero = vi.fn();
    const loadPicture = vi.fn(
      options.picture ?? (async () => ({ picture: {}, width: 9, height: 9 }) as RoomPicture),
    );
    const loadHero = vi.fn(options.hero ?? (async () => ({ sheet: {} }) as HeroCharacter));
    const feed = createLoadingRoomFeed({
      room: { state, showHero },
      assetUrl: (filename) => `/files/${filename}`,
      loadHero,
      loadPicture,
      heroRetryMs: 0,
    });
    return { state, showHero, loadHero, loadPicture, feed };
  }

  it('takes each event once, and keeps a piece whose picture will not load', async () => {
    const { state, feed } = rig({ picture: () => Promise.reject(new Error('gone')) });
    const gate = asset('platformerPropExitGate', 'platformer-prop-exit-gate.png');
    feed.accept([gate]);
    feed.accept([gate]);
    await settle();
    expect(state.waiting).toHaveLength(1);
    expect(state.waiting[0]).toMatchObject({ label: 'Exit gate', width: 100 });
    expect(state.waiting[0]!.picture).toBeUndefined();
  });

  it('takes history that arrives after a newer event', async () => {
    const { state, feed } = rig();
    const earlier = asset('keyArt', 'key-art.png');
    feed.accept([asset('platformerBoss', 'platformer-boss.png')]);
    feed.accept([earlier]);
    await settle();
    expect(state.waiting.map((piece) => piece.id)).toEqual(['platformer-boss.png', 'key-art.png']);
  });

  it('shows the hero once, and opens the door when the shell can play the game', async () => {
    const { state, showHero, loadHero, feed } = rig();
    const manifest = () => asset('platformer2HeroManifest', 'platformer2-hero.json');
    feed.accept([manifest()]);
    await settle();
    // The hero's second pass writes the same files again.
    feed.accept([manifest(), event('complete')]);
    await settle();
    expect(loadHero).toHaveBeenCalledTimes(1);
    expect(showHero).toHaveBeenCalledTimes(1);
    // A cabinet still has to download it.
    expect(state.ready).toBe(false);
    feed.gameReady();
    expect(state.ready).toBe(true);
  });

  it('says when only the first level can be played, and when the rest is in', () => {
    const { state, feed } = rig();
    feed.gameReady({ finishing: true });
    expect(state.ready).toBe(true);
    expect(state.status).toBe('LEVEL 1 READY');
    feed.gameReady();
    expect(state.status).toBe('ALL DONE');
  });

  it('tries a hero again that did not load, and once more when the game is here', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    let tries = 0;
    const { state, showHero, loadHero, feed } = rig({
      hero: async () => {
        if (++tries < 5) throw new Error('no sheet');
        return { sheet: {} } as HeroCharacter;
      },
    });
    feed.accept([asset('platformer2HeroManifest', 'platformer2-hero.json')]);
    await vi.waitFor(() => expect(loadHero).toHaveBeenCalledTimes(4));
    await settle();
    expect(showHero).not.toHaveBeenCalled();
    feed.gameReady();
    expect(state.ready).toBe(true);
    await vi.waitFor(() => expect(showHero).toHaveBeenCalledTimes(1));
    expect(warn).toHaveBeenCalledTimes(4);
    warn.mockRestore();
  });

  it('puts what was made before the player came in straight into the tank', async () => {
    const { state, loadPicture, feed } = rig();
    const made = Array.from({ length: TANK_SHOWS + 8 }, (_, n) =>
      asset(`somethingNew${n}`, `new-${n}.png`),
    );
    feed.accept([event('failure', {}, { message: 'No credit' }), ...made], { past: true });
    await settle();
    // The last two still ride the belt; the tank shows its fill, and counts all.
    expect(state.waiting.map((piece) => piece.id)).toEqual(
      made.slice(-2).map((event) => event.payload!.filename),
    );
    expect(state.stored).toHaveLength(TANK_SHOWS);
    expect(state.storedCount).toBe(made.length - 2);
    expect(loadPicture).toHaveBeenCalledTimes(TANK_SHOWS + 2);
    // Announced again by a retry: nothing new.
    feed.accept([asset('somethingNew0', 'new-0.png'), asset('somethingNew15', 'new-15.png')]);
    await settle();
    expect(state.waiting).toHaveLength(2);
    expect(state.storedCount).toBe(made.length - 2);
  });

  it('lets a new build start on the belt', async () => {
    const { state, feed } = rig();
    feed.accept([event('progress', { makes: 'platformer2' }), event('decision', { title: 'F' })], {
      past: true,
    });
    await settle();
    expect(state.waiting.map((piece) => piece.id)).toEqual(['design']);
    expect(state.stored).toHaveLength(0);
  });

  it('does nothing once put away', async () => {
    const { state, feed } = rig();
    feed.accept([asset('keyArt', 'key-art.png')]);
    feed.dispose();
    feed.gameReady();
    feed.accept([asset('platformerBoss', 'platformer-boss.png')]);
    await settle();
    expect(state.waiting).toHaveLength(0);
    expect(state.ready).toBe(false);
  });
});

describe('helpers', () => {
  it('shows the middle of a long strip', () => {
    expect(pictureCrop(5184, 720)).toEqual({ x: 1872, y: 0, w: 1440, h: 720 });
    expect(pictureCrop(480, 270)).toEqual({ x: 0, y: 0, w: 480, h: 270 });
  });

  it("reads a picture's size from its header, without unpacking it", async () => {
    const head = new DataView(new ArrayBuffer(40));
    head.setUint32(0, 0x89504e47);
    head.setUint32(16, 5180);
    head.setUint32(20, 700);
    expect(await pictureSize(new Blob([head.buffer]))).toEqual({ width: 5180, height: 700 });
  });

  it('finds the drawn part of a cut-out', () => {
    const pixels = new Uint8ClampedArray(4 * 4 * 4);
    pixels[(1 * 4 + 2) * 4 + 3] = 255;
    pixels[(3 * 4 + 1) * 4 + 3] = 255;
    expect(opaqueBox(pixels, 4, 4)).toEqual({ x: 1, y: 1, w: 2, h: 3 });
    expect(opaqueBox(new Uint8ClampedArray(64), 4, 4)).toBeNull();
  });

  it('replays events when they happened, each once', () => {
    const at = (seconds: number) => ({ at: new Date(seconds * 1000).toISOString() });
    const events = [
      event('progress', {}, at(100)),
      event('asset', {}, at(105)),
      event('complete', {}, at(130)),
      event('asset', {}, at(140)),
    ];
    const replay = createFeedReplay([...events].reverse());
    expect(replay.length).toBe(30);
    expect(replay.due(0)).toEqual([events[0]]);
    expect(replay.due(5)).toEqual([events[1]]);
    expect(replay.due(5)).toEqual([]);
    expect(replay.due(60)).toEqual(events.slice(2));
  });
});
