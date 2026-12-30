// The pictures a racing2 place is made of: what each is painted over, and how a
// painting becomes the picture the race wraps round its track. The game lays
// five kinds of place, and any theme is one of them painted over: a candy
// canyon is `land`, a haunted corridor is `ship`. A city in the sky is laid as
// the clouds are, but has templates of its own (`Scenery`). So the template
// says where things are, and the game's world (pipeline/racing2-world.ts) what
// they are and in which colours.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp, { type Sharp } from 'sharp';
import { SETTINGS } from '@sparkade/archetypes';
import { packagedRacingGuides } from '@sparkade/generation';
import { RACING2_PLACES, type Racing2Place, type Racing2Sky } from '@sparkade/shared';
import { BACKS, type Back } from './racing2-boards';
import { cutFromBack } from './racing2-racers';
import { UnusablePaintingError, asWebp, type Raster } from './shooter2-raster';

/** The places as they are painted: the five the game lays, and a city high in
 * the air. That one is laid as the clouds are, so every kiosk that can race
 * through clouds can race through it. */
export const SCENERIES = [...RACING2_PLACES, 'skycity'] as const;
export type Scenery = (typeof SCENERIES)[number];
export const laidAs = (scenery: Scenery): Racing2Place =>
  scenery === 'skycity' ? 'clouds' : scenery;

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
export const PAINTED_FOR: Record<Scenery, readonly PlacePicture[]> = {
  land: ['ground', 'rock', 'props'],
  city: ['ground', 'rock', 'inner', 'props'],
  ship: ['ground', 'rock', 'inner', 'props'],
  clouds: ['ground', 'rock', 'props'],
  space: ['rock', 'inner', 'props'],
  skycity: ['ground', 'rock', 'inner', 'props'],
};
export const STANDS_IN: Record<Scenery, Partial<Record<'ground' | 'inner', PlacePicture>>> = {
  land: { inner: 'rock' },
  city: {},
  ship: {},
  clouds: { inner: 'ground' },
  space: { ground: 'inner' },
  skycity: {},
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
export const skySize = (place: Scenery): Size =>
  place === 'land' || place === 'city' ? WIDE : TALL;
export function guideSize(place: Scenery, picture: PlacePicture): Size {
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
  place: Scenery,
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

/** Four building fronts of a game's own: only where each wall, storey and street
 * door begins, in the colours its world gives them, so that everything between
 * is the painter's (PNG). `air`: towers, one storey more than is kept. */
export const WALLS = { house: 512, floor: 128, storeys: 8, shopFrom: 768 } as const;
export const wallsSize = (air: boolean): Size => ({
  width: 4 * WALLS.house,
  height: air ? (WALLS.storeys + 1) * WALLS.floor : 1024,
});
export function wallsGuide(air: boolean, colours: readonly string[]): Promise<Buffer> {
  const { width, height } = wallsSize(air);
  const { house, floor, shopFrom } = WALLS;
  const ends = air ? height : shopFrom;
  const dim = (c: Colour, k: number) => `rgb(${c.map((v) => Math.round(v * k)).join()})`;
  const walls = colours.slice(0, 4).map((hex, n) => {
    const c = rgb(hex);
    const lines = Array.from(
      { length: Math.ceil(ends / floor) },
      (_, k) =>
        `<rect x="${n * house}" y="${(k + 1) * floor - 10}" width="${house}" height="10" fill="${dim(c, 0.72)}"/>`,
    );
    const street = air
      ? ''
      : `<rect x="${n * house}" y="${ends}" width="${house}" height="48" fill="${dim(c, 0.5)}"/><rect x="${n * house}" y="${ends + 48}" width="${house}" height="${height - ends - 48}" fill="${dim(c, 0.78)}"/>`;
    return `<rect x="${n * house}" width="${house}" height="${height}" fill="${dim(c, 1)}"/>${lines.join('')}${street}<rect x="${(n + 1) * house - 5}" width="${n < 3 ? 10 : 0}" height="${height}" fill="#0c0a12"/>`;
  });
  return sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${walls.join('')}</svg>`,
    ),
  )
    .png()
    .toBuffer();
}

/** The two colours of a liquid in soft patches, and nothing of its shape (PNG). */
export async function liquidGuide(tones: Tones): Promise<Buffer> {
  const { width, height } = guideSize('land', 'water');
  const p: Pic = { d: Buffer.alloc(width * height * 3), w: width, h: height };
  const [dark, light] = [rgb(tones.dark), rgb(tones.light)];
  // Patches of no order: a regular pattern is painted as one.
  let seed = 11;
  const drops = Array.from({ length: 70 }, () => {
    const next = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
    return { x: next() * width, y: next() * height, r: 60 + next() * 190, by: next() - 0.45 };
  });
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      let t = 0.34;
      for (const drop of drops) {
        const far = ((x - drop.x) ** 2 + (y - drop.y) ** 2) / drop.r ** 2;
        if (far < 1) t += drop.by * 0.55 * (1 - far) ** 2;
      }
      const c = toward(dark, light, between(t));
      for (let k = 0; k < 3; k++) p.d[(y * width + x) * 3 + k] = Math.round(c[k]!);
    }
  return picture(p).png({ compressionLevel: 6 }).toBuffer();
}

/** The standing things of a place, as plain grey shapes (PNG). */
export const propsGuide = (place: Scenery, back: Back): Promise<Buffer> =>
  sharp(file(`places/${place}-props.webp`))
    .flatten({ background: BACKS[back] })
    .png({ compressionLevel: 6 })
    .toBuffer();

/** The same template is another sky for each race: as it is, in a mirror, and
 * turned half way round. */
export type SkyTurn = 'plain' | 'mirrored' | 'round';
const HALF = 1024;

/** `soft`: only its colours and how high the far things stand are left of it, so
 * that their outlines and the clouds are the painter's own. */
export async function skyGuide(
  place: Scenery,
  tones: SkyTones,
  turn: SkyTurn,
  soft = false,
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
  const made = picture({ d, w: width, h: height });
  return (soft ? made.blur(34) : made).png({ compressionLevel: 6 }).toBuffer();
}

// ------------------------------------------------------------ the finished sky

/** The planets a template has, in its own pixels: middle and half width. */
const BODIES: Partial<Record<Scenery, readonly (readonly [number, number, number])[]>> = {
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
  place: Scenery,
  turn: SkyTurn,
): Promise<{ webp: Buffer; about: Racing2Sky }> {
  const { width, height } = skySize(place);
  const wide = height === WIDE.height;
  const cut = wide ? 64 : 0;
  const whole = joined(await raw(painting, { width, height }), 0, 2048, width - 2048, false);
  const sky: Pic = { d: whole.d.subarray(cut * 2048 * 3), w: 2048, h: height - cut };
  const horizon = ((wide ? 0.7 : 0.5) * height - cut) / sky.h;
  const { sun, shade } = SETTINGS[laidAs(place)];
  const high = mean(sky, 0, 2048, 0, horizon * 0.4 * sky.h);
  const glow = lightest(sky, horizon * 0.3 * sky.h, horizon * sky.h);
  const band = () => mean(sky, 0, 2048, horizon * sky.h, (horizon + 0.07) * sky.h);
  // The far clouds, or towers, stand back from the near ones, in pale mist.
  const misty = place === 'clouds' ? 0.42 : place === 'skycity' ? 0.26 : 0;
  if (misty) {
    const mist = band().map((v) => Math.min(250, v * 1.16)) as unknown as Colour;
    each(sky, (c, y) => toward(c, mist, misty * smooth(between((y / sky.h - 0.3) / 0.12))));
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
const LIGHTNESS: Partial<Record<`${Scenery} ${PlacePicture}`, number>> = {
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
  'skycity road': 92,
  'skycity ground': 104,
  'skycity rock': 128,
  'skycity inner': 140,
};
const DARKEST = 0.55;
/** Above this full light turns a surface plain white, however it is painted. */
const LIGHTEST = 178;
function evened(p: Pic, place: Scenery, name: PlacePicture): Pic {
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
async function frontsPicture(p: Pic, own = false): Promise<Buffer> {
  // Over a plan that is nearly empty the painter strays further from its lines.
  const [aside, level] = own ? [30, 46] : [14, 14];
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
      edge(k * house, aside, (x) =>
        apart(mean(p, x - 9, x - 1, 20, roof - 20), mean(p, x + 1, x + 9, 20, roof - 20)),
      ),
    ),
    p.w,
  ];
  const parts = await Promise.all(
    [0, 1, 2, 3].map(async (k) => {
      const [x0, x1] = [xs[k]!, xs[k + 1]!];
      const line = (want: number, reach: number) =>
        edge(want, reach, (y) =>
          apart(mean(p, x0 + 12, x1 - 12, y - 7, y - 1), mean(p, x0 + 12, x1 - 12, y + 1, y + 7)),
        );
      const a = line(roof, level);
      const b = line(own ? a + ledge : roof + ledge, 14);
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

/** Four painted walls: fronts of a street, or towers whose storeys go on upwards
 * for ever, each put back into its own quarter. */
export async function wallsPicture(painting: Buffer, air: boolean): Promise<Buffer> {
  const p = evened(await raw(painting, wallsSize(air)), 'city', 'rock');
  if (!air) return frontsPicture(p, true);
  const { floor, storeys } = WALLS;
  // The storey that is over melts into the first, close to where they meet.
  return quartered(joined(p, 0, storeys * floor, 40, true));
}
/** How far from its place on the plan a painted corner may be. */
const STRAY = 30;
/** Each of four walls stretched from where it is to exactly its quarter. */
async function quartered(p: Pic): Promise<Buffer> {
  const { house } = WALLS;
  const apart = (a: Colour, b: Colour) => Math.hypot(...a.map((v, k) => v - b[k]!));
  const cuts = [0, 1, 2, 3, 4].map((n) => {
    if (n === 0 || n === 4) return n * house;
    let [best, most] = [n * house, -1];
    for (let x = n * house - STRAY; x <= n * house + STRAY; x++) {
      const step = apart(mean(p, x - 9, x - 1), mean(p, x + 1, x + 9));
      const q = step * (1 - (0.25 * Math.abs(x - n * house)) / STRAY);
      if (q > most) [best, most] = [x, q];
    }
    return best;
  });
  const parts = await Promise.all(
    [0, 1, 2, 3].map(async (n) => ({
      // Less the line that parts it from its neighbours.
      input: await picture(p)
        .extract({
          left: cuts[n]! + (n ? 5 : 0),
          top: 0,
          width: cuts[n + 1]! - cuts[n]! - (n ? 5 : 0) - (n < 3 ? 5 : 0),
          height: p.h,
        })
        .resize(house, p.h, { fit: 'fill', kernel: 'lanczos3' })
        .png({ compressionLevel: 3 })
        .toBuffer(),
      left: n * house,
      top: 0,
    })),
  );
  return webp(
    sharp({
      create: { width: p.w, height: p.h, channels: 3, background: '#000' },
    }).composite(parts),
  );
}

/** A painting of a surface as the race wraps it on: it meets itself wherever it
 * is repeated. */
export async function placePicture(
  painting: Buffer,
  place: Scenery,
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
const STANDS: Record<Scenery, readonly number[]> = {
  land: [0, 1, 2, 3],
  city: [0, 1, 2, 3, 5],
  ship: [0, 1, 2, 3, 5],
  clouds: [],
  space: [],
  skycity: [],
};
/** How much of its cell's width a thing may fill where it stands close to the
 * track, so that whatever a game invents there never reaches onto it. */
const ROOM: Partial<Record<Scenery, Partial<Record<PropCell, number>>>> = {
  city: { first: 0.34, second: 0.66, third: 0.9, fourth: 0.86, last: 0.5 },
  ship: { second: 0.7, third: 0.86, fourth: 0.45 },
};
export const roomOf = (place: Scenery, cell: PropCell): number => ROOM[place]?.[cell] ?? 1;
export const standing = (place: Scenery, cell: PropCell): boolean =>
  STANDS[place].includes(PROP_CELLS.indexOf(cell));
/** The row of a cell its feet are on. */
const FEET: Partial<Record<Scenery, number>> = { city: 502 };
/** Open land has five things, not six. */
export const propCells = (place: Scenery): readonly PropCell[] =>
  place === 'land' ? PROP_CELLS.slice(0, 5) : PROP_CELLS;

/** The least an object of the sheet can be, in pixels; less is a dab, part of an
 * object it is near to and otherwise a slip of the brush. */
const LEAST = CELL * 12;
const NEAR = 24;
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
export interface Piece {
  pixels: number[];
  left: number;
  top: number;
  right: number;
  bottom: number;
}
/** How far apart two are; below nothing, how far they reach into each other. */
export const gapOf = (p: Piece, q: Piece) =>
  Math.max(
    Math.max(p.left, q.left) - Math.min(p.right, q.right),
    Math.max(p.top, q.top) - Math.min(p.bottom, q.bottom),
  );
/** The second one becomes part of the first. */
export function joinTo(into: Piece, { pixels, left, top, right, bottom }: Piece): void {
  for (const i of pixels) into.pixels.push(i);
  into.left = Math.min(into.left, left);
  into.top = Math.min(into.top, top);
  into.right = Math.max(into.right, right);
  into.bottom = Math.max(into.bottom, bottom);
}
export function piecesOf({ data, w, h }: Raster): Piece[] {
  const pieces: Piece[] = [];
  const seen = new Uint8Array(w * h);
  for (let start = 0; start < seen.length; start++) {
    if (seen[start] || data[start * 4 + 3]! < 25) continue;
    const pixels = [start];
    seen[start] = 1;
    for (let k = 0; k < pixels.length; k++) {
      const i = pixels[k]!;
      const x = i % w;
      for (const t of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w])
        if (t >= 0 && t < seen.length && !seen[t] && data[t * 4 + 3]! >= 25) {
          seen[t] = 1;
          pixels.push(t);
        }
    }
    if (pixels.length >= 40) pieces.push({ pixels, ...boxOf(pixels, w) });
  }
  return pieces;
}
/** The objects by cell. A painter keeps the two rows and the order in them, but
 * not the columns, so what counts is which comes after which. An object in
 * several pieces, such as a stack of crates, is put together again: while a row
 * has more than it should, the two that are closest are one. Where none are
 * close, there is one too many, and the smallest is left out. */
function objectsOf(cut: Raster, count: number): Piece[] {
  const pieces = piecesOf(cut);
  const large = pieces.filter(({ pixels }) => pixels.length >= LEAST);
  const row = (upper: boolean, most: number): Piece[] => {
    const own = large.filter(({ top, bottom }) => (top + bottom) / 2 < CELL === upper);
    while (own.length > most) {
      let [p, q, least] = [0, 1, Infinity];
      for (let i = 0; i < own.length; i++)
        for (let j = i + 1; j < own.length; j++) {
          const gap = gapOf(own[i]!, own[j]!);
          if (gap < least) [p, q, least] = [i, j, gap];
        }
      if (least <= NEAR) joinTo(own[p]!, own.splice(q, 1)[0]!);
      else {
        const sizes = own.map(({ pixels }) => pixels.length);
        own.splice(sizes.indexOf(Math.min(...sizes)), 1);
      }
    }
    return own.sort((p, q) => p.left + p.right - q.left - q.right);
  };
  const objects = [...row(true, 4), ...row(false, count - 4)];
  if (objects.length < count)
    throw new UnusablePaintingError(`${objects.length} of ${count} objects stand on their own`);
  for (const dab of pieces) {
    if (dab.pixels.length >= LEAST) continue;
    const gaps = objects.map((object) => gapOf(object, dab));
    const least = Math.min(...gaps);
    if (least <= NEAR) joinTo(objects[gaps.indexOf(least)]!, dab);
  }
  return objects;
}
/** Where on an object its light is: the middle of what is light in its upper
 * half. */
export function lightOf({ data, w }: Raster, { pixels, top, bottom }: Piece): Spot {
  let [sx, sy, sum] = [0, 0, 1e-6];
  for (const i of pixels) {
    const x = i % w;
    const y = (i - x) / w;
    if (y > (top + bottom) / 2) continue;
    const by = (luma([data[i * 4]!, data[i * 4 + 1]!, data[i * 4 + 2]!]) / 255) ** 4;
    sx += x * by;
    sy += y * by;
    sum += by;
  }
  return { x: sx / sum, y: sy / sum };
}

/** How far a lamp's glow reaches round its light, in a cell. */
const GLOW = 86;
export const GLOW_SHARE = GLOW / CELL;
interface Spot {
  x: number;
  y: number;
}
export const glowing = (lamp: string, { x, y }: Spot, r = GLOW, w = CELL, h = CELL) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><defs><radialGradient id="g"><stop offset="0" stop-color="${lamp}" stop-opacity=".62"/><stop offset=".45" stop-color="${lamp}" stop-opacity=".2"/><stop offset="1" stop-color="${lamp}" stop-opacity="0"/></radialGradient></defs><circle cx="${x}" cy="${y}" r="${r}" fill="url(#g)"/></svg>`;

/** Nothing on it yet, for a painter who invents what is. */
export const emptySheet = (place: Scenery, back: Back): Promise<Buffer> =>
  sharp({
    create: { ...paintedSize(guideSize(place, 'props')), channels: 3, background: BACKS[back] },
  })
    .png()
    .toBuffer();

/** Painted smaller than its room, a thing is made as large as fits, up to this. */
const GROWN = 1.6;
/** The painted things cut out, each as large as its room and back inside its own
 * cell. `lamp`: the first one is a light, and its top glows. */
export async function propsPicture(
  painting: Buffer,
  place: Scenery,
  back: Back,
  lamp: string | null,
): Promise<Buffer> {
  const { width: w, height: h } = guideSize(place, 'props');
  const cut = await cutFromBack(painting, back, { width: w, height: h });
  const cells = propCells(place);
  const objects = objectsOf(cut, cells.length);
  const margin = 5;
  const things = await Promise.all(
    objects.map(async ({ pixels, left: l, top: t, right: r, bottom: b }, n) => {
      const [X, Y, wide] = AREAS[n]!;
      const [cw, ch] = [r - l + 1, b - t + 1];
      if (cw > wide * 1.5 || ch > CELL * 1.5)
        throw new UnusablePaintingError('the background is not plain, or two objects touch');
      const own = Buffer.alloc(cw * ch * 4);
      for (const i of pixels) {
        const x = i % w;
        cut.data.copy(own, (((i - x) / w - t) * cw + x - l) * 4, i * 4, i * 4 + 4);
      }
      const room = wide * roomOf(place, cells[n]!) - 2 * margin;
      const fit = Math.min(GROWN, room / cw, (CELL - 2 * margin) / ch);
      const [fw, fh] = [Math.round(cw * fit), Math.round(ch * fit)];
      return {
        input: await sharp(own, { raw: { width: cw, height: ch, channels: 4 } })
          .resize(fw, fh, { fit: 'fill' })
          .png({ compressionLevel: 3 })
          .toBuffer(),
        left: between(Math.round((l + r) / 2 - fw / 2), X + margin, X + wide - margin - fw),
        top: STANDS[place].includes(n)
          ? Y + (FEET[place] ?? CELL - 2) - fh
          : between(Math.round((t + b) / 2 - fh / 2), Y + margin, Y + CELL - margin - fh),
        box: { l, t, fit },
      };
    }),
  );
  /** The middle of the glow, which stays whole inside the lamp's own cell. */
  const lit = (): { x: number; y: number } => {
    const { left, top, box } = things[0]!;
    const { x, y } = lightOf(cut, objects[0]!);
    const inside = (v: number) => Math.round(between(v, GLOW, CELL - GLOW));
    return { x: inside(left + (x - box.l) * box.fit), y: inside(top + (y - box.t) * box.fit) };
  };
  const glow = lamp ? [{ input: Buffer.from(glowing(lamp, lit())), left: 0, top: 0 }] : [];
  return sheetOfSix([...glow, ...things.map(({ input, left, top }) => ({ input, left, top }))]);
}

/** The finished sheet, with the glow and shadow every race draws with. */
async function sheetOfSix(things: { input: Buffer; left: number; top: number }[]): Promise<Buffer> {
  const [w, h] = [4 * CELL, 2 * CELL];
  const data = await sharp({
    create: { width: w, height: h, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .composite([...things, { input: file('shared/soft.webp'), left: 2 * CELL, top: CELL }])
    .raw()
    .toBuffer();
  return asWebp({ data, w, h });
}

/** Something cut out already, and how large it is in its spot: 1 is as wide as
 * a cell. */
export interface CutThing {
  picture: Buffer;
  wide: number;
  tall: number;
}
/** The same sheet of things that come from a larger one, in the order of the
 * cells; a cell may stay empty. */
export async function propsFrom(
  place: Scenery,
  things: readonly (CutThing | undefined)[],
): Promise<Buffer> {
  const margin = 5;
  const laid = things.map(async (thing, n) => {
    if (!thing) return [];
    const [X, Y, across] = AREAS[n]!;
    const [w, h] = [thing.wide * CELL, thing.tall * CELL];
    const fit = Math.min(1, (across - 2 * margin) / w, (CELL - 2 * margin) / h);
    const [fw, fh] = [Math.round(w * fit), Math.round(h * fit)];
    return [
      {
        input: await sharp(thing.picture)
          .resize(fw, fh, { fit: 'fill' })
          .png({ compressionLevel: 3 })
          .toBuffer(),
        left: X + Math.round((across - fw) / 2),
        top: STANDS[place].includes(n)
          ? Math.max(Y, Y + (FEET[place] ?? CELL - 2) - fh)
          : Y + Math.round((CELL - fh) / 2),
      },
    ];
  });
  return sheetOfSix((await Promise.all(laid)).flat());
}
