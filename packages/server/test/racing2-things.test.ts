import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { PROP_CELLS, SCENERIES, propCells, type Scenery } from '../src/assets/racing2-places';
import {
  THING_ROWS,
  THINGS_PAINTED,
  THINGS_SIZE,
  thingsPicture,
  type Spot,
} from '../src/assets/racing2-things';

const { width: W, height: H } = THINGS_PAINTED;
/** A sheet as a painter would leave it: rows and order kept, columns only about,
 * every thing a block of its own grey. `leave`: which are missing, by count. */
async function sheetOf(place: Scenery, leave: readonly number[] = [], more = ''): Promise<Buffer> {
  const rows = THING_ROWS[place];
  const high = H / rows.length;
  let n = 0;
  const blocks = rows.flatMap((spots, row) => {
    const columns = spots.reduce<number>((sum, spot) => sum + (spot === 4 ? 2 : 1), 0);
    let at = 0;
    return spots.map((spot) => {
      const wide = ((spot === 4 ? 2 : 1) * W) / columns;
      const [k, x] = [n++, at + wide * (0.16 + (n % 3) * 0.03)];
      at += wide;
      const y = row * high + high * (0.12 + (k % 4) * 0.02);
      const grey = 60 + k * 9;
      return leave.includes(k)
        ? ''
        : `<rect x="${x}" y="${y}" width="${wide * 0.6}" height="${high * 0.68}" fill="rgb(${grey},${grey},${grey})"/>`;
    });
  });
  return sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="#00ff00"/>${blocks.join('')}${more}</svg>`,
    ),
  )
    .png()
    .toBuffer();
}
const spotsOf = (place: Scenery): Spot[] => THING_ROWS[place].flat();
const counted = (spots: readonly Spot[]) =>
  Object.fromEntries([...new Set(spots)].map((s) => [s, spots.filter((t) => t === s).length]));

describe('one large sheet of things beside a track', () => {
  it.each(SCENERIES)(
    '%s: cuts every thing out for its own spot, apart on one sheet',
    async (place) => {
      const { webp, size, list } = await thingsPicture(await sheetOf(place), place, 'green');
      expect(counted(list.map(({ spot }) => spot))).toEqual(counted(spotsOf(place)));
      const { width, height } = await sharp(webp).metadata();
      expect([width, height]).toEqual([...THINGS_SIZE]);
      expect(size).toEqual(THINGS_SIZE);
      for (const [n, { box, fill }] of list.entries()) {
        const [x, y, w, h] = box;
        expect(x + w).toBeLessThanOrEqual(THINGS_SIZE[0]);
        expect(y + h).toBeLessThanOrEqual(THINGS_SIZE[1]);
        expect(Math.max(...fill)).toBeLessThanOrEqual(1);
        for (const { box: o } of list.slice(n + 1))
          expect(x + w <= o[0] || o[0] + o[2] <= x || y + h <= o[1] || o[1] + o[3] <= y).toBe(true);
      }
    },
  );

  it('goes on without a thing the painter left out, the others where they belong', async () => {
    // The first of the row of a lamp, two landmarks and two that grow.
    const { list } = await thingsPicture(await sheetOf('city', [0]), 'city', 'green');
    const spots = spotsOf('city').slice(1);
    expect(list.map(({ spot }) => spot)).toEqual(spots);
  });

  it('makes one of what is close together, and leaves a slip of the brush out', async () => {
    const steam = `<rect x="150" y="30" width="60" height="40" fill="#cccccc"/>`;
    const slip = `<rect x="${W - 60}" y="${H - 40}" width="30" height="20" fill="#cccccc"/>`;
    const [plain, more] = await Promise.all(
      ['', steam + slip].map(async (extra) =>
        thingsPicture(await sheetOf('clouds', [], extra), 'clouds', 'green'),
      ),
    );
    expect(more!.list).toHaveLength(plain!.list.length);
    const shape = (list: typeof plain) => list!.list[0]!.box[3] / list!.list[0]!.box[2];
    expect(shape(more)).toBeGreaterThan(shape(plain));
  });

  it.each(SCENERIES)('%s: has something in every cell of the sheet of six', async (place) => {
    const { props } = await thingsPicture(await sheetOf(place), place, 'green');
    expect(await sharp(props).metadata()).toMatchObject({ width: 2048, height: 1024 });
    const full = async (cell: number) => {
      const [left, top, width] = [
        [0, 0, 512],
        [512, 0, 512],
        [1024, 0, 512],
        [1536, 0, 512],
        [0, 512, 1024],
        [1536, 512, 512],
      ][cell] as [number, number, number];
      const { data, info } = await sharp(props)
        .extract({ left, top, width, height: 512 })
        .raw()
        .toBuffer({ resolveWithObject: true });
      let solid = 0;
      for (let i = 3; i < data.length; i += 4) if (data[i]! > 200) solid++;
      return solid / (info.width * info.height);
    };
    for (const cell of propCells(place))
      expect(await full(PROP_CELLS.indexOf(cell)), cell).toBeGreaterThan(0.05);
  });

  it('looks only for the rows that were asked for', async () => {
    // A city that wants no signs is painted in three rows.
    const rows = THING_ROWS.city.slice(0, 3);
    const high = H / 3;
    const blocks = rows.flatMap((spots, y) => {
      const wide = W / spots.length;
      return spots.map(
        (_, x) =>
          `<rect x="${(x + 0.2) * wide}" y="${(y + 0.15) * high}" width="${wide * 0.55}" height="${high * 0.7}" fill="#a04030"/>`,
      );
    });
    const sheet = await sharp(
      Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="#00ff00"/>${blocks.join('')}</svg>`,
      ),
    )
      .png()
      .toBuffer();
    const { list } = await thingsPicture(sheet, 'city', 'green', rows);
    expect(list.map(({ spot }) => spot)).toEqual(rows.flat());
  });

  it('gives a street lamp its glow, and leaves it as large as it was', async () => {
    const post = '<rect x="190" y="60" width="60" height="380" fill="#a04030"/>';
    const sheet = await sheetOf('city', [0], post);
    const [dark, lit] = await Promise.all(
      [null, '#ffd89a'].map((light) =>
        thingsPicture(sheet, 'city', 'green', THING_ROWS.city, light),
      ),
    );
    const [plain, glowing] = [dark!.list[0]!, lit!.list[0]!];
    expect(glowing.fill[0]).toBeGreaterThan(plain.fill[0]);
    // Only the first kind is a lamp.
    expect(lit!.list.slice(1).map(({ fill }) => fill)).toEqual(
      dark!.list.slice(1).map(({ fill }) => fill),
    );
    const [left, top, width, height] = glowing.box;
    const { data } = await sharp(lit!.webp)
      .extract({ left, top, width, height })
      .raw()
      .toBuffer({ resolveWithObject: true });
    const solid = Array.from({ length: width }, (_, x) => x).filter(
      (x) => data[((height - 9) * width + x) * 4 + 3]! > 200,
    );
    // Its foot is still in the middle, and as wide as it was painted.
    expect((solid[0]! + solid.at(-1)!) / 2).toBeCloseTo(width / 2, -1);
    expect(solid.length / width).toBeCloseTo(plain.fill[0] / glowing.fill[0], 1);
  });

  it('refuses a sheet with too little on it, and one that is not plain behind', async () => {
    const few = await sheetOf('land', [0, 1, 2, 3, 4, 5]);
    await expect(thingsPicture(few, 'land', 'green')).rejects.toThrow('stand on their own');
    const full = await sharp({
      create: { width: W, height: H, channels: 3, background: '#887766' },
    })
      .png()
      .toBuffer();
    await expect(thingsPicture(full, 'land', 'green')).rejects.toThrow();
  });
});
