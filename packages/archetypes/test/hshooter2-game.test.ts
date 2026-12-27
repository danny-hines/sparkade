// The painted horizontal shooter with no pictures: a whole game from the first
// cave to the boss's end, and what a cave asks of those who fly in it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EngineContext, InputSnapshot } from '@sparkade/engine';
import {
  LOGICAL_BUTTONS,
  type HShooter2Spec,
  type HShooterSpec,
  type HShooterStage,
  type LogicalButton,
  type StageWave,
} from '@sparkade/shared';
import { hshooter2Archetype, toHShooter2Spec, type HShooter2Art } from '../src/hshooter2/index';
import { CAVE_H, CAVE_STYLES, caveShape, chamberShape, shapeRock } from '../src/hshooter2/cave';
import { shipOutline } from '../src/hshooter2/ship';
import { drawStrip } from '../src/hshooter2/strip';
import { CAST_LATER, CAST_THINGS } from '../src/shooter/cast';
import golden from '../../generation/golden/golden-hshooter.json';
import { goldenPlatformerSpec, stubEngine } from './platformer2-fixtures';

const DT = 1 / 60;
const input = (...held: LogicalButton[]) =>
  Object.fromEntries(
    LOGICAL_BUTTONS.map((button) => [
      button,
      { held: held.includes(button), pressed: false, released: false },
    ]),
  ) as InputSnapshot;

/** Pictures nobody looks at. */
const canvas = (width = 60, height = 30) => {
  const context: unknown = new Proxy(
    {},
    {
      get: (_target, key) =>
        key === 'getImageData'
          ? (...box: number[]) => ({
              data: new Uint8ClampedArray(box[2]! * box[3]! * 4).fill(255),
              width: box[2],
              height: box[3],
            })
          : key === 'createRadialGradient' || key === 'createLinearGradient'
            ? () => ({ addColorStop: () => undefined })
            : () => undefined,
      set: () => true,
    },
  );
  return { width, height, getContext: () => context } as unknown as HTMLCanvasElement;
};
beforeEach(() => void vi.stubGlobal('document', { createElement: () => canvas() }));
afterEach(() => void vi.unstubAllGlobals());

const WIDTH = 2000;
const strip = (width: number) => ({ width, height: CAVE_H, pieces: [] });
const cave = (seed: number, style: keyof typeof CAVE_STYLES) => ({
  ...strip(WIDTH),
  rock: shapeRock(caveShape(seed, WIDTH, CAVE_STYLES[style]), 2),
});
const art = (startAt = 0): HShooter2Art => ({
  ship: { image: canvas(), width: 220, height: 80 },
  cast: {
    atlas: canvas(512, 512),
    frames: Object.fromEntries(
      [...CAST_THINGS, ...CAST_LATER].map((name) => [name, { x: 0, y: 0, w: 72, h: 60 }]),
    ) as unknown as HShooter2Art['cast']['frames'],
    glow: { enemy: '#ff4aa0', player: '#7fe9ff' },
    boss: { stages: [canvas()], w: 420, h: 260, core: { x: 60, y: 130 } },
  },
  caves: {
    level1: cave(1, 'level1'),
    level2: cave(2, 'level2'),
    level3: cave(3, 'level3'),
    boss: { ...strip(1376), rock: shapeRock(chamberShape(4, 1376), 2) },
  },
  backdrops: {},
  startAt,
});

const wave = (t: number, enemyType: StageWave['enemyType'], count: number): StageWave => ({
  t,
  enemyType,
  count,
  formation: 'line',
  path: enemyType === 'kamikaze' ? 'dive' : 'hold',
  hp: enemyType === 'lancer' ? 40 : 2,
  fireRate: 0.6,
});
const stage = (waves: StageWave[]): HShooterStage => ({
  durationS: 20,
  scroll: 62,
  waves,
  pickups: [{ t: 4, type: 'shield' }],
  pace: 1,
  volley: 1,
});
const spec = (): HShooter2Spec =>
  toHShooter2Spec(
    golden as unknown as HShooterSpec,
    {
      sizes: { ship: 1, enemies: 1 },
      stages: {
        level1: stage([wave(2, 'popcorn', 4), wave(8, 'turret', 3)]),
        level2: stage([wave(2, 'minelayer', 2), wave(9, 'weaver', 3)]),
        level3: stage([wave(2, 'lancer', 2), wave(12, 'kamikaze', 4)]),
      },
    } as unknown as HShooter2Spec['flight'],
  );

interface Inside {
  px: number;
  py: number;
  scrollX: number;
  levelIndex: number;
  phase: string;
  ship: { hull: { x: number; y: number }[] };
  walls: { solidAt(x: number, y: number): boolean };
  foes: { active: boolean; type: string; state: number; x: number; y: number }[];
  boss: { hp: number; y: number } | null;
  invulnT: number;
  result: { outcome?: string; victory?: boolean } | null;
}
function start(at = 0) {
  const engine = Object.assign(stubEngine(goldenPlatformerSpec()), {
    renderer: { juice: 1 },
    rng: {
      next: () => 0.4,
      range: (a: number, b: number) => a + (b - a) * 0.4,
      int: (a: number) => a,
      chance: () => true,
    },
  }) as unknown as EngineContext;
  const game = hshooter2Archetype(art(at)).create(engine, spec());
  game.start();
  return { game, inside: game as unknown as Inside };
}

describe('a painted horizontal shooter', () => {
  it('is won by one who flies level and fires, and never leaves the ship in rock', () => {
    const { game, inside } = start();
    const levels = new Set<number>();
    for (let step = 0; step < 60 * 240 && !game.result; step++) {
      // Nothing hurts this pilot, who only follows what is ahead.
      inside.invulnT = 1;
      levels.add(inside.levelIndex);
      const goal = inside.boss?.y ?? inside.py;
      game.update(
        DT,
        input(
          'Y',
          ...(goal > inside.py + 3 ? ['DOWN' as const] : []),
          ...(goal < inside.py - 3 ? ['UP' as const] : []),
        ),
      );
      if (inside.phase !== 'play') continue;
      for (const { x, y } of inside.ship.hull)
        expect(inside.walls.solidAt(inside.px + x, inside.py + y)).toBe(false);
      expect(inside.px).toBeGreaterThan(inside.scrollX);
    }
    expect([...levels]).toEqual([0, 1, 2, 3]);
    expect(game.result).not.toBeNull();
    expect(game.hud.score).toBeGreaterThan(0);
  });

  it('keeps two beam ships out of each other and out of the rock', () => {
    const { game, inside } = start(2);
    let together = 0;
    for (let step = 0; step < 60 * 14; step++) {
      inside.invulnT = 1;
      game.update(DT, input());
      const pair = inside.foes.filter((f) => f.active && f.type === 'lancer' && f.state === 4);
      if (pair.length < 2) continue;
      together++;
      // 72 by 60 pixels are 30 units tall. They close up only as the cave does.
      expect(Math.abs(pair[0]!.y - pair[1]!.y)).toBeGreaterThan(26);
      for (const { x, y } of pair) expect(inside.walls.solidAt(x, y)).toBe(false);
    }
    expect(together).toBeGreaterThan(60 * 4);
  });
});

describe('a long picture in pieces', () => {
  it('is drawn at whole pixels, each piece where the last one ends, over the whole view', () => {
    const strip = {
      width: 1800,
      height: 632,
      pieces: [1024, 776].map((width) => ({ image: canvas(), width })),
    };
    for (const loops of [false, true])
      for (let at = 0; at < (loops ? 2400 : 380); at += 13.37) {
        const drawn: [number, number][] = [];
        const ctx = {
          drawImage: (_image: unknown, x: number, _y: number, w: number) => drawn.push([x, x + w]),
        } as unknown as CanvasRenderingContext2D;
        drawStrip(ctx, strip, at, 512, { loops });
        for (const [x] of drawn) expect(x * 2).toBe(Math.round(x * 2));
        for (let n = 1; n < drawn.length; n++) expect(drawn[n]![0]).toBe(drawn[n - 1]![1]);
        expect(drawn[0]![0]).toBeLessThanOrEqual(at < 8 && !loops ? 0 : -8);
        expect(drawn.at(-1)![1]).toBeGreaterThanOrEqual(loops ? 520 : 512);
      }
  });
});

describe('the open air in a cave', () => {
  it('is skipped, but never any of the rock around it', () => {
    const strip = { width: 1024, height: 632, pieces: [{ image: canvas(), width: 1024 }] };
    const rows: [number, number][] = [];
    const ctx = {
      drawImage: (...a: number[]) => {
        const [, , from, , tall, , y, , h] = a as [number, ...number[]];
        // Neither stretched nor shifted.
        expect(h! * 2).toBe(tall);
        expect((y! + 8) * 2).toBe(from);
        rows.push([y!, y! + h!]);
      },
    } as unknown as CanvasRenderingContext2D;
    drawStrip(ctx, strip, 0, 512, { bare: () => ({ top: 80, bottom: 224 }) });
    const [roof, floor] = rows as [[number, number], [number, number]];
    expect(rows).toHaveLength(2);
    expect(roof[0]).toBe(-8);
    expect(roof[1]).toBeGreaterThan(80);
    expect(floor[0]).toBeLessThan(224);
    expect(floor[1]).toBe(308);
    // And most of the air is.
    expect(floor[0] - roof[1]).toBeGreaterThan(120);
  });
});

describe('what a ship’s picture says of it', () => {
  it('puts the flame at the end of its body, not at the tip of its tail fin', () => {
    const [w, h] = [100, 50];
    const rgba = new Uint8ClampedArray(w * h * 4);
    const fill = (x0: number, y0: number, x1: number, y1: number) => {
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) rgba[(y * w + x) * 4 + 3] = 255;
    };
    // A body from 8 on, and a fin that reaches back over it to 0.
    fill(8, 30, 100, 44);
    fill(0, 2, 20, 30);
    const { stern, nose } = shipOutline(rgba, w, h);
    expect((stern.x + 0.5) * w).toBeCloseTo(8.5, 0);
    expect((stern.y + 0.5) * h).toBeCloseTo(37, 0);
    expect((nose.y + 0.5) * h).toBeCloseTo(37, 0);
    expect((nose.x + 0.5) * w).toBeGreaterThan(98);
  });
});
