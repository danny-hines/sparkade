// How a generation's events run the hangar.
import { describe, expect, it, vi } from 'vitest';
import type { GenerationFeedEvent } from '@sparkade/shared';
import { HangarState } from '@sparkade/archetypes';
import { createHangarFeed, hangarActions } from '../src/hangar/controller';
import type { RoomPicture } from '../src/loading-room/pictures';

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
const SHIP = () => asset('shooter2Ship', 'shooter2-ship.webp');
const ROLL = () => asset('shooter2Roll', 'shooter2-roll.webp');
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('what an event means for the hangar', () => {
  it('knows the ship and its flight pictures from the rest', () => {
    expect(hangarActions(SHIP())).toEqual([{ type: 'ship', filename: 'shooter2-ship.webp' }]);
    // One that is seen from the side has no others.
    expect(hangarActions(asset('hshooter2Ship', 'hshooter2-ship.webp'))).toEqual([
      { type: 'ship', filename: 'hshooter2-ship.webp' },
    ]);
    expect(hangarActions(ROLL())).toEqual([{ type: 'roll', filename: 'shooter2-roll.webp' }]);
  });

  it('names each piece, and shows a picture only of what is one', () => {
    const told = (role: string, filename: string) => {
      const [action] = hangarActions(asset(role, filename));
      return action?.type === 'news' ? [action.label, action.filename, action.look] : action;
    };
    expect(told('shooter2Cast', 'cast.webp')).toEqual(['Enemy fleet', null, 'picture']);
    expect(told('shooter2Boss1', 'boss.webp')).toEqual(['The flagship', 'boss.webp', 'sprite']);
    expect(told('shooter2GroundLevel2Piece1', 'g.webp')).toEqual(['Level 2', 'g.webp', 'picture']);
    expect(told('shooter2GroundBossPiece1', 'b.webp')).toEqual([
      'Last battle',
      'b.webp',
      'picture',
    ]);
    expect(told('storyIntro', 'story-intro.png')).toEqual([
      'Opening',
      'story-intro.png',
      'picture',
    ]);
    expect(told('hshooter2Cast', 'c.webp')).toEqual(['Enemy fleet', null, 'picture']);
    expect(told('hshooter2Boss1', 'b.webp')).toEqual(['The flagship', 'b.webp', 'sprite']);
    expect(told('hshooter2WallsLevel1Piece1', 'w.webp')).toEqual([
      'Level 1 cave',
      'w.webp',
      'picture',
    ]);
    expect(told('hshooter2BackdropBossPiece1', 'f.webp')).toEqual([
      'Boss view',
      'f.webp',
      'picture',
    ]);
    // Data the game reads its pictures by is not news.
    expect(told('shooter2Art', 'shooter2-art.json')).toBeUndefined();
  });

  it('makes one piece of news of all the music', () => {
    const tracks = ['Level1', 'Level2', 'Level3', 'Boss'].flatMap((track) =>
      ['shooter2', 'hshooter2'].flatMap((type) =>
        hangarActions(asset(`${type}Music${track}`, `${track}.wav`)),
      ),
    );
    expect(new Set(tracks.map((action) => action.type === 'news' && action.id))).toEqual(
      new Set(['music']),
    );
  });
});

describe('running the hangar from events', () => {
  function rig(load?: (url: string) => Promise<never>) {
    const state = new HangarState({ spots: [], top: 40 });
    const showShip = vi.fn();
    const flyShip = vi.fn();
    const loadShip = vi.fn(
      load ??
        (async (url: string) => ({
          image: {} as CanvasImageSource,
          width: url.includes('roll') ? 846 : 375,
          height: 140,
        })),
    );
    const loadNews = vi.fn(async () => ({ picture: {}, width: 9, height: 9 }) as RoomPicture);
    const feed = createHangarFeed({
      room: { state, showShip, flyShip },
      assetUrl: (filename) => `/files/${filename}`,
      loadShip,
      loadNews,
      retryMs: 0,
    });
    return { state, showShip, flyShip, loadShip, loadNews, feed };
  }

  it('shows the ship and its nine flight pictures once each', async () => {
    const { showShip, flyShip, loadShip, feed } = rig();
    const ship = SHIP();
    feed.accept([ship]);
    // The same event again, and the same file stored again by a retry.
    feed.accept([ship, SHIP(), ROLL()]);
    await settle();
    expect(loadShip.mock.calls.map(([url]) => url)).toEqual([
      '/files/shooter2-ship.webp',
      '/files/shooter2-roll.webp',
    ]);
    expect(showShip).toHaveBeenCalledTimes(1);
    expect(flyShip).toHaveBeenCalledWith(
      expect.objectContaining({ frameWidth: 94, frameHeight: 140 }),
    );
  });

  it('tries a ship again that did not load, and once more when the game is here', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    let tries = 0;
    const { state, showShip, loadShip, feed } = rig(async () => {
      if (++tries < 5) throw new Error('not there');
      return { image: {}, width: 1, height: 1 } as never;
    });
    feed.accept([SHIP()]);
    await vi.waitFor(() => expect(loadShip).toHaveBeenCalledTimes(4));
    await settle();
    expect(showShip).not.toHaveBeenCalled();
    feed.gameReady();
    expect(state.ready).toBe(true);
    await vi.waitFor(() => expect(showShip).toHaveBeenCalledTimes(1));
    warn.mockRestore();
  });

  it('tells news from what was made before, and what the build is doing', async () => {
    const { state, feed } = rig();
    feed.accept(
      [
        event('decision', { title: 'Lampfall Squadron', palette: ['#c08030'] }),
        asset('shooter2Cast', 'cast.webp'),
      ],
      { past: true },
    );
    feed.accept([
      event('progress', {}, { message: 'Painting the game art…' }),
      asset('keyArt', 'key-art.png'),
    ]);
    await settle();
    expect(state.title).toBe('Lampfall Squadron');
    expect(state.status).toBe('Painting the game art');
    expect(state.madeCount).toBe(3);
  });

  it('keeps the time by the build’s own events, from the start of this try', () => {
    const { state, feed } = rig();
    const at = (seconds: number, attempt: number) =>
      event('progress', {}, { attempt, at: new Date(seconds * 1000).toISOString() });
    feed.accept([at(100, 1), at(130, 1)], { past: true });
    expect(state.buildS).toBe(30);
    feed.accept([at(500, 2), at(545, 2)]);
    expect(state.buildS).toBe(45);
  });

  it('does nothing more once the player has left', async () => {
    const { showShip, state, feed } = rig();
    feed.accept([SHIP(), asset('keyArt', 'key-art.png')]);
    feed.dispose();
    await settle();
    feed.gameReady();
    expect(showShip).not.toHaveBeenCalled();
    expect(state.madeCount).toBe(0);
    expect(state.ready).toBe(false);
  });
});
