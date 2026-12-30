// Cutting painted sheets apart: what the V2 vertical shooter's ship, cast and
// boss are all taken from. Pictures are held as raw RGBA.
import sharp from 'sharp';
import { maskGeneratedFighterPose } from './fighter-pose';

export interface Raster {
  data: Buffer;
  w: number;
  h: number;
}

/** A painting that cannot be used; a caller may ask for another. */
export class UnusablePaintingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnusablePaintingError';
  }
}

/** How near the colour behind the figures a pixel is of it, per channel. */
const SAME_GREEN = 26;
/** How far from it its light reaches into a figure's edge, in pixels. */
const GREEN_EDGE = 2;

/** The one flat green a picture was painted on, read off its edges; null when
 * they are not one green. */
function greenBehind(data: Buffer, w: number, h: number): [number, number, number] | null {
  const edge: number[] = [];
  for (let x = 0; x < w; x += 4) edge.push(w + x, (h - 2) * w + x);
  for (let y = 0; y < h; y += 4) edge.push(y * w + 1, y * w + w - 2);
  const middle = [0, 1, 2].map(
    (c) => edge.map((p) => data[p * 3 + c]!).sort((a, b) => a - b)[edge.length >> 1]!,
  ) as [number, number, number];
  const [r, g, b] = middle;
  if (g < r + 50 || g < b + 50) return null;
  const same = edge.filter((p) =>
    middle.every((value, c) => Math.abs(data[p * 3 + c]! - value) <= SAME_GREEN),
  );
  return same.length >= edge.length * 0.7 ? middle : null;
}

/** A picture asked for on #00ff00 that was painted on a duller green (2 of 305,
 * 2026-12-29: the cutter took most of it away and left a green rim) with that
 * green put right. Any other picture comes back as it is. */
export async function onPureGreen(picture: Buffer): Promise<Buffer> {
  const { data, info } = await sharp(picture)
    .toColourspace('srgb')
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  const green = greenBehind(data, w, h);
  if (!green) return picture;
  const [r, g, b] = green;
  // Well inside what the cutter takes for green.
  if (g >= 200 && r <= 86 && b <= 60 && g - r >= 130 && g - b >= 130) return picture;
  const behind = new Uint8Array(w * h);
  for (let p = 0; p < behind.length; p++)
    if (green.every((value, c) => Math.abs(data[p * 3 + c]! - value) <= SAME_GREEN)) behind[p] = 1;
  const near = (p: number): boolean => {
    const x = p % w;
    const y = (p - x) / w;
    for (let dy = -GREEN_EDGE; dy <= GREEN_EDGE; dy++)
      for (let dx = -GREEN_EDGE; dx <= GREEN_EDGE; dx++) {
        const [nx, ny] = [x + dx, y + dy];
        if (nx >= 0 && ny >= 0 && nx < w && ny < h && behind[ny * w + nx]) return true;
      }
    return false;
  };
  const pure = [0, 255, 0];
  const strength = g - Math.max(r, b);
  for (let p = 0; p < behind.length; p++) {
    const at = p * 3;
    // At an edge, as much of the green is put right as shows through there.
    const shows = behind[p] ? 1 : (data[at + 1]! - Math.max(data[at]!, data[at + 2]!)) / strength;
    if (shows <= 0 || (!behind[p] && !near(p))) continue;
    for (let c = 0; c < 3; c++)
      data[at + c] = behind[p]
        ? pure[c]!
        : Math.max(0, Math.min(255, data[at + c]! + Math.min(1, shows) * (pure[c]! - green[c]!)));
  }
  return sharp(data, { raw: { width: w, height: h, channels: 3 } })
    .png({ compressionLevel: 1 })
    .toBuffer();
}

/** A picture on flat green, cut out. */
export async function cutFromGreen(painting: Buffer): Promise<Raster> {
  try {
    const picture = await onPureGreen(painting);
    const { data, width, height } = await maskGeneratedFighterPose(picture, {
      removeGreenSpill: true,
    });
    return { data, w: width, h: height };
  } catch (error) {
    throw new UnusablePaintingError(error instanceof Error ? error.message : String(error));
  }
}

/** Light painted on black: how bright a pixel is becomes how solid it is. */
export async function lightFromBlack(picture: Buffer): Promise<Raster> {
  const { data, info } = await sharp(picture)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  for (let p = 0; p < data.length; p += 4) {
    const top = Math.max(data[p]!, data[p + 1]!, data[p + 2]!);
    const alpha = Math.max(0, Math.min(1, (top - 10) / 215));
    for (let c = 0; c < 3; c++) data[p + c] = top ? Math.min(255, (data[p + c]! * 255) / top) : 0;
    data[p + 3] = Math.round(alpha * 255);
  }
  return { data, w: info.width, h: info.height };
}

/** A connected shape, by the pixels in it (`y * w + x`). */
export interface Shape {
  pixels: number[];
  /** Its middle. */
  x: number;
  y: number;
}

/** Every connected shape at least `solid` opaque and `least` pixels large. */
export function shapesOf({ data, w, h }: Raster, solid: number, least: number): Shape[] {
  const seen = new Uint8Array(w * h);
  const found: Shape[] = [];
  for (let start = 0; start < seen.length; start++) {
    if (seen[start] || data[start * 4 + 3]! < solid) continue;
    const pixels = [start];
    seen[start] = 1;
    let sx = 0;
    let sy = 0;
    const visit = (q: number) => {
      if (seen[q] || data[q * 4 + 3]! < solid) return;
      seen[q] = 1;
      pixels.push(q);
    };
    for (let k = 0; k < pixels.length; k++) {
      const p = pixels[k]!;
      const x = p % w;
      const y = (p - x) / w;
      sx += x;
      sy += y;
      if (x > 0) visit(p - 1);
      if (x < w - 1) visit(p + 1);
      if (y > 0) visit(p - w);
      if (y < h - 1) visit(p + w);
    }
    if (pixels.length >= least)
      found.push({ pixels, x: sx / pixels.length, y: sy / pixels.length });
  }
  return found;
}

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** The box around everything at least `solid` opaque; null when there is nothing. */
export function boundsOf({ data, w, h }: Raster, solid: number): Box | null {
  const box = { left: w, top: h, right: 0, bottom: 0 };
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (data[(y * w + x) * 4 + 3]! >= solid) {
        box.left = Math.min(box.left, x);
        box.right = Math.max(box.right, x + 1);
        box.top = Math.min(box.top, y);
        box.bottom = Math.max(box.bottom, y + 1);
      }
  return box.right > box.left ? box : null;
}

/** The parts of a sheet laid out in cells, each cut out on its own: every
 * connected shape goes to the cell its middle lies in, so a wing tip that
 * strays over a cell's edge is kept. An empty cell gives null. `crumbs`: a shape
 * smaller than this part of its cell's largest is left out. */
export function cutCells(
  sheet: Raster,
  cols: number,
  rows: number,
  {
    solid,
    least,
    wholeHeight = false,
    crumbs = 0,
  }: { solid: number; least: number; wholeHeight?: boolean; crumbs?: number },
): (Raster | null)[] {
  const cells: number[][][] = Array.from({ length: cols * rows }, () => []);
  for (const { pixels, x, y } of shapesOf(sheet, solid, least)) {
    const col = Math.min(cols - 1, Math.floor((x / sheet.w) * cols));
    const row = Math.min(rows - 1, Math.floor((y / sheet.h) * rows));
    cells[row * cols + col]!.push(pixels);
  }
  return cells.map((all) => {
    if (!all.length) return null;
    const largest = Math.max(...all.map((pixels) => pixels.length));
    const shapes = all.filter((pixels) => pixels.length >= largest * crumbs);
    const box = { left: sheet.w, top: sheet.h, right: 0, bottom: 0 };
    for (const pixels of shapes)
      for (const p of pixels) {
        const x = p % sheet.w;
        const y = (p - x) / sheet.w;
        box.left = Math.min(box.left, x);
        box.right = Math.max(box.right, x + 1);
        box.top = Math.min(box.top, y);
        box.bottom = Math.max(box.bottom, y + 1);
      }
    if (wholeHeight) Object.assign(box, { top: 0, bottom: sheet.h });
    const w = box.right - box.left;
    const h = box.bottom - box.top;
    const data = Buffer.alloc(w * h * 4);
    for (const pixels of shapes)
      for (const p of pixels) {
        const x = p % sheet.w;
        const to = (((p - x) / sheet.w - box.top) * w + x - box.left) * 4;
        sheet.data.copy(data, to, p * 4, p * 4 + 4);
      }
    return { data, w, h };
  });
}

const raw = ({ w, h }: Raster) => ({ raw: { width: w, height: h, channels: 4 as const } });

/** `box` of a picture (all of it without one), drawn `width` pixels wide. Even
 * numbers both ways, so it can be drawn about its middle. */
export async function drawn(raster: Raster, width: number, box?: Box): Promise<Raster> {
  const part = box ?? { left: 0, top: 0, right: raster.w, bottom: raster.h };
  const w = Math.max(2, Math.round(width / 2) * 2);
  const h = Math.max(
    2,
    Math.round(((part.bottom - part.top) * w) / (part.right - part.left) / 2) * 2,
  );
  const data = await sharp(raster.data, raw(raster))
    .extract({
      left: part.left,
      top: part.top,
      width: part.right - part.left,
      height: part.bottom - part.top,
    })
    .resize(w, h, { fit: 'fill', kernel: 'lanczos3' })
    .raw()
    .toBuffer();
  return { data, w, h };
}

/** How far a picture is from its own mirror image, 0 (the same) to 1: the part
 * of its outline that has no partner on the other side. */
export function lopsided({ data, w, h }: Raster): number {
  let odd = 0;
  let all = 0;
  for (let y = 0; y < h; y += 2)
    for (let x = 0; x < w / 2; x += 2) {
      const a = data[(y * w + x) * 4 + 3]! > 100;
      const b = data[(y * w + w - 1 - x) * 4 + 3]! > 100;
      if (a !== b) odd++;
      if (a || b) all++;
    }
  return all ? odd / all : 1;
}

const WEBP = { quality: 92, alphaQuality: 100 } as const;
export const asWebp = (raster: Raster): Promise<Buffer> =>
  sharp(raster.data, raw(raster)).webp(WEBP).toBuffer();

export interface PlacedFrame {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Pictures packed into one, `width` pixels wide, on shelves, tallest first. */
export async function packAtlas(
  pictures: Readonly<Record<string, Raster>>,
  width: number,
): Promise<{ webp: Buffer; frames: Record<string, PlacedFrame> }> {
  const frames: Record<string, PlacedFrame> = {};
  let x = 2;
  let y = 2;
  let shelf = 0;
  const placed = Object.entries(pictures)
    .sort(([a, p], [b, q]) => q.h - p.h || (a < b ? -1 : 1))
    .map(([name, picture]) => {
      if (x + picture.w + 2 > width) {
        x = 2;
        y += shelf + 2;
        shelf = 0;
      }
      frames[name] = { x, y, w: picture.w, h: picture.h };
      const input = { input: picture.data, ...raw(picture), left: x, top: y };
      x += picture.w + 2;
      shelf = Math.max(shelf, picture.h);
      return input;
    });
  const webp = await sharp({
    create: {
      width,
      height: y + shelf + 2,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite(placed)
    .webp(WEBP)
    .toBuffer();
  return { webp, frames };
}
