// Deterministic repair for one class of levels answer: encounter routes that
// fail to compile ONLY because two neighbouring sections share a pattern
// ("adjacent encounters must use different patterns",
// compilePlatformerEncounterRoute). Used for platformer2 jobs only (runner.ts
// loadLevels); every other job keeps the model correction call and its
// failure.
//
// Per level, in this order:
//  1. Reorder the level's own sections. Every permutation of the 5–6 sections
//     is ranked by (sections displaced, total distance moved, the permutation
//     itself in lexicographic order) and the first one that passes the strict
//     compiler (first section introduce, last test, no equal neighbours, at
//     least three patterns, every section valid) and the order-dependent
//     encounter lints (lintPlatformerEncounters) wins. The lexicographic
//     tie-break keeps earlier sections in place, so a single violation is
//     fixed by swapping the duplicate with its nearest later section.
//  2. Only if no order works: give the later section of each equal pair (then
//     the earlier one) the first catalog pattern that has the route's
//     orientation, supports the game's play style, the section's enemy and
//     modifier, and differs from both neighbours; the whole route must then
//     pass the same compile and lints.
//  3. Otherwise: no repair (the caller keeps today's behaviour).
// A level whose route fails for any other reason makes the whole answer
// unrepairable here.
import { compilePlatformerEncounterRoute, lintPlatformerEncounters } from '@sparkade/archetypes';
import {
  PLATFORMER_ENCOUNTERS,
  PLATFORMER_ENCOUNTER_IDS,
  encounterModifiers,
  type PlatformerEncounterId,
  type PlatformerEncounterRoute,
  type PlatformerEncounterSection,
  type PlatformerPlayStyle,
  type PlatformerSpec,
} from '@sparkade/shared';

export const ADJACENT_ENCOUNTERS_MESSAGE = 'adjacent encounters must use different patterns';

/** Lints that only depend on the game's style/structure, not on section order. */
const ORDER_FREE_LINTS = new Set(['PLAT_ENCOUNTER_KIT', 'PLAT_ENCOUNTER_ORIENTATION']);

export interface EncounterAdjacencyRepair {
  /** Index of the level in the answer. */
  level: number;
  kind: 'reorder' | 'pattern';
  before: PlatformerEncounterId[];
  after: PlatformerEncounterId[];
  /** For a reorder: the original index now at each position. */
  order?: number[];
  /** Human-readable account of what was moved or changed. */
  description: string;
}

export interface EncounterAdjacencyResult {
  /** A repaired copy of the answer (the input is never mutated). */
  document: unknown;
  repairs: EncounterAdjacencyRepair[];
}

export interface EncounterAdjacencyOptions {
  /** The game's play style; restricts pattern replacements to supported patterns. */
  playStyle?: PlatformerPlayStyle;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function compileError(route: unknown): string | null {
  try {
    compilePlatformerEncounterRoute(structuredClone(route));
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

/** Strict compile plus the encounter lints that can change with section order. */
function passes(route: PlatformerEncounterRoute, playStyle?: PlatformerPlayStyle): boolean {
  let geometry: ReturnType<typeof compilePlatformerEncounterRoute>;
  try {
    geometry = compilePlatformerEncounterRoute(structuredClone(route));
  } catch {
    return false;
  }
  const spec = {
    encounterVersion: 1,
    ...(playStyle ? { playStyle } : {}),
    levels: [{ name: 'repair', musicSong: 'theme', ...geometry }],
  } as unknown as PlatformerSpec;
  return lintPlatformerEncounters(spec).every((lint) => ORDER_FREE_LINTS.has(lint.code));
}

function permutations(n: number): number[][] {
  const out: number[][] = [];
  const walk = (prefix: number[], rest: number[]) => {
    if (!rest.length) out.push(prefix);
    rest.forEach((value, index) =>
      walk([...prefix, value], [...rest.slice(0, index), ...rest.slice(index + 1)]),
    );
  };
  walk(
    [],
    Array.from({ length: n }, (_, i) => i),
  );
  return out;
}

const rank = (order: number[]) => [
  order.filter((value, index) => value !== index).length,
  order.reduce((sum, value, index) => sum + Math.abs(value - index), 0),
];

/** All orders except the identity, smallest change first (deterministic). */
const orderCache = new Map<number, number[][]>();
function candidateOrders(n: number): number[][] {
  const cached = orderCache.get(n);
  if (cached) return cached;
  const orders = permutations(n)
    .filter((order) => order.some((value, index) => value !== index))
    .sort((a, b) => {
      const [ra, rb] = [rank(a), rank(b)];
      for (let i = 0; i < ra.length; i++) if (ra[i] !== rb[i]) return ra[i]! - rb[i]!;
      for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! - b[i]!;
      return 0;
    });
  orderCache.set(n, orders);
  return orders;
}

function quickValid(sections: readonly PlatformerEncounterSection[]): boolean {
  return (
    sections[0]?.challenge === 'introduce' &&
    sections.at(-1)?.challenge === 'test' &&
    sections.every((s, i) => !i || s.pattern !== sections[i - 1]!.pattern)
  );
}

function describeOrder(order: number[], sections: readonly PlatformerEncounterSection[]): string {
  const moves = order
    .map((from, to) =>
      from === to ? null : `section ${from} (${sections[from]!.pattern}) to ${to}`,
    )
    .filter((move): move is string => move !== null);
  return `reordered sections ${order.join(',')}: moved ${moves.join(', ')}`;
}

function reorder(
  route: PlatformerEncounterRoute,
  playStyle?: PlatformerPlayStyle,
): { route: PlatformerEncounterRoute; order: number[] } | null {
  for (const order of candidateOrders(route.sections.length)) {
    const sections = order.map((index) => route.sections[index]!);
    if (!quickValid(sections)) continue;
    const candidate = { ...route, sections };
    if (passes(candidate, playStyle)) return { route: candidate, order };
  }
  return null;
}

function replacementPattern(
  route: PlatformerEncounterRoute,
  sections: readonly PlatformerEncounterSection[],
  index: number,
  playStyle?: PlatformerPlayStyle,
): PlatformerEncounterId | null {
  const section = sections[index]!;
  const neighbours = [sections[index - 1]?.pattern, sections[index + 1]?.pattern];
  return (
    PLATFORMER_ENCOUNTER_IDS.find((id) => {
      const pattern = PLATFORMER_ENCOUNTERS[id];
      return (
        id !== section.pattern &&
        !neighbours.includes(id) &&
        pattern.orientation === route.orientation &&
        (!playStyle || pattern.styles.includes(playStyle)) &&
        pattern.enemies.includes(section.enemy) &&
        encounterModifiers(id).includes(section.modifier ?? 'none')
      );
    }) ?? null
  );
}

function changePatterns(
  route: PlatformerEncounterRoute,
  playStyle?: PlatformerPlayStyle,
): { route: PlatformerEncounterRoute; changes: string[] } | null {
  const sections = route.sections.map((section) => ({ ...section }));
  const changes: string[] = [];
  for (let i = 1; i < sections.length; i++) {
    if (sections[i]!.pattern !== sections[i - 1]!.pattern) continue;
    const target = [i, i - 1].find((index) =>
      replacementPattern(route, sections, index, playStyle),
    );
    if (target === undefined) return null;
    const next = replacementPattern(route, sections, target, playStyle)!;
    changes.push(`section ${target} pattern ${sections[target]!.pattern} to ${next}`);
    sections[target]!.pattern = next;
  }
  const candidate = { ...route, sections };
  return passes(candidate, playStyle) ? { route: candidate, changes } : null;
}

/** Repairs one route that fails only on equal neighbours; null when it cannot. */
export function repairEncounterRoute(
  route: PlatformerEncounterRoute,
  options: EncounterAdjacencyOptions = {},
): (Omit<EncounterAdjacencyRepair, 'level'> & { route: PlatformerEncounterRoute }) | null {
  if (!isRecord(route) || !Array.isArray(route.sections)) return null;
  if (compileError(route) !== ADJACENT_ENCOUNTERS_MESSAGE) return null;
  const before = route.sections.map((section) => section.pattern);
  const reordered = reorder(route, options.playStyle);
  if (reordered)
    return {
      kind: 'reorder',
      before,
      after: reordered.route.sections.map((section) => section.pattern),
      order: reordered.order,
      description: describeOrder(reordered.order, route.sections),
      route: reordered.route,
    };
  const changed = changePatterns(route, options.playStyle);
  if (changed)
    return {
      kind: 'pattern',
      before,
      after: changed.route.sections.map((section) => section.pattern),
      description: `no valid order; changed ${changed.changes.join(', ')}`,
      route: changed.route,
    };
  return null;
}

/**
 * Repairs a parsed levels answer (`{levels:[...]}` or a bare array) whose
 * encounter routes fail to compile only because neighbouring sections share a
 * pattern, in any number of levels. Returns null when there is nothing of that
 * kind to repair, when any route fails for another reason, or when a level
 * cannot be repaired; the caller then keeps today's behaviour.
 */
export function repairEncounterAdjacency(
  answer: unknown,
  options: EncounterAdjacencyOptions = {},
): EncounterAdjacencyResult | null {
  const document = structuredClone(answer);
  const levels = Array.isArray(document)
    ? document
    : isRecord(document)
      ? document['levels']
      : undefined;
  if (!Array.isArray(levels)) return null;
  const repairs: EncounterAdjacencyRepair[] = [];
  for (const [index, level] of levels.entries()) {
    if (!isRecord(level) || !Object.prototype.hasOwnProperty.call(level, 'encounterRoute'))
      continue;
    const route = level['encounterRoute'];
    const error = compileError(route);
    if (error === null) continue;
    if (error !== ADJACENT_ENCOUNTERS_MESSAGE) return null;
    const repaired = repairEncounterRoute(route as PlatformerEncounterRoute, options);
    if (!repaired) return null;
    const { route: fixed, ...repair } = repaired;
    level['encounterRoute'] = fixed;
    repairs.push({ level: index, ...repair });
  }
  return repairs.length ? { document, repairs } : null;
}
