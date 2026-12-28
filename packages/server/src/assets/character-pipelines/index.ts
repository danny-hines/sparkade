// Character pipelines: turn a player-body-library body (a headless figure
// with a magenta ball for a head) and a head reference picture into a
// finished hero, chosen by id. Used by scripts/character-lab.mts and by game
// generation. A new pipeline is one more entry in PIPELINES.
//
//   const result = await characterPipeline('head-edit').run(input, { edit, segment });
//
// No network or file access here: the caller passes the body, the picture and
// the two paid calls, and stores what comes back. See types.ts.
import type { SegmentationMaskRecord } from '@meta-sam/parser';
import { decodeSamMask } from '../platformer-run-rig';
import { fullEditPipeline } from './full-edit';
import { headEditPipeline } from './head-edit';
import { sheetRepaintPipeline } from './sheet-repaint';
import type { CharacterPipeline, FaceMask } from './types';

export type * from './types';
export { BOARD_HEIGHT, BOARD_WIDTH, flattenHeroSheets, sheetFile } from './engine';
export { MOCK_SKIN, mockFaceSegment, mockHeadEdit, mockModelSheet } from './mock';
export { DEFAULT_HEAD_FINISH, NO_HEAD_FINISH } from './head-finish';
export {
  CHARACTER_SHEET_LABEL,
  CHARACTER_SHEET_SIZE,
  characterSheetReference,
} from './sheet-repaint';
export {
  HERO_STYLES,
  characterSheetPrompt,
  repaintOutfitWords,
  sheetRepaintReferenceWords,
  type HeroStyle,
} from './prompts';

const PIPELINES: readonly CharacterPipeline[] = [
  headEditPipeline,
  fullEditPipeline,
  sheetRepaintPipeline,
];

export const CHARACTER_PIPELINE_IDS: readonly string[] = PIPELINES.map((entry) => entry.id);
export const DEFAULT_CHARACTER_PIPELINE = 'head-edit';

export function characterPipelines(): readonly CharacterPipeline[] {
  return PIPELINES;
}

/** The pipeline with this id; throws for an unknown id. */
export function characterPipeline(id: string = DEFAULT_CHARACTER_PIPELINE): CharacterPipeline {
  const found = PIPELINES.find((entry) => entry.id === id);
  if (!found)
    throw new TypeError(
      `Unknown character pipeline "${id}" (known: ${CHARACTER_PIPELINE_IDS.join(', ')})`,
    );
  return found;
}

/** Face masks from Meta SAM's records, for a `segment` function built on it. */
export function faceMasksFromSam(records: readonly SegmentationMaskRecord[]): FaceMask[] {
  return records.map(decodeSamMask);
}
