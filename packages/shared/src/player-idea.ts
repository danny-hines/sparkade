import type { CreationBrief } from './types';

/** Long enough for two lines in the library; a list of games carries one each. */
const LONGEST = 320;

/** The form's own words, for a game whose player left the story to the model. */
const FORM_WORDS = /^(Muse|Spark) decides\b|\bis the main character\. Make it an? /;
/** A speech model that answered an old recording instead of writing it down. */
const NOT_SPEECH = /\baudio files?\b|\btranscri(be|pt)/i;

/** What the player asked for, in their own words; null when they left it to
 * the model, and for a built-in game. */
export function playerIdea(source: {
  /** The prompt the job was made from. */
  prompt: string;
  creationBrief?: CreationBrief;
  golden?: boolean;
}): string | null {
  if (source.golden) return null;
  // A game older than the brief has only its prompt.
  const said = source.creationBrief
    ? (source.creationBrief.details ?? '')
    : FORM_WORDS.test(source.prompt) || NOT_SPEECH.test(source.prompt)
      ? ''
      : source.prompt;
  const idea = said.replace(/\s+/g, ' ').trim();
  if (idea.length <= LONGEST) return idea || null;
  return `${idea.slice(0, LONGEST - 1).replace(/\s+\S*$/, '')}…`;
}
