// What the menu remembers while the player is somewhere else: which game of
// the library they were at, and the game they had begun to make. In memory
// only, and gone when the cabinet goes idle: the next player starts afresh.
import type { GameListItem } from '@sparkade/shared';
import type { Draft } from './making';

export interface Place {
  zone: 'make' | 'row' | 'filters';
  filter: number;
  gameId: string | null;
}

const START: Place = { zone: 'make', filter: 0, gameId: null };

export const remembered: {
  place: Place;
  draft: Draft | null;
  /** The last list, so that the library is there at once. */
  games: GameListItem[];
} = { place: START, draft: null, games: [] };

export function forgetPlayer(): void {
  remembered.place = START;
  remembered.draft = null;
}

/** Where a visit to the menu begins: at the game it is about, or where the
 * player was. */
export function placeFor(gameId: string | undefined): Place {
  const { place } = remembered;
  if (!gameId) return place;
  // The filter the game was chosen under is kept.
  return { zone: 'row', filter: place.gameId === gameId ? place.filter : 0, gameId };
}
