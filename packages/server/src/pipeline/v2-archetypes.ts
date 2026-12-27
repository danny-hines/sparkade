// The V2 game types, which nothing offers: what a server accepts a request
// for. What each is designed as is `designArchetypeFor` (packages/shared).
import type { DevArchetypeId, SparkadeConfig } from '@sparkade/shared';
import {
  ADVENTURE2_ARCHETYPE,
  adventure2Ready,
  adventure2ReplacesAdventure,
} from './adventure2-settings';
import {
  PLATFORMER2_ARCHETYPE,
  platformer2GenerationEnabled,
  platformer2ReplacesPlatformer,
} from './platformer2-settings';
import {
  HSHOOTER2_ARCHETYPE,
  hshooter2Ready,
  hshooter2ReplacesHShooter,
} from './hshooter2-settings';
import { FIGHTER2_ARCHETYPE, fighter2Ready, fighter2ReplacesFighter } from './fighter2-settings';
import { RACING2_ARCHETYPE, racing2Ready, racing2ReplacesRacing } from './racing2-settings';
import { SHOOTER2_ARCHETYPE, shooter2Ready, shooter2ReplacesShooter } from './shooter2-settings';

type Env = Record<string, string | undefined>;
type V2Config = Pick<
  SparkadeConfig,
  'platformer2' | 'shooter2' | 'hshooter2' | 'fighter2' | 'racing2' | 'adventure2'
>;

/** The V2 type a local request for `value` is made as, or null when it is made
 * as the type it names (or, for a V2 id, refused). The config is read only for
 * an id one of the switches has to do with. */
export function madeAsV2(
  value: string | undefined,
  config: () => V2Config,
  env: Env = process.env,
): DevArchetypeId | null {
  if (value === PLATFORMER2_ARCHETYPE)
    return platformer2GenerationEnabled(config(), env) ? PLATFORMER2_ARCHETYPE : null;
  if (value === SHOOTER2_ARCHETYPE) return shooter2Ready(config(), env) ? SHOOTER2_ARCHETYPE : null;
  if (value === HSHOOTER2_ARCHETYPE)
    return hshooter2Ready(config(), env) ? HSHOOTER2_ARCHETYPE : null;
  if (value === FIGHTER2_ARCHETYPE) return fighter2Ready(config(), env) ? FIGHTER2_ARCHETYPE : null;
  if (value === RACING2_ARCHETYPE) return racing2Ready(config(), env) ? RACING2_ARCHETYPE : null;
  if (value === ADVENTURE2_ARCHETYPE)
    return adventure2Ready(config(), env) ? ADVENTURE2_ARCHETYPE : null;
  if (value === 'platformer')
    return platformer2ReplacesPlatformer(config(), env) ? PLATFORMER2_ARCHETYPE : null;
  if (value === 'shooter')
    return shooter2ReplacesShooter(config(), env) ? SHOOTER2_ARCHETYPE : null;
  if (value === 'hshooter')
    return hshooter2ReplacesHShooter(config(), env) ? HSHOOTER2_ARCHETYPE : null;
  if (value === 'fighter')
    return fighter2ReplacesFighter(config(), env) ? FIGHTER2_ARCHETYPE : null;
  if (value === 'racing') return racing2ReplacesRacing(config(), env) ? RACING2_ARCHETYPE : null;
  if (value === 'adventure')
    return adventure2ReplacesAdventure(config(), env) ? ADVENTURE2_ARCHETYPE : null;
  return null;
}
