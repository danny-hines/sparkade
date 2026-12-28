// V2 vertical shooter ground: one long painting a level, seen from straight
// above, flown over from its bottom edge to its top at a steady speed. It is
// kept in pieces, since a graphics chip takes no picture that tall.
export interface ShooterFlyover {
  /** Bottom piece (the level's start) first. Each is as wide as the painting. */
  pieces: readonly { image: CanvasImageSource; height: number }[];
  width: number;
  height: number;
  /** Its end meets its start: it can be flown over for ever. */
  loops?: boolean;
  /** How much of its height, from the bottom, stays as it is when the rest of it
   * is painted (`PaintedPlace.painted`). */
  painted?: number;
}

/** Whether `next`, which has more of the same ground, can take its place unseen:
 * the player has not come to where they begin to differ. */
export function carriesOn(
  now: ShooterFlyover,
  next: ShooterFlyover,
  viewWidth: number,
  viewHeight: number,
  travel: number,
): boolean {
  if (now === next || !now.painted) return false;
  if (now.width !== next.width || now.height !== next.height) return false;
  return (travel + viewHeight) * (now.width / viewWidth) < now.painted;
}

/** How far the ground has moved, in canvas pixels, `clock` seconds into a level
 * meant to last `durationS`: the whole painting by the end, easing to a stop
 * over the last screen so a level that runs on does not halt with a jerk. */
export function flyoverTravel(
  flyover: Pick<ShooterFlyover, 'width' | 'height'>,
  viewWidth: number,
  viewHeight: number,
  clock: number,
  durationS: number,
): number {
  const length = Math.max(0, flyover.height * (viewWidth / flyover.width) - viewHeight);
  const ease = Math.min(viewHeight, length / 2);
  const cruise = length - ease;
  const speed = length / Math.max(1, durationS);
  const gone = Math.max(0, clock) * speed;
  if (gone <= cruise) return gone;
  return cruise + ease * (1 - Math.exp(-(gone - cruise) / ease));
}

/** Units of ground drawn past the screen's edges, for when it shakes. */
const BLEED = 8;

/** Draws the part in view; `view` and `travel` are in canvas pixels, `scale`
 * canvas pixels to a unit of `ctx`. */
export function drawFlyover(
  ctx: CanvasRenderingContext2D,
  flyover: ShooterFlyover,
  viewWidth: number,
  viewHeight: number,
  travel: number,
  scale: number,
): void {
  const zoom = viewWidth / flyover.width;
  const lap = flyover.height * zoom;
  let bottom = viewHeight + Math.round(flyover.loops ? travel % lap : travel);
  // Just into a lap, the end of the last one still shows under the screen's edge.
  if (flyover.loops && bottom < viewHeight + BLEED * scale) bottom += lap;
  do {
    for (const piece of flyover.pieces) {
      const height = piece.height * zoom;
      const top = bottom - height;
      if (top < viewHeight + BLEED * scale && bottom > -BLEED * scale) {
        const y = top / scale;
        const h = height / scale;
        const right = viewWidth / scale;
        const strip = (BLEED * scale) / zoom;
        ctx.drawImage(piece.image, 0, 0, strip, piece.height, -BLEED, y, BLEED, h);
        ctx.drawImage(
          piece.image,
          flyover.width - strip,
          0,
          strip,
          piece.height,
          right,
          y,
          BLEED,
          h,
        );
        ctx.drawImage(piece.image, 0, y, right, h);
      }
      if (top <= -BLEED * scale) return;
      bottom = top;
    }
  } while (flyover.loops);
}
