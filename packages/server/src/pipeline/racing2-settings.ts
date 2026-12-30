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
//
// `racing2.planes`, `racing2.tailored` and `racing2.creatures` are no switches: a
// cloud host writes them into a job's own config when the kiosk that sent it is
// from before planes, before cities, sheets and liquids of a game's own, or
// before rides on animals (apps/site/lib/hosted-shooters.ts).
import type { SparkadeConfig } from '@sparkade/shared';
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

/** Whether a game made with this config may have planes in it. */
export const racing2Planes = (config: Pick<SparkadeConfig, 'racing2'>): boolean =>
  config.racing2?.planes ?? true;
/** Whether it may have a city, a sheet of things and a liquid of its own. */
export const racing2Tailored = (config: Pick<SparkadeConfig, 'racing2'>): boolean =>
  config.racing2?.tailored ?? true;
/** Whether it may be raced on the backs of animals. */
export const racing2Creatures = (config: Pick<SparkadeConfig, 'racing2'>): boolean =>
  config.racing2?.creatures ?? true;
