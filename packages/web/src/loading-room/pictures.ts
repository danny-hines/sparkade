// A finished picture, made small enough to ride the belt. A level's ground is
// painted over 5,000 pixels wide; the room shows it about 200 across, so each
// picture is shrunk once as it arrives and the full one is let go.

/** Canvas pixels per world unit in the room. */
const DENSITY = 4;
const SPRITE_PX = 28 * DENSITY;
const FRAME = { w: 40 * DENSITY, h: 22 * DENSITY } as const;
/** A strip wider than this shows its middle. */
const WIDEST = 2;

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

const canvasOf = (width: number, height: number) => {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return { canvas, ctx: canvas.getContext('2d')! };
};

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
  const full = await createImageBitmap(blob);
  try {
    if (look === 'picture') {
      const crop = pictureCrop(full.width, full.height);
      const scale = Math.min(FRAME.w / crop.w, FRAME.h / crop.h);
      const { canvas, ctx } = canvasOf(crop.w * scale, crop.h * scale);
      ctx.fillStyle = background;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.imageSmoothingQuality = 'medium';
      ctx.drawImage(full, crop.x, crop.y, crop.w, crop.h, 0, 0, canvas.width, canvas.height);
      return { picture: canvas, width: canvas.width, height: canvas.height };
    }
    const scale = Math.min(1, (SPRITE_PX * 1.6) / Math.max(full.width, full.height));
    const whole = canvasOf(full.width * scale, full.height * scale);
    whole.ctx.imageSmoothingQuality = 'medium';
    whole.ctx.drawImage(full, 0, 0, whole.canvas.width, whole.canvas.height);
    const { data } = whole.ctx.getImageData(0, 0, whole.canvas.width, whole.canvas.height);
    const box = opaqueBox(data, whole.canvas.width, whole.canvas.height);
    if (!box) throw new Error('Room picture is empty');
    const cut = canvasOf(box.w, box.h);
    cut.ctx.drawImage(whole.canvas, box.x, box.y, box.w, box.h, 0, 0, box.w, box.h);
    return { picture: cut.canvas, width: box.w, height: box.h };
  } finally {
    full.close();
  }
}
