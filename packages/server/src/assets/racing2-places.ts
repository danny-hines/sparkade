// The pictures a racing2 place is made of: what each is painted over, and how a
// painting becomes the picture the race wraps round its track. There are five
// kinds of place, and any theme is one of them painted over: a candy canyon is
// `land`, a haunted corridor is `ship`. So the template says where things are,
// and the game's world (pipeline/racing2-world.ts) what they are and in which
// colours.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp, { type Sharp } from 'sharp';
import { SETTINGS } from '@sparkade/archetypes';
import { packagedRacingGuides } from '@sparkade/generation';
import type { Racing2Place, Racing2Sky } from '@sparkade/shared';
import { BACKS, type Back } from './racing2-boards';
import { cutFromBack } from './racing2-racers';
import { UnusablePaintingError, asWebp, type Raster } from './shooter2-raster';

export const PLACE_PICTURES = [
  'road',
  'trail',
  'water',
  'ground',
  'rock',
  'inner',
  'props',
] as const;
export type PlacePicture = (typeof PLACE_PICTURES)[number];
/** What is painted for each place beside its skies and what is raced on. A
 * place without a ground or an inner picture of its own uses another one. */
export const PAINTED_FOR: Record<Racing2Place, readonly PlacePicture[]> = {
  land: ['ground', 'rock', 'props'],
  city: ['ground', 'rock', 'inner', 'props'],
  ship: ['ground', 'rock', 'inner', 'props'],
  clouds: ['ground', 'rock', 'props'],
  space: ['rock', 'inner', 'props'],
};
export const STANDS_IN: Record<Racing2Place, Partial<Record<'ground' | 'inner', PlacePicture>>> = {
  land: { inner: 'rock' },
  city: {},
  ship: {},
  clouds: { inner: 'ground' },
  space: { ground: 'inner' },
};

interface Size {
  width: number;
  height: number;
}
/** A road repeats after `period` rows; `over` more melt into its start. */
const ROAD = { period: 2816, over: 320 };
/** How far a soft tile runs on past its end, to melt into its start. */
const FADE = 256;
const WIDE = { width: 2304, height: 576 };
const TALL = { width: 2304, height: 1152 };
/** Low places have a panorama; those with nothing below them a taller sky. */
export const skySize = (place: Racing2Place): Size =>
  place === 'land' || place === 'city' ? WIDE : TALL;
export function guideSize(place: Racing2Place, picture: PlacePicture): Size {
  if (picture === 'road' || picture === 'trail') return { width: 1280, height: 3136 };
  if (picture === 'props' || (picture === 'rock' && place === 'city'))
    return { width: 2048, height: 1024 };
  if (picture === 'rock' && place === 'ship') return { width: 2304, height: 1024 };
  if (picture === 'rock' && place !== 'land') return { width: 1280, height: 1024 };
  return { width: 1280, height: 1280 };
}
/** The most a painter is asked for: its limit is 4.6 million pixels. */
const MOST = 4_500_000;
export function paintedSize({ width, height }: Size): Size {
  const k = Math.min(1.5, Math.sqrt(MOST / (width * height)));
  return { width: Math.round(width * k), height: Math.round(height * k) };
}

const file = (name: string) => readFileSync(join(packagedRacingGuides(), name));
/** The same in every game: puffs, spray and marks; and the boost pad. */
export const sharedPicture = (name: 'bits' | 'pad'): Buffer => file(`shared/${name}.webp`);

// ------------------------------------------------------------ small helpers

interface Pic {
  d: Buffer;
  w: number;
  h: number;
}
type Colour = readonly [number, number, number];
const raw = async (input: Buffer, { width, height }: Size): Promise<Pic> => ({
  d: await sharp(input)
    .removeAlpha()
    .resize(width, height, { fit: 'fill', kernel: 'lanczos3' })
    .raw()
    .toBuffer(),
  w: width,
  h: height,
});
const picture = ({ d, w, h }: Pic) => sharp(d, { raw: { width: w, height: h, channels: 3 } });
const webp = (from: Sharp) => from.webp({ quality: 92 }).toBuffer();
const smooth = (t: number) => t * t * (3 - 2 * t);
const between = (v: number, low = 0, high = 1) => Math.max(low, Math.min(high, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const luma = ([r, g, b]: Colour) => 0.3 * r + 0.55 * g + 0.15 * b;
export const rgb = (hex: string): Colour =>
  [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16)) as unknown as Colour;

function mean({ d, w, h }: Pic, x0 = 0, x1 = w, y0 = 0, y1 = h): Colour {
  const sum = [0, 0, 0];
  let n = 0;
  for (let y = Math.round(y0); y < y1; y += 2)
    for (let x = Math.round(x0); x < x1; x++, n++)
      for (let k = 0; k < 3; k++) sum[k]! += d[(y * w + x) * 3 + k]!;
  return sum.map((v) => v / Math.max(1, n)) as unknown as Colour;
}
/** Every pixel changed by what it is and the row it is in. */
function each(p: Pic, change: (c: Colour, y: number) => Colour): Pic {
  for (let y = 0; y < p.h; y++)
    for (let x = 0; x < p.w; x++) {
      const i = (y * p.w + x) * 3;
      const c = change([p.d[i]!, p.d[i + 1]!, p.d[i + 2]!], y);
      for (let k = 0; k < 3; k++) p.d[i + k] = between(c[k]!, 0, 255);
    }
  return p;
}
const toward = (c: Colour, to: Colour, t: number): Colour => [
  mix(c[0], to[0], t),
  mix(c[1], to[1], t),
  mix(c[2], to[2], t),
];

/** `keep` columns (or rows) from `from` on, the first `fade` of them melting out
 * of what lies past the end, so that the picture meets itself. */
function joined(p: Pic, from: number, keep: number, fade: number, down: boolean): Pic {
  const [w, h] = down ? [p.w, keep] : [keep, p.h];
  const d = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = down ? y : x;
      const k = i < fade ? smooth(i / fade) : 1;
      const at = (q: number, c: number) =>
        p.d[(down ? (from + q) * p.w + x : y * p.w + from + q) * 3 + c]!;
      for (let c = 0; c < 3; c++)
        d[(y * w + x) * 3 + c] = k === 1 ? at(i, c) : at(i, c) * k + at(i + keep, c) * (1 - k);
    }
  return { d, w, h };
}

/** The middle of the dark joint nearest to `want`, down or across; `want`
 * itself where there is none. */
function joint(p: Pic, want: number, down: boolean, reach = 13): number {
  const dark: number[] = [];
  for (let q = want - reach; q <= want + reach; q++)
    dark.push(luma(down ? mean(p, 0, p.w, q, q + 1) : mean(p, q, q + 1)));
  const [low, high] = [Math.min(...dark), Math.max(...dark)];
  if (high - low < 6) return want;
  let sum = 0;
  let all = 0;
  dark.forEach((v, i) => {
    const k = Math.max(0, (high - v) / (high - low) - 0.5);
    sum += k * (i - reach);
    all += k;
  });
  return want + sum / all;
}

/** A little grain, so smooth dark skies show no steps in a small graphics
 * chip's 16-bit colour. */
function grain(p: Pic): Pic {
  let seed = 7;
  for (let i = 0; i < p.w * p.h; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const g = ((seed >>> 16) / 65536 - 0.5) * 7;
    for (let c = 0; c < 3; c++) p.d[i * 3 + c] = between(p.d[i * 3 + c]! + g, 0, 255);
  }
  return p;
}

// ------------------------------------------------------- what is painted over

/** The two colours a picture is mostly in: its shadows and its lights (hex). */
export interface Tones {
  dark: string;
  light: string;
}
/** A sky's: high up, along the horizon, and what lies below that. */
export interface SkyTones {
  top: string;
  glow: string;
  low: string;
}

/** Where a picture's own greys begin and end, so a pale template and a dark one
 * both use all of the two colours. */
function greys(p: Pic): (c: Colour) => number {
  const count = new Uint32Array(256);
  for (let i = 0; i < p.w * p.h; i += 7)
    count[Math.round(luma([p.d[i * 3]!, p.d[i * 3 + 1]!, p.d[i * 3 + 2]!]))]!++;
  const total = count.reduce((a, b) => a + b, 0);
  const at = (share: number) => {
    let seen = 0;
    for (let v = 0; v < 256; v++) if ((seen += count[v]!) >= total * share) return v;
    return 255;
  };
  const [low, high] = [at(0.02), at(0.98)];
  return (c) => between((luma(c) - low) / Math.max(1, high - low));
}

/** A template in the two colours the world chose for it (PNG). */
export async function placeGuide(
  place: Racing2Place,
  name: Exclude<PlacePicture, 'props'>,
  tones: Tones,
): Promise<Buffer> {
  const size = guideSize(place, name);
  const p = await raw(file(`places/${name === 'water' ? '' : `${place}-`}${name}.webp`), size);
  const grey = greys(p);
  const [dark, light] = [rgb(tones.dark), rgb(tones.light)];
  return picture(each(p, (c) => toward(dark, light, grey(c))))
    .png({ compressionLevel: 6 })
    .toBuffer();
}

/** The standing things of a place, as plain grey shapes (PNG). */
export const propsGuide = (place: Racing2Place, back: Back): Promise<Buffer> =>
  sharp(file(`places/${place}-props.webp`))
    .flatten({ background: BACKS[back] })
    .png({ compressionLevel: 6 })
    .toBuffer();

/** The same template is another sky for each race: as it is, in a mirror, and
 * turned half way round. */
export type SkyTurn = 'plain' | 'mirrored' | 'round';
const HALF = 1024;

export async function skyGuide(
  place: Racing2Place,
  tones: SkyTones,
  turn: SkyTurn,
): Promise<Buffer> {
  const { width, height } = skySize(place);
  // Its last 256 columns are its first again: one whole turn of it, 2048 wide.
  const once = joined(
    await raw(file(`places/${place}-sky.webp`), { width, height }),
    0,
    2048,
    width - 2048,
    false,
  );
  const grey = greys(once);
  const [top, glow, low] = [rgb(tones.top), rgb(tones.glow), rgb(tones.low)];
  const horizon = (skySize(place) === WIDE ? 0.7 : 0.5) * height;
  each(once, (c, y) => {
    const g = grey(c);
    const below = smooth(between((y - horizon) / (height * 0.16) + 0.75));
    return toward(toward(top, glow, g), toward(low, glow, g), below);
  });
  const d = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const q = x % 2048;
      const from = turn === 'mirrored' ? 2047 - q : turn === 'round' ? (q + HALF) % 2048 : q;
      once.d.copy(d, (y * width + x) * 3, (y * 2048 + from) * 3, (y * 2048 + from) * 3 + 3);
    }
  return picture({ d, w: width, h: height }).png({ compressionLevel: 6 }).toBuffer();
}

// ------------------------------------------------------------ the finished sky

/** The planets a template has, in its own pixels: middle and half width. */
const BODIES: Partial<Record<Racing2Place, readonly (readonly [number, number, number])[]>> = {
  space: [
    [620, 470, 230],
    [930, 330, 52],
  ],
};

/** The mean of the lightest twentieth of a band of rows: where a sky's light
 * comes from. */
function lightest(p: Pic, y0: number, y1: number): Colour {
  const found: Colour[] = [];
  for (let y = Math.round(y0); y < y1; y += 3)
    for (let x = 0; x < p.w; x += 3) {
      const i = (y * p.w + x) * 3;
      found.push([p.d[i]!, p.d[i + 1]!, p.d[i + 2]!]);
    }
  found.sort((a, b) => luma(b) - luma(a));
  const best = found.slice(0, Math.max(1, Math.round(found.length / 20)));
  return [0, 1, 2].map(
    (k) => best.reduce((sum, c) => sum + c[k]!, 0) / best.length,
  ) as unknown as Colour;
}
/** Light in `c`'s colour, made `strong` times as distinct, as bright as `like`
 * is, `much` of the way from `like`'s own colour. */
function tinted(c: Colour, like: Colour, strong: number, much: number): Colour {
  const own = Math.max(1, luma(c));
  const tint = c.map((v) =>
    between(Math.pow(Math.max(v, 1) / own, strong), 0.5, 1.45),
  ) as unknown as Colour;
  const k = luma(like) / luma(tint);
  return like.map((v, i) => +mix(v, tint[i]! * k, much).toFixed(3)) as unknown as Colour;
}

export async function skyPicture(
  painting: Buffer,
  place: Racing2Place,
  turn: SkyTurn,
): Promise<{ webp: Buffer; about: Racing2Sky }> {
  const { width, height } = skySize(place);
  const wide = height === WIDE.height;
  const cut = wide ? 64 : 0;
  const whole = joined(await raw(painting, { width, height }), 0, 2048, width - 2048, false);
  const sky: Pic = { d: whole.d.subarray(cut * 2048 * 3), w: 2048, h: height - cut };
  const horizon = ((wide ? 0.7 : 0.5) * height - cut) / sky.h;
  const { sun, shade } = SETTINGS[place];
  const high = mean(sky, 0, 2048, 0, horizon * 0.4 * sky.h);
  const glow = lightest(sky, horizon * 0.3 * sky.h, horizon * sky.h);
  const band = () => mean(sky, 0, 2048, horizon * sky.h, (horizon + 0.07) * sky.h);
  // The far clouds stand back from the near ones, in pale mist.
  if (place === 'clouds') {
    const mist = band().map((v) => Math.min(250, v * 1.16)) as unknown as Colour;
    each(sky, (c, y) => toward(c, mist, 0.42 * smooth(between((y / sky.h - 0.3) / 0.12))));
  }
  const far = band();
  // Under an open sky it is darker at night; the others are always dark outside.
  const day =
    place === 'ship' || place === 'space' ? 1 : between(0.66 + luma(glow) / 640, 0.75, 1.04);
  const [facing, away] = [tinted(glow, sun, 1.6, 0.7), tinted(high, shade, 0.6, 0.45)];
  // A sky of one strong colour would burn pale things out in that colour.
  const most = (a: Colour, b: Colour) => Math.max(...a.map((v, i) => v + b[i]!));
  const less = Math.min(1, most(sun, shade) / most(facing, away));
  const lit = (light: Colour) =>
    light.map((v) => +(v * day * less).toFixed(3)) as unknown as Colour;
  const bodies = (BODIES[place] ?? []).map(([x, y, half]) => {
    const across = turn === 'mirrored' ? 2048 - x : turn === 'round' ? (x + HALF) % 2048 : x;
    return {
      turn: +((across / 2048) * Math.PI).toFixed(3),
      up: +Math.atan((0.5 - y / height) * 1.57).toFixed(3),
      half: +((half / 2048) * Math.PI).toFixed(3),
    };
  });
  return {
    webp: await webp(
      picture(grain(sky)).resize(2048, wide ? 512 : 1024, { fit: 'fill', kernel: 'lanczos3' }),
    ),
    about: {
      haze: far.map((v) => +(v / 255).toFixed(3)) as unknown as Colour,
      horizon: +horizon.toFixed(4),
      tall: wide ? 0.25 : 0.5,
      light: { sun: lit(facing), shade: lit(away) },
      ...(bodies.length ? { bodies } : {}),
    },
  };
}

// --------------------------------------------------------- the finished surfaces

/** How light the pictures of the places that were tried and liked are, 0 to
 * 255 (2026-12-26). A surface in full light is drawn brighter than it is painted
 * and one in a tunnel darker, so a very pale or very dark painting is brought
 * back to within reach of its place's. */
const LIGHTNESS: Partial<Record<`${Racing2Place} ${PlacePicture}`, number>> = {
  'land road': 83,
  'land trail': 128,
  'land ground': 107,
  'land rock': 85,
  'city road': 81,
  'city ground': 145,
  'city rock': 112,
  'city inner': 178,
  'ship road': 94,
  'ship ground': 74,
  'ship rock': 92,
  'ship inner': 167,
  'clouds road': 187,
  'clouds ground': 218,
  'clouds rock': 198,
  'space road': 51,
  'space rock': 79,
  'space inner': 87,
};
const DARKEST = 0.55;
/** Above this full light turns a surface plain white, however it is painted. */
const LIGHTEST = 178;
function evened(p: Pic, place: Racing2Place, name: PlacePicture): Pic {
  const liked = LIGHTNESS[`${place} ${name}`];
  if (!liked) return p;
  const is = luma(mean(p));
  const wanted = between(is, liked * DARKEST, Math.max(liked, Math.min(liked * 1.6, LIGHTEST)));
  return Math.abs(wanted - is) < 1
    ? p
    : each(p, (c) => c.map((v) => (v * wanted) / Math.max(1, is)) as unknown as Colour);
}

/** Four building fronts, floors and shops each put back to their exact place. */
const FRONT = { house: 512, floors: 6, floor: 128, ledge: 48, shop: 208 } as const;
async function frontsPicture(p: Pic): Promise<Buffer> {
  const { house, ledge, shop } = FRONT;
  const roof = FRONT.floors * FRONT.floor;
  const apart = (a: Colour, b: Colour) => Math.hypot(...a.map((v, k) => v - b[k]!));
  /** The place near `want` where what is on either side differs most. */
  const edge = (want: number, reach: number, at: (v: number) => number) => {
    let best = want;
    let most = -1;
    for (let v = want - reach; v <= want + reach; v++) {
      const q = at(v) * (1 - (0.2 * Math.abs(v - want)) / reach);
      if (q > most) [best, most] = [v, q];
    }
    return best;
  };
  const xs = [
    0,
    ...[1, 2, 3].map((k) =>
      edge(k * house, 14, (x) =>
        apart(mean(p, x - 9, x - 1, 20, roof - 20), mean(p, x + 1, x + 9, 20, roof - 20)),
      ),
    ),
    p.w,
  ];
  const parts = await Promise.all(
    [0, 1, 2, 3].map(async (k) => {
      const [x0, x1] = [xs[k]!, xs[k + 1]!];
      const line = (want: number) =>
        edge(want, 14, (y) =>
          apart(mean(p, x0 + 12, x1 - 12, y - 7, y - 1), mean(p, x0 + 12, x1 - 12, y + 1, y + 7)),
        );
      const [a, b] = [line(roof), line(roof + ledge)];
      const band = async (y0: number, y1: number, top: number, height: number) => ({
        input: await picture(p)
          .extract({ left: x0, top: y0, width: x1 - x0, height: y1 - y0 })
          .resize(house, height, { fit: 'fill', kernel: 'lanczos3' })
          .png({ compressionLevel: 3 })
          .toBuffer(),
        left: k * house,
        top,
      });
      return Promise.all([
        band(0, a, 0, roof),
        band(a, b, roof, ledge),
        band(b, p.h, roof + ledge, shop),
      ]);
    }),
  );
  return webp(
    sharp({
      create: { width: p.w, height: p.h, channels: 3, background: '#000' },
    }).composite(parts.flat()),
  );
}

/** A painting of a surface as the race wraps it on: it meets itself wherever it
 * is repeated. */
export async function placePicture(
  painting: Buffer,
  place: Racing2Place,
  name: Exclude<PlacePicture, 'props'>,
): Promise<Buffer> {
  const p = evened(await raw(painting, guideSize(place, name)), place, name);
  const square = (made: Pic) =>
    webp(picture(made).resize(1024, 1024, { fit: 'fill', kernel: 'lanczos3' }));
  if (name === 'road' || name === 'trail')
    return square(joined(p, 0, ROAD.period, ROAD.over, true));
  if (name === 'rock' && place === 'city') return frontsPicture(p);
  if (name === 'rock' && place !== 'land')
    return webp(picture(joined(p, 64, p.w - FADE, 40, false)));
  // Laid in rows of plates or slabs: it is cut along its joints.
  if (name !== 'water' && (place === 'ship' || (place === 'city' && name === 'ground'))) {
    const from = place === 'ship' ? 0 : 128;
    const [left, top] = from ? [joint(p, from, false), joint(p, from, true)] : [0, 0];
    const [right, bottom] = [joint(p, from + 1024, false), joint(p, from + 1024, true)];
    const area = {
      left: Math.round(left),
      top: Math.round(top),
      width: Math.round(right - left),
      height: Math.round(bottom - top),
    };
    return webp(picture(p).extract(area).resize(1024, 1024, { fit: 'fill' }));
  }
  if (name === 'inner' && place === 'city') {
    const [top, bottom] = [joint(p, 128, true), joint(p, 1152, true)].map(Math.round);
    const level = joined(p, 64, 1024, 40, false);
    const area = { left: 0, top: top!, width: 1024, height: bottom! - top! };
    return webp(
      sharp(await picture(level).extract(area).png().toBuffer()).resize(512, 512, { fit: 'fill' }),
    );
  }
  const tile = joined(joined(p, 0, 1024, FADE, false), 0, 1024, FADE, true);
  if (name !== 'ground') return webp(picture(tile));
  if (place === 'clouds') {
    // Seen far below and moving: it is soft all through.
    const more = await picture(tile)
      .extend({ left: 24, right: 24, top: 24, bottom: 24, extendWith: 'repeat' })
      .png({ compressionLevel: 3 })
      .toBuffer();
    const soft = await sharp(more).blur(3.2).png({ compressionLevel: 3 }).toBuffer();
    return webp(sharp(soft).extract({ left: 24, top: 24, width: 1024, height: 1024 }));
  }
  // Patches seen over and over from afar are calmed.
  const all = mean(tile);
  return webp(picture(each(tile, (c) => toward(c, all, 0.3))));
}

// ----------------------------------------------------------- the standing things

/** The cells of the sheet: four across the top; below them a wide one, the glow
 * and shadow the game draws with, and one more. */
export const PROP_CELLS = ['first', 'second', 'third', 'fourth', 'wide', 'last'] as const;
export type PropCell = (typeof PROP_CELLS)[number];
const CELL = 512;
const AREAS: readonly (readonly [x: number, y: number, w: number])[] = [
  [0, 0, CELL],
  [CELL, 0, CELL],
  [2 * CELL, 0, CELL],
  [3 * CELL, 0, CELL],
  [0, CELL, 2 * CELL],
  [3 * CELL, CELL, CELL],
];
/** Which stand on the ground, their feet at the bottom of the cell; the others
 * float. */
const STANDS: Record<Racing2Place, readonly number[]> = {
  land: [0, 1, 2, 3],
  city: [0, 1, 2, 3, 5],
  ship: [0, 1, 2, 3, 5],
  clouds: [],
  space: [],
};
/** The row of a cell its feet are on. */
const FEET: Partial<Record<Racing2Place, number>> = { city: 502 };
/** Open land has five things, not six. */
export const propCells = (place: Racing2Place): readonly PropCell[] =>
  place === 'land' ? PROP_CELLS.slice(0, 5) : PROP_CELLS;

/** By cell: the pixels of the whole objects that lie mostly in it, also where
 * the paint ran over into the next one. */
function objectsOf({ data, w, h }: Raster): number[][] {
  const cellOf = (i: number) => {
    const x = i % w;
    const y = (i - x) / w;
    if (y < CELL) return Math.floor(x / CELL);
    return x < 2 * CELL ? 4 : x < 3 * CELL ? -1 : 5;
  };
  const found: number[][] = AREAS.map(() => []);
  const seen = new Uint8Array(w * h);
  for (let start = 0; start < seen.length; start++) {
    if (seen[start] || data[start * 4 + 3]! < 25) continue;
    const shape = [start];
    seen[start] = 1;
    const votes = new Uint32Array(AREAS.length);
    for (let k = 0; k < shape.length; k++) {
      const i = shape[k]!;
      const x = i % w;
      const cell = cellOf(i);
      if (cell >= 0) votes[cell]!++;
      for (const t of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w])
        if (t >= 0 && t < seen.length && !seen[t] && data[t * 4 + 3]! >= 25) {
          seen[t] = 1;
          shape.push(t);
        }
    }
    const most = Math.max(...votes);
    if (shape.length < 40 || !most) continue;
    const whose = found[votes.indexOf(most)]!;
    for (const i of shape) whose.push(i);
  }
  return found;
}
const boxOf = (pixels: readonly number[], w: number) => {
  let [left, top, right, bottom] = [Infinity, Infinity, -1, -1];
  for (const i of pixels) {
    const x = i % w;
    const y = (i - x) / w;
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  return { left, top, right, bottom };
};

/** The painted things cut out, each back inside its own cell. `lamp`: the first
 * one is a light, and glows. */
export async function propsPicture(
  painting: Buffer,
  place: Racing2Place,
  back: Back,
  lamp: string | null,
): Promise<Buffer> {
  const { width: w, height: h } = guideSize(place, 'props');
  const cut = await cutFromBack(painting, back, { width: w, height: h });
  const objects = objectsOf(cut);
  const margin = 5;
  const things = await Promise.all(
    objects.slice(0, propCells(place).length).map(async (pixels, n) => {
      const [X, Y, wide] = AREAS[n]!;
      if (pixels.length < CELL * 12)
        throw new UnusablePaintingError(`the ${PROP_CELLS[n]} object is missing`);
      const { left: l, top: t, right: r, bottom: b } = boxOf(pixels, w);
      const [cw, ch] = [r - l + 1, b - t + 1];
      if (cw > wide * 1.5 || ch > CELL * 1.5)
        throw new UnusablePaintingError('the background is not plain, or two objects touch');
      const own = Buffer.alloc(cw * ch * 4);
      for (const i of pixels) {
        const x = i % w;
        cut.data.copy(own, (((i - x) / w - t) * cw + x - l) * 4, i * 4, i * 4 + 4);
      }
      const fit = Math.min(1, (wide - 2 * margin) / cw, (CELL - 2 * margin) / ch);
      const [fw, fh] = [Math.round(cw * fit), Math.round(ch * fit)];
      return {
        input: await sharp(own, { raw: { width: cw, height: ch, channels: 4 } })
          .resize(fw, fh, { fit: 'fill' })
          .png({ compressionLevel: 3 })
          .toBuffer(),
        left: between(Math.round((l + r) / 2 - fw / 2), X + margin, X + wide - margin - fw),
        top: STANDS[place].includes(n)
          ? Y + (FEET[place] ?? CELL - 2) - fh
          : between(t, Y + margin, Y + CELL - margin - fh),
      };
    }),
  );
  const glow = lamp
    ? [
        {
          input: Buffer.from(
            `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><defs><radialGradient id="g"><stop offset="0" stop-color="${lamp}" stop-opacity=".62"/><stop offset=".45" stop-color="${lamp}" stop-opacity=".2"/><stop offset="1" stop-color="${lamp}" stop-opacity="0"/></radialGradient></defs><circle cx="256" cy="86" r="86" fill="url(#g)"/></svg>`,
          ),
          left: 0,
          top: 0,
        },
      ]
    : [];
  const data = await sharp({
    create: { width: w, height: h, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .composite([...glow, ...things, { input: file('shared/soft.webp'), left: 2 * CELL, top: CELL }])
    .raw()
    .toBuffer();
  return asWebp({ data, w, h });
}
