// A generated sprite stored larger than its pixel-art canvas is painted art
// (platformer2's `spriteStyle: painted`) and is drawn smoothed; pixel art
// keeps the context's own setting.
import { describe, expect, it } from 'vitest';
import {
  PAINTED_COIN_DEPTH,
  PAINTED_PROJECTILE_SIZE,
  PIXEL_SPRITE_PX,
  drawGeneratedSprite,
  drawPaintedCoin,
  drawSmoothed,
  isPaintedSprite,
  paintedCoinTurn,
  paintedFixtureRect,
  paintedSpringStretch,
  paintedUndersideInset,
  paintedUndersideShare,
  standPaintedFixture,
} from '../src/platformer/painted-sprites';

const image = (width: number) => ({ width, height: width }) as unknown as CanvasImageSource;

describe('telling painted sprites from pixel art', () => {
  it('goes by the stored size of each kind', () => {
    expect(PIXEL_SPRITE_PX).toEqual({ enemy: 96, pickup: 48, projectile: 32, boss: 192 });
    expect(isPaintedSprite(image(96), 'enemy')).toBe(false);
    expect(isPaintedSprite(image(192), 'enemy')).toBe(true);
    expect(isPaintedSprite(image(48), 'pickup')).toBe(false);
    expect(isPaintedSprite(image(96), 'pickup')).toBe(true);
    expect(isPaintedSprite(image(32), 'projectile')).toBe(false);
    expect(isPaintedSprite(image(64), 'projectile')).toBe(true);
    expect(isPaintedSprite(image(192), 'boss')).toBe(false);
    expect(isPaintedSprite(image(384), 'boss')).toBe(true);
    // A picture with no size to read is treated as pixel art.
    expect(isPaintedSprite({} as CanvasImageSource, 'boss')).toBe(false);
  });

  it('smooths only the painted draw and puts the setting back', () => {
    const ctx = {
      imageSmoothingEnabled: false,
      imageSmoothingQuality: 'low' as ImageSmoothingQuality,
    };
    const seen: [boolean, string][] = [];
    const draw = () => seen.push([ctx.imageSmoothingEnabled, ctx.imageSmoothingQuality]);
    drawGeneratedSprite(ctx, image(96), 'enemy', draw);
    drawGeneratedSprite(ctx, image(192), 'enemy', draw);
    expect(seen).toEqual([
      [false, 'low'],
      [true, 'high'],
    ]);
    expect(ctx).toEqual({ imageSmoothingEnabled: false, imageSmoothingQuality: 'low' });
  });
});

describe('the painted gate, checkpoint and spring', () => {
  it('stand a quarter larger on the same spot as the library piece', () => {
    // The spring: one tile, centred, feet on the same line.
    expect(paintedFixtureRect({ x: 32, y: 48, w: 16, h: 16 })).toEqual({
      x: 30,
      y: 44,
      w: 20,
      h: 20,
    });
    // The gate is an arch one and a half tiles wide on a two-tile door.
    expect(paintedFixtureRect({ x: 32, y: 32, w: 16, h: 32 }, 1.5)).toEqual({
      x: 25,
      y: 24,
      w: 30,
      h: 40,
    });
    // The checkpoint is a post one and a half tiles tall.
    expect(paintedFixtureRect({ x: 32, y: 48, w: 16, h: 16 }, 1, 1.5)).toEqual({
      x: 30,
      y: 34,
      w: 20,
      h: 30,
    });
  });

  it('stretches the spring only while it throws the hero', () => {
    expect(paintedSpringStretch(0)).toEqual({ x: 1, y: 1 });
    expect(paintedSpringStretch(0.3)).toEqual({ x: 1, y: 1 });
    const mid = paintedSpringStretch(0.125);
    expect(mid.y).toBeCloseTo(1.4);
    expect(mid.x).toBeCloseTo(0.82);
  });

  it('draws a painted piece smoothed and puts the setting back', () => {
    const ctx = { imageSmoothingEnabled: false, imageSmoothingQuality: 'low' as const };
    let during: boolean | null = null;
    drawSmoothed(ctx as never, () => {
      during = ctx.imageSmoothingEnabled;
    });
    expect(during).toBe(true);
    expect(ctx).toEqual({ imageSmoothingEnabled: false, imageSmoothingQuality: 'low' });
  });

  it('draws a painted shot larger than a pixel one', () => {
    expect(PAINTED_PROJECTILE_SIZE).toBeGreaterThan(8);
  });
});

describe("finding a painted piece's underside", () => {
  /** Row widths, top first: `body` rows, then the listed rows to the bottom. */
  const rows = (body: number, width: number, ...tail: number[]) => [
    ...Array.from({ length: body }, () => width),
    ...tail,
  ];

  it('rests a flat-bottomed piece on its lowest row', () => {
    expect(paintedUndersideInset(rows(100, 60))).toBe(0);
    expect(paintedUndersideInset([])).toBe(0);
    expect(paintedUndersideInset([0, 0, 0])).toBe(0);
  });

  it('leaves a tapered front edge below the underside', () => {
    // A base 100 wide whose last six rows narrow to a point.
    expect(paintedUndersideInset(rows(100, 100, 90, 70, 50, 40, 20, 8))).toBe(3);
  });

  it('counts empty rows under the piece', () => {
    expect(paintedUndersideInset(rows(100, 100, 40, 0, 0))).toBe(3);
  });

  it('leaves a short peg under a base, but stands a long leg on its end', () => {
    // A post 13 wide on a base 60 wide with a 6-row peg 15 wide below it.
    const post = [...rows(150, 13), ...rows(20, 60), ...rows(6, 15)];
    expect(paintedUndersideInset(post)).toBe(6);
    // The same base far up a long leg: the leg's own end is the underside.
    const leg = [...rows(20, 60), ...rows(80, 15)];
    expect(paintedUndersideInset(leg)).toBe(0);
  });

  it('moves the draw rect down by the underside and the ground overlap', () => {
    const stood = standPaintedFixture({ x: 4, y: 10, w: 30, h: 40 }, 0.05);
    expect(stood).toEqual({ x: 4, y: 14, w: 30, h: 40 });
  });

  it('reads nothing where there is no canvas to read from', () => {
    expect(paintedUndersideShare(image(192))).toBe(0);
  });
});

describe('a painted coin turning', () => {
  const half = Math.PI / 5.5;

  it('faces front, goes edge-on, then comes back mirrored', () => {
    expect(paintedCoinTurn(0)).toMatchObject({ width: 1, flip: false, rim: 0 });
    const edge = paintedCoinTurn(half / 2);
    expect(edge.width).toBeCloseTo(0.08);
    expect(edge.rim).toBeCloseTo(1);
    const back = paintedCoinTurn(half);
    expect(back.width).toBeCloseTo(1);
    expect(back.flip).toBe(true);
    expect(paintedCoinTurn(2 * half - 0.01).flip).toBe(false);
  });

  it('keeps the face on the side of the rim nearest the viewer', () => {
    // Front face turning away to the right, then the back face coming round
    // from the left: the face changes sides exactly when it is edge-on.
    expect(paintedCoinTurn(half * 0.25).lead).toBe(1);
    expect(paintedCoinTurn(half * 0.75).lead).toBe(-1);
    expect(paintedCoinTurn(half * 1.25).lead).toBe(1);
    expect(paintedCoinTurn(half * 1.75).lead).toBe(-1);
  });

  it('draws the rim behind the face, then shades the turned face', () => {
    const drawn: Array<{ image: unknown; x: number; w: number; alpha: number }> = [];
    let shift = 0;
    const ctx = {
      globalAlpha: 1,
      save() {},
      restore() {
        shift = 0;
      },
      translate(x: number) {
        shift = x;
      },
      scale() {},
      drawImage(image: unknown, x: number, _y: number, w: number) {
        drawn.push({ image, x: shift + x + w / 2, w, alpha: this.globalAlpha });
      },
    };
    const sprite = image(96);
    const shade = image(96);
    const turn = { width: 0.5, flip: false, rim: 1, lead: 1 as const };
    drawPaintedCoin(ctx as never, sprite, shade, { x: 0, y: 0, w: 12, h: 12 }, turn);
    const depth = 12 * PAINTED_COIN_DEPTH;
    const faceAt = drawn.findIndex((d) => d.image === sprite);
    expect(faceAt).toBeGreaterThan(1);
    expect(drawn.slice(0, faceAt).every((d) => d.image === shade && d.alpha === 1)).toBe(true);
    expect(drawn[0]!.x).toBeCloseTo(6 - depth / 2);
    expect(drawn[faceAt]!.x).toBeCloseTo(6 + depth / 2);
    expect(drawn[faceAt]!.w).toBeCloseTo(6);
    expect(drawn.at(-1)!.image).toBe(shade);
    expect(drawn.at(-1)!.alpha).toBeLessThan(1);
    expect(ctx.globalAlpha).toBe(1);

    // Without a darkened copy it is a flat card: one draw, centred.
    drawn.length = 0;
    drawPaintedCoin(ctx as never, sprite, null, { x: 0, y: 0, w: 12, h: 12 }, turn);
    expect(drawn).toEqual([{ image: sprite, x: 6, w: 6, alpha: 1 }]);
  });
});
