// Pictures for the waiting rooms.
//
// A room's own art is decoded away from the main thread and then kept as
// canvases: an <img> may be decoded again, on the main thread, when it is
// first drawn.
//
// A finished picture is made small enough to ride the belt. A level's ground is
// painted over 5,000 pixels wide; the room shows it about 200 across, so each
// picture is shrunk once as it arrives and the full one is let go.

/** Canvas pixels per world unit in the room. */
const DENSITY = 4;
const SPRITE_PX = 28 * DENSITY;
const FRAME = { w: 40 * DENSITY, h: 22 * DENSITY } as const;
/** A strip wider than this shows its middle. */
const WIDEST = 2;

export async function decode(url: string): Promise<ImageBitmap> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Room art could not be loaded (HTTP ${response.status})`);
  return createImageBitmap(await response.blob());
}

/** Load one picture, use it, and let the decoded one go. */
export async function loadPicture<T>(url: string, use: (picture: ImageBitmap) => T): Promise<T> {
  const picture = await decode(url);
  try {
    return use(picture);
  } finally {
    picture.close();
  }
}

/** One box of a picture as a canvas of its own. */
export function cut(picture: ImageBitmap, x: number, y: number, w: number, h: number) {
  const { canvas, ctx } = canvasOf(w, h);
  ctx.drawImage(picture, x, y, w, h, 0, 0, w, h);
  return { image: canvas, width: w, height: h };
}
export const whole = (picture: ImageBitmap) => cut(picture, 0, 0, picture.width, picture.height);

export interface RoomPicture {
  picture: HTMLCanvasElement;
  width: number;
  height: number;
}

/** The part of a picture to show: all of it, or the middle of a long strip. */
export function pictureCrop(
  width: number,
  height: number,
): { x: number; y: number; w: number; h: number } {
  const w = Math.min(width, height * WIDEST);
  return { x: Math.round((width - w) / 2), y: 0, w: Math.round(w), h: height };
}

/** The smallest box holding everything that is not see-through, or null for an
 * empty picture. `alpha` is RGBA bytes. */
export function opaqueBox(
  alpha: ArrayLike<number>,
  width: number,
  height: number,
): { x: number; y: number; w: number; h: number } | null {
  let left = width;
  let right = -1;
  let top = height;
  let bottom = -1;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      if (alpha[(y * width + x) * 4 + 3]! < 24) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
  return right < 0 ? null : { x: left, y: top, w: right - left + 1, h: bottom - top + 1 };
}

const canvasOf = (width: number, height: number, options?: CanvasRenderingContext2DSettings) => {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return { canvas, ctx: canvas.getContext('2d', options)! };
};

/** A picture's size, from its header when it is a PNG, as finished art is. */
export async function pictureSize(blob: Blob): Promise<{ width: number; height: number }> {
  const head = new DataView(await blob.slice(0, 24).arrayBuffer());
  if (head.byteLength === 24 && head.getUint32(0) === 0x89504e47)
    return { width: head.getUint32(16), height: head.getUint32(20) };
  const { width, height } = await createImageBitmap(blob);
  return { width, height };
}

/** One picture is decoded at a time: a level's ground is 15 MB unpacked, a
 * sheet of frames 13, and a Pi 3 has little memory left. */
let decoding: Promise<unknown> = Promise.resolve();
export function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const turn = decoding.then(work);
  decoding = turn.catch(() => {});
  return turn;
}

/** Load one finished picture, shrunk. `background` is painted behind a framed
 * one, whose sky may be see-through. */
export async function loadRoomPicture(
  url: string,
  look: 'sprite' | 'picture',
  background = '#22304a',
): Promise<RoomPicture> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Room picture could not be loaded (HTTP ${response.status})`);
  const blob = await response.blob();
  return inTurn(() => shrink(blob, look, background));
}

/** The browser shrinks as it decodes, off the main thread. Drawing the full
 * picture into a small canvas holds a Pi 3 up for a fifth of a second. */
async function shrink(
  blob: Blob,
  look: 'sprite' | 'picture',
  background: string,
): Promise<RoomPicture> {
  const { width, height } = await pictureSize(blob);
  const crop =
    look === 'picture' ? pictureCrop(width, height) : { x: 0, y: 0, w: width, h: height };
  const scale =
    look === 'picture'
      ? Math.min(FRAME.w / crop.w, FRAME.h / crop.h)
      : Math.min(1, (SPRITE_PX * 1.6) / Math.max(width, height));
  const small = await createImageBitmap(blob, crop.x, crop.y, crop.w, crop.h, {
    resizeWidth: Math.max(1, Math.round(crop.w * scale)),
    resizeHeight: Math.max(1, Math.round(crop.h * scale)),
    resizeQuality: 'medium',
  });
  try {
    if (look === 'picture') {
      const { canvas, ctx } = canvasOf(small.width, small.height);
      ctx.fillStyle = background;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(small, 0, 0);
      return { picture: canvas, width: canvas.width, height: canvas.height };
    }
    // Its pixels are read back, which stalls a GPU canvas.
    const whole = canvasOf(small.width, small.height, { willReadFrequently: true });
    whole.ctx.drawImage(small, 0, 0);
    const { data } = whole.ctx.getImageData(0, 0, small.width, small.height);
    const box = opaqueBox(data, small.width, small.height);
    if (!box) throw new Error('Room picture is empty');
    const cut = canvasOf(box.w, box.h);
    cut.ctx.drawImage(whole.canvas, box.x, box.y, box.w, box.h, 0, 0, box.w, box.h);
    return { picture: cut.canvas, width: box.w, height: box.h };
  } finally {
    small.close();
  }
}
