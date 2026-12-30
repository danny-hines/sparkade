// The story cards of a V2 shooter that show its pilot, painted as ONE tall
// picture and cut apart here. Painted one by one, each card drew the player in
// a style of its own and with a face of its own; in one picture they are drawn
// once. The painter is given a rough layout to paint over, because words alone
// do not hold sizes: a pilot came out as large as the ship, with a big head on
// a short body.
import sharp, { type OverlayOptions, type Sharp } from 'sharp';
import type { StoryArtRole } from './game-art';
import { UnusablePaintingError } from './shooter2-raster';

/** The cards that show the pilot, from the top of the sheet to the bottom. */
export const PILOT_CARDS = ['intro', 'victory', 'defeat'] as const satisfies StoryArtRole[];
export type PilotCard = (typeof PILOT_CARDS)[number];

/** The size a story card is kept at: every pixel of the 420 by 180 units the
 * game gives it. */
const CARD_DRAWN = { width: 840, height: 360 } as const;
export const drawnCard = (card: Buffer): Promise<Buffer> =>
  sharp(card).resize(CARD_DRAWN.width, CARD_DRAWN.height, { fit: 'cover' }).png().toBuffer();

const PANEL = { width: 1848, height: 792 } as const;
/** Between two cards. */
export const CARD_BAR = 24;
/** Three cards and two bars: about the most that Muse Image paints. */
export const CARD_SHEET = {
  width: PANEL.width,
  height: PILOT_CARDS.length * PANEL.height + (PILOT_CARDS.length - 1) * CARD_BAR,
} as const;
const panelTop = (n: number) => n * (PANEL.height + CARD_BAR);

// ------------------------------------------------------------------ the layout

/** How a ship is seen in its own painting. */
export type ShipView = 'above' | 'side';

/** Where the top of the pilot's head is, and how tall they stand. The words of a
 * card go across its upper part, right of the small portrait in its corner: the
 * pilot is under that portrait, left of the words, however many there are. The
 * soles are on the card too: of a figure cut off at the shins, the painter of a
 * scene that says "from head to boots" made a taller one. */
export const HEAD_TOP = Math.round(PANEL.height * 0.5);
export const PILOT_TALL = 370;
const SOLES = HEAD_TOP + PILOT_TALL;
/** Seven of them make a pilot. */
const HEAD = PILOT_TALL / 7;
/** The ship beside them, a little longer than the three and a half times it is to
 * come out at, because painters shorten it; and the most of a card's height it
 * may take, so that one that is very tall for its length is shorter. */
export const SHIP_LONG = 3.7 * PILOT_TALL;
const SHIP_TALLEST = 680;
/** From the right edge of a card, and up from its lower one. */
const SHIP_AT = { right: 30, bottom: 46 } as const;

const FIGURE = [154, 154, 154] as const;
/** The place of a ship that is painted from above only. */
const SHAPE = [201, 164, 92] as const;
const colour = (tones: readonly number[]) => `rgb(${tones.join(',')})`;
const FIGURE_COLOUR = colour(FIGURE);

type Pose = 'stand' | 'sit';
/** The middle of the pilot, on every card. */
const PILOT_X = 236;
/** Only a loser sits. */
const POSES: Readonly<Record<PilotCard, Pose>> = {
  intro: 'stand',
  victory: 'stand',
  defeat: 'sit',
};

/** A plain grey figure whose height is `HEAD` times seven when it stands; one
 * that sits is of the same person, on something knee-high. Drawn in hundredths
 * of the standing height, up from the ground. */
function figure(pose: Pose): string {
  const u = PILOT_TALL / 100;
  const x = PILOT_X;
  const sits = pose === 'sit';
  // One that sits is as far down the card as one that stands.
  const ground = SOLES;
  const limb = (points: readonly (readonly [number, number])[], width: number) =>
    `<polyline points="${points
      .map(([px, py]) => `${(x + px * u).toFixed(1)},${(ground - py * u).toFixed(1)}`)
      .join(' ')}" stroke-width="${(width * u).toFixed(1)}"/>`;
  const up = sits ? 26 : 0;
  const hip = sits ? 27 : 48;
  const shoulder = hip + 29;
  const head = hip + 45;
  const legs = sits
    ? [
        [
          [-6, up],
          [-10, up - 2],
          [-10, 3],
        ],
        [
          [6, up],
          [10, up - 2],
          [10, 3],
        ],
      ]
    : [
        [
          [-5, hip],
          [-6, 3],
        ],
        [
          [5, hip],
          [6, 3],
        ],
      ];
  const arm = (side: 1 | -1) =>
    [
      [side * 11, shoulder],
      [side * 15, shoulder - 15],
      [side * 14, shoulder - 29],
    ] as const;
  return `<g fill="none" stroke="${FIGURE_COLOUR}" stroke-linecap="round" stroke-linejoin="round">${legs
    .map((leg) => limb(leg as [number, number][], 9))
    .join('')}${limb(
    [
      [0, hip + 6],
      [0, shoulder - 3],
    ],
    21,
  )}${limb(arm(-1), 7)}${limb(arm(1), 7)}</g><ellipse cx="${x}" cy="${(ground - head * u).toFixed(1)}" rx="${(HEAD * 0.38).toFixed(1)}" ry="${(HEAD / 2).toFixed(1)}" fill="${FIGURE_COLOUR}"/>`;
}

const svg = (width: number, height: number, body: string): Buffer =>
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${body}</svg>`,
  );

interface Placed {
  input: Buffer;
  width: number;
  height: number;
}

/** A ship painted from the side stands on a card as it is. */
async function shipFromSide(picture: Buffer): Promise<Placed> {
  const { width: w = 1, height: h = 1 } = await sharp(picture).metadata();
  const by = Math.min(SHIP_LONG / w, SHIP_TALLEST / h);
  const [width, height] = [Math.round(w * by), Math.round(h * by)] as const;
  const input = await sharp(picture)
    .resize(width, height, { fit: 'fill', kernel: 'lanczos3' })
    .png()
    .toBuffer();
  return { input, width, height };
}

/** Of a ship painted from straight above there is no picture of how it stands on
 * the ground. Turned and squashed onto the card, that painting was copied as it
 * lay: a ship on its side, its canopy on the flank and a wing in the air. So
 * only the place it takes is shown, across its whole length: a plain low shape,
 * pointed where the nose is to be. How it stands there, the cover shows. */
function shipShape(): Placed {
  const [width, height] = [Math.round(SHIP_LONG), Math.round(SHIP_LONG * 0.32)];
  const at = (x: number, y: number) => `${(x * width).toFixed(0)} ${(y * height).toFixed(0)}`;
  const outline = `M${at(0, 0.5)}C${at(0, 0.3)},${at(0.04, 0.2)},${at(0.14, 0.2)}L${at(0.4, 0.24)}C${at(0.48, 0)},${at(0.62, 0)},${at(0.7, 0.28)}C${at(0.84, 0.36)},${at(0.96, 0.5)},${at(1, 0.66)}C${at(0.96, 0.84)},${at(0.86, 0.9)},${at(0.74, 0.92)}L${at(0.6, 1)}L${at(0.2, 1)}C${at(0.06, 1)},${at(0, 0.8)},${at(0, 0.5)}Z`;
  return {
    input: svg(width, height, `<path d="${outline}" fill="${colour(SHAPE)}"/>`),
    width,
    height,
  };
}

/** What the painter paints over (PNG): on each card a plain ground, the ship
 * (cut out, on nothing) or, seen from above, the place it takes, and a grey figure
 * beside it, at the places and the sizes they are to have, with a black bar
 * between the cards. */
export async function cardLayout(ship: Buffer, seen: ShipView): Promise<Buffer> {
  const craft = seen === 'side' ? await shipFromSide(ship) : shipShape();
  const floor = Math.round(PANEL.height * 0.66);
  const layers = PILOT_CARDS.flatMap((card, n): OverlayOptions[] => {
    const top = panelTop(n);
    return [
      {
        input: svg(
          PANEL.width,
          PANEL.height,
          `<rect width="100%" height="100%" fill="#46566e"/><rect y="${floor}" width="100%" height="100%" fill="#333f52"/>`,
        ),
        left: 0,
        top,
      },
      {
        input: craft.input,
        left: PANEL.width - craft.width - SHIP_AT.right,
        top: top + PANEL.height - craft.height - SHIP_AT.bottom,
      },
      { input: svg(PANEL.width, PANEL.height, figure(POSES[card])), left: 0, top },
    ];
  });
  return sharp({ create: { ...CARD_SHEET, channels: 3, background: '#000000' } })
    .composite(layers)
    .removeAlpha()
    .png({ compressionLevel: 6 })
    .toBuffer();
}

// ----------------------------------------------------------------- the cutting

/** How far from its place a bar may come back: up to 31 rows were seen. */
const STRAY = 64;
const THINNEST_BAR = 10;
/** A row of a bar is dark almost from edge to edge: a boot may stand on it. */
const DARK = 40;
const DARK_PART = 0.97;
/** What is left out beside a bar, whose edge is soft. */
const SOFT = 3;

interface Bar {
  from: number;
  to: number;
}

/** The bar below card `n`: the thickest run of dark rows near its place. A
 * night scene may make it look thicker than it is, which costs that card a few
 * dark rows. */
function barBelow(n: number, darkRow: readonly boolean[]): Bar | null {
  const middle = panelTop(n + 1) - CARD_BAR / 2;
  let best: Bar | null = null;
  let run: Bar | null = null;
  for (let y = middle - STRAY; y < middle + STRAY; y++) {
    if (!darkRow[y]) {
      run = null;
      continue;
    }
    run = run ? { from: run.from, to: y + 1 } : { from: y, to: y + 1 };
    if (!best || run.to - run.from > best.to - best.from) best = run;
  }
  return best && best.to - best.from >= THINNEST_BAR ? best : null;
}

/** The painted sheet cut into its cards, each at the size the game draws it
 * (PNG). Throws when the bars between them are not there, or a figure or a shape
 * of the layout was left as it was. */
export async function cutCards(painting: Buffer): Promise<Record<PilotCard, Buffer>> {
  const { width, height } = CARD_SHEET;
  const sheet = await sharp(painting)
    .resize(width, height, { fit: 'fill' })
    .removeAlpha()
    .toColourspace('srgb')
    .raw()
    .toBuffer();
  const darkRow = Array.from({ length: height }, (_, y) => {
    let dark = 0;
    for (let p = y * width * 3; p < (y + 1) * width * 3; p += 3)
      if (Math.max(sheet[p]!, sheet[p + 1]!, sheet[p + 2]!) < DARK) dark++;
    return dark >= width * DARK_PART;
  });
  const bars = PILOT_CARDS.slice(1).map((_, n) => barBelow(n, darkRow));
  if (bars.some((bar) => !bar))
    throw new UnusablePaintingError('the three pictures are not parted by dark bars');
  await refuseLeftovers(sheet);
  const raw = { width, height, channels: 3 as const };
  const cards = await Promise.all(
    PILOT_CARDS.map(async (card, n) => {
      const top = n ? bars[n - 1]!.to + SOFT : 0;
      const bottom = bars[n] ? bars[n].from - SOFT : height;
      const cut = await sharp(sheet, { raw })
        .extract({ left: 0, top, width, height: bottom - top })
        .png({ compressionLevel: 1 })
        .toBuffer();
      return [card, await drawnCard(cut)] as const;
    }),
  );
  return Object.fromEntries(cards) as Record<PilotCard, Buffer>;
}

/** A painter sometimes leaves what it was to paint over. Nothing painted has the
 * one flat colour of a figure or a shape over half of it. */
async function refuseLeftovers(sheet: Buffer): Promise<void> {
  const craft = shipShape();
  const whole = async (layer: OverlayOptions) =>
    sharp({ create: { ...PANEL, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
      .composite([layer])
      .extractChannel('alpha')
      .raw()
      .toBuffer();
  const ship = await whole({
    input: craft.input,
    left: PANEL.width - craft.width - SHIP_AT.right,
    top: PANEL.height - craft.height - SHIP_AT.bottom,
  });
  for (const [n, card] of PILOT_CARDS.entries()) {
    const pilot = await whole({ input: svg(PANEL.width, PANEL.height, figure(POSES[card])) });
    const from = panelTop(n) * PANEL.width;
    const left = (shape: Buffer, tones: readonly number[]) => {
      let of = 0;
      let same = 0;
      for (let p = 0; p < PANEL.width * PANEL.height; p++) {
        if (shape[p]! < 128) continue;
        of++;
        const at = (from + p) * 3;
        if (tones.every((tone, c) => Math.abs(sheet[at + c]! - tone) <= 10)) same++;
      }
      return same > of / 2;
    };
    if (left(pilot, FIGURE)) throw new UnusablePaintingError('the pilot was left out');
    if (left(ship, SHAPE)) throw new UnusablePaintingError('the ship was left out');
  }
}

// ------------------------------------------------------------------- the cover

/** The part of a cover the pilot is in, as `coverPrompt` places them: in the
 * foreground a little left of the middle, from the knees up. */
const PILOT_ON_COVER = { left: 0.08, top: 0.12, width: 0.5, height: 0.88 } as const;

/** What the painter of the cards is shown of the cover as it was painted (JPEG):
 * in the small cover the game keeps, a face is forty pixels high. The pilot cut
 * from it; all of it, at the same size, for a ship painted from above, because
 * only the cover shows how that one stands on the ground. */
export async function coverForCards(cover: Buffer, seen: ShipView): Promise<Buffer> {
  if (seen === 'side') return pilotOnCover(cover);
  return jpeg(
    sharp(cover).resize({
      height: Math.round(PILOT_SHOWN / PILOT_ON_COVER.height),
      kernel: 'lanczos3',
    }),
  );
}

/** How high the pilot's part of the cover is shown to a painter. */
const PILOT_SHOWN = 1024;
const jpeg = (picture: Sharp) =>
  picture.jpeg({ quality: 93, chromaSubsampling: '4:4:4' }).toBuffer();

/** The pilot cut from a whole cover (JPEG). */
export async function pilotOnCover(cover: Buffer): Promise<Buffer> {
  const { width = 1, height = 1 } = await sharp(cover).metadata();
  const { left, top, ...part } = PILOT_ON_COVER;
  return jpeg(
    sharp(cover)
      .extract({
        left: Math.round(left * width),
        top: Math.round(top * height),
        width: Math.floor(part.width * width),
        height: Math.floor(part.height * height),
      })
      .resize({ height: PILOT_SHOWN, kernel: 'lanczos3' }),
  );
}

// ---------------------------------------------------------------- the portrait

/** The painted portrait is looked at this small. */
const PORTRAIT_SEEN = 40;
/** A corner's side, and how bright and how uneven the ground in the two upper
 * ones may be, in steps of 255. */
const CORNER = 6;
const GROUND = { brightest: 105, uneven: 16 } as const;
/** How far the middle is from the ground when somebody is there. */
const SOMEBODY = 24;

/** The painted portrait, once it is one: somebody in the middle, and nothing but
 * a plain dark ground behind them. A painter who brought the cover's sky, a frame
 * or a second person along is asked again. */
export async function plainPortrait(painting: Buffer): Promise<Buffer> {
  const small = await sharp(painting)
    .resize(PORTRAIT_SEEN, PORTRAIT_SEEN, { fit: 'fill' })
    .removeAlpha()
    .toColourspace('srgb')
    .raw()
    .toBuffer();
  const tones = (left: number, top: number, side: number) =>
    Array.from({ length: side * side }, (_, n) => {
      const at = ((top + Math.floor(n / side)) * PORTRAIT_SEEN + left + (n % side)) * 3;
      return [small[at]!, small[at + 1]!, small[at + 2]!] as const;
    });
  const mean = (values: readonly number[]) => values.reduce((a, b) => a + b, 0) / values.length;
  const colour = (part: ReturnType<typeof tones>) =>
    [0, 1, 2].map((channel) => mean(part.map((tone) => tone[channel]!)));
  const corners = [0, PORTRAIT_SEEN - CORNER].map((left) => tones(left, 0, CORNER));
  for (const corner of corners) {
    const ground = colour(corner);
    const uneven = mean(
      corner.map((tone) => mean(tone.map((value, c) => Math.abs(value - ground[c]!)))),
    );
    if (Math.max(...ground) > GROUND.brightest || uneven > GROUND.uneven)
      throw new UnusablePaintingError('there is more than a plain ground behind the pilot');
  }
  const ground = colour(corners.flat());
  const middle = colour(tones(PORTRAIT_SEEN / 2 - 6, PORTRAIT_SEEN / 2 - 6, 12));
  if (mean(middle.map((value, c) => Math.abs(value - ground[c]!))) < SOMEBODY)
    throw new UnusablePaintingError('nobody is in the portrait');
  return painting;
}
