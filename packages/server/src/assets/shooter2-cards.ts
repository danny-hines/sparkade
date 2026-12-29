// The story cards of a V2 shooter that show its pilot, painted as ONE tall
// picture and cut apart here. Painted one by one, each card drew the player in
// a style of its own and with a face of its own; in one picture they are drawn
// once. The painter is given a rough layout to paint over, because words alone
// do not hold sizes: a pilot came out as large as the ship, with a big head on
// a short body.
import sharp, { type OverlayOptions } from 'sharp';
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

/** How tall the pilot stands, and where the top of the head is: below the words
 * that go across the upper 45 % of a card. */
export const PILOT_TALL = 440;
export const HEAD_TOP = Math.round(PANEL.height * 0.46);
/** Seven of them make a pilot. */
const HEAD = PILOT_TALL / 7;
/** The ship beside them, and the most of a card it may take: one that is tall
 * for its length is shorter than this. */
export const SHIP_LONG = 3.5 * PILOT_TALL;
const SHIP_TALLEST = 600;

const FIGURE = [154, 154, 154] as const;
const FIGURE_COLOUR = `rgb(${FIGURE.join(',')})`;

type Pose = 'stand' | 'sit';
/** Where the pilot is on each card. Only a loser sits. */
const PLACES: Readonly<Record<PilotCard, { x: number; pose: Pose }>> = {
  intro: { x: 420, pose: 'stand' },
  victory: { x: 520, pose: 'stand' },
  defeat: { x: 470, pose: 'sit' },
};

/** A plain grey figure whose height is `HEAD` times seven when it stands; one
 * that sits is of the same person, on something knee-high. Drawn in hundredths
 * of the standing height, up from the ground. */
function figure({ x, pose }: { x: number; pose: Pose }): string {
  const u = PILOT_TALL / 100;
  const sits = pose === 'sit';
  // One that sits is as far down the card as one that stands.
  const ground = HEAD_TOP + PILOT_TALL;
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

/** The ship as it stands on the ground of a card. One that is painted from the
 * side stands there as it is. One that is painted from straight above is laid
 * down flat, its nose to the right and a little toward us, as somebody sees it
 * who looks down at it from a low rise. */
async function shipOnGround(
  picture: Buffer,
  seen: 'above' | 'side',
): Promise<{ input: Buffer; width: number; height: number }> {
  const { width: w = 1, height: h = 1 } = await sharp(picture).metadata();
  const turned =
    seen === 'side'
      ? picture
      : await sharp(
          await sharp(picture)
            .rotate(106, { background: { r: 0, g: 0, b: 0, alpha: 0 } })
            .png()
            .toBuffer(),
        )
          // Without the corners that turning it adds.
          .trim({ background: { r: 0, g: 0, b: 0, alpha: 0 }, threshold: 1 })
          .png()
          .toBuffer();
  const around = await sharp(turned).metadata();
  const flat = seen === 'side' ? 1 : 0.42;
  const long = seen === 'side' ? w : h;
  const by = Math.min(
    SHIP_LONG / long,
    SHIP_TALLEST / (around.height! * flat),
    (PANEL.width - 60) / around.width!,
  );
  const [width, height] = [
    Math.round(around.width! * by),
    Math.round(around.height! * by * flat),
  ] as const;
  const input = await sharp(turned)
    .resize(width, height, { fit: 'fill', kernel: 'lanczos3' })
    .png()
    .toBuffer();
  return { input, width, height };
}

/** What the painter paints over (PNG): on each card a plain ground, the ship
 * (`shipPicture`: cut out, on nothing) and a grey figure in front of it, at the
 * places and the sizes they are to have, with a black bar between the cards. */
export async function cardLayout(ship: Buffer, seen: 'above' | 'side'): Promise<Buffer> {
  const craft = await shipOnGround(ship, seen);
  const layers = PILOT_CARDS.flatMap((card, n): OverlayOptions[] => {
    const top = panelTop(n);
    const floor = Math.round(PANEL.height * 0.66);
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
        left: PANEL.width - craft.width - 24,
        top: top + PANEL.height - craft.height - 56,
      },
      { input: svg(PANEL.width, PANEL.height, figure(PLACES[card])), left: 0, top },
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
 * (PNG). Throws when the bars between them are not there, or a figure of the
 * layout was left as it was. */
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
  await refuseGreyFigures(sheet);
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

/** A painter sometimes leaves what it was to paint over. A person never has the
 * figure's one flat grey over half of its shape. */
async function refuseGreyFigures(sheet: Buffer): Promise<void> {
  const { width, height } = PANEL;
  for (const [n, card] of PILOT_CARDS.entries()) {
    const { data: shape, info } = await sharp(svg(width, height, figure(PLACES[card])))
      .extractChannel('alpha')
      .raw()
      .toBuffer({ resolveWithObject: true });
    const from = panelTop(n) * width;
    let of = 0;
    let grey = 0;
    for (let p = 0; p < width * height; p++) {
      if (shape[p * info.channels]! < 128) continue;
      of++;
      const at = (from + p) * 3;
      if (FIGURE.every((tone, c) => Math.abs(sheet[at + c]! - tone) <= 10)) grey++;
    }
    if (grey > of / 2) throw new UnusablePaintingError('the pilot was left out');
  }
}

// ------------------------------------------------------- the pilot on the cover

/** The part of a cover the pilot is in, as `coverPrompt` places them: in the
 * foreground a little left of the middle, from the knees up. */
const PILOT_ON_COVER = { left: 0.08, top: 0.12, width: 0.5, height: 0.88 } as const;

/** The pilot cut from the cover as it was painted (JPEG): in the small cover the
 * game keeps, a face is forty pixels high. */
export async function pilotOnCover(cover: Buffer): Promise<Buffer> {
  const { width = 1, height = 1 } = await sharp(cover).metadata();
  return sharp(cover)
    .extract({
      left: Math.round(PILOT_ON_COVER.left * width),
      top: Math.round(PILOT_ON_COVER.top * height),
      width: Math.floor(PILOT_ON_COVER.width * width),
      height: Math.floor(PILOT_ON_COVER.height * height),
    })
    .resize({ height: 1024, kernel: 'lanczos3' })
    .jpeg({ quality: 93, chromaSubsampling: '4:4:4' })
    .toBuffer();
}
