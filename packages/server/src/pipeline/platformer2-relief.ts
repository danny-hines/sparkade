// platformer2 shaped ground (`platformer2.shapedGround`): each section of a
// horizontal level stands at its own height instead of on one flat floor,
// and the ground under all of it is PLATFORMER2_SHAPED_FLOOR rows deeper.
// The level writer still only picks encounters; the heights (`relief`) are
// chosen here from the job's seed and compiled with the route
// (compilePlatformerEncounterRoute), so the same job always gets the same
// ground and a stored game's level still matches its route.
//
// A level is shaped only when it is exactly what its flat route compiles to,
// and only if the shaped game has no more problems than the flat one: a
// level whose shaped form fails a check the flat form passed stays flat.
import {
  archetypes,
  choosePlatformerRelief,
  compilePlatformerEncounterRoute,
} from '@sparkade/archetypes';
import type { PlatformerSpec } from '@sparkade/shared';

/** Rows of ground added beneath a shaped level. Flat, a level's ground is two
 * rows deep and the camera, which shows about three rows under the hero's
 * feet, stops at the level's bottom edge; with two more it always has ground
 * to show. Two rows cost a 144-column level's painting nothing: at 20 rows
 * its size is still set by its width. */
export const PLATFORMER2_SHAPED_FLOOR = 2;

type Level = PlatformerSpec['levels'][number];
const GEOMETRY = ['tiles', 'legend', 'entities', 'playerSpawn', 'exit', 'encounters'] as const;

const geometry = (level: Pick<Level, (typeof GEOMETRY)[number]>): string =>
  JSON.stringify(GEOMETRY.map((key) => level[key]));

/** The level with its ground shaped, or null when it is not a flat compiled
 * horizontal route (a tower, a level written tile by tile, one already
 * shaped, or one changed since it was compiled). */
function shapedLevel(level: Level, seed: number): Level | null {
  const plan = level.encounters;
  if (
    !plan ||
    plan.version !== 1 ||
    plan.orientation !== 'horizontal' ||
    plan.relief ||
    plan.floor !== undefined
  )
    return null;
  const { version: _version, ...route } = plan;
  try {
    if (geometry(compilePlatformerEncounterRoute(route) as Level) !== geometry(level)) return null;
    const relief = choosePlatformerRelief(seed, route.sections.length);
    return {
      ...level,
      ...(compilePlatformerEncounterRoute({
        ...route,
        relief,
        floor: PLATFORMER2_SHAPED_FLOOR,
      }) as Level),
    };
  } catch {
    return null;
  }
}

export interface ShapedGround {
  spec: PlatformerSpec;
  /** 0-based levels whose ground was shaped. */
  shaped: number[];
  /** 0-based levels left flat because their shaped form failed a check. */
  keptFlat: number[];
}

/** The game with shaped ground on every level that takes it. The input is
 * not changed. `seed` is the job's: level N uses `seed + N`. */
export function shapePlatformer2Ground(spec: PlatformerSpec, seed: number): ShapedGround {
  const problems = (candidate: PlatformerSpec): number =>
    archetypes.platformer.lint(candidate).length;
  let current = spec;
  let baseline = problems(spec);
  const shaped: number[] = [];
  const keptFlat: number[] = [];
  spec.levels.forEach((level, index) => {
    const next = shapedLevel(level, seed + index);
    if (!next) return;
    const candidate = {
      ...current,
      levels: current.levels.map((other, i) => (i === index ? next : other)),
    };
    const count = problems(candidate);
    if (count > baseline) {
      keptFlat.push(index);
      return;
    }
    current = candidate;
    baseline = count;
    shaped.push(index);
  });
  return { spec: current, shaped, keptFlat };
}
