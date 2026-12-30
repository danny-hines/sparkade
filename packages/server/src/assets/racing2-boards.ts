// The plain grey models a racing2 game's racers are painted over: one board a
// racer, seen from behind at every angle the race shows it from. They were
// drawn once from simple 3D models and are the same for every game; five bodies
// for each way of moving, so no two racers in a game have the same outline. On
// the back of an animal those five are the riders, and each has a board on every
// animal of its kind.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { packagedRacingGuides } from '@sparkade/generation';
import {
  RACING2_WHEELED,
  type Racing2Beast,
  type Racing2Ride,
  type Racing2Sheet,
} from '@sparkade/shared';

export const RACER_BODIES = ['player', 'wing', 'barrel', 'shell', 'fin'] as const;
export type RacerBody = (typeof RACER_BODIES)[number];
/** The bodies rivals have; the player's is its own, and never a heavy one. */
export const RIVAL_BODIES = ['wing', 'barrel', 'shell', 'fin'] as const;
export type RivalBody = (typeof RIVAL_BODIES)[number];
/** What a board shows: a body, on the animal it rides where it rides one. */
export type RacerShape = RacerBody | `${RacerBody}-${Racing2Beast}`;
export const shapeOf = <B extends RacerBody>(
  body: B,
  beast?: Racing2Beast,
): B | `${B}-${Racing2Beast}` => (beast ? `${body}-${beast}` : body);
export const bodyOf = (shape: RacerShape): RacerBody => shape.split('-')[0] as RacerBody;
export const beastOf = (shape: RacerShape): Racing2Beast | undefined =>
  shape.split('-')[1] as Racing2Beast | undefined;

export interface RacerBoard {
  cols: number;
  rows: number;
  cell: readonly [w: number, h: number];
  /** What the views on it are, slowest first: heights they are seen from, leans
   * of the body, turns to the right, steps of a stride. */
  above: readonly number[];
  hangs: readonly number[];
  turns: readonly number[];
  frames: number;
  /** The part of the whole view a cell shows, -1 to 1 from its middle, y up;
   * left out, all of it. */
  window?: readonly [left: number, low: number, right: number, high: number];
  jet?: NonNullable<Racing2Sheet['jet']>;
}
export interface RacerBoards {
  half: readonly [number, number];
  mid: number;
  far: number;
  scale?: number;
  /** How many pixels a unit is wanted at on the finished sheet, the player's and
   * the rivals', where that is not the same for every game. */
  dots?: readonly [player: number, rival: number];
  boards: Partial<Record<RacerShape, RacerBoard>>;
}

const at = (name: string) => join(packagedRacingGuides(), 'racers', name);
let read: Record<Racing2Ride, RacerBoards> | null = null;
export const racerBoards = (ride: Racing2Ride): RacerBoards =>
  (read ??= JSON.parse(readFileSync(at('boards.json'), 'utf8')) as Record<
    Racing2Ride,
    RacerBoards
  >)[ride];
export function racerBoard(ride: Racing2Ride, shape: RacerShape): RacerBoard {
  const board = racerBoards(ride).boards[shape];
  if (!board) throw new Error(`there is no ${shape} to ${ride}`);
  return board;
}
/** Pixels in a unit of the model on a board. */
export function dotsOf(ride: Racing2Ride, { cell, window }: RacerBoard): number {
  const [left, , right] = window ?? [-1, 0, 1];
  return cell[0] / ((right - left) * racerBoards(ride).half[0]);
}

export const boardSize = ({ cols, rows, cell }: RacerBoard) => ({
  width: cols * cell[0],
  height: rows * cell[1],
});

/** The two colours a cut-out can be painted on. */
export const BACKS = { green: '#00ff00', magenta: '#ff00ff' } as const;
export type Back = keyof typeof BACKS;

/** The board's models cut out (raw RGBA). */
export async function boardModels(ride: Racing2Ride, shape: RacerShape) {
  const { data, info } = await sharp(at(`${ride}-${shape}.webp`))
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, w: info.width, h: info.height };
}

/** Where the wheels are on a board, and how far round each point of them lies
 * (raw RGBA; drawn from the same models as the board). Red and green are the
 * cosine and sine of the way round, from straight behind up over the top; blue
 * how far across the tread, or on the side how far out from the axle; alpha
 * says which: the tread of wheel n is 40 + 20n, its side 140 + 20n. */
export async function boardWheels(ride: Racing2Ride, shape: RacerShape) {
  if (!RACING2_WHEELED.includes(ride)) return null;
  const { data, info } = await sharp(at(`${ride}-${shape}-wheels.webp`))
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, w: info.width, h: info.height };
}

/** How high (red, over `RACING2_DEPTHS`) and how far forward (green) each point
 * of the models is, with blue where there is one (raw RGB, half the size of the
 * board), for what swims. */
export async function boardDepths(ride: Racing2Ride, shape: RacerShape) {
  if (ride !== 'swimmer') return null;
  const { data, info } = await sharp(at(`${ride}-${shape}-depths.webp`))
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, w: info.width, h: info.height };
}

/** The board as the painter is given it (PNG). `tint` colours the models, for
 * a stand-in that is not all grey. */
export async function boardPicture(
  ride: Racing2Ride,
  shape: RacerShape,
  back: Back,
  tint?: string,
): Promise<Buffer> {
  const models = sharp(at(`${ride}-${shape}.webp`));
  return sharp(await (tint ? models.tint(tint) : models).png().toBuffer())
    .flatten({ background: BACKS[back] })
    .png({ compressionLevel: 6 })
    .toBuffer();
}

// ------------------------------------------------------------ angle by angle

/** One row of a board on its own, its eleven views in three rows of four, each
 * half as large again: for an animal the painter only sees straight from behind
 * when no turned one is beside it. */
const ANGLE = { cols: 4, rows: 3, scale: 1.5 } as const;
const angleCell = ({ cell: [w, h] }: RacerBoard) =>
  [Math.round((w * ANGLE.scale) / 4) * 4, Math.round((h * ANGLE.scale) / 16) * 16] as const;
export const angleSize = (board: RacerBoard): { width: number; height: number } => {
  const [w, h] = angleCell(board);
  return { width: ANGLE.cols * w, height: ANGLE.rows * h };
};
const spotOf = (n: number, w: number, h: number) => ({
  left: (n % ANGLE.cols) * w,
  top: Math.floor(n / ANGLE.cols) * h,
});
const tile = (
  from: Buffer,
  at: { left: number; top: number },
  [w, h]: readonly [number, number],
  to: readonly [number, number],
) =>
  sharp(from)
    .extract({ ...at, width: w, height: h })
    .resize(to[0], to[1], { fit: 'fill', kernel: 'lanczos3' })
    .png({ compressionLevel: 3 })
    .toBuffer();
const plate = (width: number, height: number, background: string) =>
  sharp({ create: { width, height, channels: 3, background } });

/** A row of a board as the painter is given it (PNG). */
export async function anglePicture(
  picture: Buffer,
  board: RacerBoard,
  row: number,
  back: Back,
): Promise<Buffer> {
  const [w, h] = board.cell;
  const to = angleCell(board);
  const { width, height } = angleSize(board);
  const views = await Promise.all(
    Array.from({ length: board.cols }, async (_, n) => ({
      input: await tile(picture, { left: n * w, top: row * h }, board.cell, to),
      ...spotOf(n, ...to),
    })),
  );
  return plate(width, height, BACKS[back]).composite(views).png().toBuffer();
}
/** What was painted on that, as the row of the board it is. */
export async function angleRow(painting: Buffer, board: RacerBoard, back: Back): Promise<Buffer> {
  const [w, h] = board.cell;
  const from = angleCell(board);
  const { width, height } = angleSize(board);
  const whole = await sharp(painting)
    .removeAlpha()
    .resize(width, height, { fit: 'fill', kernel: 'lanczos3' })
    .png({ compressionLevel: 3 })
    .toBuffer();
  const views = await Promise.all(
    Array.from({ length: board.cols }, async (_, n) => ({
      input: await tile(whole, spotOf(n, ...from), from, board.cell),
      left: n * w,
      top: 0,
    })),
  );
  return plate(board.cols * w, h, BACKS[back])
    .composite(views)
    .png()
    .toBuffer();
}
/** One finished view of such a row, which the other angles take their look from:
 * the third step, with both legs under the animal. */
export const angleLook = (row: Buffer, board: RacerBoard): Promise<Buffer> =>
  tile(row, { left: 2 * board.cell[0], top: 0 }, board.cell, angleCell(board));
