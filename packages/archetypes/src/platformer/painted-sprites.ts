// A generated enemy, pickup, projectile or boss is stored either as pixel art
// on its small fixed canvas, or (platformer2's `spriteStyle: painted`) as
// painted art on a larger one. The game tells the two apart by the picture's
// size: painted art is drawn smoothed, like the painted level it stands on;
// pixel art keeps its hard pixels.

/** The pixel-art canvas of each kind, in pixels: a wider picture is painted. */
export const PIXEL_SPRITE_PX = { enemy: 96, pickup: 48, projectile: 32, boss: 192 } as const;
export type GeneratedSpriteKind = keyof typeof PIXEL_SPRITE_PX;

/** Whether a generated sprite of `kind` is painted art. */
export function isPaintedSprite(image: CanvasImageSource, kind: GeneratedSpriteKind): boolean {
  return ((image as { width?: number }).width ?? 0) > PIXEL_SPRITE_PX[kind];
}

/** Run `draw` with smoothing on when `image` is painted art, and put the
 * context's own setting back afterwards. */
export function drawGeneratedSprite(
  ctx: Pick<CanvasRenderingContext2D, 'imageSmoothingEnabled' | 'imageSmoothingQuality'>,
  image: CanvasImageSource,
  kind: GeneratedSpriteKind,
  draw: () => void,
): void {
  if (!isPaintedSprite(image, kind)) {
    draw();
    return;
  }
  const smoothing = ctx.imageSmoothingEnabled;
  const quality = ctx.imageSmoothingQuality;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  draw();
  ctx.imageSmoothingEnabled = smoothing;
  ctx.imageSmoothingQuality = quality;
}
