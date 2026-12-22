// A game loaded before it is played (the loading room's door).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  forgetPreparedGame,
  prepareGame,
  takePlayableGame,
  type PlayableGame,
} from '../src/playable-game';

const game = (name: string) => ({ name }) as unknown as PlayableGame;

describe('a prepared game', () => {
  beforeEach(() => {
    for (const id of ['g-1', 'g-2']) forgetPreparedGame(id);
  });

  it('is loaded once and played once', async () => {
    const load = vi.fn(async (id: string) => game(id));
    prepareGame('g-1', load);
    prepareGame('g-1', load);
    expect(await takePlayableGame('g-1', load)).toEqual(game('g-1'));
    expect(load).toHaveBeenCalledTimes(1);
    // The next play reads the game again: its scores have changed.
    await takePlayableGame('g-1', load);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('is not played in place of another game, or after it was let go', async () => {
    const early = vi.fn(async () => game('early'));
    const late = vi.fn(async (id: string) => game(id));
    prepareGame('g-1', early);
    expect(await takePlayableGame('g-2', late)).toEqual(game('g-2'));
    prepareGame('g-1', early);
    forgetPreparedGame('g-2');
    forgetPreparedGame('g-1');
    expect(await takePlayableGame('g-1', late)).toEqual(game('g-1'));
  });

  it('is loaded again when it did not load well, and says why when it cannot', async () => {
    const broken = async () => Promise.reject(new Error('dropped'));
    prepareGame('g-1', broken);
    expect(await takePlayableGame('g-1', async (id) => game(id))).toEqual(game('g-1'));
    prepareGame('g-1', broken);
    await expect(takePlayableGame('g-1', broken)).rejects.toThrow('dropped');
  });
});
