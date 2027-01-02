import { describe, expect, it } from 'vitest';
import {
  CAVE_H,
  CAVE_STYLES,
  CaveWalls,
  caveProblem,
  caveShape,
  chamberShape,
  packRock,
  shapeRock,
  type CaveShape,
} from '../src/hshooter2/cave';
import { WALL_FORMS } from '../src/hshooter2/wall-forms';

const CELL = 2;
const SHIP = { w: 44, h: 18 };

/** Every form at every level. */
const KINDS = WALL_FORMS.flatMap((form) =>
  Object.entries(CAVE_STYLES).map(([level, style]) => ({ form, level, style })),
);

const rockOf = (shape: CaveShape) => shapeRock(shape, CELL);

/** A cave with a flat roof and floor and one block hanging in it. */
function plainCave(loops = false): CaveWalls {
  const columns = 300;
  const solid = new Uint8Array(columns * CAVE_H);
  for (let column = 0; column < columns; column++)
    for (let y = 0; y < CAVE_H; y++)
      if (y < 40 || y >= 260 || (column >= 100 && column < 130 && y >= 120 && y < 170))
        solid[y * columns + column] = 1;
  return new CaveWalls(packRock(solid, columns, CAVE_H, CELL), loops);
}

describe('the shape of a cave', () => {
  it('is the same for the same seed and another for another', () => {
    const [a, b, c] = [5, 5, 6].map((seed) => caveShape(seed, 3000, CAVE_STYLES.level2));
    expect(a!.ceil).toEqual(b!.ceil);
    expect(a!.islands).toEqual(b!.islands);
    expect(a!.ceil).not.toEqual(c!.ceil);
  });

  it.each(KINDS)(
    'can always be flown, at more than its own pace: $form, $level',
    ({ form, style }) => {
      for (let seed = 1; seed <= 12; seed++) {
        const shape = caveShape(seed, 4860, style, form);
        for (let x = 0; x < shape.width; x += 5)
          expect(CAVE_H - shape.ceil[x]! - shape.floor[x]!).toBeGreaterThan(style.gap - 1);
        const problem = caveProblem(new CaveWalls(rockOf(shape)), {
          scroll: 62,
          speed: 100,
          ...SHIP,
        });
        expect([seed, problem]).toEqual([seed, null]);
      }
    },
  );

  it.each(KINDS)('has ground for its guns: $form, $level', ({ form, style }) => {
    for (let seed = 1; seed <= 12; seed++) {
      const walls = new CaveWalls(rockOf(caveShape(seed, 4860, style, form)));
      let found = 0;
      let asked = 0;
      for (let x = 600; x < 4600; x += 50, asked++)
        if ((['floor', 'roof'] as const).some((side) => walls.standing(x, side, 28, 96, 24)))
          found++;
      expect([seed, found / asked > 0.85]).toEqual([seed, true]);
    }
  });

  it('is level between sheer steps when it is built, and never when it is rock', () => {
    const level = (form: 'built' | 'rock') => {
      const { ceil } = caveShape(4, 4860, CAVE_STYLES.level2, form);
      return ceil.filter((depth, x) => x > 0 && depth === ceil[x - 1]).length / ceil.length;
    };
    expect(level('built')).toBeGreaterThan(0.9);
    expect(level('rock')).toBeLessThan(0.1);
  });

  it.each(WALL_FORMS)('leaves the boss an open chamber that meets its mirror image: %s', (form) => {
    for (let seed = 1; seed <= 12; seed++) {
      const { ceil, floor, width } = chamberShape(seed, 1376, form);
      for (let x = 0; x < width; x++) {
        expect(ceil[x]! + floor[x]!).toBeLessThan(CAVE_H * 0.4);
        expect(Math.min(ceil[x]!, floor[x]!)).toBeGreaterThan(8);
      }
      for (const wall of [ceil, floor])
        for (const end of [0, width - 6])
          expect(Math.abs(wall[end]! - wall[end + 5]!)).toBeLessThan(1.5);
    }
  });
});

describe('the rock of a cave', () => {
  it('comes out of its stored form as it went in', () => {
    const shape = caveShape(3, 2000, CAVE_STYLES.level3);
    const walls = new CaveWalls(rockOf(shape));
    expect(walls.width).toBe(2000);
    for (let x = 0; x < 2000; x += 26) {
      const roof = Math.ceil(shape.ceil[x]!);
      expect(walls.solidAt(x, roof - 1)).toBe(true);
      expect(walls.solidAt(x, roof + 1)).toBe(false);
      expect(walls.solidAt(x, CAVE_H - 1)).toBe(true);
    }
  });

  it('refuses a list that does not add up to whole columns', () => {
    for (const runs of [[], [40, 200], [40, 200, 61], [-4, 304], [1.5, 298.5]])
      expect(() => new CaveWalls({ cell: 2, runs })).toThrow();
  });

  it('knows the ways past a rock in the middle', () => {
    const walls = plainCave();
    expect(walls.gapsAt(230)).toEqual([
      { top: 40, bottom: 120 },
      { top: 170, bottom: 260 },
    ]);
    expect(walls.gapNear(230, 150)!.top).toBe(170);
    // On the way toward it, the side it is on already.
    expect(walls.wayAround(270, 100, 40, 10)).toEqual({ top: 40, bottom: 120 });
    expect(walls.wayAround(400, 100, 40, 10)).toEqual({ top: 40, bottom: 260 });
    expect(walls.hits(195, 145, 20, 10)).toBe(true);
    expect(walls.hits(185, 145, 20, 10)).toBe(false);
  });

  it('stops a beam at the first rock, and lets one pass over it', () => {
    const walls = plainCave();
    expect(walls.clearLeft(400, 145, 300)).toBeGreaterThan(138);
    expect(walls.clearLeft(400, 145, 300)).toBeLessThan(144);
    expect(walls.clearLeft(400, 90, 300)).toBe(300);
  });

  it('finds level ground for a gun, and none where there is no room beside it', () => {
    const walls = plainCave();
    expect(walls.standing(400, 'floor', 30, 90)).toMatchObject({ y: 260, slope: 0 });
    expect(walls.standing(400, 'roof', 30, 90)).toMatchObject({ y: 40, slope: 0 });
    expect(walls.standing(230, 'roof', 30, 90, 6)).toBeNull();
  });

  it('comes round again when it loops, and ends as it was when it does not', () => {
    expect(plainCave(true).solidAt(600 + 230, 145)).toBe(true);
    expect(plainCave(true).solidAt(-600 + 230, 145)).toBe(true);
    expect(plainCave(false).solidAt(600 + 230, 145)).toBe(false);
  });

  it('says which rows of a stretch are only air', () => {
    const walls = plainCave();
    expect(walls.emptyBand(280, 200)).toEqual({ top: 40, bottom: 260 });
    expect(walls.emptyBand(0, 512)).toBeNull();
  });

  it('is refused when it closes, or turns faster than a ship can', () => {
    const columns = 500;
    const cave = (top: (column: number) => number, open: number) => {
      const solid = new Uint8Array(columns * CAVE_H).fill(1);
      for (let column = 0; column < columns; column++)
        for (let y = top(column); y < top(column) + open; y++) solid[y * columns + column] = 0;
      return new CaveWalls(packRock(solid, columns, CAVE_H, CELL));
    };
    const pace = { scroll: 60, speed: 95, ...SHIP };
    expect(
      caveProblem(
        cave(() => 100, 60),
        pace,
      ),
    ).toBeNull();
    expect(
      caveProblem(
        cave((c) => (c > 300 ? 100 : 140), 12),
        pace,
      ),
    ).toMatch(/no way past/);
    expect(
      caveProblem(
        cave((c) => (c > 300 ? 40 : 200), 60),
        pace,
      ),
    ).toMatch(/no way past/);
  });
});
