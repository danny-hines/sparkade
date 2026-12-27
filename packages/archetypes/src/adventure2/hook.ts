// What the hook catches and where it sets the hero down. The rules (./hook-sim.ts)
// and the proof (./hook-solve.ts) both ask here, so that they never disagree.
import {
  ADVENTURE2_COLS as COLS,
  ADVENTURE2_ROWS as ROWS,
  type Adventure2Room,
  type Adventure2Spot,
} from '@sparkade/shared';
import { T, at, cell, tileAt, tileId } from './tiles';

/** How far it is thrown, in world units. */
export const HOOK_REACH = 138;
/** Half the hero's box. */
export const HERO = 6;

interface Place {
  x: number;
  y: number;
}
/** Something a hook can take hold of, at a place in the room. */
export interface Hold<What = unknown> extends Place {
  kind: 'post' | 'ring' | 'crate' | 'foe' | 'guardian';
  /** Its tile, for what is built in or stands on one. */
  tile?: Adventure2Spot;
  what?: What;
}

const angle = (from: number, to: number): number =>
  Math.abs(Math.atan2(Math.sin(to - from), Math.cos(to - from)));

/** How far to the side of its aim it still catches: enough that some one of the
 * eight ways to throw catches whatever is in reach. */
const LEAN = 0.5;

/** What of `holds` a hook thrown from a place toward `aim` catches: of those
 * near enough to that line, with nothing solid before them, the one it fits
 * best. `stops` says whether a tile stops it. With `sure`, only what it catches
 * from a little to every side as well: a proof should not ask for more care than
 * a player takes. */
export function caught<What>(
  from: Place,
  aim: Place,
  holds: Iterable<Hold<What>>,
  stops: (x: number, y: number) => boolean,
  sure = false,
): Hold<What> | null {
  const a = Math.atan2(aim.y, aim.x);
  let best: Hold<What> | null = null;
  let least = Infinity;
  for (const hold of holds) {
    const [dx, dy] = [hold.x - from.x, hold.y - from.y];
    const far = Math.hypot(dx, dy);
    if (far > HOOK_REACH || far < 10) continue;
    // A post one already stands at is no way anywhere.
    if (hold.kind === 'post' && far <= 24) continue;
    if (hold.kind === 'crate') {
      // It comes along its row or its column, to someone who stands in it.
      const [wide, tall] = [Math.abs(dx), Math.abs(dy)];
      if (Math.min(wide, tall) >= 9 || Math.max(wide, tall) <= 20) continue;
    }
    const off = angle(a, Math.atan2(dy, dx));
    if (off > LEAN) continue;
    const score = off * 90 + far * 0.5;
    if (score >= least || !open(from, hold, stops)) continue;
    least = score;
    best = hold;
  }
  if (!best || !sure) return best;
  const [dx, dy] = [best.x - from.x, best.y - from.y];
  const far = Math.hypot(dx, dy);
  if (far > HOOK_REACH - 8 || angle(a, Math.atan2(dy, dx)) > LEAN - 0.09) return null;
  for (const s of [-3, 3]) {
    const side = { x: from.x - (dy / far) * s, y: from.y + (dx / far) * s };
    if (!open(side, best, stops)) return null;
  }
  return best;
}

/** Nothing solid between a place and a hold, but for the hold's own tile. */
function open(from: Place, hold: Hold, stops: (x: number, y: number) => boolean): boolean {
  const n = Math.ceil(Math.hypot(hold.x - from.x, hold.y - from.y) / 4);
  for (let i = 1; i < n; i++) {
    const x = cell(from.x + ((hold.x - from.x) * i) / n);
    const y = cell(from.y + ((hold.y - from.y) * i) / n);
    if (hold.tile?.x === x && hold.tile.y === y) return true;
    if (stops(x, y)) return false;
  }
  return true;
}

const LEANS = [0, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2, 1.6, -1.6, 2.2, -2.2, Math.PI];
/** Where a pull to a post sets the hero down: beside it, on the side they come
 * from if there is ground. `free` says whether the hero fits at a place. */
export function berth(
  from: Place,
  post: Adventure2Spot,
  free: (x: number, y: number) => boolean,
): Place | null {
  const [px, py] = [at(post.x), at(post.y)];
  const a = Math.atan2(from.y - py, from.x - px);
  for (const lean of LEANS)
    for (let d = 14; d < 24; d += 2) {
      const x = px + Math.cos(a + lean) * d;
      const y = py + Math.sin(a + lean) * d;
      if (free(x, y)) return { x, y };
    }
  return null;
}

/** The way a crate comes that is pulled from a place. */
export function pullWay(crate: Adventure2Spot, from: Place): readonly [number, number] {
  const [dx, dy] = [from.x - at(crate.x), from.y - at(crate.y)];
  return Math.abs(dx) > Math.abs(dy) ? [Math.sign(dx), 0] : [0, Math.sign(dy)];
}
/** Whether a crate on a tile would stand on whoever is at a place. */
export const onHero = (x: number, y: number, hero: Place): boolean =>
  Math.abs(at(x) - hero.x) < T / 2 + HERO - 1 && Math.abs(at(y) - hero.y) < T / 2 + HERO - 1;

/** Which piece of ground each tile belongs to, or -1: tiles joined side to side,
 * with drops and walls between one piece and the next. */
export function isles(room: Adventure2Room): Int8Array {
  const ids = new Int8Array(COLS * ROWS).fill(-1);
  let next = 0;
  for (let n = 0; n < ids.length; n++) {
    if (ids[n]! >= 0 || tileAt(room, 0, n % COLS, Math.floor(n / COLS)) !== '.') continue;
    const queue = [n];
    ids[n] = next;
    for (const q of queue)
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const [x, y] = [(q % COLS) + dx, Math.floor(q / COLS) + dy];
        if (tileAt(room, 0, x, y) !== '.' || ids[tileId(x, y)]! >= 0) continue;
        ids[tileId(x, y)] = next;
        queue.push(tileId(x, y));
      }
    next++;
  }
  return ids;
}
