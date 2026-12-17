// sheet-repaint: the hero is first drawn once as a model sheet (front, side
// and back; one image call the caller makes with `characterSheetPrompt`), and
// the body, a plain mannequin used only as a pose template, is then redrawn
// frame by frame as that hero with the sheet as the reference in every board.
// The whole figure is kept, so the hero is drawn in one hand throughout, and
// the body's frames give the motion.
//
// Chosen on 2026-12-08 over head-edit (smooth but flat) and today's
// pose-painted platformer hero (rich but stiff) from side-by-side animations
// of the pirate case; see scripts/character-bible-lab.mts for the experiment.
import sharp from 'sharp';
import { runCharacterPipeline, type PipelineDefinition } from './engine';
import { SHEET_PANEL_THREE_VIEWS, SHEET_PANEL_WHOLE, sheetRepaintPrompt } from './prompts';
import type { CharacterPipeline, HeadReference } from './types';

/** Size the model sheet is asked for (3:2, as the boards are). */
export const CHARACTER_SHEET_SIZE = { width: 1536, height: 1024 } as const;
/** The reference panel, twice the size the engine shows it at (240 x 340). */
const PANEL = { width: 480, height: 680 } as const;
const GREEN = { r: 0, g: 255, b: 0 };

const definition: PipelineDefinition = {
  id: 'sheet-repaint',
  summary:
    "The hero is drawn once as a model sheet (front, side, back) from the player's photo or the key art; a plain mannequin body is then redrawn in every frame as that hero. Any outfit; needs a mannequin body in the library.",
  keeps: 'figure',
  colors: 48,
  labelPrefix: 'hero-repaint',
  fillBoards: true,
  prompt: (count, withReference, character, head, _headPixels, _likeness, animations, style) =>
    sheetRepaintPrompt(count, withReference, character, head, animations, style),
};

export const sheetRepaintPipeline: CharacterPipeline = {
  ...definition,
  needs: 'character-sheet',
  // Only a frame that cannot be used is worth another paid try: a redrawn
  // figure's outline never matches the mannequin's exactly, so the softer
  // checks fire on most tries and a retry does not clear them.
  run: (input, deps) => runCharacterPipeline(definition, { retryOn: 'failures', ...input }, deps),
};

/** The label of the model sheet's image call (counted with the hero's calls). */
export const CHARACTER_SHEET_LABEL = `${definition.labelPrefix}:character-sheet`;

/**
 * The reference the repaint boards carry, cut from a model sheet: the side
 * view large, with the front and back views stacked beside it. The figures
 * are found as the three widest runs of columns that are not background
 * green. When there are not exactly three (the model drew two views, or
 * joined them), the whole sheet is used instead and the prompt is told so
 * (`description`). Never throws on a readable image.
 */
export async function characterSheetReference(
  sheet: Buffer,
): Promise<{ reference: HeadReference; views: number }> {
  const { data, info } = await sharp(sheet)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const background = (p: number) => data[p + 1]! - Math.max(data[p]!, data[p + 2]!) > 60;
  const runs: { a: number; b: number }[] = [];
  for (let x = 0; x < width; x++) {
    let filled = 0;
    for (let y = 0; y < height; y++) if (!background((y * width + x) * 3)) filled++;
    if (filled <= 3) continue;
    const last = runs.at(-1);
    if (last && x - last.b < 12) last.b = x;
    else runs.push({ a: x, b: x });
  }
  const figures = runs.filter((run) => run.b - run.a > 40);
  const whole = async () => ({
    reference: {
      image: await sharp(sheet)
        .removeAlpha()
        .resize(PANEL.width, PANEL.height, { fit: 'contain', background: GREEN })
        .png()
        .toBuffer(),
      kind: 'picture' as const,
      description: SHEET_PANEL_WHOLE,
    },
    views: figures.length,
  });
  // A sheet that is one figure, or mostly not green, has no views to cut.
  if (figures.length !== 3) return whole();
  const crop = async (run: { a: number; b: number }) => {
    let top = height;
    let bottom = 0;
    for (let y = 0; y < height; y++)
      for (let x = run.a; x <= run.b; x++)
        if (!background((y * width + x) * 3)) {
          top = Math.min(top, y);
          bottom = Math.max(bottom, y);
        }
    return sharp(data, { raw: { width, height, channels: 3 } })
      .extract({ left: run.a, top, width: run.b - run.a + 1, height: bottom - top + 1 })
      .png()
      .toBuffer();
  };
  const [front, side, back] = await Promise.all(figures.map(crop));
  const fit = (png: Buffer, w: number, h: number) =>
    sharp(png)
      .resize(w, h, { fit: 'contain', background: GREEN, kernel: 'nearest' })
      .png()
      .toBuffer();
  const image = await sharp({
    create: { width: PANEL.width, height: PANEL.height, channels: 3, background: GREEN },
  })
    .composite([
      { input: await fit(side!, 300, PANEL.height), left: 0, top: 0 },
      { input: await fit(front!, 180, 336), left: 300, top: 0 },
      { input: await fit(back!, 180, 336), left: 300, top: 344 },
    ])
    .png()
    .toBuffer();
  return {
    reference: { image, kind: 'picture', description: SHEET_PANEL_THREE_VIEWS },
    views: 3,
  };
}
