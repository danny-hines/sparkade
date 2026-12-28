// The first strips of a level's scenery, which a V2 shooter opens with
// (shooter2.openEarly, hshooter2.openEarly): as long as the whole will be, and
// the same as it as far as it says. A game swaps one for the other in flight on
// that promise.
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { CAVE_STYLES, CaveWalls, caveShape } from '@sparkade/archetypes';
import {
  caveLength,
  cutWalls,
  drawnWalls,
  joinWalls,
  wallAsk,
  wallsSoFar,
  type WallStrip,
} from '../src/assets/hshooter2-walls';
import { STRIP_HEIGHT, STRIP_WIDTH, joinStrips } from '../src/assets/shooter2-ground';
import { stripByStrip } from '../src/pipeline/painting';

const pixels = async (piece: Buffer) =>
  sharp(piece).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
/** Mean difference of two pictures over some of their pixels. */
const apart = (a: Buffer, b: Buffer, at: Iterable<number>) => {
  let sum = 0;
  let count = 0;
  for (const i of at) {
    for (let c = 0; c < 4; c++) sum += Math.abs(a[i * 4 + c]! - b[i * 4 + c]!);
    count += 4;
  }
  return sum / count;
};

describe('the first strips of a level’s ground', () => {
  it('are as the whole is up to where they say, at its full height', async () => {
    const strips = await Promise.all(
      ['#a03020', '#20a040', '#3040b0', '#c0c040'].map((background) =>
        sharp({ create: { width: STRIP_WIDTH, height: STRIP_HEIGHT, channels: 3, background } })
          .png()
          .toBuffer(),
      ),
    );
    const whole = await joinStrips(strips);
    expect(whole.painted).toBeUndefined();
    for (const count of [1, 2, 3]) {
      const some = await joinStrips(strips.slice(0, count), 4);
      expect(some.pieces).toHaveLength(whole.pieces.length);
      expect(some).toMatchObject({ width: whole.width, height: whole.height });
      // From the bottom up, where the level starts.
      const [a, b] = await Promise.all(
        [some, whole].map(async ({ pieces }) =>
          Buffer.concat((await Promise.all(pieces.map(pixels))).map(({ data }) => data).reverse()),
        ),
      );
      const row = (fromBottom: number) => {
        const y = whole.height - 1 - Math.floor(fromBottom);
        return Array.from({ length: 40 }, (_, x) => y * STRIP_WIDTH + x * 20);
      };
      for (let at = 0; at < some.painted! - 8; at += 40)
        expect(apart(a!, b!, row(at)), `row ${at} of ${count}`).toBeLessThan(3);
      expect(apart(a!, b!, row(some.painted! + 200))).toBeGreaterThan(20);
    }
  }, 60_000);
});

describe('the first strips of a level’s cave', () => {
  it('have the rock and the paint of the whole up to where they say', async () => {
    const count = 3;
    const shape = caveShape(7, Math.ceil(caveLength(count)), CAVE_STYLES.level1);
    const strips: WallStrip[] = [];
    for (const [n, colour] of ['#a04030', '#30a050', '#4050b0'].entries()) {
      const ask = await wallAsk(shape, n, strips.at(-1) ?? null);
      const { strip } = await cutWalls(await drawnWalls(ask.input, colour), ask, {
        checked: false,
      });
      strips.push(strip);
    }
    const [some, whole] = await Promise.all([
      wallsSoFar(strips.slice(0, 2), count),
      joinWalls(strips, count),
    ]);
    expect(some.pieces).toHaveLength(whole.pieces.length);
    expect(some).toMatchObject({ width: whole.width, height: whole.height });
    expect(some.painted).toBeGreaterThan(whole.width * 0.5);
    expect(some.painted).toBeLessThan(whole.width);
    // The rock the ship runs into, in units: two pixels each.
    const [a, b] = [new CaveWalls(some.rock), new CaveWalls(whole.rock)];
    let first = Infinity;
    for (let x = 0; x < whole.width / 2; x += 2)
      for (let y = 0; y < 288; y += 3)
        if (a.solidAt(x, y) !== b.solidAt(x, y)) first = Math.min(first, x);
    expect(first).toBeGreaterThanOrEqual(Math.floor(some.painted! / 2) - 2);
    let left = 0;
    for (const [n, piece] of whole.pieces.entries()) {
      const [a, b] = await Promise.all([pixels(some.pieces[n]!), pixels(piece)]);
      const { width, height } = b.info;
      const upTo = Math.min(width, some.painted! - left - 8);
      left += width;
      if (upTo <= 0) break;
      const at = function* () {
        for (let y = 0; y < height; y += 9) for (let x = 0; x < upTo; x += 11) yield y * width + x;
      };
      expect(apart(a.data, b.data, at()), `piece ${n}`).toBeLessThan(3);
    }
  }, 60_000);
});

describe('painting strip by strip', () => {
  const show = () => {
    const shown: string[] = [];
    return { shown, show: async (soFar: readonly string[]) => void shown.push(soFar.join('')) };
  };
  const strip = async (n: number) => 'abcd'[n]!;

  it('shows what there is once it is enough, and again with each but the last', async () => {
    const { shown, show: say } = show();
    expect(await stripByStrip({}, 4, strip, { least: 2, show: say })).toEqual([...'abcd']);
    expect(shown).toEqual(['ab', 'abc']);
  });

  it('shows in a cloud job’s pass only how far that one came', async () => {
    const { shown, show: say } = show();
    const upTo = (end: number) => async (n: number) => {
      if (n === end) throw new Error('not yet');
      return strip(n);
    };
    const pass = (end: number) =>
      stripByStrip({ inPasses: true }, 4, upTo(end), { least: 2, show: say });
    await expect(pass(1)).rejects.toThrow('not yet');
    expect(shown).toEqual([]);
    await expect(pass(3)).rejects.toThrow('not yet');
    expect(shown).toEqual(['abc']);
    expect(await pass(9)).toEqual([...'abcd']);
    expect(shown).toEqual(['abc']);
  });

  it('is through at the first one that cannot be painted', async () => {
    const paint = async (n: number) => (n < 3 ? strip(n) : null);
    expect(await stripByStrip({}, 4, paint, { least: 2 })).toEqual([...'abc']);
  });
});
