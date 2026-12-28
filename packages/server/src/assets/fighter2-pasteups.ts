// The rough pictures a V2 fighter's cover and story cards are painted over: the
// figures the game is played with, cut from their boards and stood in place.
// Painted from words and a model sheet alone, each of these pictures came out in
// a style of its own, and a hero painted small in one with the big head of a
// child. What is pasted here, the painter only has to finish.
import sharp, { type OverlayOptions } from 'sharp';
import type { StoryArtRole } from './game-art';
import type { PaintedFrame } from './fighter2-frames';

export const SCENE_SIZES = {
  cover: { width: 1792, height: 1024 },
  card: { width: 1792, height: 768 },
} as const;

/** One figure of a fighter, cut out (`PaintedFrame`). */
export type Pose = Pick<PaintedFrame, 'picture' | 'w' | 'h'>;

/** Frames that show a stance, best first: one with a fault is passed over for
 * the next. No raised arms, which would reach where the words go. */
export const POSES = {
  /** On guard. */
  guard: ['idle0', 'idle1', 'idle2', 'idle3', 'win0'],
  /** Up from the guard, as at the start of a winner's pose. */
  upright: ['win0', 'win1', 'idle0', 'idle1', 'idle2'],
  /** Standing still. */
  still: ['win1', 'win0', 'win2', 'idle0', 'idle1'],
} as const;
export type Stand = keyof typeof POSES;

interface Place {
  /** Which of their frames. */
  stand: Stand;
  /** Where the middle of the figure is. */
  x: number;
  /** How tall it is, and the widest it may get: a long low stance is as wide as
   * it is tall. */
  tall: number;
  widest: number;
  /** Where the top of it is; never above that, when `feet` says where it stands. */
  top: number;
  feet?: number;
}
interface Layout {
  hero: Place;
  champion: Place;
  /** The boss's arena is behind them; else a plain ground, for a place that
   * only the scene's words know. */
  arena: boolean;
}

/** Over the cards go the words: across the upper two fifths, and down the left
 * quarter. So heads begin below them, and the figures run off the lower edge at
 * the knees, for a whole one would have a head of fifty pixels. */
const UNDER_WORDS = Math.round(SCENE_SIZES.card.height * 0.42);
/** The hero's own moment. Few such scenes have the champion in them. */
const own = (stand: Stand): Layout => ({
  hero: { stand, x: 1060, tall: 650, widest: 620, top: UNDER_WORDS },
  champion: { stand: 'still', x: 1520, tall: 600, widest: 420, top: UNDER_WORDS + 40 },
  arena: false,
});
export const LAYOUTS: Record<StoryArtRole | 'cover', Layout> = {
  // Both heads are in the middle three fifths of the height: a banner keeps those.
  cover: {
    hero: { stand: 'guard', x: 640, tall: 1200, widest: 960, top: 205 },
    champion: { stand: 'upright', x: 1440, tall: 770, widest: 640, top: 205, feet: 975 },
    arena: true,
  },
  intro: own('upright'),
  boss: {
    hero: { stand: 'guard', x: 700, tall: 580, widest: 560, top: UNDER_WORDS },
    champion: { stand: 'guard', x: 1370, tall: 680, widest: 680, top: UNDER_WORDS - 20 },
    arena: true,
  },
  victory: own('still'),
  defeat: own('still'),
};

/** A figure at its place, without what falls outside the picture. */
async function placed(
  { picture, w, h }: Pose,
  { x, tall, widest, top: highest, feet = 0 }: Place,
  size: { width: number; height: number },
  flip: boolean,
): Promise<OverlayOptions> {
  const by = Math.min(tall / h, widest / w);
  const [width, height] = [Math.round(w * by), Math.round(h * by)];
  const top = Math.max(highest, feet - height);
  const from = Math.round(x - width / 2);
  const left = Math.max(0, from);
  const drawn = sharp(picture)
    .resize(width, height, { fit: 'fill', kernel: 'lanczos3' })
    .ensureAlpha();
  // Turned round first: sharp would cut before it flips.
  const whole = await (flip ? drawn.flop() : drawn).raw().toBuffer();
  const raw = { channels: 4 as const };
  const { data, info } = await sharp(whole, { raw: { width, height, ...raw } })
    .extract({
      left: left - from,
      top: 0,
      width: Math.min(size.width, from + width) - left,
      height: Math.min(size.height - top, height),
    })
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { input: data, raw: { width: info.width, height: info.height, ...raw }, left, top };
}

/** Somewhere, for a scene whose place only its words tell. */
const plainGround = ({ width, height }: { width: number; height: number }) =>
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><defs><linearGradient id="g" x2="1"><stop offset="0" stop-color="#1c2029"/><stop offset="1" stop-color="#3a4152"/></linearGradient></defs><rect width="${width}" height="${height}" fill="url(#g)"/><rect y="${Math.round(height * 0.84)}" width="${width}" height="${height}" fill="#2a2e3a"/></svg>`,
  );

/** The picture to paint over (PNG). `arena`: the last one, as the game has it. */
export async function pasteUp(
  what: StoryArtRole | 'cover',
  { hero, champion, arena }: { hero: Pose; champion?: Pose; arena?: Buffer },
): Promise<Buffer> {
  const layout = LAYOUTS[what];
  const size = SCENE_SIZES[what === 'cover' ? 'cover' : 'card'];
  const figures = await Promise.all([
    // The champion stands behind the hero, looking the other way.
    ...(champion ? [placed(champion, layout.champion, size, true)] : []),
    placed(hero, layout.hero, size, false),
  ]);
  return sharp(arena ?? plainGround(size))
    .resize(size.width, size.height, { fit: 'cover' })
    .composite(figures)
    .removeAlpha()
    .png({ compressionLevel: 3 })
    .toBuffer();
}

const LINE_UP = { height: 900, gap: 40, ground: '#7d8894' } as const;

/** The figures beside one another on plain grey, large: how the game draws. */
export async function lineUp(poses: readonly Pose[]): Promise<Buffer> {
  const { height, gap, ground } = LINE_UP;
  const layers: OverlayOptions[] = [];
  let left = gap;
  for (const { picture } of poses) {
    const { data, info } = await sharp(picture)
      .resize({ height, kernel: 'lanczos3' })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const { width } = info;
    layers.push({ input: data, raw: { width, height, channels: 4 }, left, top: gap });
    left += width + gap;
  }
  return sharp({
    create: { width: left, height: height + gap * 2, channels: 3, background: ground },
  })
    .composite(layers)
    .png()
    .toBuffer();
}
