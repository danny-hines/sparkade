import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { CAVE_STYLES, caveShape } from '@sparkade/archetypes';
import {
  FAR_SHEET,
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
