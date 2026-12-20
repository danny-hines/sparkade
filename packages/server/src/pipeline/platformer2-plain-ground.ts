// platformer2 levels have plain ground: no ice and no conveyors. Both were
// in nearly every game (they fit every horizontal section, where a spring or
// a moving platform fits only a few), neither is painted into a painted
// level, and each brought its own level checks. Springs and moving platforms
// stay.
//
// Two layers. The level writer is not offered them: they are taken out of the
// catalog, the output schema, the example and the instructions. And a level
// that carries one anyway (a writer that ignored the catalog, the mock
// provider, a repair) is rebuilt from its route with that section plain.
// The game itself still plays ice and conveyors, for games already made.
import { compilePlatformerEncounterRoute } from '@sparkade/archetypes';
import { PLATFORMER_SURFACE_MODIFIERS, type PlatformerSpec } from '@sparkade/shared';

type Level = PlatformerSpec['levels'][number];
const GEOMETRY = ['tiles', 'legend', 'entities', 'playerSpawn', 'exit', 'encounters'] as const;
const geometry = (level: Pick<Level, (typeof GEOMETRY)[number]>): string =>
  JSON.stringify(GEOMETRY.map((key) => level[key]));

const isSurfaceModifier = (value: unknown): boolean =>
  (PLATFORMER_SURFACE_MODIFIERS as readonly unknown[]).includes(value);

/** The level rebuilt with every ice and conveyor section plain, or null when
 * it has none or is not exactly what its route compiles to. */
function plainLevel(level: Level): Level | null {
  const plan = level.encounters;
  if (!plan || plan.version !== 1) return null;
  if (!plan.sections.some((section) => isSurfaceModifier(section.modifier))) return null;
  const { version: _version, ...route } = plan;
  try {
    if (geometry(compilePlatformerEncounterRoute(route) as Level) !== geometry(level)) return null;
    return {
      ...level,
      ...(compilePlatformerEncounterRoute({
        ...route,
        sections: route.sections.map((section) =>
          isSurfaceModifier(section.modifier) ? { ...section, modifier: 'none' } : section,
        ),
      }) as Level),
    };
  } catch {
    return null;
  }
}

/** The game with plain ground on every level built from a route. The input is
 * not changed; `plain` lists the 0-based levels that were rebuilt. */
export function plainPlatformer2Ground(spec: PlatformerSpec): {
  spec: PlatformerSpec;
  plain: number[];
} {
  const plain: number[] = [];
  const levels = spec.levels.map((level, index) => {
    const next = plainLevel(level);
    if (!next) return level;
    plain.push(index);
    return next;
  });
  return plain.length ? { spec: { ...spec, levels }, plain } : { spec, plain };
}

/** The tile kinds those modifiers lay down. */
const SURFACE_TILES: readonly unknown[] = ['ice', 'conveyorLeft', 'conveyorRight'];

/** A levels schema with ice and conveyors taken out of every section's
 * `modifier` choices and out of the tile kinds a legend may name. The input
 * is not changed. */
export function withoutSurfaceModifiers<T>(schema: T): T {
  const walk = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(walk);
    if (!node || typeof node !== 'object') return node;
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(node)) {
      const choices = (value as { enum?: unknown } | null)?.enum;
      out[key] =
        key === 'modifier' && Array.isArray(choices)
          ? { ...(value as object), enum: choices.filter((choice) => !isSurfaceModifier(choice)) }
          : key === 'legendTile' && Array.isArray(choices)
            ? {
                ...(value as object),
                enum: choices.filter((choice) => !SURFACE_TILES.includes(choice)),
              }
            : walk(value);
    }
    return out;
  };
  return walk(schema) as T;
}

/** The paragraph of the levels instructions that offers the modifiers. */
export const SURFACE_MODIFIER_INSTRUCTIONS =
  'Choose modifiers from the compatible catalog: none, spring, moving-platform, ice, conveyor-forward or conveyor-backward. Use 1–3 modified horizontal encounters when appropriate to the requested fiction; teach a modifier before combining it with harder threats. Springs add an optional high reward route and moving platforms add an optional ride. Ice changes traction; conveyors assist or resist the route direction. Tower encounters use none to preserve required wall climbing.';
const PLAIN_MODIFIER_INSTRUCTIONS =
  'Choose modifiers from the compatible catalog: none, spring or moving-platform. Most encounters use none; give up to two horizontal encounters a level a spring or a moving platform where their pattern lists one. Springs add an optional high reward route and moving platforms add an optional ride. The ground itself is always plain: there is no ice and there are no conveyors. Tower encounters use none to preserve required wall climbing.';

/** The levels instructions for plain ground: the modifier paragraph reworded,
 * and the example's ice and conveyor sections made plain. */
export function plainGroundInstructions(system: string): string {
  return system
    .replace(SURFACE_MODIFIER_INSTRUCTIONS, PLAIN_MODIFIER_INSTRUCTIONS)
    .replace(
      new RegExp(`("modifier":\\s*)"(?:${PLATFORMER_SURFACE_MODIFIERS.join('|')})"`, 'g'),
      '$1"none"',
    );
}
