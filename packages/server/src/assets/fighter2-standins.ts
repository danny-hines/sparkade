// Plain drawn stand-ins for a V2 fighter's paintings: what the mock provider
// answers, so that a whole game can be made and played without a painter, and
// the arena of a game whose painter could not make one.
import sharp from 'sharp';
import type { Fighter2Place, Fighter2Slot } from '@sparkade/shared';
import { mannequinFigure } from './fighter2-boards';
import { ARENA_ASK, MODEL_SHEET_SIZE } from './fighter2-frames';

const SUITS: Record<Fighter2Slot, readonly [number, number, number]> = {
  player: [60, 190, 200],
  opponent1: [250, 150, 60],
  opponent2: [150, 110, 80],
  opponent3: [210, 60, 70],
  boss: [150, 80, 210],
};
const SKIN = [226, 178, 140] as const;

/** The mannequins of a picture dressed in one colour, with a face-coloured head. */
async function dressed(picture: Buffer, slot: Fighter2Slot): Promise<Buffer> {
  const { data, info } = await sharp(picture)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const suit = SUITS[slot];
  for (let p = 0; p < data.length; p += 3) {
    const [r, g, b] = [data[p]!, data[p + 1]!, data[p + 2]!];
    if (g - Math.max(r, b) > 60) continue;
    const head = Math.min(r, b) - g > 30;
    const light = head ? Math.max(r, b) / 255 : Math.min(1.15, 0.45 + (r + g + b) / 700);
    const [cr, cg, cb] = head ? SKIN : suit;
    data[p] = Math.min(255, cr * light);
    data[p + 1] = Math.min(255, cg * light);
    data[p + 2] = Math.min(255, cb * light);
  }
  return sharp(data, { raw: { width: info.width, height: info.height, channels: 3 } })
    .png()
    .toBuffer();
}

export const boardStandIn = (slot: Fighter2Slot, board: Buffer): Promise<Buffer> =>
  dressed(board, slot);

/** Three of the mannequin standing straight, as a model sheet has them. */
export async function sheetStandIn(slot: Fighter2Slot): Promise<Buffer> {
  const { width, height } = MODEL_SHEET_SIZE;
  const figure = await sharp(await mannequinFigure('lean', 'win.bow', 'win1'))
    .resize({ height: 800 })
    .png()
    .toBuffer({ resolveWithObject: true });
  const layers = [1, 3, 5].map((n) => ({
    input: figure.data,
    left: Math.round((width * n) / 6 - figure.info.width / 2),
    top: 110,
  }));
  const plain = await sharp({
    create: { width, height, channels: 3, background: '#00ff00' },
  })
    .composite(layers)
    .png()
    .toBuffer();
  return dressed(plain, slot);
}

const SKIES: Record<Fighter2Place, readonly [string, string, string]> = {
  level1: ['#e8a565', '#8a5a68', '#6d4a4a'],
  level2: ['#5f7fae', '#3d4a6e', '#4a4f5e'],
  level3: ['#9fb8b0', '#5f7a78', '#59605a'],
  boss: ['#a8423e', '#4a2540', '#3e2f3c'],
};

export async function arenaStandIn(place: Fighter2Place): Promise<Buffer> {
  const { width, height } = ARENA_ASK;
  const [sky, far, floor] = SKIES[place];
  const back = Math.round(height * 0.81);
  const blocks = Array.from({ length: 16 }, (_, n) => {
    const tall = 150 + ((n * 97 + place.length * 53) % 260);
    return `<rect x="${n * 165}" y="${back - tall}" width="${130 + ((n * 41) % 60)}" height="${tall}" fill="${far}" opacity="${0.55 + ((n * 13) % 40) / 100}"/>`;
  }).join('');
  return sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${far}"/><stop offset="1" stop-color="${sky}"/></linearGradient></defs><rect width="${width}" height="${back}" fill="url(#s)"/>${blocks}<rect y="${back}" width="${width}" height="${height - back}" fill="${floor}"/><rect y="${back}" width="${width}" height="6" fill="#00000055"/></svg>`,
    ),
  )
    .png()
    .toBuffer();
}

export const sceneStandIn = ({ width, height }: { width: number; height: number }) =>
  sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><defs><linearGradient id="s" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3a2a55"/><stop offset="1" stop-color="#d8804a"/></linearGradient></defs><rect width="${width}" height="${height}" fill="url(#s)"/><circle cx="${width * 0.66}" cy="${height * 0.45}" r="${height * 0.12}" fill="#e2b28c"/><rect x="${width * 0.58}" y="${height * 0.56}" width="${width * 0.16}" height="${height * 0.44}" rx="40" fill="#3cbec8"/></svg>`,
    ),
  )
    .png()
    .toBuffer();
