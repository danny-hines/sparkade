// The hangar's own art. It is painted once by scripts/hangar-art.mts and ships
// with the shell, which loads it and hands it over: the hangar itself fetches
// nothing. What is made here from those pictures is made once, when it opens.
import type { RoomPicture } from '../loading-room/art';
import { shipOutline } from '../hshooter2/ship';
import { ROLL_FRAMES, type ShooterRollSheet } from '../shooter/flight';
import type { Point } from './arms';
import { BAY, SIDE_BAY, SIM, SIM_SHIP_H, SIM_SHIP_W } from './layout';
import type { TargetKind } from './sim';
import type { HangarHull } from './state';

/** Canvas pixels per world unit. */
export const HANGAR_PX = 2;

/** A part of the arm; `joint` is where it turns, in its own pixels. */
export interface ArmPart extends RoomPicture {
  joint: Point;
}
export const ARM_PART_NAMES = ['upper', 'fore', 'torch', 'carriage'] as const;
export type ArmPartName = (typeof ARM_PART_NAMES)[number];
export const TARGET_KINDS: readonly TargetKind[] = [
  'bullseye',
  'balloon',
  'drone',
  'rock',
  'guard',
  'star',
];

export interface HangarArt {
  /** The launch bay, as large as the screen. */
  bay: RoomPicture;
  /** What is outside, as large as the doors. */
  sky: RoomPicture;
  /** The desk with its two monitors, from `top` (world units) down. */
  desk: RoomPicture & { top: number };
  /** The sea under the practice flight; its bottom runs into its top. */
  range: RoomPicture;
  /** The bare frame, as large as it stands on the pad. */
  frame: RoomPicture;
  arm: Readonly<Record<ArmPartName, ArmPart>>;
  targets: Readonly<Record<TargetKind, RoomPicture>>;
  /** The practice ship, level to upside down. */
  trainer: ShooterRollSheet;
}
/** The same hangar for a ship that is flown from the side: its frame lies
 * across the pad, and the practice flight is over a sky that goes by to the
 * left; the sky's right edge runs into its left one. */
export interface SideHangarArt extends Omit<HangarArt, 'trainer'> {
  /** The practice ship, nose right. */
  trainer: RoomPicture;
}

function canvasOf(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  return [canvas, ctx];
}

/** Where a ship stands: its middle, its foot and the most it may take. */
type Berth = Pick<typeof BAY | typeof SIDE_BAY, 'x' | 'foot' | 'w' | 'h'>;

/** A painted ship at the size it stands on the pad. */
export function standingShip({ image, width, height }: RoomPicture, bay: Berth = BAY): RoomPicture {
  const fit = Math.min((bay.w * HANGAR_PX) / width, (bay.h * HANGAR_PX) / height);
  const [canvas, ctx] = canvasOf(width * fit, height * fit);
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  return { image: canvas, width: canvas.width, height: canvas.height };
}

/** Where a standing hull is solid, a few units apart: where the arms weld. */
export function hullOf({ image, width, height }: RoomPicture, bay: Berth = BAY): HangarHull {
  const step = 3 * HANGAR_PX;
  const [canvas, ctx] = canvasOf(width / step, height / step);
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const spots: Point[] = [];
  for (let y = 0; y < canvas.height; y++)
    for (let x = 0; x < canvas.width; x++)
      if (data[(y * canvas.width + x) * 4 + 3]! > 110)
        spots.push({
          x: bay.x + ((x + 0.5) / canvas.width - 0.5) * (width / HANGAR_PX),
          y: bay.foot - (1 - (y + 0.5) / canvas.height) * (height / HANGAR_PX),
        });
  return { spots, top: bay.foot - height / HANGAR_PX };
}

/** A ship seen from the side: as it stands on the pad, as it is flown on the
 * practice monitor, and where on it the engine is, in parts of its size from
 * its middle. */
export interface SideShipPictures {
  standing: RoomPicture;
  small: RoomPicture;
  stern: Point;
}
export function sideShip(picture: RoomPicture): SideShipPictures {
  const standing = standingShip(picture, SIDE_BAY);
  const { width, height } = standing;
  const [look, ctx] = canvasOf(width / 2, height / 2);
  ctx.drawImage(standing.image, 0, 0, look.width, look.height);
  const { data } = ctx.getImageData(0, 0, look.width, look.height);
  const { stern } = shipOutline(data, look.width, look.height);
  // No taller than half its length, whatever its shape.
  const fit = Math.min(SIM_SHIP_W / width, SIM_SHIP_W / 2 / height) * HANGAR_PX;
  const [small, on] = canvasOf(width * fit, height * fit);
  on.drawImage(picture.image, 0, 0, small.width, small.height);
  return { standing, small: { image: small, width: small.width, height: small.height }, stern };
}

/** The game's own ship at the size of the practice monitor's. The empty rows
 * of its frames are not part of its height. */
export function practiceSheet({ image, frameWidth, frameHeight }: ShooterRollSheet): {
  sheet: ShooterRollSheet;
  /** Its first frame alone, cut to what is painted: the ship, level. */
  level: RoomPicture;
} {
  const [first, look] = canvasOf(frameWidth, frameHeight);
  look.drawImage(image, 0, 0, frameWidth, frameHeight, 0, 0, frameWidth, frameHeight);
  const { data } = look.getImageData(0, 0, first.width, first.height);
  let [left, top, right, bottom] = [first.width, first.height, 0, 0];
  for (let y = 0; y < first.height; y++)
    for (let x = 0; x < first.width; x++)
      if (data[(y * first.width + x) * 4 + 3]! > 100) {
        left = Math.min(left, x);
        right = Math.max(right, x + 1);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y + 1);
      }
  if (right <= left) throw new Error('The ship is empty');
  const [w, h] = [right - left, bottom - top];
  const [level, cut] = canvasOf(w, h);
  cut.drawImage(first, left, top, w, h, 0, 0, w, h);
  const shrink = (SIM_SHIP_H * HANGAR_PX) / h;
  const fw = Math.round(frameWidth * shrink);
  const fh = Math.round(frameHeight * shrink);
  const [sheet, ctx] = canvasOf(fw * ROLL_FRAMES, fh);
  for (let frame = 0; frame < ROLL_FRAMES; frame++)
    ctx.drawImage(image, frame * frameWidth, 0, frameWidth, frameHeight, frame * fw, 0, fw, fh);
  return {
    sheet: { image: sheet, frameWidth: fw, frameHeight: fh },
    level: { image: level, width: w, height: h },
  };
}

/** The frame as a drawing in one colour: the plan of a ship nobody has seen
 * yet, for the news monitor until there is news. */
export function blueprint({ image, width, height }: RoomPicture, color: string): HTMLCanvasElement {
  const [canvas, ctx] = canvasOf(width * 0.4, height * 0.4);
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  ctx.globalCompositeOperation = 'source-atop';
  ctx.globalAlpha = 0.86;
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  return canvas;
}

/** What lies over a monitor's picture: its fine lines, darker corners and the
 * shine of its glass. */
export function monitorGlass(): HTMLCanvasElement {
  const [canvas, ctx] = canvasOf(SIM.w * HANGAR_PX, SIM.h * HANGAR_PX);
  const { width, height } = canvas;
  ctx.fillStyle = 'rgba(0, 8, 14, 0.17)';
  for (let y = 0; y < height; y += 4) ctx.fillRect(0, y, width, 1);
  const dark = ctx.createRadialGradient(
    width / 2,
    height / 2,
    height * 0.42,
    width / 2,
    height / 2,
    height * 0.78,
  );
  dark.addColorStop(0, 'rgba(0, 6, 12, 0)');
  dark.addColorStop(1, 'rgba(0, 6, 12, 0.62)');
  ctx.fillStyle = dark;
  ctx.fillRect(0, 0, width, height);
  const shine = ctx.createLinearGradient(0, 0, width * 0.5, height * 0.5);
  shine.addColorStop(0, 'rgba(190, 230, 255, 0.16)');
  shine.addColorStop(1, 'rgba(190, 230, 255, 0)');
  ctx.fillStyle = shine;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(width * 0.62, 0);
  ctx.quadraticCurveTo(width * 0.2, height * 0.16, 0, height * 0.62);
  ctx.fill();
  return canvas;
}

/** A jet of flame pointing down, white at its top. */
export function jetFlame(): HTMLCanvasElement {
  const [canvas, ctx] = canvasOf(48, 128);
  const fire = ctx.createLinearGradient(0, 0, 0, 128);
  fire.addColorStop(0, 'rgba(255, 255, 255, 1)');
  fire.addColorStop(0.22, 'rgba(255, 232, 150, 0.95)');
  fire.addColorStop(0.55, 'rgba(255, 150, 50, 0.7)');
  fire.addColorStop(1, 'rgba(230, 70, 30, 0)');
  for (const [half, alpha] of [
    [22, 0.35],
    [15, 0.6],
    [8, 1],
  ] as const) {
    ctx.globalAlpha = alpha;
    ctx.fillStyle = fire;
    ctx.beginPath();
    ctx.moveTo(24 - half * 0.6, 0);
    ctx.quadraticCurveTo(24 - half * 1.3, 44, 24, 126);
    ctx.quadraticCurveTo(24 + half * 1.3, 44, 24 + half * 0.6, 0);
    ctx.fill();
  }
  return canvas;
}
