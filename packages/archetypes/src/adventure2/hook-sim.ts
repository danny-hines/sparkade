// What the hook does, on top of the rules every adventure2 game shares
// (./sim.ts). There is one world, and the hero's own hands move nothing: what
// is thrown at pulls the hero to it if it stands fast, and comes if it does not.
import {
  ADVENTURE2_COLS as COLS,
  type Adventure2Room,
  type Adventure2Spot,
} from '@sparkade/shared';
import { HERO, HOOK_REACH, berth, caught, onHero, pullWay, type Hold } from './hook';
import {
  Adventure2Sim,
  type Foe,
  type Guardian,
  type Memory,
  type SimInput,
  type Stone,
} from './sim';
import { T, at, cell, doorTiles, isRim, tileId } from './tiles';

const OUT = 520;
const HOME = 620;
const ZIP = 380;
/** Under the law of `gale`: how often it blows, how long, and how hard. */
const GUST_EVERY = 5.5;
const GUST_S = 2;
const GUST = 40;
/** A charge shorter than this does not daze the guardian: it was wedged against
 * something, and walks out of there for a while instead. */
const SHORT = 1.5 * T;
const WALK_OUT_S = 1.8;

export type HookHold = Hold<Foe | Stone | Guardian | number>;
/** The hook on its way out or back. */
export interface Line {
  to: HookHold | null;
  a: number;
  /** How far out it is, and how far it goes. */
  at: number;
  far: number;
  back: boolean;
  /** Seconds the hero still leans back, hauling. */
  heave: number;
  t: number;
}
/** The hero on their way to a post. */
export interface Zip {
  x: number;
  y: number;
  /** Where the hook sits. */
  hx: number;
  hy: number;
  hit: Set<Foe>;
  t: number;
}

export class HookSim extends Adventure2Sim {
  line: Line | null = null;
  zip: Zip | null = null;
  /** What the hook would catch if it were thrown now. */
  aimed: HookHold | null = null;
  /** The wind there is, in world units a second. */
  wind = { x: 0, y: 0 };
  private charged = { x: 0, y: 0 };
  private walksOut = 0;
  private crate: { stone: Stone; way: readonly [number, number]; moved: boolean } | null = null;

  /** All of the game is slick here, not only a world of it. */
  protected override readonly hold = 7;
  override get slick(): boolean {
    return this.law === 'ice';
  }
  /** Whether a crate is on its way. */
  get hauling(): boolean {
    return !!this.crate;
  }

  protected override putHero(spot: Adventure2Spot, face: readonly [number, number]): void {
    super.putHero(spot, face);
    this.line = this.zip = this.aimed = null;
  }
  protected override fill(memory: Memory | null): void {
    this.crate = null;
    this.walksOut = 0;
    super.fill(memory);
  }

  override step(dt: number, input: SimInput): void {
    super.step(dt, input);
    if (this.won || this.over) this.aimed = null;
    if (this.freeze > 0 || this.won || this.leftArea || this.over) return;
    this.haul();
    this.blow(dt);
    const { fx, fy } = this.hero;
    const free = this.hasTool && !this.line && !this.zip && this.hero.fallen <= 0;
    this.aimed = free ? this.target(fx, fy) : null;
  }

  // ---------------------------------------------------------------- the hook

  private stopsHook = (x: number, y: number): boolean => this.stops(0, x, y, 'thrown');

  private *holds(): Generator<HookHold> {
    const { posts = [], rings = [] } = this.room;
    const on = (tile: Adventure2Spot) => ({ x: at(tile.x), y: at(tile.y), tile });
    for (const tile of posts) yield { kind: 'post', ...on(tile) };
    for (const [n, tile] of rings.entries())
      if (!this.pulled.has(n)) yield { kind: 'ring', ...on(tile), what: n };
    for (const stone of this.stones)
      if (stone !== this.crate?.stone)
        yield { kind: 'crate', ...on({ x: stone.x, y: stone.y }), what: stone };
    for (const foe of this.foes) yield { kind: 'foe', x: foe.x, y: foe.y, what: foe };
    const b = this.guardian;
    if (b) yield { kind: 'guardian', x: b.x, y: b.y, what: b };
  }

  /** What a throw that way catches. */
  target(x: number, y: number): HookHold | null {
    return caught<Foe | Stone | Guardian | number>(
      this.hero,
      { x, y },
      this.holds(),
      this.stopsHook,
    );
  }

  protected override useTool(): void {
    const p = this.hero;
    if (this.line || this.zip || p.knock > 0) return;
    const to = this.target(p.fx, p.fy);
    const a = to ? Math.atan2(to.y - p.y, to.x - p.x) : Math.atan2(p.fy, p.fx);
    let far = 8;
    if (to) far = Math.hypot(to.x - p.x, to.y - p.y) - 5;
    else
      while (
        far < HOOK_REACH &&
        !this.stopsHook(cell(p.x + Math.cos(a) * far), cell(p.y + Math.sin(a) * far))
      )
        far += 4;
    if (to) {
      p.fx = Math.cos(a);
      p.fy = Math.sin(a);
    }
    p.swing = null;
    this.line = { to, a, at: 6, far, back: false, heave: 0, t: 0 };
    this.say('throw');
  }

  protected override moveHero(dt: number, input: SimInput): void {
    const p = this.hero;
    if (this.zip) {
      p.again = Math.max(0, p.again - dt);
      p.wants = input.hit ? 0.2 : Math.max(0, p.wants - dt);
      p.safe = Math.max(p.safe, 0.05);
      this.fly(dt, this.zip);
      return;
    }
    if (!this.line) {
      super.moveHero(dt, input);
      return;
    }
    // Both feet on the ground while the line is out.
    super.moveHero(dt, { x: 0, y: 0, hit: input.hit, tool: false });
    if (p.swing || !this.line) this.line = null;
    else this.moveLine(dt, this.line);
  }

  private moveLine(dt: number, line: Line): void {
    const p = this.hero;
    line.t += dt;
    if (line.heave > 0) {
      line.heave -= dt;
      this.follow(line);
      if (line.heave <= 0) this.line = null;
      return;
    }
    if (line.back) {
      line.at -= HOME * dt;
      if (line.at <= 6) this.line = null;
      return;
    }
    const { to } = line;
    if (to && (to.kind === 'foe' || to.kind === 'guardian')) {
      const { x, y } = to.what as Foe | Guardian;
      line.a = Math.atan2(y - p.y, x - p.x);
      line.far = Math.hypot(x - p.x, y - p.y) - 5;
    }
    line.at += OUT * dt;
    if (line.at < line.far) return;
    line.at = line.far;
    line.back = true;
    const [x, y] = [p.x + Math.cos(line.a) * line.at, p.y + Math.sin(line.a) * line.at];
    if (to) this.bite(line, to, x, y);
    else this.say('clink', x, y);
  }

  /** What is being pulled in takes the end of the line with it. */
  private follow(line: Line): void {
    const what = line.to?.what as Partial<Foe & Stone> | undefined;
    if (line.to?.kind !== 'crate' && line.to?.kind !== 'foe') return;
    const [dx, dy] = [(what!.sx ?? what!.x!) - this.hero.x, (what!.sy ?? what!.y!) - this.hero.y];
    line.a = Math.atan2(dy, dx);
    line.at = Math.min(line.at, Math.max(6, Math.hypot(dx, dy) - 5));
  }

  private bite(line: Line, to: HookHold, x: number, y: number): void {
    const p = this.hero;
    const heave = () => {
      line.heave = 0.22;
      this.say('bite', x, y);
    };
    if (to.kind === 'post') {
      const land = berth(p, to.tile!, (a, b) => this.free(0, a, b, HERO, 'hero'));
      if (!land) {
        this.say('clink', x, y);
        return;
      }
      this.zip = { ...land, hx: to.x, hy: to.y, hit: new Set(), t: 0 };
      this.line = null;
      this.say('zip', x, y);
    } else if (to.kind === 'ring') {
      this.pulled.add(to.what as number);
      line.heave = 0.22;
      this.say('ring', x, y);
    } else if (to.kind === 'crate') {
      const stone = to.what as Stone;
      heave();
      if (this.stones.includes(stone)) {
        this.crate = { stone, way: pullWay(stone, p), moved: false };
        this.pullOn();
      }
    } else if (to.kind === 'foe') {
      const foe = to.what as Foe;
      if (!this.foes.includes(foe)) return;
      if (foe.shielded) {
        foe.shielded = false;
        foe.stun = 0.75;
        foe.flash = 0.1;
        this.freeze = 0.05;
        this.say('strip', foe.x, foe.y);
        return;
      }
      Object.assign(foe, { state: 'yanked', t: 0 });
      heave();
    } else this.hookGuardian(to.what as Guardian, heave);
  }

  /** On the way to a post nothing hurts, and whoever is in the way is knocked
   * aside. */
  private fly(dt: number, zip: Zip): void {
    const p = this.hero;
    zip.t += dt;
    const far = Math.hypot(zip.x - p.x, zip.y - p.y);
    const go = ZIP * dt;
    for (const foe of [...this.foes]) {
      if (zip.hit.has(foe) || Math.hypot(foe.x - p.x, foe.y - p.y) >= 17) continue;
      zip.hit.add(foe);
      foe.shielded = false;
      this.wound(foe, Math.atan2(zip.y - p.y, zip.x - p.x), 260);
    }
    if (far <= go) {
      p.x = zip.x;
      p.y = zip.y;
      p.vx = p.vy = 0;
      p.safe = Math.max(p.safe, 0.18);
      this.zip = null;
      this.say('land');
      return;
    }
    p.fx = (zip.x - p.x) / far;
    p.fy = (zip.y - p.y) / far;
    p.x += p.fx * go;
    p.y += p.fy * go;
  }

  // ---------------------------------------------------------------- crates

  /** Far too heavy to push. */
  protected override shove(): void {}

  /** One tile at a time, as fast as it slides. */
  private haul(): void {
    if (!this.crate) return;
    const { stone } = this.crate;
    if (Math.abs(at(stone.x) - stone.sx) + Math.abs(at(stone.y) - stone.sy) < 1) this.pullOn();
  }

  private pullOn(): void {
    const { stone, way, moved } = this.crate!;
    const [x, y] = [stone.x + way[0], stone.y + way[1]];
    if (isRim(x, y) || onHero(x, y, this.hero) || this.stops(0, x, y, 'thrown')) {
      this.crate = null;
      if (moved) this.say('push', at(stone.x), at(stone.y));
      return;
    }
    stone.x = x;
    stone.y = y;
    this.crate!.moved = true;
    this.stepBack(at(x), at(y));
    for (const foe of [...this.foes])
      if (Math.hypot(foe.x - at(x), foe.y - at(y)) < T) {
        foe.shielded = false;
        this.wound(foe, Math.atan2(way[1], way[0]), 240);
      }
    if (!this.isDrop(0, x, y)) return;
    this.crate = null;
    this.filled.add(tileId(x, y));
    this.stones = this.stones.filter((s) => s !== stone);
    this.say('fill', at(x), at(y));
  }

  /** A crate may come to stand a hair inside the hero (see onHero), who then
   * steps clear of it: nobody can walk from within a crate. */
  private stepBack(x: number, y: number): void {
    const p = this.hero;
    const [dx, dy] = [p.x - x, p.y - y];
    const [ox, oy] = [T / 2 + HERO - Math.abs(dx), T / 2 + HERO - Math.abs(dy)];
    if (ox <= 0 || oy <= 0) return;
    if (ox < oy) p.x += Math.sign(dx) * (ox + 0.01);
    else p.y += Math.sign(dy) * (oy + 0.01);
  }

  // ---------------------------------------------------------------- the wind

  private blow(dt: number): void {
    if (this.law !== 'gale') return;
    const now = this.time % GUST_EVERY;
    if (now < dt) {
      const [x, y] = this.rng.pick([
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const);
      this.wind = { x: x * GUST, y: y * GUST };
      this.gusting = true;
    }
    if (now > GUST_S) this.gusting = false;
    const { x, y } = this.wind;
    if (!this.gusting) {
      this.wind = { x: x * (1 - Math.min(1, dt * 5)), y: y * (1 - Math.min(1, dt * 5)) };
      return;
    }
    for (const shot of this.shots) {
      shot.vx += x * dt * 1.6;
      shot.vy += y * dt * 1.6;
    }
    const p = this.hero;
    const near = (q: Adventure2Spot) => Math.hypot(at(q.x) - p.x, at(q.y) - p.y) < 2.5 * T;
    // It never blows anyone out of the door.
    const byDoor = this.room.doors.some((door) => doorTiles(door).some(near));
    if (this.zip || this.line || p.fallen > 0 || byDoor) return;
    this.slide(p, 0, x * dt, y * dt, HERO, 'hero');
  }
  private gusting = false;

  // ---------------------------------------------------------------- foes

  protected override hurt(x: number, y: number): void {
    if (this.zip) return;
    const { hits } = this;
    super.hurt(x, y);
    if (this.hits > hits) this.line = null;
  }

  protected override moveFoe(foe: Foe, dt: number): void {
    if (foe.state === 'yanked') {
      this.reelIn(foe, dt);
      return;
    }
    if (foe.knock <= 0) {
      if (foe.stun > 0) {
        foe.stun -= dt;
        foe.state = 'walk';
        foe.t = 0;
        return;
      }
      if (foe.kind === 'archer') {
        this.keepWatch(foe, dt);
        return;
      }
    }
    super.moveFoe(foe, dt);
  }

  private reelIn(foe: Foe, dt: number): void {
    const p = this.hero;
    foe.t += dt;
    const [dx, dy] = [p.x - foe.x, p.y - foe.y];
    const d = Math.hypot(dx, dy) || 1;
    let here = d < foe.r + 17 || foe.t > 0.6;
    if (!here) {
      const [x, y] = [foe.x + (dx / d) * 340 * dt, foe.y + (dy / d) * 340 * dt];
      if (this.stops(0, cell(x), cell(y), 'thrown')) here = true;
      else Object.assign(foe, { x, y });
    }
    // Over a drop it slips off the hook.
    if (this.isDrop(0, cell(foe.x), cell(foe.y))) this.end(foe, 'fall');
    else if (here) Object.assign(foe, { state: 'walk', t: 0, stun: 0.85, notice: 0 });
  }

  /** An archer stays where it is, and throws at whoever it sees. */
  private keepWatch(foe: Foe, dt: number): void {
    const p = this.hero;
    if (foe.notice > 0) {
      foe.notice -= dt;
      return;
    }
    foe.t += dt;
    foe.face = Math.atan2(p.y - foe.y, p.x - foe.x);
    if (foe.state === 'walk') {
      const near = Math.hypot(p.x - foe.x, p.y - foe.y) < 230;
      if (foe.t <= 1.35 || !near || !this.clear(0, foe, p, 'shot')) return;
      Object.assign(foe, { state: 'wind', t: 0 });
      this.say('wind', foe.x, foe.y);
    } else if (foe.state === 'wind' && foe.t > 0.5) {
      // It is seen throwing for a moment.
      Object.assign(foe, { state: 'lunge', t: 0 });
      this.shoot(foe.x, foe.y, foe.face, 125, 0);
    } else if (foe.state === 'lunge' && foe.t > 0.2) Object.assign(foe, { state: 'walk', t: 0 });
  }

  // ---------------------------------------------------------------- the guardian

  protected override makeGuardian(spot: Adventure2Spot): Guardian {
    return { ...super.makeGuardian(spot), hp: 6, max: 6, long: 2.2 };
  }

  override isBare(b: Guardian): boolean {
    return b.state === 'reel' && b.bare && b.hp > 0;
  }

  protected override woundGuardian(b: Guardian): void {
    b.hp--;
    b.flash = 0.14;
    this.freeze = 0.07;
    this.say('wound', b.x, b.y, { big: true });
    // Two blows, and it is on its feet; at the end of its strength it stays down
    // a while longer, for the last pull.
    if (b.hp <= 0) Object.assign(b, { t: 0, long: 3, bare: false });
    else if (++b.taken >= 2) b.t = Math.max(b.t, b.long - 0.25);
    this.weakened(b);
  }

  private hookGuardian(b: Guardian, heave: () => void): void {
    if (b.state !== 'reel') {
      this.say('clang', b.x, b.y);
      return;
    }
    if (b.hp <= 0) {
      Object.assign(b, { state: 'dragged', t: 0 });
      heave();
      return;
    }
    if (b.bare) {
      this.say('clink', b.x, b.y);
      return;
    }
    b.bare = true;
    b.long = Math.max(b.long, b.t + 1.5);
    this.freeze = 0.06;
    this.say('strip', b.x, b.y, { big: true });
  }

  /** It cannot be hurt in its armour. It charges, and when it has run into
   * something it reels: then the hook tears the armour off for a moment. Worn
   * out, it can be dragged into a drop. */
  protected override moveGuardian(dt: number, b: Guardian): void {
    const p = this.hero;
    b.t += dt;
    b.flash = Math.max(0, b.flash - dt);
    const [dx, dy] = [p.x - b.x, p.y - b.y];
    const d = Math.hypot(dx, dy) || 1;
    const a = Math.atan2(dy, dx);
    const phase = b.hp <= 0 ? 3 : this.phase(b);
    const go = (state: Guardian['state'], t = 0) => Object.assign(b, { state, t });
    const touch = () => {
      if (d < b.r + HERO + 1) this.hurt(b.x, b.y);
    };
    if (b.state === 'stalk') {
      b.face = a;
      this.walksOut -= dt;
      const seen = this.walksOut <= 0 && this.clear(0, b, p, 'foe', HERO);
      const to = seen ? a : (this.wayRound(b, 0, 'guardian', 14) ?? a);
      const pace = (seen ? 40 : 66) * this.pace * dt;
      if (d > 60 || !seen)
        this.slide(b, 0, Math.cos(to) * pace, Math.sin(to) * pace, b.r, 'guardian');
      // Getting up it is no danger yet.
      if (b.t > 0) touch();
      if (b.t <= 1.25 - phase * 0.15 || this.walksOut > 0) return;
      go(seen ? 'aim' : 'heave');
      b.aim = a;
      b.need = seen ? 0.85 - phase * 0.08 : 0.55;
      this.say('raise', b.x, b.y);
    } else if (b.state === 'aim') {
      if (b.t < b.need - 0.2) b.aim = a;
      b.face = b.aim;
      if (b.t <= b.need) return;
      go('charge');
      this.charged = { x: b.x, y: b.y };
      this.say('charge', b.x, b.y);
    } else if (b.state === 'charge') {
      const [vx, vy] = [Math.cos(b.aim) * 290 * dt, Math.sin(b.aim) * 290 * dt];
      const stopped = this.slide(b, 0, vx, vy, b.r, 'guardian');
      touch();
      if (!stopped && b.t <= 1.5) return;
      if (Math.hypot(b.x - this.charged.x, b.y - this.charged.y) < SHORT) {
        this.walksOut = WALK_OUT_S;
        go('stalk');
        return;
      }
      go('reel');
      Object.assign(b, { bare: false, taken: 0, long: b.hp > 0 ? 2.2 : 2.8 });
      this.say('crash', b.x, b.y);
      if (phase > 1 && b.hp > 0) this.outburst(b);
    } else if (b.state === 'heave') {
      b.face = a;
      if (b.t <= b.need) return;
      for (const lean of phase > 1 ? [-0.32, 0, 0.32] : [-0.18, 0.18])
        this.shoot(b.x, b.y - 4, a + lean, 135, 0);
      go('stalk', -0.4);
    } else if (b.state === 'reel') {
      if (b.t <= b.long) return;
      b.bare = false;
      go('stalk', -0.6);
    } else this.drag(dt, b, d, dx, dy);
  }

  private drag(dt: number, b: Guardian, d: number, dx: number, dy: number): void {
    b.x += (dx / d) * 230 * dt;
    b.y += (dy / d) * 230 * dt;
    if (this.isDrop(0, cell(b.x), cell(b.y))) {
      this.say('fall', b.x, b.y, { big: true });
      this.win(b);
      return;
    }
    if (d >= b.r + 18 && b.t <= 0.8 && !this.stops(0, cell(b.x), cell(b.y), 'thrown')) return;
    // Out of the way of whatever it was dragged into.
    for (let n = 0; n < 60 && !this.free(0, b.x, b.y, b.r, 'guardian'); n++) {
      b.x -= (dx / d) * 2;
      b.y -= (dy / d) * 2;
    }
    Object.assign(b, { state: 'stalk', t: 0 });
  }
}

/** Whether a hook thrown from somewhere the hero can stand reaches a place. */
export function canHook(room: Adventure2Room, stands: Iterable<number>, spot: Adventure2Spot) {
  const goal = { x: at(spot.x), y: at(spot.y) };
  const stops = (x: number, y: number) =>
    isRim(x, y) ||
    room.worlds[0]![y]![x] === '#' ||
    !!room.posts?.some((q) => q.x === x && q.y === y) ||
    room.stones.some((q) => q.x === x && q.y === y);
  for (const n of stands) {
    const from = { x: at(n % COLS), y: at(Math.floor(n / COLS)) };
    const far = Math.hypot(goal.x - from.x, goal.y - from.y);
    if (far > HOOK_REACH || far < 10) continue;
    const aim = { x: goal.x - from.x, y: goal.y - from.y };
    if (caught(from, aim, [{ kind: 'foe', ...goal }], stops, true)) return true;
  }
  return false;
}
