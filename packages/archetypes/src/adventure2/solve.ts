// The proof that a room works: finds a way through it by the game's own rules,
// on whole tiles, with fights taken as won. Asked twice of every room that is
// made: there must be a way with crossing between the worlds, and none without.
import {
  ADVENTURE2_COLS as COLS,
  ADVENTURE2_ROWS as ROWS,
  type Adventure2Room,
  type Adventure2World,
} from '@sparkade/shared';
import { doorAt, isRim, tileAt, tileId } from './tiles';

export type Step =
  | { do: 'walk'; x: number; y: number; w: Adventure2World }
  | { do: 'push'; dx: number; dy: number }
  | { do: 'cross'; w: Adventure2World };

export interface Way {
  steps: Step[];
  /** Times the hero crosses over. */
  crossings: number;
  /** The most tiles walked in world 1 without coming back. */
  longestStay: number;
}

export interface Question {
  /** Whether the hero can cross at all: false asks whether the room needs it. */
  crossing?: boolean;
  /** Whether the hero has the tool when they come in. */
  tool?: boolean;
  /** Where they are going: the door they leave by, or a tile of a world (of
   * world 0, when none is given), `barred` when what lies there waits for the
   * room's bars to lift. */
  to: { door: number } | { x: number; y: number; w?: Adventure2World; barred?: boolean };
  from?: { x: number; y: number; w: Adventure2World; stones?: readonly Spot[]; filled?: number[] };
  /** Gives up, as if there were no way, after looking at this many states. */
  most?: number;
}
type Spot = { x: number; y: number };

const FOUR = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

export function findWay(room: Adventure2Room, ask: Question): Way | null {
  const { crossing = true, most = 700_000 } = ask;
  const start = ask.from ?? { ...room.start, w: 0 as Adventure2World };
  const cells = COLS * ROWS;
  // One room's fixed tiles, looked up once.
  const wall = [0, 1].map((w) =>
    Uint8Array.from({ length: cells }, (_, n) =>
      tileAt(room, w as Adventure2World, n % COLS, Math.floor(n / COLS)) === '#' ? 1 : 0,
    ),
  );
  const drop = [0, 1].map((w) =>
    Uint8Array.from({ length: cells }, (_, n) =>
      tileAt(room, w as Adventure2World, n % COLS, Math.floor(n / COLS)) === '~' ? 1 : 0,
    ),
  );
  const pools = new Set(room.pools.map((q) => tileId(q.x, q.y)));
  const plates = new Set(room.plates.map((q) => tileId(q.x, q.y)));
  const toolAt = room.item?.what === 'tool' ? tileId(room.item.x, room.item.y) : -1;
  // Foes of world 1 cannot be reached, so never beaten, without crossing. Shards
  // are never this room's own business.
  const foesFall = crossing || room.foes.every((foe) => foe.w === 0);
  const exit = 'door' in ask.to ? room.doors[ask.to.door]! : null;
  const goal = 'door' in ask.to ? -1 : tileId(ask.to.x, ask.to.y);
  const goalWorld = 'door' in ask.to ? 0 : (ask.to.w ?? 0);
  const waits = 'door' in ask.to ? false : !!ask.to.barred;

  interface State {
    p: number;
    w: Adventure2World;
    tool: boolean;
    stones: number[];
    filled: number[];
    from: State | null;
    step: Step | null;
  }
  const key = (s: State): string =>
    `${s.p},${s.w}${s.tool ? 't' : ''}|${s.stones.join()}|${s.filled.join()}`;
  const first: State = {
    p: tileId(start.x, start.y),
    w: start.w,
    tool: !!ask.tool,
    stones: (ask.from?.stones ?? room.stones).map((q) => tileId(q.x, q.y)).sort((a, b) => a - b),
    filled: [...(ask.from?.filled ?? [])].sort((a, b) => a - b),
    from: null,
    step: null,
  };
  const open = (s: State): boolean => {
    if (!room.bars) return true;
    if (room.bars === 'foes') return foesFall;
    if (room.bars === 'plates') return [...plates].every((q) => s.stones.includes(q));
    return false;
  };
  const stops = (s: State, w: Adventure2World, n: number): boolean =>
    wall[w]![n] === 1 || (drop[w]![n] === 1 && !s.filled.includes(n));
  const doorOf = (n: number) => {
    const x = n % COLS;
    const y = Math.floor(n / COLS);
    return isRim(x, y) ? doorAt(room, x, y) : undefined;
  };

  const seen = new Set([key(first)]);
  const queue: State[] = [first];
  const add = (s: State) => {
    if (toolAt === s.p && crossing) s.tool = true;
    const k = key(s);
    if (seen.has(k)) return;
    seen.add(k);
    queue.push(s);
  };
  for (let q = 0; q < queue.length && q < most; q++) {
    const s = queue[q]!;
    if (exit ? doorOf(s.p) === exit : s.p === goal && s.w === goalWorld && (!waits || open(s)))
      return wayTo(s);
    const x = s.p % COLS;
    const y = Math.floor(s.p / COLS);
    for (const [dx, dy] of FOUR) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) continue;
      const n = tileId(nx, ny);
      const stone = s.stones.indexOf(n);
      if (stone >= 0) {
        const onto = tileId(nx + dx, ny + dy);
        if (isRim(nx + dx, ny + dy) || wall[s.w]![onto] || s.stones.includes(onto)) continue;
        const falls = drop[s.w]![onto] === 1 && !s.filled.includes(onto);
        const stones = s.stones.filter((_, i) => i !== stone);
        if (!falls) stones.push(onto);
        add({
          ...s,
          stones: stones.sort((a, b) => a - b),
          filled: falls ? [...s.filled, onto].sort((a, b) => a - b) : s.filled,
          from: s,
          step: { do: 'push', dx, dy },
        });
        continue;
      }
      if (stops(s, s.w, n)) continue;
      const door = doorOf(n);
      if (door?.barred && !open(s)) continue;
      const w: Adventure2World =
        crossing && pools.has(n) && !stops(s, s.w ? 0 : 1, n) ? (s.w ? 0 : 1) : s.w;
      add({ ...s, p: n, w, from: s, step: { do: 'walk', x: nx, y: ny, w } });
    }
    if (!s.tool || !crossing) continue;
    const other: Adventure2World = s.w ? 0 : 1;
    if (!stops(s, other, s.p) && !s.stones.includes(s.p))
      add({ ...s, w: other, from: s, step: { do: 'cross', w: other } });
  }
  return null;

  function wayTo(end: State): Way {
    const steps: Step[] = [];
    for (let s: State | null = end; s?.step; s = s.from) steps.push(s.step);
    steps.reverse();
    let w: Adventure2World = start.w;
    let crossings = 0;
    let stay = 0;
    let longestStay = 0;
    for (const step of steps) {
      if (w === 1) longestStay = Math.max(longestStay, ++stay);
      else stay = 0;
      if (step.do === 'push' || step.w === w) continue;
      crossings++;
      w = step.w;
    }
    return { steps, crossings, longestStay };
  }
}
