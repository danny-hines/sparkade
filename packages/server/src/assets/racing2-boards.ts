// The plain grey models a racing2 game's racers are painted over: one board a
// racer, seen from behind at every angle the race shows it from. They were
// drawn once from simple 3D models and are the same for every game; five bodies
// for each way of moving, so no two racers in a game have the same outline.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { packagedRacingGuides } from '@sparkade/generation';
import { RACING2_WHEELED, type Racing2Ride, type Racing2Sheet } from '@sparkade/shared';

export const RACER_BODIES = ['player', 'wing', 'barrel', 'shell', 'fin'] as const;
export type RacerBody = (typeof RACER_BODIES)[number];
/** The bodies rivals have; the player's is its own, and never a heavy one. */
export const RIVAL_BODIES = ['wing', 'barrel', 'shell', 'fin'] as const;
export type RivalBody = (typeof RIVAL_BODIES)[number];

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
  jet?: NonNullable<Racing2Sheet['jet']>;
}
export interface RacerBoards {
  half: readonly [number, number];
  mid: number;
  far: number;
  scale?: number;
  boards: Record<RacerBody, RacerBoard>;
}

const at = (name: string) => join(packagedRacingGuides(), 'racers', name);
let read: Record<Racing2Ride, RacerBoards> | null = null;
export const racerBoards = (ride: Racing2Ride): RacerBoards =>
  (read ??= JSON.parse(readFileSync(at('boards.json'), 'utf8')) as Record<
    Racing2Ride,
    RacerBoards
  >)[ride];
export const racerBoard = (ride: Racing2Ride, body: RacerBody): RacerBoard =>
  racerBoards(ride).boards[body];

export const boardSize = ({ cols, rows, cell }: RacerBoard) => ({
  width: cols * cell[0],
  height: rows * cell[1],
});

/** The two colours a cut-out can be painted on. */
export const BACKS = { green: '#00ff00', magenta: '#ff00ff' } as const;
export type Back = keyof typeof BACKS;

/** The board's models cut out (raw RGBA). */
export async function boardModels(ride: Racing2Ride, body: RacerBody) {
  const { data, info } = await sharp(at(`${ride}-${body}.webp`))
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
export async function boardWheels(ride: Racing2Ride, body: RacerBody) {
  if (!RACING2_WHEELED.includes(ride)) return null;
  const { data, info } = await sharp(at(`${ride}-${body}-wheels.webp`))
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, w: info.width, h: info.height };
}

/** The board as the painter is given it (PNG). `tint` colours the models, for
 * a stand-in that is not all grey. */
export async function boardPicture(
  ride: Racing2Ride,
  body: RacerBody,
  back: Back,
  tint?: string,
): Promise<Buffer> {
  const models = sharp(at(`${ride}-${body}.webp`));
  return sharp(await (tint ? models.tint(tint) : models).png().toBuffer())
    .flatten({ background: BACKS[back] })
    .png({ compressionLevel: 6 })
    .toBuffer();
}
