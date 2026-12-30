// Whether a painted racer's wheels are found, and only its wheels: no provider,
// the paintings here are the models themselves with something done to them.
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { RACING2_RIDES, RACING2_WHEELED } from '@sparkade/shared';
import {
  RACER_BODIES,
  boardPicture,
  boardSize,
  boardWheels,
  racerBoard,
} from '../src/assets/racing2-boards';
import { cutRacer, packRacers, racerPortrait } from '../src/assets/racing2-racers';
import { smoothTyres } from '../src/assets/racing2-wheels';
import type { Raster } from '../src/assets/shooter2-raster';

/** A board painted in one dark rubber all over, every other row of it light. */
function ribbed(size: { width: number; height: number }): Raster {
  const { width: w, height: h } = size;
  const data = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    // No two dots of a painting are quite alike.
    const grain = (i * 7919) % 13;
    data.fill((Math.floor(i / w) % 8 < 4 ? 38 : 58) + grain, i * 4, i * 4 + 3);
  }
  for (let i = 3; i < data.length; i += 4) data[i] = 255;
  return { data, w, h };
}
const cellOf = (ride: 'kart' | 'moto', n: number) => {
  const { cols, cell } = racerBoard(ride, 'player');
  return { x: (n % cols) * cell[0], y: Math.floor(n / cols) * cell[1], w: cell[0], h: cell[1] };
};

describe('the wheels of a racing2 racer', () => {
  it('have a map for every board of a ride that rolls, and for no other', async () => {
    for (const ride of RACING2_RIDES)
      for (const body of RACER_BODIES) {
        const map = await boardWheels(ride, body);
        if (!RACING2_WHEELED.includes(ride)) {
          expect(map).toBeNull();
          continue;
        }
        const { width, height } = boardSize(racerBoard(ride, body));
        expect([map!.w, map!.h, map!.data.length]).toEqual([width, height, width * height * 4]);
      }
  });

  it('lose the tread they were painted with, and nothing else changes', async () => {
    const guide = (await boardWheels('kart', 'player'))!;
    const paint = ribbed(boardSize(racerBoard('kart', 'player')));
    const before = Buffer.from(paint.data);
    // Seen straight from behind.
    const cell = cellOf('kart', 5);
    const map = smoothTyres('kart', paint, guide, cell, 0, 0);
    let [tread, ribs, ribsBefore, elsewhere] = [0, 0, 0, 0];
    for (let j = 1; j < cell.h; j++)
      for (let i = 0; i < cell.w; i++) {
        const at = ((cell.y + j) * paint.w + cell.x + i) * 4;
        const above = at - paint.w * 4;
        const m = (j * cell.w + i) * 3;
        if (map[m + 1]! > 200 && map[m + 1 - cell.w * 3]! > 200) {
          tread++;
          ribs += Math.abs(paint.data[at]! - paint.data[above]!);
          ribsBefore += Math.abs(before[at]! - before[above]!);
        } else if (!map[m + 1] && paint.data[at] !== before[at]) elsewhere++;
      }
    expect(tread).toBeGreaterThan(8000);
    expect(ribs).toBeLessThan(ribsBefore * 0.25);
    expect(elsewhere).toBe(0);
  });

  it('roll away from us: the count of lugs goes up from the ground over the top', async () => {
    for (const ride of ['kart', 'moto'] as const) {
      const guide = (await boardWheels(ride, 'player'))!;
      const cell = cellOf(ride, ride === 'kart' ? 5 : 3);
      const paint = ribbed(boardSize(racerBoard(ride, 'player')));
      const map = smoothTyres(ride, paint, guide, cell, 0, 0);
      let climbs = 0;
      let falls = 0;
      for (let i = 0; i < cell.w; i++)
        for (let j = 0; j + 6 < cell.h; j++) {
          const [low, high] = [((j + 6) * cell.w + i) * 3, (j * cell.w + i) * 3];
          if (map[low + 1]! < 200 || map[high + 1]! < 200) continue;
          if (map[high]! > map[low]!) climbs++;
          else if (map[high]! < map[low]!) falls++;
        }
      expect(climbs, ride).toBeGreaterThan(4000);
      // Only from the top of a back wheel to a front one standing behind it.
      expect(falls, ride).toBeLessThan(climbs * 0.03);
    }
  });

  it('are left alone where the painter hung a leaf or a sleeve over them', async () => {
    const guide = (await boardWheels('kart', 'player'))!;
    const paint = ribbed(boardSize(racerBoard('kart', 'player')));
    const cell = cellOf('kart', 5);
    // The upper part of the left quarter of the view is green.
    const hem = Math.round(cell.h * 0.7);
    for (let j = 0; j < hem; j++)
      for (let i = 0; i < cell.w / 4; i++)
        paint.data.set([70, 110, 40], ((cell.y + j) * paint.w + cell.x + i) * 4);
    const map = smoothTyres('kart', paint, guide, cell, 0, 0);
    let [green, black] = [0, 0];
    for (let q = 0; q < cell.w * cell.h; q++)
      if (map[q * 3 + 1]! > 100) {
        if (q % cell.w < cell.w / 4 && q < hem * cell.w) green++;
        else black++;
      }
    expect(green).toBe(0);
    expect(black).toBeGreaterThan(4000);
  });

  it('are packed where the racers are, and painted portraits keep their tread', async () => {
    const board = await boardPicture('kart', 'player', 'green');
    const cut = await cutRacer(board, 'kart', 'player', 'green');
    const { sheet, wheels } = await packRacers('kart', [{ shape: 'player', views: cut.views }]);
    const { data, info } = await sharp(wheels!).raw().toBuffer({ resolveWithObject: true });
    expect([info.width, info.height, info.channels]).toEqual([1024, 1024, 3]);
    const cuts = sheet.racers[0]!.blocks.flatMap((block) => [...block.cuts!]);
    // Tread in every view, low and to the sides of it; none in the gaps between.
    const inside = new Uint8Array(1024 * 1024);
    for (const [x, y, w, h] of cuts) {
      let tread = 0;
      let high = 0;
      for (let j = y >> 1; j < (y + h) >> 1; j++)
        for (let i = x >> 1; i < (x + w) >> 1; i++) {
          inside[j * 1024 + i] = 1;
          if (data[(j * 1024 + i) * 3 + 1]! < 128) continue;
          tread++;
          if (j < (y + h * 0.3) / 2) high++;
        }
      expect(tread / ((w * h) / 4)).toBeGreaterThan(0.04);
      expect(high).toBe(0);
    }
    let stray = 0;
    for (let q = 0; q < 1024 * 1024; q++) if (!inside[q] && data[q * 3 + 1]! > 200) stray++;
    // Half a dot round the edge of each.
    expect(stray).toBeLessThan(cuts.length * 120);

    // What the cover is painted after is the racer as it was painted.
    const plain = cut.views.map(({ rolling: _, ...view }) => view);
    expect(
      (await racerPortrait('kart', 'player', cut)).equals(
        await racerPortrait('kart', 'player', { views: plain }),
      ),
    ).toBe(true);
    expect(cut.views[5]!.rolling!.picture.equals(cut.views[5]!.picture)).toBe(false);
    const { wheels: none } = await packRacers('kart', [{ shape: 'player', views: plain }]);
    expect(none).toBeUndefined();
  }, 60_000);
});
