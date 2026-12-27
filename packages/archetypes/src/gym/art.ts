// The gym's own art. It is painted once by scripts/gym-art.mts and ships with
// the shell, which loads it and hands it over: the gym itself fetches nothing.
import type { FighterFrame, FighterMoves } from '@sparkade/shared';
import type { PaintedFighter } from '../fighter2/painted-fight';
import type { FightSoundBank } from '../fighter2/sounds';
import type { RoomPicture } from '../loading-room/art';
import type { RobotName } from './sparring';

export interface ScrapPiece {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A sparring robot. Its sheet stays packed until the robot is the next one: a
 * Pi 3 has graphics memory for about three sheets beside everything else. */
export interface GymRobot {
  /** Copies its sheet onto an empty canvas of at least its size, a little in
   * every frame: a whole one at once holds a Pi 3 up. `turn`: how many degrees
   * its colours are turned by. */
  copy(onto: HTMLCanvasElement, turn: number, done: () => void): void;
  width: number;
  height: number;
  frames: Readonly<Record<string, FighterFrame>>;
  moves: FighterMoves;
  /** Its head and shoulders, in the same sheet. */
  face: { x: number; y: number; size: number };
  /** What is left of it, in the same sheet. */
  scrap: readonly ScrapPiece[];
}

export interface GymArt {
  wall: RoomPicture;
  /** Who the player is until their own fighter is ready. */
  player: PaintedFighter;
  robots: Readonly<Record<RobotName, GymRobot>>;
  /** The fight's own sounds and the robots' voice; the player's own voice is
   * added when it is known whose it is. Without them the synthesizer plays. */
  sounds?: FightSoundBank;
  /** The player is that robot no more: its sheet can go. */
  playerGone(): void;
}

/** Gives a canvas' memory back now, not whenever the browser gets to it.
 * Nothing may be drawn from it after this. */
export function letGo(picture: CanvasImageSource): void {
  if ('getContext' in picture) picture.width = picture.height = 0;
}

/** The robot on the floor, with its colours turned: one canvas for them all,
 * which the next one is copied onto while the floor is empty. */
export class RobotCopy {
  readonly sheet = document.createElement('canvas');
  private next: { robot: GymRobot; turn: number; begun: boolean; done: boolean } | null = null;

  constructor(robots: GymArt['robots']) {
    // Always the same size: the memory is asked for once.
    const all = Object.values(robots);
    this.sheet.width = Math.max(...all.map(({ width }) => width));
    this.sheet.height = Math.max(...all.map(({ height }) => height));
  }

  prepare(robot: GymRobot, turn: number): void {
    this.next = { robot, turn, begun: false, done: false };
  }

  /** The floor is empty, and nothing is drawn from the copy: on to the next. */
  begin(): void {
    const { next, sheet } = this;
    if (!next || next.begun) return;
    next.begun = true;
    sheet.getContext('2d')!.clearRect(0, 0, sheet.width, sheet.height);
    next.robot.copy(sheet, next.turn, () => (next.done = true));
  }

  /** The next robot takes the floor, if its copy is finished. */
  take(): GymRobot | null {
    const { next } = this;
    if (!next?.done) return null;
    this.next = null;
    return next.robot;
  }

  /** What is left of a robot, on a small picture of its own. */
  scrapOf({ scrap }: GymRobot): { sheet: HTMLCanvasElement; pieces: ScrapPiece[] } {
    let x = 0;
    const pieces = scrap.map(({ w, h }) => {
      const piece = { x, y: 0, w, h };
      x += w + 2;
      return piece;
    });
    const sheet = document.createElement('canvas');
    sheet.width = Math.max(1, x);
    sheet.height = Math.max(1, ...scrap.map(({ h }) => h));
    const ctx = sheet.getContext('2d')!;
    scrap.forEach(({ x: sx, y: sy, w, h }, n) =>
      ctx.drawImage(this.sheet, sx, sy, w, h, pieces[n]!.x, 0, w, h),
    );
    return { sheet, pieces };
  }
}
