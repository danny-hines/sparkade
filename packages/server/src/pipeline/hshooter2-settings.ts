// The hshooter2 switch: whether this server makes the V2 horizontal shooter,
// and how. What the settings mean and how they are read: painted-settings.ts.
//
// | setting              | config.json path          | environment (wins)                  | default             |
// | -------------------- | ------------------------- | ----------------------------------- | ------------------- |
// | generation on/off    | hshooter2.generation      | SPARKADE_HSHOOTER2_GENERATION       | off                 |
// | H-Shooter makes one  | hshooter2.replaceHshooter | SPARKADE_HSHOOTER2_REPLACE_HSHOOTER | off                 |
// | kiosks get one (cloud) | none: environment only  | SPARKADE_HSHOOTER2_KIOSKS           | off                 |
// | painter              | hshooter2.imageModel      | SPARKADE_HSHOOTER2_IMAGE_MODEL      | meta:muse-image-2.0 |
// | music                | hshooter2.music           | SPARKADE_HSHOOTER2_MUSIC            | generated           |
// | open at level 1      | hshooter2.openEarly       | SPARKADE_HSHOOTER2_OPEN_EARLY       | off                 |
import { paintedSettings } from './painted-settings';

export const HSHOOTER2_ARCHETYPE = 'hshooter2' as const;

export const {
  generationEnabled: hshooter2GenerationEnabled,
  imageModel: hshooter2ImageModel,
  ready: hshooter2Ready,
  replaces: hshooter2ReplacesHShooter,
  forKiosks: hshooter2ForKiosks,
  music: hshooter2Music,
  opensEarly: hshooter2OpensEarly,
  resolved: resolvedHShooter2Settings,
  assertValid: assertHShooter2Settings,
} = paintedSettings(HSHOOTER2_ARCHETYPE, 'replaceHshooter', { canOpenEarly: true });

/** True for a job that asked for hshooter2: designed as an hshooter, then
 * painted, and stored as hshooter2. */
export const makesHShooter2 = (job: { requestedArchetype?: string }): boolean =>
  job.requestedArchetype === HSHOOTER2_ARCHETYPE;
