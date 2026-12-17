import { describe, expect, it } from 'vitest';
import { makeWeather, WEATHER_KINDS } from '@sparkade/engine';

const PALETTE = [
  '#000000',
  '#1a1c2c',
  '#29366f',
  '#3b5dc9',
  '#41a6f6',
  '#38b764',
  '#a7f070',
  '#ffcd75',
  '#b13e53',
  '#ef7d57',
  '#5d275d',
  '#e04040',
  '#ffa300',
  '#ffd75e',
  '#94b0c2',
  '#f4f4f4',
];

/** Minimal 2D-context stand-in that logs the geometry of every draw call. */
function recCtx() {
  const ops: string[] = [];
  const ctx = {
    globalAlpha: 1,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    fillRect: (x: number, y: number, w: number, h: number) =>
      ops.push(`R${x | 0},${y | 0},${w | 0},${h | 0}`),
    strokeRect: () => {},
    beginPath: () => {},
    moveTo: (x: number, y: number) => ops.push(`M${x | 0},${y | 0}`),
    lineTo: (x: number, y: number) => ops.push(`L${x | 0},${y | 0}`),
    stroke: () => {},
    arc: (x: number, y: number, r: number) => ops.push(`A${x | 0},${y | 0},${r | 0}`),
    fill: () => {},
    save: () => {},
    restore: () => {},
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, ops };
}

describe('weather overlays', () => {
  it('every kind constructs, updates and draws for two seconds without throwing', () => {
    for (const kind of WEATHER_KINDS) {
      const w = makeWeather(kind, PALETTE, 12345);
      const { ctx } = recCtx();
      expect(() => {
        for (let i = 0; i < 120; i++) {
          w.update(1 / 60);
          w.draw(ctx, i * 3, 0);
        }
      }, kind).not.toThrow();
    }
  });

  it("'none' draws nothing", () => {
    const w = makeWeather('none', PALETTE, 1);
    const { ctx, ops } = recCtx();
    for (let i = 0; i < 60; i++) {
      w.update(1 / 60);
      w.draw(ctx, 0, 0);
    }
    expect(ops.length).toBe(0);
  });

  it('every kind except none actually renders (guards a missing KINDS entry)', () => {
    for (const kind of WEATHER_KINDS) {
      if (kind === 'none') continue;
      const w = makeWeather(kind, PALETTE, 5);
      const { ctx, ops } = recCtx();
      for (let i = 0; i < 20; i++) {
        w.update(1 / 60);
        w.draw(ctx, i * 4, 0);
      }
      expect(ops.length, `${kind} should draw something`).toBeGreaterThan(0);
    }
  });

  it('is deterministic for a given seed and varies across seeds', () => {
    const run = (seed: number): string => {
      const w = makeWeather('rain', PALETTE, seed);
      const { ctx, ops } = recCtx();
      for (let i = 0; i < 30; i++) {
        w.update(1 / 60);
        w.draw(ctx, i, 0);
      }
      return ops.join('|');
    };
    expect(run(999)).toBe(run(999)); // same seed → identical
    expect(run(999)).not.toBe(run(1000)); // different seed → different field
  });

  it('stays within a bounded per-frame primitive budget (Pi 3B+)', () => {
    for (const kind of WEATHER_KINDS) {
      const w = makeWeather(kind, PALETTE, 7);
      const { ctx, ops } = recCtx();
      w.update(1 / 60);
      w.draw(ctx, 0, 0);
      expect(ops.length, `${kind} primitives/frame`).toBeLessThanOrEqual(160);
    }
  });
});

/** A stand-in for the calls the painted style makes, logging shapes and scale. */
function paintCtx() {
  const ops: string[] = [];
  const scales: number[] = [];
  const ctx = {
    globalAlpha: 1,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    fillRect: (x: number, y: number, w: number, h: number) =>
      ops.push(`R${x | 0},${y | 0},${w | 0},${h | 0}`),
    beginPath: () => {},
    moveTo: (x: number, y: number) => ops.push(`M${x.toFixed(1)},${y.toFixed(1)}`),
    lineTo: (x: number, y: number) => ops.push(`L${x.toFixed(1)},${y.toFixed(1)}`),
    quadraticCurveTo: () => ops.push('Q'),
    arc: (x: number, y: number, r: number) =>
      ops.push(`A${x.toFixed(1)},${y.toFixed(1)},${r.toFixed(2)}`),
    ellipse: (x: number, y: number) => ops.push(`E${x.toFixed(1)},${y.toFixed(1)}`),
    stroke: () => {},
    fill: () => {},
    save: () => {},
    restore: () => {},
    translate: (x: number, y: number) => ops.push(`T${x.toFixed(1)},${y.toFixed(1)}`),
    rotate: () => {},
    scale: (x: number, y: number) => {
      scales.push(x, y);
    },
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, ops, scales };
}

describe('painted weather (platformer2)', () => {
  it('every kind draws soft shapes and never a square', () => {
    for (const kind of WEATHER_KINDS) {
      const w = makeWeather(kind, PALETTE, 5, 'painted');
      const { ctx, ops } = paintCtx();
      for (let i = 0; i < 20; i++) {
        w.update(1 / 60);
        w.draw(ctx, i * 4, 0, 2);
      }
      if (kind === 'none') {
        expect(ops).toEqual([]);
        continue;
      }
      expect(ops.length, `${kind} should draw something`).toBeGreaterThan(0);
      // The only rectangle is a storm's full-screen lightning flash.
      expect(
        ops.filter((op) => op.startsWith('R') && op !== 'R0,0,512,300'),
        kind,
      ).toEqual([]);
    }
  });

  it('fits the whole field to a zoomed world, and leaves an unzoomed one alone', () => {
    const zoomed = paintCtx();
    const snow = makeWeather('snow', PALETTE, 9, 'painted');
    snow.update(1 / 60);
    snow.draw(zoomed.ctx, 0, 0, 2);
    expect(zoomed.scales).toEqual([0.5, 0.5]);
    // All 90 flakes are drawn, each as a core and two fainter rings.
    expect(zoomed.ops).toHaveLength(270);

    const flat = paintCtx();
    snow.draw(flat.ctx, 0, 0);
    expect(flat.scales).toEqual([]);
    // Sizes stay in world units: twice as many field units when zoomed by 2.
    const radius = (op: string) => Number(op.split(',')[2]);
    expect(radius(zoomed.ops[0]!)).toBeCloseTo(2 * radius(flat.ops[0]!), 1);
  });

  it('moves between grid positions with the camera', () => {
    const leaves = makeWeather('leaves', PALETTE, 3, 'painted');
    leaves.update(1 / 60);
    const at = (scrollX: number) => {
      const { ctx, ops } = paintCtx();
      leaves.draw(ctx, scrollX, 0, 2);
      return ops[0]!;
    };
    // A quarter of a world unit of camera travel moves a leaf a part of a unit.
    expect(at(0.25)).not.toBe(at(0));
  });
});

describe('painted weather and the camera', () => {
  /** Where each rain streak starts, in field units (two to a world unit at zoom 2). */
  const starts = (scrollX: number, scrollY: number) => {
    const rain = makeWeather('rain', PALETTE, 21, 'painted');
    rain.update(1 / 60);
    const { ctx, ops } = paintCtx();
    rain.draw(ctx, scrollX, scrollY, 2);
    return ops
      .filter((op) => op.startsWith('M'))
      .map((op) => op.slice(1).split(',').map(Number) as [number, number]);
  };
  const wrapped = (delta: number, span: number) => ((delta % span) + span) % span;

  it('passes at the speed of the ground or faster, never slower', () => {
    const before = starts(0, 0);
    const after = starts(10, 0);
    expect(before).toHaveLength(60);
    const moved = before.map(([x], i) => wrapped(x - after[i]![0], 512));
    // The camera went 10 world units right: the ground went 20 field units
    // left. Each streak goes that far, or up to 1.4 times as far if nearer.
    for (const distance of moved) {
      expect(distance).toBeGreaterThanOrEqual(19.9);
      expect(distance).toBeLessThanOrEqual(28.1);
    }
    // Not all at one depth.
    expect(Math.max(...moved) - Math.min(...moved)).toBeGreaterThan(5);
  });

  it('passes the same way when the camera moves up or down', () => {
    const before = starts(0, 0);
    const after = starts(0, 10);
    const moved = before.map(([, y], i) => wrapped(y - after[i]![1], 348));
    for (const distance of moved) {
      expect(distance).toBeGreaterThanOrEqual(19.9);
      expect(distance).toBeLessThanOrEqual(28.1);
    }
  });
});

describe('pixel weather and a zoomed world', () => {
  it('draws exactly as before whatever zoom it is told', () => {
    for (const kind of WEATHER_KINDS) {
      const run = (zoom?: number): string => {
        const w = makeWeather(kind, PALETTE, 11);
        const { ctx, ops } = recCtx();
        for (let i = 0; i < 10; i++) {
          w.update(1 / 60);
          w.draw(ctx, i * 3, 0, zoom);
        }
        return ops.join('|');
      };
      expect(run(2), kind).toBe(run());
    }
  });
});
