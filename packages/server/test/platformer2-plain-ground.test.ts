// platformer2 levels have plain ground: no ice and no conveyors. The level
// writer is not offered them, and a level that carries one anyway is rebuilt
// from its route with that section plain. Ordinary platformer jobs and games
// already made are untouched.
import { describe, expect, it } from 'vitest';
import { loadGolden } from '@sparkade/generation';
import { compilePlatformerEncounterRoute } from '@sparkade/archetypes';
import {
  PLATFORMER_SURFACE_MODIFIERS,
  type DesignDoc,
  type PlatformerEncounterRoute,
  type PlatformerEncounterSection,
  type PlatformerSpec,
} from '@sparkade/shared';
import { lintPlatformer } from '../../archetypes/src/platformer/lint';
import { buildLevelRegenerationPrompt, buildLevelsPrompt } from '../src/pipeline/prompts';
import { encounterGuidance } from '../src/pipeline/encounter-guidance';
import {
  SURFACE_MODIFIER_INSTRUCTIONS,
  plainGroundInstructions,
  plainPlatformer2Ground,
  withoutSurfaceModifiers,
} from '../src/pipeline/platformer2-plain-ground';
import { PLATFORMER2_SHAPED_FLOOR } from '../src/pipeline/platformer2-relief';

type Level = PlatformerSpec['levels'][number];
const SURFACE_KINDS = ['ice', 'conveyorLeft', 'conveyorRight'];
const surfaceKinds = (level: Level): string[] =>
  Object.values(level.legend ?? {}).filter((kind) => SURFACE_KINDS.includes(kind));
const SURFACE_WORDS = /\bice\b|conveyor/i;

const section = (
  pattern: PlatformerEncounterSection['pattern'],
  variant: 0 | 1 | 2,
  challenge: PlatformerEncounterSection['challenge'],
  modifier: NonNullable<PlatformerEncounterSection['modifier']>,
): PlatformerEncounterSection => ({
  pattern,
  variant,
  challenge,
  enemy: 'walker',
  reward: 'coins',
  modifier,
});

/** A horizontal route using every modifier once. */
const ROUTE: PlatformerEncounterRoute = {
  orientation: 'horizontal',
  direction: 'right',
  sections: [
    section('bounce-run', 0, 'introduce', 'ice'),
    section('high-low', 1, 'develop', 'spring'),
    section('stepped-route', 2, 'develop', 'conveyor-forward'),
    section('jump-in', 0, 'develop', 'moving-platform'),
    section('patrol-duel', 1, 'test', 'conveyor-backward'),
  ],
};

function game(levels: Level[]): PlatformerSpec {
  const spec = structuredClone(loadGolden('platformer')) as PlatformerSpec;
  return { ...spec, levels };
}
const compiled = (route: PlatformerEncounterRoute & { relief?: number[]; floor?: number }): Level =>
  ({ name: 'Test', musicSong: 'theme', ...compilePlatformerEncounterRoute(route) }) as Level;

describe('plain ground for a platformer2 game', () => {
  it('rebuilds a level with ice and conveyors as plain ground and keeps the rest', () => {
    const level = compiled(ROUTE);
    expect(surfaceKinds(level).sort()).toEqual(['conveyorLeft', 'conveyorRight', 'ice']);
    const before = JSON.stringify(level);
    const { spec, plain } = plainPlatformer2Ground(game([level]));
    expect(plain).toEqual([0]);
    const next = spec.levels[0]!;
    expect(surfaceKinds(next)).toEqual([]);
    expect(next.tiles.join('')).not.toMatch(/[I<>]/);
    expect(next.encounters!.sections.map((s) => s.modifier)).toEqual([
      'none',
      'spring',
      'none',
      'moving-platform',
      'none',
    ]);
    // The spring, the moving platform, the size and everything else stay.
    const types = (l: Level) => l.entities.map((e) => e.type).sort();
    expect(types(next)).toEqual(types(level));
    expect(next.tiles.length).toBe(level.tiles.length);
    expect(next.tiles[0]!.length).toBe(level.tiles[0]!.length);
    expect(next.exit).toEqual(level.exit);
    expect(next.name).toBe('Test');
    // It is exactly what the plain route compiles to, and it passes the checks.
    const { version: _version, ...route } = next.encounters!;
    expect(JSON.stringify(compiled(route))).toBe(JSON.stringify(next));
    expect(
      lintPlatformer(game([next, next, next])).filter((e) => /ice|conveyor/i.test(e.message)),
    ).toEqual([]);
    // The input is not changed.
    expect(JSON.stringify(level)).toBe(before);
  });

  it('keeps a shaped level shaped', () => {
    const relief = [0, 1, 2, 1, 0];
    const level = compiled({ ...ROUTE, relief, floor: PLATFORMER2_SHAPED_FLOOR });
    const next = plainPlatformer2Ground(game([level])).spec.levels[0]!;
    expect(surfaceKinds(next)).toEqual([]);
    expect(next.encounters!.relief).toEqual(relief);
    expect(next.encounters!.floor).toBe(PLATFORMER2_SHAPED_FLOOR);
    expect(next.tiles.length).toBe(level.tiles.length);
  });

  it('leaves alone a level with none, a hand-changed level and a level without a route', () => {
    const plainRoute = {
      ...ROUTE,
      sections: ROUTE.sections.map((s) =>
        (PLATFORMER_SURFACE_MODIFIERS as readonly string[]).includes(s.modifier!)
          ? { ...s, modifier: 'none' as const }
          : s,
      ),
    };
    const clean = compiled(plainRoute);
    const edited = compiled(ROUTE);
    edited.tiles = [...edited.tiles];
    edited.tiles[0] = `#${edited.tiles[0]!.slice(1)}`;
    const golden = (loadGolden('platformer') as PlatformerSpec).levels[0]!;
    const spec = game([clean, edited, golden]);
    const result = plainPlatformer2Ground(spec);
    expect(result.plain).toEqual([]);
    expect(result.spec).toBe(spec);
  });
});

describe('what the platformer2 level writer is shown', () => {
  const design = { title: 'Plain Test', archetype: 'platformer' } as DesignDoc;

  it('finds the modifier paragraph in the instructions it rewrites', () => {
    // If the levels template is reworded, the plain version must be too.
    expect(buildLevelsPrompt('platformer', design).system).toContain(SURFACE_MODIFIER_INSTRUCTIONS);
    const plain = plainGroundInstructions(SURFACE_MODIFIER_INSTRUCTIONS);
    expect(plain).toContain('spring');
    expect(plain).toContain('moving-platform');
    expect(plain).not.toMatch(/\bice,|conveyor-/);
    expect(plainGroundInstructions('{"modifier": "ice"}, {"modifier":"conveyor-backward"}')).toBe(
      '{"modifier": "none"}, {"modifier":"none"}',
    );
  });

  it('offers no ice and no conveyor in the catalog, the schema or the example', () => {
    const prompt = buildLevelsPrompt('platformer', design, [], [], { plainGround: true });
    const offered = (text: string) =>
      [
        ...text.matchAll(/"(ice|conveyor-forward|conveyor-backward|conveyorLeft|conveyorRight)"/g),
      ].map((m) => m[1]);
    expect(offered(prompt.system)).toEqual([]);
    expect(offered(JSON.stringify(prompt.jsonSchema))).toEqual([]);
    expect(prompt.user).not.toMatch(/modifiers [^)]*\b(ice|conveyor)/);
    expect(prompt.user).toContain('no ice, no conveyors');
    // Springs and moving platforms are still on offer.
    expect(prompt.user).toMatch(/modifiers [^)]*spring/);
    expect(prompt.user).toMatch(/modifiers [^)]*moving-platform/);
    expect(JSON.stringify(prompt.jsonSchema)).toContain('"moving-platform"');

    const single = buildLevelRegenerationPrompt('platformer', design, 1, [{}, {}, {}], [], [], {
      plainGround: true,
    });
    expect(offered(single.system)).toEqual([]);
    expect(offered(JSON.stringify(single.jsonSchema))).toEqual([]);
    expect(single.user).not.toMatch(/modifiers [^)]*\b(ice|conveyor)/);
  });

  it("leaves an ordinary platformer's prompts exactly as they were", () => {
    const before = buildLevelsPrompt('platformer', design);
    expect(buildLevelsPrompt('platformer', design, [], [], {})).toEqual(before);
    expect(buildLevelsPrompt('platformer', design, [], [], { plainGround: false })).toEqual(before);
    expect(before.user).toMatch(/modifiers none\/ice\/conveyor-forward\/conveyor-backward/);
    expect(before.user).toContain('Ice reduces traction');
    expect(JSON.stringify(before.jsonSchema)).toContain('"conveyor-forward"');
    expect(encounterGuidance(design)).toBe(encounterGuidance(design, [], {}));
    // Other game types ignore the option.
    const shooter = { ...design, archetype: 'hshooter' } as DesignDoc;
    expect(buildLevelsPrompt('hshooter', shooter, [], [], { plainGround: true })).toEqual(
      buildLevelsPrompt('hshooter', shooter),
    );
  });

  it('filters only the modifier choices of a schema, without changing the input', () => {
    const schema = {
      properties: {
        modifier: { enum: ['none', 'ice', 'spring', 'conveyor-forward'] },
        mood: { enum: ['ice', 'fire'] },
        list: [{ modifier: { enum: ['conveyor-backward', 'moving-platform'] } }],
      },
      $defs: { legendTile: { enum: ['solid', 'ice', 'conveyorLeft', 'conveyorRight', 'hazard'] } },
    };
    const before = JSON.stringify(schema);
    expect(withoutSurfaceModifiers(schema)).toEqual({
      properties: {
        modifier: { enum: ['none', 'spring'] },
        mood: { enum: ['ice', 'fire'] },
        list: [{ modifier: { enum: ['moving-platform'] } }],
      },
      $defs: { legendTile: { enum: ['solid', 'hazard'] } },
    });
    expect(JSON.stringify(schema)).toBe(before);
  });
});

it("keeps the surface word list in step with the game's names", () => {
  expect(SURFACE_WORDS.test('ice')).toBe(true);
  expect([...PLATFORMER_SURFACE_MODIFIERS]).toEqual([
    'ice',
    'conveyor-forward',
    'conveyor-backward',
  ]);
});
