// Finishing a head layer so it reads as part of the library body's pixel art
// rather than a painted cutout stuck onto it. Applied to the character sheet
// (heads only, on the sprite canvas) after the heads are carried there and
// before it is flattened over the body; no model calls.
//
// What the library bodies are, measured on their 1x sheets (ninja-01,
// ninja-02, pirate-01, brawler-02): 28 colours each, alpha only 0 or 255, and
// a dark rim: the outermost ring of pixels has a median luminance of 29-54
// against 43-74 inside, one pixel thick at 1x and also one pixel at 2x (the
// 2x sheets are drawn at 2x, not doubled 1x). The heads carried from the
// model's boards had hard alpha already but about 250 colours and a light rim
// (median 86-127) at 1x, because the model's own thin outline is averaged
// away when a head is brought down to 17 pixels across. The lab's own sheets
// (ninja-01 short-hair, long-hair) measure the same as ours: hard alpha, 255
// colours, no dark rim at 1x.
//
// The finished 2x sheet is made by the same rules at 2x (a 1-pixel rim at 2x),
// not by doubling the 1x: that is how the body's own 2x sheet is drawn.
//
// Each part can be switched off on its own (see HeadFinish):
// - sameSize: one head size in every animation (done where the heads are
//   carried to the canvas, in engine.ts).
// - hardAlpha: every pixel is head or not (alpha 0 or 255).
// - palette: the head's colours are snapped to a few tones taken from the
//   heads themselves (skin, hair, features), one palette for every frame and
//   scale so the head is the same in all animations.
// - outline: the head's outermost pixels, where nothing of the body lies
//   beyond them, become the body's own outline colour at that scale.
// Apart from sameSize, none of them moves or resizes a head: only colours
// change, and alpha is only thresholded.

export interface HeadFinish {
  /** Every head at the body's typical head size (the median head anchor),
   * also in a frame whose anchor is far from it; applied by the engine when
   * the heads are carried to the sprite canvas, about the base of the neck. */
  sameSize: boolean;
  hardAlpha: boolean;
  /** Head tones to keep (the outline colour comes on top); 0 leaves colours as they are. */
  palette: number;
  outline: boolean;
}

export const DEFAULT_HEAD_FINISH: HeadFinish = {
  sameSize: true,
  hardAlpha: true,
  palette: 20,
  outline: true,
};
export const NO_HEAD_FINISH: HeadFinish = {
  sameSize: false,
  hardAlpha: false,
  palette: 0,
  outline: false,
};

export type Rgb = [number, number, number];

export interface RgbaImage {
  data: Buffer;
  width: number;
  height: number;
}

// ---------------------------------------------------------------------------
// Colour

const linear = (c: number) => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};
/** OKLab: distances in it follow how different two colours look. */
export function oklab(r: number, g: number, b: number): [number, number, number] {
  const lr = linear(r);
  const lg = linear(g);
  const lb = linear(b);
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}
/** Squared OKLab distance. */
const distance = (a: readonly number[], b: readonly number[]) =>
  (a[0]! - b[0]!) ** 2 + (a[1]! - b[1]!) ** 2 + (a[2]! - b[2]!) ** 2;
const luminance = (c: readonly number[]) => 0.299 * c[0]! + 0.587 * c[1]! + 0.114 * c[2]!;
const key = (r: number, g: number, b: number) => (r << 16) | (g << 8) | b;
const unkey = (k: number): Rgb => [(k >> 16) & 255, (k >> 8) & 255, k & 255];

/** Neighbouring pixels this different (OKLab) show a feature: an eye, a
 * brow, a mouth, the edge of a beard or a strand of hair. */
const FEATURE_CONTRAST = 0.1;

interface HeadColours {
  /** Pixels of each colour. */
  counts: Map<number, number>;
  /** Pairs of neighbouring colours at least FEATURE_CONTRAST apart, and how
   * many times each pair meets. */
  edges: { a: number; b: number; n: number }[];
}

/** The head colours of a layer (opaque pixels only, `skip` left out) and the
 * contrasts between neighbours that carry its features. */
function headColours(layers: readonly RgbaImage[], skip?: Rgb): HeadColours {
  const counts = new Map<number, number>();
  const pairs = new Map<number, { a: number; b: number; n: number }>();
  const labs = new Map<number, [number, number, number]>();
  const labOf = (k: number) => {
    let lab = labs.get(k);
    if (!lab) {
      lab = oklab(...unkey(k));
      labs.set(k, lab);
    }
    return lab;
  };
  const skipped = skip ? key(...skip) : -1;
  for (const { data, width, height } of layers) {
    const at = (x: number, y: number) => {
      const p = (y * width + x) * 4;
      if (data[p + 3]! < 128) return -1;
      const k = key(data[p]!, data[p + 1]!, data[p + 2]!);
      return k === skipped ? -1 : k;
    };
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const k = at(x, y);
        if (k < 0) continue;
        counts.set(k, (counts.get(k) ?? 0) + 1);
        for (const [nx, ny] of [
          [x + 1, y],
          [x, y + 1],
        ] as const) {
          if (nx >= width || ny >= height) continue;
          const j = at(nx, ny);
          if (j < 0 || j === k || distance(labOf(k), labOf(j)) < FEATURE_CONTRAST ** 2) continue;
          const [a, b] = k < j ? [k, j] : [j, k];
          const id = a * 0x1000000 + b;
          const pair = pairs.get(id) ?? { a, b, n: 0 };
          pair.n++;
          pairs.set(id, pair);
        }
      }
  }
  return { counts, edges: [...pairs.values()] };
}

interface Weighted {
  rgb: Rgb;
  lab: [number, number, number];
  n: number;
}

/** Up to `size` real colours standing for `colours`: seeded with the
 * weightiest colour, each next seed the colour furthest from those chosen
 * (by distance times the square root of its weight), then a few rounds of
 * weighted k-means; each tone is then the real colour nearest its centre, not
 * a blend of several. Deterministic. */
function cluster(colours: readonly Weighted[], size: number): Rgb[] {
  if (!colours.length || size <= 0) return [];
  if (colours.length <= size) return colours.map((c) => c.rgb);
  const centres: number[][] = [colours[0]!.lab];
  const nearest = colours.map((c) => distance(c.lab, centres[0]!));
  while (centres.length < size) {
    let best = -1;
    let score = 0;
    colours.forEach((c, i) => {
      const s = nearest[i]! * Math.sqrt(c.n);
      if (s > score) {
        score = s;
        best = i;
      }
    });
    if (best < 0) break;
    centres.push(colours[best]!.lab);
    colours.forEach((c, i) => {
      nearest[i] = Math.min(nearest[i]!, distance(c.lab, centres.at(-1)!));
    });
  }
  const assign = new Array<number>(colours.length).fill(0);
  for (let round = 0; round < 8; round++) {
    colours.forEach((c, i) => {
      let best = 0;
      let d = Infinity;
      centres.forEach((centre, j) => {
        const e = distance(c.lab, centre);
        if (e < d) {
          d = e;
          best = j;
        }
      });
      assign[i] = best;
    });
    const sums = centres.map(() => [0, 0, 0, 0]);
    colours.forEach((c, i) => {
      const s = sums[assign[i]!]!;
      for (let k = 0; k < 3; k++) s[k]! += c.lab[k]! * c.n;
      s[3]! += c.n;
    });
    sums.forEach((s, j) => {
      if (s[3]) centres[j] = [s[0]! / s[3], s[1]! / s[3], s[2]! / s[3]];
    });
  }
  const picked = new Set<number>();
  centres.forEach((centre, j) => {
    let best = -1;
    let d = Infinity;
    colours.forEach((c, i) => {
      if (assign[i] !== j) return;
      const e = distance(c.lab, centre);
      if (e < d) {
        d = e;
        best = i;
      }
    });
    if (best >= 0) picked.add(key(...colours[best]!.rgb));
  });
  return [...picked].map(unkey);
}

/** Of a head palette, the share kept for feature tones (see headPalette). */
const FEATURE_SHARE = 0.25;
/** Feature tones are at least this far (OKLab) from every other tone. */
const FEATURE_GAP = 0.035;

const nearestOf = (lab: readonly number[], tones: readonly (readonly number[])[]) => {
  let best = 0;
  let d = Infinity;
  tones.forEach((tone, i) => {
    const e = distance(lab, tone);
    if (e < d) {
      d = e;
      best = i;
    }
  });
  return best;
};

/** At most `size` tones that stand for the heads' colours, darkest first.
 * Most are the main tones of skin and hair: `cluster` over every colour, each
 * weighted by how many pixels have it. The rest go to features the main tones
 * would erase: where two neighbouring pixels differ clearly (an eye against
 * skin, a brow, a beard's edge) but would snap to the same or nearly the same
 * main tone, the colour that moves furthest in snapping is given a tone of its
 * own, the most-erased first. So a small grey eye in warm skin and blond hair
 * keeps its contrast instead of vanishing into the skin. One palette serves
 * every frame. With `size` or fewer colours present, those colours are the
 * palette (so finishing twice changes nothing). `skip` (the outline colour) is
 * left out. */
export function headPalette(layers: readonly RgbaImage[], size: number, skip?: Rgb): Rgb[] {
  const { counts, edges } = headColours(layers, skip);
  const colours: Weighted[] = [...counts.entries()]
    .map(([k, n]) => ({ rgb: unkey(k), lab: oklab(...unkey(k)), n }))
    .sort((a, b) => b.n - a.n || key(...a.rgb) - key(...b.rgb));
  const byLight = (list: Rgb[]) =>
    list.sort((a, b) => luminance(a) - luminance(b) || key(...a) - key(...b));
  if (!colours.length || size <= 0) return [];
  if (colours.length <= size) return byLight(colours.map((c) => c.rgb));
  const spare = Math.floor(size * FEATURE_SHARE);
  const main = cluster(colours, size - spare);
  const tones = main.map((c) => oklab(...c));
  const labOf = new Map(colours.map((c) => [key(...c.rgb), c.lab]));
  // How much each colour is erased by snapping to the main tones.
  const erased = new Map<number, number>();
  const blame = (k: number, n: number) => {
    const lab = labOf.get(k)!;
    const moved = distance(lab, tones[nearestOf(lab, tones)]!);
    erased.set(k, (erased.get(k) ?? 0) + n * moved);
  };
  for (const { a, b, n } of edges) {
    const la = labOf.get(a)!;
    const lb = labOf.get(b)!;
    const before = Math.sqrt(distance(la, lb));
    const after = Math.sqrt(distance(tones[nearestOf(la, tones)]!, tones[nearestOf(lb, tones)]!));
    if (after >= before * 0.5) continue;
    blame(a, n);
    blame(b, n);
  }
  const candidates = [...erased.entries()]
    .sort((x, y) => y[1] - x[1] || x[0] - y[0])
    .map(([k, w]) => ({ rgb: unkey(k), lab: labOf.get(k)!, w }));
  const features: Rgb[] = [];
  const chosen = [...tones];
  for (const c of candidates) {
    if (features.length >= spare) break;
    if (chosen.some((t) => distance(c.lab, t) < FEATURE_GAP ** 2)) continue;
    features.push(c.rgb);
    chosen.push(c.lab);
  }
  // Spare places no feature needs go to the main tones.
  const all = features.length < spare ? cluster(colours, size - features.length) : main;
  return byLight([...new Map([...all, ...features].map((c) => [key(...c), c])).values()]);
}

/** The colour a body draws its outline in at one scale: the darkest of the
 * colours its outermost pixels commonly have (each at least 5% of them). */
export function bodyOutlineColour(body: RgbaImage): Rgb | null {
  const { data, width, height } = body;
  const opaque = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < width && y < height && data[(y * width + x) * 4 + 3]! >= 128;
  const counts = new Map<number, number>();
  let total = 0;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      if (!opaque(x, y)) continue;
      if (opaque(x - 1, y) && opaque(x + 1, y) && opaque(x, y - 1) && opaque(x, y + 1)) continue;
      const p = (y * width + x) * 4;
      const k = key(data[p]!, data[p + 1]!, data[p + 2]!);
      counts.set(k, (counts.get(k) ?? 0) + 1);
      total++;
    }
  if (!total) return null;
  const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  const common = ranked.filter(([, n]) => n >= total * 0.05);
  const pool = (common.length ? common : ranked.slice(0, 4)).map(([k]) => unkey(k));
  return pool.sort((a, b) => luminance(a) - luminance(b) || key(...a) - key(...b))[0]!;
}

// ---------------------------------------------------------------------------
// The stage

/** Finishes a head layer in place and returns it. `palette` is the head
 * palette (from headPalette, shared by every scale); `outline` the colour for
 * the rim; `body` (same size, body and near-arm layers flattened) tells the
 * head's outer silhouette from where it joins the body: with no body, every
 * edge of the head is outer. */
export function finishHeadLayer(
  layer: RgbaImage,
  finish: HeadFinish,
  palette: readonly Rgb[],
  outline: Rgb | null,
  body?: RgbaImage | null,
): RgbaImage {
  const { data, width, height } = layer;
  if (finish.hardAlpha)
    for (let p = 3; p < data.length; p += 4) data[p] = data[p]! >= 128 ? 255 : 0;
  if (finish.palette > 0 && palette.length) {
    const labs = palette.map((c) => oklab(...c));
    const cache = new Map<number, Rgb>();
    const keep = outline ? key(...outline) : -1;
    for (let p = 0; p < data.length; p += 4) {
      if (!data[p + 3]) continue;
      const k = key(data[p]!, data[p + 1]!, data[p + 2]!);
      if (k === keep) continue;
      let snapped = cache.get(k);
      if (!snapped) {
        const lab = oklab(data[p]!, data[p + 1]!, data[p + 2]!);
        let best = 0;
        let d = Infinity;
        labs.forEach((c, i) => {
          const e = distance(lab, c);
          if (e < d) {
            d = e;
            best = i;
          }
        });
        snapped = palette[best]!;
        cache.set(k, snapped);
      }
      data[p] = snapped[0];
      data[p + 1] = snapped[1];
      data[p + 2] = snapped[2];
    }
  }
  if (finish.outline && outline) {
    const sameBody = body && body.width === width && body.height === height ? body : null;
    const head = (x: number, y: number) =>
      x >= 0 && y >= 0 && x < width && y < height && data[(y * width + x) * 4 + 3]! >= 128;
    const bodyAt = (x: number, y: number) =>
      !!sameBody &&
      x >= 0 &&
      y >= 0 &&
      x < width &&
      y < height &&
      sameBody.data[(y * width + x) * 4 + 3]! >= 128;
    const rim: number[] = [];
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        if (!head(x, y)) continue;
        const outside = (
          [
            [x - 1, y],
            [x + 1, y],
            [x, y - 1],
            [x, y + 1],
          ] as const
        ).some(([nx, ny]) => !head(nx, ny) && !bodyAt(nx, ny));
        if (outside) rim.push((y * width + x) * 4);
      }
    for (const p of rim) {
      data[p] = outline[0];
      data[p + 1] = outline[1];
      data[p + 2] = outline[2];
    }
  }
  return layer;
}
