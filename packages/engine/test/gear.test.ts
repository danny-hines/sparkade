// A gear that turns under a light that stays: which frame is shown at an
// angle, and what each frame is mixed from.
import { describe, expect, it } from 'vitest';
import { GEAR_FRAMES, gearFrameAt, gearMix } from '../src/gear';

const TEETH = 8;
const TOOTH = (Math.PI * 2) / TEETH;
const frames = Array.from({ length: GEAR_FRAMES }, (_, frame) => frame);

describe('a turning gear', () => {
  it('has its teeth where the angle puts them, either way round and after any time', () => {
    for (const angle of [0, 0.01, 0.4, TOOTH, 1, 5, 1234.5, -0.01, -0.4, -TOOTH, -7, -987.6]) {
      const { frame, rest } = gearFrameAt(angle, TEETH);
      expect(frames).toContain(frame);
      // A whole number of teeth away from the angle asked for.
      const teeth = (angle - ((frame / GEAR_FRAMES) * TOOTH + rest)) / TOOTH;
      expect(teeth).toBeCloseTo(Math.round(teeth), 6);
    }
  });

  it('never turns its light by more than half a frame', () => {
    for (let angle = -3; angle < 3; angle += 0.0137)
      expect(Math.abs(gearFrameAt(angle, TEETH).rest)).toBeLessThanOrEqual(
        TOOTH / GEAR_FRAMES / 2 + 1e-9,
      );
  });

  it('mixes every frame from two that lie a tooth apart, with the light where it was', () => {
    for (const frame of frames) {
      const [on, back] = gearMix(frame);
      expect(on!.turn - back!.turn).toBeCloseTo(1, 9);
      expect(on!.weight + back!.weight).toBeCloseTo(1, 9);
      expect(on!.turn * on!.weight + back!.turn * back!.weight).toBeCloseTo(0, 9);
    }
  });
});
