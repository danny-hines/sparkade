// The player's portrait, the cover and the story cards of a V2 fighter, made
// from the game's own figures. No provider: the painter here is a function.
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import type { DesignDoc } from '@sparkade/shared';
import { bustFrom, portraitFrom, sameBust } from '../src/assets/sheet-avatar';
import { boardsFor } from '../src/assets/fighter2-boards';
import { LAYOUTS, SCENE_SIZES, lineUp, pasteUp, type Pose } from '../src/assets/fighter2-pasteups';
import { sheetStandIn } from '../src/assets/fighter2-standins';
import type { StoryArtRole } from '../src/assets/game-art';
import { FIGHTER2_LOOKS, FIGHTER2_LOOK_NAMES } from '../src/pipeline/fighter2-looks';
import { mockFighter2Painting, paintFighter2 } from '../src/pipeline/fighter2-paint';
import { cardOverPrompt, coverOverPrompt } from '../src/pipeline/fighter2-prompts';
import { mixesOf, worldFromDesign, type Fighter2World } from '../src/pipeline/fighter2-world';
import type { PaintAsk, PaintKit } from '../src/pipeline/painting';

const design = {
  title: 'Midnight Oven',
  heroConcept: 'a cheerful baker in a teal jacket',
  levelPlan: [1, 2, 3, 4].map((n) => ({ name: `Place ${n}`, summary: 'lanterns' })),
  musicBrief: { bpm: 120, key: 'A minor', themeMood: 'brass', bossMood: 'drums' },
} as unknown as DesignDoc;
const world = worldFromDesign(design);
const CARDS = ['intro', 'boss', 'victory', 'defeat'] as const satisfies readonly StoryArtRole[];

const pixels = async (picture: Buffer) => {
  const { data, info } = await sharp(picture)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return {
    ...info,
    at: (x: number, y: number) => [
      ...data.subarray((y * info.width + Math.floor(x)) * 3).subarray(0, 3),
    ],
  };
};
const greener = ([r, g, b]: number[]) => g! - Math.max(r!, b!);
const box = (width: number, height: number, background: string) =>
  sharp({ create: { width, height, channels: 3, background } })
    .png()
    .toBuffer();

describe('the portrait cut from the model sheet', () => {
  it('shows head and shoulders on a plain ground, with none of the green left', async () => {
    const { width, height, at } = await pixels(await bustFrom(await sheetStandIn('player')));
    expect(width).toBe(height);
    expect(at(2, 2)[2]).toBeGreaterThan(at(2, 2)[0]!);
    // The head in the middle, the shoulders running off the lower edge.
    expect(at(width / 2, Math.round(height * 0.2))[0]).toBeGreaterThan(120);
    expect(at(width / 2, height - 1)[1]).toBeGreaterThan(100);
    for (let y = 0; y < height; y += 3)
      for (let x = 0; x < width; x += 3) expect(greener(at(x, y))).toBeLessThan(90);
  });

  it('leaves a green cap green, and makes room for a wide hat', async () => {
    const sheet = await sheetStandIn('player');
    const plain = await sharp(await bustFrom(sheet)).metadata();
    const hatted = await sharp(sheet)
      .composite([{ input: await box(300, 50, '#2f8a4a'), left: 256 - 150, top: 100 }])
      .png()
      .toBuffer();
    const { width, height, at } = await pixels(await bustFrom(hatted));
    expect(width).toBeGreaterThan(300);
    expect(width).toBeGreaterThan(plain.width!);
    expect(at(width / 2, Math.round(height * 0.07) + 20)).toEqual([0x2f, 0x8a, 0x4a]);
  });

  it('takes another expression on the same bust, and nothing that moved', async () => {
    const bust = await bustFrom(await sheetStandIn('player'));
    const { width } = await sharp(bust).metadata();
    const at = (share: number) => Math.round(width! * share);
    /** Painted on the bust, in shares of its side. */
    const over = async (...parts: [string, number, number, number, number][]) =>
      sharp(bust)
        .composite(
          await Promise.all(
            parts.map(async ([colour, left, top, w, h]) => ({
              input: await box(at(w), at(h), colour),
              left: at(left),
              top: at(top),
            })),
          ),
        )
        .png()
        .toBuffer();
    const frown = await over(['#402020', 0.45, 0.4, 0.1, 0.03]);
    expect(await sameBust(frown, bust)).toBe(frown);
    // A mouth wide open, tears down both cheeks and drops flying off.
    const bawling = await over(
      ['#401010', 0.41, 0.5, 0.18, 0.14],
      ['#a8d8f0', 0.36, 0.34, 0.05, 0.32],
      ['#a8d8f0', 0.59, 0.34, 0.05, 0.32],
      ['#a8d8f0', 0.2, 0.4, 0.07, 0.05],
      ['#a8d8f0', 0.73, 0.4, 0.07, 0.05],
    );
    expect(await sameBust(bawling, bust)).toBe(bawling);

    const part = (left: number, top: number, side: number) =>
      sharp(bust)
        .extract({ left: at(left), top: at(top), width: at(side), height: at(side) })
        .png()
        .toBuffer();
    const refused = {
      larger: await part(0.1, 0.03, 0.8),
      'to the side': await sharp(await part(0.05, 0, 0.95))
        .extend({ right: width! - at(0.95), bottom: width! - at(0.95), extendWith: 'copy' })
        .png()
        .toBuffer(),
      'another head in the same clothes': await over(['#ffffff', 0.17, 0.27, 0.66, 0.5]),
    };
    for (const [what, painting] of Object.entries(refused))
      await expect(sameBust(painting, bust), what).rejects.toThrow(/more than the expression/);
    expect(await sharp(await portraitFrom(bust)).metadata()).toMatchObject({
      format: 'png',
      width: 128,
      height: 128,
    });
  });
});

describe('the paste-ups', () => {
  const pose = async (w: number, h: number, colour: string): Promise<Pose> => ({
    picture: await box(w, h, colour),
    w,
    h,
  });

  it('keep heads out from under a card’s words, and inside the middle of a cover', async () => {
    const arena = await box(2048, 640, '#0000ff');
    // The usual guard, a long low one, a tall narrow one.
    for (const [w, h] of [
      [310, 480],
      [516, 474],
      [170, 600],
    ] as const) {
      const hero = await pose(w, h, '#ff0000');
      const champion = await pose(w, h, '#ffff00');
      for (const what of ['cover', ...CARDS] as const) {
        const size = SCENE_SIZES[what === 'cover' ? 'cover' : 'card'];
        const layout = LAYOUTS[what];
        const picture = await pixels(
          await pasteUp(what, { hero, champion, ...(layout.arena ? { arena } : {}) }),
        );
        expect(picture).toMatchObject(size);
        const highest = (is: (colour: number[]) => boolean) => {
          for (let y = 0; y < size.height; y++)
            for (let x = 0; x < size.width; x += 8) if (is(picture.at(x, y))) return y;
          return Infinity;
        };
        const words = what === 'cover' ? 0.2 : 0.39;
        for (const top of [
          highest(([r, g]) => r! > 200 && g! < 60),
          highest(([r, g]) => r! > 200 && g! > 200),
        ]) {
          expect(top, `${what} ${w}x${h}`).toBeGreaterThanOrEqual(size.height * words);
          expect(top, `${what} ${w}x${h}`).toBeLessThan(size.height * 0.62);
        }
        if (layout.arena) expect(picture.at(4, 4)[2]).toBeGreaterThan(200);
      }
    }
  });

  it('line figures up at one height', async () => {
    const row = await sharp(
      await lineUp([await pose(200, 400, '#ff0000'), await pose(300, 300, '#ffff00')]),
    ).metadata();
    expect(row).toMatchObject({ height: 980, width: 450 + 900 + 3 * 40 });
  });
});

describe('the words for painting over figures', () => {
  it('ask for the age and the head as they are, and for one look', () => {
    for (const look of FIGHTER2_LOOK_NAMES) {
      const one: Fighter2World = { ...world, look };
      const { match, figure }: { match?: string; figure: string } = FIGHTER2_LOOKS[look];
      for (const photo of [true, false])
        for (const prompt of [
          coverOverPrompt(one, photo),
          ...CARDS.map((role) => cardOverPrompt(one, role, photo)),
        ]) {
          expect(prompt).toContain(match ?? figure);
          expect(prompt).toMatch(/exactly the apparent age of @Image2/);
          expect(prompt).toMatch(/headwear if they wear any, never taken off/);
          expect(prompt).not.toMatch(/\{hero\}|\{boss\}/);
          // Nobody is told the age of a person in a photo: it was made up.
          expect(prompt.includes('of about thirty')).toBe(!photo);
        }
    }
    expect(cardOverPrompt(world, 'boss', true)).toContain('THE CHAMPION');
    expect(cardOverPrompt(world, 'intro', true)).not.toContain('THE CHAMPION');
  });

  it('never say that a card is written on: the painter wrote on one', () => {
    for (const role of CARDS) {
      const prompt = cardOverPrompt(world, role, true);
      expect(prompt).not.toMatch(/words of the story|words go|\btext\b/i);
      expect(prompt).toContain('No words, letters');
      expect(prompt).toMatch(/Every head stays at the height .* also when an arm is raised/);
    }
  });
});

/** A board on which everyone standing on guard or winning has lost their upper
 * half, so that no picture can be made of them. */
const halved = async (painting: Buffer, role: string) => {
  const [, slot, name] = /^fighter2-(player|boss)-(moves\d)$/.exec(role) ?? [];
  if (!slot) return painting;
  const board = boardsFor(mixesOf(world)[slot as 'player' | 'boss']).find((b) => b.name === name)!;
  const wiped = board.frames.filter(({ id }) => /^(idle|win)/.test(id));
  if (!wiped.length) return painting;
  return sharp(painting)
    .composite(
      await Promise.all(
        wiped.map(async ({ cell: [left, top, width], box: [, y, , h] }) => ({
          input: await box(width, y + Math.round(h / 2) - top, '#00ff00'),
          left,
          top,
        })),
      ),
    )
    .png()
    .toBuffer();
};

describe('painting them', () => {
  /** Paints the player, the boss and the places; the other rivals are of no
   * matter here. */
  function studio({
    photo,
    refuse,
    wrong = false,
  }: {
    photo?: Buffer;
    refuse?: RegExp;
    /** No figure keeps the pose it was painted over. */
    wrong?: boolean;
  } = {}) {
    const asked: PaintAsk[] = [];
    const kept = new Map<string, Promise<unknown>>();
    const kit = {
      world,
      version: 'test',
      model: 'test',
      ...(photo ? { photo } : {}),
      paint: async (ask: PaintAsk) => {
        if (/opponent/.test(ask.role)) throw new Error('refused');
        asked.push(ask);
        if (refuse?.test(ask.role)) throw new Error('refused');
        const painting = (await mockFighter2Painting(ask.role, ask.image))!;
        return wrong ? halved(painting, ask.role) : painting;
      },
      cache: {
        getOrCompute: (key: string, make: () => Promise<unknown>) => {
          if (!kept.has(key)) kept.set(key, make());
          return kept.get(key);
        },
      },
      look: async () => ({ wrong: [] }),
      rethrow: () => {},
      note: () => {},
    } as unknown as PaintKit<Fighter2World>;
    const scenes = () =>
      asked.filter(({ role }) => /cover|card-|sad/.test(role)).map(({ role }) => role);
    return { kit, asked, scenes };
  }
  const settled = async ({ fighters }: ReturnType<typeof paintFighter2>) => {
    await Promise.allSettled(Object.values(fighters));
  };

  it('paints the cover and the cards over the figures, and only the sad portrait', async () => {
    const photo = await box(200, 240, '#7b4d34');
    const { kit, asked, scenes } = studio({ photo });
    const paintings = paintFighter2(kit);
    const calm = await paintings.portrait('calm');
    expect(asked.map(({ role }) => role)).not.toContain('fighter2-sad');
    const [cover, sad, ...cards] = await Promise.all([
      paintings.cover(),
      paintings.portrait('sad'),
      ...CARDS.map((role) => paintings.card(role)),
    ]);
    expect(await sharp(cover!).metadata()).toMatchObject({ width: 480, height: 270 });
    for (const card of cards)
      expect(await sharp(card!).metadata()).toMatchObject({ width: 840, height: 360 });
    for (const portrait of [calm, sad])
      expect(await sharp(portrait!).metadata()).toMatchObject({ width: 128, height: 128 });
    expect(scenes().sort()).toEqual([
      'fighter2-card-boss',
      'fighter2-card-defeat',
      'fighter2-card-intro',
      'fighter2-card-victory',
      'fighter2-cover',
      'fighter2-sad',
    ]);
    const bust = await bustFrom(await sheetStandIn('player'));
    for (const { role, image, references, width, height } of asked) {
      if (!/cover|card-/.test(role)) continue;
      // Over a paste-up of the asked size, with the portrait and the figures to see.
      expect(await sharp(image!).metadata()).toMatchObject({ width, height });
      expect(references).toHaveLength(2);
      expect(references![0]!.equals(bust)).toBe(true);
    }
    await settled(paintings);
  }, 60_000);

  it('has no portrait without a photo, and the calm one when the sad one fails', async () => {
    const none = paintFighter2(studio().kit);
    expect(await none.portrait('calm')).toBeNull();
    expect(await none.portrait('sad')).toBeNull();
    const photo = await box(200, 240, '#7b4d34');
    const { kit, scenes } = studio({ photo, refuse: /sad/ });
    const paintings = paintFighter2(kit);
    const [calm, sad] = await Promise.all([paintings.portrait('calm'), paintings.portrait('sad')]);
    expect(sad!.equals(calm!)).toBe(true);
    expect(scenes()).toEqual(['fighter2-sad', 'fighter2-sad-try2']);
    await Promise.all([settled(none), settled(paintings)]);
  }, 60_000);

  it('paints from the model sheets when no figure came out right, or none can be painted over', async () => {
    const faulty = studio({ wrong: true, refuse: /-again$/ });
    const paintings = paintFighter2(faulty.kit);
    expect(await paintings.cover()).not.toBeNull();
    expect(await paintings.card('intro')).not.toBeNull();
    expect(faulty.scenes().sort()).toEqual(['fighter2-card-intro-plain', 'fighter2-cover-plain']);
    const cover = faulty.asked.find(({ role }) => role === 'fighter2-cover-plain')!;
    expect(cover.prompt).toContain('character model sheet @Image1');
    expect(cover.references).toHaveLength(1);

    const refused = studio({ refuse: /card-boss(-try2)?$/ });
    const others = paintFighter2(refused.kit);
    expect(await others.card('boss')).not.toBeNull();
    expect(refused.scenes()).toEqual([
      'fighter2-card-boss',
      'fighter2-card-boss-try2',
      'fighter2-card-boss-plain',
    ]);
    await Promise.all([settled(paintings), settled(others)]);
  }, 60_000);
});
