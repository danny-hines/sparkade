// What a fight needs from something that draws it its own way: fighter2's
// painted fighters on a stage wider than the screen. The rules, the timing and
// the opponent stay in game.ts; a look is told what happens and draws it.
import type { RecordedTrackName } from '@sparkade/engine';
import type { Actor, Move, MoveId, Pulse } from './game';

export type FighterSide = 'p' | 'o';

/** The fight at one moment. Read only: a look never changes the fight. */
export interface FighterScene {
  p: Readonly<Actor>;
  o: Readonly<Actor>;
  /** Which bout of the ladder this is, from 0; the last one is the boss's. */
  bout: number;
  /** What the two have thrown and is still in the air. */
  pulses: readonly Readonly<Pulse>[];
  /** What each fighter's own way of fighting asks for or has just done. */
  status: Record<FighterSide, string>;
  names: Record<FighterSide, string>;
  /** False while story cards are up: only the arena shows behind them. */
  fighting: boolean;
  roundPhase: 'ready' | 'fight' | 'over';
  /** Seconds into this part of the round. */
  phaseT: number;
  round: number;
  wins: Record<FighterSide, number>;
  winsNeeded: number;
  timer: number;
  banner: string;
  score: number;
  lives: number;
  /** The move a fighter is in the middle of, with that fighter's timing. */
  moveOf(a: Readonly<Actor>): Readonly<Move> | null;
}

export interface FighterHit {
  by: FighterSide;
  move: MoveId;
  guarded: boolean;
  chain: number;
  damage: number;
  knockdown: boolean;
  ko: boolean;
  /** Where the rules say it landed, in stage units. */
  x: number;
  y: number;
}

export interface FighterLook {
  readonly stage: {
    min: number;
    max: number;
    /** How far apart a round starts, and the most the two may be apart. */
    startGap: number;
    maxGap: number;
  };
  /** Seconds from the end of a round to the next. */
  readonly roundEndS: number;
  /** The bout to begin with, for trying a later one. */
  readonly startAt?: number;
  /** It sounds the fight itself, with recordings: the rules leave the
   * synthesizer alone. */
  readonly recorded?: boolean;
  /** For a recorded look: a bout is announced, and the whole game is over. */
  opening?(): void;
  ending?(won: boolean): void;
  /** The recorded music of a bout, for a game that has any. */
  track?(bout: number): RecordedTrackName;
  /** The face of who waits in that bout, for a card on which they speak. */
  faceOf?(bout: number): CanvasImageSource | null;
  /** A new round begins. */
  reset(): void;
  /** How fast time runs, 1 = as usual: a knockout may play slowly. */
  pace(scene: FighterScene): number;
  /** After every step of the rules. */
  step(dt: number, scene: FighterScene): void;
  hit(hit: FighterHit): void;
  /** That side turned a blow aside with a timed guard. */
  parry(side: FighterSide): void;
  draw(scene: FighterScene): void;
  /** The bars, the clock and the banner, over the world. */
  drawHud(scene: FighterScene): void;
}
