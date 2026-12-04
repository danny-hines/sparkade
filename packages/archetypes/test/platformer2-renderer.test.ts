// Where the sheet hero renderer puts a cell, measured against a fixture whose
// anchor is off-centre and whose baseline sits above the cell bottom, so a
// renderer that used width / 2 or the cell height instead would fail.
import { describe, expect, it } from 'vitest';
import type { PlatformerHeroState } from '../src/platformer/game';
import type { HeroManifest } from '../src/platformer2/manifest';
import { createSheetHeroRenderer } from '../src/platformer2/renderer';

const FRAME = { width: 40, height: 50, anchorX: 14, baseline: 44 };

const anim = (row: number, frames: number, frameMs = 100, loop = true) => ({
  row,
  frames,
  frameMs,
  loop,
});

/** Rows deliberately out of the order the animations are listed in. */
const MANIFEST: HeroManifest = {
  version: 1,
  id: 'off-centre',
  frame: FRAME,
  standingHeight: 30,
  scales: [1, 2, 3],
  animations: {
    run: anim(0, 6),
    jump: anim(1, 4, 100, false),
    idle: anim(2, 1, 1000),
    attack: anim(4, 5, 100, false),
    shoot: anim(3, 1, 1000),
  },
  // Given, so nothing is measured from the (fake) sheet.
  runCycle: 80,
};

const SHEET = { width: 6 * 40 * 3, height: 5 * 50 * 3 } as unknown as CanvasImageSource;

// The hero's feet in world units, and a camera, chosen so the feet land on a
// whole canvas pixel at every pixels-per-world used here (no snapping).
const FEET = { x: 100, y: 200 };
const CAM = { x: 10, y: 20 };
const FEET_ON_SCREEN = { x: FEET.x - CAM.x, y: FEET.y - CAM.y };

const hero = (patch: Partial<PlatformerHeroState> = {}): PlatformerHeroState => ({
  feetX: FEET.x,
  feetY: FEET.y,
  standingHeight: 30,
  vx: 0,
  vy: 0,
  onGround: true,
  moving: false,
  facing: 1,
  meleeT: 0,
  shotPoseT: 0,
  charge: 0,
  pixelsPerWorld: 2,
  ...patch,
});

type Matrix = [number, number, number, number, number, number];
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];
const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];

interface Drawn {
  /** Source cell in sheet pixels. */
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  /** The destination rectangle after the context's transform, in the
   * coordinates draw() was handed (world units relative to the camera). */
  left: number;
  right: number;
  top: number;
  bottom: number;
  /** True when the cell is drawn flipped left to right. */
  mirrored: boolean;
  /** Maps a destination point (before the transform) to where it lands. */
  place: (x: number, y: number) => { x: number; y: number };
  dx: number;
  dy: number;
}

/** A context that tracks the transform and records every 9-argument
 * drawImage as the rectangle it actually covers. */
function trackingContext() {
  let matrix: Matrix = IDENTITY;
  const stack: Matrix[] = [];
  const drawn: Drawn[] = [];
  const ctx = {
    save: () => void stack.push(matrix),
    restore: () => void (matrix = stack.pop() ?? IDENTITY),
    translate: (x: number, y: number) => void (matrix = multiply(matrix, [1, 0, 0, 1, x, y])),
    scale: (x: number, y: number) => void (matrix = multiply(matrix, [x, 0, 0, y, 0, 0])),
    transform: (...m: Matrix) => void (matrix = multiply(matrix, m)),
    setTransform: (...m: Matrix) => void (matrix = m),
    resetTransform: () => void (matrix = IDENTITY),
    getImageData: () => {
      throw new Error('the renderer must not read pixels');
    },
    drawImage: (...args: unknown[]) => {
      expect(args).toHaveLength(9);
      const [, sx, sy, sw, sh, dx, dy, dw, dh] = args as number[];
      const m = matrix;
      const place = (x: number, y: number) => ({
        x: m[0] * x + m[2] * y + m[4],
        y: m[1] * x + m[3] * y + m[5],
      });
      const a = place(dx!, dy!);
      const b = place(dx! + dw!, dy! + dh!);
      drawn.push({
        sx: sx!,
        sy: sy!,
        sw: sw!,
        sh: sh!,
        left: Math.min(a.x, b.x),
        right: Math.max(a.x, b.x),
        top: Math.min(a.y, b.y),
        bottom: Math.max(a.y, b.y),
        mirrored: m[0] * dw! < 0,
        place,
        dx: dx!,
        dy: dy!,
      });
    },
  } as unknown as CanvasRenderingContext2D;
  return { ctx, drawn };
}

function drawOnce(scale: number, state: PlatformerHeroState, steps: PlatformerHeroState[] = []) {
  const renderer = createSheetHeroRenderer({ manifest: MANIFEST, sheet: SHEET, scale });
  for (const s of steps) renderer.step(s, 0.1);
  const { ctx, drawn } = trackingContext();
  renderer.draw(ctx, state, CAM.x, CAM.y);
  expect(drawn).toHaveLength(1);
  return { renderer, drawn: drawn[0]! };
}

// Sheet scale and canvas pixels per world unit: one canvas pixel per sheet
// pixel at 1/2, and other ratios, so the anchor arithmetic is not hidden by a
// factor of one.
const CASES = [
  { scale: 1, ppw: 2 },
  { scale: 2, ppw: 2 },
  { scale: 3, ppw: 2 },
  { scale: 2, ppw: 4 },
];

describe('sheet hero renderer placement (off-centre anchor)', () => {
  for (const { scale, ppw } of CASES) {
    // One sheet pixel at `scale` covers scale / ppw world units on the canvas.
    const unit = scale / ppw;

    it(`facing right at sheet scale ${scale}, ${ppw} px per world: anchor column on the feet, baseline row bottom on the ground`, () => {
      const { drawn } = drawOnce(scale, hero({ pixelsPerWorld: ppw }));
      expect(drawn.mirrored).toBe(false);
      // The whole cell, at the drawn scale.
      expect(drawn.sw).toBe(FRAME.width * scale);
      expect(drawn.sh).toBe(FRAME.height * scale);
      expect(drawn.right - drawn.left).toBeCloseTo(FRAME.width * unit, 9);
      expect(drawn.bottom - drawn.top).toBeCloseTo(FRAME.height * unit, 9);
      // 14 sheet px of the cell lie left of the feet, 26 right of them.
      expect(drawn.left).toBeCloseTo(FEET_ON_SCREEN.x - FRAME.anchorX * unit, 9);
      expect(drawn.right).toBeCloseTo(FEET_ON_SCREEN.x + (FRAME.width - FRAME.anchorX) * unit, 9);
      // Rows 0..44 (45 rows) stand above the ground; 5 rows hang below it.
      expect(drawn.top).toBeCloseTo(FEET_ON_SCREEN.y - (FRAME.baseline + 1) * unit, 9);
      expect(drawn.bottom).toBeCloseTo(
        FEET_ON_SCREEN.y + (FRAME.height - FRAME.baseline - 1) * unit,
        9,
      );
    });

    it(`facing left at sheet scale ${scale}, ${ppw} px per world: mirrored about the anchor, feet on the same x`, () => {
      const right = drawOnce(scale, hero({ pixelsPerWorld: ppw })).drawn;
      const { drawn } = drawOnce(scale, hero({ pixelsPerWorld: ppw, facing: -1 }));
      expect(drawn.mirrored).toBe(true);
      // Same cell as facing right.
      expect([drawn.sx, drawn.sy, drawn.sw, drawn.sh]).toEqual([
        right.sx,
        right.sy,
        right.sw,
        right.sh,
      ]);
      // The anchor column lands on the same world x as when facing right...
      const anchor = drawn.place(drawn.dx + FRAME.anchorX * unit, drawn.dy);
      expect(anchor.x).toBeCloseTo(FEET_ON_SCREEN.x, 9);
      // ...and the cell is reflected about it: the 26 px side is now on the left.
      expect(drawn.left).toBeCloseTo(FEET_ON_SCREEN.x - (FRAME.width - FRAME.anchorX) * unit, 9);
      expect(drawn.right).toBeCloseTo(FEET_ON_SCREEN.x + FRAME.anchorX * unit, 9);
      // Mirroring never moves the cell vertically.
      expect(drawn.top).toBeCloseTo(right.top, 9);
      expect(drawn.bottom).toBeCloseTo(right.bottom, 9);
    });
  }
});

describe('sheet hero renderer source cell', () => {
  for (const scale of [1, 3]) {
    const cellW = FRAME.width * scale;
    const cellH = FRAME.height * scale;

    it(`at sheet scale ${scale}, attack frame 2 comes from row 4, column 2`, () => {
      const attacking = hero({ meleeT: 0.5 });
      // The first step starts the attack at 0 s; two more 0.1 s steps reach
      // frame 2 at 100 ms a frame.
      const { renderer, drawn } = drawOnce(scale, attacking, [attacking, attacking, attacking]);
      expect(renderer.current).toEqual({ animation: 'attack', frame: 2 });
      expect([drawn.sx, drawn.sy, drawn.sw, drawn.sh]).toEqual([
        2 * cellW,
        4 * cellH,
        cellW,
        cellH,
      ]);
    });

    it(`at sheet scale ${scale}, the source column follows the frame and the row follows the animation`, () => {
      // On the way up, past the push-off: the rise pose, frame 1 of 4.
      const jumping = hero({ onGround: false, vy: -200 });
      const risen = hero({ onGround: false, vy: -200, feetY: FEET.y - 20 });
      const { renderer, drawn } = drawOnce(scale, jumping, [hero(), risen]);
      expect(renderer.current).toEqual({ animation: 'jump', frame: 1 });
      expect([drawn.sx, drawn.sy]).toEqual([1 * cellW, 1 * cellH]);

      const standing = drawOnce(scale, hero(), [hero()]);
      expect(standing.renderer.current).toEqual({ animation: 'idle', frame: 0 });
      expect([standing.drawn.sx, standing.drawn.sy]).toEqual([0, 2 * cellH]);
    });

    it(`at sheet scale ${scale}, a missing animation draws its fallback's row`, () => {
      // No run-shoot in the fixture: it plays the run row (row 0).
      const firing = hero({ moving: true, shotPoseT: 0.3 });
      const { renderer, drawn } = drawOnce(scale, firing, [firing]);
      expect(renderer.current.animation).toBe('run');
      expect(drawn.sy).toBe(0);
      expect(drawn.sx).toBe(renderer.current.frame * cellW);
      // Shoot is present: its own row.
      const still = hero({ shotPoseT: 0.3 });
      const shoot = drawOnce(scale, still, [still]);
      expect(shoot.renderer.current).toEqual({ animation: 'shoot', frame: 0 });
      expect([shoot.drawn.sx, shoot.drawn.sy]).toEqual([0, 3 * cellH]);
    });
  }
});
