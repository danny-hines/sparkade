// The adventure2 switch: whether this server makes the adventure built around one
// idea, and how. What the settings mean and how they are read: painted-settings.ts.
//
// | setting                | config.json path            | environment (wins)                    | default             |
// | ---------------------- | --------------------------- | ------------------------------------- | ------------------- |
// | generation on/off      | adventure2.generation       | SPARKADE_ADVENTURE2_GENERATION        | off                 |
// | Adventure makes one    | adventure2.replaceAdventure | SPARKADE_ADVENTURE2_REPLACE_ADVENTURE | off                 |
// | kiosks get one (cloud) | none: environment only      | SPARKADE_ADVENTURE2_KIOSKS            | off                 |
// | painter                | adventure2.imageModel       | SPARKADE_ADVENTURE2_IMAGE_MODEL       | meta:muse-image-2.0 |
// | music                  | adventure2.music            | SPARKADE_ADVENTURE2_MUSIC             | generated           |
// | idea                   | adventure2.idea             | SPARKADE_ADVENTURE2_IDEA              | auto                |
// | open at level 1        | adventure2.openEarly        | SPARKADE_ADVENTURE2_OPEN_EARLY        | off                 |
//
// The idea is `worlds` (every room exists twice), `hook` (a thrown hook pulls the
// hero across the drops) or `auto`: what the player's own words ask for, and
// either one when they ask for neither.
import { createHash } from 'node:crypto';
import {
  ADVENTURE2_IDEAS,
  type Adventure2Idea,
  type JobRecord,
  type SparkadeConfig,
} from '@sparkade/shared';
import { paintedSettings } from './painted-settings';
import { nonEmpty } from './platformer2-settings';

export const ADVENTURE2_ARCHETYPE = 'adventure2' as const;

const settings = paintedSettings(ADVENTURE2_ARCHETYPE, 'replaceAdventure', { canOpenEarly: true });
export const {
  generationEnabled: adventure2GenerationEnabled,
  imageModel: adventure2ImageModel,
  ready: adventure2Ready,
  replaces: adventure2ReplacesAdventure,
  forKiosks: adventure2ForKiosks,
  music: adventure2Music,
  opensEarly: adventure2OpensEarly,
} = settings;

type Config = Pick<SparkadeConfig, 'adventure2'>;
type Env = Record<string, string | undefined>;

/** Which idea this server's games have, or `auto`: each its own. */
export function adventure2IdeaSetting(
  config: Config,
  env: Env = process.env,
): Adventure2Idea | 'auto' {
  const fromEnv = nonEmpty(env.SPARKADE_ADVENTURE2_IDEA);
  const value: unknown = fromEnv ?? config.adventure2?.idea ?? 'auto';
  const known = ['auto', ...ADVENTURE2_IDEAS] as const;
  const found = known.find((idea) => idea === value);
  if (!found)
    throw new Error(
      `${fromEnv ? 'SPARKADE_ADVENTURE2_IDEA' : 'adventure2.idea'} must be one of ${known.join(', ')} (got ${JSON.stringify(value)})`,
    );
  return found;
}

/** Every setting as it stands now, for a job to keep (painted-settings.ts). */
export const resolvedAdventure2Settings = (config: Config, env: Env = process.env) => ({
  ...settings.resolved(config, env),
  idea: adventure2IdeaSetting(config, env),
});
export function assertAdventure2Settings(config: Config, env: Env = process.env): void {
  settings.assertValid(config, env);
  adventure2IdeaSetting(config, env);
}

/** What a player says who wants the one or the other. */
const WANTS: Readonly<Record<Adventure2Idea, RegExp>> = {
  hook: /\b(grappl\w*|grapnels?|hook ?shots?|hooks?|lasso\w*|harpoons?|ropes?|zip ?lines?|bungee\w*)\b/i,
  worlds:
    /\b(two|both|other|parallel|mirror\w*|twin|dual|between|alternate) ((of|the|different|parallel|alternate) )*(worlds?|dimensions?|realms?|realit(y|ies)|timelines?)\b|\btime travel\w*|\b(day|night|past|future|awake|asleep) and (by )?(day|night|past|future|awake|asleep|present)\b/i,
};
/** The idea of one game: the same one in every pass and try of its job. */
export function adventure2IdeaFor(
  job: Pick<JobRecord, 'id' | 'promptText' | 'creationBrief'>,
  config: Config,
  env: Env = process.env,
): Adventure2Idea {
  const set = adventure2IdeaSetting(config, env);
  if (set !== 'auto') return set;
  const words = `${job.promptText}\n${job.creationBrief?.details ?? ''}`;
  const wanted = ADVENTURE2_IDEAS.filter((idea) => WANTS[idea].test(words));
  if (wanted.length === 1) return wanted[0]!;
  const [any] = createHash('sha256').update(job.id).digest();
  return ADVENTURE2_IDEAS[any! % ADVENTURE2_IDEAS.length]!;
}

/** True for a job that asked for adventure2: designed as an adventure, then
 * painted, and stored as adventure2. */
export const makesAdventure2 = (job: { requestedArchetype?: string }): boolean =>
  job.requestedArchetype === ADVENTURE2_ARCHETYPE;
