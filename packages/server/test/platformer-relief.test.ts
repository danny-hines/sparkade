// Shaped ground (`relief`) for compiled horizontal platformer routes: each
// section's ground, and all that stands on it, is raised a few rows. A route
// without `relief` compiles exactly as before.
import { describe, expect, it } from 'vitest';
import { loadGolden } from '@sparkade/generation';
import {
  choosePlatformerRelief,
  compilePlatformerEncounterRoute,
  platformerStyleExample,
} from '@sparkade/archetypes';
import {
  PLATFORMER_ENCOUNTERS,
  PLATFORMER_ENCOUNTER_IDS,
  PLATFORMER_RELIEF_MAX,
  PLATFORMER_RELIEF_STEP,
  encounterModifiers,
  type PlatformerEncounterId,
  type PlatformerEncounterRoute,
  type PlatformerSpec,
} from '@sparkade/shared';
import { lintPlatformer } from '../../archetypes/src/platformer/lint';
import { validateGameSchema } from '../src/pipeline/validate';

function route(
  pattern: PlatformerEncounterId,
  variant: 0 | 1 | 2,
  direction: 'left' | 'right',
): PlatformerEncounterRoute {
  const p = PLATFORMER_ENCOUNTERS[pattern];
  const others = PLATFORMER_ENCOUNTER_IDS.filter(
    (id) =>
      id !== pattern &&
      PLATFORMER_ENCOUNTERS[id].orientation === p.orientation &&
      PLATFORMER_ENCOUNTERS[id].styles.includes(p.styles[0]!),
  );
  return {
    orientation: p.orientation,
    direction,
    sections: [pattern, others[0]!, others[1]!, pattern, others[0]!, others[1]!].map((id, i) => ({
      pattern: id,
      variant,
      challenge: i === 0 ? 'introduce' : i === 5 ? 'test' : 'develop',
      enemy:
        PLATFORMER_ENCOUNTERS[id].enemies[
          (i % (PLATFORMER_ENCOUNTERS[id].enemies.length - 1)) + 1
        ]!,
      reward: 'coins',
    })),
  };
}

const HORIZONTAL = PLATFORMER_ENCOUNTER_IDS.filter(
  (id) => PLATFORMER_ENCOUNTERS[id].orientation === 'horizontal',
);
/** The row of the highest solid cell in a column that reaches the bottom. */
function groundTop(tiles: string[], x: number): number {
  let top = tiles.length;
  for (let y = tiles.length - 1; y >= 0 && tiles[y]![x] === '#'; y--) top = y;
  return top;
}

describe('relief in a compiled route', () => {
  it('raises a section and everything in it, and fills in beneath', () => {
    const plain = route('high-low', 0, 'right');
    const relief = [0, 2, 3, 3, 3, 3];
    const flat = compilePlatformerEncounterRoute(plain);
    const shaped = compilePlatformerEncounterRoute({ ...plain, relief });
    expect(shaped.tiles.length).toBe(flat.tiles.length);
    expect(shaped.tiles[0]!.length).toBe(flat.tiles[0]!.length);
    // Sections are 24 wide after an 8-column lead-in: the second starts at
    // column 32 and the third at 56; column 31 is the halfway step.
    const lift = (x: number) => (x >= 56 ? 3 : x >= 32 ? 2 : x === 31 ? 1 : 0);
    expect([20, 31, 40, 60].map((x) => groundTop(shaped.tiles, x))).toEqual([16, 15, 14, 13]);
    // Every column is the flat column, raised, with solid ground beneath.
    for (let x = 0; x < flat.tiles[0]!.length; x++)
      for (let y = 0; y < flat.tiles.length; y++)
        expect(shaped.tiles[y]![x]).toBe(
          y + lift(x) < flat.tiles.length ? flat.tiles[y + lift(x)]![x] : '#',
        );
    for (const [i, e] of flat.entities.entries())
      expect(shaped.entities[i]).toEqual({ ...e, y: e.y - lift(e.x) });
    expect(shaped.exit).toEqual({ x: flat.exit.x, y: flat.exit.y - 3 });
    expect(shaped.playerSpawn).toEqual(flat.playerSpawn);
    expect(shaped.encounters).toEqual({ ...plain, relief, version: 1 });
  });

  it('gives the lead-in the first section’s height', () => {
    const shaped = compilePlatformerEncounterRoute({
      ...route('high-low', 0, 'right'),
      relief: [2, 2, 2, 2, 2, 2],
    });
    expect(groundTop(shaped.tiles, 0)).toBe(14);
    expect(shaped.playerSpawn.y).toBe(13);
  });

  it('climbs a two-row change in two single steps', () => {
    const shaped = compilePlatformerEncounterRoute({
      ...route('high-low', 0, 'right'),
      relief: [0, 2, 2, 2, 0, 0],
    });
    // The second section starts at column 32, the fifth at 104.
    expect([30, 31, 32].map((x) => groundTop(shaped.tiles, x))).toEqual([16, 15, 14]);
    expect([102, 103, 104].map((x) => groundTop(shaped.tiles, x))).toEqual([14, 15, 16]);
  });

  it('climbs a three-row change in three single steps', () => {
    const shaped = compilePlatformerEncounterRoute({
      ...route('high-low', 0, 'right'),
      relief: [0, 3, 3, 3, 0, 0],
    });
    // The last column before the change and the first after it are the steps.
    expect([30, 31, 32, 33].map((x) => groundTop(shaped.tiles, x))).toEqual([16, 15, 14, 13]);
    expect([102, 103, 104, 105].map((x) => groundTop(shaped.tiles, x))).toEqual([13, 14, 15, 16]);
  });

  it('mirrors a shaped route that runs left', () => {
    const relief = [1, 3, 2, 0, 1, 2];
    const right = compilePlatformerEncounterRoute({ ...route('jump-in', 1, 'right'), relief });
    const left = compilePlatformerEncounterRoute({ ...route('jump-in', 1, 'left'), relief });
    const width = right.tiles[0]!.length;
    for (let x = 0; x < width; x++)
      expect(groundTop(left.tiles, x)).toBe(groundTop(right.tiles, width - 1 - x));
    expect(left.exit).toEqual({ x: width - 1 - right.exit.x, y: right.exit.y });
  });

  it('compiles a route without relief, or with none anywhere, as before', () => {
    const plain = route('bounce-run', 2, 'right');
    const flat = compilePlatformerEncounterRoute(plain);
    expect(Object.keys(flat.encounters!)).not.toContain('relief');
    const zero = compilePlatformerEncounterRoute({ ...plain, relief: [0, 0, 0, 0, 0, 0] });
    expect(zero.tiles).toEqual(flat.tiles);
    expect(zero.entities).toEqual(flat.entities);
  });

  it.each([
    ['a tower route', { ...route('wall-ascent', 0, 'right'), relief: [0, 0, 0, 0, 0, 0] }],
    ['the wrong count', { ...route('high-low', 0, 'right'), relief: [0, 1, 0, 1, 0] }],
    ['a row too many', { ...route('high-low', 0, 'right'), relief: [4, 5, 6, 5, 4, 3] }],
    ['a four-row change', { ...route('high-low', 0, 'right'), relief: [0, 4, 4, 4, 4, 4] }],
    ['a part row', { ...route('high-low', 0, 'right'), relief: [0, 0.5, 1, 1, 1, 1] }],
    ['a negative row', { ...route('high-low', 0, 'right'), relief: [0, -1, 0, 0, 0, 0] }],
  ])('refuses relief with %s', (_name, plan) => {
    expect(() => compilePlatformerEncounterRoute(plan)).toThrow('relief is for horizontal routes');
  });
});

describe('a deeper floor in a compiled route', () => {
  it('adds rows of ground beneath the level and moves nothing else', () => {
    for (const relief of [undefined, [0, 3, 5, 2, 0, 3]]) {
      const plain = { ...route('bounce-run', 1, 'right'), ...(relief ? { relief } : {}) };
      const before = compilePlatformerEncounterRoute(plain);
      const deeper = compilePlatformerEncounterRoute({ ...plain, floor: 2 });
      expect(deeper.tiles).toHaveLength(before.tiles.length + 2);
      expect(deeper.tiles.slice(0, before.tiles.length)).toEqual(before.tiles);
      // Solid right across, under the pits too.
      for (const row of deeper.tiles.slice(-2)) expect(row).toBe('#'.repeat(row.length));
      expect(deeper.entities).toEqual(before.entities);
      expect(deeper.playerSpawn).toEqual(before.playerSpawn);
      expect(deeper.exit).toEqual(before.exit);
      expect(deeper.encounters!.floor).toBe(2);
    }
  });

  it('compiles a route with no floor, or a floor of none, as before', () => {
    const plain = route('bounce-run', 2, 'right');
    const flat = compilePlatformerEncounterRoute(plain);
    expect(Object.keys(flat.encounters!)).not.toContain('floor');
    expect(compilePlatformerEncounterRoute({ ...plain, floor: 0 }).tiles).toEqual(flat.tiles);
  });

  it.each([
    ['a tower route', { ...route('wall-ascent', 0, 'right'), floor: 1 }],
    ['a row too many', { ...route('high-low', 0, 'right'), floor: 5 }],
    ['a part row', { ...route('high-low', 0, 'right'), floor: 0.5 }],
    ['a negative row', { ...route('high-low', 0, 'right'), floor: -1 }],
  ])('refuses a floor with %s', (_name, plan) => {
    expect(() => compilePlatformerEncounterRoute(plan)).toThrow('floor is for horizontal routes');
  });
});

describe('choosing a relief', () => {
  it('is the same for the same seed and stays within the compiler’s limits', () => {
    const seen = new Set<string>();
    for (let seed = 0; seed < 500; seed++) {
      for (const sections of [5, 6]) {
        const relief = choosePlatformerRelief(seed, sections);
        expect(relief).toEqual(choosePlatformerRelief(seed, sections));
        expect(relief).toHaveLength(sections);
        relief.forEach((rows, i) => {
          expect(Number.isInteger(rows)).toBe(true);
          expect(rows).toBeGreaterThanOrEqual(0);
          expect(rows).toBeLessThanOrEqual(PLATFORMER_RELIEF_MAX);
          if (i) {
            const change = Math.abs(rows - relief[i - 1]!);
            // Never flat from one section to the next.
            expect(change).toBeGreaterThanOrEqual(1);
            expect(change).toBeLessThanOrEqual(PLATFORMER_RELIEF_STEP);
          }
        });
        seen.add(relief.join());
      }
    }
    expect(seen.size).toBeGreaterThan(100);
  });
});

describe('a shaped level stays playable', () => {
  it.each(
    HORIZONTAL.flatMap((pattern) =>
      encounterModifiers(pattern).flatMap((modifier) =>
        ([0, 1, 2] as const).flatMap((variant) =>
          (['left', 'right'] as const).map((direction) => ({
            pattern,
            modifier,
            variant,
            direction,
          })),
        ),
      ),
    ),
  )(
    '$pattern $modifier v$variant $direction, across reliefs',
    ({ pattern, modifier, variant, direction }) => {
      const style = PLATFORMER_ENCOUNTERS[pattern].styles[0]!;
      const base = platformerStyleExample(loadGolden('platformer') as PlatformerSpec, style);
      base.encounterVersion = 1;
      base.abilityLoadout = undefined;
      if (base.mechanics?.structure === 'mixed') base.mechanics.structure = 'horizontal';
      const ignored = [
        'DURATION_TOO_SHORT',
        'PLAT_FLOOR_ENEMY_TYPES',
        'PLAT_FLOOR_POWERUP',
        'PLAT_STYLE_LOADOUT',
      ];
      // The steepest climbs and drops by hand, then chosen ones.
      const reliefs = [
        [0, 3, 5, 2, 0, 3],
        [5, 2, 0, 3, 5, 2],
        [0, 2, 4, 2, 0, 2],
        [0, 1, 0, 1, 0, 1],
        ...[1, 2, 3, 4, 5, 6].map((seed) => choosePlatformerRelief(seed * 97 + variant, 6)),
      ];
      for (const [index, relief] of reliefs.entries()) {
        // Every other one on the deeper floor shaped levels are given.
        const floor = index % 2 ? 2 : 0;
        const plan = route(pattern, variant, direction);
        plan.sections[0]!.modifier = modifier;
        plan.sections[3]!.modifier = modifier;
        const level = {
          name: 'Shaped',
          musicSong: 'theme',
          ...compilePlatformerEncounterRoute({ ...plan, relief, ...(floor ? { floor } : {}) }),
        };
        const spec = { ...base, levels: [level] };
        expect(
          lintPlatformer(spec).filter((e) => !ignored.includes(e.code)),
          `relief ${relief.join()} floor ${floor}`,
        ).toEqual([]);
      }
    },
    60000,
  );

  it('is accepted by the stored-game schema', () => {
    const base = platformerStyleExample(loadGolden('platformer') as PlatformerSpec, 'acrobat');
    base.encounterVersion = 1;
    base.levels = base.levels.map((level, i) => ({
      name: level.name,
      musicSong: level.musicSong,
      ...compilePlatformerEncounterRoute({
        ...route('high-low', (i % 3) as 0 | 1 | 2, 'right'),
        relief: choosePlatformerRelief(i + 1, 6),
        floor: 2,
      }),
    }));
    expect(validateGameSchema('platformer', base)).toEqual([]);
  });
});
