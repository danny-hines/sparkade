import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CardContent } from '@sparkade/engine';
import { INTERNAL_WIDTH } from '@sparkade/shared';
import { SolidGrid, bossFace, bossStage, castFormationSpread } from '../src/shooter/cast';
import { shooterFormationBounds } from '../src/shooter/encounters';
import { drawFlyover, type ShooterFlyover } from '../src/shooter/flyover';
import { shooter2Archetype } from '../src/shooter2/index';
import { canvas, shooterEngine, topArt, topSpec } from './shooter-fixtures';

describe('shooter cast', () => {
  it('shows the boss whole in its first phase and most broken in its last', () => {
    expect([0, 1, 2].map((phase) => bossStage(phase, 3, 3))).toEqual([0, 1, 2]);
    expect([0, 1].map((phase) => bossStage(phase, 2, 3))).toEqual([0, 2]);
    expect([0, 1, 2, 3].map((phase) => bossStage(phase, 4, 3))).toEqual([0, 1, 1, 2]);
    expect(bossStage(0, 1, 3)).toBe(0);
    expect(bossStage(2, 3, 1)).toBe(0);
  });

  it('spreads a formation so larger craft do not overlap, and keeps it on the screen', () => {
    const room = INTERNAL_WIDTH - 56;
    for (const [w, h] of [
      [33, 32],
      [46, 29],
      [48, 59],
    ] as const)
      for (let count = 2; count <= 8; count++) {
        const { width } = shooterFormationBounds({ count, formation: 'line' });
        const spread = castFormationSpread(w, h, width, room);
        expect(width * spread.x).toBeLessThanOrEqual(room);
        expect(32 * spread.x).toBeGreaterThan(w);
        expect(36 * spread.y).toBeGreaterThan(h);
      }
    // Craft no larger than the old ones keep the old formation.
    expect(castFormationSpread(20, 24, 128, room)).toEqual({ x: 1, y: 1 });
  });

  it('follows the outline of a picture, not its box', () => {
    // A 4 by 2 picture whose upper corners are empty.
    const solid = [0, 1, 1, 0, 1, 1, 1, 1];
    const rgba = new Uint8ClampedArray(solid.flatMap((on) => [0, 0, 0, on * 255]));
    const grid = SolidGrid.fromAlpha(rgba, 4, 2, 6);
    expect(grid.at(0, -3)).toBe(true);
    expect(grid.at(-9, -3)).toBe(false);
    expect(grid.at(-9, 3)).toBe(true);
    expect(grid.at(0, 40)).toBe(false);
    expect(grid.at(-40, 0)).toBe(false);
  });
});

describe('the boss’s own card', () => {
  afterEach(() => void vi.unstubAllGlobals());

  const PLAYER = { of: 'player' } as unknown as CanvasImageSource;
  const faces = (startAt: number) => {
    vi.stubGlobal('document', { createElement: () => canvas() });
    const { engine, told } = shooterEngine({ portrait: PLAYER });
    shooter2Archetype(topArt(startAt)).create(engine, topSpec()).start();
    return told.cards.flat() as CardContent[];
  };

  it('shows the boss, who speaks there, and the player on every other card', () => {
    const cards = faces(3);
    const boss = cards.filter((card) => card.artRole === 'boss');
    expect(boss).toHaveLength(1);
    expect(boss[0]!.title).toBe(topSpec().boss.name);
    expect(boss[0]!.portrait).toMatchObject({ width: 128, height: 128 });
    const others = [...cards.filter((card) => card !== boss[0]), ...faces(0)];
    expect(others.length).toBeGreaterThan(1);
    expect(others.every((card) => card.portrait === PLAYER)).toBe(true);
  });

  it('is a square round the core that stays inside the picture', () => {
    for (const core of [
      { x: 210, y: 130 },
      { x: 10, y: 5 },
      { x: 415, y: 255 },
    ]) {
      const cuts: number[][] = [];
      const ctx = { fillRect: () => {}, drawImage: (_: unknown, ...at: number[]) => cuts.push(at) };
      vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx }) });
      const boss = { stages: [canvas()], w: 420, h: 260, core };
      bossFace(boss, 128);
      // From the side: more of what is before the core than behind it.
      bossFace(boss, 128, 0.8);
      expect(cuts).toHaveLength(2);
      for (const [x, y, w, h, ...to] of cuts) {
        expect(w).toBe(h);
        expect(to).toEqual([0, 0, 128, 128]);
        expect(Math.min(x!, y!)).toBeGreaterThanOrEqual(0);
        expect(x! + w!).toBeLessThanOrEqual(420);
        expect(y! + h!).toBeLessThanOrEqual(260);
        expect(core.x).toBeGreaterThanOrEqual(x!);
        expect(core.x).toBeLessThanOrEqual(x! + w!);
      }
      expect(cuts[1]![0]).toBeLessThanOrEqual(cuts[0]![0]!);
    }
  });
});

describe('shooter ground', () => {
  /** The rows of the screen (and the 16 pixels past each end) left bare. */
  function bare(flyover: ShooterFlyover, travel: number): number[] {
    const covered = new Set<number>();
    const ctx = {
      drawImage: (_image: unknown, ...at: number[]) => {
        const [x, y, w, h] = at.length > 4 ? at.slice(4) : at;
        if (x !== 0 || w !== 512) return;
        for (let row = Math.round(y! * 2); row < Math.round((y! + h!) * 2); row++) covered.add(row);
      },
    } as unknown as CanvasRenderingContext2D;
    drawFlyover(ctx, flyover, 1024, 600, travel, 2);
    return Array.from({ length: 632 }, (_, n) => n - 16).filter((row) => !covered.has(row));
  }
  const pieces = [1024, 1024, 500].map((height) => ({ image: {} as CanvasImageSource, height }));
  const ground = { pieces, width: 1024, height: 2548 };

  it('goes round a looping ground for ever without a gap, even as the screen shakes', () => {
    for (let travel = 0; travel < 2548 * 3; travel += 7)
      expect(bare({ ...ground, loops: true }, travel)).toEqual([]);
  });

  it('covers the screen from end to end of a ground that does not loop', () => {
    for (const travel of [16, 700, 1900])
      expect(bare(ground, travel).filter((row) => row >= 0 && row < 600)).toEqual([]);
  });
});
