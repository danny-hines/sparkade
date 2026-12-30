// What a racer throws up behind it: tyre smoke and marks, sparks, dust, spray
// and a wake. All of it is short-lived and only near the player.
import type { Land } from './land';
import type { Place } from './mesh';
import type { Band, BITS, Speck } from './scene';

type Cell = keyof typeof BITS;
interface Live extends Speck {
  vx: number;
  vy: number;
  vz: number;
  fall: number;
  grow: number;
  age: number;
  life: number;
  alpha: number;
}
export interface Puff {
  cell: Cell;
  /** Where on the racer: right, up, forward. */
  from: readonly [number, number, number];
  /** Speed right, up, and forward as a share of the racer's own. */
  go: readonly [number, number, number];
  size: number;
  grow?: number;
  life: number;
  color: readonly [number, number, number];
  alpha: number;
  fall?: number;
  glow?: boolean;
  /** How much of all this is left to chance, 0 to 1. */
  loose?: number;
}
type Point = Band['points'][number] & { age: number };
const MOST = 110;

export class Effects {
  readonly specks: Live[] = [];
  private lines = new Map<
    string,
    {
      cell: Cell;
      color: readonly [number, number, number];
      alpha: number;
      points: Point[];
      life: number;
      grow: number;
      open: boolean;
    }
  >();
  constructor(public land: Land) {}

  puff(s: number, x: number, ground: number, speed: number, p: Puff): void {
    if (this.specks.length >= MOST) return;
    const f = this.land.frame(s);
    const at = this.land.at(s + p.from[2], x + p.from[0], 0);
    const loose = p.loose ?? 0.5;
    const any = () => 1 + (Math.random() - 0.5) * 2 * loose;
    const across = p.go[0] * any() + (Math.random() - 0.5) * loose * 2.4;
    const along = speed * p.go[2] * (0.9 + Math.random() * 0.2);
    this.specks.push({
      x: at.x,
      y: at.y + ground + p.from[1],
      z: at.z,
      vx: f.rx * across + f.fx * along,
      vy: p.go[1] * any(),
      vz: f.rz * across + f.fz * along,
      fall: p.fall ?? 0,
      size: p.size * any(),
      grow: p.grow ?? 0,
      age: 0,
      life: p.life * any(),
      alpha: p.alpha,
      cell: p.cell,
      tint: [p.color[0], p.color[1], p.color[2], p.alpha],
      flip: Math.random() < 0.5,
      ...(p.glow ? { glow: true } : {}),
    });
  }

  /** Adds to a line on the ground while `on`; when it goes off the line ends
   * and the next one starts afresh. */
  line(
    key: string,
    on: boolean,
    s: number,
    x: number,
    half: number,
    style: {
      cell: Cell;
      color: readonly [number, number, number];
      alpha: number;
      life: number;
      grow: number;
      step: number;
    },
    up = 0.04,
  ): void {
    let line = this.lines.get(key);
    if (!on) {
      if (line) line.open = false;
      return;
    }
    if (line && !line.open && line.points.length) {
      this.lines.set(`${key}/${Math.random()}`, line);
      line = undefined;
    }
    if (!line) this.lines.set(key, (line = { ...style, points: [], open: true }));
    line.open = true;
    const p = this.land.at(s, x, up);
    const last = line.points[line.points.length - 1];
    const gone = last ? Math.hypot(p.x - last.x, p.z - last.z) : 1e9;
    if (gone < style.step) return;
    const f = this.land.frame(s);
    line.points.push({
      ...p,
      rx: f.rx,
      rz: f.rz,
      half,
      alpha: 1,
      age: 0,
      along: last ? (last.along ? 0 : 1) : 0,
    });
  }

  update(dt: number): void {
    const { specks } = this;
    for (let i = specks.length - 1; i >= 0; i--) {
      const p = specks[i]!;
      p.age += dt;
      if (p.age >= p.life) {
        specks[i] = specks[specks.length - 1]!;
        specks.pop();
        continue;
      }
      p.vy -= p.fall * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.size += p.grow * dt;
      const t = p.age / p.life;
      p.tint = [p.tint[0], p.tint[1], p.tint[2], p.alpha * Math.min(1, t * 8) * (1 - t)];
    }
    for (const [key, line] of this.lines) {
      for (const p of line.points as Array<{ -readonly [K in keyof Point]: Point[K] }>) {
        p.age += dt;
        p.half += line.grow * dt;
        p.alpha = Math.max(0, 1 - p.age / line.life);
      }
      while (line.points.length && line.points[0]!.age >= line.life) line.points.shift();
      if (!line.points.length && !line.open) this.lines.delete(key);
    }
  }

  /** The lines as they lie now, floated on the water if there is any. */
  bands(raise?: (p: Place) => number): Band[] {
    const out: Band[] = [];
    for (const { cell, color, alpha, points } of this.lines.values())
      if (points.length > 1)
        out.push({
          cell,
          tint: [color[0], color[1], color[2], alpha],
          points: raise ? points.map((p) => ({ ...p, y: p.y + raise(p) + 0.1 })) : points,
        });
    return out;
  }
}
