// The tile walls of an hshooter2's levels. Its caves are painted, so nobody
// ever sees these unless the paintings cannot be loaded and the game is played
// as the hshooter it was designed as. A model draws walls well enough only after
// checks and repairs that cost minutes and sometimes the whole game (2026-12-27:
// both tries at one refused, for enemies that did not fit walls it never had),
// so every level gets the same open corridor instead.
import { INTERNAL_HEIGHT, INTERNAL_WIDTH, TILE_SIZE, type HShooterLevel } from '@sparkade/shared';

const ROWS = Math.round(INTERNAL_HEIGHT / TILE_SIZE);
/** Rows of rock above and below. */
const ROCK = 2;
/** The longest row the schema takes. */
const MOST_COLS = 340;
/** What a level needs beyond the way it scrolls (see hshooter/lint.ts). */
const SPARE = INTERNAL_WIDTH + 2 * TILE_SIZE;

/** Walls that fit a level's length, and the pace they last for: its own, unless
 * no row could be long enough. */
export function plainWalls(
  level: Pick<HShooterLevel, 'scroll' | 'durationS'>,
): Pick<HShooterLevel, 'tiles' | 'legend' | 'scroll'> {
  const scroll = Math.min(
    level.scroll,
    Math.floor(((MOST_COLS * TILE_SIZE - SPARE) / level.durationS) * 10) / 10,
  );
  const cols = Math.min(
    MOST_COLS,
    Math.max(40, Math.ceil((scroll * level.durationS + SPARE) / TILE_SIZE)),
  );
  return {
    scroll,
    tiles: Array.from({ length: ROWS }, (_, row) =>
      (row < ROCK || row >= ROWS - ROCK ? '#' : '.').repeat(cols),
    ),
    legend: { '#': 'solid' },
  };
}
