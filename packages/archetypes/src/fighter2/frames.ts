// Which painted frame a fighter shows. Each fighter comes with a sheet of
// frames and a list of moves saying which frames a move is made of, so two
// fighters can throw the same punch in their own way. How long each part of a
// move lasts is the rules' business (fighter/game.ts), never the sheet's.
import type { FighterFrame, FighterMoveFrames, FighterMoves, FrameShare } from '@sparkade/shared';
import { FLOOR_Y, type Actor, type Move } from '../fighter/game';

export type { FighterFrame, FighterMoveFrames, FighterMoves, FrameShare };

/** What has to be remembered between frames for one fighter. */
export interface FighterMotion {
  kind: string;
  /** Seconds in this kind of pose. */
  t: number;
  /** How far round the walk is, 0 to 1. */
  walk: number;
  idleT: number;
  /** Seconds left of standing up out of a landing. */
  landT: number;
  airborne: boolean;
  /** Knocked off the feet by the blow being shown. */
  floored: boolean;
  serial: number;
}

export const newMotion = (idleT = 0): FighterMotion => ({
  kind: 'idle',
  t: 0,
  walk: 0,
  idleT,
  landT: 0,
  airborne: false,
  floored: false,
  serial: 0,
});

/** The knockout: seconds at which each frame of the fall comes up. */
const FALL_AT = [0, 0, 0.13, 0.28, 0.41, 0.54] as const;
export const FALL_LANDS_S = FALL_AT[5];
const LANDING_S = 0.08;

const airborne = (a: Readonly<Actor>) => a.y < FLOOR_Y - 0.5;

function kindOf(a: Readonly<Actor>, winner: boolean, overT: number): string {
  if (a.state === 'ko') return 'ko';
  // The rules stop at the bell: a blow in the middle is let finish first.
  if (overT > 0.35) return airborne(a) ? 'jump' : winner && overT > 0.75 ? 'win' : 'idle';
  if (a.state === 'hitstun') return 'hit';
  if (a.state === 'attack' && a.move) return 'attack';
  if (airborne(a)) return 'jump';
  if (a.state === 'block' || a.state === 'blockstun') return a.crouch ? 'lowGuard' : 'guard';
  if (a.crouch || a.state === 'crouch') return 'crouch';
  if (a.state === 'walk' && Math.abs(a.vx) > 0.5) return 'walk';
  return 'idle';
}

/** Moves the memory on. `moved`: how far the fighter came, on the screen, in
 * the direction it faces. `overT`: seconds since the round ended, or -1. */
export function stepMotion(
  m: FighterMotion,
  a: Readonly<Actor>,
  moves: FighterMoves,
  dt: number,
  moved: number,
  overT: number,
  winner: boolean,
): void {
  const kind = kindOf(a, winner, overT);
  if (kind !== m.kind) {
    m.kind = kind;
    m.t = 0;
    if (kind === 'idle') m.idleT = 0;
  } else m.t += dt;
  const up = airborne(a);
  if (m.airborne && !up && a.state !== 'ko') m.landT = LANDING_S;
  m.airborne = up;
  m.landT = Math.max(0, m.landT - dt);
  if (kind !== 'hit') m.floored = false;
  if (kind === 'walk') m.walk = (((m.walk + moved / moves.walk.stride) % 1) + 1) % 1;
  m.idleT += dt;
}

function shareAt(frames: readonly FrameShare[], part: number): string {
  const whole = frames.reduce((sum, [, share]) => sum + share, 0);
  let left = Math.max(0, Math.min(0.9999, part)) * whole;
  for (const [frame, share] of frames) {
    if (left < share) return frame;
    left -= share;
  }
  return frames[frames.length - 1]![0];
}

/** The frame of an attack, `t` seconds in. */
export function attackFrame(frames: FighterMoveFrames, move: Readonly<Move>, t: number): string {
  if (t < move.startup) return shareAt(frames.startup, t / move.startup);
  if (t <= move.startup + move.active)
    return shareAt(frames.active, (t - move.startup) / move.active);
  return shareAt(frames.recovery, (t - move.startup - move.active) / move.recovery);
}

export function frameOf(
  m: Readonly<FighterMotion>,
  a: Readonly<Actor>,
  moves: FighterMoves,
  move: Readonly<Move> | null,
): string {
  switch (m.kind) {
    case 'ko': {
      let n = 0;
      while (n < 5 && m.t >= FALL_AT[n + 1]!) n++;
      return `fall${n}`;
    }
    case 'win':
      return moves.win.frames[
        Math.min(moves.win.frames.length - 1, Math.floor(m.t / moves.win.beatS))
      ]!;
    case 'hit':
      if (m.floored) return m.t < 0.1 ? 'fall1' : m.airborne && m.t < 0.24 ? 'fall2' : 'crouch1';
      return m.t < 0.15 ? 'fall1' : 'fall0';
    case 'attack': {
      const frames = a.move ? (moves.attacks[a.move] ?? moves.attacks.punchHigh) : undefined;
      if (frames && move) return attackFrame(frames, move, a.moveT);
      return 'idle0';
    }
    case 'jump':
      // Back from a blow that lifted the feet, not a jump: no tucked knees.
      if (a.y > FLOOR_Y - 22 && a.vy > -120 && a.vy < 240) return 'crouch0';
      return (moves.jump.find(([, until]) => a.vy < until) ?? moves.jump.at(-1)!)[0];
    case 'guard':
      return 'block0';
    case 'lowGuard':
      return 'block1';
    case 'crouch':
      return m.t < 0.05 ? 'crouch0' : 'crouch1';
  }
  if (m.landT > 0) return 'crouch0';
  if (m.kind === 'walk') return `walk${Math.floor(m.walk * moves.walk.frames)}`;
  const { frames, beatS } = moves.idle;
  return frames[Math.floor(m.idleT / beatS) % frames.length]!;
}
