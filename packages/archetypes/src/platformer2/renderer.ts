// Draws the platformer hero from one composited character sheet: one
// drawImage per frame (plus a mirror transform when facing left), no pixel
// reads. Frames advance only from the fixed game step.
import type { PlatformerHeroRenderer, PlatformerHeroState } from '../platformer/game';
import { advanceHeroClock, heroFrameIndex, pickHeroAnimation, type HeroClock } from './animation';
import { heroAnimationSpec, type HeroCharacter } from './manifest';

export interface SheetHeroRenderer extends PlatformerHeroRenderer {
  /** The animation and frame the next draw shows (for tests and captures). */
  readonly current: { animation: string; frame: number };
}

export function createSheetHeroRenderer(character: HeroCharacter): SheetHeroRenderer {
  const { manifest, scale } = character;
  let sheet: CanvasImageSource | null = null;
  if (character.sheet instanceof Promise)
    void character.sheet.then((image) => (sheet = image)).catch(() => undefined);
  else sheet = character.sheet;
  let clock: HeroClock = { animation: 'idle', elapsed: 0 };
  const current = () => {
    const { name, spec } = heroAnimationSpec(manifest, clock.animation);
    return { animation: name, spec, frame: heroFrameIndex(clock.elapsed, spec) };
  };
  return {
    get current() {
      const { animation, frame } = current();
      return { animation, frame };
    },
    step(state: PlatformerHeroState, dt: number) {
      clock = advanceHeroClock(clock, pickHeroAnimation(state), dt);
    },
    draw(ctx: CanvasRenderingContext2D, state: PlatformerHeroState, camX: number, camY: number) {
      if (!sheet) return;
      const { spec, frame } = current();
      const ppw = state.pixelsPerWorld;
      const cellW = manifest.frame.width * scale;
      const cellH = manifest.frame.height * scale;
      // Snap the feet to a canvas pixel so sheet pixels land on canvas pixels.
      const feetX = Math.round((state.feetX - camX) * ppw) / ppw;
      const feetY = Math.round((state.feetY - camY) * ppw) / ppw;
      const x = feetX - (manifest.frame.anchorX * scale) / ppw;
      const y = feetY - ((manifest.frame.baseline + 1) * scale) / ppw;
      const sx = frame * cellW;
      const sy = spec.row * cellH;
      if (state.facing >= 0) {
        ctx.drawImage(sheet, sx, sy, cellW, cellH, x, y, cellW / ppw, cellH / ppw);
        return;
      }
      // Mirror about the body's own middle (the anchor column).
      ctx.save();
      ctx.translate(feetX * 2, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(sheet, sx, sy, cellW, cellH, x, y, cellW / ppw, cellH / ppw);
      ctx.restore();
    },
  };
}
