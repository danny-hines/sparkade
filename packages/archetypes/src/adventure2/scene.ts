// Draws a room as it stands in one of its two worlds: its ground, everything in
// it from the back to the front, and the short-lived effects over it. In world
// units, from the room's top left corner.
import {
  ADVENTURE2_COLS as COLS,
  type Adventure2Figure,
  type Adventure2Weapon,
  type Adventure2World,
} from '@sparkade/shared';
import type { BossDeath } from '@sparkade/engine';
import { HookSim } from './hook-sim';
import { PLAIN, type Look } from './look';
import {
  BURN_HOT,
  BURN_S,
  other,
  type Foe,
  type Guardian,
  type Shot,
  type Stone,
  type Adventure2Sim,
} from './sim';
import { ROOM_H, ROOM_W, T, at, doorTiles } from './tiles';

const INK = '#17181c';
const EMBER = '#ff6a4d';
/** Seconds for two steps of the hero's run: at the hero's speed the feet hardly
 * slide, and each of eight frames stays up for four of the screen's. */
const RUN_CYCLE = 32 / 60;
/** When the next frame of a swing comes (seconds in), by how many it has. */
const SWING_CUTS: Readonly<Record<number, readonly number[]>> = {
  4: [0.025, 0.07, 0.12],
  6: [0.025, 0.05, 0.075, 0.1, 0.125],
};
/** Which of its frames a foe shows. Six, calculated: four steps, drawn back,
 * striking. Twelve, filmed: eight steps, standing, drawn back, throwing, landed;
 * two steps take it 36 units, and the blow stays out a moment. */
function foeFrame({ state, t, kind }: Foe, walks: boolean, frames: number): number {
  if (frames < 12) {
    if (state === 'wind') return 4;
    if (state === 'lunge') return 5;
    return walks ? Math.floor(t / 0.11) % 4 : 0;
  }
  if (state === 'wind') return t < 0.05 ? 8 : 9;
  if (state === 'lunge') return t < 0.05 ? 10 : 11;
  if (state === 'rest') return t < 0.2 ? 11 : 8;
  return walks ? Math.floor(t / (kind === 'shield' ? 0.112 : 0.083)) % 8 : 8;
}
const clamp = (v: number, least = 0, most = 1) => Math.max(least, Math.min(most, v));

/** The guardian's frame. Six: two steps, arms out, fists up, down, slumped.
 * Sixteen, filmed: eight steps, arms leaving the sides, out, up, high, coming
 * down; then stuck: sunk, breathing in, pulling free. */
function guardianFrame(b: Guardian, clock: number, here: boolean, frames: number): number {
  const lift = b.t / b.need;
  if (frames < 16) {
    if (b.state === 'raise') return lift < 0.35 ? 2 : 3;
    if (b.state === 'aim') return 2;
    if (b.state === 'heave') return 3;
    if (b.state === 'stuck' || b.state === 'reel') return b.t < 0.4 ? 4 : 5;
    return Math.floor(clock * 3) % 2;
  }
  if (b.state === 'raise') {
    if (b.need - b.t < 0.07) return 12;
    return lift < 0.13 ? 8 : lift < 0.27 ? 9 : lift < 0.42 ? 10 : 11;
  }
  if (b.state === 'stuck' || b.state === 'reel')
    return b.long - b.t < 0.15 ? 15 : 13 + (Math.floor(b.t / 0.42) % 2);
  if (b.state === 'dragged') return 13;
  if (b.state === 'aim') return lift < 0.25 ? 8 : 9;
  if (b.state === 'heave') return lift < 0.3 ? 9 : lift < 0.85 ? 11 : 12;
  // It stands still while the hero is in the other world.
  return here ? Math.floor(clock / 0.12) % 8 : 1;
}

/** Which frame of throwing the hook the hero shows, and flying after it: drawn
 * back, flung, two of the arm held out, two of heaving, two in the air. */
function hookFrame({ line, zip }: HookSim): number {
  if (zip) return 6 + (Math.floor(zip.t / 0.09) % 2);
  if (!line) return 2;
  if (line.heave > 0) return line.heave > 0.13 ? 4 : 5;
  if (line.back) return line.at > 40 ? 4 : 1;
  return line.t < 0.04 ? 0 : line.t < 0.09 ? 1 : 2 + (Math.floor(line.t / 0.1) % 2);
}

export interface SceneColours {
  /** The hero's, where nobody is painted. */
  hero: string;
  foe: string;
  /** What is good to reach: an open way, a plate that is held down. */
  good: string;
  gold: string;
}

interface Bit {
  x: number;
  y: number;
  t: number;
  long: number;
  colour: string;
  /** A ring's last radius, or a falling body's first. */
  ring?: number;
  fall?: number;
  /** Where a lost shield flies to. */
  to?: { x: number; y: number };
}

/** Each weapon as shapes along the arm: [reach, side] points, and a colour. */
const STEEL = '#dfe6f2';
const SHADE = '#9fb0cc';
const WOOD = '#7a4a2a';
type Shape = readonly [colour: string, points: readonly (readonly [number, number])[]];
const WEAPONS: Record<Adventure2Weapon, { long: number; shapes: (r: number) => Shape[] }> = {
  sword: {
    long: 17,
    shapes: (r) => [
      [
        WOOD,
        [
          [-3, -0.8],
          [1, -0.8],
          [1, 0.8],
          [-3, 0.8],
        ],
      ],
      [
        STEEL,
        [
          [1.6, -1.5],
          [r - 2.5, -1.3],
          [r + 1, 0],
          [r - 2.5, 1.3],
          [1.6, 1.5],
        ],
      ],
      [
        SHADE,
        [
          [1.6, 0],
          [r + 1, 0],
          [r - 2.5, 1.3],
          [1.6, 1.5],
        ],
      ],
      [
        '#e0b04a',
        [
          [0.6, -3],
          [2, -3],
          [2, 3],
          [0.6, 3],
        ],
      ],
    ],
  },
  axe: {
    long: 15,
    shapes: (r) => [
      [
        WOOD,
        [
          [-4, -0.9],
          [r, -0.9],
          [r, 0.9],
          [-4, 0.9],
        ],
      ],
      [
        STEEL,
        [
          [r - 5.5, 0.6],
          [r - 7.5, 6],
          [r + 1.5, 6],
          [r - 0.5, 0.6],
        ],
      ],
      [
        SHADE,
        [
          [r - 7.5, 6],
          [r + 1.5, 6],
          [r + 0.8, 4.4],
          [r - 6.8, 4.4],
        ],
      ],
    ],
  },
  hammer: {
    long: 15,
    shapes: (r) => [
      [
        WOOD,
        [
          [-4, -0.9],
          [r, -0.9],
          [r, 0.9],
          [-4, 0.9],
        ],
      ],
      [
        STEEL,
        [
          [r - 4.5, -4.6],
          [r + 1.5, -4.6],
          [r + 1.5, 4.6],
          [r - 4.5, 4.6],
        ],
      ],
      [
        SHADE,
        [
          [r - 1, -4.6],
          [r + 1.5, -4.6],
          [r + 1.5, 4.6],
          [r - 1, 4.6],
        ],
      ],
    ],
  },
  staff: {
    long: 18,
    shapes: (r) => [
      [
        WOOD,
        [
          [-7, -0.9],
          [r - 2, -0.9],
          [r - 2, 0.9],
          [-7, 0.9],
        ],
      ],
      [
        '#e0b04a',
        [
          [r - 3, -1.8],
          [r - 1.5, -1.8],
          [r - 1.5, 1.8],
          [r - 3, 1.8],
        ],
      ],
      [
        STEEL,
        [
          [r - 1.5, -2.4],
          [r + 1.5, -1.6],
          [r + 2.6, 0],
          [r + 1.5, 1.6],
          [r - 1.5, 2.4],
        ],
      ],
    ],
  },
};

/** Which row of a sheet faces that way, and whether to mirror it: rows face the
 * camera, right and away. */
function facing(fx: number, fy: number): { row: number; flip: boolean; across: boolean } {
  const across = Math.abs(fx) >= Math.abs(fy) * 0.9;
  return { row: across ? 1 : fy > 0 ? 0 : 2, flip: across && fx < 0, across };
}

export class Scene {
  /** What else stands in the room, and how far down. */
  extras: readonly { y: number; draw(x: CanvasRenderingContext2D): void }[] = [];
  private bits: Bit[] = [];
  private t = 0;

  constructor(
    private x: CanvasRenderingContext2D,
    public look: Look,
    private colours: SceneColours,
    private weapon: Adventure2Weapon,
  ) {}

  tick(dt: number): void {
    this.t += dt;
    for (const bit of this.bits) bit.t += dt;
    this.bits = this.bits.filter((bit) => bit.t < bit.long);
  }

  clear(): void {
    this.bits = [];
  }

  ring(x: number, y: number, ring: number, colour: string, long = 0.35): void {
    this.bits.push({ x, y, ring, colour, long, t: 0 });
  }

  /** Something drops out of sight. */
  sink(x: number, y: number, fall: number, colour: string): void {
    this.bits.push({ x, y, fall, colour, long: 0.6, t: 0 });
  }

  /** A shield comes flying to whoever hooked it away, turning over. */
  lose(x: number, y: number, to: { x: number; y: number }): void {
    this.bits.push({ x, y, to: { ...to }, colour: '', long: 0.45, t: 0 });
  }

  effects(): void {
    const { x } = this;
    for (const { x: a, y: b, t, long, colour, ring, fall, to } of this.bits) {
      const u = t / long;
      if (to) {
        x.globalAlpha = Math.min(1, (1 - u) * 3);
        const [c, d] = [a + (to.x - a) * u * 0.85, b + (to.y - b) * u * 0.85];
        const up = 9 + Math.sin(u * Math.PI) * 16;
        if (!this.look.turned(x, 'shield', c, d - up, u * 9, 1)) this.plank(c, d - up, u * 9, 0);
        continue;
      }
      x.globalAlpha = 1 - u;
      if (ring) {
        x.strokeStyle = colour;
        x.lineWidth = 3 * (1 - u) + 0.4;
        x.beginPath();
        x.arc(a, b, ring * (0.3 + 0.7 * Math.sqrt(u)), 0, Math.PI * 2);
        x.stroke();
      }
      if (fall) this.oval(a, b + u * 6, fall * (1 - u), fall * (1 - u), colour);
    }
    x.globalAlpha = 1;
  }

  // ---- shapes

  private oval(a: number, b: number, rx: number, ry: number, colour: string): void {
    const { x } = this;
    x.fillStyle = colour;
    x.beginPath();
    x.ellipse(a, b, Math.max(0, rx), Math.max(0, ry), 0, 0, Math.PI * 2);
    x.fill();
  }
  private box(a: number, b: number, w: number, h: number, colour: string, round = 0): void {
    const { x } = this;
    x.fillStyle = colour;
    if (!round) {
      x.fillRect(a, b, w, h);
      return;
    }
    x.beginPath();
    x.roundRect(a, b, w, h, round);
    x.fill();
  }
  heart(a: number, b: number, k: number, colour = '#ff5f7e'): void {
    const { x } = this;
    x.save();
    x.translate(a, b);
    x.scale(k, k);
    x.fillStyle = colour;
    x.beginPath();
    x.moveTo(0, 5);
    x.bezierCurveTo(-8, -1, -5, -7, 0, -2.6);
    x.bezierCurveTo(5, -7, 8, -1, 0, 5);
    x.fill();
    x.restore();
  }

  // ---- a room

  draw(sim: Adventure2Sim, w: Adventure2World, live: boolean, dying: BossDeath | null): void {
    const { x } = this;
    x.drawImage(
      this.look.ground(sim.area, sim.ix, sim.room, w),
      0,
      0,
      COLS * T,
      sim.room.worlds[w]!.length * T,
    );
    this.floorThings(sim, w);
    const hook = sim instanceof HookSim ? sim : null;
    const standing: [number, () => void][] = [];
    for (const stone of sim.stones) standing.push([stone.sy + 6, () => this.stone(sim, stone, w)]);
    for (const post of sim.room.posts ?? [])
      standing.push([at(post.y) + 6, () => this.post(at(post.x), at(post.y))]);
    for (const turret of sim.turrets)
      if (turret.w === w)
        standing.push([
          at(turret.y),
          () => this.turret(at(turret.x), at(turret.y), turret.every - turret.t < 0.35),
        ]);
    for (const foe of sim.foes)
      standing.push([
        foe.y + 5,
        () => {
          // Those of the other world show faintly.
          x.globalAlpha = foe.w === w ? 1 : 0.24;
          this.foe(foe);
          x.globalAlpha = 1;
        },
      ]);
    for (const shot of sim.shots) if (shot.w === w) standing.push([shot.y, () => this.shot(shot)]);
    for (const { y, draw } of this.extras) standing.push([y, () => draw(x)]);
    const { guardian } = sim;
    if (guardian && (guardian.hp > 0 || dying?.bossVisible))
      standing.push([guardian.y + 12, () => this.guardian(guardian, w, dying)]);
    if (live) standing.push([sim.hero.y + 5.5, () => this.hero(sim)]);
    if (live && hook && (hook.line || hook.zip))
      standing.push([this.lineFoot(hook), () => this.line(hook)]);
    standing.sort((p, q) => p[0] - q[0]);
    for (const [, draw] of standing) draw();
    if (live && guardian?.state === 'raise' && guardian.w === w) {
      x.globalAlpha = 0.08 + 0.3 * clamp(guardian.t / guardian.need) ** 2;
      this.box(0, 0, COLS * T, sim.room.worlds[w]!.length * T, '#e2503f');
      x.globalAlpha = 1;
    }
    if (live && hook?.aimed) this.aim(hook.aimed);
    if (live && guardian?.state === 'aim') this.path(guardian);
  }

  // ---- the hook

  private post(a: number, b: number): void {
    const { x } = this;
    this.oval(a, b + 6, 7.5, 3.2, '#0005');
    if (this.look.prop(x, 'post', a, b + 8)) return;
    this.box(a - 3.6, b - 14, 7.2, 21, INK, 2.5);
    this.box(a - 2.6, b - 13, 5.2, 19, WOOD, 2);
    this.box(a - 4.6, b - 15, 9.2, 5.4, INK, 2);
    this.box(a - 3.6, b - 14, 7.2, 3.4, this.colours.gold, 1.5);
  }

  /** In the wall at the edge of a room; pulled, it hangs lower and dull. */
  private wallRing(a: number, b: number, pulled: boolean): void {
    const { x } = this;
    const y = b < T ? b + 1 + (pulled ? 4 : 0) : b - 1;
    if (pulled) x.globalAlpha = 0.55;
    this.oval(a, y, 9, 9, pulled ? '#0005' : '#ffe9a855');
    if (!this.look.turned(x, 'ring', a, y, 0, 1)) {
      x.strokeStyle = INK;
      x.lineWidth = 4;
      x.beginPath();
      x.arc(a, y, 5, 0, Math.PI * 2);
      x.stroke();
      x.strokeStyle = this.colours.gold;
      x.lineWidth = 2.2;
      x.stroke();
    }
    x.globalAlpha = 1;
  }

  /** What the hook would catch: four small corners round it. */
  private aim(to: { kind: string; x: number; y: number }): void {
    const { x } = this;
    const big = to.kind === 'guardian' ? 20 : 10.5;
    const r = big + Math.sin(this.t * 7) * 0.8;
    const y = to.y - (to.kind === 'guardian' ? 8 : to.kind === 'ring' ? 0 : 4);
    for (const [colour, wide] of [
      [INK, 3],
      [this.colours.good, 1.5],
    ] as const) {
      x.strokeStyle = colour;
      x.lineWidth = wide;
      x.beginPath();
      for (const [sx, sy] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ] as const) {
        x.moveTo(to.x + sx * r, y + sy * (r - 4));
        x.lineTo(to.x + sx * r, y + sy * r);
        x.lineTo(to.x + sx * (r - 4), y + sy * r);
      }
      x.stroke();
    }
  }

  /** Where the guardian is about to run. */
  private path(b: Guardian): void {
    const { x } = this;
    const u = clamp(b.t / b.need);
    x.save();
    x.translate(b.x, b.y + 4);
    x.rotate(b.aim);
    for (let n = 0; n < 5; n++) {
      x.globalAlpha = clamp(u * 6 - n) * 0.5;
      x.fillStyle = '#ff5a48';
      const far = 26 + n * 17;
      x.beginPath();
      x.moveTo(far, -8);
      x.lineTo(far + 9, 0);
      x.lineTo(far, 8);
      x.lineTo(far + 3, 0);
      x.closePath();
      x.fill();
    }
    x.restore();
  }

  /** From the hand that threw it, which way the hero shows. */
  private hand(sim: Adventure2Sim): [number, number] {
    const { x, y, fx, fy } = sim.hero;
    const { row, flip, across } = facing(fx, fy);
    const painted = this.look.figure('heroHook');
    const frames = painted ? (painted.columns * painted.rows) / 3 : 0;
    const at = painted?.hands?.[row * frames + hookFrame(sim as HookSim)];
    const [a, b] = at ?? [across ? 9 : row ? -5 : 5, row === 2 ? -15 : -9];
    return [x + a * (flip ? -1 : 1), y + 4.5 + b];
  }

  private head(sim: HookSim): [number, number, number] {
    const { line, zip, hero } = sim;
    if (zip) return [zip.hx, zip.hy - 7, Math.atan2(zip.hy - hero.y, zip.hx - hero.x)];
    const { a, at } = line!;
    return [hero.x + Math.cos(a) * at, hero.y - 6 + Math.sin(a) * at, a];
  }

  /** The line lies in front of whatever is nearer the top than its lower end. */
  private lineFoot(sim: HookSim): number {
    return Math.max(this.head(sim)[1] + 12, sim.hero.fy < -0.5 ? sim.hero.y + 5 : sim.hero.y + 6);
  }

  private line(sim: HookSim): void {
    const { x } = this;
    const [ax, ay] = this.hand(sim);
    const [bx, by, turn] = this.head(sim);
    const taut = !!sim.zip || !!sim.line?.heave;
    // It snakes on its way, and is straight when it pulls.
    const [dx, dy] = [bx - ax, by - ay];
    const long = Math.hypot(dx, dy) || 1;
    const sway = taut ? 0 : Math.sin(this.t * 40) * Math.min(5, long * 0.07);
    for (const [colour, wide] of [
      [INK, 2.6],
      [this.colours.gold, 1.2],
    ] as const) {
      x.strokeStyle = colour;
      x.lineWidth = wide;
      x.beginPath();
      x.moveTo(ax, ay);
      x.quadraticCurveTo(
        (ax + bx) / 2 - (dy / long) * sway,
        (ay + by) / 2 + (dx / long) * sway,
        bx,
        by,
      );
      x.stroke();
    }
    if (this.look.turned(x, 'tool', bx, by, turn + Math.PI / 2, 0.75)) return;
    x.save();
    x.translate(bx, by);
    x.rotate(turn);
    x.lineCap = 'round';
    for (const [colour, wide] of [
      [INK, 4.4],
      [STEEL, 2.2],
    ] as const) {
      x.strokeStyle = colour;
      x.lineWidth = wide;
      x.beginPath();
      x.moveTo(-3, 0);
      x.lineTo(4, 0);
      for (const s of [-1, 1]) {
        x.moveTo(4, 0);
        x.quadraticCurveTo(3, s * 5, -1, s * 5);
      }
      x.stroke();
    }
    x.restore();
  }

  /** Over everything: the wind there is, and the dark there may be. `lit` is 0
   * while the view slides from room to room. */
  air(sim: HookSim, lit: number): void {
    const { x } = this;
    const blows = Math.hypot(sim.wind.x, sim.wind.y);
    if (blows > 3) {
      const [c, s] = [sim.wind.x / blows, sim.wind.y / blows];
      const far = c ? ROOM_W : ROOM_H;
      const wide = c ? ROOM_H : ROOM_W;
      x.strokeStyle = '#fff';
      x.lineWidth = 1.1;
      x.globalAlpha = Math.min(1, blows / 40) * 0.42;
      x.beginPath();
      for (let n = 0; n < 16; n++) {
        const off = (n * 0.618034) % 1;
        const long = 26 + off * 34;
        const go = ((off * 5 + this.t * (0.9 + off * 0.5)) % 1) * (far + long * 2) - long;
        const side = ((n + 0.5) / 16) * wide;
        const [px, py] = c ? [c > 0 ? go : far - go, side] : [side, s > 0 ? go : far - go];
        x.moveTo(px, py);
        x.lineTo(px - c * long, py - s * long);
      }
      x.stroke();
      x.globalAlpha = 1;
    }
    if (sim.law === 'dark' && lit) this.dark(sim);
  }

  private veil: CanvasRenderingContext2D | null = null;

  /** Night, but for what gives light. A small picture drawn large: its edges are
   * soft, and it costs little. */
  private dark(sim: HookSim): void {
    const k = 1 / 8;
    if (!this.veil) {
      const canvas = document.createElement('canvas');
      canvas.width = ROOM_W * k;
      canvas.height = ROOM_H * k;
      this.veil = canvas.getContext('2d')!;
    }
    const v = this.veil;
    const { hero, room, guardian } = sim;
    v.globalCompositeOperation = 'source-over';
    v.clearRect(0, 0, ROOM_W * k, ROOM_H * k);
    v.fillStyle = 'rgba(6,8,20,0.84)';
    v.fillRect(0, 0, ROOM_W * k, ROOM_H * k);
    v.globalCompositeOperation = 'destination-out';
    const light = (a: number, b: number, r: number, bright = 1) => {
      const glow = v.createRadialGradient(a * k, b * k, 0, a * k, b * k, r * k);
      glow.addColorStop(0, `rgba(0,0,0,${bright})`);
      glow.addColorStop(0.5, `rgba(0,0,0,${bright * 0.75})`);
      glow.addColorStop(1, 'rgba(0,0,0,0)');
      v.fillStyle = glow;
      v.fillRect((a - r) * k, (b - r) * k, r * 2 * k, r * 2 * k);
    };
    const flicker = Math.sin(this.t * 6) * 1.5;
    light(hero.x, hero.y - 6, 84 + flicker);
    for (const q of room.posts ?? []) light(at(q.x), at(q.y) - 4, 34 + flicker, 0.85);
    for (const q of room.rings ?? []) light(at(q.x), at(q.y), 30, 0.85);
    for (const q of room.plates) light(at(q.x), at(q.y), 26, 0.6);
    for (const q of sim.stones) light(q.sx, q.sy, 26, 0.5);
    // Whatever can hurt shows itself.
    for (const q of sim.shots) light(q.x, q.y, 24, 0.9);
    for (const q of sim.burns) light(q.x, q.y, 24, 0.9);
    for (const q of sim.hearts) light(q.x, q.y, 22, 0.6);
    for (const q of sim.foes) light(q.x, q.y - 6, 24, q.state === 'wind' ? 0.9 : 0.5);
    for (const q of sim.hunt?.gems ?? []) light(q.x, q.y - 4, 24, 0.8);
    if (sim.item) light(at(sim.item.x), at(sim.item.y), 36, 0.9);
    if (guardian) light(guardian.x, guardian.y - 6, 58, 0.9);
    for (const door of room.doors)
      for (const q of doorTiles(door)) light(at(q.x), at(q.y), 30, door.on ? 0.8 : 0.5);
    const { x } = this;
    x.save();
    x.imageSmoothingEnabled = true;
    x.drawImage(v.canvas, 0, 0, ROOM_W, ROOM_H);
    x.restore();
  }

  private floorThings(sim: Adventure2Sim, w: Adventure2World): void {
    const { x, colours } = this;
    const { room } = sim;
    for (const id of sim.filled) this.filled((id % COLS) * T, Math.floor(id / COLS) * T, w);
    for (const q of room.plates) {
      const held = sim.stones.some((s) => s.x === q.x && s.y === q.y);
      this.box(q.x * T + 1, q.y * T + 1, T - 2, T - 2, '#0006', 2);
      this.box(q.x * T + 2, q.y * T + 2, T - 4, T - 4, held ? colours.good : colours.gold, 2);
      this.box(q.x * T + 5, q.y * T + 5, T - 10, T - 10, '#fff8', 1);
    }
    room.rings?.forEach((q, n) => this.wallRing(at(q.x), at(q.y), sim.pulled.has(n)));
    for (const q of room.pools) this.pool(at(q.x), at(q.y), other(w));
    if (room.back && !sim.item) this.pool(at(room.back.x), at(room.back.y), 0);
    if (w === 0)
      for (const door of room.doors) {
        const tiles = doorTiles(door);
        if (sim.isShut(door)) for (const q of tiles) this.bars(q.x * T, q.y * T);
        else if (door.on) this.arrow(tiles, door.side);
      }
    for (const burn of sim.burns) {
      if (burn.w !== w) continue;
      const hot = burn.t < BURN_HOT;
      this.oval(burn.x, burn.y, 10, 7.5, hot ? '#e2503fcc' : '#ff9b7a66');
      const lick = Math.abs(Math.sin(this.t * 9 + burn.x)) * 2;
      if (hot) this.oval(burn.x, burn.y - lick, 5 * clamp((burn.t / BURN_S) * 2), 3.6, '#ffb45a');
    }
    for (const heart of sim.hearts)
      if (heart.w === w) this.heart(heart.x, heart.y - 3 + Math.sin(this.t * 4) * 1.2, 1.1);
    for (const gem of sim.hunt?.gems ?? []) {
      // Those of the other world show faintly, as its foes do.
      x.globalAlpha = gem.w === w ? 1 : 0.24;
      this.gem(gem.x, gem.y);
    }
    x.globalAlpha = 1;
    if (sim.item && sim.itemShows()) this.item(sim, at(sim.item.x), at(sim.item.y));
    x.globalAlpha = 1;
  }

  private gem(a: number, b: number): void {
    const { x } = this;
    const y = b - 4 + Math.sin(this.t * 3.4 + a) * 1.6;
    this.oval(a, b + 5, 5, 2.2, '#0004');
    const cut = (colour: string, ...points: readonly (readonly [number, number])[]) => {
      x.fillStyle = colour;
      x.beginPath();
      for (const [c, d] of points) x.lineTo(a + c, y + d);
      x.closePath();
      x.fill();
    };
    cut(INK, [-3.6, -6.4], [3.6, -6.4], [7, -2], [0, 7.4], [-7, -2]);
    cut('#ffcf3f', [-3, -5.2], [3, -5.2], [5.5, -1.9], [0, 5.6], [-5.5, -1.9]);
    cut('#fff3b8', [-3, -5.2], [3, -5.2], [1.8, -1.9], [-1.8, -1.9]);
    cut('#e59a1c', [1.8, -1.9], [5.5, -1.9], [0, 5.6]);
    const beat = Math.sin(this.t * 5 + a * 0.7 + b);
    if (beat > 0.8) this.oval(a - 3, y - 4, (beat - 0.8) * 9, (beat - 0.8) * 9, '#ffffff');
  }

  private filled(px: number, py: number, w: Adventure2World): void {
    const { x } = this;
    // The stone's own top, sunk level with the floor.
    x.save();
    x.beginPath();
    x.rect(px, py, T, T);
    x.clip();
    const painted = this.look.prop(x, 'stone', px + T / 2, py + T + 5);
    if (!painted) this.box(px, py, T, T, PLAIN[w].lip);
    this.box(px, py, T, T, '#0a0c1a44');
    this.box(px, py, T, 3, '#0a0c1a66');
    x.restore();
  }

  private pool(a: number, b: number, to: Adventure2World): void {
    const { x } = this;
    const light = this.look.glow[to];
    const beat = Math.sin(this.t * 4) * 0.5 + 0.5;
    x.globalAlpha = 0.3 + beat * 0.3;
    this.oval(a, b, 15, 11, light);
    x.globalAlpha = 1;
    if (this.look.prop(x, 'pool', a, b + 10)) return;
    this.oval(a, b, 11, 8.5, '#d9d3c0');
    this.oval(a, b, 9, 6.7, PLAIN[to].floor);
    x.strokeStyle = light;
    x.lineWidth = 1.4;
    x.beginPath();
    x.ellipse(a, b, 9 - beat * 2, 6.7 - beat * 1.6, 0, 0, Math.PI * 2);
    x.stroke();
  }

  /** Iron, with a light in it in the colour of the world. */
  private bars(px: number, py: number): void {
    this.box(px, py, T, T, '#0008');
    this.box(px, py + 3.5, T, 3, INK);
    this.box(px, py + 4.2, T, 1.2, '#6d7486');
    for (const n of [1.2, 5.6, 10]) {
      this.box(px + n - 0.7, py - 1.5, 4.2, T + 2.5, INK, 1.6);
      this.box(px + n, py - 0.8, 2.8, T + 1.2, '#59607a', 1.2);
      this.box(px + n, py - 0.8, 1, T + 1.2, '#a9b2c9', 0.5);
      this.box(px + n + 0.3, py + 3.9, 2.2, 2.2, this.look.glow[0], 1);
    }
  }

  private arrow(tiles: readonly { x: number; y: number }[], side: string): void {
    const { x } = this;
    const [first, second] = tiles;
    const turn = { e: 0, s: Math.PI / 2, w: Math.PI, n: -Math.PI / 2 }[side]!;
    x.save();
    x.translate((at(first!.x) + at(second!.x)) / 2, (at(first!.y) + at(second!.y)) / 2);
    x.rotate(turn);
    const slide = (this.t * 14) % 8;
    for (const n of [0, 1]) {
      x.globalAlpha = 0.9 - n * 0.4;
      x.beginPath();
      x.moveTo(slide - n * 8 - 6, -5);
      x.lineTo(slide - n * 8, 0);
      x.lineTo(slide - n * 8 - 6, 5);
      x.closePath();
      x.fillStyle = this.colours.good;
      x.strokeStyle = INK;
      x.lineWidth = 1.4;
      x.stroke();
      x.fill();
    }
    x.restore();
  }

  private item(sim: Adventure2Sim, a: number, b: number): void {
    const { x } = this;
    const { what } = sim.item!;
    const y = b - 3 + Math.sin(this.t * 3) * 2;
    x.globalAlpha = 0.25 + Math.sin(this.t * 5) * 0.1;
    this.oval(a, y - 1, 13, 13, what === 'treasure' ? '#ff9db4' : this.look.glow[1]);
    x.globalAlpha = 1;
    this.oval(a, b + 8, 7, 3, '#0004');
    if (what === 'treasure') {
      this.heart(a, y, 2.1, '#ffffff');
      this.heart(a, y, 1.7);
      return;
    }
    if (this.look.prop(x, what, a, y + 9)) return;
    if (what === 'tool') {
      this.oval(a, y - 2, 6.6, 8, '#e8dfc4');
      this.oval(a, y - 2, 4.8, 6.2, this.look.glow[1]);
      this.box(a - 1.4, y + 5, 2.8, 6, '#e8dfc4');
      return;
    }
    x.fillStyle = this.look.glow[1];
    x.strokeStyle = '#fff';
    x.lineWidth = 1.2;
    x.beginPath();
    for (const [dx, dy] of [
      [0, -9],
      [5, -2],
      [2, 8],
      [-4, 5],
      [-5, -3],
    ])
      x.lineTo(a + dx!, y + dy!);
    x.closePath();
    x.fill();
    x.stroke();
  }

  private stone(sim: Adventure2Sim, stone: Stone, w: Adventure2World): void {
    const { x } = this;
    // One that stands inside this world's rock only shows through it.
    if (sim.room.worlds[w]![stone.y]![stone.x] === '#') x.globalAlpha = 0.3;
    this.oval(stone.sx, stone.sy + 7, 9.5, 4, '#0004');
    if (!this.look.prop(x, 'stone', stone.sx, stone.sy + 9)) {
      const [a, b] = [stone.sx - 8, stone.sy - 13];
      this.box(a, b, 16, 21, PLAIN[w].face, 2);
      this.box(a, b, 16, 13, PLAIN[w].lip, 2);
    }
    x.globalAlpha = 1;
  }

  private turret(a: number, b: number, hot: boolean): void {
    this.box(a - 7, b - 7, 14, 14, '#2b2c31', 3);
    const r = hot ? 4.6 : 3.4;
    this.oval(a, b, r, r, hot ? '#ffb45a' : '#8d4038');
  }

  private shot(shot: Shot): void {
    this.oval(shot.x, shot.y + 6, 4, 2, '#0003');
    this.oval(shot.x, shot.y - 3, 4.8, 4.8, INK);
    this.oval(shot.x, shot.y - 3, 4, 4, shot.ours ? this.colours.gold : EMBER);
    this.oval(shot.x - 0.8, shot.y - 3.8, 1.8, 1.8, '#ffe7c4');
  }

  // ---- figures

  /** A small jointed figure, for whoever has no painting. */
  private doll(o: {
    a: number;
    b: number;
    k: number;
    fx: number;
    fy: number;
    step: number;
    main: string;
    dark: string;
    skin: string;
    white: boolean;
  }): void {
    const { x } = this;
    const { a, b, k, fx, fy, step } = o;
    const colour = (c: string) => (o.white ? '#fff' : c);
    const swing = step ? Math.sin(step * 13) * 3.2 : 0;
    const side = Math.abs(fx) > 0.35 ? Math.sign(fx) : 0;
    x.save();
    x.translate(a, b);
    x.scale(k, k);
    for (const s of [1, -1]) {
      const leg = s > 0 ? -3.9 : 0.7;
      const lift = side ? 0 : Math.max(0, swing * s) * -0.5;
      this.box(leg + (side ? swing * 0.7 * s : 0), 0.5 + lift, 3.2, 6, colour(o.dark), 1.4);
    }
    x.translate(0, step ? Math.abs(Math.sin(step * 13)) * -0.9 : Math.sin(this.t * 2.6 + a) * 0.3);
    this.box(-4.8, -7.5, 9.6, 9.5, colour(o.main), 3);
    this.box(-4.8, 0, 9.6, 2, colour(o.dark), 1);
    this.oval(side * 0.8, -11, 4.5, 4.7, colour(o.skin));
    if (fy > -0.5 || side)
      for (const s of side ? [side] : [-1, 1])
        this.oval(side * 1.4 + s * 1.6, -10.8, 0.8, 1.1, colour(INK));
    x.restore();
  }

  private hero(sim: Adventure2Sim): void {
    const { x } = this;
    const p = sim.hero;
    if (p.fallen > 0) {
      x.globalAlpha = clamp(p.fallen);
      this.oval(p.x, p.y + 3, 9, 4, this.colours.hero);
      x.globalAlpha = 1;
      return;
    }
    const hurt = p.knock > 0 && p.safe > 0.5;
    // Blinks while nothing can hurt it, after a blow.
    if (p.safe > 0.24 && p.safe < 0.95 && Math.floor(p.safe * 18) % 2) return;
    const { row, flip, across } = facing(p.fx, p.fy);
    const foot = p.y + 4.5;
    const s = p.swing;
    const hook = sim instanceof HookSim && !hurt && (sim.line || sim.zip) ? sim : null;
    const act = !!s || hurt || !p.walk || !!hook;
    const throws = hook && this.look.figure('heroHook');
    const name: Adventure2Figure = throws ? 'heroHook' : act ? 'heroAct' : 'heroWalk';
    const painted = this.look.figure(name);
    // A hero's sheet has as many frames for each of the three ways to face: a run's
    // steps, or standing, the swing and thrown back.
    const frames = painted ? (painted.columns * painted.rows) / 3 : 6;
    let frame = 0;
    if (throws) frame = hookFrame(hook!);
    else if (hurt) frame = frames - 1;
    else if (s) frame = 1 + (SWING_CUTS[frames - 2] ?? []).filter((t) => s.t >= t).length;
    else if (p.walk) frame = Math.floor((p.walk / RUN_CYCLE) * frames) % frames;
    const n = row * frames + frame;
    // In the air its shadow stays on the ground.
    this.oval(p.x, foot, hook?.zip ? 6 : 7.5, hook?.zip ? 2.4 : 3.2, '#0005');
    const up = hook?.zip ? 5 : 0;
    const [hx, hy, near] = painted?.hands?.[n] ?? [
      across ? 5 : row ? 5 : -5,
      -9,
      row === 2 ? 0 : 1,
    ];
    const mirror = flip ? -1 : 1;
    const arm = () => {
      const a = s ? s.a + (1.6 - clamp((s.t - 0.02) / 0.1) * 3.2) * mirror : null;
      const rest = across ? (flip ? 2.2 : 0.9) : row ? -0.6 : 2.3;
      if (!hurt && !throws && (!painted || painted.hands))
        this.weaponIn(p.x + hx * mirror, foot + hy, a ?? rest, !!s, mirror);
      if (s && a !== null) this.sweep(sim.hero, s, a, mirror, !!painted && !painted.hands);
    };
    // The sweep of a painted weapon lies behind it.
    const behind = row === 2 || near < 0.35 || !!(painted && !painted.hands);
    if (behind) arm();
    if (!this.look.frame(x, name, n, p.x, foot - up, flip))
      this.doll({
        a: p.x,
        b: p.y - up,
        k: 1,
        fx: p.fx,
        fy: p.fy,
        step: p.walk,
        main: this.colours.hero,
        dark: '#4a4238',
        skin: '#ffe3c4',
        white: hurt,
      });
    if (!behind) arm();
  }

  /** The weapon, in the empty hand of a hero painted without one. */
  private weaponIn(ax: number, ay: number, a: number, swung: boolean, mirror: number): void {
    const { x } = this;
    const { long, shapes } = WEAPONS[this.weapon];
    const r = swung ? long : long * 0.65;
    const [ca, sa] = [Math.cos(a), Math.sin(a) * 0.9];
    x.lineJoin = 'round';
    for (const [colour, points] of shapes(r)) {
      x.beginPath();
      for (const [d, o] of points)
        x.lineTo(ax + ca * d - sa * o * mirror, ay + sa * d + ca * o * mirror);
      x.closePath();
      if (colour !== SHADE) {
        x.strokeStyle = '#23263a';
        x.lineWidth = 1.2;
        x.stroke();
      }
      x.fillStyle = colour;
      x.fill();
    }
  }

  /** The sweep a swing leaves in the air. */
  private sweep(
    hero: { x: number; y: number },
    s: { t: number; a: number },
    a: number,
    mirror: number,
    painted: boolean,
  ): void {
    if (s.t >= 0.2) return;
    const { x } = this;
    const from = s.a + 1.6 * mirror;
    x.globalAlpha = 0.7 * (1 - s.t / 0.2);
    x.strokeStyle = '#fff';
    x.lineWidth = 7;
    x.beginPath();
    // A painted weapon goes round at the height of the chest, seen from above.
    const [low, high] = [Math.min(a, from), Math.max(a, from)];
    if (painted) x.ellipse(hero.x, hero.y - 19, 27, 17, 0, low, high);
    else x.arc(hero.x, hero.y - 5, 21, low, high);
    x.stroke();
    x.globalAlpha = 1;
  }

  private plank(a: number, b: number, turn: number, w: Adventure2World): void {
    const { x } = this;
    x.save();
    x.translate(a, b);
    x.rotate(turn);
    this.box(-2.5, -9.5, 6, 19, '#2a303b', 2.5);
    this.box(-1.2, -8, 3.8, 16, '#aeb9cc', 2);
    this.box(-1.2, -2, 3.8, 4, this.look.glow[w], 1);
    x.restore();
  }

  private foe(foe: Foe): void {
    const { x } = this;
    const [c, s] = [Math.cos(foe.face), Math.sin(foe.face)];
    const wind = foe.state === 'wind';
    const white = foe.flash > 0 || (wind && Math.floor(foe.t * 22) % 2 === 1);
    const shake = wind ? Math.sin(foe.t * 90) * 0.6 : 0;
    const { row, flip } = facing(c, s);
    const walks = foe.state === 'walk' && foe.notice <= 0;
    // Of the other world, or, with the hook, of those that throw.
    const name: Adventure2Figure = foe.w || foe.kind === 'archer' ? 'foe2' : 'foe1';
    const painted = this.look.figure(name);
    const frames = painted ? (painted.columns * painted.rows) / 3 : 6;
    const frame = foeFrame(foe, walks, frames);
    const shield = () => {
      if (!foe.shielded) return;
      // Painted, it is upright: broad from the front, narrow from the side.
      const narrow = 0.42 + 0.58 * Math.abs(s);
      if (!this.look.turned(x, 'shield', foe.x + c * 11, foe.y - 7 + s * 4, 0, 1, narrow))
        this.plank(foe.x + c * 8, foe.y - 3 + s * 7, foe.face, foe.w);
    };
    this.oval(foe.x, foe.y + 4.5, 8, 3.4, '#0005');
    if (s < 0) shield();
    if (!this.look.frame(x, name, row * frames + frame, foe.x + shake, foe.y + 4.5, flip, white))
      this.doll({
        a: foe.x + shake,
        b: foe.y,
        k: foe.kind === 'shield' ? 1.12 : 1,
        fx: c,
        fy: s,
        step: walks ? foe.t + 0.01 : 0,
        main: foe.w ? '#8a55b8' : this.colours.foe,
        dark: '#3b2230',
        skin: '#e8a08d',
        white,
      });
    if (s >= 0) shield();
    if (foe.stun > 0) this.stars(foe.x, foe.y - (frames < 12 ? 20 : 28), 7);
    if (!wind) return;
    // It is about to strike.
    const top = foe.y - (frames < 12 ? 30 : 39);
    this.box(foe.x - 1.9, top, 3.8, 9, INK, 1);
    this.box(foe.x - 1, top + 1, 2, 4.6, '#fff');
    this.box(foe.x - 1, top + 6.4, 2, 1.8, '#fff');
  }

  private guardian(b: Guardian, w: Adventure2World, dying: BossDeath | null): void {
    const { x } = this;
    const stuck = b.state === 'stuck' || b.state === 'reel' || b.state === 'dragged';
    if (b.w !== w && stuck && !dying) {
      this.bareHeart(b);
      return;
    }
    const lift =
      b.state === 'raise' || b.state === 'heave' || b.state === 'aim' ? clamp(b.t / b.need) : 0;
    const white = b.flash > 0;
    // Running it is painted from three sides, else it comes as it walks.
    const runs = b.state === 'charge' ? this.look.figure('charge') : undefined;
    const name: Adventure2Figure = runs ? 'charge' : 'guardian';
    const painted = runs ?? this.look.figure('guardian');
    const frames = painted ? painted.columns * painted.rows : 6;
    const way = facing(Math.cos(b.aim), Math.sin(b.aim));
    const frame = runs
      ? way.row * (frames / 3) + (Math.floor(b.t / 0.075) % (frames / 3))
      : guardianFrame(b, b.state === 'charge' ? this.t * 2 : this.t, b.w === w, frames);
    x.globalAlpha = b.w === w || dying ? 1 : 0.25;
    this.oval(b.x, b.y + 11, 20, 8, '#0005');
    const shake = dying ? dying.shake().x : Math.sin(b.t * 80) * lift * 1.3;
    const flip = !!runs && way.flip;
    if (!this.look.frame(x, name, frame, b.x + shake, b.y + 12, flip, white)) {
      const colour = white ? '#fff' : '#8562a8';
      const dark = white ? '#fff' : '#4b3465';
      const sag = stuck ? 5 : 0;
      for (const s of [-1, 1]) this.box(b.x + s * 7 - 4, b.y + 2, 8, 11, dark, 3);
      this.box(b.x - 14 + shake, b.y - 19 + sag, 28, 24, colour, 8);
      for (const s of [-1, 1])
        this.box(b.x + s * 17 - 5, b.y - 15 + sag - lift * 19, 10, 22, dark, 4);
      this.oval(b.x + Math.cos(b.face) * 3, b.y - 22 + sag, 9, 8, dark);
      for (const s of [-3, 3])
        this.oval(
          b.x + Math.cos(b.face) * 5 + s,
          b.y - 22 + sag,
          1.6,
          2,
          stuck ? '#999' : '#ffd84d',
        );
    }
    if (stuck) this.stars(b.x, b.y - 32, 14);
    x.globalAlpha = 1;
    // With its armour off, its heart shows.
    if (b.bare && b.state === 'reel') this.openHeart(b, b.x, b.y - 10, 1.9);
  }

  /** Round the head of whoever is dazed. */
  private stars(a: number, b: number, r: number): void {
    for (let n = 0; n < 4; n++) {
      const turn = this.t * 5 + (n * Math.PI) / 2;
      const size = r > 10 ? 1.8 : 1.3;
      this.oval(
        a + Math.cos(turn) * r,
        b + Math.sin(turn) * r * 0.3,
        size,
        size,
        this.colours.gold,
      );
    }
  }

  /** While it is stuck in one world, in the other its heart is all there is. */
  private bareHeart(b: Guardian): void {
    const { x } = this;
    const [a, y] = [b.x, b.y - 6];
    x.globalAlpha = 0.3;
    this.oval(a, y, 20, 20, '#c58bff');
    x.globalAlpha = 1;
    this.oval(a, b.y + 9, 10, 4, '#0004');
    this.openHeart(b, a, y, 2.5);
  }

  private openHeart(b: Guardian, a: number, y: number, size: number): void {
    const { x } = this;
    const beat = 1 + Math.sin(this.t * 14) * 0.12;
    this.heart(a, y, (size + 0.4) * beat, INK);
    this.heart(a, y, size * beat, b.flash > 0 ? '#fff' : undefined);
    // How much longer.
    x.strokeStyle = '#fff';
    x.lineWidth = 2;
    x.beginPath();
    x.arc(a, y, size * 9, -Math.PI / 2, -Math.PI / 2 + clamp(1 - b.t / b.long) * Math.PI * 2);
    x.stroke();
  }
}
