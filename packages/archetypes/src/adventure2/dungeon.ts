// Makes a game's areas: how the rooms lie, which kind each one is, and rooms of
// those kinds turned to fit their doors. Nothing here is taken on trust. A room
// is kept only when the way through it is found with the game's idea (crossing
// between the worlds, or the hook), is not found without it, and is neither too
// short nor too long.
import {
  ADVENTURE2_AREA_COLS as AREA_COLS,
  ADVENTURE2_AREA_ROWS as AREA_ROWS,
  ADVENTURE2_COLS as COLS,
  ADVENTURE2_ROWS as ROWS,
  type Adventure2Door,
  type Adventure2Idea,
  type Adventure2Item,
  type Adventure2Kind,
  type Adventure2Law,
  type Adventure2Room,
  type Adventure2Side,
  type Adventure2Spot,
  type Adventure2World,
} from '@sparkade/shared';
import { Rng } from '@sparkade/engine';
import { canHook } from './hook-sim';
import { findHookWay, type HookWay } from './hook-solve';
import { GOAL_COL, START_COL, drawRoom, type Draft } from './rooms';
import { findWay, type Way } from './solve';
import { BREATH_S, TILES_A_SECOND, WAYS, doorTiles, isRim, tileAt } from './tiles';

/** The most tiles a way may keep one there then: time to think included. */
const BREATH_TILES = BREATH_S * TILES_A_SECOND * 0.6;
const TRIES = 400;

type Half = 'L' | 'R';
const otherHalf = (half: Half): Half => (half === 'L' ? 'R' : 'L');

// ---------------------------------------------------------------- how rooms lie

/** A room of the area before it has a place: which one it is reached from, and
 * from which of that one's strips. Room 0 is where the area is entered. */
interface Planned {
  from: number;
  strip: 'goal' | 'any';
  /** What it ends in: a door to a next room, or on to the next area; an item. */
  ends: 'next' | 'on' | 'shard' | 'treasure';
  hub?: true;
}
const next = (from: number, strip: Planned['strip'] = 'goal'): Planned => ({
  from,
  strip,
  ends: 'next',
});
const on = (from: number): Planned => ({ from, strip: 'goal', ends: 'on' });
const shard = (from: number, strip: Planned['strip'] = 'any'): Planned => ({
  from,
  strip,
  ends: 'shard',
});
const treasure = (from: number): Planned => ({ from, strip: 'any', ends: 'treasure' });
const hubAt = (from: number): Planned => ({ from, strip: 'goal', ends: 'next', hub: true });

/** Every one of these fits the area in at least a dozen ways. */
const LINES: readonly (readonly Planned[])[] = [
  [next(-1), next(0), next(1), next(2), next(3), on(4)],
  [next(-1), next(0), next(1), next(2), on(3), treasure(2)],
  [next(-1), next(0), next(1), on(2), treasure(0), treasure(1)],
  [next(-1), next(0), next(1), on(2), treasure(1), treasure(2)],
  [next(-1), next(0), next(1), on(2), treasure(2), treasure(3)],
];
/** A hub: a way off it, or two, ending in a shard, and a gate that wants them all. */
const FORKS: readonly (readonly Planned[])[] = [
  [hubAt(-1), next(0, 'any'), shard(1, 'goal'), next(0, 'any'), shard(3, 'goal'), on(0)],
  [hubAt(-1), shard(0), next(0, 'any'), shard(2, 'goal'), on(0), treasure(1)],
  [hubAt(-1), shard(0), shard(0), next(0), on(3), treasure(1)],
  [next(-1), hubAt(0), next(1, 'any'), shard(2, 'goal'), next(1), on(4)],
];

interface Placed extends Planned {
  cell: readonly [number, number];
  /** The half its start strip is in; its goal strip is in the other. */
  start: Half;
  /** The door it is entered by: whose strip, and which way one walks. */
  enter: { half: Half; dir: Adventure2Side } | null;
  /** The way out of the area. */
  out: { half: Half; dir: Adventure2Side } | null;
}

const DIRS: readonly [Adventure2Side, number, number][] = [
  ['e', 1, 0],
  ['w', -1, 0],
  ['n', 0, -1],
  ['s', 0, 1],
];
/** Which strips have a door in that wall: those that touch it. */
const touches = (dir: Adventure2Side, half: Half): boolean =>
  dir === 'e' ? half === 'R' : dir === 'w' ? half === 'L' : true;
const inArea = (x: number, y: number): boolean =>
  x >= 0 && y >= 0 && x < AREA_COLS && y < AREA_ROWS;

function shuffled<T>(rng: Rng, list: readonly T[]): T[] {
  const out = [...list];
  for (let n = out.length - 1; n > 0; n--) {
    const k = rng.int(0, n);
    [out[n], out[k]] = [out[k]!, out[n]!];
  }
  return out;
}

/** Lays the planned rooms out over the area, or null when it cannot be done. */
function layOut(rng: Rng, plan: readonly Planned[]): Placed[] | null {
  const placed: Placed[] = [];
  const taken = (x: number, y: number) => placed.some((p) => p.cell[0] === x && p.cell[1] === y);
  const wayOut = (x: number, y: number, goal: Half) =>
    shuffled(rng, DIRS).find(([dir, dx, dy]) => touches(dir, goal) && !inArea(x + dx, y + dy));

  const place = (n: number): boolean => {
    const next = plan[n];
    if (!next) return true;
    const put = (cell: readonly [number, number], start: Half, enter: Placed['enter']): boolean => {
      const goal = otherHalf(start);
      const out = next.ends === 'on' ? wayOut(cell[0], cell[1], goal) : undefined;
      if (next.ends === 'on' && !out) return false;
      placed.push({ ...next, cell, start, enter, out: out ? { half: goal, dir: out[0] } : null });
      if (place(n + 1)) return true;
      placed.pop();
      return false;
    };
    if (next.from < 0) {
      const cells = Array.from(
        { length: AREA_COLS * AREA_ROWS },
        (_, k) => [k % AREA_COLS, Math.floor(k / AREA_COLS)] as const,
      );
      for (const cell of shuffled(rng, cells))
        for (const start of shuffled<Half>(rng, ['L', 'R']))
          if (put(cell, start, null)) return true;
      return false;
    }
    const from = placed[next.from]!;
    const goal = otherHalf(from.start);
    const strips: Half[] = next.strip === 'goal' ? [goal] : shuffled(rng, ['L', 'R']);
    for (const half of strips)
      for (const [dir, dx, dy] of shuffled(rng, DIRS)) {
        const [x, y] = [from.cell[0] + dx, from.cell[1] + dy];
        if (!touches(dir, half) || !inArea(x, y) || taken(x, y)) continue;
        // Through a side wall one comes in at the near half; up or down, in the same.
        const start: Half = dir === 'e' ? 'L' : dir === 'w' ? 'R' : half;
        if (put([x, y], start, { half, dir })) return true;
      }
    return false;
  };
  return place(0) ? placed : null;
}

// ---------------------------------------------------------------- one room

const BACK: Readonly<Record<Adventure2Side, Adventure2Side>> = { n: 's', s: 'n', e: 'w', w: 'e' };
const doorTile = (dir: Adventure2Side, half: Half): number =>
  dir === 'e' || dir === 'w' ? ROWS / 2 - 1 : half === 'L' ? 2 : COLS - 4;

interface Turned {
  x: boolean;
  y: boolean;
}
const turnSpot = <S extends Adventure2Spot>(spot: S, turn: Turned): S => ({
  ...spot,
  x: turn.x ? COLS - 1 - spot.x : spot.x,
  y: turn.y ? ROWS - 1 - spot.y : spot.y,
});
const turnDir = (dir: Adventure2Side, turn: Turned): Adventure2Side =>
  (dir === 'e' || dir === 'w' ? turn.x : turn.y) ? BACK[dir] : dir;

/** Opens a room's doors in world 0's map; at night a doorway is wall. */
function withDoors(rows: readonly string[], doors: readonly Adventure2Door[]): string[] {
  const map = rows.map((row) => [...row]);
  for (const { side, at } of doors)
    for (const n of [at, at + 1]) {
      if (side === 'e' || side === 'w') map[n]![side === 'e' ? COLS - 1 : 0] = '.';
      else map[side === 's' ? ROWS - 1 : 0]![n] = '.';
    }
  return map.map((row) => row.join(''));
}

function fit(
  draft: Draft,
  turn: Turned,
  here: Placed,
  kind: Adventure2Kind,
  doors: readonly Adventure2Door[],
  hub: number,
  idea: Adventure2Idea,
): Adventure2Room {
  const rows = (grid: readonly string[]) => {
    const tall = turn.y ? [...grid].reverse() : [...grid];
    return turn.x ? tall.map((row) => [...row].reverse().join('')) : tall;
  };
  const spots = <S extends Adventure2Spot>(list: readonly S[]) =>
    list.map((q) => turnSpot(q, turn));
  const column = here.start === 'L' ? START_COL - 1 : COLS - START_COL;
  const row = here.enter?.dir === 's' ? 2 : here.enter?.dir === 'n' ? ROWS - 3 : ROWS / 2 - 1;
  const goal = { x: GOAL_COL, y: 5 };
  const ends = here.ends;
  const item: Adventure2Item | undefined = draft.item
    ? { ...turnSpot(draft.item, turn), what: 'tool' }
    : ends === 'shard' || ends === 'treasure'
      ? { ...turnSpot(goal, turn), what: ends }
      : undefined;
  return {
    kind,
    cell: here.cell,
    worlds: [
      withDoors(rows(draft.day.text()), doors),
      ...(idea === 'worlds' ? [rows(draft.night.text())] : []),
    ],
    start: { x: column, y: row },
    doors,
    ...(draft.bars ? { bars: draft.bars } : {}),
    pools: spots(draft.pools),
    stones: spots(draft.stones),
    ...(idea === 'hook' ? { posts: spots(draft.posts), rings: spots(draft.rings) } : {}),
    plates: spots(draft.plates),
    foes: spots(draft.foes),
    turrets: spots(draft.turrets).map((q) => ({ ...q, dir: turnDir(q.dir, turn) })),
    hearts: spots(draft.hearts),
    ...(item ? { item } : {}),
    ...(ends === 'shard' || ends === 'treasure'
      ? {
          back: {
            ...turnSpot({ x: GOAL_COL, y: 10 }, turn),
            to: ends === 'shard' ? hub : here.from,
          },
        }
      : {}),
    ...(draft.guardian ? { guardian: turnSpot(draft.guardian, turn) } : {}),
  };
}

/** The fewest crossings that make a room of a kind worth its name. */
const LEAST_CROSSINGS: Readonly<Partial<Record<Adventure2Kind, number>>> = {
  weave: 4,
  zipper: 3,
};
const FIGHTS: readonly Adventure2Kind[] = ['both', 'shield', 'yank'];

export interface Checked {
  ok: boolean;
  /** Why not, for a test or a log. */
  why?: string;
  way?: Way | HookWay;
}

/** Whether the hero has the tool when they first come into a room. The other
 * world has pools that lead there till it is found, at the end of the first
 * area; the hook lies in the very first room. */
export const hasToolIn = (idea: Adventure2Idea, area: number, room: number): boolean =>
  area > 0 || (idea === 'hook' && room > 0);

/** The fewest throws that make a room of a kind worth its name, by area. */
const LEAST_THROWS: Readonly<Partial<Record<Adventure2Kind, readonly number[]>>> = {
  gift: [2, 2, 2],
  gaps: [2, 2, 3],
  isles: [3, 4, 5],
  leap: [4, 4, 5],
  fill: [2, 3, 4],
  weight: [2, 3, 3],
};

/** Whether the guardian, three tiles wide, gets from its place to all but the
 * odd corner of the arena: no place in it is safe for long. */
function roams(room: Adventure2Room): boolean {
  const fits = (x: number, y: number) => {
    for (let j = -1; j <= 1; j++)
      for (let i = -1; i <= 1; i++) {
        const solid = room.posts?.some((q) => q.x === x + i && q.y === y + j);
        if (solid || isRim(x + i, y + j) || tileAt(room, 0, x + i, y + j) !== '.') return false;
      }
    return true;
  };
  const { x, y } = room.guardian!;
  if (!fits(x, y)) return false;
  const queue = [{ x, y }];
  const seen = new Set([`${x},${y}`]);
  for (const q of queue)
    for (const [dx, dy] of Object.values(WAYS)) {
      const next = { x: q.x + dx, y: q.y + dy };
      const key = `${next.x},${next.y}`;
      if (seen.has(key) || !fits(next.x, next.y)) continue;
      seen.add(key);
      queue.push(next);
    }
  let all = 0;
  for (let n = 0; n < COLS * ROWS; n++) if (fits(n % COLS, Math.floor(n / COLS))) all++;
  return seen.size > all * 0.9;
}

function checkHookRoom(room: Adventure2Room, tool: boolean): Checked {
  const no = (why: string): Checked => ({ ok: false, why });
  const { posts = [], rings = [], doors } = room;
  const tile = (q: Adventure2Spot) => tileAt(room, 0, q.x, q.y);
  const taken = [...posts, ...room.stones];
  const loose = [...room.plates, room.item, room.back, room.start].filter((q) => !!q);
  if (![...taken, ...loose, ...room.foes, ...room.hearts].every((q) => tile(q) === '.'))
    return no('a thing off the floor');
  const spots = [...taken, ...loose, ...room.foes].map((q) => `${q.x},${q.y}`);
  if (new Set(spots).size < spots.length) return no('two things in one place');
  if (rings.some((q) => !isRim(q.x, q.y))) return no('a ring off the wall');
  if (room.bars === 'rings' && !rings.length) return no('no ring for its bars');
  // Whichever way one comes in, there is a way on, and to every door off it. Not
  // back to where one came from: setting the room right does that.
  const inside = (n: number) => {
    const door = doors[n]!;
    const [dx, dy] = WAYS[door.side];
    const [first] = doorTiles(door);
    return { x: first!.x - dx, y: first!.y - dy };
  };
  const on = doors.findIndex((door) => door.on);
  const by = (n: number) =>
    Math.abs(inside(n).x - room.start.x) + Math.abs(inside(n).y - room.start.y) < 4;
  for (let from = 0; from < doors.length && doors.length > 2; from++)
    for (let to = 0; to < doors.length; to++) {
      if (from === to || from === on || by(to)) continue;
      if (doors[to]!.barred && room.bars === 'shards') continue;
      if (!findHookWay(room, { tool: true, to: { door: to }, from: inside(from) }))
        return no(`no way from door ${from} to door ${to}`);
    }
  if (room.kind === 'guardian') {
    if (!tool || !room.guardian) return no('a guardian without its place, or no hook');
    return roams(room) ? { ok: true } : no('the guardian cannot get about');
  }
  if (room.kind === 'hub') {
    if (doors.length && !findHookWay(room, { tool, to: { door: 0 } })) return no('no way in');
    const next = doors.findIndex((door) => !door.barred);
    return findHookWay(room, { hooking: false, to: { door: next } }) && doors.length < 3
      ? no('it can be done without the hook')
      : { ok: true };
  }
  const ending = room.back ? room.item! : null;
  const to = ending ? { x: ending.x, y: ending.y, barred: !!room.bars } : { door: on };
  const stands = new Set<number>();
  const way = findHookWay(room, { tool, to });
  if (!way) return no('no way through');
  if (findHookWay(room, { hooking: false, to })) return no('it can be done without the hook');
  if (room.foes.length) {
    findHookWay(room, { tool, to: { x: 0, y: 0 }, stood: (n) => stands.add(n), most: 4000 });
    if (!room.foes.every((foe) => canHook(room, stands, foe))) return no('a foe out of reach');
  }
  if (FIGHTS.includes(room.kind)) return { ok: true, way };
  return way.steps.length > 130 ? no('too long') : { ok: true, way };
}

/** Whether a room holds up, for a hero who comes in with the tool or without. */
export function checkRoom(room: Adventure2Room, tool: boolean, law: Adventure2Law): Checked {
  if (room.worlds.length < 2) return checkHookRoom(room, tool);
  const no = (why: string): Checked => ({ ok: false, why });
  const floor = (w: Adventure2World) => (q: Adventure2Spot) => tileAt(room, w, q.x, q.y) === '.';
  const things = [...room.pools, ...room.plates, room.item, room.back, room.start].filter(
    (q) => !!q,
  );
  if (!things.every((q) => floor(0)(q) && floor(1)(q))) return no('a thing off the floor');
  if (![...room.foes, ...room.hearts].every((q) => floor(q.w)(q))) return no('a foe off the floor');
  if (!room.stones.every(floor(0))) return no('a stone off the floor');
  if (room.kind === 'guardian') {
    const spot = room.guardian;
    if (!spot || !tool) return no('a guardian without its place, or a hero without the tool');
    return findWay(room, { tool, to: spot }) ? { ok: true } : no('the guardian is walled off');
  }
  if (room.kind === 'hub') {
    for (let door = 0; door < room.doors.length; door++) {
      if (room.doors[door]!.barred) continue;
      if (!findWay(room, { tool, to: { door } })) return no(`no way to door ${door}`);
    }
    return { ok: true };
  }
  // The way on, or in a dead end its item, kept by any bars there are.
  const ending = room.back ? room.item! : null;
  const to = ending
    ? { x: ending.x, y: ending.y, barred: !!room.bars }
    : { door: room.doors.findIndex((door) => door.on) };
  const way = findWay(room, { tool, to });
  if (!way) return no('no way through');
  const fight = FIGHTS.includes(room.kind);
  if (fight) {
    for (const foe of room.foes)
      if (!findWay(room, { tool, to: { x: foe.x, y: foe.y, w: foe.w } }))
        return no('a foe that cannot be reached');
    if (!room.foes.some((foe) => foe.w === 1)) return no('no foe in the other world');
  } else {
    if (findWay(room, { crossing: false, to })) return no('it can be done without crossing');
    const least = LEAST_CROSSINGS[room.kind] ?? 2;
    if (way.crossings < least) return no(`only ${way.crossings} crossings`);
    if (way.steps.length < 28) return no('too short');
  }
  if (way.steps.length > 170) return no('too long');
  if (law === 'breath' && way.longestStay > BREATH_TILES) return no('too long without air');
  return { ok: true, way };
}

// ---------------------------------------------------------------- the areas

const POOL_KINDS: readonly Adventure2Kind[] = ['weave', 'stone', 'plate', 'bridge'];
const TOOL_KINDS: readonly Adventure2Kind[] = ['step', 'zipper', 'stone', 'plate', 'weave'];
/** Of the first area, and of the others. */
const HOOK_KINDS: readonly (readonly Adventure2Kind[])[] = [
  ['gaps', 'isles', 'fill', 'weight'],
  ['isles', 'leap', 'fill', 'weight', 'gaps'],
];

/** Which kind of room stands where, by area. Fights and puzzles take turns, and
 * no kind comes twice in an area while another is left. */
function dealKinds(
  rng: Rng,
  area: number,
  plan: readonly Planned[],
  idea: Adventure2Idea,
): Adventure2Kind[] {
  const hook = idea === 'hook';
  const kinds = hook ? HOOK_KINDS[area ? 1 : 0]! : area ? TOOL_KINDS : POOL_KINDS;
  const fight: Adventure2Kind = hook ? 'yank' : 'both';
  const puzzles = shuffled(rng, kinds);
  const fights = shuffled<Adventure2Kind>(rng, area ? ['shield', fight] : [fight]);
  // The tool's first room asks for nothing but the tool.
  if (area === 1 && !hook)
    puzzles.unshift(...puzzles.splice(puzzles.indexOf(rng.pick(['step', 'zipper'])), 1));
  const deal = (n: number): Adventure2Kind => {
    const from = n % 2 && fights.length ? fights : puzzles;
    return from.shift() ?? rng.pick(kinds);
  };
  let turn = 0;
  return plan.map(({ ends, hub }, n) => {
    if (hub) return 'hub';
    if (ends === 'on' && area === 0 && !hook) return 'gift';
    if (ends === 'on' && area === 2) return 'guardian';
    if (n === 0 && area === 0) return hook ? 'gift' : 'wall';
    // A treasure is worth a puzzle, not a fight.
    return deal(ends === 'treasure' ? 0 : turn++);
  });
}

function makeRoom(
  rng: Rng,
  kind: Adventure2Kind,
  here: Placed,
  doors: readonly Adventure2Door[],
  area: number,
  law: Adventure2Law,
  hub: number,
  idea: Adventure2Idea,
  ix: number,
  tries: number,
): Adventure2Room | string {
  const tool = hasToolIn(idea, area, ix);
  const last: string[] = [];
  const least = idea === 'hook' ? (LEAST_THROWS[kind]?.[area] ?? 0) : 0;
  for (let n = 0; n < tries; n++) {
    const turn = { x: here.start === 'R', y: rng.chance(0.5) };
    const draft = drawRoom(idea, kind, { rng, level: area, tool });
    const room = fit(draft, turn, here, kind, doors, hub, idea);
    const { ok, why, way } = checkRoom(room, tool, law);
    if (ok && way && 'throws' in way && way.throws < least) last.push('too few throws');
    else if (ok) return room;
    else last.push(why!);
  }
  return `no ${kind} room held up in ${tries} tries: ${[...new Set(last)].join('; ')}`;
}

/** What takes the place of a hook's room that will not come out, as a crate's
 * may not where it needs three doors: drops to cross always do. */
const INSTEAD: readonly Adventure2Kind[] = ['gaps', 'yank'];
const FEW_TRIES = 50;

function makeArea(
  rng: Rng,
  area: number,
  plan: readonly Planned[],
  law: Adventure2Law,
  idea: Adventure2Idea,
) {
  let placed: Placed[] | null = null;
  for (let n = 0; n < 60 && !placed; n++) placed = layOut(rng, plan);
  if (!placed) throw new Error('the rooms could not be laid out');
  const kinds = dealKinds(rng, area, plan, idea);
  const hub = plan.findIndex((planned) => planned.hub);
  const make = (here: Placed, n: number, kind: Adventure2Kind, tries: number) => {
    const doors: Adventure2Door[] = [];
    const onward = (yes: boolean) =>
      yes ? { on: true as const, ...(BARRED.has(kind) ? { barred: true as const } : {}) } : {};
    if (here.enter) {
      const side = BACK[here.enter.dir];
      doors.push({ side, at: doorTile(side, here.enter.half), to: here.from });
    }
    placed!.forEach((other, to) => {
      if (other.from !== n || !other.enter) return;
      const { dir, half } = other.enter;
      doors.push({ side: dir, at: doorTile(dir, half), to, ...onward(other.strip === 'goal') });
    });
    if (here.out && kind !== 'guardian') {
      const { dir, half } = here.out;
      doors.push({ side: dir, at: doorTile(dir, half), to: -1, ...onward(true) });
    }
    return makeRoom(rng, kind, here, doors, area, law, hub, idea, n, tries);
  };
  return placed.map((here, n): Adventure2Room => {
    const kind = kinds[n]!;
    const others = idea === 'hook' && HOOK_KINDS[1]!.includes(kind) ? INSTEAD : [];
    let made: Adventure2Room | string = '';
    if (others.length) made = make(here, n, kind, FEW_TRIES);
    for (const next of others.length ? others : [kind])
      if (typeof made === 'string') made = make(here, n, next, TRIES);
    if (typeof made === 'string') throw new Error(made);
    return made;
  });
}
const BARRED: ReadonlySet<Adventure2Kind> = new Set([
  'both',
  'shield',
  'plate',
  'hub',
  'yank',
  'weight',
  'leap',
]);

/** A game's three areas, the same ones for the same seed. */
export function makeDungeon(
  seed: number,
  law: Adventure2Law,
  idea: Adventure2Idea = 'worlds',
): Adventure2Room[][] {
  const rng = new Rng(seed ^ 0x2a7f31);
  const forked = rng.pick([1, 2]);
  return [0, 1, 2].map((area) =>
    makeArea(rng.fork(area), area, rng.pick(area === forked ? FORKS : LINES), law, idea),
  );
}

/** About how long the areas take to play, thinking and fighting included. */
export function dungeonSeconds(areas: readonly (readonly Adventure2Room[])[]): number {
  let seconds = 0;
  for (const rooms of areas)
    for (const room of rooms) {
      seconds += room.guardian ? 60 : 16 + room.foes.length * 3 + room.stones.length * 12;
    }
  return Math.round(seconds);
}
