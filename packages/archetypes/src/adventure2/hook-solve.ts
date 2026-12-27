// The proof that a room of a hook's game works, as ./solve.ts is for two worlds:
// a way through it by the game's own rules, on whole tiles, with fights taken as
// won. There must be one with the hook, and none without.
import {
  ADVENTURE2_COLS as COLS,
  ADVENTURE2_ROWS as ROWS,
  type Adventure2Room,
  type Adventure2Spot,
} from '@sparkade/shared';
import { HERO, berth, caught, onHero, pullWay, type Hold } from './hook';
import { at, cell, doorAt, isRim, tileAt, tileId } from './tiles';

export type HookStep =
  | { do: 'walk'; x: number; y: number; w: 0 }
  /** Throws the hook toward `dx`, `dy`, and ends up at `x`, `y`. */
  | { do: 'hook'; dx: number; dy: number; kind: Hold['kind']; x: number; y: number };

export interface HookWay {
  steps: HookStep[];
  /** Times the hook is thrown. */
  throws: number;
}
export interface HookQuestion {
  /** Whether the hero has the hook when they come in. */
  tool?: boolean;
  /** False asks whether the room can be done without ever throwing it. */
  hooking?: boolean;
  /** Where they are going: a door; a tile, `barred` when what lies there waits
   * for the room's bars to lift; or any tile that will do. */
  to:
    | { door: number }
    | { x: number; y: number; barred?: boolean }
    | { any: (x: number, y: number) => boolean };
  from?: {
    x: number;
    y: number;
    stones?: readonly Adventure2Spot[];
    filled?: readonly number[];
    pulled?: Iterable<number>;
  };
  /** Gives up, as if there were no way, after looking at this many states. */
  most?: number;
  /** Told every tile the hero gets to while looking. */
  stood?: (tile: number) => void;
}

const FOUR = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;
export const EIGHT = [...FOUR, [1, 1], [1, -1], [-1, 1], [-1, -1]] as const;

interface State {
  p: number;
  tool: boolean;
  crates: number[];
  filled: number[];
  /** The rings that were pulled, a bit each. */
  rings: number;
  from: State | null;
  step: HookStep | null;
}
const inOrder = (list: number[]): number[] => list.sort((a, b) => a - b);
const spotOf = (n: number): Adventure2Spot => ({ x: n % COLS, y: Math.floor(n / COLS) });

export function findHookWay(room: Adventure2Room, ask: HookQuestion): HookWay | null {
  const { hooking = true, most = 30_000 } = ask;
  const { posts = [], rings = [] } = room;
  const tiles = Array.from({ length: COLS * ROWS }, (_, n) =>
    tileAt(room, 0, n % COLS, Math.floor(n / COLS)),
  );
  const isPost = new Uint8Array(COLS * ROWS);
  for (const q of posts) isPost[tileId(q.x, q.y)] = 1;
  const plates = room.plates.map((q) => tileId(q.x, q.y));
  const toolAt = room.item?.what === 'tool' ? tileId(room.item.x, room.item.y) : -1;
  const exit = 'door' in ask.to ? room.doors[ask.to.door]! : null;
  const { any } = 'any' in ask.to ? ask.to : { any: null };
  const goal = 'x' in ask.to ? tileId(ask.to.x, ask.to.y) : -1;
  const waits = 'x' in ask.to && !!ask.to.barred;
  const postHolds: Hold[] = posts.map((tile) => ({
    kind: 'post',
    x: at(tile.x),
    y: at(tile.y),
    tile,
  }));

  const start = ask.from ?? room.start;
  const first: State = {
    p: tileId(start.x, start.y),
    tool: !!ask.tool && hooking,
    crates: inOrder((ask.from?.stones ?? room.stones).map((q) => tileId(q.x, q.y))),
    filled: inOrder([...(ask.from?.filled ?? [])]),
    rings: [...(ask.from?.pulled ?? [])].reduce((all, n) => all | (1 << n), 0),
    from: null,
    step: null,
  };
  const key = (s: State): string =>
    `${s.p}${s.tool ? 't' : ''}|${s.crates.join()}|${s.filled.join()}|${s.rings}`;

  const open = (s: State): boolean => {
    if (!room.bars) return true;
    // An archer stands out of reach, and a shield turns every blow.
    if (room.bars === 'foes') return hooking;
    if (room.bars === 'plates') return plates.every((q) => s.crates.includes(q));
    if (room.bars === 'rings') return s.rings === (1 << rings.length) - 1;
    return false;
  };
  const solid = (s: State, n: number): boolean =>
    tiles[n] === '#' || isPost[n] === 1 || s.crates.includes(n);
  const drop = (s: State, n: number): boolean => tiles[n] === '~' && !s.filled.includes(n);
  /** What stops the hero: `stops` of the rules, for whole tiles. */
  const shut = (s: State, x: number, y: number): boolean => {
    if (x < 0 || y < 0 || x >= COLS || y >= ROWS) return true;
    const n = tileId(x, y);
    if (solid(s, n) || drop(s, n)) return true;
    if (!isRim(x, y)) return false;
    const door = doorAt(room, x, y);
    return !door || (!!door.barred && !open(s));
  };
  const hookStops = (s: State) => (x: number, y: number) => isRim(x, y) || solid(s, tileId(x, y));

  const seen = new Set([key(first)]);
  const queue: State[] = [first];
  const add = (s: State) => {
    if (toolAt === s.p && hooking) s.tool = true;
    const k = key(s);
    if (seen.has(k)) return;
    seen.add(k);
    queue.push(s);
  };
  /** Pulls a crate till something is in its way, or a drop takes it. */
  const haul = (s: State, crate: number, hero: { x: number; y: number }): State => {
    const [dx, dy] = pullWay(spotOf(crate), hero);
    const others = s.crates.filter((n) => n !== crate);
    let { x, y } = spotOf(crate);
    for (;;) {
      const [nx, ny] = [x + dx, y + dy];
      const n = tileId(nx, ny);
      if (isRim(nx, ny) || onHero(nx, ny, hero) || tiles[n] === '#' || isPost[n]) break;
      if (others.includes(n)) break;
      [x, y] = [nx, ny];
      if (drop(s, n)) return { ...s, crates: others, filled: inOrder([...s.filled, n]) };
    }
    return { ...s, crates: inOrder([...others, tileId(x, y)]) };
  };
  const throwFrom = (s: State): void => {
    const here = spotOf(s.p);
    const hero = { x: at(here.x), y: at(here.y) };
    const holds: Hold[] = [
      ...postHolds,
      ...rings.flatMap((tile, n): Hold[] =>
        s.rings & (1 << n) ? [] : [{ kind: 'ring', x: at(tile.x), y: at(tile.y), tile, what: n }],
      ),
      ...s.crates.map((n): Hold => {
        const tile = spotOf(n);
        return { kind: 'crate', x: at(tile.x), y: at(tile.y), tile, what: n };
      }),
    ];
    for (const [dx, dy] of EIGHT) {
      const hold = caught(hero, { x: dx, y: dy }, holds, hookStops(s), true);
      if (!hold) continue;
      const step = (x = here.x, y = here.y): HookStep => ({
        do: 'hook',
        dx,
        dy,
        kind: hold.kind,
        x,
        y,
      });
      if (hold.kind === 'ring')
        add({ ...s, rings: s.rings | (1 << (hold.what as number)), from: s, step: step() });
      else if (hold.kind === 'crate')
        add({ ...haul(s, hold.what as number, hero), from: s, step: step() });
      else {
        const land = berth(hero, hold.tile!, (x, y) => {
          for (let ty = cell(y - HERO); ty <= cell(y + HERO - 0.01); ty++)
            for (let tx = cell(x - HERO); tx <= cell(x + HERO - 0.01); tx++)
              if (shut(s, tx, ty)) return false;
          return true;
        });
        if (!land) continue;
        const [x, y] = [cell(land.x), cell(land.y)];
        add({ ...s, p: tileId(x, y), from: s, step: step(x, y) });
      }
    }
  };

  for (let q = 0; q < queue.length && q < most; q++) {
    const s = queue[q]!;
    const { x, y } = spotOf(s.p);
    ask.stood?.(s.p);
    const there = any ? any(x, y) : exit ? doorAt(room, x, y) === exit : s.p === goal;
    if (there && (!waits || open(s))) return wayTo(s);
    for (const [dx, dy] of FOUR) {
      const [nx, ny] = [x + dx, y + dy];
      if (shut(s, nx, ny)) continue;
      add({ ...s, p: tileId(nx, ny), from: s, step: { do: 'walk', x: nx, y: ny, w: 0 } });
    }
    if (s.tool) throwFrom(s);
  }
  return null;

  function wayTo(end: State): HookWay {
    const steps: HookStep[] = [];
    for (let s: State | null = end; s?.step; s = s.from) steps.push(s.step);
    steps.reverse();
    return { steps, throws: steps.filter((step) => step.do === 'hook').length };
  }
}
