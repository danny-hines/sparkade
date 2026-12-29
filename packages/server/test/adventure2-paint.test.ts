// What stands between a painter and an adventure2 game: a ground is held
// against its plan, a figure's sheet against its mannequins, the objects
// against their number, and the world description against the design.
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { asAdventureSpec, makeDungeon } from '@sparkade/archetypes';
import { loadGolden } from '@sparkade/generation';
import {
  ADVENTURE2_IDEAS,
  ADVENTURE2_WEAPONS,
  ADVENTURE_PLAY_STYLES,
  type Adventure2Figure,
  type Adventure2Weapon,
  type AdventureSpec,
  type DesignDoc,
} from '@sparkade/shared';
import { NECK_UP } from '../src/assets/character-pipelines/prompts';
import {
  WAYS,
  boardOf,
  boardSize,
  boardTemplate,
  dressed,
  type BoardName,
} from '../src/assets/adventure2-boards';
import {
  FIGURE_SHEETS,
  bestFrames,
  boardFault,
  checkedSheet,
  cutRows,
  figureStandIn,
  framesKept,
  heroBust,
  sheetOf,
} from '../src/assets/adventure2-figures';
import {
  GOOD_GROUND,
  GROUND_SIZE,
  cutGround,
  drawnGround,
  groundCost,
  groundDetail,
  groundPlan,
  groundProblem,
  groundReport,
  kinds,
  planPicture,
  recoloured,
} from '../src/assets/adventure2-grounds';
import { straightGround, straightened } from '../src/assets/adventure2-straighten';
import { cutProps, propsStandIn } from '../src/assets/adventure2-props';
import { adventure2Parts, adventure2SpecOf } from '../src/pipeline/adventure2-job';
import { paintFigure, paintMoves } from '../src/pipeline/adventure2-paint';
import { diagnosticsForSpec } from '../src/pipeline/repair-analysis';
import {
  ADVENTURE2_AREA_KEYS,
  adventure2Rooms,
  adventure2WorldPrompt,
  plainColours,
  settledWorld,
  worldFromDesign,
} from '../src/pipeline/adventure2-world';
import {
  boardPrompt,
  cardPrompt,
  coverPrompt,
  creatureSheetPrompt,
  groundPrompt,
  heroSheetPrompt,
  propsPrompt,
} from '../src/pipeline/adventure2-prompts';
import { shownMeanwhile } from '../src/pipeline/painting';
import { plain } from '../src/pipeline/shooter2-world';

const size = async (picture: Buffer) => {
  const { width, height } = await sharp(picture).metadata();
  return [width, height];
};

describe('a painted ground', () => {
  const rooms = makeDungeon(11, 'calm')[0]!;
  const here = groundPlan(rooms, 0, 'built');
  const there = groundPlan(rooms, 1, 'built');
  const colours = plainColours(0, 'here');

  it('is taken when every wall is where the plan has it', async () => {
    const painting = await recoloured(await planPicture(here), colours);
    expect(await size(painting)).toEqual([GROUND_SIZE.width, GROUND_SIZE.height]);
    const { webp, cost } = await cutGround(painting, here, there);
    expect(cost).toBeLessThan(GOOD_GROUND / 2);
    // A kiosk cannot hold a picture over 2048 pixels wide.
    expect(await size(webp)).toEqual([2048, 1536]);
    expect(await size(await groundDetail(painting, here))).toEqual([1200, 960]);
  });

  it('is brightened, not refused, when its walls are right but it is too dark to play in', async () => {
    const dark = { floor: '#2f2d1f', wall: '#2b2540', drop: '#040404' };
    const { webp, cost } = await cutGround(await drawnGround(here, dark), here, there);
    expect(cost).toBeLessThan(GOOD_GROUND);
    const { channels } = await sharp(webp).stats();
    expect(channels[1]!.mean).toBeGreaterThan(65);
  });

  it('is refused when it is the other world, has slid, or cannot be read', async () => {
    const wrong = await drawnGround(there, colours);
    await expect(cutGround(wrong, here, there)).rejects.toThrow(
      /not where they belong|other world/,
    );
    const right = await drawnGround(here, colours);
    const slid = await sharp({
      create: { ...GROUND_SIZE, channels: 3, background: colours.wall },
    })
      .composite([
        {
          input: await sharp(right)
            .extract({ left: 0, top: 0, width: GROUND_SIZE.width - 40, height: GROUND_SIZE.height })
            .toBuffer(),
          left: 40,
          top: 0,
        },
      ])
      .png()
      .toBuffer();
    await expect(cutGround(slid, here, there)).rejects.toThrow(/not where they belong/);
    const flat = await drawnGround(here, { floor: '#808080', wall: '#8a8a8a', drop: '#101010' });
    await expect(cutGround(flat, here, there)).rejects.toThrow(/like its floor|not where/);
  });

  it('has the fronts of its walls pulled to their line when they were painted too tall', async () => {
    const right = await recoloured(await planPicture(here), colours);
    // Every front goes on for most of a step over the floor below it.
    const { width, height } = GROUND_SIZE;
    const from = await sharp(right).removeAlpha().raw().toBuffer();
    const to = Buffer.from(from);
    const kind = kinds(here);
    const what = (x: number, y: number) => kind[(y >> 1) * here.w + (x >> 1)];
    for (let x = 0; x < width; x++)
      for (let y = 1, left = 0; y < height; y++) {
        if (what(x, y) !== 0) left = what(x, y) === 1 ? 32 : 0;
        else if (left-- > 0)
          to.copy(
            to,
            (y * width + x) * 3,
            ((y - 1) * width + x) * 3,
            (y * width - width + x) * 3 + 3,
          );
      }
    const tall = await sharp(to, { raw: { width, height, channels: 3 } })
      .png()
      .toBuffer();
    const cost = async (picture: Buffer) => groundCost(await groundReport(picture, here, there));
    expect(await cost(tall)).toBeGreaterThan(GOOD_GROUND);
    expect(await cost(await straightened(right, here))).toBeLessThan((await cost(right)) + 0.03);
    const { cost: after, painting } = await straightGround(tall, here, there);
    expect(after).toBeLessThan(GOOD_GROUND / 2);
    expect(await size(painting)).toEqual([width, height]);
    // The other world stays the other world.
    const wrong = await drawnGround(there, colours);
    await expect(straightGround(wrong, here, there)).rejects.toThrow(/not where|other world/);
  });
});

describe('a painted ground with a pattern of its own', () => {
  const rooms = makeDungeon(11, 'calm')[0]!;
  const here = groundPlan(rooms, 0, 'built');
  const there = groundPlan(rooms, 1, 'built');
  const { width, height } = GROUND_SIZE;
  /** Dark joints between big slabs, on the floor alone. */
  const slabbed = async () => {
    const step = 64;
    const lines = Array.from({ length: Math.ceil(width / step) }, (_, n) => {
      const at = n * step + 20;
      return `<rect x="${at}" width="9" height="${height}"/><rect y="${at}" height="9" width="${width}"/>`;
    });
    const joints = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" fill="#77705a">${lines.join('')}</svg>`,
    );
    const right = await drawnGround(here, { floor: '#c9bfa0', wall: '#7a3f2c', drop: '#0c0a08' });
    const { data, info } = await sharp(right)
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const lined = await sharp(right)
      .composite([{ input: joints }])
      .removeAlpha()
      .raw()
      .toBuffer();
    // The joints only where there is floor.
    for (let i = 0; i < data.length; i += info.channels)
      if (Math.abs(data[i]! - 0xc9) < 24 && Math.abs(data[i + 2]! - 0xa0) < 24)
        lined.copy(data, i, i, i + 3);
    return sharp(data, { raw: info }).png().toBuffer();
  };

  it('is not taken for the other world because of the joints in its floor', async () => {
    const report = await groundReport(await slabbed(), here, there);
    expect(groundProblem(report)).toBeNull();
    // Whoever painted the first world never saw the second.
    expect((await groundReport(await slabbed(), here, null)).leftover).toBe(0);
  });

  it('is found out all the same when it shows the other world too', async () => {
    const both = await sharp(await drawnGround(here, plainColours(0, 'here')))
      .composite([
        {
          input: await sharp(await drawnGround(there, plainColours(0, 'here')))
            .ensureAlpha(0.5)
            .png()
            .toBuffer(),
        },
      ])
      .png()
      .toBuffer();
    const mixed = await groundReport(both, here, there);
    expect(mixed.leftover).toBeGreaterThan(14);
    expect(groundProblem(mixed)).not.toBeNull();
  });
});

describe('a painted figure', () => {
  const figures = Object.keys(FIGURE_SHEETS) as Adventure2Figure[];
  const boards = [
    ...new Set(figures.flatMap((figure) => FIGURE_SHEETS[figure].boards)),
    'hero-sheet',
    'foe-sheet',
    'guardian-sheet',
  ] as BoardName[];
  const clothed = new Map<string, Promise<Buffer>>();
  const plain = (name: BoardName, weapon: Adventure2Weapon = 'sword') => {
    const key = `${name} ${weapon}`;
    const made =
      clothed.get(key) ?? boardTemplate(name, weapon).then((template) => dressed(name, template));
    clothed.set(key, made);
    return made;
  };
  const judged = async (name: BoardName, painting: Buffer, weapon: Adventure2Weapon = 'sword') =>
    framesKept(name, painting, await boardTemplate(name, weapon));
  const pixels = (picture: Buffer) =>
    sharp(picture).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  /** The rows of a sheet that a painting of one board becomes. */
  const rowsOf = (figure: Adventure2Figure, name: BoardName, painting: Buffer) =>
    cutRows(
      figure,
      name,
      boardOf(name).frames.map((_, frame) => ({ painting, frame })),
    );

  it('is cut into a sheet of its frames', async () => {
    for (const figure of ['heroAct', 'guardian'] as const) {
      const { webp, sheet } = await figureStandIn(figure, 'axe');
      expect(sheet).toEqual(sheetOf(figure));
      const drawn = await size(webp);
      expect(drawn).toEqual([sheet.cell[0] * sheet.columns * 4, sheet.cell[1] * sheet.rows * 4]);
      // A kiosk cannot hold a picture over 2048 pixels wide.
      expect(Math.max(...(drawn as number[]))).toBeLessThanOrEqual(2048);
      // The hero's weapon is in the painting: the game draws none.
      expect(sheet.hands).toBeUndefined();
    }
  });

  it('has as many frames on its boards as in its sheet, each with its ground', () => {
    for (const figure of figures) {
      const { boards: own, columns, rows, cell, foot } = FIGURE_SHEETS[figure];
      const frames = own.flatMap((name) => boardOf(name).frames);
      expect(frames, figure).toHaveLength(columns * rows);
      expect(foot[0] < cell[0] && foot[1] < cell[1]).toBe(true);
    }
    for (const name of boards) {
      const { frames, columns, rows, cell } = boardOf(name);
      expect(frames, name).toHaveLength(columns * rows);
      for (const [n, { ground, rod, hand }] of frames.entries()) {
        expect(ground[0] > 0 && ground[0] < cell[0] && ground[1] > 0 && ground[1] < cell[1]).toBe(
          true,
        );
        // Flying sideways, the arm that holds the weapon is behind the body.
        const hidden = name === 'hero-hook-right' && n >= 6;
        expect(!!rod, `${name} ${n}`).toBe(name.startsWith('hero') && !hidden);
        // Where the line of the hook begins.
        expect(!!hand, `${name} ${n}`).toBe(name.startsWith('hero-hook'));
      }
      // The most the painter takes.
      const { width, height } = boardSize(boardOf(name));
      expect(width * height, name).toBeLessThanOrEqual(4_608_000);
    }
  });

  it('never reaches past its own frame on a board, whatever the hero holds', async () => {
    await Promise.all(
      boards.flatMap((name) =>
        (name.startsWith('hero') ? ADVENTURE2_WEAPONS : (['sword'] as const)).map(
          async (weapon) => {
            const { cell } = boardOf(name);
            const { data, info } = await pixels(await boardTemplate(name, weapon));
            let over = 0;
            for (let y = 0; y < info.height; y++)
              for (let x = 0; x < info.width; x++) {
                const [u, v] = [x % cell[0], y % cell[1]];
                if (u > 3 && v > 3 && u < cell[0] - 4 && v < cell[1] - 4) continue;
                if (data[(y * info.width + x) * 4 + 1]! < 250) over++;
              }
            expect(over, `${name} with a ${weapon}`).toBe(0);
          },
        ),
      ),
    );
  }, 30_000);

  it('is right as its mannequin in plain clothes, and wrong as the bare one', async () => {
    await Promise.all(
      boards.map(async (name) => {
        expect(boardFault(await judged(name, await plain(name))), name).toBeNull();
        expect(boardFault(await judged(name, await boardTemplate(name, 'sword'))), name).toMatch(
          /still shows the mannequin/,
        );
      }),
    );
  }, 30_000);

  /** A board in plain clothes, some of its frames spoiled. */
  const spoilt = async (
    name: BoardName,
    weapon: Adventure2Weapon,
    { unarmed = [], as = {} }: { unarmed?: number[]; as?: Record<number, number> },
  ) => {
    const { columns, cell, frames } = boardOf(name);
    const [w, h] = cell;
    const { width, height } = boardSize(boardOf(name));
    const painting = await plain(name, weapon);
    const { data: plan } = await pixels(await boardTemplate(name, weapon));
    const { data } = await pixels(painting);
    const LINE = 7;
    for (const n of unarmed)
      for (let y = Math.floor(n / columns) * h, end = y + h; y < end; y++)
        for (let x = (n % columns) * w, side = x + w; x < side; x++) {
          const i = (y * width + x) * 4;
          // The yellow and orange of the template's weapon, and the dark line around it.
          if (!(plan[i]! > 100 && plan[i + 2]! < plan[i]! * 0.35)) continue;
          for (let v = -LINE; v <= LINE; v++)
            for (let u = -LINE; u <= LINE; u++)
              data.set([0, 255, 0], ((y + v) * width + x + u) * 4);
        }
    // Another frame's pose, on this one's ground.
    const at = (n: number) => ({ left: (n % columns) * w, top: Math.floor(n / columns) * h });
    const others = await Promise.all(
      Object.entries(as).map(async ([to, from]) => {
        const [n, spare] = [Number(to), 200];
        const [mine, its] = [frames[n]!.ground, frames[from]!.ground];
        const wide = await sharp(painting)
          .extract({ ...at(from), width: w, height: h })
          .extend({ top: spare, bottom: spare, left: spare, right: spare, background: '#00ff00' })
          .png()
          .toBuffer();
        const input = await sharp(wide)
          .extract({
            left: spare + Math.round(its[0] - mine[0]),
            top: spare + Math.round(its[1] - mine[1]),
            width: w,
            height: h,
          })
          .png()
          .toBuffer();
        return { input, ...at(n) };
      }),
    );
    return sharp(data, { raw: { width, height, channels: 4 } })
      .composite(others)
      .removeAlpha()
      .png()
      .toBuffer();
  };

  it('of a hero is told when a frame has lost the weapon', async () => {
    await Promise.all(
      ADVENTURE2_WEAPONS.map(async (weapon) => {
        const painting = await spoilt('hero-act-right', weapon, { unarmed: [4] });
        expect(boardFault(await judged('hero-act-right', painting, weapon)), weapon).toBe(
          'frame 5 lost the weapon',
        );
      }),
    );
  }, 30_000);

  it('is told when it takes one step over and over, or its steps out of order', async () => {
    const eight = [0, 1, 2, 3, 4, 5, 6, 7];
    const wrong = {
      'one step': Object.fromEntries(eight.slice(1).map((n) => [n, 0])),
      'two frames late': Object.fromEntries(eight.map((n) => [n, (n + 2) % 8])),
    };
    const names = [
      ...WAYS.flatMap((way) => [`hero-run-${way}`, `foe-${way}`] as const),
      'guardian-walk',
    ] as const;
    await Promise.all(
      names.flatMap((name) =>
        Object.entries(wrong).map(async ([what, as]) => {
          const frames = await judged(name, await spoilt(name, 'sword', { as }));
          expect(boardFault(frames), `${name}, ${what}`).not.toBeNull();
          // Also by the legs alone.
          const legs = frames.map(({ step }) => ({
            covered: 1,
            astray: 0,
            bare: 0,
            held: 1,
            step,
          }));
          expect(boardFault(legs), `${name}, ${what}`).toBe('the steps are not right');
        }),
      ),
    );
  }, 30_000);

  it('is put together from the best frames of its tries, and no more are asked for', async () => {
    const name = 'hero-act-down';
    const tries = [
      await spoilt(name, 'axe', { unarmed: [1, 2] }),
      await spoilt(name, 'axe', { unarmed: [5] }),
    ];
    const asked: string[] = [];
    const kit = {
      world: { hero: 'a baker', weapon: { kind: 'axe', look: 'a bread peel' } },
      version: 'v',
      model: 'm',
      cache: { getOrCompute: (_: string, make: () => Promise<unknown>) => make() },
      paint: async ({ role }: { role: string }) => {
        asked.push(role);
        return tries[asked.length - 1]!;
      },
      rethrow: () => {},
      note: () => {},
    } as unknown as Parameters<typeof paintMoves>[0];
    const who = { role: 'hero', label: 'The blows', look: 'a baker', armed: true };
    const rows = await paintMoves(kit, 'heroAct', name, who, Buffer.from('sheet'));
    expect(asked).toEqual(['adventure2-hero-act-down', 'adventure2-hero-act-down-try2']);
    const whole = await rowsOf('heroAct', name, await plain(name, 'axe'));
    const [mine, theirs] = await Promise.all([rows!, whole].map(pixels));
    let off = 0;
    for (let i = 3; i < mine!.data.length; i += 4)
      if (Math.abs(mine!.data[i]! - theirs!.data[i]!) > 60) off++;
    expect(off / (mine!.data.length / 4)).toBeLessThan(0.001);
  });

  it('is shown with the best there is of it while one board of it is painted again', async () => {
    const moves = ['hero-act-down', 'hero-act-right', 'hero-act-up'] as const;
    const [flawed, ...good] = await Promise.all([
      spoilt('hero-act-down', 'axe', { unarmed: [5] }),
      ...moves.map((name) => plain(name, 'axe')),
    ]);
    const shown: Buffer[] = [];
    let seen!: () => void;
    const once = new Promise<void>((resolve) => (seen = resolve));
    const kit = (first: Buffer) =>
      ({
        world: { hero: 'a baker', weapon: { kind: 'axe', look: 'a bread peel' } },
        version: 'v',
        model: 'm',
        cache: { getOrCompute: (_: string, make: () => Promise<unknown>) => make() },
        paint: async ({ role }: { role: string }) => {
          if (role === 'adventure2-hero-act-down') return first;
          // The second try comes only once the first was shown.
          if (role === 'adventure2-hero-act-down-try2') await once;
          return good[moves.findIndex((name) => role.startsWith(`adventure2-${name}`))]!;
        },
        rethrow: () => {},
        note: () => {},
        inPasses: false,
      }) as unknown as Parameters<typeof paintFigure>[0];
    const who = { role: 'hero', label: 'The blows', look: 'a baker', armed: true };
    const show = async ({ webp }: { webp: Buffer }) => {
      shown.push(webp);
      seen();
    };
    const made = await paintFigure(kit(flawed!), 'heroAct', who, Buffer.from('sheet'), show);
    expect(shown).toHaveLength(1);
    expect(await size(shown[0]!)).toEqual(await size(made!.webp));
    expect(shown[0]!.equals(made!.webp)).toBe(false);
    // One that is right at once is not shown before it is there.
    const right = await paintFigure(kit(good[0]!), 'heroAct', who, Buffer.from('sheet'), show);
    expect(right!.webp.equals(made!.webp)).toBe(true);
    expect(shown).toHaveLength(1);
  });

  it('shows a frame nobody has as its neighbour, and is lost when many are missing', async () => {
    const frames = await judged('foe-down', await plain('foe-down'));
    const painting = Buffer.from('painting');
    const gone = (...missing: number[]) => [
      {
        painting,
        frames: frames.map((frame, n) => (missing.includes(n) ? { ...frame, covered: 0 } : frame)),
      },
    ];
    expect(bestFrames(gone(3))?.map(({ frame }) => frame)).toEqual([
      0, 1, 2, 2, 4, 5, 6, 7, 8, 9, 10, 11,
    ]);
    expect(bestFrames(gone(0, 1, 2, 3))).toBeNull();
    expect(bestFrames([])).toBeNull();
  });

  it('loses the sliver of a neighbour’s hat at its edge, and nothing of its own', async () => {
    const name = 'foe-down';
    const [w, h] = boardOf(name).cell;
    const stand = await plain(name);
    // The hat of the second row's first figure, reaching up into the first row.
    const painting = await sharp(stand)
      .composite([
        {
          input: { create: { width: 150, height: 44, channels: 3, background: '#8a5a2c' } },
          left: 60,
          top: h - 22,
        },
      ])
      .png()
      .toBuffer();
    const alpha = async (picture: Buffer) => {
      const { data, info } = await pixels(await rowsOf('foe1', name, picture));
      const cell = info.width / sheetOf('foe1').columns;
      let n = 0;
      for (let y = 0; y < info.height / 2; y++)
        for (let x = 0; x < cell; x++) n += data[(y * info.width + x) * 4 + 3]!;
      return n;
    };
    expect(w).toBeGreaterThan(210);
    expect(Math.abs((await alpha(painting)) / (await alpha(stand)) - 1)).toBeLessThan(0.002);
  });

  it('has the green behind a veil taken out of it, and keeps its own greens', async () => {
    const name = 'foe-down';
    const { frames } = boardOf(name);
    const [{ ground, per }] = frames as [(typeof frames)[number]];
    const { cell, foot, columns } = sheetOf('foe1');
    // Places beside the first foe, in world units from its ground.
    const [veil, leaf, ring] = [
      [-23, -29],
      [23, -29],
      [23, -8],
    ] as const;
    const patch = ([x, y]: readonly [number, number], background: string, side = 40) => ({
      input: { create: { width: side, height: side, channels: 3 as const, background } },
      left: Math.round(ground[0] + x * per[0] - side / 2),
      top: Math.round(ground[1] + y * per[1] - side / 2),
    });
    const painting = await sharp(await plain(name))
      .composite([
        // A cream net with the green showing through it, and an olive leaf.
        patch(veil, '#60f550'),
        patch(leaf, '#6b7a35'),
        // And a pocket of bare green inside a cream ring.
        patch(ring, '#f0e2c0'),
        patch(ring, '#20f818', 24),
      ])
      .png()
      .toBuffer();
    const { data, info } = await pixels(await rowsOf('foe1', name, painting));
    const k = info.width / (cell[0] * columns);
    const at = ([x, y]: readonly [number, number]) => {
      const p = (Math.round((foot[1] + y) * k) * info.width + Math.round((foot[0] + x) * k)) * 4;
      return [...data.subarray(p, p + 4)] as [number, number, number, number];
    };
    const [red, green, , alpha] = at(veil);
    expect(alpha).toBeLessThan(150);
    expect(green).toBeLessThan(red * 1.15);
    expect(at(ring)[3]).toBeLessThan(60);
    expect(at(leaf)[3]).toBeGreaterThan(240);
    expect(at(leaf)[1]).toBeGreaterThan(at(leaf)[0]);
  });

  it('keeps a green cap whole, light spots and all, right beside the green screen', async () => {
    const name = 'foe-down';
    const { frames } = boardOf(name);
    const [{ ground, per }] = frames as [(typeof frames)[number]];
    const { cell, foot, columns } = sheetOf('foe1');
    // Beside the first foe, in world units from its ground, with no outline to
    // keep the screen out.
    const [x, y] = [-23, -29];
    const patch = (background: string, side: number) => ({
      input: { create: { width: side, height: side, channels: 3 as const, background } },
      left: Math.round(ground[0] + x * per[0] - side / 2),
      top: Math.round(ground[1] + y * per[1] - side / 2),
    });
    const painting = await sharp(await plain(name))
      .composite([patch('#4a8c5c', 40), patch('#5c9c6e', 14)])
      .png()
      .toBuffer();
    const { data, info } = await pixels(await rowsOf('foe1', name, painting));
    const k = info.width / (cell[0] * columns);
    const reach = Math.floor((15 / per[0]) * k);
    expect(reach).toBeGreaterThan(3);
    for (let v = -reach; v <= reach; v++)
      for (let u = -reach; u <= reach; u++) {
        const p =
          (Math.round((foot[1] + y) * k) + v) * info.width + Math.round((foot[0] + x) * k) + u;
        const [red, green, blue, alpha] = [...data.subarray(p * 4, p * 4 + 4)] as number[];
        expect(alpha).toBeGreaterThan(245);
        expect(green).toBeGreaterThan(Math.max(red!, blue!) * 1.3);
      }
  });

  it('is refused as a character sheet when a view of it is missing or is another one', async () => {
    const name = 'hero-sheet';
    const right = await plain(name, 'staff');
    await expect(checkedSheet(name, right, 'staff')).resolves.toBe(right);
    const { cell } = boardOf(name);
    const two = await sharp(right)
      .composite([
        {
          input: {
            create: { width: cell[0], height: cell[1], channels: 3, background: '#00ff00' },
          },
          left: 0,
          top: 0,
        },
      ])
      .png()
      .toBuffer();
    await expect(checkedSheet(name, two, 'staff')).rejects.toThrow(/frame 1/);
    await expect(checkedSheet(name, await plain('foe-sheet'), 'staff')).rejects.toThrow();
  });
});

it('cuts the objects apart, five or seven, and refuses any other number', async () => {
  const seven = await propsStandIn('hook');
  expect(Object.keys((await cutProps(seven, 'hook')).props).sort()).toEqual([
    'pool',
    'post',
    'ring',
    'shard',
    'shield',
    'stone',
    'tool',
  ]);
  await expect(cutProps(seven, 'worlds')).rejects.toThrow(/7 things/);
  const sheet = await propsStandIn('worlds');
  const { props } = await cutProps(sheet, 'worlds');
  expect(Object.keys(props).sort()).toEqual(['pool', 'shard', 'shield', 'stone', 'tool']);
  const four = await sharp(sheet)
    .composite([
      {
        input: { create: { width: 410, height: 640, channels: 3, background: '#00ff00' } },
        left: 1638,
        top: 0,
      },
    ])
    .png()
    .toBuffer();
  await expect(cutProps(four, 'worlds')).rejects.toThrow(/4 things/);
});

describe('the hero’s portrait', () => {
  const pixels = (picture: Buffer) =>
    sharp(picture).removeAlpha().raw().toBuffer({ resolveWithObject: true });

  it('is the head and shoulders of the first figure, in the hat they wear', async () => {
    const plain = await dressed('hero-sheet', await boardTemplate('hero-sheet', 'sword'));
    // Where the first figure stands on the green.
    const { width, height } = boardSize(boardOf('hero-sheet'));
    const { data } = await pixels(
      await sharp(plain).resize(width, height, { fit: 'fill' }).toBuffer(),
    );
    const [cell] = boardOf('hero-sheet').cell;
    const rows: number[] = [];
    let [left, right] = [cell, 0];
    for (let y = 0; y < height; y++)
      for (let x = 0; x < cell; x++) {
        const at = (y * width + x) * 3;
        if (data[at + 1]! > Math.max(data[at]!, data[at + 2]!) + 60) continue;
        rows.push(y);
        if (rows[0]! + 20 > y) [left, right] = [Math.min(left, x), Math.max(right, x)];
      }
    const top = rows[0]!;
    const tall = rows.at(-1)! - top;
    const middle = Math.round((left + right) / 2);
    const patch = (w: number, h: number, background: string, x: number, y: number) => ({
      input: { create: { width: w, height: h, channels: 3 as const, background } },
      left: Math.round(x - w / 2),
      top: Math.round(y),
    });
    const painting = await sharp(plain)
      .resize(width, height, { fit: 'fill' })
      .composite([
        // A green cap, and a belt of a colour nobody else wears.
        patch(120, 40, '#2f7d4a', middle, top - 4),
        patch(60, 16, '#ff00ff', middle, top + tall * 0.55),
      ])
      .png()
      .toBuffer();
    const bust = await pixels(await heroBust(painting));
    expect(bust.info.width).toBe(bust.info.height);
    expect(bust.info.width / tall).toBeGreaterThan(0.35);
    expect(bust.info.width / tall).toBeLessThan(0.5);
    const share = (is: (r: number, g: number, b: number) => boolean) => {
      let n = 0;
      for (let i = 0; i < bust.data.length; i += 3)
        if (is(bust.data[i]!, bust.data[i + 1]!, bust.data[i + 2]!)) n++;
      return n / (bust.data.length / 3);
    };
    // The cap is as green as it was painted, and no green screen is left.
    expect(share((r, g, b) => Math.hypot(r - 0x2f, g - 0x7d, b - 0x4a) < 24)).toBeGreaterThan(0.03);
    expect(share((r, g, b) => g > 180 && g > Math.max(r, b) * 1.6)).toBe(0);
    expect(share((r, g, b) => r > 180 && b > 180 && g < 90)).toBe(0);
  });

  it('is refused when there is nobody on the sheet', async () => {
    const { width, height } = boardSize(boardOf('hero-sheet'));
    const empty = sharp({ create: { width, height, channels: 3, background: '#00ff00' } });
    await expect(heroBust(await empty.png().toBuffer())).rejects.toThrow(/not on their sheet/);
  });
});

describe('the world of a design', () => {
  const golden = loadGolden('adventure') as AdventureSpec;
  const design = {
    ...golden,
    ...golden.meta,
    heroConcept: 'a night baker in a flour-dusted apron',
    levelPlan: ['Bakery', 'Garden', 'Belfry', 'The Hour Keeper'].map((name) => ({
      name,
      summary: name,
    })),
    cast: [],
    musicBrief: { key: 'A minor', bpm: 120, themeMood: 'curious', bossMood: 'urgent' },
    abilityLoadout: [],
  } as unknown as DesignDoc;

  it('is whole without an answer, and takes what a poor answer has', () => {
    const plain = worldFromDesign(design, 'worlds');
    expect(settledWorld(null, design, 'worlds')).toEqual(plain);
    expect(plain.guardian.name).toBe('The Hour Keeper');
    const world = settledWorld(
      {
        seed: 5,
        names: { here: 'Asleep', there: 'Awake' },
        law: 'slow',
        temper: 'sleepy',
        glow: { here: 'red', there: '#AABBCC' },
        weapon: { kind: 'hammer', look: 'x' },
        tool: { name: 'Bell' },
        areas: {
          area2: { name: 'Attic', edges: 'natural', there: { floor: 'soft dough, pale and even' } },
        },
        scenes: { intro: 'dawn over the ovens, nobody there' },
      },
      design,
      'worlds',
    );
    expect(world.seed).toBe(plain.seed);
    expect(world.names).toEqual({ here: 'Asleep', there: 'Awake' });
    expect([world.tool.name, world.areas.area2.name]).toEqual(['Bell', 'Attic']);
    expect([world.law, world.temper, world.weapon.kind]).toEqual(['slow', plain.temper, 'hammer']);
    expect(world.glow).toEqual({ here: plain.glow.here, there: '#aabbcc' });
    expect(world.areas.area2.there.floor).toBe('soft dough, pale and even');
    expect(world.areas.area2.there.walls).toBe(plain.areas.area2.there.walls);
    expect(world.scenes.intro).toMatch(/\{hero\}/);
    // Two worlds of one name are none.
    expect(
      settledWorld({ names: { here: 'Home', there: 'home' } }, design, 'worlds').names,
    ).toEqual(plain.names);
  });

  it('makes the same rooms every time, and says in every prompt what it needs', () => {
    const world = worldFromDesign(design, 'worlds');
    expect(adventure2Rooms(world)).toEqual(adventure2Rooms(world));
    expect(adventure2Rooms(world)).toHaveLength(ADVENTURE2_AREA_KEYS.length);
    expect(adventure2WorldPrompt(design, 'worlds').user).toContain('flour-dusted');
    expect(groundPrompt(world.areas.area1.there, true)).toMatch(/@Image2 is only a close-up/);
    expect(groundPrompt(world.areas.area1.here, false)).not.toMatch(/@Image/);
    expect(heroSheetPrompt(world.hero, world.weapon, true)).toMatch(
      /@Image2 is a photo of the PLAYER/,
    );
    expect(heroSheetPrompt(world.hero, world.weapon, false)).not.toMatch(/photo of/);
    // Their hat stays on, and who writes the world, who never sees the photo,
    // makes up no hair for them.
    expect(heroSheetPrompt(world.hero, world.weapon, true)).toContain(NECK_UP);
    expect(cardPrompt(world, 'intro', true)).toMatch(/headwear stays on/);
    for (const idea of ['worlds', 'hook'] as const) {
      expect(adventure2WorldPrompt(design, idea, true).system).toMatch(/name no hair, no face/);
      expect(adventure2WorldPrompt(design, idea).system).toMatch(/Say what the hair is like/);
    }
    const run = boardPrompt('hero-run-up', world.hero, {
      kind: 'staff',
      look: 'a long bread peel',
    });
    expect(run).toMatch(/8 frames/);
    expect(run).toMatch(/long bread peel/);
    expect(run).toMatch(/orange ball/);
    expect(run).not.toMatch(/both hands are empty/);
    const foe = boardPrompt('foe-right', world.foes.here);
    expect(foe).toMatch(/12 frames/);
    expect(foe).toMatch(/both hands are empty/);
    expect(foe).not.toMatch(/orange/);
    expect(creatureSheetPrompt('guardian', world.guardian.look)).toMatch(/twice on flat green/);
    // The photo comes last, after whatever else is attached.
    expect(cardPrompt(world, 'boss', true)).toMatch(/@Image3 is a photo/);
    expect(cardPrompt(world, 'intro', true)).toMatch(/@Image2 is a photo/);
    expect(coverPrompt(world, false)).not.toMatch(/photo of the person/);
    for (const role of ['intro', 'boss', 'victory', 'defeat'] as const)
      expect(cardPrompt(world, role, false)).not.toMatch(/[{}]|undefined/);
  });

  it('of the hook is one world, with words and laws of its own', () => {
    const base = worldFromDesign(design, 'hook');
    const world = settledWorld(
      {
        name: 'High Quarter',
        glow: '#FFCC66',
        law: 'dark',
        hook: { name: 'Bread Hook', look: 'an iron bread hook on a braided flour-sack rope' },
        brawlers: 'round dough men in tight aprons, the colour of toast, with big fists',
        throwers: 'thin blue candle people who throw hot wax with both of their hands',
        crate: 'a square crate of fresh loaves with iron corners and a flat wooden lid',
        areas: {
          area1: { name: 'Roof of Ovens', look: { floor: 'warm red roof tiles, all level' } },
        },
      },
      design,
      'hook',
    );
    expect(world.idea).toBe('hook');
    expect(world.names.here).toBe('High Quarter');
    expect(world.glow.here).toBe('#ffcc66');
    expect(world.law).toBe('dark');
    expect(world.tool.name).toBe('Bread Hook');
    expect(world.foes.here).toMatch(/dough men/);
    expect(world.foes.there).toMatch(/candle people/);
    expect(world.stone).toMatch(/crate of fresh loaves/);
    expect(world.post).toBe(base.post);
    expect(world.areas.area1.name).toBe('Roof of Ovens');
    expect(world.areas.area1.here.floor).toBe('warm red roof tiles, all level');
    // A law of the two worlds is none of this one's, nor the other way round.
    expect(settledWorld({ law: 'breath' }, design, 'hook').law).toBe(base.law);
    expect(settledWorld({ law: 'dark' }, design, 'worlds').law).not.toBe('dark');
    for (const room of adventure2Rooms(world).flat()) expect(room.worlds).toHaveLength(1);
    const { system, user } = adventure2WorldPrompt(design, 'hook');
    expect(`${system}${user}`).toMatch(/hook/i);
    expect(`${system}${user}`).not.toMatch(/two worlds|other world/i);
    for (const prompt of [
      propsPrompt(world),
      coverPrompt(world, false),
      boardPrompt('hero-hook-right', world.hero, world.weapon),
      boardPrompt('guardian-charge', world.guardian.look),
      ...(['intro', 'boss', 'victory', 'defeat'] as const).map((role) =>
        cardPrompt(world, role, false),
      ),
    ])
      expect(prompt).not.toMatch(/undefined|two worlds|other world/i);
    expect(propsPrompt(world)).toMatch(/SEVEN/);
    expect(propsPrompt(worldFromDesign(design, 'worlds'))).toMatch(/FIVE/);
  });

  it('never ends a description in the middle of a word or a phrase', () => {
    const long = 'Pale stone slabs, worn smooth. Moss sits in the joints, thin and green, ';
    expect(plain(`${long}and the edges are chipped`, 2, 80)).toBe(
      'Pale stone slabs, worn smooth. Moss sits in the joints, thin and green',
    );
    expect(plain('One whole sentence of forty letters here. And then more', 2, 50)).toBe(
      'One whole sentence of forty letters here.',
    );
    expect(plain('words without any stop at all going on', 2, 20)).toBe('words without any');
    expect(plain('short enough', 2, 20)).toBe('short enough');
  });

  it('fits every adventure a design can ask for, with no text model to put it right', () => {
    // The rooms do not depend on what is asked for here, and proving them takes
    // seconds: once for each idea.
    const proven = new Set<string>();
    for (const adventureStyle of ADVENTURE_PLAY_STYLES)
      for (const behavior of ['shot', 'returning', 'blast'] as const) {
        const combatKit = {
          ...golden.combatKit,
          secondary: { ...golden.combatKit.secondary, behavior },
        } as AdventureSpec['combatKit'];
        const asked = { ...design, adventureStyle, combatKit };
        const spec = { ...golden, adventureStyle, combatKit, ...adventure2Parts(asked) };
        for (const idea of ADVENTURE2_IDEAS) {
          const made = adventure2SpecOf(spec, worldFromDesign(asked, idea));
          expect(made.quest.idea).toBe(idea);
          const rooms = JSON.stringify(made.quest.areas.map((area) => area.rooms));
          const checked = proven.has(rooms) ? asAdventureSpec(made) : made;
          proven.add(rooms);
          expect(diagnosticsForSpec(checked), `${adventureStyle} ${behavior} ${idea}`).toEqual([]);
        }
        expect(diagnosticsForSpec(spec), `${adventureStyle} ${behavior} (V1)`).toEqual([]);
      }
    expect(proven.size).toBe(ADVENTURE2_IDEAS.length);
  }, 60_000);

  it('says the lines of its own story on arrival, except one this game cannot keep', () => {
    const levelIntros = [
      'Somebody has set the missing kettle by a cold stove.',
      'Press A to open the gate.',
      'She is running out of house.',
    ];
    const spec = { ...golden, story: { ...golden.story, levelIntros } } as AdventureSpec;
    const world = worldFromDesign(design, 'worlds');
    expect(adventure2SpecOf(spec, world).quest.areas.map(({ line }) => line)).toEqual([
      levelIntros[0],
      world.areas[ADVENTURE2_AREA_KEYS[1]!].line,
      levelIntros[2],
    ]);
  });
});

describe('what there is of a picture while a better one is painted', () => {
  it('is shown at once, or in a cloud pass when the pass ends on it', async () => {
    const order: string[] = [];
    const show = async () => void order.push('shown');
    const paint = async () => {
      order.push('painted');
      return 'better';
    };
    expect(await shownMeanwhile({ inPasses: false }, show, paint)).toBe('better');
    expect(order.splice(0)).toEqual(['shown', 'painted']);
    // The better one has been answered already: nothing is stored twice.
    expect(await shownMeanwhile({ inPasses: true }, show, paint)).toBe('better');
    expect(order.splice(0)).toEqual(['painted']);
    const later = () => Promise.reject(new Error('not yet'));
    await expect(shownMeanwhile({ inPasses: true }, show, later)).rejects.toThrow('not yet');
    expect(order.splice(0)).toEqual(['shown']);
    expect(await shownMeanwhile({ inPasses: false }, undefined, paint)).toBe('better');
  });
});
