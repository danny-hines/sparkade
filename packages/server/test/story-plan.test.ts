// What a game's story is made from: the plan asked for ahead of the cards, the
// plots dealt to it, and what its neighbours have worn out.
import { describe, expect, it } from 'vitest';
import { goldenExcerpt, loadGolden, loadTemplate } from '@sparkade/generation';
import { DESIGN_SCHEMA, type GameSpec } from '@sparkade/shared';
import { buildDesignPrompt } from '../src/pipeline/prompts';
import {
  DESIGN_ASK_SCHEMA,
  PLOT_KINDS,
  dealPlots,
  storyOpening,
  withoutFaultyPlan,
  wornWords,
} from '../src/pipeline/story-plan';
import { validateDesignSchema } from '../src/pipeline/validate';

const game = (title: string, intro: string, boss = 'Nobody', level = 'One'): GameSpec =>
  ({
    meta: { title, tagline: 't' },
    boss: { name: boss },
    levels: [{ name: level }],
    story: { intro: [intro], levelIntros: [], bossIntro: '', victory: [], defeat: [] },
  }) as unknown as GameSpec;

const examples = loadTemplate('design')
  .split('\n')
  .filter((line) => line.startsWith('{"title"'))
  .map((line) => JSON.parse(line) as { title: string; storyPlan: unknown; story: object });

const plan = {
  kind: 'rescue',
  hero: 'h',
  want: 'w',
  against: 'a',
  turns: ['1', '2', '3'],
  ending: 'e',
  retold: 'r',
};
const faultsOfPlan = (design: unknown) =>
  validateDesignSchema(design).filter(({ path }) => path.startsWith('/storyPlan'));

describe('the kinds of plot dealt to a game', () => {
  it('are three different ones, and the same whenever its job asks', () => {
    for (let seed = 0; seed < 200; seed++) {
      const dealt = dealPlots(seed);
      expect(new Set(dealt).size).toBe(3);
      expect(dealPlots(seed)).toEqual(dealt);
    }
  });

  it('come round evenly over many games', () => {
    const counts = new Map<string, number>();
    for (let seed = 1; seed <= 3400; seed++)
      for (const kind of dealPlots(seed * 7919)) counts.set(kind, (counts.get(kind) ?? 0) + 1);
    const kinds = Object.keys(PLOT_KINDS);
    expect(counts.size).toBe(kinds.length);
    const fair = (3400 * 3) / kinds.length;
    for (const count of counts.values()) expect(Math.abs(count - fair)).toBeLessThan(fair * 0.2);
  });
});

describe('what a library has worn out', () => {
  it('is every word of its names that three of its games lean on', () => {
    const games = [
      game('Lantern of the Deep', 'The bells are silent.', 'The Hush'),
      game('Lanterns at Dusk', 'Your ship is late.', 'Old Bell'),
      game('Snow Race', 'Carry the lantern home before the bell rings.'),
      game('Apple Run', 'Your ship is fast, and your ship is yours.'),
    ];
    // `ship` is in three stories too, but in no name.
    expect(wornWords(games)).toEqual(['bell', 'lantern']);
    expect(wornWords(games.slice(0, 2))).toEqual([]);
    expect(wornWords([])).toEqual([]);
  });

  it('clips a long opening at a word', () => {
    expect(storyOpening(game('A', 'Short  one.'))).toBe('Short one.');
    const long = storyOpening(game('A', 'every '.repeat(60)))!;
    expect(long.length).toBeLessThanOrEqual(160);
    expect(long).toMatch(/every\.\.\.$/);
  });
});

describe('the design prompt', () => {
  const asked = { promptText: 'a game', hasPhoto: false, describeInStory: false };

  it('asks for the plan before the title and the cards, and requires it', () => {
    const fields = Object.keys(DESIGN_ASK_SCHEMA.properties);
    expect(fields.slice(0, 2)).toEqual(['archetype', 'storyPlan']);
    expect([...fields].sort()).toEqual(Object.keys(DESIGN_SCHEMA['properties'] as object).sort());
    expect(DESIGN_ASK_SCHEMA.required).toContain('storyPlan');
    const { jsonSchema, system } = buildDesignPrompt({ ...asked, antiCollision: [] });
    expect(jsonSchema).toBe(DESIGN_ASK_SCHEMA);
    expect(system).toContain(JSON.stringify(DESIGN_ASK_SCHEMA, null, 1));
    const racing = buildDesignPrompt({
      ...asked,
      antiCollision: [],
      creationBrief: { version: 1, archetype: 'racing' },
    }).jsonSchema as typeof DESIGN_ASK_SCHEMA;
    expect(Object.keys(racing.properties)[1]).toBe('storyPlan');
    expect(racing.required).toEqual(expect.arrayContaining(['storyPlan', 'racingIdentity']));
  });

  it('keeps what varies out of the part every game shares', () => {
    const one = buildDesignPrompt({ ...asked, antiCollision: [], seed: 1 });
    const other = buildDesignPrompt({
      ...asked,
      antiCollision: [{ title: 'Old Game', tagline: 't', opening: 'A goose is loose.' }],
      seed: 2,
      wornWords: ['lantern', 'bell'],
    });
    expect(other.system).toBe(one.system);
    for (const kind of dealPlots(2)) expect(other.user).toContain(`- ${kind}: ${PLOT_KINDS[kind]}`);
    expect(other.user).toContain('- A goose is loose.');
    expect(other.user).toMatch(/WORN OUT.*: lantern, bell\./);
    expect(one.user).not.toMatch(/WORN OUT|STORIES OF RECENT GAMES/);
  });

  it('shows no finished game as an example of a story', () => {
    const excerpt = goldenExcerpt('platformer', 'design');
    const { meta, story } = loadGolden('platformer');
    expect(JSON.parse(excerpt)).not.toHaveProperty('story');
    for (const line of [meta.title, meta.tagline, ...story.levelIntros])
      expect(excerpt).not.toContain(line);
  });
});

describe('the example stories', () => {
  it('keep the rules they are there to show', () => {
    expect(examples.length).toBeGreaterThanOrEqual(3);
    for (const { title, storyPlan, story } of examples) {
      const faults = validateDesignSchema({ title, storyPlan, story }).filter(({ path }) =>
        /^\/(title|storyPlan|story)/.test(path),
      );
      expect(faults, title).toEqual([]);
      const cards = Object.values(story).flat() as string[];
      for (const card of cards) {
        expect(card.length, card).toBeLessThanOrEqual(150);
        expect(card, card).not.toMatch(/^[\w' ]{1,30}:/);
        expect(card, card).not.toMatch(/lantern|\bbells?\b|beacon/i);
      }
    }
  });
});

describe('a plan that breaks the schema', () => {
  it('is dropped instead of having the whole design written again', () => {
    const faulty = { title: 'T', storyPlan: { ...plan, turns: ['only one'] } };
    expect(faultsOfPlan(faulty)).not.toEqual([]);
    expect(withoutFaultyPlan(faulty, validateDesignSchema)).toEqual({ title: 'T' });
    const right = { title: 'T', storyPlan: plan };
    expect(faultsOfPlan(right)).toEqual([]);
    expect(withoutFaultyPlan(right, validateDesignSchema)).toBe(right);
    // A design from before there were plans.
    expect(faultsOfPlan({ title: 'T' })).toEqual([]);
  });
});
