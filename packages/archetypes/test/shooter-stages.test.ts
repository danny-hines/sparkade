import { describe, expect, it } from 'vitest';
import {
  CRAFT_SIZE,
  LANCE,
  MINE_BLAST,
  MINE_FUSE_S,
  MINE_HP,
  MINE_REACH,
  MineField,
  STRIKE_HALF,
  STRIKE_WARN_S,
  StrikeField,
  craftSizes,
  lanceStep,
} from '../src/shooter/stages';

const far = [2000, 2000] as const;

describe('craft sizes', () => {
  it('takes what the design chose, within limits, and the usual size without it', () => {
    expect(craftSizes()).toEqual({ ship: CRAFT_SIZE.usual, enemies: CRAFT_SIZE.usual });
    expect(craftSizes({ ship: 0.7, enemies: 1 })).toEqual({ ship: 0.7, enemies: 1 });
    expect(craftSizes({ ship: 9, enemies: 0 })).toEqual({
      ship: CRAFT_SIZE.most,
      enemies: CRAFT_SIZE.least,
    });
    expect(craftSizes({ ship: Number.NaN }).ship).toBe(CRAFT_SIZE.usual);
  });
});

describe('mines', () => {
  /** Steps a field for `seconds` and returns when each mine went off. */
  function run(field: MineField, seconds: number, px: number, py: number) {
    const gone: { at: number; x: number; shot: boolean }[] = [];
    for (let n = 1; n <= seconds * 60; n++)
      for (const mine of field.step(1 / 60, px, py, 300))
        gone.push({ at: n / 60, x: mine.x, shot: mine.shot });
    return gone;
  }

  it('drifts away unlit when the player keeps clear of it', () => {
    const field = new MineField();
    field.drop(100, 60);
    expect(run(field, 12, ...far)).toEqual([]);
    expect(field.mines.some((mine) => mine.active)).toBe(false);
  });

  it('lights up near the player, gives time to leave, then throws its shots', () => {
    const field = new MineField();
    field.drop(100, 60);
    const [gone, ...more] = run(field, 3, 100 + MINE_REACH - 10, 60);
    expect(more).toEqual([]);
    expect(gone!.shot).toBe(false);
    expect(gone!.at).toBeGreaterThanOrEqual(MINE_FUSE_S - 0.02);
  });

  it('takes the mines near it along when shot, one after another', () => {
    const field = new MineField();
    field.drop(100, 60);
    field.drop(100 + MINE_BLAST - 4, 60);
    field.drop(100 + (MINE_BLAST - 4) * 2, 60);
    field.drop(400, 60);
    field.hit(field.mines[0]!, MINE_HP);
    const gone: number[] = [];
    for (let n = 0; n < 60; n++)
      for (const mine of field.step(1 / 60, ...far, 300)) {
        expect(mine.shot).toBe(true);
        gone.push(mine.x);
        field.chain(mine.x, mine.y);
      }
    expect(gone).toEqual([100, 150, 200]);
    expect(field.mines.filter((mine) => mine.active).map((mine) => mine.x)).toEqual([400]);
  });

  it('stands a shot too weak to break it', () => {
    const field = new MineField();
    field.drop(100, 60);
    field.hit(field.mines[0]!, MINE_HP - 1);
    expect(run(field, 1, ...far)).toEqual([]);
  });
});

describe('lightning', () => {
  it('always warns first, stays on the screen, comes faster late and ends with the level', () => {
    let seed = 1;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const field = new StrikeField({ fromS: 5, everyS: [8, 3] }, 60, random);
    const marked = new Map<number, number>();
    const landed: number[] = [];
    for (let n = 1; n <= 80 * 60; n++) {
      const now = n / 60;
      const px = 256 + Math.sin(now) * 250;
      const struck = field.step(1 / 60, now, px, 512);
      for (const strike of field.strikes) {
        if (!marked.has(strike.look)) marked.set(strike.look, now);
        expect(strike.x).toBeGreaterThanOrEqual(STRIKE_HALF);
        expect(strike.x).toBeLessThanOrEqual(512 - STRIKE_HALF);
      }
      for (const strike of struck) {
        expect(now - marked.get(strike.look)!).toBeGreaterThanOrEqual(STRIKE_WARN_S - 0.03);
        landed.push(now);
      }
    }
    expect(landed[0]).toBeGreaterThan(5);
    expect(landed.at(-1)).toBeLessThan(60 + STRIKE_WARN_S + 0.1);
    const gaps = landed.slice(1).map((at, i) => at - landed[i]!);
    expect(gaps[0]).toBeGreaterThan(gaps.at(-1)! + 2);
    expect(field.strikes).toEqual([]);
  });
});

describe('lancers', () => {
  it('follow, warn, fire and rest in that order, a few times, then go', () => {
    const steps: string[] = [];
    for (let t = -1; t < 12; t += 1 / 60) {
      const { step, part } = lanceStep(t);
      expect(part).toBeGreaterThanOrEqual(0);
      expect(part).toBeLessThanOrEqual(1);
      if (steps.at(-1) !== step) steps.push(step);
    }
    const round = ['follow', 'warn', 'fire', 'rest'];
    expect(steps).toEqual([...Array(LANCE.rounds).fill(round).flat(), 'done']);
  });
});
