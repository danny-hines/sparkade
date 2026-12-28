// How tall everyone stands. Every fighter is painted over a mannequin of the
// same height, whoever they are, and how tall they come out is an accident of
// their stance and the painter's hand: a child stood taller than the monster at
// the end. So the sizes are set here, from what is already stored, and hold for
// the games made before as well: nobody is smaller than the player, a heavy
// rival is a head taller, and the boss towers over them all.
import type { FighterMoves } from '@sparkade/shared';
import type { PaintedFighter, SizedFrame } from './painted-fight';

/** Standing heights, in screen pixels of a picture 540 high. The boss is no
 * taller than this for the sake of the blows: a fist at three quarters of its
 * height still meets the player's head, and does not pass over it. */
const TALL = { player: 272, lean: 290, heavy: 318, boss: 350 } as const;
export type Stature = keyof typeof TALL;
/** Never drawn smaller or larger than this: a stance bent very low is a low
 * stance, not a small body, and a sheet much enlarged is blurred. */
const LEAST = 0.82;
const MOST = 1.36;

export const statureOf = (slot: string, body: string | undefined): Stature =>
  slot === 'player' || slot === 'boss' ? slot : body === 'heavy' ? 'heavy' : 'lean';

/** How high the head comes in the guard, as painted. At its highest: some bob
 * so low as they breathe that the middle of it says little. */
const standing = ({ frames, moves }: Pick<PaintedFighter, 'frames' | 'moves'>): number =>
  Math.max(0, ...(moves.idle?.frames ?? []).map((name) => -(frames[name]?.y ?? 0)));

/** The same fighter as tall as that; its sheet stays as it is. */
export function standingAs(fighter: PaintedFighter, stature: Stature): PaintedFighter {
  const painted = standing(fighter);
  if (painted <= 0) return fighter;
  const size = Math.max(LEAST, Math.min(MOST, TALL[stature] / painted));
  const frames: Record<string, SizedFrame> = {};
  for (const [name, f] of Object.entries(fighter.frames))
    frames[name] = {
      sx: f.sx,
      sy: f.sy,
      sw: f.sw ?? f.w,
      sh: f.sh ?? f.h,
      w: Math.round(f.w * size),
      h: Math.round(f.h * size),
      x: Math.round(f.x * size),
      y: Math.round(f.y * size),
      tip: { x: Math.round(f.tip.x * size), y: Math.round(f.tip.y * size) },
    };
  // Longer legs take longer steps, or the feet would slide.
  const { walk } = fighter.moves;
  const moves: FighterMoves = { ...fighter.moves, walk: { ...walk, stride: walk.stride * size } };
  return { ...fighter, frames, moves, size };
}
