// The player's portraits in a painted V2 game: the calm one is cut from what the
// player's figure is painted from (assets/sheet-avatar.ts), and the one after a
// defeat is a repaint of that cut. Used by fighter2-paint.ts, racing2-paint.ts,
// adventure2-paint.ts and, for a platformer2 hero, runner.ts. A game with a ship
// has no such sheet: shooter2-paint.ts paints the calm one, for both shooters.
import { portraitFrom, sameBust } from '../assets/sheet-avatar';
import { UnusablePaintingError } from '../assets/shooter2-raster';
import type { Painted } from './painted-job';
import { TRIES, painted, type PaintKit } from './painting';

/** Its paintings in a game with a photo: the one after a defeat. */
export const OWN_PORTRAITS = 1;

/** Of those a platformer2 game stores; the painted types store theirs with
 * their own version. Bump when the cutting or the wording changes. */
export const OWN_PORTRAIT_VERSION = 'own-portrait-v1';

const SAD = { width: 1024, height: 1024 } as const;

/** Loud on purpose: it is there to make the player laugh, and it is shown small.
 * Muse Image 1.0 refused faces like this one; 2.0 paints them.
 * `lost`: what the player has just lost. */
export const sadPrompt = (lost: string): string =>
  [
    `Change only the expression of the person in @Image1, into a huge, funny, over-the-top cartoon crying face. They have just lost ${lost} and are bawling their eyes out: the eyebrows shoot steeply up in the middle, the eyes are squeezed shut into two tight wet curves, the cheeks are pushed up, and the mouth is wide open in a loud wobbly wail, its corners pulled far down. Two thick streams of tears pour from the eyes down both cheeks and drip off the jaw, and a few big round teardrops fly off to the left and right of the face. The tears are shiny pale blue with white highlights, large enough to be seen at once when the picture is tiny, and drawn with the same outlines and shading as the person. It is silly and lovable, like a comedy cartoon, never frightening or painful: no blood, wounds, bruises or dirt.`,
    'Everything else stays exactly as it is in @Image1: the same drawing of the same person, easy to recognise, the same age, head shape, nose, hair, facial hair, ears, glasses and headwear if there are any, the same clothes, the same size and place in the picture, the same outlines and shading, and the same plain dark blue background. No words, letters, logos or frames.',
  ].join('\n\n');

/** A bust as it was cut, or null when the sheet shows none that can be: the
 * portraits are then painted from the photo the older way, by the same model
 * (v2ArtConfig). */
export const bustOrNone = (bust: Promise<Buffer>): Promise<Buffer | null> =>
  bust.catch((error: unknown) => {
    if (error instanceof UnusablePaintingError) return null;
    throw error;
  });

/** `role`: names the painting. `finish`: the bust as the story cards draw it. */
export function ownPortraits(
  kit: PaintKit,
  {
    role,
    lost,
    finish = portraitFrom,
  }: {
    role: string;
    lost: string;
    finish?: (bust: Buffer) => Promise<Buffer>;
  },
  bust: () => Promise<Buffer | null>,
): NonNullable<Painted['portrait']> {
  return async (mood) => {
    const calm = kit.photo ? await bust() : null;
    if (!calm) return null;
    if (mood === 'calm') return finish(calm);
    const ask = {
      role,
      label: 'Your portrait after a defeat',
      prompt: sadPrompt(lost),
      ...SAD,
      image: calm,
    };
    const sad = await painted(kit, ask, TRIES.other, (made) => sameBust(made, calm));
    return finish(sad ?? calm);
  };
}
