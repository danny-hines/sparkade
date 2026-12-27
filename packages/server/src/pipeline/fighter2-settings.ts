// The fighter2 switch: whether this server makes the V2 fighter, and how. What
// the settings mean and how they are read: painted-settings.ts.
//
// | setting              | config.json path        | environment (wins)                | default             |
// | -------------------- | ----------------------- | --------------------------------- | ------------------- |
// | generation on/off    | fighter2.generation     | SPARKADE_FIGHTER2_GENERATION      | off                 |
// | Fighter makes one    | fighter2.replaceFighter | SPARKADE_FIGHTER2_REPLACE_FIGHTER | off                 |
// | kiosks get one (cloud) | none: environment only | SPARKADE_FIGHTER2_KIOSKS          | off                 |
// | painter              | fighter2.imageModel     | SPARKADE_FIGHTER2_IMAGE_MODEL     | meta:muse-image-2.0 |
// | music                | fighter2.music          | SPARKADE_FIGHTER2_MUSIC           | generated           |
import { paintedSettings } from './painted-settings';

export const FIGHTER2_ARCHETYPE = 'fighter2' as const;

export const {
  generationEnabled: fighter2GenerationEnabled,
  imageModel: fighter2ImageModel,
  ready: fighter2Ready,
  replaces: fighter2ReplacesFighter,
  forKiosks: fighter2ForKiosks,
  music: fighter2Music,
  resolved: resolvedFighter2Settings,
  assertValid: assertFighter2Settings,
} = paintedSettings(FIGHTER2_ARCHETYPE, 'replaceFighter');

/** True for a job that asked for fighter2: designed as a fighter, then
 * painted, and stored as fighter2. */
export const makesFighter2 = (job: { requestedArchetype?: string }): boolean =>
  job.requestedArchetype === FIGHTER2_ARCHETYPE;
