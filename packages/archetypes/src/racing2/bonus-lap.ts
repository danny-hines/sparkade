// A lap for the pleasure of it, for a player who is through with a race before
// the next one is made (`racing2.openEarly`): the course they have just raced,
// to themselves, with gold sparks to go through that fill the boost. It
// cannot be lost and gives no points, so whoever plays the finished game later
// has missed nothing the scores count.
import type { Racing2Ride } from '@sparkade/shared';
import { PLAYER_INDEX } from '../racing/simulation';
import { Race, type RaceOptions } from './race';
import type { SceneArt, Speck } from './scene';

/** Rows of sparks along the lap: how far apart, how many, and how close. */
const ROWS = { every: 66, sparks: 5, gap: 7.5, first: 46 } as const;
/** How far ahead they are seen. */
const SEEN = 170;
/** One that was taken is there again once it is this far behind. */
const BACK_AFTER = 40;
/** What one adds to the boost: a row is worth a third of it. */
const FILLS = 0.07;
/** The rivals are kept this far behind, out of sight and hearing. */
const PARKED = 160;

interface Spark {
  s: number;
  x: number;
  /** Height over the track. */
  y: number;
  taken: boolean;
}
const LOW = 1.15;

/** Where they are, winding from side to side so that there is steering to do;
 * and up and down too, where the player flies under a `ceiling`. */
export function laySparks(length: number, half: number, ceiling?: (s: number) => number): Spark[] {
  const sparks: Spark[] = [];
  const rows = Math.floor((length - ROWS.first) / ROWS.every);
  for (let row = 0; row < rows; row++)
    for (let k = 0; k < ROWS.sparks; k++) {
      const s = ROWS.first + row * ROWS.every + k * ROWS.gap;
      const x = Math.sin(row * 2.1 + k * 0.32) * half * 0.62;
      const high = ceiling ? (ceiling(s) - LOW) * (0.5 + Math.sin(row * 1.7 + k * 0.3) * 0.4) : 0;
      sparks.push({ s, x, y: LOW + high, taken: false });
    }
  return sparks;
}

export class BonusLap {
  readonly race: Race;
  /** How many were driven through. */
  count = 0;
  private sparks: Spark[];
  private t = 0;

  /** `after`: the race that was just run, from where it ended. */
  constructor(
    art: SceneArt,
    options: Pick<RaceOptions, 'seed' | 'level' | 'place' | 'colors'> & { ride: Racing2Ride },
    after: Race,
  ) {
    const { course, land, scene } = after;
    this.race = new Race(art, { ...options, practice: { course, land, scene } });
    const { race } = this;
    race.alone = true;
    race.guided = true;
    // Nothing to trip over.
    if (options.ride === 'runner' || options.ride === 'mount') race.clear(0, race.length);
    const was = after.race.racers[PLAYER_INDEX]!;
    const { me } = this;
    me.s = course.track.wrap(was.s);
    me.x = was.x * 0.5;
    me.speed = Math.max(was.speed, (race.way?.top ?? 80) * 0.4);
    this.sparks = laySparks(race.length, race.way?.half ?? 4, race.sky?.ceiling);
    this.park();
  }

  private get me() {
    return this.race.race.racers[PLAYER_INDEX]!;
  }
  private park(): void {
    this.race.race.racers.forEach((r, i) => {
      if (i === PLAYER_INDEX) return;
      r.s = this.me.s - PARKED - i * 9;
      r.speed = this.me.speed;
    });
  }
  /** From the player to a place along the lap, the short way round. */
  private gap(s: number): number {
    const { length } = this.race;
    const on = this.race.course.track.wrap(s - this.me.s);
    return on > length / 2 ? on - length : on;
  }

  /** After the race's own step: whether a spark was taken in this one. */
  step(dt: number): boolean {
    this.t += dt;
    this.park();
    const { race, me } = this;
    const [long, wide] = race.way?.body ?? [4.4, 2.8];
    let any = false;
    for (const spark of this.sparks) {
      const gap = this.gap(spark.s);
      if (spark.taken) {
        if (gap < -BACK_AFTER) spark.taken = false;
        continue;
      }
      if (Math.abs(gap) > long / 2 + 1 || Math.abs(spark.x - me.x) > wide / 2 + 0.9) continue;
      if (race.sky && Math.abs(spark.y - race.bodies[PLAYER_INDEX]!.y - 0.75) > 1.9) continue;
      spark.taken = any = true;
      this.count++;
      me.boost = Math.min(1, me.boost + FILLS);
      for (let k = 0; k < 4; k++)
        race.effects.puff(spark.s, spark.x, spark.y - 0.15, me.speed, {
          cell: 'spark',
          from: [0, 0, 0],
          go: [(k - 1.5) * 3, 4, 0.9],
          size: 0.6,
          life: 0.35,
          color: [2, 1.6, 0.6],
          alpha: 1,
          fall: 10,
          glow: true,
        });
    }
    return any;
  }

  /** The sparks near the player, as they are drawn now. */
  specks(): Speck[] {
    const out: Speck[] = [];
    for (const { s, x, y, taken } of this.sparks) {
      const gap = this.gap(s);
      if (taken || gap < -8 || gap > SEEN) continue;
      const turn = this.t * 3 + s * 0.4;
      const at = this.race.spot(s, x, y + Math.sin(turn) * 0.12);
      // They come up out of the distance and do not jump into it.
      const near = Math.min(1, (SEEN - gap) / 30);
      out.push(
        { ...at, size: 1.15, cell: 'puff', tint: [1.5, 1.05, 0.25, 0.85 * near] },
        {
          ...at,
          size: 1.9 + Math.sin(turn * 1.7) * 0.25,
          cell: 'spark',
          tint: [2, 1.55, 0.6, near],
          glow: true,
        },
      );
    }
    return out;
  }
}
