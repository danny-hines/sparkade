// Unit tests for the platformer2 adjacency repair (platformer2-level-repair.ts):
// reorders encounter sections when the only compile error is two equal
// neighbouring patterns, falls back to a pattern change, and otherwise gives up.
import { describe, expect, it } from 'vitest';
import { compilePlatformerEncounterRoute } from '@sparkade/archetypes';
import type {
  PlatformerEncounterRoute,
  PlatformerEncounterSection,
  PlatformerPlayStyle,
} from '@sparkade/shared';
import {
  ADJACENT_ENCOUNTERS_MESSAGE,
  repairEncounterAdjacency,
  repairEncounterRoute,
} from '../src/pipeline/platformer2-level-repair';
import { compileTileRunsStage } from '../src/pipeline/tile-runs';

type S = PlatformerEncounterSection;
const s = (
  pattern: S['pattern'],
  challenge: S['challenge'],
  enemy: S['enemy'] = 'none',
  modifier: S['modifier'] = 'none',
  reward: S['reward'] = 'coins',
  variant: S['variant'] = 0,
): S => ({ pattern, variant, challenge, enemy, reward, modifier });
const horizontal = (...sections: S[]): PlatformerEncounterRoute => ({
  orientation: 'horizontal',
  direction: 'right',
  sections,
});
const level = (route: PlatformerEncounterRoute, name = 'L') => ({
  name,
  musicSong: 'theme',
  encounterRoute: route,
});
const style: PlatformerPlayStyle = 'runAndGun';

function compileMessage(route: PlatformerEncounterRoute): string | null {
  try {
    compilePlatformerEncounterRoute(structuredClone(route));
    return null;
  } catch (error) {
    return (error as Error).message;
  }
}
const patterns = (route: PlatformerEncounterRoute) => route.sections.map((x) => x.pattern);
function expectValid(route: PlatformerEncounterRoute) {
  expect(compileMessage(route)).toBeNull();
  expect(route.sections[0]!.challenge).toBe('introduce');
  expect(route.sections.at(-1)!.challenge).toBe('test');
  route.sections.forEach((x, i) => {
    if (i) expect(x.pattern).not.toBe(route.sections[i - 1]!.pattern);
  });
}
const sorted = (route: PlatformerEncounterRoute) =>
  route.sections.map((x) => JSON.stringify(x)).sort();

// The real job j-ACe42HGUanJR (_batch/w2/pirate, runAndGun): the structure of
// the levels the model got wrong, copied from its two stored answers.
const REAL_FIRST_LEVEL_1 = horizontal(
  s('cover-advance', 'introduce', 'none', 'none', 'coins', 1),
  s('cover-advance', 'develop', 'shooter', 'none', 'coins', 0),
  s('overhead-targets', 'develop', 'flyer', 'none', 'coins', 1),
  s('high-low', 'introduce', 'none', 'spring', 'shield', 0),
  s('stepped-route', 'develop', 'walker', 'none', 'heart', 2),
  s('crossfire-break', 'test', 'shooter', 'none', 'coins', 1),
);
const REAL_FIRST_LEVEL_2 = horizontal(
  s('stepped-route', 'introduce', 'none', 'conveyor-backward', 'coins', 0),
  s('stepped-route', 'develop', 'chaser', 'conveyor-backward', 'coins', 1),
  s('overhead-targets', 'develop', 'flyer', 'none', 'heart', 2),
  s('high-low', 'develop', 'chaser', 'none', 'coins', 1),
  s('crossfire-break', 'test', 'shooter', 'none', 'coins', 2),
  s('cover-advance', 'test', 'shooter', 'none', 'coins', 2),
);
const REAL_CORRECTED_LEVEL_1 = horizontal(
  s('cover-advance', 'introduce', 'none', 'none', 'coins', 0),
  s('overhead-targets', 'introduce', 'shooter', 'none', 'shield', 2),
  s('high-low', 'develop', 'walker', 'none', 'coins', 1),
  s('high-low', 'develop', 'none', 'spring', 'heart', 0),
  s('cover-advance', 'develop', 'shooter', 'none', 'coins', 1),
  s('stepped-route', 'test', 'chaser', 'none', 'coins', 2),
);
const VALID = horizontal(
  s('stepped-route', 'introduce', 'none', 'none', 'projectile', 0),
  s('high-low', 'introduce', 'walker', 'none', 'coins', 0),
  s('overhead-targets', 'develop', 'flyer', 'none', 'coins', 1),
  s('stepped-route', 'develop', 'walker', 'none', 'heart', 1),
  s('high-low', 'develop', 'none', 'moving-platform', 'coins', 2),
  s('overhead-targets', 'test', 'shooter', 'none', 'coins', 0),
);

describe('platformer2 encounter adjacency repair', () => {
  it('the fixtures fail exactly as the job did', () => {
    expect(compileMessage(REAL_CORRECTED_LEVEL_1)).toBe(ADJACENT_ENCOUNTERS_MESSAGE);
    expect(compileMessage(REAL_FIRST_LEVEL_1)).toBe(ADJACENT_ENCOUNTERS_MESSAGE);
    expect(compileMessage(REAL_FIRST_LEVEL_2)).toBe(ADJACENT_ENCOUNTERS_MESSAGE);
    expect(compileMessage(VALID)).toBeNull();
    expect(() =>
      compileTileRunsStage('platformer', {
        levels: [level(VALID), level(REAL_CORRECTED_LEVEL_1), level(VALID)],
      }),
    ).toThrow('$.levels[1].encounterRoute: adjacent encounters must use different patterns');
  });

  it('the real corrected answer: swaps the duplicate with its nearest later section', () => {
    const answer = { levels: [level(VALID), level(REAL_CORRECTED_LEVEL_1), level(VALID)] };
    const result = repairEncounterAdjacency(answer, { playStyle: style })!;
    expect(result.repairs).toEqual([
      {
        level: 1,
        kind: 'reorder',
        before: patterns(REAL_CORRECTED_LEVEL_1),
        after: [
          'cover-advance',
          'overhead-targets',
          'high-low',
          'cover-advance',
          'high-low',
          'stepped-route',
        ],
        order: [0, 1, 2, 4, 3, 5],
        description:
          'reordered sections 0,1,2,4,3,5: moved section 4 (cover-advance) to 3, section 3 (high-low) to 4',
      },
    ]);
    const levels = (result.document as { levels: ReturnType<typeof level>[] }).levels;
    expectValid(levels[1]!.encounterRoute);
    expect(sorted(levels[1]!.encounterRoute)).toEqual(sorted(REAL_CORRECTED_LEVEL_1));
    expect(levels[0]).toEqual(level(VALID));
    expect(levels[2]).toEqual(level(VALID));
    expect(() => compileTileRunsStage('platformer', result.document)).not.toThrow();
    // The input answer is not mutated.
    expect(answer.levels[1]!.encounterRoute).toEqual(REAL_CORRECTED_LEVEL_1);
  });

  it('the real first answer: violations in several levels are all repaired', () => {
    const answer = {
      levels: [level(VALID), level(REAL_FIRST_LEVEL_1), level(REAL_FIRST_LEVEL_2)],
    };
    const result = repairEncounterAdjacency(answer, { playStyle: style })!;
    expect(result.repairs.map((r) => [r.level, r.kind, r.order])).toEqual([
      [1, 'reorder', [0, 2, 1, 3, 4, 5]],
      [2, 'reorder', [0, 2, 1, 3, 4, 5]],
    ]);
    const levels = (result.document as { levels: ReturnType<typeof level>[] }).levels;
    expectValid(levels[1]!.encounterRoute);
    expectValid(levels[2]!.encounterRoute);
    expect(sorted(levels[2]!.encounterRoute)).toEqual(sorted(REAL_FIRST_LEVEL_2));
    expect(() => compileTileRunsStage('platformer', result.document)).not.toThrow();
  });

  it('accepts a bare levels array', () => {
    const result = repairEncounterAdjacency([level(REAL_CORRECTED_LEVEL_1)], { playStyle: style });
    expect(Array.isArray(result?.document)).toBe(true);
    expect(result?.repairs[0]?.level).toBe(0);
  });

  it('repairs several violations in one level', () => {
    const route = horizontal(
      s('stepped-route', 'introduce'),
      s('stepped-route', 'develop', 'walker'),
      s('high-low', 'develop', 'walker'),
      s('high-low', 'develop', 'chaser'),
      s('overhead-targets', 'develop', 'flyer'),
      s('overhead-targets', 'test', 'shooter'),
    );
    const repaired = repairEncounterRoute(route, { playStyle: style })!;
    expect(repaired.kind).toBe('reorder');
    expectValid(repaired.route);
    expect(sorted(repaired.route)).toEqual(sorted(route));
    // Deterministic: the same answer always gets the same order.
    expect(repairEncounterRoute(route, { playStyle: style })!.order).toEqual(repaired.order);
  });

  it('keeps the last section a test: skips the nearer swap that would move it', () => {
    const route = horizontal(
      s('stepped-route', 'introduce'),
      s('high-low', 'develop'),
      s('overhead-targets', 'develop', 'flyer'),
      s('overhead-targets', 'develop', 'shooter'),
      s('high-low', 'test', 'walker'),
    );
    // Swapping sections 3 and 4 would also part the pair, but would end the
    // route on a develop section; the next candidate is chosen instead.
    const repaired = repairEncounterRoute(route, { playStyle: style })!;
    expect(repaired.order).toEqual([0, 2, 1, 3, 4]);
    expectValid(repaired.route);
  });

  it('keeps the first section an introduce', () => {
    const route = horizontal(
      s('stepped-route', 'introduce'),
      s('stepped-route', 'introduce', 'walker'),
      s('high-low', 'develop'),
      s('overhead-targets', 'develop', 'flyer'),
      s('cover-advance', 'test', 'shooter'),
    );
    const repaired = repairEncounterRoute(route, { playStyle: style })!;
    expect(repaired.order).toEqual([0, 2, 1, 3, 4]);
    expect(repaired.route.sections[0]).toEqual(route.sections[0]);
    expectValid(repaired.route);
  });

  it('no valid order: changes the duplicate section to a compatible pattern', () => {
    // Three stepped-routes in five sections need positions 0, 2 and 4, but the
    // only test section is not a stepped-route.
    const route = horizontal(
      s('stepped-route', 'introduce'),
      s('stepped-route', 'develop', 'walker'),
      s('stepped-route', 'develop', 'chaser'),
      s('high-low', 'develop'),
      s('overhead-targets', 'test', 'flyer'),
    );
    const repaired = repairEncounterRoute(route, { playStyle: style })!;
    expect(repaired.kind).toBe('pattern');
    expect(repaired.order).toBeUndefined();
    // Section 1 (walker, no modifier): first runAndGun horizontal pattern that
    // supports a walker and differs from both neighbours.
    expect(repaired.after).toEqual([
      'stepped-route',
      'high-low',
      'stepped-route',
      'high-low',
      'overhead-targets',
    ]);
    expect(repaired.description).toBe(
      'no valid order; changed section 1 pattern stepped-route to high-low',
    );
    expectValid(repaired.route);
    expect(repaired.route.sections.map(({ pattern: _p, ...rest }) => rest)).toEqual(
      route.sections.map(({ pattern: _p, ...rest }) => rest),
    );
  });

  it('a replacement pattern must support the play style, enemy and modifier', () => {
    // Spring on runAndGun is only offered by high-low, so neither reordering
    // nor a pattern change can part the three high-lows: no repair.
    const route = horizontal(
      s('high-low', 'introduce', 'none', 'spring'),
      s('high-low', 'develop', 'walker', 'spring'),
      s('high-low', 'develop', 'chaser', 'spring'),
      s('stepped-route', 'develop'),
      s('overhead-targets', 'test', 'flyer'),
    );
    expect(repairEncounterRoute(route, { playStyle: style })).toBeNull();
    expect(
      repairEncounterAdjacency({ levels: [level(VALID), level(route)] }, { playStyle: style }),
    ).toBeNull();
  });

  it('does not repair an answer with any other compile error', () => {
    const otherError = horizontal(
      ...REAL_CORRECTED_LEVEL_1.sections.slice(0, 5),
      s('stepped-route', 'develop', 'chaser'), // the last section must be a test
    );
    expect(compileMessage(otherError)).toBe(ADJACENT_ENCOUNTERS_MESSAGE);
    expect(repairEncounterRoute(otherError, { playStyle: style })).toBeNull();
    const badEnemy = horizontal(
      s('cover-advance', 'introduce'),
      s('cover-advance', 'develop', 'walker'), // cover-advance has no walker
      s('high-low', 'develop'),
      s('overhead-targets', 'develop', 'flyer'),
      s('stepped-route', 'test'),
    );
    expect(repairEncounterRoute(badEnemy, { playStyle: style })).toBeNull();
    // Adjacency in one level, a different error in another: no repair at all.
    const brokenOther = horizontal(...VALID.sections.slice(0, 5));
    expect(compileMessage(brokenOther)).not.toBe(ADJACENT_ENCOUNTERS_MESSAGE);
    expect(
      repairEncounterAdjacency(
        { levels: [level(REAL_CORRECTED_LEVEL_1), level(brokenOther)] },
        { playStyle: style },
      ),
    ).toBeNull();
  });

  it('returns null for a valid answer and for non-encounter answers', () => {
    expect(repairEncounterRoute(VALID, { playStyle: style })).toBeNull();
    expect(
      repairEncounterAdjacency({ levels: [level(VALID), level(VALID)] }, { playStyle: style }),
    ).toBeNull();
    expect(repairEncounterAdjacency({ levels: [{ name: 'x', tileRuns: [] }] })).toBeNull();
    expect(repairEncounterAdjacency(null)).toBeNull();
    expect(repairEncounterAdjacency({ nope: true })).toBeNull();
  });

  it('repairs a tower route and keeps it compiling', () => {
    const route: PlatformerEncounterRoute = {
      orientation: 'tower',
      direction: 'left',
      sections: [
        s('wall-ascent', 'introduce'),
        s('wall-ascent', 'develop', 'walker'),
        s('switchback-climb', 'develop', 'flyer'),
        s('sheltered-climb', 'develop', 'shooter'),
        s('wall-ascent', 'test', 'chaser'),
      ],
    };
    const repaired = repairEncounterRoute(route, { playStyle: 'towerClimber' })!;
    expect(repaired.kind).toBe('reorder');
    expect(repaired.order).toEqual([0, 2, 1, 3, 4]);
    expectValid(repaired.route);
  });
});
