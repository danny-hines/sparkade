// head-edit: the library body is kept as it is (recolored at runtime); the
// model draws only the head, which is cut out and layered over the body.
import { runCharacterPipeline, type PipelineDefinition } from './engine';
import { headEditPrompt } from './prompts';
import type { CharacterPipeline } from './types';

const definition: PipelineDefinition = {
  id: 'head-edit',
  summary:
    'Library body kept as it is (recolored at runtime); the model draws only the head, which is cut out and layered over the body.',
  keeps: 'head',
  colors: 32,
  labelPrefix: 'hero-head',
  prompt: (count, withReference, _character, head, headPixels, likeness) =>
    headEditPrompt(count, withReference, head, headPixels, likeness),
};

export const headEditPipeline: CharacterPipeline = {
  ...definition,
  run: (input, deps) => runCharacterPipeline(definition, input, deps),
};
