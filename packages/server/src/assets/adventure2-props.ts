// The things that stand about in an adventure2 game: with two worlds, the pool
// that crosses over, the stone that is pushed, what the hero crosses with, what
// the gates want and the shields of foes; with the hook, the hatch that leads
// back, the crate, the hook itself, the same two, and the posts and rings it
// takes hold of.
// They are painted in one row on green and cut apart at the empty gaps between
// them, which a painter does not space evenly.
import sharp from 'sharp';
import {
  ADVENTURE2_PROPS,
  type Adventure2ArtManifest,
  type Adventure2Idea,
  type Adventure2Prop,
} from '@sparkade/shared';
import { UnusablePaintingError, cutFromGreen, packAtlas, type Raster } from './shooter2-raster';

export const propsOf = (idea: Adventure2Idea): readonly Adventure2Prop[] =>
  idea === 'hook' ? ADVENTURE2_PROPS : ADVENTURE2_PROPS.slice(0, 5);

export const PROPS_SHEET = { width: 2048, height: 640 } as const;
/** The longer side of each as it is stored: the game draws them 26 to 48
 * pixels large. */
const STORED = 128;

export interface CutProps {
  webp: Buffer;
  props: Adventure2ArtManifest['props'];
}

/** Where each thing on the sheet starts and ends. */
function spans({ data, w, h }: Raster): [from: number, to: number][] {
  const found: [number, number][] = [];
  let from = -1;
  for (let x = 0; x <= w; x++) {
    let solid = 0;
    for (let y = 0; x < w && y < h; y++) if (data[(y * w + x) * 4 + 3]! > 60) solid++;
    if (solid > 2 && from < 0) from = x;
    if (solid > 2 || from < 0) continue;
    if (x - from > w * 0.03) found.push([from, x]);
    from = -1;
  }
  return found;
}

export async function cutProps(painting: Buffer, idea: Adventure2Idea): Promise<CutProps> {
  const names = propsOf(idea);
  const sheet = await cutFromGreen(
    await sharp(painting)
      .resize(PROPS_SHEET.width, PROPS_SHEET.height, { fit: 'fill' })
      .png()
      .toBuffer(),
  );
  const found = spans(sheet);
  if (found.length !== names.length)
    throw new UnusablePaintingError(
      `there are ${found.length} things on it instead of ${names.length}`,
    );
  const things: Partial<Record<Adventure2Prop, Raster>> = {};
  for (const [n, name] of names.entries()) {
    const [left, right] = found[n]!;
    const part = await sharp(sheet.data, { raw: { width: sheet.w, height: sheet.h, channels: 4 } })
      .extract({ left, top: 0, width: right - left, height: sheet.h })
      .png()
      .toBuffer();
    const { data, info } = await sharp(
      await sharp(part).trim({ background: '#00000000', threshold: 10 }).png().toBuffer(),
    )
      .resize(STORED, STORED, { fit: 'inside' })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    // A stone or a pool that came out as a sliver cannot be told for one.
    if (Math.min(info.width, info.height) < STORED * 0.2)
      throw new UnusablePaintingError(`the ${name} is only a sliver`);
    things[name] = { data, w: info.width, h: info.height };
  }
  const { webp, frames } = await packAtlas(things, 560);
  return { webp, props: frames };
}

/** All of them drawn plainly on green. */
export function propsStandIn(idea: Adventure2Idea): Promise<Buffer> {
  const pool =
    '<ellipse cx="0" cy="10" rx="140" ry="96" fill="#cfc6b2"/><ellipse cx="0" cy="4" rx="103" ry="66" fill="#7ad0ff"/>';
  const block =
    '<path d="M-130-150h260v200h-260z" fill="#b9b2a4"/><path d="M-130 50h260v110h-260z" fill="#8d8678"/>';
  const shard = '<path d="M0-170l100 150L0 170l-100-150z" fill="#f2d060"/>';
  const shield =
    '<path d="M-110-150q110-40 220 0v150q-20 130-110 170q-90-40-110-170z" fill="#aeb9cc"/><circle cx="0" cy="0" r="44" fill="#f2c040"/>';
  const drawn =
    idea === 'hook'
      ? [
          pool.replace('#7ad0ff', '#ffd98a'),
          block.replace('#b9b2a4', '#a8784a').replace('#8d8678', '#7c5530'),
          '<path d="M-16-60h32v190h-32z" fill="#aab4c4"/><path d="M0-60q-110-10-100 80q30-50 100-40q70-10 100 40q10-90-100-80z" fill="#d5dce8"/><circle cx="0" cy="150" r="26" fill="#aab4c4"/>',
          shard,
          shield,
          '<path d="M-52-90h104v250h-104z" fill="#7c5530"/><circle cx="0" cy="-110" r="70" fill="#f2c040"/>',
          '<path d="M-60-150h120v90h-120z" fill="#8d8678"/><circle cx="0" cy="30" r="90" fill="none" stroke-width="54"/><circle cx="0" cy="30" r="90" fill="none" stroke="#f2c040" stroke-width="34"/>',
        ]
      : [
          pool,
          block,
          '<ellipse cx="0" cy="-70" rx="100" ry="120" fill="#9fe0ff"/><path d="M-25 50h50v150h-50z" fill="#e0b045"/>',
          shard,
          shield,
        ];
  const wide = PROPS_SHEET.width / drawn.length;
  const things = drawn.map(
    (thing, n) => `<g transform="translate(${((n + 0.5) * wide).toFixed(1)} 320)">${thing}</g>`,
  );
  return sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${PROPS_SHEET.width}" height="${PROPS_SHEET.height}"><rect width="100%" height="100%" fill="#00ff00"/><g stroke="#241820" stroke-width="10" stroke-linejoin="round">${things.join('')}</g></svg>`,
    ),
  )
    .removeAlpha()
    .png()
    .toBuffer();
}
