// Offline stand-ins for the two paid calls, so the whole step runs in mock
// mode and in tests: the "edit" paints every magenta ball pixel a flat skin
// tone, and the "segmentation" finds those painted heads and returns the
// middle of each, slightly forward (to the right), as its face. A hero's model
// sheet is three plain figures.
import sharp from 'sharp';
import { isBall } from './engine';
import { CHARACTER_SHEET_LABEL } from './sheet-repaint';
import type { FaceMask, FaceSegmentFn, ImageEditFn } from './types';

export const MOCK_SKIN: readonly [number, number, number] = [224, 172, 135];
/** Face area as a share of the painted head: what a drawn face measures. */
const FACE_OF_HEAD = 0.6;

/** Three plain figures on green, as a model sheet has them. */
export function mockModelSheet(width: number, height: number): Promise<Buffer> {
  const figure = (x: number) =>
    `<g fill="#3cb0bc"><circle cx="${x}" cy="190" r="70" fill="#e2b28c"/><rect x="${x - 95}" y="250" width="190" height="370" rx="60"/><rect x="${x - 80}" y="560" width="66" height="370" rx="24"/><rect x="${x + 14}" y="560" width="66" height="370" rx="24"/></g>`;
  const sheet = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 1536 1024"><rect width="1536" height="1024" fill="#00ff00"/>${[256, 768, 1280].map(figure).join('')}</svg>`;
  return sharp(Buffer.from(sheet)).png().toBuffer();
}

/** Returns the board with every magenta ball pixel painted `MOCK_SKIN`. */
export const mockHeadEdit: ImageEditFn = async ({ label, image, width, height }) => {
  if (label === CHARACTER_SHEET_LABEL) return mockModelSheet(width, height);
  const { data, info } = await sharp(image)
    .removeAlpha()
    .resize(width, height, { fit: 'fill' })
    .raw()
    .toBuffer({ resolveWithObject: true });
  for (let p = 0; p < data.length; p += 3)
    if (isBall(data, p)) {
      data[p] = MOCK_SKIN[0];
      data[p + 1] = MOCK_SKIN[1];
      data[p + 2] = MOCK_SKIN[2];
    }
  return sharp(data, { raw: { width: info.width, height: info.height, channels: 3 } })
    .png()
    .toBuffer();
};

/** One face mask per painted head (a connected patch of `MOCK_SKIN`). */
export const mockFaceSegment: FaceSegmentFn = async ({ image }) => {
  const { data, info } = await sharp(image)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const skin = new Uint8Array(width * height);
  for (let i = 0; i < skin.length; i++) {
    const p = i * 3;
    if (
      Math.abs(data[p]! - MOCK_SKIN[0]) <= 2 &&
      Math.abs(data[p + 1]! - MOCK_SKIN[1]) <= 2 &&
      Math.abs(data[p + 2]! - MOCK_SKIN[2]) <= 2
    )
      skin[i] = 1;
  }
  const seen = new Uint8Array(width * height);
  const masks: FaceMask[] = [];
  for (let start = 0; start < skin.length; start++) {
    if (!skin[start] || seen[start]) continue;
    const queue = [start];
    seen[start] = 1;
    let sx = 0;
    let sy = 0;
    for (let i = 0; i < queue.length; i++) {
      const k = queue[i]!;
      const x = k % width;
      const y = (k - x) / width;
      sx += x;
      sy += y;
      for (const n of [k - 1, k + 1, k - width, k + width]) {
        if (n < 0 || n >= skin.length || seen[n] || !skin[n]) continue;
        if ((n === k - 1 || n === k + 1) && Math.floor(n / width) !== y) continue;
        seen[n] = 1;
        queue.push(n);
      }
    }
    if (queue.length < 20) continue;
    const headRadius = Math.sqrt(queue.length / Math.PI);
    const radius = Math.sqrt((FACE_OF_HEAD * queue.length) / Math.PI);
    const cx = sx / queue.length + headRadius * 0.3;
    const cy = sy / queue.length;
    const left = Math.floor(cx - radius);
    const top = Math.floor(cy - radius);
    const size = Math.ceil(radius * 2) + 1;
    const raster = new Uint8Array(size * size);
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++)
        if ((left + x + 0.5 - cx) ** 2 + (top + y + 0.5 - cy) ** 2 < radius ** 2)
          raster[y * size + x] = 1;
    masks.push({
      bounds: { left, top, right: left + size, bottom: top + size },
      width: size,
      height: size,
      raster,
    });
  }
  return masks;
};
