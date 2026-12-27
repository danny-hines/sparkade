// Plays an adventure by itself, for the attract mode and the library's
// previews: fights what is near, takes what lies about, then walks on into
// the nearest room it has not seen.
import type { AABB, HeldButtons } from '@sparkade/engine';
import { TILE_SIZE } from '@sparkade/shared';

const STEP = 1 / 60;
/** Frames between two looks round for something to do; it steers every frame. */
const LOOK_EVERY = 6;
const NO_WAY = 999;
/** How far ahead it looks for what would hurt it. */
const WARNING = 0.45;
/** The same for a foe it is about to strike: it stands its ground. */
/** How long with nothing to strike at and no way on. */
const GIVE_UP_S = 12;
const WARNING_ARMED = 0.15;

type Way = 'UP' | 'DOWN' | 'LEFT' | 'RIGHT';
const WAYS: Record<Way, { dx: number; dy: number }> = {
  UP: { dx: 0, dy: -1 },
  DOWN: { dx: 0, dy: 1 },
  LEFT: { dx: -1, dy: 0 },
  RIGHT: { dx: 1, dy: 0 },
};
const DOOR_WAY = { n: 'UP', s: 'DOWN', w: 'LEFT', e: 'RIGHT' } as const;

export interface PilotDoor {
  dir: keyof typeof DOOR_WAY;
  /** Passable now, or once it is bumped with the key in hand. */
  opens: boolean;
  neighbor: number;
  cells: readonly { tx: number; ty: number }[];
}

export interface PilotBeing extends AABB {
  /** What it does: 'foe' and 'boss' hurt; 'loot' is walked onto; 'captive' is
   * spoken to. */
  kind: 'foe' | 'boss' | 'loot' | 'captive';
  /** Pixels a second towards the player, or its own way when `vx` is given. */
  speed: number;
  vx?: number;
  vy?: number;
}

/** What the bot sees of the game: what a player sees, in numbers. */
export interface AdventurePilotView {
  room: number;
  cols: number;
  rows: number;
  /** Whether the hero can stand in a cell; 'pain' is a live hazard. */
  cell(tx: number, ty: number): 'free' | 'solid' | 'pain';
  player: AABB;
  speed: number;
  safe: boolean;
  /** Seconds until the next swing. */
  swingIn: number;
  reach: number;
  thickness: number;
  secondary: 'shot' | 'returning' | 'blast' | null;
  beings: readonly PilotBeing[];
  shots: readonly { x: number; y: number; vx: number; vy: number }[];
  /** None while the room is sealed. */
  doors: readonly PilotDoor[];
  /** The rooms next to a room, as far as they can be walked to. */
  nextTo(room: number): readonly number[];
  seen(room: number): boolean;
}

interface Goal {
  /** What it is, for giving it up. */
  key: string;
  x: number;
  y: number;
  door?: PilotDoor;
}

export class AdventurePilot {
  private frame = 0;
  private way: Way | null = null;
  private pressed = { B: false, Y: false, A: false };
  private room = -1;
  private roomT = 0;
  /** Since it last struck out, or came into another room. */
  private idleT = 0;
  private secondaryIn = 0;
  private lastX = 0;
  private lastY = 0;
  private stillT = 0;
  private strayT = 0;
  private visits = new Map<number, number>();
  /** Things it could not get to, by place, until when. */
  private givenUp = new Map<string, number>();
  private goal: Goal | null = null;
  /** Steps to the goal from every cell of the room. */
  private lead: Int16Array = new Int16Array(0);
  private t = 0;
  private seed = 11;

  private random(): number {
    this.seed = (this.seed * 16807) % 2147483647;
    return this.seed / 2147483647;
  }

  think(view: AdventurePilotView): HeldButtons | null {
    this.t += STEP;
    this.roomT += STEP;
    this.secondaryIn = Math.max(0, this.secondaryIn - STEP);
    this.idleT += STEP;
    if (this.idleT > GIVE_UP_S) {
      // It says so, and goes on trying.
      this.idleT = 0;
      return null;
    }
    if (view.room !== this.room) {
      this.idleT = 0;
      this.room = view.room;
      this.roomT = 0;
      this.stillT = 0;
      this.goal = null;
      this.frame = 0;
      this.givenUp.clear();
      this.visits.set(view.room, (this.visits.get(view.room) ?? 0) + 1);
    }
    const { player } = view;
    if (Math.hypot(player.x - this.lastX, player.y - this.lastY) > 14) {
      this.lastX = player.x;
      this.lastY = player.y;
      this.stillT = 0;
    } else this.stillT += STEP;
    if (this.stillT > 2.2) {
      // Held up by something it does not see: forget it, and stray a little.
      if (this.goal) this.givenUp.set(this.goal.key, this.t + 8);
      this.goal = null;
      this.stillT = 0;
      this.strayT = 0.5;
      this.way = (Object.keys(WAYS) as Way[])[Math.floor(this.random() * 4)]!;
    }
    this.strayT = Math.max(0, this.strayT - STEP);

    const held: HeldButtons = {};
    if (this.frame++ % LOOK_EVERY === 0) this.choose(view);
    if (this.strayT === 0) this.way = this.safest(view, this.goal && this.towards(view, this.goal));
    if (this.way) held[this.way] = true;
    // Each of these acts when it goes down, so it is let go in between.
    const strike = this.strikes(view);
    if (strike) this.idleT = 0;
    held.B = strike && !this.pressed.B;
    held.Y = this.throws(view) && !this.pressed.Y;
    held.A = !this.pressed.A && this.speaks(view);
    this.pressed = { B: !!held.B, Y: !!held.Y, A: !!held.A };
    if (held.Y) this.secondaryIn = 0.9;
    return held;
  }

  private choose(view: AdventurePilotView): void {
    const { player } = view;
    const cx = player.x + player.w / 2;
    const cy = player.y + player.h / 2;
    const cell = (x: number, y: number) =>
      Math.floor(y / TILE_SIZE) * view.cols + Math.floor(x / TILE_SIZE);
    const far = this.stepsFrom(view, cell(cx, cy));
    const at = (x: number, y: number): number => far[cell(x, y)] ?? NO_WAY;

    let best: Goal | null = null;
    let least = NO_WAY;
    const offer = (key: string, worth: number, x: number, y: number, door?: PilotDoor) => {
      if (worth >= least || (this.givenUp.get(key) ?? 0) > this.t) return;
      best = { x, y, key, door };
      least = worth;
    };
    for (const one of view.beings) {
      const x = one.x + one.w / 2;
      const y = one.y + one.h / 2;
      if (one.kind === 'loot' || one.kind === 'captive')
        offer(`${one.kind}${cell(x, y)}`, at(x, y) - 3, x, y);
      else if (one.kind === 'boss' || this.roomT < 14) {
        // Stand beside it, a blow away, on the side that is nearest.
        const gapX = (player.w + one.w) / 2 + view.reach * 0.6;
        const gapY = (player.h + one.h) / 2 + view.reach * 0.6;
        for (const [sx, sy] of [
          [x - gapX, y],
          [x + gapX, y],
          [x, y - gapY],
          [x, y + gapY],
        ] as const)
          offer(one.kind, at(sx, sy) + Math.hypot(sx - cx, sy - cy) / 200, sx, sy);
      }
    }
    if (least > 14) {
      const door = this.wayOut(view, far);
      if (door) {
        const { tx, ty } = door.cells[0]!;
        offer(`door${door.dir}`, 14, (tx + 0.5) * TILE_SIZE, (ty + 0.5) * TILE_SIZE, door);
      }
    }
    this.goal = best;
    if (!best) return;
    const goal = best as Goal;
    const { dx, dy } = goal.door ? WAYS[DOOR_WAY[goal.door.dir]] : { dx: 0, dy: 0 };
    this.lead = this.stepsFrom(view, cell(goal.x, goal.y) - dy * view.cols - dx);
  }

  /** The next step to a place. */
  private towards(view: AdventurePilotView, goal: Goal): Way | null {
    const { player, cols } = view;
    const cx = player.x + player.w / 2;
    const cy = player.y + player.h / 2;
    const tx = Math.floor(cx / TILE_SIZE);
    const ty = Math.floor(cy / TILE_SIZE);
    const vertical = (d: number): Way => (d > 0 ? 'DOWN' : 'UP');
    const level = (d: number): Way => (d > 0 ? 'RIGHT' : 'LEFT');
    const { door } = goal;
    if (door) {
      const { dx, dy } = WAYS[DOOR_WAY[door.dir]];
      const near = (x: number, y: number) => door.cells.some((c) => c.tx === x && c.ty === y);
      if (near(tx, ty) || near(tx + dx, ty + dy)) {
        // Clear of both posts, then out; a shut one opens on the bump.
        const low = (dx ? door.cells[0]!.ty : door.cells[0]!.tx) * TILE_SIZE;
        const high = low + door.cells.length * TILE_SIZE;
        const middle = dx ? cy : cx;
        const half = (dx ? player.h : player.w) / 2 + 1;
        const aside = middle - half < low ? 1 : middle + half > high ? -1 : 0;
        return aside ? (dx ? vertical(aside) : level(aside)) : DOOR_WAY[door.dir];
      }
    }
    const here = this.lead[ty * cols + tx] ?? NO_WAY;
    if (here === 0 || here === NO_WAY) {
      const dx = goal.x - cx;
      const dy = goal.y - cy;
      if (Math.abs(dx) < 1.5 && Math.abs(dy) < 1.5) return null;
      return Math.abs(dx) > Math.abs(dy) ? level(dx) : vertical(dy);
    }
    // Straight on where that is as short.
    let next: Way | null = null;
    for (const way of [this.way, ...(Object.keys(WAYS) as Way[])]) {
      if (!way) continue;
      const { dx, dy } = WAYS[way];
      if ((this.lead[(ty + dy) * cols + tx + dx] ?? NO_WAY) < here) {
        next = way;
        break;
      }
    }
    if (!next) return null;
    // Into the middle of the lane first, so no corner catches it.
    const { dx } = WAYS[next];
    const off = dx ? (ty + 0.5) * TILE_SIZE - cy : (tx + 0.5) * TILE_SIZE - cx;
    if (Math.abs(off) > 1.9) return dx ? vertical(off) : level(off);
    return next;
  }

  /** The way it wants to go, or the nearest to it that is not about to hurt. */
  private safest(view: AdventurePilotView, wanted: Way | null): Way | null {
    if (view.safe) return wanted;
    let best = wanted;
    let least = this.danger(view, wanted);
    if (least === 0) return wanted;
    for (const way of [null, ...(Object.keys(WAYS) as Way[])]) {
      if (way === wanted) continue;
      const danger = this.danger(view, way) + 0.05;
      if (danger < least) [best, least] = [way, danger];
    }
    return best;
  }

  /** How soon going one way hurts: 0 not for a while, 1 at once. */
  private danger(view: AdventurePilotView, way: Way | null): number {
    const { player } = view;
    const { dx, dy } = way ? WAYS[way] : { dx: 0, dy: 0 };
    let { x, y } = player;
    const dt = 0.05;
    for (let t = dt; t <= WARNING; t += dt) {
      const nx = x + dx * view.speed * dt;
      const ny = y + dy * view.speed * dt;
      const kind = view.cell(
        Math.floor((nx + player.w / 2 + (dx * player.w) / 2) / TILE_SIZE),
        Math.floor((ny + player.h / 2 + (dy * player.h) / 2) / TILE_SIZE),
      );
      if (kind !== 'solid') [x, y] = [nx, ny];
      if (kind === 'pain') return 1 - t;
      for (const one of view.beings) {
        if (one.kind !== 'foe' && one.kind !== 'boss') continue;
        if (view.swingIn < 0.1 && t > WARNING_ARMED) continue;
        const ox = one.x + one.w / 2;
        const oy = one.y + one.h / 2;
        const gone = Math.hypot(x + player.w / 2 - ox, y + player.h / 2 - oy) || 1;
        const step = Math.min(gone, one.speed * t);
        const ex =
          ox + (one.vx !== undefined ? one.vx * t : ((x + player.w / 2 - ox) / gone) * step);
        const ey =
          oy + (one.vy !== undefined ? one.vy * t : ((y + player.h / 2 - oy) / gone) * step);
        if (
          Math.abs(ex - x - player.w / 2) < (one.w + player.w) / 2 + 1 &&
          Math.abs(ey - y - player.h / 2) < (one.h + player.h) / 2 + 1
        )
          return 1 - t;
      }
      for (const shot of view.shots) {
        const sx = shot.x + shot.vx * t;
        const sy = shot.y + shot.vy * t;
        if (sx > x - 5 && sx < x + player.w + 5 && sy > y - 5 && sy < y + player.h + 5)
          return 1 - t;
      }
    }
    return 0;
  }

  /** Which door: the first on the way to the nearest room not seen yet, or
   * the one it has used least. */
  private wayOut(view: AdventurePilotView, far: Int16Array): PilotDoor | null {
    let best: PilotDoor | null = null;
    let least = Infinity;
    for (const door of view.doors) {
      if (!door.opens || (this.givenUp.get(`door${door.dir}`) ?? 0) > this.t) continue;
      const { dx, dy } = WAYS[DOOR_WAY[door.dir]];
      const before = door.cells[0]!;
      const steps = far[(before.ty - dy) * view.cols + before.tx - dx] ?? NO_WAY;
      if (steps === NO_WAY) continue;
      let rooms = Infinity;
      const queue: [number, number][] = [[door.neighbor, 0]];
      const known = new Set([view.room, door.neighbor]);
      for (const [room, away] of queue) {
        if (!view.seen(room)) {
          rooms = away;
          break;
        }
        for (const next of view.nextTo(room))
          if (!known.has(next)) {
            known.add(next);
            queue.push([next, away + 1]);
          }
      }
      const worth =
        (rooms === Infinity ? 1000 : rooms * 40) +
        (this.visits.get(door.neighbor) ?? 0) * 30 +
        steps;
      if (worth < least) [best, least] = [door, worth];
    }
    return best;
  }

  /** Steps from one cell to every other; NO_WAY where none lead. */
  private stepsFrom(view: AdventurePilotView, start: number): Int16Array {
    const { cols, rows } = view;
    const far = new Int16Array(cols * rows).fill(NO_WAY);
    if (start < 0 || start >= far.length) return far;
    far[start] = 0;
    const queue = [start];
    for (const cell of queue) {
      const x = cell % cols;
      const y = Math.floor(cell / cols);
      for (const way of Object.keys(WAYS) as Way[]) {
        const nx = x + WAYS[way].dx;
        const ny = y + WAYS[way].dy;
        const next = ny * cols + nx;
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows || far[next] !== NO_WAY) continue;
        if (view.cell(nx, ny) !== 'free') continue;
        far[next] = far[cell]! + 1;
        queue.push(next);
      }
    }
    return far;
  }

  /** Whether something to hit is in front of it, within reach. It faces where
   * it walks, so it steps towards a foe beside it first. */
  private strikes(view: AdventurePilotView): boolean {
    if (view.swingIn > 0) return false;
    const { player, reach, thickness } = view;
    const cx = player.x + player.w / 2;
    const cy = player.y + player.h / 2;
    for (const one of view.beings) {
      if (one.kind !== 'foe' && one.kind !== 'boss') continue;
      const dx = one.x + one.w / 2 - cx;
      const dy = one.y + one.h / 2 - cy;
      const level = Math.abs(dy) < (thickness + one.h) / 2 - 1;
      const upright = Math.abs(dx) < (thickness + one.w) / 2 - 1;
      const near = level
        ? Math.abs(dx) - (player.w + one.w) / 2 < reach - 1
        : upright && Math.abs(dy) - (player.h + one.h) / 2 < reach - 1;
      if (!near) continue;
      this.way = level ? (dx > 0 ? 'RIGHT' : 'LEFT') : dy > 0 ? 'DOWN' : 'UP';
      return true;
    }
    return false;
  }

  private throws(view: AdventurePilotView): boolean {
    if (!view.secondary || this.secondaryIn > 0 || !this.way) return false;
    const { player } = view;
    const { dx, dy } = WAYS[this.way];
    return view.beings.some((one) => {
      if (one.kind !== 'foe' && one.kind !== 'boss') return false;
      const ox = one.x + one.w / 2 - player.x - player.w / 2;
      const oy = one.y + one.h / 2 - player.y - player.h / 2;
      if (view.secondary === 'blast') return Math.hypot(ox, oy) < 34;
      const ahead = ox * dx + oy * dy;
      const aside = Math.abs(ox * dy + oy * dx);
      return (
        ahead > 28 && ahead < (view.secondary === 'returning' ? 70 : 170) && aside < one.h / 2 + 3
      );
    });
  }

  private speaks(view: AdventurePilotView): boolean {
    const { player } = view;
    return view.beings.some(
      (one) =>
        one.kind === 'captive' &&
        Math.hypot(
          one.x + one.w / 2 - player.x - player.w / 2,
          one.y + one.h / 2 - player.y - player.h / 2,
        ) < 18,
    );
  }
}
