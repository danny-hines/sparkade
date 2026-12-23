// V2 vertical shooter stages: what makes one level play differently from the
// last. Each level has waves of its own (with two enemies the first game never
// had), a pace, and hazards of its own place:
//
// - A mine layer crosses the screen and drops mines. A shot mine takes the
//   enemies, shots and mines near it along; one left alone until it is close
//   lights up and bursts into a ring of shots.
// - A lancer holds still above the player, shows a thin line, then fires a beam
//   straight down it. A roll passes through.
// - Lightning marks a column of the screen, then strikes whatever is in it,
//   enemies too.
import type {
  ShooterEnemyType,
  ShooterPickupType,
  ShooterWave,
  WeatherKind,
} from '@sparkade/shared';

export type StageFoe = ShooterEnemyType | 'minelayer' | 'lancer';
export type StageWave = Omit<ShooterWave, 'enemyType'> & { enemyType: StageFoe };

export interface ShooterStage {
  durationS: number;
  waves: readonly StageWave[];
  pickups: readonly { t: number; type: ShooterPickupType; x?: number }[];
  /** How fast enemies and their shots fly, 1 being the first level. */
  pace: number;
  /** Shots a gun platform fires at once. */
  volley: number;
  /** Lightning, from `fromS` on: a strike every so many seconds, the longer
   * gaps early in the level and the shorter ones at its end. */
  strikes?: { fromS: number; everyS: readonly [long: number, short: number] };
  /** Low cloud blown past between the ground and the fight, 0 to 1. */
  cloud?: number;
  weather?: WeatherKind;
}

/** How large a game draws the ship and the enemies, as a part of the size they
 * are painted at. For the design to choose, within limits: any larger and there
 * is no room to dodge, any smaller and the painting cannot be read. */
export interface CraftSizes {
  ship: number;
  enemies: number;
}
export const CRAFT_SIZE = { least: 0.65, usual: 0.85, most: 1.1 } as const;

export function craftSizes(chosen?: Partial<CraftSizes>): CraftSizes {
  const within = (size: number | undefined) =>
    size === undefined || !Number.isFinite(size)
      ? CRAFT_SIZE.usual
      : Math.max(CRAFT_SIZE.least, Math.min(CRAFT_SIZE.most, size));
  return { ship: within(chosen?.ship), enemies: within(chosen?.enemies) };
}

// ------------------------------------------------------------------- mines

export interface Mine {
  active: boolean;
  x: number;
  y: number;
  t: number;
  hp: number;
  /** Seconds until it goes off, once lit; Infinity before. */
  fuse: number;
  /** Set off by a shot or a blast: it goes off without its ring of shots. */
  shot: boolean;
  flashT: number;
}

export const MINE_HP = 2;
/** How near the player lights a mine, and how long it then burns. */
export const MINE_REACH = 70;
export const MINE_FUSE_S = 0.8;
/** How far a mine's blast takes others along. */
export const MINE_BLAST = 54;
export const MINE_RING = 8;
const MINE_FALL = 30;
const CHAIN_S = 0.1;

export class MineField {
  readonly mines: Mine[] = Array.from({ length: 16 }, () => ({
    active: false,
    x: 0,
    y: 0,
    t: 0,
    hp: 0,
    fuse: Infinity,
    shot: false,
    flashT: 0,
  }));

  clear(): void {
    for (const mine of this.mines) mine.active = false;
  }

  drop(x: number, y: number): void {
    const mine = this.mines.find((m) => !m.active);
    if (!mine) return;
    Object.assign(mine, {
      active: true,
      x,
      y,
      t: 0,
      hp: MINE_HP,
      fuse: Infinity,
      shot: false,
      flashT: 0,
    });
  }

  /** A shot of `damage` lands on a mine. */
  hit(mine: Mine, damage: number): void {
    mine.hp -= damage;
    mine.flashT = 0.1;
    if (mine.hp <= 0) this.set(mine, 0);
  }

  /** Mines within a blast at (x, y) go off a moment later, one after another. */
  chain(x: number, y: number): void {
    for (const mine of this.mines)
      if (mine.active && Math.hypot(mine.x - x, mine.y - y) <= MINE_BLAST) this.set(mine, CHAIN_S);
  }

  private set(mine: Mine, fuse: number): void {
    mine.shot = true;
    mine.fuse = Math.min(mine.fuse, fuse);
  }

  /** Moves the mines on; returns those that go off now, already taken away. */
  step(dt: number, px: number, py: number, height: number): Mine[] {
    const gone: Mine[] = [];
    for (const mine of this.mines) {
      if (!mine.active) continue;
      mine.t += dt;
      mine.flashT = Math.max(0, mine.flashT - dt);
      mine.y += MINE_FALL * dt;
      if (mine.y > height + 20) {
        mine.active = false;
        continue;
      }
      if (mine.fuse === Infinity && Math.hypot(mine.x - px, mine.y - py) < MINE_REACH)
        mine.fuse = MINE_FUSE_S;
      mine.fuse -= dt;
      if (mine.fuse > 0) continue;
      mine.active = false;
      gone.push(mine);
    }
    return gone;
  }
}

// --------------------------------------------------------------- lightning

export interface Strike {
  x: number;
  /** Seconds since its column was marked. */
  t: number;
  struck: boolean;
  look: number;
}

export const STRIKE_WARN_S = 1.15;
export const STRIKE_S = 0.32;
/** Half the width of the marked column. */
export const STRIKE_HALF = 17;

export class StrikeField {
  strikes: Strike[] = [];
  private wait: number;
  private made = 0;

  constructor(
    private plan: NonNullable<ShooterStage['strikes']>,
    private durationS: number,
    private random: () => number,
  ) {
    this.wait = plan.fromS;
  }

  clear(): void {
    this.strikes = [];
  }

  /** Marks new columns and returns the strikes that land now. `clock` is
   * seconds into the level. */
  step(dt: number, clock: number, px: number, width: number): Strike[] {
    const landed: Strike[] = [];
    this.wait -= dt;
    if (this.wait <= 0 && clock < this.durationS) {
      const [long, short] = this.plan.everyS;
      const late = Math.max(0, Math.min(1, clock / this.durationS));
      this.wait += long + (short - long) * late;
      // Every other one is meant for the player; the rest fall anywhere.
      const at =
        this.made % 2 === 0
          ? px + (this.random() - 0.5) * 50
          : STRIKE_HALF + this.random() * (width - 2 * STRIKE_HALF);
      const x = Math.max(STRIKE_HALF, Math.min(width - STRIKE_HALF, at));
      this.strikes.push({ x, t: 0, struck: false, look: this.made++ });
    }
    for (const strike of this.strikes) {
      strike.t += dt;
      if (strike.struck || strike.t < STRIKE_WARN_S) continue;
      strike.struck = true;
      landed.push(strike);
    }
    this.strikes = this.strikes.filter((strike) => strike.t < STRIKE_WARN_S + STRIKE_S);
    return landed;
  }
}

// ----------------------------------------------------------------- lancers

/** A lancer's round: it follows the player, stops and warns, fires, rests. */
export const LANCE = { follow: 1.1, warn: 0.6, fire: 0.55, rest: 0.5, rounds: 3, half: 8 } as const;
export type LanceStep = 'follow' | 'warn' | 'fire' | 'rest' | 'done';

/** What a lancer does `t` seconds after it has taken its place, and how far it
 * is through that, 0 to 1. */
export function lanceStep(t: number): { step: LanceStep; part: number } {
  if (t < 0) return { step: 'follow', part: 0 };
  const round = LANCE.follow + LANCE.warn + LANCE.fire + LANCE.rest;
  if (t >= round * LANCE.rounds) return { step: 'done', part: 0 };
  let left = t % round;
  for (const step of ['follow', 'warn', 'fire', 'rest'] as const) {
    if (left < LANCE[step]) return { step, part: left / LANCE[step] };
    left -= LANCE[step];
  }
  return { step: 'rest', part: 1 };
}
