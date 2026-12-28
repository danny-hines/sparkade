// The racing2 switch: whether this server makes the V2 racer, and how. What the
// settings mean and how they are read: painted-settings.ts.
//
// | setting                | config.json path       | environment (wins)              | default             |
// | ---------------------- | ---------------------- | ------------------------------- | ------------------- |
// | generation on/off      | racing2.generation     | SPARKADE_RACING2_GENERATION     | off                 |
// | Racing makes one       | racing2.replaceRacing  | SPARKADE_RACING2_REPLACE_RACING | off                 |
// | kiosks get one (cloud) | none: environment only | SPARKADE_RACING2_KIOSKS         | off                 |
// | painter                | racing2.imageModel     | SPARKADE_RACING2_IMAGE_MODEL    | meta:muse-image-2.0 |
// | music                  | racing2.music          | SPARKADE_RACING2_MUSIC          | generated           |
// | open at race 1         | racing2.openEarly      | SPARKADE_RACING2_OPEN_EARLY     | off                 |
import { paintedSettings } from './painted-settings';

export const RACING2_ARCHETYPE = 'racing2' as const;

export const {
  generationEnabled: racing2GenerationEnabled,
  imageModel: racing2ImageModel,
  ready: racing2Ready,
  replaces: racing2ReplacesRacing,
  forKiosks: racing2ForKiosks,
  music: racing2Music,
  opensEarly: racing2OpensEarly,
  resolved: resolvedRacing2Settings,
  assertValid: assertRacing2Settings,
} = paintedSettings(RACING2_ARCHETYPE, 'replaceRacing', { canOpenEarly: true });

/** True for a job that asked for racing2: designed as a racing game, then
 * painted, and stored as racing2. */
export const makesRacing2 = (job: { requestedArchetype?: string }): boolean =>
  job.requestedArchetype === RACING2_ARCHETYPE;
