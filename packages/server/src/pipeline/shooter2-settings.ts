// The shooter2 switch: whether this server makes the V2 vertical shooter, and
// how. What the settings mean and how they are read: painted-settings.ts.
//
// | setting              | config.json path        | environment (wins)               | default               |
// | -------------------- | ----------------------- | -------------------------------- | --------------------- |
// | generation on/off    | shooter2.generation     | SPARKADE_SHOOTER2_GENERATION     | off                   |
// | Shooter makes one    | shooter2.replaceShooter | SPARKADE_SHOOTER2_REPLACE_SHOOTER | off                  |
// | kiosks get one (cloud) | none: environment only | SPARKADE_SHOOTER2_KIOSKS        | off                   |
// | painter              | shooter2.imageModel     | SPARKADE_SHOOTER2_IMAGE_MODEL    | meta:muse-image-2.0   |
// | music                | shooter2.music          | SPARKADE_SHOOTER2_MUSIC          | generated             |
// | open at level 1      | shooter2.openEarly      | SPARKADE_SHOOTER2_OPEN_EARLY     | off                   |
import { paintedSettings } from './painted-settings';

export const SHOOTER2_ARCHETYPE = 'shooter2' as const;

export const {
  generationEnabled: shooter2GenerationEnabled,
  imageModel: shooter2ImageModel,
  ready: shooter2Ready,
  replaces: shooter2ReplacesShooter,
  forKiosks: shooter2ForKiosks,
  music: shooter2Music,
  opensEarly: shooter2OpensEarly,
  resolved: resolvedShooter2Settings,
  assertValid: assertShooter2Settings,
} = paintedSettings(SHOOTER2_ARCHETYPE, 'replaceShooter', { canOpenEarly: true });

/** True for a job that asked for shooter2: designed as a shooter, then
 * painted, and stored as shooter2. */
export const makesShooter2 = (job: { requestedArchetype?: string }): boolean =>
  job.requestedArchetype === SHOOTER2_ARCHETYPE;
