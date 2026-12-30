// The story cards of both V2 shooters: the three that show the pilot are painted
// as one picture over a layout and cut apart, with the player's photo and the
// pilot from the cover to look at. No painter is called.
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import type { DesignDoc } from '@sparkade/shared';
import { NECK_UP } from '../src/assets/character-pipelines/prompts';
import {
  CARD_BAR,
  CARD_SHEET,
  HEAD_TOP,
  PILOT_CARDS,
  PILOT_TALL,
  SHIP_LONG,
  cardLayout,
  coverForCards,
  cutCards,
  pilotOnCover,
  plainPortrait,
} from '../src/assets/shooter2-cards';
import { UnusablePaintingError } from '../src/assets/shooter2-raster';
import { standInPainting } from '../src/assets/shooter2-standins';
import { CARD_VIEWS } from '../src/pipeline/hshooter2-prompts';
import { worldFromDesign as worldFromTheSide } from '../src/pipeline/hshooter2-world';
import type { PaintAsk, PaintKit } from '../src/pipeline/painting';
import { mockShooter2Painting, storyPictures, type Flown } from '../src/pipeline/shooter2-paint';
import {
  cardPrompt,
  cardsPrompt,
  portraitPrompt,
  type SceneWorld,
} from '../src/pipeline/shooter2-prompts';
import { worldFromDesign } from '../src/pipeline/shooter2-world';

const design = {
  title: 'Mist Run',
  tagline: 'A sky of paper islands',
  heroConcept: 'a courier in a teal flight coat',
  vehicleConcept: 'a small red delivery plane',
  levelPlan: [
    { name: 'Paper Bay', summary: 'folded cliffs' },
    { name: 'Ink Falls', summary: 'black water' },
    { name: 'Kite Field', summary: 'strings and wind' },
    { name: 'The Press', summary: 'a giant machine' },
  ],
  musicBrief: { bpm: 120, key: 'A minor', themeMood: 'bright flutes', bossMood: 'storm drums' },
} as unknown as DesignDoc;
const worlds = [
  { name: 'from above', world: worldFromDesign(design), from: 'above', seen: undefined },
  { name: 'from the side', world: worldFromTheSide(design), from: 'side', seen: CARD_VIEWS },
] as const;

const PANEL = (CARD_SHEET.height - 2 * CARD_BAR) / 3;
const plain = (background: string, width = 64, height = 64) =>
  sharp({ create: { width, height, channels: 3, background } })
    .png()
    .toBuffer();
type Rect = { left: number; top: number; width: number; height: number; colour: string };
const drawn = async (background: string, rects: readonly Rect[]) =>
  sharp({ create: { ...CARD_SHEET, channels: 3, background } })
    .composite(
      await Promise.all(
        rects.map(async ({ left, top, width, height, colour }) => ({
          input: await plain(colour, width, height),
          left,
          top,
        })),
      ),
    )
    .png()
    .toBuffer();
/** A painted sheet whose bars came back at these heights. */
const sheetWith = (bars: readonly { top: number; height?: number }[], more: Rect[] = []) => {
  const [first, second] = bars.map(({ top }) => top);
  return drawn('#b03030', [
    { left: 0, top: first!, width: CARD_SHEET.width, height: 900, colour: '#30b030' },
    {
      left: 0,
      top: second!,
      width: CARD_SHEET.width,
      height: CARD_SHEET.height - second!,
      colour: '#3030b0',
    },
    ...bars.map(({ top, height = CARD_BAR }) => ({
      left: 0,
      top,
      width: CARD_SHEET.width,
      height,
      colour: '#050505',
    })),
    ...more,
  ]);
};
const pixels = async (png: Buffer) => {
  const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const at = (x: number, y: number) => [
    ...data.subarray((y * info.width + x) * 3, (y * info.width + x) * 3 + 3),
  ];
  return { at, width: info.width, height: info.height };
};
/** Every row's first pixel is of the one colour that this card has. */
const allOf = async (png: Buffer, channel: 0 | 1 | 2) => {
  const { at, width, height } = await pixels(png);
  expect({ width, height }).toEqual({ width: 840, height: 360 });
  for (let y = 0; y < height; y++) expect(at(0, y)[channel], `row ${y}`).toBeGreaterThan(150);
};

describe('the layout the pilot’s cards are painted over', () => {
  /** A ship on nothing, three times as long as it is wide. */
  const ship = (width: number, height: number) =>
    sharp({ create: { width, height, channels: 4, background: '#ff0000' } })
      .png()
      .toBuffer();
  const isRed = ([r, g, b]: number[]) => r! > 200 && g! < 60 && b! < 60;
  const isFigure = (rgb: number[]) => rgb.every((tone) => Math.abs(tone - 154) < 4);
  const extent = async (png: Buffer, n: number, is: (rgb: number[]) => boolean) => {
    const { at } = await pixels(png);
    const box = { left: Infinity, right: -1, top: Infinity, bottom: -1 };
    for (let y = 0; y < PANEL; y += 2)
      for (let x = 0; x < CARD_SHEET.width; x += 2)
        if (is(at(x, y + n * (PANEL + CARD_BAR)))) {
          box.left = Math.min(box.left, x);
          box.right = Math.max(box.right, x);
          box.top = Math.min(box.top, y);
          box.bottom = Math.max(box.bottom, y);
        }
    return box;
  };

  it('holds the ship at more than three and a half times the pilot’s height, on every card', async () => {
    const layout = await cardLayout(await ship(900, 300), 'side');
    await expect(sharp(layout).metadata()).resolves.toMatchObject(CARD_SHEET);
    for (const n of [0, 1, 2]) {
      const craft = await extent(layout, n, isRed);
      expect(craft.right - craft.left).toBeGreaterThan(SHIP_LONG * 0.98);
      expect(craft.right - craft.left).toBeLessThan(SHIP_LONG * 1.02);
      expect(craft.right).toBeLessThan(CARD_SHEET.width);
    }
    expect(SHIP_LONG / PILOT_TALL).toBeCloseTo(3.7, 5);
    // One with a tall fin is hardly shorter.
    const tall = await extent(await cardLayout(await ship(900, 440), 'side'), 0, isRed);
    expect((tall.right - tall.left) / PILOT_TALL).toBeGreaterThan(3.5);
    expect(tall.top).toBeGreaterThan(0);
  });

  it('keeps every pilot whole, in the lower half and left of the words', async () => {
    const layout = await cardLayout(await ship(900, 300), 'side');
    for (const n of [0, 1, 2]) {
      const { top, bottom, left, right } = await extent(layout, n, isFigure);
      expect(top).toBeGreaterThan(PANEL * 0.49);
      expect(bottom).toBeGreaterThan(PANEL * 0.95);
      expect(bottom).toBeLessThan(PANEL - 10);
      // The words begin 96 of a card's 420 units from its left edge.
      expect(right).toBeLessThan((CARD_SHEET.width * 96) / 420);
      expect(right - left).toBeLessThan(PILOT_TALL / 2);
    }
    // Two stand, and the loser sits.
    const tops = await Promise.all([0, 1, 2].map((n) => extent(layout, n, isFigure)));
    expect(Math.abs(tops[0]!.top - HEAD_TOP)).toBeLessThan(6);
    expect(Math.abs(tops[1]!.top - HEAD_TOP)).toBeLessThan(6);
    expect(tops[2]!.top).toBeGreaterThan(HEAD_TOP + 60);
  });

  it('shows only the place of a ship that is painted from above', async () => {
    const layout = await cardLayout(await ship(300, 900), 'above');
    const isShape = ([r, g, b]: number[]) =>
      Math.abs(r! - 201) < 4 && Math.abs(g! - 164) < 4 && Math.abs(b! - 92) < 4;
    for (const n of [0, 1, 2]) {
      expect((await extent(layout, n, isRed)).right).toBe(-1);
      const { left, right, top, bottom } = await extent(layout, n, isShape);
      expect((right - left) / PILOT_TALL).toBeGreaterThan(3.6);
      expect(bottom - top).toBeLessThan((right - left) / 2);
      expect(right).toBeLessThan(CARD_SHEET.width);
      expect(left).toBeGreaterThan((await extent(layout, n, isFigure)).right);
    }
  });

  it('parts the cards with black bars, where the cutter looks for them', async () => {
    const { at } = await pixels(await cardLayout(await ship(900, 300), 'side'));
    for (const n of [1, 2])
      for (const x of [0, 900, CARD_SHEET.width - 1])
        expect(at(x, n * (PANEL + CARD_BAR) - CARD_BAR / 2)).toEqual([0, 0, 0]);
  });
});

describe('cutting the painted cards apart', () => {
  const straight = [{ top: PANEL }, { top: 2 * PANEL + CARD_BAR }];

  it('gives each card its own picture, at the size the game draws', async () => {
    const cards = await cutCards(await sheetWith(straight));
    expect(Object.keys(cards)).toEqual([...PILOT_CARDS]);
    await allOf(cards.intro, 0);
    await allOf(cards.victory, 1);
    await allOf(cards.defeat, 2);
  });

  it('finds bars that came back higher, lower and thinner than they were', async () => {
    const cards = await cutCards(
      await sheetWith([{ top: PANEL - 31 }, { top: 2 * PANEL + CARD_BAR + 28, height: 14 }]),
    );
    await allOf(cards.intro, 0);
    await allOf(cards.victory, 1);
    await allOf(cards.defeat, 2);
  });

  it('is not misled by a boot that stands on a bar', async () => {
    const boot = { left: 700, top: PANEL - 60, width: 50, height: 80, colour: '#c09060' };
    const cards = await cutCards(await sheetWith(straight, [boot]));
    await allOf(cards.intro, 0);
    await allOf(cards.victory, 1);
  });

  it('cuts beside a night sky that is as dark as the bar', async () => {
    const night = {
      left: 0,
      top: PANEL + CARD_BAR,
      width: CARD_SHEET.width,
      height: 300,
      colour: '#0a0c14',
    };
    const cards = await cutCards(await sheetWith(straight, [night]));
    await allOf(cards.intro, 0);
    // No more than what a bar may stray is taken off it.
    const { at } = await pixels(cards.victory);
    expect(at(0, 40)[1]).toBeLessThan(30);
    expect(at(0, 300)[1]).toBeGreaterThan(150);
  });

  it.each([
    ['one picture without bars', () => sheetWith([{ top: 300 }, { top: 2100 }])],
    ['only one bar', () => sheetWith([{ top: PANEL }, { top: 2100 }])],
    [
      'bars that end half way',
      () =>
        sheetWith(straight, [
          { left: 0, top: PANEL - 5, width: 900, height: 40, colour: '#b03030' },
        ]),
    ],
  ])('refuses %s', async (_, sheet) => {
    await expect(cutCards(await sheet())).rejects.toThrow(/not parted by dark bars/);
    await expect(cutCards(await sheet())).rejects.toBeInstanceOf(UnusablePaintingError);
  });

  it('refuses a sheet whose grey figures were left as they were', async () => {
    const ship = await sharp({
      create: { width: 900, height: 300, channels: 4, background: '#ff0000' },
    })
      .png()
      .toBuffer();
    for (const seen of ['side', 'above'] as const)
      await expect(cutCards(await cardLayout(ship, seen))).rejects.toThrow(/pilot was left out/);
  });

  it('refuses a sheet on which the ship is still only a shape', async () => {
    const layout = await cardLayout(await plain('#ff0000'), 'above');
    const pilots = [0, 1, 2].map((n) => ({
      left: 100,
      top: n * (PANEL + CARD_BAR) + 340,
      width: 300,
      height: PANEL - 340,
      colour: '#a04020',
    }));
    const painted = await sharp(layout)
      .composite(
        await Promise.all(
          pilots.map(async ({ left, top, width, height, colour }) => ({
            input: await plain(colour, width, height),
            left,
            top,
          })),
        ),
      )
      .png()
      .toBuffer();
    await expect(cutCards(painted)).rejects.toThrow(/ship was left out/);
  });

  it('cuts what the mock painter answers', async () => {
    const cards = await cutCards(await standInPainting('cards'));
    expect(new Set(Object.values(cards).map((card) => card.toString('base64'))).size).toBe(3);
  });
});

describe('what is shown of the cover', () => {
  it.each([
    ['the pilot, cut out', 'side', (1792 * 0.5) / (1024 * 0.88), 1024],
    ['all of it, for a ship painted from above', 'above', 1792 / 1024, Math.round(1024 / 0.88)],
  ] as const)('is %s, large whatever size it was painted at', async (_, seen, shape, tall) => {
    for (const by of [1, 1.5]) {
      const cover = await plain('#446688', 1792 * by, 1024 * by);
      const { width, height, format } = await sharp(await coverForCards(cover, seen)).metadata();
      expect(format).toBe('jpeg');
      expect(height).toBe(tall);
      expect(width! / height!).toBeCloseTo(shape, 1);
    }
  });
});

describe('the pilot’s portrait', () => {
  const bust = async (
    background: string,
    rects: readonly Rect[] = [{ left: 300, top: 200, width: 424, height: 824, colour: '#c98f63' }],
  ) =>
    sharp({ create: { width: 1024, height: 1024, channels: 3, background } })
      .composite(
        await Promise.all(
          rects.map(async ({ left, top, width, height, colour }) => ({
            input: await plain(colour, width, height),
            left,
            top,
          })),
        ),
      )
      .png()
      .toBuffer();

  it('is taken as it is painted when somebody is on a plain dark ground', async () => {
    for (const painting of [
      await bust('#0d1d31'),
      await bust('#1f4a63'),
      await standInPainting('portrait'),
    ])
      expect(await plainPortrait(painting)).toBe(painting);
  });

  it.each([
    ['the cover’s bright sky', () => bust('#8fc4ee'), /plain ground/],
    [
      'something in a corner',
      () => bust('#0d1d31', [{ left: 900, top: 0, width: 60, height: 200, colour: '#d0d0d0' }]),
      /plain ground/,
    ],
    ['nobody', () => bust('#0d1d31', []), /nobody/],
  ])('is asked for again when it shows %s', async (_, painting, why) => {
    await expect(plainPortrait(await painting())).rejects.toThrow(why);
    await expect(plainPortrait(await painting())).rejects.toBeInstanceOf(UnusablePaintingError);
  });

  it('is painted from the pilot on the cover and the photo, two pictures without words', () => {
    for (const { world } of worlds) {
      const prompt = portraitPrompt(world);
      expect(prompt).toContain(NECK_UP);
      for (const n of [1, 2]) expect(prompt).toContain(`@Image${n}`);
      expect(prompt).not.toContain('@Image3');
      expect(prompt.match(/@Image\d/g)!.length).toBeLessThanOrEqual(10);
      expect(prompt).not.toMatch(/undefined|\[object|\$\{|label/);
    }
  });

  it('shows the painter the pilot alone, from a whole cover too', async () => {
    const cover = await plain('#446688', 1792, 1024);
    const alone = await sharp(await pilotOnCover(cover)).metadata();
    const shown = await sharp(await pilotOnCover(await coverForCards(cover, 'above'))).metadata();
    expect(shown.height).toBe(alone.height);
    expect(Math.abs(shown.width! - alone.width!)).toBeLessThan(4);
  });
});

describe('what the painter of the cards is told', () => {
  it.each(worlds)('asks for one person in one style, three times ($name)', (type) => {
    const { world, from, seen } = type;
    for (const pilot of ['cover', 'cover and photo'] as const) {
      const prompt = cardsPrompt(world, pilot, from, seen);
      // The place sets the size of a pilot more than the layout does, so each
      // scene says how far away it is seen from.
      expect(prompt).toMatch(
        /TOP picture, a very wide view .*\nMIDDLE picture, a very wide .*\nBOTTOM picture, a very wide /,
      );
      expect(prompt.match(/the pilot a small figure in the lower left corner/g)).toHaveLength(3);
      // What is fixed comes before the scenes that might say otherwise.
      expect(prompt.indexOf('three and a half times')).toBeLessThan(prompt.indexOf('TOP picture'));
      expect(prompt).toContain('the face is plainly SAD');
      // Muse Image counts every mention, and refuses more than ten.
      expect(prompt.match(/@Image\d/g)!.length).toBeLessThanOrEqual(10);
      for (const n of pilot === 'cover' ? [1, 2, 3] : [1, 2, 3, 4])
        expect(prompt).toContain(`@Image${n}`);
      expect(prompt).toContain('one and the same person in all three pictures');
      expect(prompt).toContain('like three frames of one film');
      expect(prompt).toContain('seven of them to the whole height');
      expect(prompt).toMatch(/nothing about (it|them) is enlarged, stretched, smoothed/);
      expect(prompt).toMatch(/cockpit is shut/);
      expect(prompt.includes('sand-coloured shape')).toBe(from === 'above');
      expect(prompt.includes('across its whole length')).toBe(from === 'above');
      expect(prompt.includes('exactly as it is drawn there')).toBe(from === 'side');
      expect(prompt).not.toMatch(/undefined|\[object|\$\{|\{pilot\}/);
      // Told that words go somewhere, a painter writes some.
      expect(prompt).not.toMatch(/words go/);
      expect(prompt.includes('@Image4')).toBe(pilot === 'cover and photo');
      expect(prompt.includes(NECK_UP)).toBe(pilot === 'cover and photo');
    }
  });

  it('puts nobody’s face into words, only their clothes, and only beside a photo', () => {
    const world = {
      ...worldFromDesign(design),
      pilot: 'a bearded man with a big nose, in a teal coat',
    };
    expect(cardsPrompt(world, 'cover')).not.toContain('bearded');
    // Beside a photo the world names clothes alone (shooter2-world.ts).
    expect(cardsPrompt({ ...world, pilot: 'a teal coat' }, 'cover and photo')).toContain(
      'those of the cover: a teal coat.',
    );
  });

  it.each(worlds)('tells a single card who the pilot is as well ($name)', ({ world, seen }) => {
    for (const role of PILOT_CARDS) {
      const both = cardPrompt(world, role, 'cover and photo', seen);
      expect(both).toContain(NECK_UP);
      expect(both).toContain('@Image3');
      const cover = cardPrompt(world, role, 'cover', seen);
      expect(cover).toContain('@Image2');
      expect(cover).not.toContain('@Image3');
    }
    const boss = cardPrompt(world, 'boss', null, seen);
    expect(boss).toContain('THE FLAGSHIP (@Image2');
    expect(boss).not.toContain('THE PILOT is');
  });
});

describe('painting the cards of a V2 shooter', () => {
  const setUp = async ({
    photo = true,
    refuse = /^$/,
    answer,
  }: {
    photo?: boolean;
    /** Paintings the painter does not make. */
    refuse?: RegExp;
    answer?: (ask: PaintAsk) => Promise<Buffer | null>;
  } = {}) => {
    const asked: PaintAsk[] = [];
    const notes: string[] = [];
    const [painting, flagship, face] = await Promise.all(
      ['#c22', '#22c', '#a86'].map((c) => plain(c)),
    );
    const picture = await sharp({
      create: { width: 300, height: 900, channels: 4, background: '#ff0000' },
    })
      .png()
      .toBuffer();
    const kit: PaintKit<SceneWorld> = {
      world: worldFromDesign(design),
      version: 'test',
      model: 'mock',
      paint: async (ask) => {
        asked.push(ask);
        if (refuse.test(ask.role)) throw new Error('the painter refused');
        return (await answer?.(ask)) ?? (await mockShooter2Painting(ask.role))!;
      },
      cache: { getOrCompute: (_key, make) => make() },
      ...(photo ? { photo: face! } : {}),
      rethrow: () => {},
      note: (message) => notes.push(message),
    };
    const flown: Flown = {
      ship: Promise.resolve({ painting: painting!, picture }),
      flagship: Promise.resolve(flagship!),
      from: 'above',
    };
    const pictures = storyPictures(kit, 'shooter2-', flown);
    const make = async () => {
      const keyArt = await pictures.cover();
      const stored = keyArt ?? (await plain('#777', 480, 270));
      const [intro, boss, victory, defeat] = await Promise.all([
        pictures.card('intro', stored),
        pictures.card('boss', null),
        pictures.card('victory', stored),
        pictures.card('defeat', stored),
      ]);
      return { stored, cards: { intro, boss, victory, defeat } };
    };
    const roles = () => asked.map(({ role }) => role).sort();
    return { asked, notes, roles, make, painting: painting!, flagship: flagship! };
  };
  const sizes = async (cards: Record<string, Buffer | null>) =>
    Promise.all(
      Object.values(cards).map(async (card) => {
        const { width, height } = await sharp(card!).metadata();
        return `${width}x${height}`;
      }),
    );

  it('asks once for the three that show the pilot, and once for the boss’s', async () => {
    const { asked, roles, make, painting, flagship, notes } = await setUp();
    const { cards } = await make();
    expect(roles()).toEqual(['shooter2-card-boss', 'shooter2-cards', 'shooter2-cover']);
    expect(await sizes(cards)).toEqual(Array(4).fill('840x360'));
    expect(new Set(Object.values(cards).map((card) => card!.toString('base64'))).size).toBe(4);
    expect(notes).toEqual([]);

    const sheet = asked.find(({ role }) => role === 'shooter2-cards')!;
    expect(sheet).toMatchObject(CARD_SHEET);
    await expect(sharp(sheet.image!).metadata()).resolves.toMatchObject(CARD_SHEET);
    // The ship, the large cover, and the photo, as it names them.
    expect(sheet.references).toHaveLength(3);
    expect(sheet.references![0]).toBe(painting);
    await expect(sharp(sheet.references![1]!).metadata()).resolves.toMatchObject({
      format: 'jpeg',
      height: Math.round(1024 / 0.88),
    });
    await expect(sharp(sheet.references![2]!).metadata()).resolves.toMatchObject({
      width: 1024,
      height: 1024,
    });
    expect(sheet.prompt).toContain('real person in the photo @Image4; @Image3, from this');

    const boss = asked.find(({ role }) => role === 'shooter2-card-boss')!;
    expect(boss.references).toEqual([flagship]);
  });

  it('shows no photo when there is none, and speaks of none', async () => {
    const { asked, make } = await setUp({ photo: false });
    await make();
    const sheet = asked.find(({ role }) => role === 'shooter2-cards')!;
    expect(sheet.references).toHaveLength(2);
    expect(sheet.prompt).not.toMatch(/@Image4|photo @/);
  });

  it.each([
    ['is refused', { refuse: /-cards/ }],
    [
      'has no bars',
      {
        answer: async ({ role }: PaintAsk) =>
          /-cards/.test(role) ? plain('#b06030', CARD_SHEET.width, CARD_SHEET.height) : null,
      },
    ],
  ])('paints them one by one when the sheet %s twice', async (_, how) => {
    const { asked, notes, roles, make } = await setUp(how);
    const { cards } = await make();
    expect(roles()).toEqual([
      'shooter2-card-boss',
      'shooter2-card-defeat',
      'shooter2-card-intro',
      'shooter2-card-victory',
      'shooter2-cards',
      'shooter2-cards-try2',
      'shooter2-cover',
    ]);
    expect(await sizes(cards)).toEqual(Array(4).fill('840x360'));
    expect(notes.filter((note) => /one at a time/.test(note))).toHaveLength(1);
    // Each of them is shown the pilot and the photo too.
    const sheet = asked.find(({ role }) => role === 'shooter2-cards')!;
    for (const role of PILOT_CARDS) {
      const single = asked.find((ask) => ask.role === `shooter2-card-${role}`)!;
      expect(single).toMatchObject({ width: 1792, height: 768 });
      expect(single.references).toEqual(sheet.references!.slice(1));
      expect(single.prompt).toContain('real person in the photo @Image3; @Image2, from this');
    }
  });

  it('uses the second try at the sheet when that one can be cut', async () => {
    const { roles, make } = await setUp({
      answer: async ({ role }) =>
        role === 'shooter2-cards' ? plain('#b06030', CARD_SHEET.width, CARD_SHEET.height) : null,
    });
    await make();
    expect(roles()).toEqual([
      'shooter2-card-boss',
      'shooter2-cards',
      'shooter2-cards-try2',
      'shooter2-cover',
    ]);
  });

  it('shows the stored cover when the game could not paint one of its own', async () => {
    const { asked, make } = await setUp({ refuse: /-cover/ });
    const { stored } = await make();
    const sheet = asked.find(({ role }) => role === 'shooter2-cards')!;
    expect(sheet.references![1]).toBe(stored);
  });

  it('gives null for a card nobody could paint, so that the job paints it', async () => {
    const { make } = await setUp({ refuse: /-cards|-card-victory/ });
    const { cards } = await make();
    expect(cards.victory).toBeNull();
    expect(cards.intro).not.toBeNull();
  });
});
