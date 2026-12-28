// Gems to gather, for a player who is through with an area before the next one is
// painted (`adventure2.openEarly`): the door they were about to leave by falls
// shut, and until it opens the area's last room has gems all over it, some of
// them where only the game's own idea leads. Nothing hurts there and nothing is
// scored, so whoever plays the finished game later has missed nothing the scores
// count. The rules hold the gems (`Adventure2Sim.hunt`); here is where they lie
// and when it is over.
import { ADVENTURE2_COLS as COLS, type Adventure2World } from '@sparkade/shared';
import { findHookWay } from './hook-solve';
import type { Adventure2Sim, Gem } from './sim';
import { at, cell, isRim, tileId } from './tiles';

/** As many as lie about at once, and how far they are apart at least, in tiles. */
const GEMS = 9;
const APART = 3.5;
/** Rooms with a hook have many states: enough of them for the tiles near by. */
const MOST = 1500;
/** How long it is said that the next area is ready, before the hero goes on. */
const SAID_S = 2.2;

export class TreasureHunt {
  /** How many were taken. */
  count = 0;
  private ready = false;
  private readyT = 0;

  /** `next`: the area that is waited for, and `coming` settles when it is there
   * or is given up on. */
  constructor(
    readonly next: number,
    coming: Promise<void>,
  ) {
    const ready = () => void (this.ready = true);
    coming.then(ready, ready);
  }

  /** The way on is open. */
  get open(): boolean {
    return this.ready;
  }
  /** It is, and the player has been told. */
  get done(): boolean {
    return this.readyT > SAID_S;
  }

  step(dt: number): void {
    if (this.ready) this.readyT += dt;
  }

  /** What the strip under the room says. `name`: the next area's. */
  lines(name: string): readonly [string, string] {
    return this.ready
      ? [`${name} is ready.`, 'On you go!']
      : [`${name} is still being painted.`, `Gather gems while you wait: ${this.count}`];
  }
}

/** Every tile the hero can get to in the room as it stands. */
export function reachable(
  sim: Adventure2Sim,
  hook: boolean,
): { tile: number; w: Adventure2World }[] {
  const { hero, room } = sim;
  const from = { x: cell(hero.x), y: cell(hero.y) };
  if (hook) {
    const tiles = new Set<number>();
    findHookWay(room, {
      tool: true,
      to: { any: () => false },
      from: { ...from, stones: sim.stones, filled: [...sim.filled], pulled: sim.pulled },
      most: MOST,
      stood: (tile) => tiles.add(tile),
    });
    return [...tiles].map((tile) => ({ tile, w: 0 }));
  }
  // Walking, and crossing over wherever there is ground on the other side.
  const seen = new Set<number>();
  const found: { tile: number; w: Adventure2World }[] = [];
  const visit = (x: number, y: number, w: Adventure2World) => {
    const tile = tileId(x, y);
    const key = tile * 2 + w;
    if (seen.has(key) || isRim(x, y) || sim.stops(w, x, y, 'hero')) return;
    seen.add(key);
    found.push({ tile, w });
  };
  visit(from.x, from.y, sim.w);
  for (const { tile, w } of found) {
    const [x, y] = [tile % COLS, Math.floor(tile / COLS)];
    visit(x + 1, y, w);
    visit(x - 1, y, w);
    visit(x, y + 1, w);
    visit(x, y - 1, w);
    visit(x, y, w ? 0 : 1);
  }
  return found;
}

/** Gems for the taking, spread over all the hero can get to. `random`: 0 to 1. */
export function layGems(sim: Adventure2Sim, hook: boolean, random: () => number): Gem[] {
  const spots = reachable(sim, hook)
    .map(({ tile, w }) => ({ x: at(tile % COLS), y: at(Math.floor(tile / COLS)), w }))
    .filter(({ x, y }) => !isRim(cell(x), cell(y)));
  const gems: Gem[] = [];
  const taken = [sim.hero, ...sim.stones.map((stone) => ({ x: at(stone.x), y: at(stone.y) }))];
  // As far apart as they are meant to be while there is room, then closer.
  for (let apart = APART * 16; apart >= 16 && gems.length < GEMS; apart /= 2) {
    const left = [...spots];
    while (left.length && gems.length < GEMS) {
      const [spot] = left.splice(Math.floor(random() * left.length), 1);
      const { x, y } = spot!;
      if ([...taken, ...gems].every((q) => Math.hypot(q.x - x, q.y - y) >= apart)) gems.push(spot!);
    }
  }
  return gems;
}
