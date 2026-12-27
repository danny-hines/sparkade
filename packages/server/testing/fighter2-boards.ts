// A painted board with something wrong in it, for tests. Beside
// cloud-passes.ts for the same reason: see there.
import sharp from 'sharp';

/** The same board with the first figures' middles wiped out: they no longer
 * cover their mannequins, and the check says so. */
export async function spoiled(painting: Buffer): Promise<Buffer> {
  const { width, height } = await sharp(painting).metadata();
  const wiped = {
    width: Math.round(width! * 0.24),
    height: Math.round(height! * 0.16),
    channels: 3 as const,
    background: '#00ff00',
  };
  return sharp(painting)
    .composite([{ input: { create: wiped }, left: 0, top: Math.round(height! * 0.2) }])
    .png()
    .toBuffer();
}
