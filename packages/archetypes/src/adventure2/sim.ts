// The rules, with nothing drawn and nothing heard: the game (./game.ts) runs
// them, and so do the tests, which play whole games through. These are those of
// two worlds; ./hook-sim.ts has what the hook does instead of crossing.
//
// Both worlds of a room are held at once. The hero is in one of them, `w`; what
// lives in the other stands still until they come, but stones stand in both and
// turrets never stop.
import {
  ADVENTURE2_COLS as COLS,
  ADVENTURE2_ROWS as ROWS,
  type Adventure2Door,
  type Adventure2Foe,
  type Adventure2Item,
  type Adventure2Law,
  type Adventure2Room,
  type Adventure2Spot,
  type Adventure2Temper,
  type Adventure2Turret,
  type Adventure2World,
} from '@sparkade/shared';
import { Rng } from '@sparkade/engine';
import { HERO } from './hook';
import {
  BREATH_S,
  ROOM_H,
  ROOM_W,
  T,
  WAYS,
  at,
  cell,
  doorAt,
  doorTiles,
  isRim,
  tileAt,
  tileId,
} from './tiles';

export const START_HEALTH = 5;
export const MOST_HEALTH = 8;
const SPEED = 98;
const SWING_S = 0.21;
const SWING_AGAIN_S = 0.27;
const REACH = 25;
const HURT_AGAIN_S = 1;
/** How much slower all else goes in the other world under the law of `slow`. */
const SLOW = 0.5;
const GASP_S = 1.5;
const FALLEN_S = 1;

export interface SimInput {
  x: number;
  y: number;
  hit: boolean;
  tool: boolean;
}

export type SimSound =
  | 'swing'
  | 'wound'
  | 'clang'
  | 'bat'
  | 'down'
  | 'fall'
  | 'hurt'
  | 'dead'
  | 'gasp'
  | 'cross'
  | 'deny'
  | 'push'
  | 'fill'
  | 'bars'
  | 'item'
  | 'back'
  | 'heart'
  | 'gem'
  | 'wind'
  | 'lunge'
  | 'shot'
  | 'pop'
  | 'raise'
  | 'slam'
  | 'bossCross'
  | 'phase'
  | 'call'
  | 'win'
  // With the hook.
  | 'throw'
  | 'bite'
  | 'clink'
  | 'zip'
  | 'land'
  | 'ring'
  | 'strip'
  | 'charge'
  | 'crash';
export interface SimEvent {
  type: SimSound;
  x: number;
  y: number;
  w: Adventure2World;
  big?: boolean;
  item?: Adventure2Item['what'];
}

export interface Hero {
  x: number;
  y: number;
  /** Facing, a unit vector. */
  fx: number;
  fy: number;
  vx: number;
  vy: number;
  /** Seconds left in which nothing hurts. */
  safe: number;
  knock: number;
  kx: number;
  ky: number;
  swing: { t: number; a: number; hit: Set<object> } | null;
  again: number;
  /** A swing asked for a moment too early is still given. */
  wants: number;
  /** Seconds on the move without a stop. */
  walk: number;
  push: number;
  onPool: boolean;
  crossed: number;
  /** Seconds till a hero who fell gets up. */
  fallen: number;
}

export interface Foe extends Adventure2Foe {
  r: number;
  hp: number;
  state: 'walk' | 'wind' | 'lunge' | 'rest' | 'yanked';
  t: number;
  /** Carries its shield still. */
  shielded: boolean;
  /** Seconds it is too dazed to do anything. */
  stun: number;
  face: number;
  aim: number;
  notice: number;
  flash: number;
  knock: number;
  kx: number;
  ky: number;
  struck: boolean;
  /** Which way round something in its way it goes. */
  side: number;
}
export interface Stone extends Adventure2Spot {
  /** Where it is drawn, sliding to its tile. */
  sx: number;
  sy: number;
}
export interface Shot {
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: Adventure2World;
  t: number;
  /** Batted back. */
  ours: boolean;
}
export interface Burn {
  x: number;
  y: number;
  w: Adventure2World;
  t: number;
}
export interface Guardian {
  x: number;
  y: number;
  w: Adventure2World;
  r: number;
  hp: number;
  max: number;
  /** With two worlds it raises its fists and is stuck after the blow. With the
   * hook it takes aim, charges and reels, or throws; and is dragged. */
  state: 'stalk' | 'raise' | 'stuck' | 'aim' | 'charge' | 'reel' | 'heave' | 'dragged';
  t: number;
  /** Seconds the arms take to come down. */
  need: number;
  long: number;
  /** Phase 3: slams again, in the world the hero fled to. */
  twice: boolean;
  flash: number;
  taken: number;
  away: number;
  face: number;
  /** Which way it charges. */
  aim: number;
  /** Its armour is off for the moment. */
  bare: boolean;
}
/** Something to gather while the next area is painted (./treasure.ts). */
export interface Gem {
  x: number;
  y: number;
  w: Adventure2World;
}
export const BURN_S = 5;
/** A burn is only a warning for its first moments. */
export const BURN_HOT = 4.6;

/** What a room is like when the hero comes back to it. */
export interface Memory {
  done: boolean;
  stones: Adventure2Spot[];
  filled: number[];
  pulled: number[];
  taken: boolean;
  hearts: (Adventure2Spot & { w: Adventure2World })[];
}

export interface SimSetup {
  areas: readonly (readonly Adventure2Room[])[];
  law: Adventure2Law;
  temper: Adventure2Temper;
  seed: number;
  /** How quick the foes are, 1 being as made. */
  pace?: number;
  /** Hearts to begin with. */
  health?: number;
  /** A waiting room, where nobody is worn down: whether its gate, a barred door in
   * a room without bars of its own, is open. */
  practice?: { gate(): boolean };
  /** Trials: where to begin. */
  area?: number;
  room?: number;
}

export const other = (w: Adventure2World): Adventure2World => (w ? 0 : 1);
export const turnTo = (from: number, to: number): number =>
  Math.atan2(Math.sin(to - from), Math.cos(to - from));
export type Who = 'hero' | 'foe' | 'thrown' | 'guardian' | 'shot';

export class Adventure2Sim {
  area = 0;
  ix = 0;
  room!: Adventure2Room;
  w: Adventure2World = 0;
  hero!: Hero;
  health = START_HEALTH;
  maxHealth = START_HEALTH;
  hasTool = false;
  /** Shards found in this area, and how many its gate wants. */
  shards = 0;
  shardsWanted = 0;
  /** Seconds of air left, under the law of `breath`. */
  air = BREATH_S;
  foes: Foe[] = [];
  stones: Stone[] = [];
  filled = new Set<number>();
  /** The rings that were pulled, by their place in the room's list. */
  pulled = new Set<number>();
  hearts: { x: number; y: number; w: Adventure2World }[] = [];
  shots: Shot[] = [];
  burns: Burn[] = [];
  turrets: (Adventure2Turret & { t: number })[] = [];
  item: Adventure2Item | null = null;
  guardian: Guardian | null = null;
  won = false;
  /** Set when the hero walks out of an area, till `nextArea`. */
  leftArea = false;
  /** The area is done but the next one is not there yet (`shutIn`): no door leads
   * out while it is `shut`, then only the one on. Nothing hurts, and there are
   * gems to take. */
  hunt: { gems: Gem[]; shut: boolean } | null = null;
  /** Set when a fallen hero is to be put back, till `retry`. */
  over = false;
  /** Seconds everything holds still, for a blow to be felt. */
  freeze = 0;
  time = 0;
  hits = 0;
  falls = 0;
  events: SimEvent[] = [];

  protected memory = new Map<string, Memory>();
  protected rng: Rng;
  protected pace: number;
  private lateCross = false;
  private wasOpen = true;
  private gasp = 0;
  private routes = new Map<string, Int16Array>();

  constructor(protected setup: SimSetup) {
    this.rng = new Rng(setup.seed ^ 0x51f3);
    this.pace = setup.pace ?? 1;
    this.health = this.maxHealth = setup.health ?? START_HEALTH;
    this.area = setup.area ?? 0;
    this.hasTool = this.area > 0;
    this.enterArea(setup.room ?? 0);
  }

  // ---------------------------------------------------------------- rooms

  get law(): Adventure2Law {
    return this.setup.law;
  }

  /** Whether the ground here is one to slide on. */
  get slick(): boolean {
    return this.law === 'ice' && this.w === 1;
  }
  /** How soon the hero goes where they mean to on slick ground. */
  protected readonly hold: number = 4.2;
  /** Seconds the hero slides on after letting go. */
  get glide(): number {
    return this.slick ? 0.85 / this.hold : 0;
  }

  private get rooms(): readonly Adventure2Room[] {
    return this.setup.areas[this.area]!;
  }

  private enterArea(room = 0): void {
    this.leftArea = false;
    this.hunt = null;
    this.shards = 0;
    this.shardsWanted = this.rooms.filter((r) => r.item?.what === 'shard').length;
    this.enter(room, null);
  }

  /** The area as it was made, from its first room. */
  restartArea(): void {
    this.rooms.forEach((_, ix) => this.memory.delete(this.key(ix)));
    this.hasTool = this.area > 0;
    this.over = this.won = false;
    this.health = this.maxHealth;
    this.enterArea();
  }

  nextArea(): void {
    this.remember();
    this.area++;
    this.enterArea();
  }

  /** The hero, on the way out of the area, is kept in its last room for now. */
  shutIn(): void {
    const door = this.room.doors.find(({ to }) => to < 0)!;
    this.leftArea = false;
    this.hunt = { gems: [], shut: true };
    this.foes = [];
    this.turrets = [];
    this.shots = [];
    this.burns = [];
    this.air = BREATH_S;
    this.putInside(door, door);
    this.say('bars');
  }
  /** The door on opens. */
  letOut(): void {
    if (!this.hunt) return;
    this.hunt = { gems: [], shut: false };
    this.say('bars');
  }

  /** The room as it was made, with the hero back at its start, whole again. */
  retry(): void {
    this.over = false;
    this.health = this.maxHealth;
    this.reset();
  }

  /** The room as it was made. What was won in it stays won. */
  reset(): void {
    const memory = this.memory.get(this.key());
    if (memory) {
      memory.stones = this.room.stones.map((q) => ({ ...q }));
      memory.filled = [];
      memory.pulled = [];
    }
    this.fill(memory ?? null);
    this.putHero({ x: at(this.room.start.x), y: at(this.room.start.y) }, [1, 0]);
    this.w = 0;
  }

  private key(ix = this.ix): string {
    return `${this.area}:${ix}`;
  }

  isDone(ix = this.ix): boolean {
    return this.memory.get(this.key(ix))?.done ?? false;
  }
  hasSeen(ix: number): boolean {
    return this.memory.has(this.key(ix)) || ix === this.ix;
  }

  protected remember(done = false): void {
    const taken = !!this.room.item && this.item === null;
    this.memory.set(this.key(), {
      done: done || taken || this.isDone(),
      stones: this.stones.map(({ x, y }) => ({ x, y })),
      filled: [...this.filled],
      pulled: [...this.pulled],
      taken,
      hearts: this.hearts.map((h) => ({ x: cell(h.x), y: cell(h.y), w: h.w })),
    });
  }

  private enter(ix: number, from: Adventure2Door | number | null): void {
    const cameFrom = this.ix;
    this.ix = ix;
    this.room = this.rooms[ix]!;
    this.fill(this.memory.get(this.key()) ?? null);
    this.w = 0;
    this.air = BREATH_S;
    // By a door one stands just inside its other side; by a pool that leads
    // back, at the door to the room it led from.
    const doorHere =
      from === null ? undefined : this.room.doors.find((door) => door.to === cameFrom);
    if (!doorHere) {
      this.putHero({ x: at(this.room.start.x), y: at(this.room.start.y) }, [1, 0]);
      return;
    }
    this.putInside(doorHere, typeof from === 'object' ? from : null);
  }

  /** Just inside a door; `by`: the one the hero went through. */
  private putInside(door: Adventure2Door, by: Adventure2Door | null): void {
    const [dx, dy] = WAYS[door.side];
    const [first] = doorTiles(door);
    const middle = { x: first!.x * T + (dy ? T : T / 2), y: first!.y * T + (dx ? T : T / 2) };
    // Keep to the side of the doorway one came through.
    if (by && dx) middle.y += this.hero.y - (by.at + 1) * T;
    if (by && dy) middle.x += this.hero.x - (by.at + 1) * T;
    this.putHero({ x: middle.x - dx * T, y: middle.y - dy * T }, [-dx, -dy]);
  }

  protected putHero({ x, y }: Adventure2Spot, [fx, fy]: readonly [number, number]): void {
    this.hero = {
      x,
      y,
      fx,
      fy,
      vx: 0,
      vy: 0,
      safe: 0.7,
      knock: 0,
      kx: 0,
      ky: 0,
      swing: null,
      again: 0,
      wants: 0,
      walk: 0,
      push: 0,
      onPool: false,
      crossed: 0,
      fallen: 0,
    };
    this.gasp = 0;
    this.lateCross = false;
  }

  /** Puts everything in the room where it belongs. */
  protected fill(memory: Memory | null): void {
    const { room } = this;
    const stones = memory?.stones ?? room.stones;
    this.stones = stones.map(({ x, y }) => ({ x, y, sx: at(x), sy: at(y) }));
    this.filled = new Set(memory?.filled ?? []);
    this.pulled = new Set(memory?.pulled ?? []);
    this.item = room.item && !memory?.taken ? { ...room.item } : null;
    this.foes = memory?.done ? [] : room.foes.map((foe) => this.makeFoe(foe));
    this.hearts = (memory?.hearts ?? room.hearts).map((h) => ({ x: at(h.x), y: at(h.y), w: h.w }));
    this.turrets = this.hunt
      ? []
      : room.turrets.map((q) => ({ ...q, t: q.every - 0.5 - q.offset }));
    this.shots = [];
    this.burns = [];
    this.routes.clear();
    this.freeze = 0;
    this.guardian = room.guardian ? this.makeGuardian(room.guardian) : null;
    this.wasOpen = this.open();
  }

  protected makeGuardian(spot: Adventure2Spot): Guardian {
    return {
      x: at(spot.x),
      y: at(spot.y),
      w: 0,
      r: 15,
      hp: 9,
      max: 9,
      state: 'stalk',
      t: -0.6,
      need: 1,
      long: 2.1,
      twice: false,
      flash: 0,
      taken: 0,
      away: 0,
      face: Math.PI,
      aim: 0,
      bare: false,
    };
  }

  protected makeFoe(foe: Adventure2Foe): Foe {
    const shield = foe.kind === 'shield';
    return {
      ...foe,
      x: at(foe.x),
      y: at(foe.y),
      r: shield ? 7 : 6,
      hp: shield ? 3 : foe.kind === 'archer' ? 1 : 2,
      state: 'walk',
      t: 0,
      shielded: shield,
      stun: 0,
      face: Math.PI,
      aim: 0,
      notice: 0.7,
      flash: 0,
      knock: 0,
      kx: 0,
      ky: 0,
      struck: false,
      side: 0,
    };
  }

  /** Another foe comes in. */
  bring(foe: Adventure2Foe): void {
    this.foes.push(this.makeFoe(foe));
    this.say('call', at(foe.x), at(foe.y));
  }

  protected say(
    type: SimSound,
    x = this.hero.x,
    y = this.hero.y,
    more: Partial<SimEvent> = {},
  ): void {
    this.events.push({ type, x, y, w: this.w, ...more });
  }

  // ---------------------------------------------------------------- what stops what

  /** Whether the room's bars are lifted. */
  open(): boolean {
    const { bars, plates, rings = [] } = this.room;
    if (!bars) return this.setup.practice?.gate() ?? true;
    if (bars === 'foes') return this.foes.length === 0;
    if (bars === 'shards') return this.shards >= this.shardsWanted;
    if (bars === 'rings') return rings.every((_, n) => this.pulled.has(n));
    return plates.every((q) => this.stones.some((s) => s.x === q.x && s.y === q.y));
  }

  /** Whether bars are across a door. */
  isShut(door: Adventure2Door): boolean {
    if (this.hunt) return this.hunt.shut || door.to >= 0;
    return !!door.barred && !this.open();
  }

  isDrop(w: Adventure2World, x: number, y: number): boolean {
    return tileAt(this.room, w, x, y) === '~' && !this.filled.has(tileId(x, y));
  }

  stops(w: Adventure2World, x: number, y: number, who: Who): boolean {
    if (tileAt(this.room, w, x, y) === '#') return true;
    if (isRim(x, y)) {
      if (who !== 'hero') return true;
      const door = doorAt(this.room, x, y);
      if (!door || this.isShut(door)) return true;
    }
    if (who !== 'thrown' && who !== 'shot' && this.isDrop(w, x, y)) return true;
    const here = (q: Adventure2Spot) => q.x === x && q.y === y;
    return this.stones.some(here) || !!this.room.posts?.some(here);
  }

  free(w: Adventure2World, x: number, y: number, r: number, who: Who): boolean {
    for (let ty = cell(y - r); ty <= cell(y + r - 0.01); ty++)
      for (let tx = cell(x - r); tx <= cell(x + r - 0.01); tx++)
        // The guardian is too big to be let into only one of two worlds.
        if (
          this.stops(w, tx, ty, who) ||
          (who === 'guardian' && this.room.worlds.length > 1 && this.stops(other(w), tx, ty, who))
        )
          return false;
    return true;
  }

  protected slide(
    b: { x: number; y: number },
    w: Adventure2World,
    dx: number,
    dy: number,
    r: number,
    who: Who,
  ): boolean {
    let stopped = false;
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 3));
    for (let i = 0; i < n; i++) {
      if (dx) {
        if (this.free(w, b.x + dx / n, b.y, r, who)) b.x += dx / n;
        else stopped = true;
      }
      if (dy) {
        if (this.free(w, b.x, b.y + dy / n, r, who)) b.y += dy / n;
        else stopped = true;
      }
    }
    return stopped;
  }

  /** Nothing in the way on the straight line: of a point, or of a body `r` wide. */
  clear(
    w: Adventure2World,
    from: { x: number; y: number },
    to: { x: number; y: number },
    who: Who,
    r = 0,
  ): boolean {
    const n = Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / 4);
    for (let i = 1; i < n; i++) {
      const x = from.x + ((to.x - from.x) * i) / n;
      const y = from.y + ((to.y - from.y) * i) / n;
      if (r ? !this.free(w, x, y, r, who) : this.stops(w, cell(x), cell(y), who)) return false;
    }
    return true;
  }

  /** A heading for a walker that cannot go straight at the hero. */
  protected wayRound(b: { x: number; y: number }, w: Adventure2World, who: Who, wide: number) {
    const [tx, ty] = [cell(this.hero.x), cell(this.hero.y)];
    const key = `${w}${who}${tileId(tx, ty)},${this.stones.map((s) => tileId(s.x, s.y)).join()}`;
    let far = this.routes.get(key);
    if (!far) {
      if (this.routes.size > 8) this.routes.clear();
      far = new Int16Array(COLS * ROWS).fill(-1);
      const queue: [number, number][] = [[tx, ty]];
      far[tileId(tx, ty)] = 0;
      // One too wide for the nook the hero is in comes as near as it can.
      for (let n = 0; n < 25 && wide > T / 2; n++) {
        const [x, y] = [tx + (n % 5) - 2, ty + Math.floor(n / 5) - 2];
        if (n === 12 || isRim(x, y) || !this.free(w, at(x), at(y), wide, who)) continue;
        far[tileId(x, y)] = Math.abs(x - tx) + Math.abs(y - ty);
        queue.push([x, y]);
      }
      for (const [x, y] of queue)
        for (const [dx, dy] of Object.values(WAYS)) {
          const [nx, ny] = [x + dx, y + dy];
          if (isRim(nx, ny) || far[tileId(nx, ny)]! >= 0) continue;
          if (!this.free(w, at(nx), at(ny), wide, who)) continue;
          far[tileId(nx, ny)] = far[tileId(x, y)]! + 1;
          queue.push([nx, ny]);
        }
      this.routes.set(key, far);
    }
    const [x, y] = [cell(b.x), cell(b.y)];
    const here = far[tileId(x, y)]!;
    let least = here < 0 ? 9999 : here;
    let best: number | null = null;
    for (const [dx, dy] of Object.values(WAYS)) {
      if (isRim(x + dx, y + dy)) continue;
      const f = far[tileId(x + dx, y + dy)]!;
      if (f < 0 || f >= least) continue;
      least = f;
      best = Math.atan2(at(y + dy) - b.y, at(x + dx) - b.x);
    }
    return best;
  }

  // ---------------------------------------------------------------- a tick

  step(dt: number, input: SimInput): void {
    if (this.won || this.leftArea || this.over) return;
    if (this.freeze > 0) {
      this.freeze -= dt;
      if (input.hit) this.hero.wants = 0.16;
      if (input.tool) this.lateCross = true;
      return;
    }
    this.time += dt;
    if (this.hero.fallen > 0) {
      this.hero.fallen -= dt;
      if (this.hero.fallen <= 0) this.over = true;
      return;
    }
    const { room } = this;
    this.moveHero(dt, { ...input, tool: input.tool || this.lateCross });
    this.lateCross = false;
    if (this.room !== room || this.won || this.leftArea) return;
    this.breathe(dt);
    // Under the law of `slow`, all but the hero drags in the other world.
    const theirs = this.law === 'slow' && this.w === 1 ? dt * SLOW : dt;
    this.slideStones(dt);
    this.moveFoes(theirs);
    if (this.guardian) this.moveGuardian(theirs, this.guardian);
    this.moveShots(theirs);
    this.burn(theirs);
    this.pickUp();
    const open = this.open();
    if (open && !this.wasOpen && !this.hunt) {
      this.say('bars');
      this.remember(true);
    }
    this.wasOpen = open;
  }

  protected moveHero(dt: number, input: SimInput): void {
    const p = this.hero;
    p.safe = Math.max(0, p.safe - dt);
    p.again = Math.max(0, p.again - dt);
    p.crossed = Math.max(0, p.crossed - dt);
    p.wants = input.hit ? 0.14 : Math.max(0, p.wants - dt);
    if (p.knock > 0) {
      p.knock -= dt;
      p.vx = p.vy = 0;
      this.slide(p, this.w, p.kx * dt, p.ky * dt, HERO, 'hero');
    } else this.walk(dt, input);
    if (this.throughDoor()) return;
    if (p.wants > 0 && p.again <= 0 && p.knock <= 0) {
      p.wants = 0;
      p.again = SWING_AGAIN_S;
      p.swing = { t: 0, a: Math.atan2(p.fy, p.fx), hit: new Set() };
      this.say('swing');
    }
    if (p.swing) {
      p.swing.t += dt;
      if (p.swing.t > 0.02 && p.swing.t < 0.15) this.cut(p.swing);
      if (p.swing && p.swing.t > SWING_S) p.swing = null;
    }
    const pool = this.room.pools.find((q) => Math.hypot(at(q.x) - p.x, at(q.y) - p.y) < 13);
    if (!pool) p.onPool = false;
    else if (!p.onPool && Math.hypot(at(pool.x) - p.x, at(pool.y) - p.y) < 7) {
      p.onPool = true;
      this.cross();
    }
    if (input.tool && p.crossed <= 0) {
      if (this.hasTool) this.useTool();
      else {
        p.crossed = 0.2;
        this.say('deny');
      }
    }
  }

  protected useTool(): void {
    this.cross();
  }

  private walk(dt: number, input: SimInput): void {
    const p = this.hero;
    const long = Math.hypot(input.x, input.y);
    const going = long > 0;
    if (going && !p.swing) {
      p.fx = input.x / long;
      p.fy = input.y / long;
    }
    const speed = SPEED * (p.swing ? 0.45 : 1);
    const wantX = going ? (input.x / long) * speed : 0;
    const wantY = going ? (input.y / long) * speed : 0;
    // On ice one gets going, and stops, by and by.
    const grip = this.slick ? Math.min(1, dt * this.hold) : 1;
    p.vx += (wantX - p.vx) * grip;
    p.vy += (wantY - p.vy) * grip;
    if (Math.hypot(p.vx, p.vy) < 1.5 && !going) p.vx = p.vy = 0;
    if (!p.vx && !p.vy) {
      p.walk = 0;
      p.push = 0;
      return;
    }
    p.walk = going ? p.walk + dt : 0;
    const { x, y } = p;
    const stopped = this.slide(p, this.w, p.vx * dt, p.vy * dt, HERO, 'hero');
    const moved = Math.hypot(p.x - x, p.y - y);
    if (!stopped || moved >= 0.2 || (input.x && input.y) || !going) {
      p.push = 0;
      return;
    }
    p.vx = p.vy = 0;
    this.leanOn(dt, Math.sign(input.x), Math.sign(input.y));
  }

  /** Rounds a corner that is nearly cleared, and pushes a stone squarely leant on. */
  private leanOn(dt: number, sx: number, sy: number): void {
    const p = this.hero;
    const free = (x: number, y: number) => this.free(this.w, x, y, HERO, 'hero');
    for (const s of [1, -1])
      for (let k = 1; k <= 6; k++) {
        const [ax, ay] = [sy ? s : 0, sx ? s : 0];
        if (!free(p.x + ax * k + sx * 2, p.y + ay * k + sy * 2) || !free(p.x + ax, p.y + ay))
          continue;
        this.slide(p, this.w, ax * 60 * dt, ay * 60 * dt, HERO, 'hero');
        p.push = 0;
        return;
      }
    const [x, y] = [cell(p.x + sx * 11), cell(p.y + sy * 11)];
    const stone = this.stones.find((s) => s.x === x && s.y === y);
    if (!stone) {
      p.push = 0;
      return;
    }
    p.push += dt;
    if (p.push < 0.14) return;
    p.push = 0;
    this.shove(stone, sx, sy);
  }

  protected shove(stone: Stone, sx: number, sy: number): void {
    const [x, y] = [stone.x + sx, stone.y + sy];
    if (isRim(x, y) || this.stops(this.w, x, y, 'thrown')) return;
    if (this.foes.some((f) => f.w === this.w && cell(f.x) === x && cell(f.y) === y)) return;
    stone.x = x;
    stone.y = y;
    this.say('push', at(x), at(y));
    if (!this.isDrop(this.w, x, y)) return;
    this.filled.add(tileId(x, y));
    this.stones = this.stones.filter((s) => s !== stone);
    this.say('fill', at(x), at(y));
  }

  private slideStones(dt: number): void {
    for (const s of this.stones) {
      const [dx, dy] = [at(s.x) - s.sx, at(s.y) - s.sy];
      s.sx += Math.sign(dx) * Math.min(Math.abs(dx), 240 * dt);
      s.sy += Math.sign(dy) * Math.min(Math.abs(dy), 240 * dt);
    }
  }

  private throughDoor(): boolean {
    const p = this.hero;
    const [x, y] = [cell(p.x), cell(p.y)];
    if (!isRim(x, y)) return false;
    const door = doorAt(this.room, x, y);
    if (!door) return false;
    const past =
      door.side === 'e'
        ? p.x > ROOM_W - T + 2
        : door.side === 'w'
          ? p.x < T - 2
          : door.side === 's'
            ? p.y > ROOM_H - T + 2
            : p.y < T - 2;
    if (!past) return false;
    this.remember(!!door.on);
    if (door.to < 0) this.leftArea = true;
    else this.enter(door.to, door);
    return true;
  }

  private breathe(dt: number): void {
    if (this.law !== 'breath' || this.hunt) return;
    if (this.w === 0) {
      this.air = Math.min(BREATH_S, this.air + dt * 5);
      this.gasp = 0;
      return;
    }
    this.air = Math.max(0, this.air - dt);
    if (this.air > 0) return;
    this.gasp -= dt;
    if (this.gasp > 0) return;
    this.gasp = GASP_S;
    this.say('gasp');
    this.lose(1);
  }

  private pickUp(): void {
    const p = this.hero;
    this.hearts = this.hearts.filter((h) => {
      if (h.w !== this.w || this.health >= this.maxHealth) return true;
      if (Math.hypot(h.x - p.x, h.y - p.y) > 14) return true;
      this.health++;
      this.say('heart', h.x, h.y);
      return false;
    });
    if (this.hunt)
      this.hunt.gems = this.hunt.gems.filter((gem) => {
        if (gem.w !== this.w || Math.hypot(gem.x - p.x, gem.y - p.y) > 14) return true;
        this.say('gem', gem.x, gem.y);
        return false;
      });
    const { back } = this.room;
    if (back && !this.item && Math.hypot(at(back.x) - p.x, at(back.y) - p.y) < 8) {
      this.say('back');
      this.remember(true);
      this.enter(back.to, this.ix);
      return;
    }
    if (!this.item || !this.itemShows()) return;
    const { x, y, what } = this.item;
    if (Math.hypot(at(x) - p.x, at(y) - p.y) > 14) return;
    this.item = null;
    this.say('item', at(x), at(y), { item: what });
    if (what === 'tool') this.hasTool = true;
    if (what === 'shard') this.shards++;
    if (what === 'treasure') {
      this.maxHealth = Math.min(MOST_HEALTH, this.maxHealth + 1);
      this.health = this.maxHealth;
    }
    if (this.room.back) this.remember(true);
  }

  /** In a dead end with bars, the item waits for them to lift. */
  itemShows(): boolean {
    return !!this.item && (!this.room.back || this.open());
  }

  // ---------------------------------------------------------------- crossing

  /** Ground to stand on over there, no further off than a step. */
  private landing(w: Adventure2World): Adventure2Spot | null {
    const p = this.hero;
    for (let far = 0; far <= 7; far++)
      for (let k = 0; k < (far ? 8 : 1); k++) {
        const x = p.x + Math.cos((k * Math.PI) / 4) * far;
        const y = p.y + Math.sin((k * Math.PI) / 4) * far;
        if (this.free(w, x, y, HERO, 'hero')) return { x, y };
      }
    return null;
  }

  private cross(): void {
    const p = this.hero;
    const to = this.landing(other(this.w));
    p.crossed = 0.2;
    if (!to) {
      this.say('deny');
      return;
    }
    this.w = other(this.w);
    p.x = to.x;
    p.y = to.y;
    p.safe = Math.max(p.safe, 0.22);
    for (const foe of this.foes) if (foe.w === this.w) foe.notice = Math.max(foe.notice, 0.3);
    this.say('cross');
  }

  // ---------------------------------------------------------------- blows

  private reached(b: { x: number; y: number }, r: number, a: number): boolean {
    const p = this.hero;
    const d = Math.hypot(b.x - p.x, b.y - p.y);
    if (d - r > REACH) return false;
    const ahead = Math.abs(turnTo(a, Math.atan2(b.y - p.y, b.x - p.x))) < 1.35;
    return (d < r + 9 || ahead) && this.clear(this.w, p, b, 'shot');
  }

  private cut(swing: NonNullable<Hero['swing']>): void {
    const p = this.hero;
    for (const foe of [...this.foes]) {
      if (foe.w !== this.w || swing.hit.has(foe) || !this.reached(foe, foe.r, swing.a)) continue;
      swing.hit.add(foe);
      const from = Math.atan2(p.y - foe.y, p.x - foe.x);
      if (foe.shielded && Math.abs(turnTo(foe.face, from)) < 1.25) {
        this.say('clang', foe.x, foe.y);
        p.knock = 0.09;
        p.kx = Math.cos(from) * 150;
        p.ky = Math.sin(from) * 150;
        this.freeze = 0.03;
        continue;
      }
      this.wound(foe, from + Math.PI, 210);
    }
    for (const shot of this.shots) {
      if (shot.w !== this.w || shot.ours || swing.hit.has(shot)) continue;
      if (!this.reached(shot, 5, swing.a)) continue;
      swing.hit.add(shot);
      const v = Math.hypot(shot.vx, shot.vy) * 1.7;
      shot.vx = Math.cos(swing.a) * v;
      shot.vy = Math.sin(swing.a) * v;
      shot.ours = true;
      shot.t = 0;
      this.say('bat', shot.x, shot.y);
      this.freeze = 0.04;
    }
    const b = this.guardian;
    if (!b || swing.hit.has(b)) return;
    if (this.isBare(b) && this.reached(b, 12, swing.a)) {
      swing.hit.add(b);
      this.woundGuardian(b);
    } else if (this.w === b.w && this.reached(b, b.r, swing.a)) {
      swing.hit.add(b);
      this.say('clang', b.x, b.y);
    }
  }

  /** Whether a blow would hurt the guardian now. */
  isBare(b: Guardian): boolean {
    return b.state === 'stuck' && this.w !== b.w;
  }

  protected wound(foe: Foe, a: number, push: number): void {
    foe.hp--;
    foe.flash = 0.12;
    foe.knock = 0.13;
    foe.kx = Math.cos(a) * push;
    foe.ky = Math.sin(a) * push;
    foe.state = 'walk';
    foe.t = 0;
    this.freeze = 0.05;
    this.say('wound', foe.x, foe.y);
    if (foe.hp <= 0) this.end(foe, 'down');
  }

  protected end(foe: Foe, how: 'down' | 'fall'): void {
    this.foes = this.foes.filter((f) => f !== foe);
    this.say(how, foe.x, foe.y, { w: foe.w });
    if (how === 'down' && this.health < this.maxHealth && this.rng.chance(0.3))
      this.hearts.push({ x: foe.x, y: foe.y, w: foe.w });
  }

  protected hurt(x: number, y: number): void {
    const p = this.hero;
    if (p.safe > 0 || p.fallen > 0 || this.hunt) return;
    const a = Math.atan2(p.y - y, p.x - x);
    p.safe = HURT_AGAIN_S;
    p.knock = 0.16;
    p.kx = Math.cos(a) * 190;
    p.ky = Math.sin(a) * 190;
    p.swing = null;
    this.freeze = 0.07;
    this.hits++;
    this.say('hurt');
    this.lose(1);
  }

  private lose(amount: number): void {
    if (this.setup.practice || this.hunt) return;
    this.health = Math.max(0, this.health - amount);
    if (this.health > 0) return;
    this.falls++;
    this.hero.fallen = FALLEN_S;
    this.say('dead');
  }

  // ---------------------------------------------------------------- foes

  private moveFoes(dt: number): void {
    for (const foe of [...this.foes]) {
      foe.flash = Math.max(0, foe.flash - dt);
      if (foe.w === this.w) this.moveFoe(foe, dt * this.pace);
    }
  }

  protected moveFoe(foe: Foe, dt: number): void {
    const p = this.hero;
    foe.t += dt;
    const [dx, dy] = [p.x - foe.x, p.y - foe.y];
    const d = Math.hypot(dx, dy) || 1;
    const a = Math.atan2(dy, dx);
    if (foe.knock > 0) {
      foe.knock -= dt;
      this.slide(foe, foe.w, foe.kx * dt, foe.ky * dt, foe.r, 'thrown');
      if (this.isDrop(foe.w, cell(foe.x), cell(foe.y))) this.end(foe, 'fall');
      return;
    }
    if (foe.notice > 0) {
      foe.notice -= dt;
      return;
    }
    if (foe.state === 'walk') this.stalk(foe, dt, d, a);
    else if (foe.state === 'wind') {
      if (foe.t < 0.28) foe.aim = a;
      foe.face = foe.aim;
      if (foe.t <= 0.42) return;
      Object.assign(foe, { state: 'lunge', t: 0, struck: false });
      this.say('lunge', foe.x, foe.y);
    } else if (foe.state === 'lunge') {
      this.slide(
        foe,
        foe.w,
        Math.cos(foe.aim) * 215 * dt,
        Math.sin(foe.aim) * 215 * dt,
        foe.r,
        'foe',
      );
      if (!foe.struck && d < foe.r + HERO + 4) {
        foe.struck = true;
        this.hurt(foe.x, foe.y);
      }
      if (foe.t > 0.17) Object.assign(foe, { state: 'rest', t: 0 });
    } else if (foe.t > 0.6) Object.assign(foe, { state: 'walk', t: 0 });
  }

  private stalk(foe: Foe, dt: number, d: number, a: number): void {
    const p = this.hero;
    const turn = turnTo(foe.face, a);
    const shield = foe.shielded;
    foe.face +=
      Math.max(-1, Math.min(1, turn / 0.05)) * Math.min(Math.abs(turn), (shield ? 4.4 : 9) * dt);
    const pace = shield ? 40 : 54;
    if (d > 25) {
      const seen = this.clear(foe.w, foe, p, 'foe', HERO);
      const go = seen ? a : (this.wayRound(foe, foe.w, 'foe', 7) ?? a);
      let vx = Math.cos(go) * pace;
      let vy = Math.sin(go) * pace;
      for (const f of this.foes) {
        if (f === foe || f.w !== foe.w) continue;
        const apart = Math.hypot(foe.x - f.x, foe.y - f.y) || 1;
        if (apart >= 24) continue;
        vx += ((foe.x - f.x) / apart) * 40;
        vy += ((foe.y - f.y) / apart) * 40;
      }
      const { x, y } = foe;
      this.slide(foe, foe.w, vx * dt, vy * dt, foe.r, 'foe');
      if (Math.hypot(foe.x - x, foe.y - y) < 0.1) {
        foe.side ||= this.rng.chance(0.5) ? 1 : -1;
        const [ox, oy] = [-Math.sin(a) * foe.side, Math.cos(a) * foe.side];
        if (this.slide(foe, foe.w, ox * pace * dt, oy * pace * dt, foe.r, 'foe')) foe.side *= -1;
      }
    }
    if (d >= 36 || foe.t <= 0.35 || Math.abs(turnTo(foe.face, a)) >= 0.7) return;
    Object.assign(foe, { state: 'wind', t: 0, aim: a });
    this.say('wind', foe.x, foe.y);
  }

  protected shoot(x: number, y: number, a: number, v: number, w: Adventure2World): void {
    this.shots.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, w, t: 0, ours: false });
    this.say('shot', x, y, { w });
  }

  private moveShots(dt: number): void {
    for (const q of this.turrets) {
      q.t += dt;
      if (q.t < q.every) continue;
      q.t -= q.every;
      const [dx, dy] = WAYS[q.dir];
      this.shoot(at(q.x) + dx * 13, at(q.y) + dy * 13, Math.atan2(dy, dx), 112, q.w);
    }
    const p = this.hero;
    this.shots = this.shots.filter((shot) => {
      shot.x += shot.vx * dt;
      shot.y += shot.vy * dt;
      shot.t += dt;
      if (shot.t > 6) return false;
      if (this.stops(shot.w, cell(shot.x), cell(shot.y), 'shot')) {
        if (shot.w === this.w) this.say('pop', shot.x, shot.y);
        return false;
      }
      if (shot.ours) {
        const foe = this.foes.find(
          (f) => f.w === shot.w && Math.hypot(f.x - shot.x, f.y - shot.y) < f.r + 6,
        );
        if (foe) this.wound(foe, Math.atan2(shot.vy, shot.vx), 200);
        return !foe;
      }
      const hit = shot.w === this.w && Math.hypot(shot.x - p.x, shot.y - p.y) < 9 && p.safe <= 0;
      if (hit) this.hurt(shot.x, shot.y);
      return !hit;
    });
  }

  private burn(dt: number): void {
    const p = this.hero;
    this.burns = this.burns.filter((b) => (b.t -= dt) > 0);
    for (const b of this.burns)
      if (b.w === this.w && b.t < BURN_HOT && Math.hypot(b.x - p.x, b.y - p.y) < 13)
        this.hurt(b.x, b.y);
  }

  // ---------------------------------------------------------------- the guardian

  /** 1 to 3, a third of its strength each. */
  phase(b: Guardian): number {
    return b.hp > (b.max * 2) / 3 ? 1 : b.hp > b.max / 3 ? 2 : 3;
  }

  protected win(b: Guardian): void {
    this.won = true;
    this.foes = [];
    this.shots = [];
    this.burns = [];
    this.say('win', b.x, b.y, { big: true });
  }

  protected woundGuardian(b: Guardian): void {
    b.hp--;
    b.flash = 0.14;
    this.freeze = 0.07;
    this.say('wound', b.x, b.y, { big: true });
    if (++b.taken >= 3) b.t = Math.max(b.t, b.long - 0.25);
    if (b.hp <= 0) this.win(b);
    else this.weakened(b);
  }

  /** At each third of its strength a heart falls, and it gets angrier. */
  protected weakened(b: Guardian): void {
    if (b.hp !== Math.round(b.max / 3) && b.hp !== Math.round((b.max * 2) / 3)) return;
    this.hearts.push({ x: b.x + (b.x > ROOM_W / 2 ? -30 : 30), y: b.y, w: this.w });
    this.say('phase', b.x, b.y);
  }

  /** It is never hurt where it stands. It slams the world the hero is in and is
   * stuck there for a moment, with its heart bare in the other one. */
  protected moveGuardian(dt: number, b: Guardian): void {
    const p = this.hero;
    b.t += dt;
    b.flash = Math.max(0, b.flash - dt);
    const [dx, dy] = [p.x - b.x, p.y - b.y];
    const d = Math.hypot(dx, dy) || 1;
    const phase = this.phase(b);
    const raise = (twice: boolean) => {
      Object.assign(b, { state: 'raise', t: 0, twice, need: [1.05, 0.9, 0.8][phase - 1]! });
      this.say('raise', b.x, b.y);
    };
    if (b.state === 'stalk') {
      b.face = Math.atan2(dy, dx);
      if (this.w !== b.w) {
        b.away += dt;
        if (b.away <= 0.75) return;
        b.w = this.w;
        b.away = 0;
        b.t = Math.min(b.t, 0.5);
        this.say('bossCross', b.x, b.y);
        return;
      }
      b.away = 0;
      const pace = (42 + phase * 8) * this.pace * dt;
      if (d > 30) this.slide(b, b.w, (dx / d) * pace, (dy / d) * pace, b.r, 'guardian');
      if (d < b.r + HERO + 1) this.hurt(b.x, b.y);
      if (b.t > 1.7 - phase * 0.25) raise(phase === 3);
    } else if (b.state === 'raise') {
      if (b.t <= b.need) return;
      this.slam(b, phase);
      if (b.twice) {
        b.w = other(b.w);
        raise(false);
      } else Object.assign(b, { state: 'stuck', t: 0, taken: 0, long: 2.1 });
    } else if (b.t > b.long) Object.assign(b, { state: 'stalk', t: 0, away: 0.3 });
  }

  private slam(b: Guardian, phase: number): void {
    this.say('slam', b.x, b.y, { w: b.w });
    if (this.w === b.w) this.hurt(b.x, b.y);
    if (phase < 2) return;
    this.outburst(b);
  }

  /** What comes of its blow, by its temper. */
  protected outburst(b: Guardian): void {
    const { temper } = this.setup;
    // Where the hero went, if there is another world: it is not all safe there.
    const there = this.room.worlds.length > 1 ? other(b.w) : b.w;
    if (temper === 'embers')
      for (let n = 0; n < 9; n++) {
        const [x, y] = [this.rng.range(32, ROOM_W - 32), this.rng.range(32, ROOM_H - 32)];
        if (this.free(b.w, x, y, 8, 'hero') && Math.hypot(x - b.x, y - b.y) > 44)
          this.burns.push({ x, y, w: b.w, t: BURN_S });
      }
    if (temper === 'orbs') {
      const turn = this.rng.range(0, Math.PI);
      for (let n = 0; n < 8; n++) this.shoot(b.x, b.y, turn + (n * Math.PI) / 4, 74, there);
    }
    if (temper === 'guards' && !b.twice && this.foes.length < 2) {
      const [x, y] = [this.rng.int(4, COLS - 5), this.rng.int(3, ROWS - 4)];
      if (this.stops(there, x, y, 'foe') || this.stops(b.w, x, y, 'foe')) return;
      const w = this.rng.chance(0.5) ? there : b.w;
      this.bring({ kind: 'grunt', x, y, w });
    }
  }
}
