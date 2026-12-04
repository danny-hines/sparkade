// full-edit: the body is only a pose template; the model redraws every frame
// as the described character with the reference's head. Any outfit, no
// recoloring.
import { runCharacterPipeline, type PipelineDefinition } from './engine';
import { fullEditPrompt } from './prompts';
import type { CharacterPipeline } from './types';

const definition: PipelineDefinition = {
  id: 'full-edit',
  summary:
    "Body used only as a pose template; the model redraws every frame as the described character with the player's head. Any outfit, no recoloring.",
  keeps: 'figure',
  colors: 48,
  labelPrefix: 'hero-figure',
  prompt: (count, withReference, character, head) =>
    fullEditPrompt(count, withReference, character, head),
};

export const fullEditPipeline: CharacterPipeline = {
  ...definition,
  run: (input, deps) => runCharacterPipeline(definition, input, deps),
};
