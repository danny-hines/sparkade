// V2 vertical shooter flight: the ship leans into a turn, and two quick taps
// left or right roll it over in that direction. The roll carries the ship
// sideways, shots pass through it, and it cannot fire until it is level again.
//
// The ship is drawn from nine pictures, level to upside down, as it turns to
// its right (its right wing dipping first). The other half of a roll, and
// everything to the left, are the same pictures mirrored.
import type { InputSnapshot } from '@sparkade/engine';

export interface ShooterRollSheet {
  image: CanvasImageSource;
  /** One frame, in canvas pixels; nine lie side by side. */
  frameWidth: number;
  frameHeight: number;
}

export const ROLL_FRAMES = 9;
/** How far the ship leans at full sideways speed, in degrees. */
export const LEAN_DEG = 45;
/** Seconds to lean about two thirds of the way. */
const LEAN_TIME = 0.07;
/** The second tap must start within this long of the first, in seconds. */
export const DOUBLE_TAP_S = 0.25;
export const ROLL_S = 0.45;
/** World units a roll carries the ship. */
export const ROLL_DISTANCE = 96;
/** Seconds from the end of a roll until the next may start. */
export const ROLL_REST_S = 0.8;

/** The frame that shows the ship turned `deg` to its right (negative: left). */
export function rollFrame(deg: number): { frame: number; mirror: boolean } {
  const turn = ((deg % 360) + 360) % 360;
  const mirror = turn > 180;
  const frame = Math.round((mirror ? 360 - turn : turn) / (180 / (ROLL_FRAMES - 1)));
  return { frame, mirror: mirror && frame !== 0 && frame !== ROLL_FRAMES - 1 };
}

export class ShooterFlight {
  private lean = 0;
  private rollT = 0;
  private restT = 0;
  private tapDir = 0;
  private tapAge = Infinity;
  /** -1 or 1 while rolling, else 0. */
  rolling = 0;

  reset(): void {
    this.lean = 0;
    this.rollT = 0;
    this.restT = 0;
    this.tapAge = Infinity;
    this.rolling = 0;
  }

  /** Steps the ship's turn. Returns the direction of a roll that starts now. */
  step(dt: number, input: InputSnapshot): number {
    this.tapAge += dt;
    this.restT = Math.max(0, this.restT - dt);
    let started = 0;
    const tapped = (input.RIGHT.pressed ? 1 : 0) - (input.LEFT.pressed ? 1 : 0);
    if (tapped !== 0) {
      if (
        tapped === this.tapDir &&
        this.tapAge <= DOUBLE_TAP_S &&
        !this.rolling &&
        this.restT <= 0
      ) {
        started = tapped;
        this.rolling = tapped;
        this.rollT = 0;
        this.tapAge = Infinity;
      } else {
        this.tapDir = tapped;
        this.tapAge = 0;
      }
    }
    const steer = (input.RIGHT.held ? 1 : 0) - (input.LEFT.held ? 1 : 0);
    if (this.rolling) {
      this.rollT += dt;
      if (this.rollT >= ROLL_S) {
        // Out of the roll leaning the way the stick is held.
        this.lean = steer * LEAN_DEG * 0.6;
        this.rolling = 0;
        this.restT = ROLL_REST_S;
      }
    } else this.lean += (steer * LEAN_DEG - this.lean) * (1 - Math.exp(-dt / LEAN_TIME));
    return started;
  }

  /** Sideways speed of the roll now, in world units a second: quick away,
   * easing into level flight. */
  get rollSpeed(): number {
    if (!this.rolling) return 0;
    return this.rolling * (ROLL_DISTANCE / ROLL_S) * (1.6 - 1.2 * (this.rollT / ROLL_S));
  }

  /** How far the ship is turned to its right, in degrees. */
  get degrees(): number {
    if (!this.rolling) return this.lean;
    const t = Math.min(1, this.rollT / ROLL_S);
    // Fast over the top, a little slower as it levels out.
    return this.rolling * 360 * (1 - (1 - t) ** 1.35);
  }
}

/** Draws the ship centred on (x, y) in world units, `scale` canvas pixels to
 * a unit; `grow` larger, for a picture that is laid behind it. */
export function drawRollFrame(
  ctx: CanvasRenderingContext2D,
  sheet: ShooterRollSheet,
  deg: number,
  x: number,
  y: number,
  scale: number,
  grow = 1,
): void {
  const { frame, mirror } = rollFrame(deg);
  const w = sheet.frameWidth / scale;
  const h = sheet.frameHeight / scale;
  ctx.save();
  // Whole canvas pixels, so the painting is copied and never resampled.
  ctx.translate(Math.round(x * scale) / scale, Math.round(y * scale) / scale);
  if (mirror || grow !== 1) ctx.scale(mirror ? -grow : grow, grow);
  ctx.drawImage(
    sheet.image,
    frame * sheet.frameWidth,
    0,
    sheet.frameWidth,
    sheet.frameHeight,
    -w / 2,
    -h / 2,
    w,
    h,
  );
  ctx.restore();
}
