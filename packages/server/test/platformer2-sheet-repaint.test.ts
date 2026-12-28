// The sheet-repaint hero (the platformer2 default): one image call draws the
// hero's model sheet, then the library's plain mannequin is redrawn as that
// hero. Everything here runs on the mock painter; no paid calls.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, describe, expect, it } from 'vitest';
import {
  CHARACTER_SHEET_LABEL,
  characterPipeline,
  characterSheetPrompt,
  characterSheetReference,
  repaintOutfitWords,
  sheetRepaintReferenceWords,
  type ImageEditRequest,
} from '../src/assets/character-pipelines/index';
import { NECK_UP } from '../src/assets/character-pipelines/prompts';
import { bustFrom } from '../src/assets/sheet-avatar';
import {
  PLATFORMER2_HERO_PROMPT_VERSIONS,
  PLATFORMER2_SHEET_IMAGE_BUDGET,
  choosePlatformer2Body,
  heroBrief,
  makePlatformer2Hero,
  mockHeroCalls,
} from '../src/pipeline/platformer2-hero';
import {
  COURIER,
  writeSyntheticLibrary,
  type SyntheticBody,
} from './helpers/synthetic-body-library';

const dirs: string[] = [];
const tempDir = (prefix: string) => {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const MANNEQUIN: SyntheticBody = {
  id: 'mannequin-01',
  name: 'Mannequin',
  keywords: ['mannequin'],
  outfit: '',
};
const GREEN = { r: 0, g: 255, b: 0 };
const CONCEPT = 'You wear a crimson captain coat with your cutlass at the hip';
const kit = { heroConcept: CONCEPT, playStyle: 'acrobat' as const };
const options = (library: string) => ({
  library,
  pipelineId: 'sheet-repaint',
  model: 'mock',
  seed: 's',
  mock: false,
});
const photo = () =>
  sharp({ create: { width: 64, height: 64, channels: 3, background: '#8090a0' } })
    .png()
    .toBuffer();
/** A model sheet with `count` plain figures on green. */
const sheetWith = (count: number) =>
  sharp({ create: { width: 900, height: 600, channels: 3, background: GREEN } })
    .composite(
      Array.from({ length: count }, (_, i) => ({
        input: { create: { width: 120, height: 400, channels: 3 as const, background: '#7a2f3a' } },
        left: 100 + i * 280,
        top: 100,
      })),
    )
    .png()
    .toBuffer();
/** Board 1 of the synthetic mannequin holds three frames (jump, jump, idle),
 * repeated to fill its eight cells: the first frame stands in these. */
const FIRST_FRAME_CELLS = [0, 3, 6];
/** The mock painter, with the cells `cells` wiped to background on the tries
 * `wipe` names: by default every copy of the board's first frame, which then
 * comes back with no figure at all. */
function calls(
  wipe: (request: ImageEditRequest) => boolean = () => false,
  cells: readonly number[] = FIRST_FRAME_CELLS,
) {
  const mock = mockHeroCalls(null);
  const sent: ImageEditRequest[] = [];
  return {
    sent,
    segment: mock.segment,
    edit: async (request: ImageEditRequest) => {
      sent.push(request);
      if (request.label === CHARACTER_SHEET_LABEL) return sheetWith(3);
      const png = await mock.edit(request);
      if (!wipe(request)) return png;
      const { data } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      const background = {
        r: data[data.length - 3]!,
        g: data[data.length - 2]!,
        b: data[data.length - 1]!,
      };
      // Board layout (engine.ts): a 256 px panel, then four cells of 320 x 512 a row.
      return sharp(png)
        .composite(
          cells.map((cell) => ({
            input: { create: { width: 320, height: 512, channels: 3 as const, background } },
            left: 256 + (cell % 4) * 320,
            top: Math.floor(cell / 4) * 512,
          })),
        )
        .png()
        .toBuffer();
    },
  };
}

describe('sheet-repaint prompts and reference', () => {
  it('is a registered pipeline that keeps the whole figure and needs a model sheet', () => {
    const pipeline = characterPipeline('sheet-repaint');
    expect(pipeline).toMatchObject({ keeps: 'figure', needs: 'character-sheet' });
    expect(CHARACTER_SHEET_LABEL.startsWith(`${pipeline.labelPrefix}:`)).toBe(true);
  });

  it('words the outfit for the sheet, bare-headed and empty-handed', () => {
    const outfit = repaintOutfitWords(CONCEPT);
    expect(outfit).toContain('They wear a crimson captain coat with their cutlass at the hip.');
    expect(outfit).toContain('Bare-headed');
    expect(outfit).toContain('nothing is held');
    const fromPhoto = characterSheetPrompt({ source: 'photo', outfit });
    expect(fromPhoto).toContain('CHARACTER MODEL SHEET');
    expect(fromPhoto).toContain('the person in the attached photo');
    expect(fromPhoto).toContain(outfit);
    expect(characterSheetPrompt({ source: 'picture', outfit })).toContain('key art');
  });

  it('takes the head from the photo alone: short hair stays short and the concept’s hair is dropped', () => {
    const fromPhoto = characterSheetPrompt({ source: 'photo', outfit: 'They wear a coat.' });
    expect(fromPhoto).toContain('Short hair stays just as short');
    expect(fromPhoto).toContain('A beard, moustache or stubble in the photo stays');
    const concept =
      'A moss-green apron over a mustard sweater, brown work trousers, and a straw sun hat worn over tied-back hair.';
    const outfit = repaintOutfitWords(concept, { headFromPhoto: true });
    expect(outfit).toContain('A moss-green apron over a mustard sweater, brown work trousers.');
    expect(outfit).not.toMatch(/tied-back|sun hat/);
    // Hair or none, what the design puts on the head goes; a boot's toe cap and
    // a coat's hood are no headwear.
    const capped = repaintOutfitWords(
      'A hooded red coat, a brass diving helmet, black boots with a steel toe cap, and a wool cap',
      { headFromPhoto: true },
    );
    expect(capped).toContain('A hooded red coat, black boots with a steel toe cap.');
    // A hero drawn from the key art keeps what the design says of the head.
    expect(repaintOutfitWords(concept)).toContain('tied-back hair');
    // A concept that is all head words is left alone rather than emptied.
    expect(repaintOutfitWords('Long silver hair', { headFromPhoto: true })).toContain(
      'Long silver hair',
    );
  });

  it('leaves a player what they wear on their head, and guesses at nothing under it', () => {
    const own = repaintOutfitWords(CONCEPT, { headFromPhoto: true });
    const sheet = characterSheetPrompt({ source: 'photo', outfit: own });
    expect(sheet).toContain(NECK_UP);
    expect(sheet).toMatch(/headwear they are shown in stays on/);
    // What took a bald player's cap off and invented a head of hair (2026-12-27).
    expect(sheet).not.toMatch(/bare-headed|no hat/i);
    expect(sheetRepaintReferenceWords(true)).toMatch(/headwear in the photo stays on/);
    // Someone who was made up still has nothing on their head.
    const madeUp = characterSheetPrompt({
      source: 'picture',
      outfit: repaintOutfitWords(CONCEPT),
    });
    expect(madeUp).toContain('Bare-headed: no hat');
    expect(madeUp).not.toContain(NECK_UP);
  });

  it('tells each board what its frames show', async () => {
    const head = { image: await photo(), kind: 'picture' as const };
    const prompt = characterPipeline('sheet-repaint').prompt(
      8,
      true,
      'They wear a coat.',
      head,
      undefined,
      undefined,
      ['run-shoot'],
    );
    expect(prompt).toContain('CHARACTER MODEL SHEET');
    expect(prompt).toContain('running with the near arm stretched straight forward');
    expect(prompt).toContain('never from the model sheet');
  });

  it('cuts three views from the sheet, or keeps the whole sheet', async () => {
    const three = await characterSheetReference(await sheetWith(3));
    expect(three.views).toBe(3);
    expect(three.reference.description).toContain('SIDE facing right');
    expect(await sharp(three.reference.image).metadata()).toMatchObject({
      width: 480,
      height: 680,
    });
    const two = await characterSheetReference(await sheetWith(2));
    expect(two.views).toBe(2);
    expect(two.reference.description).toContain('more than one side');
  });
});

describe('the sheet-repaint hero', () => {
  it('takes the plain mannequin as the pose template, with no text call', async () => {
    const lib = await writeSyntheticLibrary(tempDir('sparkade-p2sr-'), [COURIER, MANNEQUIN]);
    let asked = 0;
    const pick = await choosePlatformer2Body(
      heroBrief('A rooftop courier delivers a letter', CONCEPT, kit),
      options(lib),
      { ask: async () => (asked++, '{}') },
    );
    expect(pick.entry?.id).toBe('mannequin-01');
    expect(pick.choice.method).toBe('pose-template');
    expect(pick.artDescription).toBeNull();
    expect(pick.ask.asked).toBe(false);
    expect(asked).toBe(0);
  });

  it('falls back to the built-in mannequin when the library has no mannequin', async () => {
    const lib = await writeSyntheticLibrary(tempDir('sparkade-p2sr-'), [COURIER]);
    const pick = await choosePlatformer2Body(heroBrief('A courier', CONCEPT, kit), options(lib));
    expect(pick.entry).toBeNull();
    expect(pick.builtinReason).toMatch(/needs a plain mannequin body/);
  });

  it('draws the sheet first, then repaints every board with it', async () => {
    const lib = await writeSyntheticLibrary(tempDir('sparkade-p2sr-'), [COURIER, MANNEQUIN]);
    const pick = await choosePlatformer2Body(heroBrief('A courier', CONCEPT, kit), options(lib));
    const deps = calls();
    let sheet: Buffer | null = null;
    let early: { bust: Buffer | null; sent: number } | null = null;
    const hero = await makePlatformer2Hero(
      pick,
      { image: await photo(), kind: 'photo' },
      kit,
      options(lib),
      {
        ...deps,
        onSheet: (png) => (sheet = png),
        onBust: (bust) => (early = { bust, sent: deps.sent.length }),
      },
    );
    expect(hero.record).toMatchObject({
      pipeline: 'sheet-repaint',
      outcome: 'generated',
      headReference: 'photo',
      characterSheet: { views: 3 },
      body: { id: 'mannequin-01', method: 'pose-template' },
    });
    expect(hero.promptVersion).toBe(PLATFORMER2_HERO_PROMPT_VERSIONS.repainted);
    expect(sheet).not.toBeNull();
    // The player's head and shoulders come with it, before any board is asked for.
    expect(early).toEqual({ bust: hero.bust, sent: 1 });
    expect(hero.bust!.equals(await bustFrom(sheet!))).toBe(true);
    expect(deps.sent[0]!.label).toBe(CHARACTER_SHEET_LABEL);
    expect(deps.sent[0]!.prompt).toContain('They wear a crimson captain coat');
    const boards = deps.sent.slice(1);
    expect(boards.length).toBeGreaterThanOrEqual(2);
    for (const board of boards) {
      expect(board.prompt).toContain('CHARACTER MODEL SHEET');
      expect(board.prompt).toContain('They wear a crimson captain coat');
    }
    // No frame failed, so nothing was tried again.
    expect(hero.record.retries).toMatchObject({ wanted: 0, made: 0 });
    expect(hero.sheets.get(1)).toBeInstanceOf(Buffer);
  });

  /** The mock painter with the figure's body (all but its head) in one colour. */
  const dressedIn =
    (deps: ReturnType<typeof calls>, colour: [number, number, number]) =>
    async (request: ImageEditRequest) => {
      const png = await deps.edit(request);
      if (request.label === CHARACTER_SHEET_LABEL) return png;
      const { data, info } = await sharp(png)
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      for (let p = 0; p < data.length; p += 3) {
        const screen = data[p + 1]! - Math.max(data[p]!, data[p + 2]!) > 40;
        const skin = Math.abs(data[p]! - 224) <= 2 && Math.abs(data[p + 1]! - 172) <= 2;
        if (!screen && !skin) data.set(colour, p);
      }
      return sharp(data, { raw: { width: info.width, height: info.height, channels: 3 } })
        .png()
        .toBuffer();
    };

  it('does not take pink clothes beside the head for the mannequin’s magenta', async () => {
    const lib = await writeSyntheticLibrary(tempDir('sparkade-p2sr-'), [COURIER, MANNEQUIN]);
    const pick = await choosePlatformer2Body(heroBrief('A courier', CONCEPT, kit), options(lib));
    const deps = calls();
    const hero = await makePlatformer2Hero(
      pick,
      { image: await photo(), kind: 'photo' },
      kit,
      options(lib),
      { ...deps, edit: dressedIn(deps, [235, 110, 175]) },
    );
    expect(hero.record.outcome).toBe('generated');
    expect(hero.record.reasons.join(' ')).not.toContain('magenta left');
    expect(hero.record.retries).toMatchObject({ wanted: 0, made: 0 });
  });

  it('keeps mint-green clothes, which are not the green screen', async () => {
    const lib = await writeSyntheticLibrary(tempDir('sparkade-p2sr-'), [COURIER, MANNEQUIN]);
    const pick = await choosePlatformer2Body(heroBrief('A courier', CONCEPT, kit), options(lib));
    const deps = calls();
    const mint: [number, number, number] = [161, 229, 182];
    const hero = await makePlatformer2Hero(
      pick,
      { image: await photo(), kind: 'photo' },
      kit,
      options(lib),
      { ...deps, edit: dressedIn(deps, mint) },
    );
    expect(hero.record.outcome).toBe('generated');
    expect(hero.record.retries).toMatchObject({ wanted: 0, made: 0 });
    // The clothes are on the finished sheet.
    const { data } = await sharp(hero.sheets.get(1)!)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    let kept = 0;
    for (let p = 0; p < data.length; p += 4)
      if (data[p + 3] && data[p] === mint[0] && data[p + 1] === mint[1] && data[p + 2] === mint[2])
        kept++;
    expect(kept).toBeGreaterThan(1000);
  });

  it('tries a board again only for a frame that cannot be used, within the image cap', async () => {
    const lib = await writeSyntheticLibrary(tempDir('sparkade-p2sr-'), [COURIER, MANNEQUIN]);
    const pick = await choosePlatformer2Body(heroBrief('A courier', CONCEPT, kit), options(lib));
    // The second board's first try loses its first frame.
    const deps = calls((request) => request.board === 1 && request.attempt === 0);
    const hero = await makePlatformer2Hero(
      pick,
      { image: await photo(), kind: 'photo' },
      kit,
      options(lib),
      deps,
    );
    expect(hero.record.outcome).toBe('generated');
    expect(hero.record.retries).toMatchObject({ wanted: 1, made: 1, skippedForBudget: 0 });
    expect(hero.record.boards[1]).toMatchObject({ tries: 2, chosen: 1 });
    expect(hero.record.borrowedHeads).toEqual([]);
    expect(deps.sent.length).toBeLessThanOrEqual(PLATFORMER2_SHEET_IMAGE_BUDGET);
  });

  it('fills a board’s empty cells with repeats, and a frame lost in one cell is kept from another', async () => {
    const lib = await writeSyntheticLibrary(tempDir('sparkade-p2sr-'), [COURIER, MANNEQUIN]);
    const pick = await choosePlatformer2Body(heroBrief('A courier', CONCEPT, kit), options(lib));
    // Only the first cell of the second board is lost; the frame stands in two more.
    const deps = calls((request) => request.board === 1, [0]);
    const hero = await makePlatformer2Hero(
      pick,
      { image: await photo(), kind: 'photo' },
      kit,
      options(lib),
      deps,
    );
    expect(hero.record.outcome).toBe('generated');
    for (const board of deps.sent.slice(1)) expect(board.prompt).toContain('shows 8 frames');
    expect(hero.record.boards[1]).toMatchObject({ tries: 1, chosen: 0 });
    expect(hero.record.retries).toMatchObject({ wanted: 0, made: 0 });
    expect(hero.record.borrowedHeads).toEqual([]);
  });

  it('a frame still missing shows its neighbour’s figure and the hero is kept', async () => {
    const lib = await writeSyntheticLibrary(tempDir('sparkade-p2sr-'), [COURIER, MANNEQUIN]);
    const pick = await choosePlatformer2Body(heroBrief('A courier', CONCEPT, kit), options(lib));
    const deps = calls((request) => request.board === 1);
    const hero = await makePlatformer2Hero(
      pick,
      { image: await photo(), kind: 'photo' },
      kit,
      { ...options(lib), tries: 1 },
      deps,
    );
    expect(hero.record.outcome).toBe('generated');
    expect(hero.record.borrowedHeads).toHaveLength(1);
    const [borrowed] = hero.record.borrowedHeads;
    expect(borrowed!.fromAnimation).toBe(borrowed!.animation);
    expect(borrowed!.why).toBe('no head drawn');
  });

  it('never spends more image calls than the cap', async () => {
    const lib = await writeSyntheticLibrary(tempDir('sparkade-p2sr-'), [COURIER, MANNEQUIN]);
    const pick = await choosePlatformer2Body(heroBrief('A courier', CONCEPT, kit), options(lib));
    // Every try of every board after the first loses a frame.
    const deps = calls((request) => request.board >= 1);
    const hero = await makePlatformer2Hero(
      pick,
      { image: await photo(), kind: 'photo' },
      kit,
      { ...options(lib), callBudget: 5 },
      deps,
    );
    // Sheet, two first tries and their two segmentations: nothing left to retry with.
    expect(deps.sent).toHaveLength(3);
    expect(hero.record.retries.made).toBe(0);
    expect(hero.record.retries.skippedForBudget).toBeGreaterThan(0);
  });
});
