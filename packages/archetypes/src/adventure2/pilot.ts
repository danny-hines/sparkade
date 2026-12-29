// Plays adventure2 by its real rules, in two worlds (with the hook: see
// ./hook-pilot.ts): walks the ways the proof finds, fights
// what is near, and fetches what a gate wants. A plain, fairly careful player:
// the library's demos run on it, and the tests use it to show that every made
// game can be finished. It says nothing of whether one is fun.
import type { Adventure2Room } from '@sparkade/shared';
import { Adventure2Sim, type Foe, type SimInput } from './sim';
import { findWay, type Question, type Step } from './solve';
import { at, cell, isRim } from './tiles';

export const STILL: SimInput = { x: 0, y: 0, hit: false, tool: false };
export const sign = (v: number, least = 2) => (Math.abs(v) < least ? 0 : Math.sign(v));

export class Pilot {
  protected plan: Step[] = [];
  private stonesWere = '';
  protected stuck = 0;
  private crossedAt = -9;
  /** A run of keys to see through, before anything else. */
  protected run: Iterator<SimInput, void> | null = null;
  protected was = '';
  /** The way it faces in a fight (see `towards`), and when it last did. */
  private heading = { across: false, at: -9 };
  /** In a fight, till whoever it is with is well away. */
  protected busy = false;
  /** Where it last ran to in the last fight. */
  private fled = STILL;
  /** Backing off from a blow, till it is well out of reach. */
  private backing = false;
  /** Rooms in the order they were first stood in. */
  route: string[] = [];
  lastRoom = '';

  constructor(
    readonly sim: Adventure2Sim,
    protected opts: { treasures?: boolean; crossing?: boolean } = {},
  ) {}

  /** One tick's keys. */
  input(): SimInput {
    const { sim } = this;
    const room = `${sim.area}:${sim.ix}`;
    if (room !== this.lastRoom) {
      this.lastRoom = room;
      this.plan = [];
      if (!this.route.includes(room)) this.route.push(room);
    }
    const p = sim.hero;
    if (p.fallen > 0 || p.knock > 0) {
      this.plan = [];
      this.run = null;
      return STILL;
    }
    const going = this.next();
    if (going) return going;
    if (sim.guardian) return this.fightGuardian();
    const near = this.nearest();
    this.busy = !!near && near.d < (this.busy ? 90 : 62);
    if (near && (this.busy || sim.room.bars === 'foes')) {
      this.plan = [];
      return this.fight(near.foe, near.d);
    }
    // To where the foes of the other world are.
    const far = sim.room.bars === 'foes' ? sim.foes[0] : undefined;
    return this.goOn(far ? { x: cell(far.x), y: cell(far.y), w: far.w } : this.goal()!);
  }

  protected next(): SimInput | null {
    const step = this.run?.next();
    if (step && !step.done) return step.value;
    this.run = null;
    return null;
  }

  protected nearest(): { foe: Foe; d: number } | null {
    const p = this.sim.hero;
    const list = this.sim.foes
      .filter((f) => f.w === this.sim.w)
      .map((foe) => ({ foe, d: Math.hypot(foe.x - p.x, foe.y - p.y) }))
      .sort((a, b) => a.d - b.d);
    return list[0] ?? null;
  }

  /** Straight at something that moves. The way it faces, across or not, is kept
   * till that is well off: else it turns to and fro at every step. */
  protected towards(dx: number, dy: number): { x: number; y: number } {
    const { sim, heading: was } = this;
    const d = Math.hypot(dx, dy);
    if (d < 2) return { x: 0, y: 0 };
    const least = sim.time - was.at > 0.1 ? 0.9 : was.across ? 0.6 : 1.4;
    was.across = Math.abs(dx) >= Math.abs(dy) * least;
    was.at = sim.time;
    const x = was.across
      ? Math.max(Math.abs(dx), Math.abs(dy))
      : Math.min(Math.abs(dx), Math.abs(dy) * 0.8);
    const long = Math.hypot(x, dy);
    return { x: (Math.sign(dx) * x) / long, y: dy / long };
  }

  /** Out of reach of a blow that is coming, and there it waits for it. */
  protected backOff(foe: Foe, d: number): SimInput | null {
    if (foe.state !== 'wind' && foe.state !== 'lunge') {
      this.backing = false;
      return null;
    }
    if (d < 58) this.backing = true;
    else if (d > 66) this.backing = false;
    const { x, y } = this.sim.hero;
    if (this.backing) return { ...STILL, ...this.towards(x - foe.x, y - foe.y) };
    return d < 74 ? STILL : null;
  }

  // ---- getting about

  protected goal(): Question['to'] | null {
    const { sim } = this;
    const { room } = sim;
    if (room.back) {
      if (sim.item) return { x: sim.item.x, y: sim.item.y, barred: !!room.bars };
      return { x: room.back.x, y: room.back.y };
    }
    if (sim.item) return { x: sim.item.x, y: sim.item.y };
    const aside = room.doors.findIndex(
      (door, n) =>
        !door.on &&
        door.to >= 0 &&
        !sim.isDone(door.to) &&
        n > (sim.ix === 0 ? -1 : 0) &&
        (this.opts.treasures || room.kind === 'hub'),
    );
    const on = room.doors.findIndex((door) => door.on);
    return { door: aside >= 0 ? aside : on };
  }

  protected goOn(to: Question['to']): SimInput {
    const { sim } = this;
    const p = sim.hero;
    const here = `${Math.round(p.x)},${Math.round(p.y)},${sim.w}`;
    this.stuck = here === this.was ? this.stuck + 1 : 0;
    this.was = here;
    if (this.stuck > 90) {
      this.plan = [];
      this.stuck = 0;
    }
    if (!this.plan.length) {
      const way = this.find(to);
      if (!way)
        throw new Error(`no way on from ${here} in room ${this.lastRoom} (${sim.room.kind})`);
      this.plan = way;
      this.straighten(way);
      this.stonesWere = this.stones();
    }
    // On to the next step at once: a stop at every tile would start the walk anew.
    for (let step = this.plan[0]; step; step = this.plan[0]) {
      const input = this.take(step);
      if (input) return input;
      this.straighten(this.plan);
    }
    return STILL;
  }

  /** What a step takes, or null when it is done. */
  private take(step: Step): SimInput | null {
    const { sim } = this;
    const p = sim.hero;
    if (step.do === 'cross') {
      if (sim.w === step.w) {
        this.plan.shift();
        return null;
      }
      if (p.crossed > 0) return STILL;
      // Without a stop, as the way goes on over there.
      const on = this.plan[1];
      const way = on?.do === 'walk' && !sim.slick ? this.walkTo(on) : null;
      return { ...(way ?? STILL), tool: true };
    }
    if (step.do === 'push') {
      if (this.stones() !== this.stonesWere) {
        this.stonesWere = this.stones();
        this.plan.shift();
        return null;
      }
      return { ...STILL, x: step.dx, y: step.dy };
    }
    if (this.astray(step)) {
      this.plan = [];
      return STILL;
    }
    const input = this.walkTo(step);
    if (input) return input;
    this.plan.shift();
    if (sim.w !== step.w) this.plan = [];
    return null;
  }

  private sees({ x, y }: { x: number; y: number }, r = 6): boolean {
    return this.sim.clear(this.sim.w, this.sim.hero, { x: at(x), y: at(y) }, 'hero', r);
  }

  /** Too far from the tile it is to go to next, and not in sight of it. */
  protected astray(step: { x: number; y: number }): boolean {
    const { x, y } = this.sim.hero;
    return Math.hypot(at(step.x) - x, at(step.y) - y) > 40 && !this.sees(step);
  }

  /** To the middle of a tile, or out by a door; null once there. */
  protected walkTo(step: { x: number; y: number }, exact = false): SimInput | null {
    const { sim } = this;
    const p = sim.hero;
    const reach = isRim(step.x, step.y) ? 40 : 0;
    const ox = step.x === 0 ? -reach : step.x === 31 ? reach : 0;
    const oy = step.y === 0 ? -reach : step.y === 15 ? reach : 0;
    const [dx, dy] = [at(step.x) + ox - p.x, at(step.y) + oy - p.y];
    const slick = sim.slick;
    const least = slick && !exact ? 3 : 1.4;
    if (Math.abs(dx) < least && Math.abs(dy) < least) return null;
    // Straight there, where nothing is in the way.
    const d = Math.hypot(dx, dy);
    if (!slick && !reach && this.sees(step)) return { ...STILL, x: dx / d, y: dy / d };
    // Else one way at a time, and on ice with an eye to where one will slide to.
    const x = sign(dx - p.vx * sim.glide, least);
    return x ? { ...STILL, x } : { ...STILL, y: sign(dy - p.vy * sim.glide, least) };
  }

  /** Leaves out the tiles of a way that one can walk straight past. */
  protected straighten(way: { do: string; x?: number; y?: number; w?: number }[]): void {
    const { w, slick } = this.sim;
    const walk = (step: (typeof way)[number] | undefined) =>
      step?.do === 'walk' && step.w === w ? { x: step.x!, y: step.y! } : null;
    for (;;) {
      const to = !slick && walk(way[0]) && walk(way[1]);
      if (!to || isRim(to.x, to.y) || !this.sees(to, 7)) return;
      way.shift();
    }
  }

  private stones(): string {
    return this.sim.stones.map((s) => `${s.x},${s.y}`).join(';') + this.sim.filled.size;
  }

  private find(to: Question['to']): Step[] | null {
    const { sim } = this;
    // Foes are gone by now, or not in the way.
    const room: Adventure2Room =
      sim.room.bars === 'plates' || !sim.open() ? sim.room : withoutBars(sim.room);
    return (
      findWay(room, {
        tool: sim.hasTool,
        crossing: this.opts.crossing ?? true,
        to,
        from: {
          x: cell(sim.hero.x),
          y: cell(sim.hero.y),
          w: sim.w,
          stones: sim.stones,
          filled: [...sim.filled],
        },
      })?.steps ?? null
    );
  }

  // ---- fighting

  protected fight(foe: Foe, d: number): SimInput {
    const { sim } = this;
    const p = sim.hero;
    const [dx, dy] = [foe.x - p.x, foe.y - p.y];
    const back = this.backOff(foe, d);
    if (back) return back;
    const seen = sim.clear(sim.w, p, foe, 'hero', 6);
    if (foe.kind === 'shield' && sim.hasTool && d < 60 && seen && p.crossed <= 0) {
      this.run = this.goBehind(foe);
      return this.next() ?? STILL;
    }
    if (d < 30) return { ...STILL, ...this.towards(dx, dy), hit: p.again <= 0 };
    if (seen) return { ...STILL, ...this.towards(dx, dy) };
    const way = this.find({ x: cell(foe.x), y: cell(foe.y), w: foe.w });
    const step = this.nextStep(way);
    if (!way || !step) return STILL;
    if (way[0]?.do === 'cross') {
      // Not at once again: foes wait a moment for whoever comes across.
      if (sim.time - this.crossedAt < 1.5) return STILL;
      this.crossedAt = sim.time;
      return { ...STILL, tool: true };
    }
    return { ...STILL, ...this.towards(step.x - p.x, step.y - p.y) };
  }

  /** Round a shield by way of the other world. */
  private *goBehind(foe: Foe): Generator<SimInput, void> {
    const { sim } = this;
    const p = sim.hero;
    const on = () => sim.foes.includes(foe) && p.fallen <= 0 && sim.hero === p;
    yield { ...STILL, tool: true };
    // No ground over there: go round, and try again from elsewhere.
    if (sim.w === foe.w) {
      const a = sim.time * 2;
      for (let n = 0; n < 14 && on(); n++)
        yield { ...STILL, x: sign(Math.cos(a), 0.4), y: sign(Math.sin(a), 0.4) };
      return;
    }
    // Behind it, or at its side when its back is to a wall.
    const place = [Math.PI, 2.6, -2.6, 2.1, -2.1, 1.7, -1.7]
      .map((off) => ({
        x: foe.x + Math.cos(foe.face + off) * 19,
        y: foe.y + Math.sin(foe.face + off) * 19,
      }))
      .find((q) => sim.free(0, q.x, q.y, 6, 'hero') && sim.free(1, q.x, q.y, 6, 'hero'));
    for (let n = 0; n < 200 && place && on(); n++) {
      if (Math.hypot(place.x - p.x, place.y - p.y) < 5) break;
      const to = sim.clear(sim.w, p, place, 'hero', 6)
        ? place
        : this.nextStep(this.find({ x: cell(place.x), y: cell(place.y), w: sim.w }));
      if (!to) break;
      yield { ...STILL, ...this.towards(to.x - p.x, to.y - p.y) };
    }
    for (let n = 0; n < 20 && sim.w !== foe.w && on(); n++)
      yield { ...STILL, tool: p.crossed <= 0 };
    // Nowhere to stand behind it: draw it away from there.
    for (let n = 0; n < 45 && !place && on(); n++)
      yield { ...STILL, ...this.towards(p.x - foe.x, p.y - foe.y) };
    for (let n = 0; n < 34 && place && on(); n++)
      yield { ...STILL, x: sign(foe.x - p.x, 5), y: sign(foe.y - p.y, 5), hit: p.again <= 0 };
  }

  /** The middle of the first tile of a way that is not the one stood on. */
  private nextStep(way: Step[] | null): { x: number; y: number } | null {
    const { x, y } = this.sim.hero;
    if (way) this.straighten(way);
    for (const step of way ?? [])
      if (step.do === 'walk' && (step.x !== cell(x) || step.y !== cell(y)))
        return { x: at(step.x), y: at(step.y) };
    return null;
  }

  protected fightGuardian(): SimInput {
    const { sim } = this;
    const b = sim.guardian!;
    const p = sim.hero;
    const [dx, dy] = [b.x - p.x, b.y - p.y];
    const d = Math.hypot(dx, dy);
    const near = this.nearest();
    if (near && near.d < 34 && b.state !== 'raise') return this.fight(near.foe, near.d);
    if (b.state === 'raise' && sim.w === b.w && b.t > b.need * 0.45)
      return p.crossed <= 0 ? { ...STILL, tool: true } : { ...STILL, x: 1 };
    if (b.state === 'stuck') {
      if (sim.w === b.w) return { ...STILL, tool: p.crossed <= 0 };
      if (d < 30) return { ...STILL, ...this.towards(dx, dy), hit: p.again <= 0 };
      return { ...STILL, ...this.towards(dx, dy) };
    }
    if (d < (this.fled === STILL ? 90 : 112)) return this.away();
    return (this.fled = STILL);
  }

  /** What else there is to be said for standing somewhere in the last fight. */
  protected liking(_x: number, _y: number): number {
    return 0;
  }

  protected away(): SimInput {
    const { sim } = this;
    const p = sim.hero;
    const b = sim.guardian!;
    let best = STILL;
    let most = -1e9;
    for (const x of [-1, 0, 1])
      for (const y of [-1, 0, 1]) {
        if (!sim.free(sim.w, p.x + x * 9, p.y + y * 9, 6, 'hero')) continue;
        const [nx, ny] = [p.x + x * 20, p.y + y * 20];
        const burnt = sim.burns.some((q) => q.w === sim.w && Math.hypot(q.x - nx, q.y - ny) < 20);
        const good =
          this.liking(nx, ny) +
          // Not to and fro.
          (x * this.fled.x + y * this.fled.y) * 6 +
          Math.min(100, Math.hypot(b.x - nx, b.y - ny)) -
          Math.hypot(nx - 256, ny - 128) * 0.12 -
          (burnt ? 60 : 0);
        if (good <= most) continue;
        most = good;
        best = { ...STILL, x, y };
      }
    this.fled = best;
    return best;
  }
}

const bare = new WeakMap<Adventure2Room, Adventure2Room>();
export function withoutBars(room: Adventure2Room): Adventure2Room {
  let open = bare.get(room);
  if (!open) {
    open = { ...room, doors: room.doors.map(({ barred: _barred, ...door }) => door) };
    delete open.bars;
    bare.set(room, open);
  }
  return open;
}

/** Plays till the game is won or the time is up. */
export function playThrough(
  sim: Adventure2Sim,
  opts: { treasures?: boolean; seconds?: number; until?: (sim: Adventure2Sim) => boolean } = {},
  pilot = new Pilot(sim, opts),
): Pilot {
  const { seconds = 1500 } = opts;
  while (!sim.won && sim.time < seconds && !opts.until?.(sim)) {
    if (sim.leftArea) sim.nextArea();
    else if (sim.over) sim.retry();
    sim.step(1 / 60, pilot.input());
    sim.events.length = 0;
  }
  return pilot;
}
