// The tones that carry a likeness at sprite size, measured with no model
// call: the hair's colour, the skin's colour and whether the lower face is
// darker than the cheeks (stubble or a beard), in the reference photo and in
// the heads the image model draws. Used three ways: words for the prompt
// (photoWords), a check that marks a board whose heads drifted from the photo
// or from the first board so the budgeted retry can redo it, and the finish
// step's harmonising of every board's hair and skin onto one set of tones.
//
// Colours are OKLab (head-finish.ts `oklab`): L 0..1, a and b about -0.4..0.4.
import sharp from 'sharp';
import { oklab } from './head-finish';

export type Lab = [number, number, number];

/** OKLab back to sRGB (0-255, clamped). */
export function fromOklab(lab: readonly number[]): [number, number, number] {
  const [L, a, b] = lab as [number, number, number];
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const linear = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  return linear.map((v) => {
    const c = v <= 0.0031308 ? 12.92 * v : 1.055 * Math.max(0, v) ** (1 / 2.4) - 0.055;
    return Math.max(0, Math.min(255, Math.round(c * 255)));
  }) as [number, number, number];
}

/** Moves the pixels `drawnHeadTones` found to be hair and skin (`parts`,
 * pixel indices into `image`) by `shift.hair` and `shift.skin` (OKLab
 * offsets), in place. Each ramp moves as a whole, so its shading steps are
 * kept; outlines, eyes, lips, beard and anything else keep their colour.
 * Returns the pixels moved. */
export function shiftHeadTones(
  image: HeadImage,
  parts: HeadParts,
  shift: { hair: Lab | null; skin: Lab | null },
): number {
  const { data } = image;
  let moved = 0;
  const move = (pixels: readonly number[], by: Lab | null) => {
    if (!by) return;
    for (const i of pixels) {
      const p = i * 4;
      const c = oklab(data[p]!, data[p + 1]!, data[p + 2]!);
      const out = fromOklab([c[0] + by[0], c[1] + by[1], c[2] + by[2]]);
      data[p] = out[0];
      data[p + 1] = out[1];
      data[p + 2] = out[2];
      moved++;
    }
  };
  move(parts.hair, shift.hair);
  move(parts.skin, shift.skin);
  return moved;
}

/** Straight-line OKLab distance. */
export const labDistance = (a: readonly number[], b: readonly number[]): number =>
  Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);

const percentile = (values: number[], share: number): number => {
  if (!values.length) return 0;
  const sorted = [...values].sort((x, y) => x - y);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(share * (sorted.length - 1))))]!;
};
const median = (values: number[]) => percentile(values, 0.5);
/** Per-channel median of a set of OKLab colours. */
export function labMedian(colours: readonly (readonly number[])[]): Lab | null {
  if (!colours.length) return null;
  return [0, 1, 2].map((c) => median(colours.map((v) => v[c]!))) as Lab;
}
const chroma = (lab: readonly number[]) => Math.hypot(lab[1]!, lab[2]!);
const hue = (lab: readonly number[]) => {
  const h = (Math.atan2(lab[2]!, lab[1]!) * 180) / Math.PI;
  return h < 0 ? h + 360 : h;
};

// ---------------------------------------------------------------------------
// The photo

/** What the photo says about the head. Null fields could not be measured. */
export interface PhotoTones {
  /** The hair's typical colour (median), and its upper (lighter) tone: the
   * tone a viewer names the hair by, shading and low-lights aside. */
  hair: Lab | null;
  hairLight: Lab | null;
  skin: Lab | null;
  /** Cheek lightness minus lower-face lightness (OKLab L): above
   * STUBBLE_JAW the lower face is clearly darker (stubble or a beard). */
  jaw: number | null;
  /** How grainy the lower face is against the cheeks (1: alike): stubble is
   * grainy, a shadow under the chin smooth. */
  jawTexture: number | null;
  /** How far the hair reaches below the chin, in face heights (0: not below it). */
  hairBelowChin: number | null;
  /** Where the face was found, in the analysed image (debugging). */
  face: { x: number; y: number; width: number; height: number } | null;
}

/** Size the photo is analysed at: the reference panel's crop (engine.ts puts
 * the photo in a 240 x 340 panel, cropped by attention) at twice the size. */
export const PHOTO_ANALYSIS = { width: 480, height: 680 } as const;
/** Lower face this much darker (OKLab L) than the cheeks: stubble or a beard. */
export const STUBBLE_JAW = 0.06;
/** ...and this much grainier: stubble (4.2 on the short-hair sample photo)
 * rather than a shadow under the chin (1.0 on the long-hair one). */
export const STUBBLE_GRAIN = 1.8;
/** Hair this far below the chin (in face heights) is long: past the shoulders. */
export const LONG_HAIR_BELOW_CHIN = 0.45;
/** The lightness percentiles of the photo's hair read as its lit tone. */
const PHOTO_HAIR_LIT = [0.75, 0.98] as const;

const isSkinish = (r: number, g: number, b: number) => {
  const y = 0.299 * r + 0.587 * g + 0.114 * b;
  const cb = 128 - 0.1687 * r - 0.3313 * g + 0.5 * b;
  const cr = 128 + 0.5 * r - 0.4187 * g - 0.0813 * b;
  return y > 40 && y < 248 && cb > 78 && cb < 132 && cr > 133 && cr < 182 && r > b;
};

/** Sum table over a 0/1 mask: count(x0, y0, x1, y1) over [x0, x1) x [y0, y1). */
function sums(mask: Uint8Array, w: number, h: number) {
  const t = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      t[(y + 1) * (w + 1) + x + 1] =
        mask[y * w + x]! + t[y * (w + 1) + x + 1]! + t[(y + 1) * (w + 1) + x]! - t[y * (w + 1) + x]!;
  return (x0: number, y0: number, x1: number, y1: number) => {
    const [a, b, c, d] = [Math.max(0, x0), Math.max(0, y0), Math.min(w, x1), Math.min(h, y1)];
    return c <= a || d <= b
      ? 0
      : t[d * (w + 1) + c]! - t[b * (w + 1) + c]! - t[d * (w + 1) + a]! + t[b * (w + 1) + a]!;
  };
}

/** Pixels connected (4-neighbour) to `seeds` among those `inside` allows. */
function grow(w: number, h: number, seeds: number[], inside: (i: number) => boolean): Uint8Array {
  const out = new Uint8Array(w * h);
  const queue: number[] = [];
  for (const s of seeds)
    if (inside(s) && !out[s]) {
      out[s] = 1;
      queue.push(s);
    }
  for (let i = 0; i < queue.length; i++) {
    const k = queue[i]!;
    const x = k % w;
    for (const n of [k - 1, k + 1, k - w, k + w]) {
      if (n < 0 || n >= w * h || out[n]) continue;
      if ((n === k - 1 && x === 0) || (n === k + 1 && x === w - 1)) continue;
      if (!inside(n)) continue;
      out[n] = 1;
      queue.push(n);
    }
  }
  return out;
}

/** Two-means over OKLab colours, lightness counted double (skin and hair
 * differ most in it); returns each colour's group (0 or 1). */
function twoMeans(colours: readonly Lab[]): Uint8Array {
  const group = new Uint8Array(colours.length);
  if (colours.length < 2) return group;
  const ls = colours.map((c) => c[0]);
  const lo = percentile(ls, 0.2);
  const hi = percentile(ls, 0.8);
  let centres: Lab[] = [
    labMedian(colours.filter((c) => c[0] <= lo)) ?? colours[0]!,
    labMedian(colours.filter((c) => c[0] >= hi)) ?? colours[1]!,
  ];
  const d = (a: Lab, b: Lab) =>
    4 * (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  for (let round = 0; round < 10; round++) {
    colours.forEach((c, i) => {
      group[i] = d(c, centres[0]!) <= d(c, centres[1]!) ? 0 : 1;
    });
    centres = [0, 1].map(
      (g) => labMedian(colours.filter((_, i) => group[i] === g)) ?? centres[g]!,
    ) as Lab[];
  }
  return group;
}

/** Measures hair, skin and the lower face in a photo of a person, locally.
 * Built for a portrait (one face, upright, roughly central), which is what
 * the kiosk camera takes. The face is the densest patch of skin-coloured
 * pixels with dark marks (eyes, brows) in it; skin-coloured pixels around it
 * are split in two by colour (fair hair passes for skin by hue alone) and the
 * group that fills the face's lower middle is skin. The hair is the colour
 * met above the forehead, grown to the pixels like it that touch it. */
export async function photoTones(
  image: Buffer,
  /** Filled with the face and hair masks found (PHOTO_ANALYSIS pixels), for looking. */
  debug?: { face?: Uint8Array; hair?: Uint8Array },
): Promise<PhotoTones> {
  const none: PhotoTones = {
    hair: null,
    hairLight: null,
    skin: null,
    jaw: null,
    jawTexture: null,
    hairBelowChin: null,
    face: null,
  };
  const { width: w, height: h } = PHOTO_ANALYSIS;
  let data: Buffer;
  try {
    data = await sharp(image)
      .rotate()
      .resize(w, h, { fit: 'cover', position: 'attention' })
      .removeAlpha()
      .raw()
      .toBuffer();
  } catch {
    return none;
  }
  const n = w * h;
  const labs: Lab[] = new Array(n);
  const skinish = new Uint8Array(n);
  const dark = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const r = data[i * 3]!;
    const g = data[i * 3 + 1]!;
    const b = data[i * 3 + 2]!;
    labs[i] = oklab(r, g, b);
    skinish[i] = isSkinish(r, g, b) ? 1 : 0;
    dark[i] = 0.299 * r + 0.587 * g + 0.114 * b < 90 ? 1 : 0;
  }
  // 1. A face-sized window full of skin-coloured pixels with dark marks in it.
  const skinIn = sums(skinish, w, h);
  const darkIn = sums(dark, w, h);
  let best: { x: number; y: number; s: number; score: number } | null = null;
  for (const share of [0.14, 0.18, 0.22, 0.27, 0.33, 0.4]) {
    const s = Math.round(w * share);
    for (let y = 0; y + s <= h * 0.85; y += 3)
      for (let x = 0; x + s <= w; x += 3) {
        const fill = skinIn(x, y, x + s, y + s) / (s * s);
        if (fill < 0.6) continue;
        const marks = darkIn(x, y, x + s, y + s) / (s * s);
        if (marks < 0.005 || marks > 0.4) continue;
        const off = Math.abs(x + s / 2 - w / 2) / w;
        const score = fill * Math.sqrt(s) * (1 - off) * (1 - (0.4 * (y + s / 2)) / h);
        if (!best || score > best.score) best = { x, y, s, score };
      }
  }
  if (!best) return none;
  // 2. Skin-coloured pixels around the window, split into two colour groups;
  // skin is the group that fills the lower middle of the window (cheeks,
  // nose, mouth: never hair).
  const cx = best.x + best.s / 2;
  const area = {
    x0: Math.max(0, Math.round(cx - best.s * 1.1)),
    x1: Math.min(w, Math.round(cx + best.s * 1.1)),
    y0: Math.max(0, Math.round(best.y - best.s * 0.8)),
    y1: Math.min(h, Math.round(best.y + best.s * 1.8)),
  };
  const pool: number[] = [];
  for (let y = area.y0; y < area.y1; y++)
    for (let x = area.x0; x < area.x1; x++) if (skinish[y * w + x]) pool.push(y * w + x);
  const groups = twoMeans(pool.map((i) => labs[i]!));
  const groupOf = new Int8Array(n).fill(-1);
  pool.forEach((i, j) => {
    groupOf[i] = groups[j]!;
  });
  const votes = [0, 0];
  const core = {
    x0: Math.round(cx - best.s * 0.22),
    x1: Math.round(cx + best.s * 0.22),
    y0: Math.round(best.y + best.s * 0.5),
    y1: Math.round(best.y + best.s * 1.0),
  };
  for (let y = core.y0; y < core.y1; y++)
    for (let x = core.x0; x < core.x1; x++) {
      const g = groupOf[y * w + x]!;
      if (g >= 0) votes[g]!++;
    }
  const skinGroup = votes[1]! > votes[0]! ? 1 : 0;
  const skinSeed = labMedian(pool.filter((_, j) => groups[j] === skinGroup).map((i) => labs[i]!));
  if (!skinSeed) return none;
  // The face: skin-group pixels near the seed colour, connected to the core.
  const seeds: number[] = [];
  for (let y = core.y0; y < core.y1; y++)
    for (let x = core.x0; x < core.x1; x++) seeds.push(y * w + x);
  const face = grow(
    w,
    h,
    seeds,
    (i) => groupOf[i] === skinGroup && labDistance(labs[i]!, skinSeed) < 0.12,
  );
  // Rows of the face: its width at each row; the face's top is the first row
  // at least half as wide as its widest (the forehead under the hairline).
  const rowWidth = new Array<number>(h).fill(0);
  const rowLeft = new Array<number>(h).fill(w);
  const rowRight = new Array<number>(h).fill(-1);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (face[y * w + x]) {
        rowWidth[y]!++;
        rowLeft[y] = Math.min(rowLeft[y]!, x);
        rowRight[y] = Math.max(rowRight[y]!, x);
      }
  if (debug) debug.face = face;
  const widest = Math.max(...rowWidth);
  if (widest < best.s * 0.3) return none;
  const top = rowWidth.findIndex((v) => v >= widest * 0.5);
  // Face width: the median width over the rows of the window (cheekbones).
  // Face width: a little under the widest row near the face (the ears or the
  // cheekbones); hair over the cheeks narrows other rows.
  const faceWidth = 0.9 * Math.max(...rowWidth.slice(top, top + Math.round(best.s * 1.6)));
  const faceHeight = faceWidth * 1.5;
  const middle = median(
    Array.from({ length: Math.round(faceHeight) }, (_, k) => top + k)
      .filter((y) => y < h && rowRight[y]! >= 0)
      .map((y) => (rowLeft[y]! + rowRight[y]!) / 2),
  );
  const chin = top + faceHeight;
  const skinPixels: Lab[] = [];
  const band = (y0: number, y1: number, half: number) => {
    const out: Lab[] = [];
    for (let y = Math.round(y0); y < Math.round(y1); y++)
      for (let x = Math.round(middle - half); x < Math.round(middle + half); x++)
        if (x >= 0 && y >= 0 && x < w && y < h && skinish[y * w + x]) out.push(labs[y * w + x]!);
    return out;
  };
  for (let y = top; y < chin && y < h; y++)
    for (let x = rowLeft[y]!; x <= rowRight[y]!; x++) if (face[y * w + x]) skinPixels.push(labs[y * w + x]!);
  // Skin: the face's lighter pixels (eyes, brows, lips and shadows are darker).
  const skinLs = skinPixels.map((c) => c[0]);
  const skinFloor = percentile(skinLs, 0.4);
  const skin = labMedian(skinPixels.filter((c) => c[0] >= skinFloor));
  // 3. The lower face against the cheeks: the cheeks under the eyes beside the
  // nose, the jaw and chin below the mouth.
  const cheeks = [
    ...band(top + faceHeight * 0.45, top + faceHeight * 0.58, faceWidth * 0.38),
  ].filter((c) => Math.abs(c[0] - (skin?.[0] ?? c[0])) < 0.2);
  const lower = band(top + faceHeight * 0.8, top + faceHeight * 0.95, faceWidth * 0.3);
  const jaw =
    cheeks.length > 20 && lower.length > 20
      ? median(cheeks.map((c) => c[0])) - median(lower.map((c) => c[0]))
      : null;
  // Stubble is grainy where a shadow under the chin is smooth: how much each
  // pixel's lightness differs from its neighbours', jaw against cheeks.
  const grain = (y0: number, y1: number, half: number) => {
    let sum = 0;
    let count = 0;
    for (let y = Math.max(1, Math.round(y0)); y < Math.min(h - 1, Math.round(y1)); y++)
      for (let x = Math.max(1, Math.round(middle - half)); x < Math.min(w - 1, Math.round(middle + half)); x++) {
        const i = y * w + x;
        if (!skinish[i]) continue;
        const around = (labs[i - 1]![0] + labs[i + 1]![0] + labs[i - w]![0] + labs[i + w]![0]) / 4;
        sum += Math.abs(labs[i]![0] - around);
        count++;
      }
    return count > 20 ? sum / count : null;
  };
  const cheekGrain = grain(top + faceHeight * 0.45, top + faceHeight * 0.58, faceWidth * 0.38);
  const jawGrain = grain(top + faceHeight * 0.8, top + faceHeight * 0.95, faceWidth * 0.3);
  const jawTexture = cheekGrain && jawGrain !== null ? jawGrain / cheekGrain : null;
  // 4. The hair: walking up from the forehead in the middle of the face, the
  // first colour beyond the hairline; then every pixel like it touching it.
  const hairSeed: number[] = [];
  for (let x = Math.round(middle - faceWidth * 0.3); x <= Math.round(middle + faceWidth * 0.3); x++) {
    if (x < 0 || x >= w) continue;
    let y = top + Math.round(faceHeight * 0.12);
    while (y > 0 && face[y * w + x]) y--;
    for (let k = y - 2; k > y - 2 - faceWidth * 0.12 && k >= 0; k--) hairSeed.push(k * w + x);
  }
  const seedColour = labMedian(hairSeed.map((i) => labs[i]!));
  let hair: Lab | null = null;
  let hairLight: Lab | null = null;
  let hairBelowChin: number | null = null;
  if (seedColour && labDistance(seedColour, skin ?? skinSeed) > 0.04) {
    const reach = {
      x0: Math.max(0, Math.round(middle - faceWidth * 1.6)),
      x1: Math.min(w, Math.round(middle + faceWidth * 1.6)),
      y0: Math.max(0, Math.round(top - faceHeight * 0.8)),
      y1: h,
    };
    const hairMask = grow(w, h, hairSeed, (i) => {
      const x = i % w;
      const y = (i - x) / w;
      if (x < reach.x0 || x >= reach.x1 || y < reach.y0 || y >= reach.y1 || face[i]) return false;
      // A head's outline: beside and above the face, and below the chin only
      // to the sides (the neck and chest under the face are never counted).
      const side = Math.abs(x - middle) / faceWidth;
      if (y < chin ? side > 0.9 : side < 0.4 || side > 1.3) return false;
      const c = labs[i]!;
      // Hair shades darker in its low-lights and lighter in its highlights
      // than at the seed; hue and chroma stay close.
      return (
        Math.abs(c[0] - seedColour[0]) < 0.25 &&
        Math.hypot(c[1] - seedColour[1], c[2] - seedColour[2]) < 0.05 &&
        labDistance(c, skin ?? skinSeed) > 0.05
      );
    });
    if (debug) debug.hair = hairMask;
    const hairColours: Lab[] = [];
    for (let i = 0; i < n; i++) if (hairMask[i]) hairColours.push(labs[i]!);
    if (hairColours.length > faceWidth * faceWidth * 0.05) {
      hair = trimmedMean(hairColours, 0.2, 0.8);
      // Named by its lit tone: a photo's hair is mostly shadow and low-light,
      // which a sprite's flat ramp does not show.
      hairLight = trimmedMean(hairColours, PHOTO_HAIR_LIT[0], PHOTO_HAIR_LIT[1]);
      // Hair counted below the chin only beside it, in a few rows at least.
      let rows = 0;
      let deepest = chin;
      for (let y = Math.ceil(chin); y < h; y++) {
        let count = 0;
        for (let x = reach.x0; x < reach.x1; x++) if (hairMask[y * w + x]) count++;
        if (count >= faceWidth * 0.1) {
          rows++;
          deepest = y;
        }
      }
      hairBelowChin = rows > 3 ? Math.max(0, (deepest - chin) / faceHeight) : 0;
    }
  }
  return {
    hair,
    hairLight,
    skin: skin ?? skinSeed,
    jaw,
    jawTexture,
    hairBelowChin,
    face: { x: middle - faceWidth / 2, y: top, width: faceWidth, height: faceHeight },
  };
}

// ---------------------------------------------------------------------------
// Words for the prompt

/** A plain name for a hair colour ("light golden blond"), or null. */
export function hairColourName(lab: Lab | null): string | null {
  if (!lab) return null;
  const [l] = lab;
  const c = chroma(lab);
  const h = hue(lab);
  if (c < 0.025) {
    if (l > 0.82) return 'white';
    if (l > 0.62) return 'silver grey';
    if (l > 0.4) return 'dark grey';
    return 'black';
  }
  if (l < 0.33) return 'black';
  const red = h < 48 && c > 0.07;
  if (l < 0.45) return red ? 'dark auburn' : 'dark brown';
  if (l < 0.55) return red ? 'auburn' : 'medium brown';
  if (l < 0.6) return red ? 'copper red' : h > 65 ? 'dark blond' : 'light brown';
  // Blond is named by its warmth as much as its lightness: the image model
  // reads "golden" and "light" as yellower and paler than a warm photo.
  if (l < 0.76) return red ? 'strawberry blond' : h < 56 ? 'honey blond' : 'golden blond';
  if (l < 0.82) return h < 62 ? 'light golden blond' : 'light blond';
  return c > 0.07 ? 'light golden blond' : 'platinum blond';
}

/** Likeness words from the photo's measurements, for the head prompt. Each is
 * said only when it was measured; otherwise the prompt keeps "as in the photo". */
export interface PhotoWords {
  /** "light golden blond" */
  hairColour?: string;
  /** Hair past the shoulders. */
  longHair?: boolean;
  /** The lower face is clearly darker than the cheeks. */
  stubble?: boolean;
}

export function photoWords(tones: PhotoTones | null): PhotoWords {
  if (!tones) return {};
  const colour = hairColourName(tones.hairLight ?? tones.hair);
  return {
    ...(colour ? { hairColour: colour } : {}),
    ...(tones.hairBelowChin !== null && tones.hairBelowChin >= LONG_HAIR_BELOW_CHIN
      ? { longHair: true }
      : {}),
    ...(tones.jaw !== null &&
    tones.jaw >= STUBBLE_JAW &&
    tones.jawTexture !== null &&
    tones.jawTexture >= STUBBLE_GRAIN
      ? { stubble: true }
      : {}),
  };
}

// ---------------------------------------------------------------------------
// A drawn head

/** What a drawn head's colours say: its hair and skin (null when too few
 * pixels show), how much darker its lower face is than its cheeks, and how
 * far its hair reaches from the head ball. */
export interface HeadTones {
  hair: Lab | null;
  /** The hair's upper (lighter) tone, as for the photo. */
  hairLight: Lab | null;
  skin: Lab | null;
  /** Cheek lightness minus lower-face lightness (OKLab L). */
  jaw: number | null;
  /** Hair pixels as a share of the head ball's area. */
  hairArea: number;
  /** Share of the hair in front of the neck and below the jaw (locks falling
   * in front of the shoulder). */
  hairFront: number;
  /** How far the hair reaches below the ball's middle, behind it (to the
   * left: heads face right) and above it, in ball radii. */
  hairDown: number;
  hairBack: number;
  hairUp: number;
}

/** Which pixels of a head `drawnHeadTones` counted as hair and as skin
 * (indices into the image, y * width + x). */
export interface HeadParts {
  hair: number[];
  skin: number[];
}

export interface HeadImage {
  /** RGBA; a pixel is head where alpha is above 0. */
  data: Buffer;
  width: number;
  height: number;
}

/** Mean of the colours whose lightness lies between two percentiles: a
 * trimmed tone, steadier than a median when a ramp has two big steps. */
function trimmedMean(colours: readonly Lab[], from: number, to: number): Lab | null {
  if (!colours.length) return null;
  const ls = colours.map((c) => c[0]);
  const lo = percentile(ls, from);
  const hi = percentile(ls, to);
  const kept = colours.filter((c) => c[0] >= lo && c[0] <= hi);
  const pool = kept.length ? kept : colours;
  return [0, 1, 2].map((k) => pool.reduce((sum, c) => sum + c[k]!, 0) / pool.length) as Lab;
}

/** Measures one drawn head. `region` bounds the head's pixels in `image`
 * (alpha above 0 is head); `seed` is the middle of its face (from a face
 * segmentation; without one, a point ahead of the ball's middle); `ball` is
 * the head ball in the same pixels; `rim` pixels inside the head's edge are
 * left out (the outline). The skin is the colour around the seed, the face
 * the skin-coloured patch grown from it, and the hair what lies outside the
 * face and is unlike the skin (the neck under the face is left out). Face
 * masks are only used for the seed: on a big-haired head a "face" mask can
 * take in the hair. */
export function drawnHeadTones(
  image: HeadImage,
  region: { left: number; top: number; right: number; bottom: number },
  seed: { x: number; y: number } | null,
  ball: { x: number; y: number; r: number },
  rim: number,
  parts?: HeadParts,
  /** The face segmentation's box, when there is one: the skin patch grows
   * no further (fair hair next to the face can be near the skin's colour). */
  faceBox?: { left: number; top: number; right: number; bottom: number },
): HeadTones {
  const { data, width, height } = image;
  const empty: HeadTones = {
    hair: null,
    hairLight: null,
    skin: null,
    jaw: null,
    hairArea: 0,
    hairFront: 0,
    hairDown: 0,
    hairBack: 0,
    hairUp: 0,
  };
  const x0 = Math.max(0, Math.floor(region.left));
  const y0 = Math.max(0, Math.floor(region.top));
  const x1 = Math.min(width - 1, Math.ceil(region.right));
  const y1 = Math.min(height - 1, Math.ceil(region.bottom));
  if (x1 < x0 || y1 < y0) return empty;
  const rw = x1 - x0 + 1;
  const rh = y1 - y0 + 1;
  const head = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < width && y < height && data[(y * width + x) * 4 + 3]! > 0;
  const interior = new Uint8Array(rw * rh);
  const labs: (Lab | null)[] = new Array(rw * rh).fill(null);
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      if (!head(x, y)) continue;
      let all = true;
      for (let dy = -rim; all && dy <= rim; dy++)
        for (let dx = -rim; dx <= rim; dx++)
          if (!head(x + dx, y + dy)) {
            all = false;
            break;
          }
      if (!all) continue;
      const k = (y - y0) * rw + (x - x0);
      interior[k] = 1;
      const p = (y * width + x) * 4;
      labs[k] = oklab(data[p]!, data[p + 1]!, data[p + 2]!);
    }
  const centre = seed ?? { x: ball.x + ball.r * 0.25, y: ball.y + ball.r * 0.15 };
  // The skin: the lighter colours near the middle of the face.
  const near: Lab[] = [];
  const reach = Math.max(1.5, ball.r * 0.3);
  for (let y = Math.floor(centre.y - reach); y <= Math.ceil(centre.y + reach); y++)
    for (let x = Math.floor(centre.x - reach); x <= Math.ceil(centre.x + reach); x++) {
      if (x < x0 || y < y0 || x > x1 || y > y1) continue;
      const k = (y - y0) * rw + (x - x0);
      if (interior[k] && (x - centre.x) ** 2 + (y - centre.y) ** 2 <= reach * reach) near.push(labs[k]!);
    }
  if (near.length < 3) return empty;
  const seedSkin = trimmedMean(near, 0.4, 0.95)!;
  // The face: skin-coloured pixels grown from the middle.
  const face = new Uint8Array(rw * rh);
  const queue: number[] = [];
  const cx = Math.round(centre.x) - x0;
  const cy = Math.round(centre.y) - y0;
  let start = -1;
  let gap = Infinity;
  for (let k = 0; k < rw * rh; k++) {
    if (!interior[k] || labDistance(labs[k]!, seedSkin) >= 0.1) continue;
    const d = (k % rw - cx) ** 2 + (Math.floor(k / rw) - cy) ** 2;
    if (d < gap) {
      gap = d;
      start = k;
    }
  }
  if (start < 0) return empty;
  face[start] = 1;
  queue.push(start);
  for (let i = 0; i < queue.length; i++) {
    const k = queue[i]!;
    const x = k % rw;
    for (const n of [k - 1, k + 1, k - rw, k + rw]) {
      if (n < 0 || n >= rw * rh || face[n] || !interior[n]) continue;
      if ((n === k - 1 && x === 0) || (n === k + 1 && x === rw - 1)) continue;
      if (labDistance(labs[n]!, seedSkin) >= 0.1) continue;
      if (faceBox) {
        const fx = (n % rw) + x0;
        const fy = Math.floor(n / rw) + y0;
        if (fx < faceBox.left || fx > faceBox.right || fy < faceBox.top || fy > faceBox.bottom) continue;
      }
      face[n] = 1;
      queue.push(n);
    }
  }
  const facePixels: Lab[] = [];
  let top = Infinity;
  let bottom = -1;
  let left = Infinity;
  let right = -1;
  for (let k = 0; k < rw * rh; k++)
    if (face[k]) {
      facePixels.push(labs[k]!);
      const x = k % rw;
      const y = Math.floor(k / rw);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
      left = Math.min(left, x);
      right = Math.max(right, x);
    }
  const skin = trimmedMean(facePixels, 0.3, 0.95)!;
  if (parts)
    for (let k = 0; k < rw * rh; k++)
      if (face[k]) parts.skin.push((Math.floor(k / rw) + y0) * width + (k % rw) + x0);
  // The lower face against the cheeks: every interior pixel across the
  // face's width (stubble falls outside the skin patch), lines left out.
  const span = Math.max(1, bottom - top + 1);
  const rows = (a: number, b: number) => {
    const out: number[] = [];
    for (let y = Math.round(top + span * a); y <= Math.round(top + span * b); y++)
      for (let x = left; x <= right; x++) {
        if (y < 0 || y >= rh) continue;
        const lab = labs[y * rw + x];
        if (lab && lab[0] > skin[0] - 0.35) out.push(lab[0]);
      }
    return out;
  };
  const cheek = rows(0.4, 0.6);
  const lower = rows(0.8, 1);
  const jaw = cheek.length >= 3 && lower.length >= 3 ? median(cheek) - median(lower) : null;
  // The hair.
  const hairPixels: { x: number; y: number; lab: Lab }[] = [];
  const enclose = Math.max(2, Math.round(ball.r * 0.3));
  for (let k = 0; k < rw * rh; k++) {
    if (!interior[k] || face[k]) continue;
    const x = k % rw;
    const y = Math.floor(k / rw);
    const lab = labs[k]!;
    if (labDistance(lab, skin) <= 0.1 || lab[1] < -0.06) continue;
    if (y > bottom && x >= left && x <= right) continue;
    // Next to the face: its features and shading, not hair.
    let byFace = false;
    for (let dy = -1; !byFace && dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const n = (y + dy) * rw + (x + dx);
        if (x + dx >= 0 && x + dx < rw && y + dy >= 0 && y + dy < rh && face[n] && y >= top + span * 0.35) {
          byFace = true;
          break;
        }
      }
    if (byFace) continue;
    // Inside the face (an eye, a brow, a mouth): face on both sides of it
    // and below it.
    const hits = (dx: number, dy: number) => {
      for (let step = 1; step <= enclose; step++) {
        const nx = x + dx * step;
        const ny = y + dy * step;
        if (nx < 0 || ny < 0 || nx >= rw || ny >= rh) return false;
        if (face[ny * rw + nx]) return true;
      }
      return false;
    };
    if (hits(-1, 0) && hits(1, 0) && hits(0, 1)) continue;
    hairPixels.push({ x: x + x0, y: y + y0, lab });
  }
  if (parts) for (const p of hairPixels) parts.hair.push(p.y * width + p.x);
  if (hairPixels.length < 6) return { ...empty, skin, jaw };
  const hairLabs = hairPixels.map((p) => p.lab);
  let down = -Infinity;
  let back = -Infinity;
  let up = -Infinity;
  let front = 0;
  for (const p of hairPixels) {
    down = Math.max(down, (p.y - ball.y) / ball.r);
    back = Math.max(back, (ball.x - p.x) / ball.r);
    up = Math.max(up, (ball.y - p.y) / ball.r);
    if (p.x > ball.x && p.y > ball.y + ball.r * 0.5) front++;
  }
  return {
    hair: trimmedMean(hairLabs, 0.2, 0.8),
    hairLight: trimmedMean(hairLabs, 0.6, 0.95),
    skin,
    jaw,
    hairArea: hairPixels.length / (Math.PI * ball.r * ball.r),
    hairFront: front / hairPixels.length,
    hairDown: down,
    hairBack: back,
    hairUp: up,
  };
}
