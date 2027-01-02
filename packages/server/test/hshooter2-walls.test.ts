import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { CAVE_STYLES, caveShape, type CaveShape } from '@sparkade/archetypes';
import {
  FAR_SHEET,
  WALL_OVERLAP,
  WALL_SHEET,
  WALL_STRIP,
  caveLength,
  cutWalls,
  drawnWalls,
  farView,
  wallAsk,
} from '../src/assets/hshooter2-walls';

/** How much more purple than green the paint is, on average: just inside its
 * edge, and well away from it. */
async function purpleOf(colour: string): Promise<{ rim: number; inside: number }> {
  const shape = caveShape(7, Math.ceil(caveLength(1)), CAVE_STYLES.level1);
  const ask = await wallAsk(shape, 0, null);
  const { strip } = await cutWalls(await drawnWalls(ask.input, colour), ask);
  const { data, info } = await sharp(strip.picture)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const at = (x: number, y: number) => (y * info.width + x) * 4;
  const purple = (i: number) => Math.min(data[i]!, data[i + 2]!) - data[i + 1]!;
  let rim = 0;
  let inside = 0;
  let count = 0;
  for (let x = 0; x < info.width; x += 3)
    for (let y = 40; y < info.height - 4; y++) {
      // The roof's lower edge: solid here, air a little further down.
      if (data[at(x, y) + 3]! < 250 || data[at(x, y + 3) + 3]! > 20) continue;
      rim += purple(at(x, y - 3));
      inside += purple(at(x, y - 20));
      count++;
    }
  expect(count).toBeGreaterThan(200);
  return { rim: rim / count, inside: inside / count };
}

describe('the edge of a painted cave', () => {
  it('keeps the purple of purple rock, and gives none of the magenta to other rock', async () => {
    const [mauve, green] = await Promise.all([purpleOf('#5e4668'), purpleOf('#4a5a4e')]);
    expect(mauve.inside).toBeGreaterThan(10);
    expect(mauve.rim).toBeGreaterThan(mauve.inside * 0.8);
    expect(green.rim).toBeLessThan(0);
  });
});

describe('a strip that carries on from another', () => {
  const PX = WALL_SHEET.width / WALL_STRIP;
  /** Where the first strip ends, which is where the second one carries on. */
  const SEAM = Math.floor(WALL_STRIP);
  /** How deep the roof of an outline comes in at x units of it, in units, past
   * the part that is never seen. */
  const roofOf = async (outline: Buffer) => {
    const { data, info } = await sharp(outline)
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    return (x: number) => {
      let y = 0;
      while (data[(y * info.width + Math.round(x * PX)) * 3 + 1]! > 60) y++;
      return y / PX;
    };
  };
  /** The roof of the second strip's outline, when the first one was painted
   * over `painted`, and as it is without any strip before it. */
  const second = async (shape: CaveShape, painted = shape) => {
    const ask = await wallAsk(shape, 0, null);
    const over = await wallAsk(painted, 0, null);
    const { strip } = await cutWalls(await drawnWalls(over.input), ask);
    const [next, alone] = await Promise.all([wallAsk(shape, 1, strip), wallAsk(shape, 1, null)]);
    return Promise.all([roofOf(next.wanted), roofOf(alone.wanted)]);
  };

  it('keeps to the outline where a wall steps up or down just before the seam', async () => {
    const width = Math.ceil(caveLength(2));
    const shapes: CaveShape[] = [];
    for (let seed = 1; seed < 4000 && shapes.length < 2; seed++) {
      const shape = caveShape(seed, width, CAVE_STYLES.level2, 'built');
      const step = shape.ceil[SEAM - 1]! - shape.ceil[SEAM - 14]!;
      // One that steps down and one that steps up.
      if (shapes.length ? step < -24 : step > 24) shapes.push(shape);
    }
    expect(shapes).toHaveLength(2);
    for (const shape of shapes) {
      const [next, alone] = await second(shape);
      for (let x = WALL_OVERLAP + 4; x < WALL_STRIP - 4; x += 30)
        expect(Math.abs(next(x) - alone(x)), `at ${Math.round(x)}`).toBeLessThan(1.5);
    }
  });

  it('starts where the paint came to lie, and eases back to its own outline', async () => {
    const shape = caveShape(7, Math.ceil(caveLength(2)), CAVE_STYLES.level1);
    const [next, alone] = await second(shape, { ...shape, ceil: shape.ceil.map((v) => v + 5) });
    const off = (x: number) => next(x) - alone(x);
    expect(off(WALL_OVERLAP)).toBeGreaterThan(3.5);
    expect(off(WALL_OVERLAP)).toBeLessThan(6.5);
    expect(Math.abs(off(WALL_OVERLAP + 400))).toBeLessThan(0.7);
  });
});

describe('a built wall that carries on', () => {
  it('runs level up to its next step, wherever the last strip left it', async () => {
    const shape = caveShape(7, Math.ceil(caveLength(2)), CAVE_STYLES.level1, 'built');
    const ask = await wallAsk(shape, 0, null);
    const { strip } = await cutWalls(await drawnWalls(ask.input), ask);
    const { wanted } = await wallAsk(shape, 1, { ...strip, end: { roof: 12, floor: 0 } });
    const { data, info } = await sharp(wanted).raw().toBuffer({ resolveWithObject: true });
    const depth = (x: number) => {
      let y = 0;
      while (data[(y * info.width + x) * info.channels + 1]! > 60) y++;
      return y;
    };
    // None of its slopes is the long, slight lean of a wall that is eased back.
    let lean = 0;
    let longest = 0;
    for (let x = 8; x < info.width; x += 8) {
      const by = Math.abs(depth(x) - depth(x - 8));
      lean = by > 0 && by < 5 ? lean + 1 : 0;
      longest = Math.max(longest, lean);
    }
    expect(longest).toBeLessThan(3);
  });
});

describe('walls that were painted too thick', () => {
  const shape = caveShape(7, Math.ceil(caveLength(2)), CAVE_STYLES.level1, 'jagged');
  const thick = {
    ...shape,
    ceil: shape.ceil.map((v) => v + 32),
    floor: shape.floor.map((v) => v + 32),
  };
  const raw = (picture: Buffer) => sharp(picture).ensureAlpha().raw().toBuffer();
  /** How much of a cut strip is rock. */
  const rock = async (picture: Buffer) => {
    const data = await raw(picture);
    let solid = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i]! > 128) solid++;
    return solid / (data.length / 4);
  };

  it('are slid back to where they were drawn', async () => {
    const [ask, over] = await Promise.all([wallAsk(shape, 0, null), wallAsk(thick, 0, null)]);
    const [right, wrong] = await Promise.all([drawnWalls(ask.input), drawnWalls(over.input)]);
    const [asDrawn, slid] = await Promise.all([cutWalls(right, ask), cutWalls(wrong, ask)]);
    const [a, b] = await Promise.all([rock(asDrawn.strip.picture), rock(slid.strip.picture)]);
    expect(Math.abs(a - b)).toBeLessThan(0.02);
    // And the next strip carries on from where they are now.
    expect(Math.abs(slid.strip.end.roof)).toBeLessThan(4);
    expect(Math.abs(slid.strip.end.floor)).toBeLessThan(4);
  });

  it('stay straight where they were built straight', async () => {
    const built = caveShape(7, Math.ceil(caveLength(1)), CAVE_STYLES.level1, 'built');
    // A roof painted level across all of its steps, and too low.
    const level = { ...built, ceil: built.ceil.map(() => Math.max(...built.ceil)) };
    const [ask, over] = await Promise.all([wallAsk(built, 0, null), wallAsk(level, 0, null)]);
    const { strip } = await cutWalls(await drawnWalls(over.input), ask);
    const data = await raw(strip.picture);
    const { width } = await sharp(strip.picture).metadata();
    const depths = new Set<number>();
    for (let x = 8; x < width - 8; x += 16) {
      let y = 0;
      while (data[(y * width + x) * 4 + 3]! > 128) y++;
      depths.add(y);
    }
    expect(Math.max(...depths) - Math.min(...depths)).toBeLessThan(3);
    expect(Math.max(...depths)).toBeLessThan(2 * Math.max(...built.ceil));
  });

  it('are still refused when the way was painted shut', async () => {
    const [ask, over] = await Promise.all([wallAsk(shape, 0, null), wallAsk(thick, 0, null)]);
    const shut = await sharp(over.input)
      .composite([
        {
          input: {
            create: { width: 700, height: WALL_SHEET.height, channels: 3, background: '#7a7a7a' },
          },
          left: WALL_SHEET.width - 700,
          top: 0,
        },
      ])
      .png()
      .toBuffer();
    await expect(cutWalls(await drawnWalls(shut), ask)).rejects.toThrow('not where they were');
  });

  it('stay put where they carry on from the strip before them', async () => {
    const first = await wallAsk(shape, 0, null);
    const { strip } = await cutWalls(await drawnWalls(first.input), first);
    const [ask, over] = await Promise.all([wallAsk(shape, 1, strip), wallAsk(thick, 1, null)]);
    const joined = Math.round(WALL_OVERLAP * (WALL_SHEET.width / WALL_STRIP));
    const before = await sharp(ask.input)
      .extract({ left: 0, top: 0, width: joined, height: WALL_SHEET.height })
      .toBuffer();
    const painting = await sharp(await drawnWalls(over.input))
      .composite([{ input: before, left: 0, top: 0 }])
      .png()
      .toBuffer();
    const [slid, asPainted] = await Promise.all([
      cutWalls(painting, ask),
      cutWalls(painting, ask, { checked: false }),
    ]);
    const [a, b] = await Promise.all([raw(slid.strip.picture), raw(asPainted.strip.picture)]);
    const { width, height } = await sharp(slid.strip.picture).metadata();
    const apart = (from: number, to: number) => {
      let sum = 0;
      for (let y = 0; y < height; y += 3)
        for (let x = from; x < to; x += 3)
          sum += Math.abs(a[(y * width + x) * 4 + 3]! - b[(y * width + x) * 4 + 3]!);
      return sum / (((to - from) * height) / 9);
    };
    const edge = Math.floor((joined / WALL_SHEET.width) * width);
    expect(apart(0, edge - 12)).toBeLessThan(1);
    expect(apart(edge + 400, width)).toBeGreaterThan(20);
  });
});

describe('what lies far behind a cave', () => {
  const seen = async (background: string) => {
    const { width, height } = FAR_SHEET;
    const painting = await sharp({ create: { width, height, channels: 3, background } })
      .png()
      .toBuffer();
    const { pieces } = await farView(painting, false);
    const { channels } = await sharp(pieces[0]).stats();
    const [r, g, b] = channels.map(({ mean }) => mean) as [number, number, number];
    return { r, g, b, bright: 0.299 * r + 0.587 * g + 0.114 * b };
  };

  it('is dimmed when it was painted too pale for the shots to show, and keeps its colour', async () => {
    const peach = await seen('#d89f80');
    expect(peach.bright).toBeGreaterThan(118);
    expect(peach.bright).toBeLessThan(134);
    // Not greyed: its red stands out from its blue as much as before.
    expect(peach.r / peach.b).toBeGreaterThan(0xd8 / 0x80);
  });

  it('is left as it was painted otherwise', async () => {
    const blue = await seen('#50688c');
    expect(Math.abs(blue.r - 0x50)).toBeLessThan(4);
    expect(Math.abs(blue.g - 0x68)).toBeLessThan(4);
    expect(Math.abs(blue.b - 0x8c)).toBeLessThan(4);
  });
});
