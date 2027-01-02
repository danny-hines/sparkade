// The painted horizontal shooter with no pictures: a whole game from the first
// cave to the boss's end, and what a cave asks of those who fly in it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CardContent } from '@sparkade/engine';
import { hshooter2Archetype } from '../src/hshooter2/index';
import { shipOutline } from '../src/hshooter2/ship';
import { drawStrip } from '../src/hshooter2/strip';
import { WALL_FORMS, type WallForm } from '../src/hshooter2/wall-forms';
import { DT, canvas, input, shooterEngine, sideArt, sideSpec } from './shooter-fixtures';

beforeEach(() => void vi.stubGlobal('document', { createElement: () => canvas() }));
afterEach(() => void vi.unstubAllGlobals());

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
function start(at = 0, form?: WallForm) {
  const { engine } = shooterEngine();
  const game = hshooter2Archetype(sideArt(at, form)).create(engine, sideSpec());
  game.start();
  return { game, inside: game as unknown as Inside };
}

describe('a painted horizontal shooter', () => {
  it.each(WALL_FORMS)('is won by one who flies level and fires, never left in rock: %s', (form) => {
    const { game, inside } = start(0, form);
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

  it('shows the boss on the card where it speaks, and the player on every other', () => {
    const PLAYER = { of: 'player' } as unknown as CanvasImageSource;
    const cards = [0, 3].flatMap((at) => {
      const { engine, told } = shooterEngine({ portrait: PLAYER });
      hshooter2Archetype(sideArt(at)).create(engine, sideSpec()).start();
      return told.cards.flat() as CardContent[];
    });
    const boss = cards.filter((card) => card.artRole === 'boss');
    expect(boss).toHaveLength(1);
    expect(boss[0]!.title).toBe(sideSpec().boss.name);
    expect(boss[0]!.portrait).toMatchObject({ width: 128, height: 128 });
    const others = cards.filter((card) => card !== boss[0]);
    expect(others.length).toBeGreaterThan(0);
    expect(others.every((card) => card.portrait === PLAYER)).toBe(true);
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
