// A generated enemy, pickup, projectile or boss is stored either as pixel art
// on its small fixed canvas, or (platformer2's `spriteStyle: painted`) as
// painted art on a larger one. The game tells the two apart by the picture's
// size: painted art is drawn smoothed, like the painted level it stands on;
// pixel art keeps its hard pixels.

/** The pixel-art canvas of each kind, in pixels: a wider picture is painted. */
export const PIXEL_SPRITE_PX = { enemy: 96, pickup: 48, projectile: 32, boss: 192 } as const;
export type GeneratedSpriteKind = keyof typeof PIXEL_SPRITE_PX;

/** World units a painted projectile is drawn at (a pixel one is drawn at 8). */
export const PAINTED_PROJECTILE_SIZE = 12;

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

/** Run `draw` with smoothing on, and put the context's own setting back. */
export function drawSmoothed(
  ctx: Pick<CanvasRenderingContext2D, 'imageSmoothingEnabled' | 'imageSmoothingQuality'>,
  draw: () => void,
): void {
  const smoothing = ctx.imageSmoothingEnabled;
  const quality = ctx.imageSmoothingQuality;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  draw();
  ctx.imageSmoothingEnabled = smoothing;
  ctx.imageSmoothingQuality = quality;
}

// A painted coin turns right round about its upright axis. A flat picture
// turned that way is a card: it thins to nothing edge-on. So the coin is given
// a body: the picture itself, darkened, is stacked behind the face a screen
// pixel apart, which smears each row's edge colour sideways into a rim. The
// rim widens as the face narrows, and the face darkens as it turns away from
// the viewer. Edge-on, what shows is the rim.

/** A painted coin's depth, as a share of its width. */
export const PAINTED_COIN_DEPTH = 0.18;
/** How much of the shade is laid over a face turned edge-on. */
const PAINTED_COIN_TURNED_SHADE = 0.45;
/** How far the shade is darkened toward near-black. */
const PAINTED_SHADE_DARKNESS = 0.42;
/** World units between the stacked copies that make the rim: one screen pixel
 * at the painted game's scale, so the rim is solid. */
const PAINTED_COIN_RIM_STEP = 0.25;

export interface PaintedCoinTurn {
  /** The face's width, as a share of the full picture. */
  width: number;
  /** Whether the face shown is the back: the picture mirrored. */
  flip: boolean;
  /** How much of the rim shows, 0 face-on to 1 edge-on. */
  rim: number;
  /** Which side of the rim the face sits on: 1 right, -1 left. */
  lead: 1 | -1;
}

/** How a painted coin stands at `time` seconds. It narrows to edge-on and
 * comes back mirrored, a half turn at a time. `rate` is the pixel coin's. */
export function paintedCoinTurn(time: number, rate = 5.5): PaintedCoinTurn {
  const facing = Math.cos(time * rate);
  const side = Math.sin(time * rate);
  return {
    width: Math.max(0.08, Math.abs(facing)),
    flip: facing < 0,
    rim: Math.abs(side),
    lead: facing < 0 === side < 0 ? 1 : -1,
  };
}

const paintedShades = new WeakMap<object, CanvasImageSource | null>();

/** A painted sprite darkened to its shadow side, made once and remembered. */
export function paintedShade(sprite: CanvasImageSource): CanvasImageSource | null {
  const known = paintedShades.get(sprite as object);
  if (known !== undefined) return known;
  let shade: CanvasImageSource | null = null;
  const width = (sprite as { width?: number }).width ?? 0;
  const height = (sprite as { height?: number }).height ?? 0;
  if (width && height && typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.drawImage(sprite, 0, 0);
      ctx.globalCompositeOperation = 'source-atop';
      ctx.fillStyle = `rgba(14, 16, 36, ${PAINTED_SHADE_DARKNESS})`;
      ctx.fillRect(0, 0, width, height);
      shade = canvas;
    }
  }
  paintedShades.set(sprite as object, shade);
  return shade;
}

/** Draw a painted coin with a body. `rect` is where the full face would sit;
 * `shade` is the picture darkened (see `paintedShade`), without which the coin
 * is drawn as a flat card. */
export function drawPaintedCoin(
  ctx: CanvasRenderingContext2D,
  sprite: CanvasImageSource,
  shade: CanvasImageSource | null,
  rect: FixtureRect,
  turn: PaintedCoinTurn,
): void {
  const faceW = rect.w * turn.width;
  const depth = shade ? rect.w * PAINTED_COIN_DEPTH * turn.rim : 0;
  const centre = rect.x + rect.w / 2;
  const face = centre + (turn.lead * depth) / 2;
  const back = centre - (turn.lead * depth) / 2;
  const copy = (image: CanvasImageSource, x: number): void => {
    ctx.save();
    ctx.translate(x, rect.y);
    ctx.scale(turn.flip ? -1 : 1, 1);
    ctx.drawImage(image, -faceW / 2, 0, faceW, rect.h);
    ctx.restore();
  };
  if (shade) {
    // The rim: the darkened shape, stepped from the far face to the near one.
    const steps = Math.ceil(depth / PAINTED_COIN_RIM_STEP);
    for (let i = 0; i < steps; i++) copy(shade, back + ((face - back) * i) / steps);
  }
  copy(sprite, face);
  if (shade) {
    const alpha = ctx.globalAlpha;
    ctx.globalAlpha = alpha * (1 - turn.width) * PAINTED_COIN_TURNED_SHADE;
    copy(shade, face);
    ctx.globalAlpha = alpha;
  }
}

// The painted exit gate, checkpoint and spring. Each is drawn a quarter larger
// than the library piece it replaces, standing on the same spot: the library
// pieces are exactly one tile wide, which reads as cramped once painted.
export const PAINTED_FIXTURE_SCALE = 1.25;

export interface FixtureRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A painted fixture's draw rect from the library piece's `w` by `h` rect:
 * a quarter larger, centred on it and standing on its bottom edge. `wide` and
 * `tall` widen and raise it further to the painted piece's own shape: the
 * gate is an arch one and a half tiles wide, the checkpoint a post one and a
 * half tiles tall. */
export function paintedFixtureRect(base: FixtureRect, wide = 1, tall = 1): FixtureRect {
  const w = base.w * wide * PAINTED_FIXTURE_SCALE;
  const h = base.h * tall * PAINTED_FIXTURE_SCALE;
  return { x: base.x + (base.w - w) / 2, y: base.y + base.h - h, w, h };
}

// A painted piece rarely ends in a flat bottom: its base is seen a little from
// above, so the picture tapers to a point below the line the piece rests on.
// Standing the picture's lowest pixel on the ground leaves the piece hovering.
// The underside is found from the picture itself, and that line is what gets
// put on the ground.

/** Share of a piece's height, from its lowest pixel up, searched for its base. */
const UNDERSIDE_SEARCH_SHARE = 0.15;
/** A row this wide, as a share of the base's widest row, is the underside. */
const UNDERSIDE_WIDTH_SHARE = 0.5;
/** World units a painted fixture's underside sits below the ground line: the
 * same depth the hero's feet are drawn at. */
export const PAINTED_FIXTURE_GROUND_OVERLAP = 2;

/** How many picture rows, counted up from the picture's bottom edge, lie below
 * a piece's underside. `rowWidths` holds each row's count of solid pixels, top
 * row first. The base is the widest row in the lowest part of the piece; the
 * underside is the lowest row at least half that wide, so a tapered front
 * edge, a peg or a stray drip below the base is left to sink into the ground. */
export function paintedUndersideInset(rowWidths: ArrayLike<number>): number {
  const height = rowWidths.length;
  let last = height - 1;
  while (last >= 0 && !(rowWidths[last]! > 0)) last--;
  if (last < 0) return 0;
  let first = 0;
  while (!(rowWidths[first]! > 0)) first++;
  const search = Math.max(1, Math.round((last - first + 1) * UNDERSIDE_SEARCH_SHARE));
  const top = Math.max(first, last - search + 1);
  let base = 0;
  for (let y = top; y <= last; y++) base = Math.max(base, rowWidths[y]!);
  let row = last;
  while (row > top && rowWidths[row]! < base * UNDERSIDE_WIDTH_SHARE) row--;
  return height - 1 - row;
}

const undersideShares = new WeakMap<object, number>();

/** The share of a painted sprite's height that lies below its underside, read
 * from the picture once and remembered. 0 where the pixels cannot be read. */
export function paintedUndersideShare(sprite: CanvasImageSource): number {
  const known = undersideShares.get(sprite as object);
  if (known !== undefined) return known;
  let share = 0;
  const width = (sprite as { width?: number }).width ?? 0;
  const height = (sprite as { height?: number }).height ?? 0;
  if (width && height && typeof document !== 'undefined') {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (ctx) {
        ctx.drawImage(sprite, 0, 0);
        const data = ctx.getImageData(0, 0, width, height).data;
        const rows = new Uint16Array(height);
        for (let y = 0; y < height; y++) {
          let solid = 0;
          for (let x = 0; x < width; x++) if (data[(y * width + x) * 4 + 3]! > 128) solid++;
          rows[y] = solid;
        }
        share = paintedUndersideInset(rows) / height;
      }
    } catch {
      share = 0;
    }
  }
  undersideShares.set(sprite as object, share);
  return share;
}

/** Move a painted fixture's draw rect down so its underside, not its lowest
 * pixel, rests in the ground at the depth the hero's feet do. */
export function standPaintedFixture(rect: FixtureRect, undersideShare: number): FixtureRect {
  return { ...rect, y: rect.y + rect.h * undersideShare + PAINTED_FIXTURE_GROUND_OVERLAP };
}

/** How a painted spring stretches while it throws the hero: `t` is seconds
 * since the bounce (0 at rest). Taller and narrower for a quarter second. */
export function paintedSpringStretch(t: number): { x: number; y: number } {
  if (!(t > 0 && t < 0.25)) return { x: 1, y: 1 };
  const kick = Math.sin((t / 0.25) * Math.PI);
  return { x: 1 - 0.18 * kick, y: 1 + 0.4 * kick };
}

/** A soft halo of a painted sprite's silhouette, made once: the sprite's own
 * shape, blurred, in one colour. Drawn under the sprite at a changing alpha it
 * stands in for the pixel-art outline rings. `pad` is in the sprite's pixels. */
export interface PaintedGlow {
  image: CanvasImageSource;
  /** Extra room around the sprite, as a fraction of its width and height. */
  padX: number;
  padY: number;
}

export function createPaintedGlow(
  sprite: CanvasImageSource,
  color: string,
  pad = 24,
): PaintedGlow | null {
  const width = (sprite as { width?: number }).width ?? 0;
  const height = (sprite as { height?: number }).height ?? 0;
  if (!width || !height || typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = width + pad * 2;
  canvas.height = height + pad * 2;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  // Draw the sprite far off the canvas and keep only its shadow.
  const away = canvas.width + width;
  ctx.shadowColor = color;
  ctx.shadowBlur = pad * 0.6;
  ctx.shadowOffsetX = away;
  for (let pass = 0; pass < 3; pass++) ctx.drawImage(sprite, pad - away, pad);
  return { image: canvas, padX: pad / width, padY: pad / height };
}

/** Draw a glow behind a sprite that occupies `rect` on screen. */
export function drawPaintedGlow(
  ctx: CanvasRenderingContext2D,
  glow: PaintedGlow,
  rect: FixtureRect,
  alpha: number,
  flip = false,
): void {
  if (alpha <= 0) return;
  const padX = glow.padX * rect.w;
  const padY = glow.padY * rect.h;
  ctx.save();
  ctx.globalAlpha *= Math.min(1, alpha);
  ctx.imageSmoothingEnabled = true;
  if (flip) {
    ctx.translate(rect.x * 2 + rect.w, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(glow.image, rect.x - padX, rect.y - padY, rect.w + padX * 2, rect.h + padY * 2);
  ctx.restore();
}
