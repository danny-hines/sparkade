// What a game's story is made from. The design pass settles a short plan first
// (who wants what, why, and how it ends) and writes the title and every story
// card from it; design.md says how. This is what varies from game to game: the
// kinds of plot dealt to it, and the words and plots its neighbours have used
// up. Nothing here is stored with a game.
import { DESIGN_SCHEMA, type GameSpec } from '@sparkade/shared';

/** Kinds of plot an arcade game can play out: something to run, fly, fight or
 * race for. Three are dealt to each game, which takes the one that suits what
 * was asked for. Left alone the model tells one plot over and over: a light has
 * gone out and a keeper must wake it (39 of 150 saved games by 2026-12-27 have a
 * lantern or a bell nobody asked for). */
export const PLOT_KINDS = {
  rescue:
    'somebody the hero loves, a person or an animal, has been taken, and the taker has a use for them',
  heist: 'the hero must take something back from a guarded place, from somebody sure it is theirs',
  delivery:
    'the hero carries something that has to arrive on time and in one piece, and somebody wants it stopped',
  rivalry: 'the hero and an old rival want the same thing, and only one of them can have it',
  prank: "the hero's own joke got badly out of hand, and now it has to be put right",
  mixup: 'the hero has been taken for somebody else and has to go through with it',
  wager: 'the hero made a bet out loud, in front of everybody, and must now win it',
  escape:
    'the hero is stuck where they should not be and only wants to get home, for a very ordinary reason',
  invention: 'something the hero made works far too well, and will not stop',
  invitation: 'the hero is a guest somewhere grand, and the host is up to something',
  favour: 'the hero owes a favour to somebody awkward, and today it has been called in',
  mystery:
    'small odd things have been going missing, and the trail leads to someone with a good reason',
  contest:
    'a prize would save something small and dear to the hero, and somebody richer wants it too',
  apology:
    'the hero broke or lost something precious and must put it right before its owner notices',
  treasure: 'the hero has half of a map, and the person with the other half has already left',
  neighbour: 'somebody enormous has moved in next door and has no idea how much trouble they are',
  feud: 'two sides are fighting over a misunderstanding, and only the hero knows the truth',
  farewell: "it is the hero's final day in a job they love, and everything goes wrong at once",
} as const;
export type PlotKind = keyof typeof PLOT_KINDS;

const DEALT = 3;

/** The kinds of plot dealt to one game: the same ones whenever its job asks,
 * since a cloud job builds its prompt again in every pass. */
export function dealPlots(seed: number): PlotKind[] {
  const kinds = Object.keys(PLOT_KINDS) as PlotKind[];
  let state = (Math.trunc(seed) ^ 0x5bd1e995) >>> 0;
  const next = () => {
    // mulberry32
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
  return Array.from(
    { length: DEALT },
    () => kinds.splice(Math.floor(next() * kinds.length), 1)[0]!,
  );
}

/** Too common in any name to say anything about it. */
const PLAIN_WORDS = new Set(
  'with from into over under your this that they them their when where what will have been back down only every before after against through three first final level stage boss game race circuit round'.split(
    ' ',
  ),
);
const wordsOf = (text: string): Set<string> =>
  new Set(
    (text.toLowerCase().match(/[a-z]+/g) ?? [])
      .map((word) => (word.length > 4 && /[^s]s$/.test(word) ? word.slice(0, -1) : word))
      .filter((word) => word.length > 3 && !PLAIN_WORDS.has(word)),
  );
const lines = (value: unknown): string[] =>
  (Array.isArray(value) ? value : [value]).filter((x): x is string => typeof x === 'string');

/** The words this library's names lean on: in the title, boss or a level's name
 * of one game, and somewhere in the names or story of at least three. Most used
 * first. */
export function wornWords(games: readonly GameSpec[], most = 14): string[] {
  const named = new Set<string>();
  const counts = new Map<string, number>();
  for (const { meta, boss, levels, story } of games) {
    const names = [
      ...lines(meta?.title),
      ...lines((boss as { name?: unknown } | undefined)?.name),
      ...(Array.isArray(levels) ? levels : []).flatMap((level) =>
        lines((level as { name?: unknown } | null)?.name),
      ),
    ].join(' ');
    for (const word of wordsOf(names)) named.add(word);
    const told = Object.values(story ?? {})
      .flatMap(lines)
      .join(' ');
    for (const word of wordsOf(`${names} ${told}`)) counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  return [...counts]
    .filter(([word, count]) => count >= 3 && named.has(word))
    .sort(([a, x], [b, y]) => y - x || a.localeCompare(b))
    .slice(0, most)
    .map(([word]) => word);
}

/** How a saved game's story opens, for the ones after it to stay clear of. */
export const storyOpening = (spec: GameSpec): string | undefined => {
  const opening = lines(spec.story?.intro)[0]?.replace(/\s+/g, ' ').trim();
  if (!opening) return undefined;
  return opening.length > 160 ? `${opening.slice(0, 157).replace(/\s+\S*$/, '')}...` : opening;
};

type ObjectSchema = Record<string, unknown> & {
  properties: Record<string, unknown>;
  required: string[];
};

/** The design schema as the design model is given it: the plan required, and
 * before everything that comes out of it, since a model writes the fields in
 * order and skips those a schema does not require (see RACING_DESIGN_SCHEMA in
 * prompts.ts). A design is checked without: one from before there were plans is
 * still a design. */
export const DESIGN_ASK_SCHEMA: ObjectSchema = (() => {
  const { properties, required, ...rest } = DESIGN_SCHEMA as ObjectSchema;
  const { archetype, storyPlan, ...others } = properties;
  return {
    ...rest,
    properties: { archetype, storyPlan, ...others },
    required: ['archetype', 'storyPlan', ...required.filter((name) => name !== 'archetype')],
  };
})();

/** A design without its plan when only the plan is at fault: every card has been
 * written from it by then, and no game stores it. */
export function withoutFaultyPlan<T>(
  design: T,
  faults: (candidate: unknown) => readonly { path: string }[],
): T {
  if (design === null || typeof design !== 'object' || !('storyPlan' in design)) return design;
  if (!faults(design).some(({ path }) => path.startsWith('/storyPlan'))) return design;
  const { storyPlan: _, ...rest } = design;
  return rest as T;
}
