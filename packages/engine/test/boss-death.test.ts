// A boss's death plays out before the victory screen: a stagger, then
// blinking and shaking with small explosions that come faster, then one
// blast, then a pause.
import { describe, expect, it } from 'vitest';
import {
  BOSS_DEATH_BLAST_AT_S,
  BOSS_DEATH_DURATION_S,
  BOSS_DEATH_STAGGER_S,
  BossDeath,
  whiteSilhouette,
} from '../src/boss-death';

const DT = 1 / 60;
const rect = { x: 100, y: 40, w: 48, h: 48 };

function run() {
  let seed = 1;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const death = new BossDeath(rect, random);
  const pops: { t: number; x: number; y: number; big: boolean }[] = [];
  let blastAt = -1;
  let doneAt = -1;
  let blasts = 0;
  const reach: { t: number; x: number }[] = [];
  const whites: { t: number; white: number }[] = [];
  for (let i = 0; i < 400 && doneAt < 0; i++) {
    const events = death.step(DT);
    for (const pop of events.pops) pops.push({ t: death.t, ...pop });
    if (events.blast) {
      blasts++;
      blastAt = death.t;
    }
    if (events.done) doneAt = death.t;
    reach.push({ t: death.t, x: Math.abs(death.shake(3).x) });
    whites.push({ t: death.t, white: death.white });
  }
  return { death, pops, blastAt, doneAt, blasts, reach, whites };
}

describe('a boss dying', () => {
  it('blows up once, on time, and ends after a pause', () => {
    const { death, blastAt, doneAt, blasts } = run();
    expect(blasts).toBe(1);
    expect(blastAt).toBeCloseTo(BOSS_DEATH_BLAST_AT_S, 1);
    expect(doneAt).toBeCloseTo(BOSS_DEATH_DURATION_S, 1);
    expect(doneAt - blastAt).toBeGreaterThan(0.8);
    expect(death.done).toBe(true);
    expect(death.bossVisible).toBe(false);
    // Nothing more happens once it is over.
    expect(death.step(DT)).toEqual({ pops: [], blast: false, done: false });
  });

  it('sets off small explosions on the body, faster as the blast nears', () => {
    const { pops, blastAt } = run();
    expect(pops.length).toBeGreaterThanOrEqual(8);
    for (const pop of pops) {
      expect(pop.t).toBeGreaterThanOrEqual(BOSS_DEATH_STAGGER_S);
      expect(pop.t).toBeLessThanOrEqual(blastAt);
      expect(pop.x).toBeGreaterThanOrEqual(rect.x);
      expect(pop.x).toBeLessThanOrEqual(rect.x + rect.w);
      expect(pop.y).toBeGreaterThanOrEqual(rect.y);
      expect(pop.y).toBeLessThanOrEqual(rect.y + rect.h);
    }
    const firstGap = pops[1]!.t - pops[0]!.t;
    const lastGap = pops.at(-1)!.t - pops.at(-2)!.t;
    expect(lastGap).toBeLessThan(firstGap / 2);
    expect(pops.some((pop) => pop.big)).toBe(true);
    expect(pops.some((pop) => !pop.big)).toBe(true);
  });

  it('holds still under the first flash, then shakes harder and blinks faster', () => {
    const { reach, whites } = run();
    const during = (from: number, to: number) => reach.filter((s) => s.t >= from && s.t < to);
    expect(Math.max(...during(0, BOSS_DEATH_STAGGER_S - DT).map((s) => s.x))).toBe(0);
    const early = Math.max(
      ...during(BOSS_DEATH_STAGGER_S, BOSS_DEATH_STAGGER_S + 0.4).map((s) => s.x),
    );
    const late = Math.max(
      ...during(BOSS_DEATH_BLAST_AT_S - 0.4, BOSS_DEATH_BLAST_AT_S - DT).map((s) => s.x),
    );
    expect(early).toBeGreaterThan(0);
    expect(late).toBeGreaterThan(early * 1.5);
    expect(late).toBeLessThanOrEqual(3);

    // The first flash fades; afterwards the white comes and goes.
    expect(whites[0]!.white).toBeGreaterThan(0.8);
    const flips = (from: number, to: number) => {
      const span = whites.filter((s) => s.t >= from && s.t < to);
      let count = 0;
      for (let i = 1; i < span.length; i++)
        if (span[i]!.white > 0 !== span[i - 1]!.white > 0) count++;
      return count;
    };
    const firstFlips = flips(BOSS_DEATH_STAGGER_S, BOSS_DEATH_STAGGER_S + 0.5);
    const lastFlips = flips(BOSS_DEATH_BLAST_AT_S - 0.5, BOSS_DEATH_BLAST_AT_S - DT);
    expect(firstFlips).toBeGreaterThanOrEqual(4);
    expect(lastFlips).toBeGreaterThan(firstFlips);
  });

  it('whitens the view at the blast and lets it clear', () => {
    let seed = 0.3;
    const death = new BossDeath(rect, () => (seed = (seed * 7.1) % 1));
    expect(death.flash).toBe(0);
    while (death.bossVisible) death.step(DT);
    expect(death.flash).toBeGreaterThan(0.7);
    expect(death.white).toBe(0);
    expect(death.shake()).toEqual({ x: 0, y: 0 });
    for (let i = 0; i < 40; i++) death.step(DT);
    expect(death.flash).toBe(0);
  });

  it('has no white shape to offer where there is no canvas', () => {
    expect(whiteSilhouette({ width: 8, height: 8 } as unknown as CanvasImageSource)).toBeNull();
  });
});
