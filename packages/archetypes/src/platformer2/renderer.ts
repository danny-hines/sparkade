// Draws the platformer hero from one composited character sheet: one
// drawImage per frame (plus a mirror transform when facing left), no pixel
// reads during play. Frames advance only from the fixed game step: the run by
// the ground the hero covers, the jump by where the hero is in the arc,
// everything else by game time.
//
// The library stores every jump frame feet-on-baseline and records how high
// the feet were in the clip as `lift` (body.json). The game's own physics
// moves the hero, so lift is not applied here: every frame's feet sit on the
// hero's feet, and no frame jumps up or down against them.
import type { PlatformerHeroRenderer, PlatformerHeroState } from '../platformer/game';
import {
  advanceHeroClock,
  advanceJumpArc,
  heroFrame,
  HERO_CLOCK_START,
  JUMP_ARC_START,
  pickHeroAnimation,
  type HeroClock,
  type JumpArc,
} from './animation';
import { heroAnimationSpec, type HeroCharacter } from './manifest';
import { heroRunCycle, measureHeroRunCycle } from './stride';

export interface SheetHeroRenderer extends PlatformerHeroRenderer {
  /** The animation and frame the next draw shows (for tests and captures). */
  readonly current: { animation: string; frame: number };
  /** Ground one run cycle covers, in sheet pixels at scale 1. */
  readonly runCycle: number;
  /** The fist of the frame `step(state, dt)` would show next, in world
   * units; null when that frame has none (see PlatformerHeroRenderer). */
  muzzle(state: PlatformerHeroState, dt: number): { x: number; y: number } | null;
}

export function createSheetHeroRenderer(character: HeroCharacter): SheetHeroRenderer {
  const { manifest, scale } = character;
  let sheet: CanvasImageSource | null = null;
  if (character.sheet instanceof Promise)
    void character.sheet.then((image) => (sheet = image)).catch(() => undefined);
  else sheet = character.sheet;
  // Fixed before the first step, so the run is the same however late a
  // pending sheet arrives: the manifest's value, a one-off measurement of a
  // sheet that is already loaded, or the default for the body's height.
  const runCycle = heroRunCycle(
    manifest,
    manifest.runCycle === undefined && sheet ? measureHeroRunCycle(sheet, manifest, scale) : null,
  );
  let clock: HeroClock = HERO_CLOCK_START;
  let arc: JumpArc = JUMP_ARC_START;
  // The attack's frame comes from the game's own attack timer.
  let meleeT = 0;
  const frameOf = (shown: { clock: HeroClock; arc: JumpArc; meleeT: number }) => {
    const { name, spec } = heroAnimationSpec(manifest, shown.clock.animation);
    return {
      animation: name,
      spec,
      frame: heroFrame(shown.clock, shown.arc, name, spec, shown.meleeT),
    };
  };
  const current = () => frameOf({ clock, arc, meleeT });
  // One fixed step from the current clock and arc, without keeping it: what
  // `step` stores, and what `muzzle` looks at before the step happens.
  const advance = (state: PlatformerHeroState, dt: number) => {
    // One sheet pixel at scale 1 is `scale` canvas pixels, 1 / ppw world each.
    const cycleWorld = (runCycle * scale) / state.pixelsPerWorld;
    const cycles = (Math.abs(state.vx) * dt) / cycleWorld;
    const nextArc = advanceJumpArc(arc, state, dt);
    const landing = state.onGround && nextArc.phase !== null;
    return {
      arc: nextArc,
      meleeT: state.meleeT,
      clock: advanceHeroClock(clock, pickHeroAnimation({ ...state, landing }), dt, cycles),
    };
  };
  return {
    get current() {
      const { animation, frame } = current();
      return { animation, frame };
    },
    runCycle,
    step(state: PlatformerHeroState, dt: number) {
      ({ clock, arc, meleeT } = advance(state, dt));
    },
    muzzle(state: PlatformerHeroState, dt: number) {
      // The frame this step will draw, not the one on screen from the last.
      const { spec, frame } = frameOf(advance(state, dt));
      const fist = spec.fist?.[frame];
      if (!fist) return null;
      // The draw below, without the pixel snap: the anchor column on the
      // feet, the bottom of the baseline row on the ground, mirrored about
      // the feet when facing left.
      const ppw = state.pixelsPerWorld;
      const dx = ((fist.x - manifest.frame.anchorX) * scale) / ppw;
      return {
        x: state.feetX + (state.facing >= 0 ? dx : -dx),
        y: state.feetY - ((manifest.frame.baseline + 1 - fist.y) * scale) / ppw,
      };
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
