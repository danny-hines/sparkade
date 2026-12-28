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
import type { SparkadeConfig } from '@sparkade/shared';
import { paintedSettings } from './painted-settings';
import { onOff } from './platformer2-settings';

type Config = Pick<SparkadeConfig, 'racing2'>;
type Env = Record<string, string | undefined>;

export const RACING2_ARCHETYPE = 'racing2' as const;

const settings = paintedSettings(RACING2_ARCHETYPE, 'replaceRacing');
export const {
  generationEnabled: racing2GenerationEnabled,
  imageModel: racing2ImageModel,
  ready: racing2Ready,
  replaces: racing2ReplacesRacing,
  forKiosks: racing2ForKiosks,
  music: racing2Music,
} = settings;

/** Whether a racing2 game is marked ready once race 1 can be raced, with the
 * rest made while it is played. A cloud host offers it that way only to a
 * kiosk that says it can open one (`CloudGenerationInput.opensEarly`). */
export const racing2OpensEarly = (config: Config, env: Env = process.env): boolean =>
  onOff(
    env.SPARKADE_RACING2_OPEN_EARLY,
    'SPARKADE_RACING2_OPEN_EARLY',
    config.racing2?.openEarly,
    'racing2.openEarly',
  );

/** See `paintedSettings`. */
export const resolvedRacing2Settings = (config: Config, env: Env = process.env) => ({
  ...settings.resolved(config, env),
  openEarly: racing2OpensEarly(config, env),
});
export const assertRacing2Settings = (config: Config, env: Env = process.env): void => {
  settings.assertValid(config, env);
  racing2OpensEarly(config, env);
};

/** True for a job that asked for racing2: designed as a racing game, then
 * painted, and stored as racing2. */
export const makesRacing2 = (job: { requestedArchetype?: string }): boolean =>
  job.requestedArchetype === RACING2_ARCHETYPE;
