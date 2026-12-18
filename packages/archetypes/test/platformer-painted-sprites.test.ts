// A generated sprite stored larger than its pixel-art canvas is painted art
// (platformer2's `spriteStyle: painted`) and is drawn smoothed; pixel art
// keeps the context's own setting.
import { describe, expect, it } from 'vitest';
import {
  PIXEL_SPRITE_PX,
  drawGeneratedSprite,
  isPaintedSprite,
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
