// The room's own art. It is painted once by scripts/loading-room-art.mts and
// ships with the shell, which loads it and hands it over: the room itself
// fetches nothing.
import { paintedTerrainCuts } from '../platformer/painted-terrain';
import type { HeroCharacter } from '../platformer2/manifest';

/** Canvas pixels per world unit in the room's pictures: its own zoom. */
export const ROOM_ART_SCALE = 4;

/** Everything in the room that moves, turns or changes. */
export const ROOM_PROPS = [
  'cog',
  'duck',
  'spring',
  'cube',
  'nut',
  'record',
  'plan',
  'pad',
  'button',
  'buttonDown',
  'lift',
  'lampGreen',
  'door',
  'nozzle',
  'scrapHead',
  'scrapChest',
  'scrapArm',
  'scrapShoulder',
  'scrapThigh',
  'scrapBoot',
  'scrapMiddle',
  'scrapCog',
] as const;
export type RoomProp = (typeof ROOM_PROPS)[number];

export interface RoomPicture {
  image: CanvasImageSource;
  width: number;
  height: number;
}

/** A wide picture as upright strips, side by side. A Pi 3's GPU holds nothing
 * wider than 2048 pixels, and is slow to draw from a picture that is. */
export interface RoomPlate {
  width: number;
  height: number;
  strips: readonly { image: CanvasImageSource; x: number; w: number }[];
}

export function cutRoomPlate({ image, width, height }: RoomPicture): RoomPlate {
  return {
    width,
    height,
    strips: paintedTerrainCuts(width, 1).map(({ col: x, cols: w }) => {
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = height;
      canvas.getContext('2d')!.drawImage(image, x, 0, w, height, 0, 0, w, height);
      return { image: canvas, x, w };
    }),
  };
}

export interface RoomArt {
  /** The workshop's far wall; it moves more slowly than the room. */
  hall: RoomPlate;
  /** The machine, belt, pipe, tank, shelves and walls, as large as the level. */
  room: RoomPlate;
  /** The shine of the pipe and the tank, laid over what is inside them, and
   * where it goes (world units). */
  glass: RoomPicture & { x: number; y: number };
  props: Readonly<Record<RoomProp, RoomPicture>>;
  /** Who the player is until their own hero is ready. */
  robot: HeroCharacter;
}

/** A soft round light in one colour, made once per colour. */
const glows = new Map<string, HTMLCanvasElement>();
export function softGlow(color: string): HTMLCanvasElement {
  const known = glows.get(color);
  if (known) return known;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const light = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  light.addColorStop(0, color);
  light.addColorStop(0.35, `${color}88`);
  light.addColorStop(1, `${color}00`);
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, 128, 128);
  glows.set(color, canvas);
  return canvas;
}

/** Light that is strongest at the bottom, in one colour, to be stretched. */
const rises = new Map<string, HTMLCanvasElement>();
export function risingLight(color: string): HTMLCanvasElement {
  const known = rises.get(color);
  if (known) return known;
  const canvas = document.createElement('canvas');
  canvas.width = 4;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const light = ctx.createLinearGradient(0, 0, 0, 128);
  light.addColorStop(0, `${color}1c`);
  light.addColorStop(0.45, `${color}50`);
  light.addColorStop(1, `${color}d8`);
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, 4, 128);
  rises.set(color, canvas);
  return canvas;
}
