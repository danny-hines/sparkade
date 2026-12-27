// Large pictures for the waiting rooms, on canvases of their own.
//
// The browser keeps a picture that was drawn from in graphics memory long after
// it is closed, so a sheet of frames is copied onto a canvas through one strip in
// ordinary memory, a band a frame, and the picture itself is never drawn to one:
// a Pi 3 ran out of memory otherwise, and stood still while a whole sheet went
// over at once.

/** Rows of a sheet that go to the graphics chip at once: two megabytes, which
 * a Pi 3 takes in within a frame. */
const BAND = 256;
/** No sheet is wider: it is as large as a Pi 3 takes a picture. */
const SHEET_WIDTH = 2048;

const nextFrame = (): Promise<void> =>
  new Promise((resolve) => {
    // A page in the background gets no frames, and must load all the same.
    if (document.hidden) setTimeout(resolve, 0);
    else requestAnimationFrame(() => resolve());
  });

let strip: CanvasRenderingContext2D | null = null;
function bandOf(sheet: ImageBitmap, y: number): HTMLCanvasElement {
  strip ??= Object.assign(document.createElement('canvas'), {
    width: SHEET_WIDTH,
    height: BAND,
  }).getContext('2d', { willReadFrequently: true })!;
  strip.clearRect(0, 0, SHEET_WIDTH, BAND);
  strip.drawImage(sheet, 0, -y);
  return strip.canvas;
}

/** Copies a sheet onto a canvas, a band a frame: the play goes on. `turn`: how
 * many degrees its colours are turned by. */
export async function copySheet(
  sheet: ImageBitmap,
  onto: HTMLCanvasElement,
  turn = 0,
): Promise<void> {
  const ctx = onto.getContext('2d')!;
  const { width, height } = sheet;
  for (let y = 0; y < height; y += BAND) {
    const h = Math.min(BAND, height - y);
    // Without filters every picture keeps its own colours.
    ctx.filter = turn ? `hue-rotate(${turn}deg)` : 'none';
    ctx.drawImage(bandOf(sheet, y), 0, 0, width, h, 0, y, width, h);
    await nextFrame();
  }
}

/** A canvas of its own for a sheet, which is closed. */
export async function sheetCanvas(sheet: ImageBitmap): Promise<HTMLCanvasElement> {
  const canvas = document.createElement('canvas');
  canvas.width = sheet.width;
  canvas.height = sheet.height;
  await copySheet(sheet, canvas);
  sheet.close();
  return canvas;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Part of a picture, at another size. The browser does it as it decodes, off
 * the main thread. */
export async function cropped(
  picture: Blob | ImageBitmap,
  box: Box,
  size: { w: number; h: number },
): Promise<HTMLCanvasElement> {
  const small = await createImageBitmap(picture, box.x, box.y, box.w, box.h, {
    resizeWidth: size.w,
    resizeHeight: size.h,
    resizeQuality: 'medium',
  });
  const canvas = document.createElement('canvas');
  canvas.width = size.w;
  canvas.height = size.h;
  canvas.getContext('2d')!.drawImage(small, 0, 0);
  small.close();
  return canvas;
}

/** The middle of a picture, in a shape. */
export function middleOf(
  { width, height }: { width: number; height: number },
  shape: { w: number; h: number },
): Box {
  const w = Math.min(width, Math.round((height * shape.w) / shape.h));
  const h = Math.min(height, Math.round((width * shape.h) / shape.w));
  return { x: Math.round((width - w) / 2), y: Math.round((height - h) / 2), w, h };
}

/** A finished file, which may be painted again under the same name: never an
 * older copy. */
export async function freshFile(url: string): Promise<Blob> {
  const response = await fetch(url, { cache: 'no-store' });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.blob();
}
