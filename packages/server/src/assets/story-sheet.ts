// The four story cards of a painted platformer painted as ONE tall picture and
// cut apart here: one picture instead of four, and the hero and the boss are
// each drawn once, by one hand. The boss's card belongs on it too: painted on
// its own beside a sheet of the other three, the boss was a man on his card and
// a machine on theirs.
import sharp from 'sharp';
import type { StoryArtRole } from './game-art';
import { UnusablePaintingError } from './shooter2-raster';

/** From the top of the sheet to the bottom. */
export const STORY_CARDS = [
  'intro',
  'boss',
  'victory',
  'defeat',
] as const satisfies readonly StoryArtRole[];

const PANEL = { width: 1596, height: 684 } as const;
/** Between two cards. */
const BAR = 24;
/** Four cards and three bars: about the most that Muse Image paints. */
export const STORY_SHEET = {
  width: PANEL.width,
  height: STORY_CARDS.length * PANEL.height + (STORY_CARDS.length - 1) * BAR,
} as const;

/** How far from its place a bar may come back. */
const STRAY = 110;
const THINNEST_BAR = 8;
/** A row of a bar is dark almost from edge to edge: a boot may stand on it. */
const DARK = 44;
const DARK_PART = 0.96;
/** What is left out beside a bar, whose edge is soft. */
const SOFT = 4;

interface Bar {
  from: number;
  to: number;
}

/** The bar below card `n`: the thickest run of dark rows near its place. */
function barBelow(n: number, darkRow: readonly boolean[]): Bar | null {
  const middle = (n + 1) * (PANEL.height + BAR) - BAR / 2;
  let best: Bar | null = null;
  let run: Bar | null = null;
  for (let y = middle - STRAY; y < middle + STRAY; y++) {
    if (!darkRow[y]) {
      run = null;
      continue;
    }
    run = run ? { from: run.from, to: y + 1 } : { from: y, to: y + 1 };
    if (!best || run.to - run.from > best.to - best.from) best = run;
  }
  return best && best.to - best.from >= THINNEST_BAR ? best : null;
}

/** The painted sheet cut into its cards (PNG, as large as they were painted).
 * Throws when the bars between them are not there. */
export async function cutStorySheet(painting: Buffer): Promise<Record<StoryArtRole, Buffer>> {
  const { width, height } = STORY_SHEET;
  const sheet = await sharp(painting)
    .resize(width, height, { fit: 'fill' })
    .removeAlpha()
    .toColourspace('srgb')
    .raw()
    .toBuffer();
  const darkRow = Array.from({ length: height }, (_, y) => {
    let dark = 0;
    for (let p = y * width * 3; p < (y + 1) * width * 3; p += 3)
      if (Math.max(sheet[p]!, sheet[p + 1]!, sheet[p + 2]!) < DARK) dark++;
    return dark >= width * DARK_PART;
  });
  const bars = STORY_CARDS.slice(1).map((_, n) => barBelow(n, darkRow));
  if (bars.some((bar) => !bar))
    throw new UnusablePaintingError('the scenes are not parted by dark bars');
  const cards = await Promise.all(
    STORY_CARDS.map(async (card, n) => {
      const top = n ? bars[n - 1]!.to + SOFT : 0;
      const bottom = bars[n] ? bars[n].from - SOFT : height;
      const cut = await sharp(sheet, { raw: { width, height, channels: 3 } })
        .extract({ left: 0, top, width, height: bottom - top })
        .png({ compressionLevel: 3 })
        .toBuffer();
      return [card, cut] as const;
    }),
  );
  return Object.fromEntries(cards) as Record<StoryArtRole, Buffer>;
}
