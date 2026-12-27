// Platformer semantic lints: grounded spawn/exit/checkpoints, jump-kernel
// reachability along the primary route, entity budgets, content floors.
import {
  BUDGET,
  platformerPlayStyle,
  platformerMechanics,
  platformerTowerLevel,
  type PlatformerMechanics,
  platformerStyleDiagnostics,
  type PlatformerPlayStyle,
  type LintError,
  type PlatformerLevel,
  type PlatformerSpec,
  type PlatformerTileType,
} from '@sparkade/shared';
import {
  err,
  lintDuration,
  lintLegendCoverage,
  lintMusic,
  lintRowLengths,
  lintSongRef,
  lintSpriteRefs,
} from '../common';
import { lintPlatformerEncounters } from './encounters';
import { towerClimbDestinations } from './tower-motion';

const ENEMY_TYPES = ['walker', 'flyer', 'shooter', 'chaser'] as const;

/** Max jump reach in tiles: ~4 across, ~3 up (matches engine physics + coyote). */
const JUMP_DX = 4;
const JUMP_DY_UP = 3;
const SPRING_DY_UP = 7;
const FALL_DX = 5;

type CellKind = PlatformerTileType;

function fullSolid(kind: CellKind): boolean {
  return kind === 'solid' || kind === 'ice' || kind === 'conveyorLeft' || kind === 'conveyorRight';
}

function solidLike(kind: CellKind): boolean {
  return fullSolid(kind) || kind === 'platform';
}

function bodyOpen(kind: CellKind): boolean {
  return !fullSolid(kind) && kind !== 'platform' && kind !== 'hazard';
}

function conveyorDirection(kind: CellKind): -1 | 0 | 1 {
  return kind === 'conveyorLeft' ? -1 : kind === 'conveyorRight' ? 1 : 0;
}

export interface PlatformerReachabilityOptions {
  playStyle?: PlatformerPlayStyle;
  traversal?: PlatformerMechanics['traversal'];
  /** Used by deterministic relocation so a moving platform cannot make its
   * own proposed replacement appear reachable through its previous path. */
  ignoreMovingPlatformIndex?: number;
}

export interface PlatformerTraversalAnalysis {
  /** Every standing or moving-platform ride cell reachable from spawn. */
  reachable: Set<string>;
  /** Reachable cells from which the player can still get to the exit. */
  escapableToExit: Set<string>;
  /** Reachable cells that can be entered but cannot physically reach the exit. */
  trapCells: Set<string>;
}

export type PlatformerEntityReachabilityIssue =
  | 'pickup has no reachable collection position'
  | 'ground enemy has no reachable encounter space'
  | 'flying enemy never enters the reachable interaction envelope'
  | 'spring is not on a reachable standing cell'
  | 'moving platform has no reachable ride surface';

export function parseLevelGrid(
  level: PlatformerLevel,
  playerHeightTiles: 1 | 2 = 2,
): {
  w: number;
  h: number;
  kind(x: number, y: number): CellKind;
  standable(x: number, y: number): boolean;
} {
  const h = level.tiles.length;
  const w = level.tiles[0]?.length ?? 0;
  const kind = (x: number, y: number): CellKind => {
    if (x < 0 || x >= w || y < 0 || y >= h) return 'empty';
    const ch = level.tiles[y]![x]!;
    if (ch === '.') return 'empty';
    return (level.legend[ch] as CellKind | undefined) ?? 'empty';
  };
  const standable = (x: number, y: number): boolean => {
    if (x < 0 || x >= w || y < playerHeightTiles - 1 || y + 1 >= h) return false;
    const here = kind(x, y);
    if (!bodyOpen(here)) return false;
    if (playerHeightTiles === 2 && !bodyOpen(kind(x, y - 1))) return false;
    return solidLike(kind(x, y + 1));
  };
  return { w, h, kind, standable };
}

/**
 * Coarse flood-fill with a jump kernel over "standing cells" (empty cell with
 * solid/platform directly beneath). From each standing cell you can reach any
 * standing cell within the jump kernel (|dx| ≤ 4, rise ≤ 3) or fall to cells
 * below (|dx| ≤ 5, any depth). Springs boost the rise to 7. Intentionally
 * coarse — it catches impossible gaps, not pixel-perfect jumps.
 */
interface TraversalContext {
  grid: ReturnType<typeof parseLevelGrid>;
  key(x: number, y: number): string;
  springs: Set<string>;
  movingPlatformGroups: Map<number, Set<string>>;
  movingPlatformMembership: Map<string, Set<number>>;
  isTraversalNode(x: number, y: number): boolean;
  sweptBodyClear(
    from: { x: number; y: number },
    to: { x: number; y: number },
    maxRise: number,
  ): boolean;
}

function movingPlatformSurfaceCells(
  level: PlatformerLevel,
  entityIndex: number,
  playerHeightTiles: 1 | 2,
  grid: ReturnType<typeof parseLevelGrid>,
): Set<string> {
  const entity = level.entities[entityIndex];
  const cells = new Set<string>();
  if (entity?.type !== 'movingPlatform') return cells;
  const dx = entity.props?.dx ?? 0;
  const dy = entity.props?.dy ?? 0;
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy))));
  const riderCellOpen = (x: number, y: number): boolean => {
    if (x < 0 || x >= grid.w || y < playerHeightTiles - 1 || y >= grid.h) return false;
    const platformBody = grid.kind(x, y + 1);
    if (solidLike(platformBody)) return false;
    for (let row = 0; row < playerHeightTiles; row++) {
      const kind = grid.kind(x, y - row);
      if (!bodyOpen(kind)) return false;
    }
    return true;
  };
  for (let step = 0; step <= steps; step++) {
    const t = step / steps;
    const platformX = Math.round(entity.x + dx * t);
    const platformY = Math.round(entity.y + dy * t);
    // Entity y is the platform body's top edge. The player's authored foot
    // cell while riding it is the open tile immediately above that surface.
    const footY = platformY - 1;
    for (const x of [platformX, platformX + 1]) {
      if (riderCellOpen(x, footY)) cells.add(`${x},${footY}`);
    }
  }
  return cells;
}

function traversalContext(
  level: PlatformerLevel,
  playerHeightTiles: 1 | 2,
  options: PlatformerReachabilityOptions,
): TraversalContext {
  const grid = parseLevelGrid(level, playerHeightTiles);
  const springs = new Set(
    level.entities.filter((e) => e.type === 'spring').map((e) => `${e.x},${e.y}`),
  );
  const key = (x: number, y: number) => `${x},${y}`;
  const movingPlatformGroups = new Map<number, Set<string>>();
  const movingPlatformMembership = new Map<string, Set<number>>();
  level.entities.forEach((entity, entityIndex) => {
    if (entity.type !== 'movingPlatform' || entityIndex === options.ignoreMovingPlatformIndex) {
      return;
    }
    const cells = movingPlatformSurfaceCells(level, entityIndex, playerHeightTiles, grid);
    if (!cells.size) return;
    movingPlatformGroups.set(entityIndex, cells);
    for (const cell of cells) {
      const groups = movingPlatformMembership.get(cell) ?? new Set<number>();
      groups.add(entityIndex);
      movingPlatformMembership.set(cell, groups);
    }
  });
  const transitOpen = (x: number, y: number): boolean => {
    const kind = grid.kind(x, y);
    return !fullSolid(kind) && kind !== 'hazard';
  };
  const sweptBodyClear = (
    from: { x: number; y: number },
    to: { x: number; y: number },
    maxRise: number,
  ): boolean => {
    const steps = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y)) * 2;
    // Adjacent cells on the same supported surface are ordinary walking, not
    // a miniature jump. Giving that step a one-tile arc falsely demanded
    // three clear rows from a two-tile player and marked low-ceiling corridors
    // unreachable even though the runtime can simply walk through them.
    const walking = to.y === from.y && Math.abs(to.x - from.x) <= 1;
    const arc = walking ? 0 : Math.min(maxRise, Math.max(1, Math.abs(to.x - from.x) * 0.5));
    for (let step = 1; step < steps; step++) {
      const t = step / steps;
      const x = Math.round(from.x + (to.x - from.x) * t);
      const linearY = from.y + (to.y - from.y) * t;
      const footY = Math.round(linearY - arc * 4 * t * (1 - t));
      if (!transitOpen(x, footY)) return false;
      if (playerHeightTiles === 2 && !transitOpen(x, footY - 1)) return false;
    }
    return true;
  };
  return {
    grid,
    key,
    springs,
    movingPlatformGroups,
    movingPlatformMembership,
    isTraversalNode: (x, y) => grid.standable(x, y) || movingPlatformMembership.has(key(x, y)),
    sweptBodyClear,
  };
}

function reachableTraversalGraph(
  level: PlatformerLevel,
  playerHeightTiles: 1 | 2 = 2,
  options: PlatformerReachabilityOptions = {},
): { reachable: Set<string>; reverseEdges: Map<string, Set<string>> } {
  const context = traversalContext(level, playerHeightTiles, options);
  const { grid, key, springs, movingPlatformGroups, movingPlatformMembership } = context;
  const start = { x: level.playerSpawn.x, y: level.playerSpawn.y };
  if (!grid.standable(start.x, start.y)) {
    return { reachable: new Set<string>(), reverseEdges: new Map<string, Set<string>>() };
  }
  const seen = new Set<string>([key(start.x, start.y)]);
  const reverseEdges = new Map<string, Set<string>>();
  const queue = [start];
  const connect = (from: string, destination: string): void => {
    const sources = reverseEdges.get(destination) ?? new Set<string>();
    sources.add(from);
    reverseEdges.set(destination, sources);
    if (seen.has(destination)) return;
    seen.add(destination);
    const [x, y] = destination.split(',').map(Number);
    queue.push({ x: x!, y: y! });
  };
  while (queue.length) {
    const cur = queue.shift()!;
    const current = key(cur.x, cur.y);
    // Touching the exit completes the level. Do not report terrain that is
    // reachable only by hypothetically walking through that terminal cell.
    if (current === key(level.exit.x, level.exit.y)) continue;
    if (
      (options.traversal ?? platformerMechanics({ playStyle: options.playStyle }).traversal) ===
        'wallJump' &&
      grid.standable(cur.x, cur.y)
    ) {
      for (const destination of towerClimbDestinations(level, cur, playerHeightTiles)) {
        const [x, y] = destination.split(',').map(Number);
        if (grid.standable(x!, y!)) connect(current, destination);
      }
    }
    // Once boarded, every sampled position along the same platform's travel
    // is reachable by waiting and riding. These virtual nodes can bridge to
    // authored terrain without changing collision or tile semantics.
    for (const group of movingPlatformMembership.get(current) ?? []) {
      for (const destination of movingPlatformGroups.get(group) ?? []) {
        connect(current, destination);
      }
    }
    const rise =
      springs.has(key(cur.x, cur.y)) || springs.has(key(cur.x, cur.y + 1))
        ? SPRING_DY_UP
        : JUMP_DY_UP;
    for (let dx = -Math.max(JUMP_DX, FALL_DX); dx <= Math.max(JUMP_DX, FALL_DX); dx++) {
      for (let dy = -rise; dy <= grid.h; dy++) {
        const nx = cur.x + dx;
        const ny = cur.y + dy;
        if (nx < 0 || nx >= grid.w || ny < 0 || ny >= grid.h) continue;
        const up = dy < 0;
        if (up && Math.abs(dx) > JUMP_DX) continue;
        if (!up && dy <= 1 && Math.abs(dx) > JUMP_DX) continue;
        if (!up && dy > 1 && Math.abs(dx) > FALL_DX) continue;
        if (!context.isTraversalNode(nx, ny)) continue;
        if (!context.sweptBodyClear(cur, { x: nx, y: ny }, rise)) continue;
        connect(current, key(nx, ny));
      }
    }
  }
  return { reachable: seen, reverseEdges };
}

/** Analyze directed traversal, including drops that can be entered but cannot
 * be reversed with the normal jump kernel. This catches safe-looking pits and
 * drop-through basins that leave the player alive with no route onward. */
export function analyzePlatformerTraversal(
  level: PlatformerLevel,
  playerHeightTiles: 1 | 2 = 2,
  options: PlatformerReachabilityOptions = {},
): PlatformerTraversalAnalysis {
  const { reachable, reverseEdges } = reachableTraversalGraph(level, playerHeightTiles, options);
  const exit = `${level.exit.x},${level.exit.y}`;
  const escapableToExit = new Set<string>();
  const queue: string[] = [];
  if (reachable.has(exit)) {
    escapableToExit.add(exit);
    queue.push(exit);
  }
  while (queue.length) {
    const destination = queue.shift()!;
    for (const source of reverseEdges.get(destination) ?? []) {
      if (escapableToExit.has(source)) continue;
      escapableToExit.add(source);
      queue.push(source);
    }
  }
  const trapCells = new Set([...reachable].filter((cell) => !escapableToExit.has(cell)));
  return { reachable, escapableToExit, trapCells };
}

/** The way to the exit from every standing cell that has one: how far it still
 * is, in tiles, and the cell to make for next. A bot follows it. */
export function platformerWayOut(
  level: PlatformerLevel,
  playerHeightTiles: 1 | 2 = 2,
  options: PlatformerReachabilityOptions = {},
): Map<string, { far: number; next: { x: number; y: number } }> {
  const { reverseEdges } = reachableTraversalGraph(level, playerHeightTiles, options);
  const way = new Map([
    [`${level.exit.x},${level.exit.y}`, { far: 0, next: { x: level.exit.x, y: level.exit.y } }],
  ]);
  const open = new Set(way.keys());
  while (open.size) {
    let here = '';
    let least = Infinity;
    for (const cell of open) {
      const { far } = way.get(cell)!;
      if (far < least) [here, least] = [cell, far];
    }
    open.delete(here);
    const [x, y] = here.split(',').map(Number) as [number, number];
    for (const from of reverseEdges.get(here) ?? []) {
      const [fx, fy] = from.split(',').map(Number) as [number, number];
      const step = Math.hypot(x - fx, y - fy);
      // A walk is sure; a jump is not, and a long one less.
      const far = least + (step <= 1 ? step : step + 1 + Math.max(0, Math.abs(x - fx) - 3));
      if (far >= (way.get(from)?.far ?? Infinity)) continue;
      way.set(from, { far, next: { x, y } });
      open.add(from);
    }
  }
  return way;
}

export function reachableCells(
  level: PlatformerLevel,
  playerHeightTiles: 1 | 2 = 2,
  options: PlatformerReachabilityOptions = {},
): Set<string> {
  return analyzePlatformerTraversal(level, playerHeightTiles, options).reachable;
}

function reachableInteractionPosition(
  context: TraversalContext,
  x: number,
  y: number,
  reachable: ReadonlySet<string>,
): boolean {
  for (const cell of reachable) {
    const [fromX, fromY] = cell.split(',').map(Number);
    const dx = x - fromX!;
    const dy = y - fromY!;
    const rise =
      context.springs.has(cell) || context.springs.has(context.key(fromX!, fromY! + 1))
        ? SPRING_DY_UP
        : JUMP_DY_UP;
    if (Math.abs(dx) > JUMP_DX || dy < -rise || dy > 2) continue;
    if (context.sweptBodyClear({ x: fromX!, y: fromY! }, { x, y }, rise)) return true;
  }
  return false;
}

function groundEncounterHasRoom(
  context: TraversalContext,
  x: number,
  y: number,
  reachable: ReadonlySet<string>,
): boolean {
  const { grid } = context;
  if (!grid.standable(x, y) || !reachable.has(`${x},${y}`)) return false;
  return [x - 1, x + 1].some(
    (neighborX) => grid.standable(neighborX, y) && reachable.has(`${neighborX},${y}`),
  );
}

/** Explain why an otherwise geometrically valid gameplay entity cannot be
 * interacted with from the playable traversal graph. Passing a precomputed
 * set keeps normalization cheap while it evaluates relocation candidates. */
export function platformerEntityReachabilityIssue(
  level: PlatformerLevel,
  entity: PlatformerLevel['entities'][number],
  playerHeightTiles: 1 | 2 = 2,
  reachable: ReadonlySet<string> = reachableCells(level, playerHeightTiles),
): PlatformerEntityReachabilityIssue | null {
  const context = traversalContext(level, playerHeightTiles, {});
  const { grid } = context;
  const x = Math.round(entity.x);
  const y = Math.round(entity.y);
  if (x < 0 || x >= grid.w || y < 0 || y >= grid.h) return null;
  const kind = grid.kind(x, y);
  if (solidLike(kind)) return null;

  if (entity.type === 'coin' || entity.type === 'heart' || entity.type === 'powerup') {
    return reachableInteractionPosition(context, x, y, reachable)
      ? null
      : 'pickup has no reachable collection position';
  }
  if (entity.type === 'spring') {
    return grid.standable(x, y) && reachable.has(`${x},${y}`)
      ? null
      : 'spring is not on a reachable standing cell';
  }
  if (entity.type === 'walker' || entity.type === 'chaser') {
    return groundEncounterHasRoom(context, x, y, reachable)
      ? null
      : 'ground enemy has no reachable encounter space';
  }
  if (entity.type === 'shooter') {
    return grid.standable(x, y) && reachable.has(`${x},${y}`)
      ? null
      : 'ground enemy has no reachable encounter space';
  }
  if (entity.type === 'flyer') {
    const amplitude = Math.max(0, entity.props?.amplitude ?? 1.5);
    for (let phase = 0; phase < 12; phase++) {
      const angle = (phase / 12) * Math.PI * 2;
      const sampleX = Math.round(x + Math.cos(angle) * amplitude * 1.4);
      const sampleY = Math.round(y + Math.sin(angle) * amplitude);
      const sampleKind = grid.kind(sampleX, sampleY);
      if (
        !solidLike(sampleKind) &&
        sampleKind !== 'hazard' &&
        reachableInteractionPosition(context, sampleX, sampleY, reachable)
      ) {
        return null;
      }
    }
    return 'flying enemy never enters the reachable interaction envelope';
  }
  if (entity.type === 'movingPlatform') {
    const temporaryLevel: PlatformerLevel = {
      ...level,
      entities: [...level.entities, entity],
    };
    const cells = movingPlatformSurfaceCells(
      temporaryLevel,
      temporaryLevel.entities.length - 1,
      playerHeightTiles,
      grid,
    );
    for (const cell of cells) {
      if (reachable.has(cell)) return null;
      const [surfaceX, surfaceY] = cell.split(',').map(Number);
      if (reachableInteractionPosition(context, surfaceX!, surfaceY!, reachable)) {
        return null;
      }
    }
    return 'moving platform has no reachable ride surface';
  }
  return null;
}

export interface PlatformerReachabilityBlockage {
  frontier: { x: number; y: number };
  landing: { x: number; y: number };
  horizontalGap: number;
  rise: number;
}

/**
 * Describe the most useful edge of a disconnected route. A bare
 * "exit unreachable" diagnostic makes a repair model inspect an entire tile
 * grid and guess where connectivity broke; these two coordinates give it a
 * concrete bridge/carve target while keeping the reachability check itself
 * deterministic.
 */
export function platformerReachabilityBlockage(
  level: PlatformerLevel,
  playerHeightTiles: 1 | 2 = 2,
): PlatformerReachabilityBlockage | null {
  const reachable = reachableCells(level, playerHeightTiles);
  const exitKey = `${level.exit.x},${level.exit.y}`;
  if (reachable.has(exitKey) || reachable.size === 0) return null;

  const grid = parseLevelGrid(level, playerHeightTiles);
  const parseKey = (value: string): { x: number; y: number } => {
    const [x, y] = value.split(',').map(Number);
    return { x: x!, y: y! };
  };
  const distanceToExit = (cell: { x: number; y: number }): number =>
    Math.abs(cell.x - level.exit.x) + Math.abs(cell.y - level.exit.y);
  const direction = Math.sign(level.exit.x - level.playerSpawn.x);
  const directionPenalty = (cell: { x: number; y: number }): number =>
    direction === 0 || (cell.x - level.playerSpawn.x) * direction >= 0 ? 0 : 1;
  const compareScores = (left: readonly number[], right: readonly number[]): number => {
    for (let index = 0; index < left.length; index++) {
      if (left[index] !== right[index]) return left[index]! - right[index]!;
    }
    return 0;
  };

  const reachableCellsByProgress = [...reachable]
    .map(parseKey)
    .sort((left, right) =>
      compareScores(
        [
          directionPenalty(left),
          distanceToExit(left),
          Math.abs(left.y - level.exit.y),
          left.y,
          left.x,
        ],
        [
          directionPenalty(right),
          distanceToExit(right),
          Math.abs(right.y - level.exit.y),
          right.y,
          right.x,
        ],
      ),
    );
  const frontier = reachableCellsByProgress[0];
  if (!frontier) return null;

  const disconnected: { x: number; y: number }[] = [];
  for (let y = playerHeightTiles - 1; y < grid.h - 1; y++) {
    for (let x = 0; x < grid.w; x++) {
      if (!grid.standable(x, y) || reachable.has(`${x},${y}`)) continue;
      disconnected.push({ x, y });
    }
  }
  disconnected.sort((left, right) => {
    const score = (cell: { x: number; y: number }): readonly number[] => [
      direction === 0 || (cell.x - frontier.x) * direction >= 0 ? 0 : 1,
      Math.abs(cell.x - frontier.x) + Math.abs(cell.y - frontier.y),
      distanceToExit(cell),
      Math.abs(cell.y - frontier.y),
      cell.y,
      cell.x,
    ];
    return compareScores(score(left), score(right));
  });
  const landing = disconnected[0] ?? { ...level.exit };
  return {
    frontier,
    landing,
    horizontalGap: Math.abs(landing.x - frontier.x),
    rise: frontier.y - landing.y,
  };
}

export function lintPlatformer(spec: PlatformerSpec): LintError[] {
  const out: LintError[] = [];
  const style = platformerPlayStyle(spec);
  const kit = platformerMechanics(spec);
  const traversalOptions = { playStyle: style, traversal: kit.traversal };
  if (
    kit.structure === 'mixed' &&
    (!spec.levels.some((l) => platformerTowerLevel(spec, l)) ||
      !spec.levels.some((l) => !platformerTowerLevel(spec, l)))
  )
    out.push(
      err(
        'PLAT_MIXED_STRUCTURE',
        '/levels',
        'Mixed structure requires both horizontal stages and at least one tower climb.',
      ),
    );
  out.push(...platformerStyleDiagnostics(spec));
  out.push(...lintPlatformerEncounters(spec));
  out.push(...lintMusic(spec), ...lintSpriteRefs(spec));

  const enemyTypesUsed = new Set<string>();
  let pickupCount = 0;
  let powerupCount = 0;
  let checkpointTotal = 0;
  const selectedAbilityKinds = new Set(spec.abilityLoadout?.map(({ kind }) => kind) ?? []);
  const placedAbilityKinds = new Set<string>();
  if (spec.abilityLoadout && selectedAbilityKinds.size !== spec.abilityLoadout.length) {
    out.push(
      err(
        'PLAT_ABILITY_DUPLICATE',
        '/abilityLoadout',
        'abilityLoadout must contain distinct behavior kinds',
      ),
    );
  }
  spec.levels.forEach((level, li) => {
    const path = `/levels/${li}`;
    out.push(...lintRowLengths(level.tiles, path, 'PLAT_ROWS_UNEQUAL'));
    // Bail on further geometry checks if the grid is ragged.
    if (out.some((e) => e.code === 'PLAT_ROWS_UNEQUAL' && e.path.startsWith(path))) return;
    out.push(...lintLegendCoverage(level.tiles, level.legend, path, 'PLAT_LEGEND_UNKNOWN_CHAR'));
    out.push(...lintSongRef(level.musicSong, `${path}/musicSong`, spec));

    const playerHeightTiles = spec.playerHeightTiles === 2 ? 2 : 1;
    const grid = parseLevelGrid(level, playerHeightTiles);
    const tower = platformerTowerLevel(spec, level);
    if (tower) {
      if (
        grid.h < 40 ||
        grid.h > 128 ||
        grid.w < 32 ||
        grid.w > 48 ||
        level.playerSpawn.y - level.exit.y < 24
      ) {
        out.push(
          err(
            'PLAT_TOWER_ASCENT',
            `${path}/exit`,
            'A tower stage needs a 40-128 row, 32-48 column tower with the exit at least 24 rows above spawn',
          ),
        );
      }
      if (reachableCells(level, playerHeightTiles).has(`${level.exit.x},${level.exit.y}`)) {
        out.push(
          err(
            'PLAT_TOWER_SIGNATURE',
            `${path}/tiles`,
            'include a required wall-jump climb between safe ledges; ordinary jumps currently bypass the signature mechanic',
          ),
        );
      }
    } else if (grid.h > 32) {
      out.push(
        err(
          'PLAT_TOO_TALL',
          `${path}/tiles`,
          'horizontal play styles use at most 32 rows; use tower or mixed structure for tall levels',
        ),
      );
    }
    const inBounds = (x: number, y: number) => x >= 0 && x < grid.w && y >= 0 && y < grid.h;
    const movingPlatformClearance =
      playerHeightTiles === 2 ? 'two clear player rows' : 'a clear player row';
    if (grid.w > BUDGET.maxLevelWidthTiles) {
      out.push(
        err(
          'PLAT_TOO_WIDE',
          `${path}/tiles`,
          `level is ${grid.w} tiles wide; max ${BUDGET.maxLevelWidthTiles}`,
        ),
      );
    }

    for (let y = 0; y < grid.h; y++) {
      for (let x = 0; x < grid.w; x++) {
        const kind = grid.kind(x, y);
        if (kind !== 'ice' && conveyorDirection(kind) === 0) continue;
        if (grid.kind(x - 1, y) === kind) continue;
        let runLength = 1;
        while (grid.kind(x + runLength, y) === kind) runLength++;
        if (runLength < 4 || runLength > 10) {
          out.push(
            err(
              'PLAT_SURFACE_RUN_BOUNDS',
              `${path}/tiles/${y}`,
              `${kind} run at (${x},${y}) is ${runLength} cells long; use one coherent 4–10 cell surface run`,
            ),
          );
        }
        const buriedOffset = Array.from({ length: runLength }, (_, offset) => offset).find(
          (offset) => fullSolid(grid.kind(x + offset, y - 1)),
        );
        if (buriedOffset !== undefined) {
          out.push(
            err(
              'PLAT_SURFACE_BURIED',
              `${path}/tiles/${y}`,
              `${kind} at (${x + buriedOffset},${y}) is buried beneath full terrain; material cells belong only on exposed top surfaces`,
            ),
          );
        }
        if (kind === 'ice') {
          continue;
        }
        const direction = conveyorDirection(kind);
        const terminalX = direction > 0 ? x + runLength - 1 : x;
        const destinationX = terminalX + direction;
        const destination = grid.kind(destinationX, y);
        const destinationDirection = conveyorDirection(destination);
        if (destinationDirection === -direction) {
          out.push(
            err(
              'PLAT_CONVEYOR_DIRECTION_CONFLICT',
              `${path}/tiles/${y}`,
              `conveyor run at (${x},${y}) points directly into an opposing conveyor at (${destinationX},${y}); make the run use one direction`,
            ),
          );
        } else {
          const ordinaryLanding = destination === 'solid' || destination === 'platform';
          const landingHeadroom = Array.from(
            { length: playerHeightTiles },
            (_, row) => row + 1,
          ).every((row) => bodyOpen(grid.kind(destinationX, y - row)));
          if (ordinaryLanding && landingHeadroom) continue;
          out.push(
            err(
              'PLAT_CONVEYOR_UNSAFE_EDGE',
              `${path}/tiles/${y}`,
              `conveyor run at (${x},${y}) ends at (${terminalX},${y}) without a clear ordinary solid/platform stopping buffer at (${destinationX},${y}); do not point it into a gap, hazard, ice, or wall`,
            ),
          );
        }
      }
    }

    // Spawn / exit in-bounds, grounded, and never embedded in a solid tile.
    // (The engine also lifts these out of solid at load as a safety net, but a
    // correct spec must not rely on it — a spawn in solid starts the player
    // stuck; an exit in solid can't be touched.)
    const spawn = level.playerSpawn;
    const spawnCell = grid.standable(spawn.x, spawn.y) ? `${spawn.x},${spawn.y}` : null;
    if (inBounds(spawn.x, spawn.y) && solidLike(grid.kind(spawn.x, spawn.y))) {
      out.push(
        err(
          'PLAT_SPAWN_IN_SOLID',
          `${path}/playerSpawn`,
          `playerSpawn (${spawn.x},${spawn.y}) is inside a solid tile — the player would spawn stuck; place it in an open cell on or just above the ground`,
        ),
      );
    } else if (!inBounds(spawn.x, spawn.y) || !solidLike(grid.kind(spawn.x, spawn.y + 1))) {
      out.push(
        err(
          'PLAT_SPAWN_NOT_GROUNDED',
          `${path}/playerSpawn`,
          'playerSpawn must sit on or just above solid ground',
        ),
      );
    } else if (playerHeightTiles === 2 && !bodyOpen(grid.kind(spawn.x, spawn.y - 1))) {
      out.push(
        err(
          'PLAT_SPAWN_NO_HEADROOM',
          `${path}/playerSpawn`,
          'playerSpawn needs an open tile directly above its foot cell for the two-tile-tall player',
        ),
      );
    }
    const spawnSupport = grid.kind(spawn.x, spawn.y + 1);
    if (spawnSupport === 'ice' || conveyorDirection(spawnSupport) !== 0) {
      out.push(
        err(
          'PLAT_SURFACE_UNSAFE_ANCHOR',
          `${path}/playerSpawn`,
          `playerSpawn must stand on ordinary solid/platform terrain, not ${spawnSupport}`,
        ),
      );
    }
    const exit = level.exit;
    const exitCell = grid.standable(exit.x, exit.y) ? `${exit.x},${exit.y}` : null;
    if (inBounds(exit.x, exit.y) && solidLike(grid.kind(exit.x, exit.y))) {
      out.push(
        err(
          'PLAT_EXIT_IN_SOLID',
          `${path}/exit`,
          `exit (${exit.x},${exit.y}) is inside a solid tile and can't be reached; place it in an open cell on or just above the ground`,
        ),
      );
    } else if (!inBounds(exit.x, exit.y) || !solidLike(grid.kind(exit.x, exit.y + 1))) {
      out.push(
        err(
          'PLAT_EXIT_NOT_GROUNDED',
          `${path}/exit`,
          'exit must sit on or just above solid ground',
        ),
      );
    } else if (playerHeightTiles === 2 && !bodyOpen(grid.kind(exit.x, exit.y - 1))) {
      out.push(
        err(
          'PLAT_EXIT_NO_HEADROOM',
          `${path}/exit`,
          'the two-tile door and player need an open tile directly above exit',
        ),
      );
    }
    const exitSupport = grid.kind(exit.x, exit.y + 1);
    if (exitSupport === 'ice' || conveyorDirection(exitSupport) !== 0) {
      out.push(
        err(
          'PLAT_SURFACE_UNSAFE_ANCHOR',
          `${path}/exit`,
          `exit must stand on ordinary solid/platform terrain, not ${exitSupport}`,
        ),
      );
    }

    // Checkpoints: exist mid-level, grounded.
    let checkpoints = 0;
    level.tiles.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) {
        if ((level.legend[row[x]!] ?? '') === 'checkpoint') {
          checkpoints++;
          checkpointTotal++;
          const below = grid.kind(x, y + 1);
          if (!solidLike(below)) {
            out.push(
              err(
                'PLAT_CHECKPOINT_FLOATING',
                `${path}/tiles/${y}`,
                `checkpoint at (${x},${y}) is not on solid ground`,
              ),
            );
          } else if (below !== 'solid' && below !== 'platform') {
            out.push(
              err(
                'PLAT_SURFACE_UNSAFE_ANCHOR',
                `${path}/tiles/${y}`,
                `checkpoint at (${x},${y}) must stand on ordinary solid/platform terrain, not ${below}`,
              ),
            );
          } else if (playerHeightTiles === 2 && !bodyOpen(grid.kind(x, y - 1))) {
            out.push(
              err(
                'PLAT_CHECKPOINT_NO_HEADROOM',
                `${path}/tiles/${y}`,
                `checkpoint at (${x},${y}) needs an open tile above it for the two-tile-tall player`,
              ),
            );
          }
        }
      }
    });
    if (checkpoints === 0) {
      out.push(
        err(
          'PLAT_NO_CHECKPOINT',
          `${path}/tiles`,
          'each level needs at least one mid-level checkpoint tile',
        ),
      );
    }

    // Reachability is directed: falling into a region does not prove the
    // player can jump back out. Require both a spawn-to-exit route and no
    // reachable safe landing that strands the player alive.
    let reachable: Set<string> | null = null;
    if (spawnCell && exitCell) {
      const traversal = analyzePlatformerTraversal(level, playerHeightTiles, traversalOptions);
      reachable = traversal.reachable;
      if (!traversal.reachable.has(exitCell)) {
        const blockage = platformerReachabilityBlockage(level, playerHeightTiles);
        const actionable = blockage
          ? `route is blocked after reachable standing cell (${blockage.frontier.x},${blockage.frontier.y}); nearest disconnected landing toward the exit is (${blockage.landing.x},${blockage.landing.y}) (horizontal gap ${blockage.horizontalGap}, rise ${blockage.rise}) — bridge or carve terrain between those coordinates`
          : 'reshape terrain along the main route';
        out.push(
          err(
            'PLAT_EXIT_UNREACHABLE',
            `${path}/exit`,
            `exit is not reachable from spawn; ${actionable} (${tower ? 'provide continuous solid walls with two clear body rows, an approach and supported rest ledges; the wall controller must reach the summit' : 'normal jump: at most 4 tiles across and 3 tiles up'})`,
          ),
        );
      } else if (traversal.trapCells.size) {
        const cells = [...traversal.trapCells]
          .map((cell) => cell.split(',').map(Number) as [number, number])
          .sort(([leftX, leftY], [rightX, rightY]) => leftY - rightY || leftX - rightX);
        const [firstX, firstY] = cells[0]!;
        const xs = cells.map(([x]) => x);
        const ys = cells.map(([, y]) => y);
        out.push(
          err(
            'PLAT_SOFTLOCK_REGION',
            `${path}/tiles`,
            `${cells.length} reachable standing cells form a one-way trap (first at (${firstX},${firstY}), bounds x=${Math.min(...xs)}–${Math.max(...xs)}, y=${Math.min(...ys)}–${Math.max(...ys)}): the player can enter but cannot physically reach the exit — lower an escape ledge, add a reachable spring/platform, or make the pit lethal so it respawns instead of trapping`,
          ),
        );
      }
    }

    // Entity budget: max simultaneous active within any one-screen (32-tile) window.
    const active = level.entities.filter((e) => e.type !== 'coin' && e.type !== 'heart');
    const xs = active.map((e) => (tower ? e.y : e.x)).sort((a, b) => a - b);
    let maxWindow = 0;
    for (let i = 0; i < xs.length; i++) {
      let j = i;
      while (j < xs.length && xs[j]! - xs[i]! <= (tower ? 26 : 40)) j++;
      maxWindow = Math.max(maxWindow, j - i);
    }
    if (maxWindow > BUDGET.maxActiveEntities - 4) {
      out.push(
        err(
          'PLAT_ENTITY_BUDGET',
          `${path}/entities`,
          `up to ${maxWindow} concurrent entities in one screen region; keep it under ${BUDGET.maxActiveEntities - 4}`,
        ),
      );
    }

    reachable ??= reachableCells(level, playerHeightTiles, traversalOptions);
    for (const [entityIndex, e] of level.entities.entries()) {
      if ((ENEMY_TYPES as readonly string[]).includes(e.type)) enemyTypesUsed.add(e.type);
      if (e.type === 'coin' || e.type === 'heart' || e.type === 'powerup') pickupCount++;
      if (e.type === 'powerup') {
        powerupCount++;
        const kind = e.props?.kind ?? 'doubleJump';
        placedAbilityKinds.add(kind);
        if (spec.abilityLoadout && !e.props?.kind) {
          out.push(
            err(
              'PLAT_ABILITY_KIND_REQUIRED',
              `${path}/entities/${entityIndex}/props/kind`,
              'powerups in a themed ability game must explicitly name their selected behavior kind',
            ),
          );
        } else if (spec.abilityLoadout && !selectedAbilityKinds.has(kind)) {
          out.push(
            err(
              'PLAT_ABILITY_NOT_SELECTED',
              `${path}/entities/${entityIndex}/props/kind`,
              `${kind} is not present in this game's abilityLoadout`,
            ),
          );
        }
      }
      if (e.type === 'movingPlatform') {
        const dx = e.props?.dx ?? 0;
        const dy = e.props?.dy ?? 0;
        const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy))));
        let clear = true;
        for (let step = 0; step <= steps && clear; step++) {
          const t = step / steps;
          const platformX = Math.round(e.x + dx * t);
          const platformY = Math.round(e.y + dy * t);
          if (
            platformX < 0 ||
            platformX + 1 >= grid.w ||
            platformY < playerHeightTiles ||
            platformY >= grid.h
          ) {
            clear = false;
            break;
          }
          for (const x of [platformX, platformX + 1]) {
            if (solidLike(grid.kind(x, platformY))) {
              clear = false;
              break;
            }
            for (let riderRow = 1; riderRow <= playerHeightTiles; riderRow++) {
              if (!bodyOpen(grid.kind(x, platformY - riderRow))) {
                clear = false;
                break;
              }
            }
          }
        }
        if (!clear) {
          out.push(
            err(
              'PLAT_MOVING_PLATFORM_NO_CLEARANCE',
              `${path}/entities`,
              `movingPlatform at (${e.x},${e.y}) needs a terrain-free surface path with ${movingPlatformClearance}`,
            ),
          );
        }
      }
      if (e.x < 0 || e.y < 0 || e.x >= grid.w || e.y >= grid.h) {
        out.push(
          err(
            'PLAT_ENTITY_OOB',
            `${path}/entities`,
            `${e.type} at (${e.x},${e.y}) is outside the ${grid.w}x${grid.h} level`,
          ),
        );
      } else if (e.type !== 'movingPlatform' && solidLike(grid.kind(e.x, e.y))) {
        out.push(
          err(
            'PLAT_ENTITY_IN_SOLID',
            `${path}/entities`,
            `${e.type} at (${e.x},${e.y}) is embedded in authored full-solid/platform terrain and can't be reached — move it to the open cell above the surface`,
          ),
        );
      } else {
        const reachabilityIssue = platformerEntityReachabilityIssue(
          level,
          e,
          playerHeightTiles,
          reachable,
        );
        if (reachabilityIssue) {
          out.push(
            err(
              'PLAT_ENTITY_UNREACHABLE',
              `${path}/entities/${entityIndex}`,
              `${e.type} at (${e.x},${e.y}) is outside the playable interaction graph: ${reachabilityIssue}`,
            ),
          );
        }
      }
    }
  });

  // Optional custom boss arena: must be a valid, playable fight room so the
  // engine's fixed player/boss spawns land on ground (the engine also lifts the
  // spawn out of solid as a backstop).
  const arena = spec.boss.arena;
  if (arena) {
    const ap = '/boss/arena';
    out.push(...lintRowLengths(arena.tiles, ap, 'PLAT_ARENA_ROWS_UNEQUAL'));
    if (!out.some((e) => e.code === 'PLAT_ARENA_ROWS_UNEQUAL')) {
      const h = arena.tiles.length;
      const w = arena.tiles[0]?.length ?? 0;
      const kindAt = (x: number, y: number): string => {
        const ch = arena.tiles[y]?.[x];
        return ch === undefined || ch === '.' ? 'empty' : (arena.legend[ch] ?? 'empty');
      };
      let wallsOk = true;
      for (let y = 0; y < h; y++)
        if (kindAt(0, y) !== 'solid' || kindAt(w - 1, y) !== 'solid') wallsOk = false;
      if (!wallsOk)
        out.push(
          err(
            'PLAT_ARENA_NO_WALLS',
            ap,
            'boss arena needs solid wall columns on the far left and far right',
          ),
        );
      let floorOk = h >= 2;
      for (let x = 1; x < w - 1; x++)
        if (kindAt(x, h - 1) !== 'solid' || kindAt(x, h - 2) !== 'solid') floorOk = false;
      if (!floorOk)
        out.push(
          err(
            'PLAT_ARENA_NO_FLOOR',
            ap,
            'boss arena needs a solid floor across the bottom two rows',
          ),
        );
      if (spec.playerHeightTiles === 2 && h >= 4) {
        let headroomOk = true;
        for (let x = 1; x < w - 1; x++) {
          for (const y of [h - 4, h - 3]) {
            const kind = kindAt(x, y);
            if (!bodyOpen(kind as CellKind)) headroomOk = false;
          }
        }
        if (!headroomOk) {
          out.push(
            err(
              'PLAT_ARENA_NO_HEADROOM',
              ap,
              'boss arena needs two clear player rows across the floor for the 16x32 hero',
            ),
          );
        }
      }
      let filled = 0;
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) if (solidLike(kindAt(x, y) as CellKind)) filled++;
      if (w * h > 0 && filled / (w * h) > 0.7)
        out.push(
          err('PLAT_ARENA_TOO_DENSE', ap, 'boss arena is too filled-in; leave open space to fight'),
        );
    }
  }

  // Content floors
  if (enemyTypesUsed.size < 4) {
    out.push(
      err(
        'PLAT_FLOOR_ENEMY_TYPES',
        '/levels',
        `uses ${enemyTypesUsed.size} distinct enemy types (walker/flyer/shooter/chaser); the floor is 4`,
      ),
    );
  }
  if (powerupCount < 1) {
    out.push(err('PLAT_FLOOR_POWERUP', '/levels', 'at least one powerup entity is required'));
  }
  for (const ability of spec.abilityLoadout ?? []) {
    if (!placedAbilityKinds.has(ability.kind)) {
      out.push(
        err(
          'PLAT_ABILITY_NOT_PLACED',
          '/levels',
          `${ability.name} (${ability.kind}) needs at least one reachable powerup placement`,
        ),
      );
    }
  }
  if (pickupCount < 12) {
    out.push(
      err('PLAT_FLOOR_PICKUPS', '/levels', `only ${pickupCount} pickups placed; the floor is 12`),
    );
  }
  if (checkpointTotal < spec.levels.length) {
    // per-level errors already emitted; this is belt-and-braces for floors reporting
  }

  out.push(...lintDuration(estimatePlatformerDurationS(spec)));
  return out;
}

/** Traversal distance ÷ speed + encounters × engagement time + boss fight. */
export function estimatePlatformerDurationS(spec: PlatformerSpec): number {
  let total = 0;
  for (const level of spec.levels) {
    const w =
      (platformerTowerLevel(spec, level)
        ? Math.max(0, level.playerSpawn.y - level.exit.y) * 2.2
        : (level.tiles[0]?.length ?? 0)) * 16;
    total += (w / 70) * 1.9; // avg horizontal speed with vertical detours/backtrack
    for (const e of level.entities) {
      if (e.type === 'walker' || e.type === 'flyer' || e.type === 'shooter' || e.type === 'chaser')
        total += 4;
      if (e.type === 'coin') total += 1;
      if (e.type === 'heart' || e.type === 'powerup') total += 2;
    }
  }
  total += spec.boss.phases.length * 35 + Math.min(60, spec.boss.hp * 1.5);
  return total;
}
