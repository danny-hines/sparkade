// How tall the painted fighters stand, whatever height they were painted at.
import { describe, expect, it } from 'vitest';
import type { FighterMoves } from '@sparkade/shared';
import type { PaintedFighter } from '../src/fighter2/painted-fight';
import { standingAs, statureOf } from '../src/fighter2/stature';

const painted = (tall: number): PaintedFighter => ({
  sheet: {} as CanvasImageSource,
  frames: {
    idle0: { sx: 1, sy: 2, w: 150, h: tall, x: -70, y: -tall, tip: { x: 80, y: -200 } },
    idle1: { sx: 160, sy: 2, w: 150, h: tall - 4, x: -70, y: -tall + 4, tip: { x: 80, y: -196 } },
    punch: { sx: 320, sy: 2, w: 260, h: 280, x: -60, y: -280, tip: { x: 200, y: -220 } },
  },
  moves: {
    walk: { frames: 8, stride: 280 },
    idle: { frames: ['idle0', 'idle1', 'idle0'], beatS: 0.2 },
  } as unknown as FighterMoves,
  face: null,
});
const tall = ({ frames }: PaintedFighter) => -frames.idle0!.y;

describe('how tall a painted fighter stands', () => {
  it('goes by who they are: the boss, a heavy rival, a lean one, the player', () => {
    expect(statureOf('player', 'lean')).toBe('player');
    expect(statureOf('opponent2', 'heavy')).toBe('heavy');
    expect(statureOf('opponent1', 'lean')).toBe('lean');
    // A game may not say; and a boss of any build is the boss.
    expect(statureOf('opponent1', undefined)).toBe('lean');
    expect(statureOf('boss', 'lean')).toBe('boss');
  });

  it('is the same however tall they were painted', () => {
    // The heights of the first real game: the player as tall as the boss.
    const player = standingAs(painted(299), 'player');
    const [lean, heavy, boss] = [
      standingAs(painted(270), 'lean'),
      standingAs(painted(299), 'heavy'),
      standingAs(painted(299), 'boss'),
    ];
    expect(tall(player)).toBeLessThan(tall(lean));
    expect(tall(lean)).toBeLessThan(tall(heavy));
    expect(tall(heavy)).toBeLessThan(tall(boss));
    expect(tall(boss) / tall(player)).toBeGreaterThan(1.25);
    // Even a boss in a very low stance, and a player painted large.
    expect(
      tall(standingAs(painted(258), 'boss')) / tall(standingAs(painted(325), 'player')),
    ).toBeGreaterThan(1.25);
  });

  it('is not misled by a fighter who bobs low as they breathe', () => {
    const bobbing = painted(297);
    const low = { ...bobbing.frames.idle1!, h: 240, y: -240 };
    const player = standingAs({ ...bobbing, frames: { ...bobbing.frames, idle1: low } }, 'player');
    expect(tall(player)).toBe(tall(standingAs(painted(297), 'player')));
    expect(tall(player)).toBeLessThan(tall(standingAs(painted(282), 'lean')));
  });

  it('sizes every frame, its blow and its steps, and leaves the sheet alone', () => {
    const before = painted(280);
    const boss = standingAs(before, 'boss');
    expect(boss.size).toBeCloseTo(1.25);
    expect(boss.frames.punch).toEqual({
      sx: 320,
      sy: 2,
      sw: 260,
      sh: 280,
      w: 325,
      h: 350,
      x: -75,
      y: -350,
      tip: { x: 250, y: -275 },
    });
    expect(boss.moves.walk).toEqual({ frames: 8, stride: 350 });
    expect(boss.sheet).toBe(before.sheet);
    expect(before.frames.punch!.w).toBe(260);
    expect(before.moves.walk.stride).toBe(280);
  });

  it('leaves a fighter without a guard to measure as it is', () => {
    const nobody = { ...painted(280), frames: {} };
    expect(standingAs(nobody, 'boss')).toBe(nobody);
  });
});
