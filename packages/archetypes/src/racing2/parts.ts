// What the four kinds of place share: the ground plan each is given, tunnels,
// and the land around the lap.
import type { Course } from './course';
import {
  ease,
  Faces,
  mix,
  ringIndex,
  VERTEX_BYTES,
  Writer,
  type Mesh,
  type Place,
  type RingMesh,
  type Skin,
  type Solid,
} from './mesh';
import type { SkyBody } from './drift';
import type { Setting } from './settings';

const CELL = 14;
const CHUNK = 10;

export interface Frame extends Place {
  /** Unit vectors on the plane: along the lap, and to the right of it. */
  fx: number;
  fz: number;
  rx: number;
  rz: number;
  /** How far the road leans into its bend, as a slope. */
  bank: number;
}
export interface Strip extends RingMesh {
  skin: Skin;
  /** Drawn all round the lap at once, not just near the player. */
  whole?: boolean;
}
export interface Chunk {
  x: number;
  z: number;
  y: number;
  from: number;
  count: number;
}
export interface Prop extends Place {
  s: number;
  /** 0 to 3 and 5: one picture of the sheet; 4: the wide one, far off. */
  cell: number;
  size: number;
  flip: boolean;
  shade: number;
  /** Which of the game's own things it is (`Racing2Thing`), where it has any. */
  thing?: number;
  /** It hangs on a wall and does not turn to the eye: the way its width runs. */
  wall?: { x: number; z: number };
}
export interface Ground extends Mesh {
  index: Uint16Array;
  chunks: Chunk[];
}
/** What every kind of place is built from. */
export interface Base {
  course: Course;
  setting: Setting;
  half: number;
  deck: number;
  wet: boolean;
  /** Where water stops, or the track's own edge when there is none; and how
   * high whatever stands there rises above it. */
  shore: number;
  lip: number;
  rings: number;
  step: number;
  ringAt(r: number): Frame;
  frame(s: number, out?: Frame): Frame;
  at(s: number, x: number, lift: number, out?: Place): Place;
  /** Smooth noise on the plane, and a stream of chance, both this course's. */
  rough(x: number, z: number): number;
  next(): number;
  light(nx: number, ny: number, nz: number): [number, number, number];
  /** Shortest way to any part of the lap. */
  least(p: Place): number;
  /** What large things the far view has in it. */
  sky: readonly SkyBody[];
}
export interface Parts {
  strips: Strip[];
  solids: Solid[];
  ground: Ground | null;
  props: Prop[];
}

/** Packs rings of points into a mesh that can be drawn a stretch at a time. */
export const ringed = (
  { rings }: Base,
  w: Writer,
  cols: number,
  gaps: number[] = [],
  shown?: (row: number, col: number) => boolean,
): RingMesh => ({
  data: w.buffer.slice(0, w.n * VERTEX_BYTES),
  vertices: w.n,
  index: ringIndex(rings, cols, gaps, shown),
  perRing: (cols - 1 - gaps.length) * 6,
  rings,
});

type Spot = readonly [x: number, y: number];
export interface TunnelShape {
  skin: Skin;
  /** Points of the hole, left to right as t goes from 0 to 1, and of what it is
   * cut through; `wob` is -0.5 to 0.5 and makes them uneven. */
  arch(t: number, wob: number): Spot;
  mound: ReadonlyArray<(wob: number) => Spot>;
  /** Colour of the lit rim round each end. */
  rim: readonly [number, number, number];
}
/** Vaults over the track wherever the lap has a tunnel, with a face round both
 * ends of each. */
export function buildTunnels(base: Base, shape: TunnelShape): { strips: Strip[]; solids: Solid[] } {
  const { course, setting, rings, step, ringAt, at, rough, light } = base;
  const { mound } = shape;
  const inTunnel = Array.from(
    { length: rings + 1 },
    (_, r) => course.inside('tunnel', r * step) > 0,
  );
  if (!inTunnel.includes(true)) return { strips: [], solids: [] };
  const ARCH = 13;
  const cols = ARCH + mound.length;
  const vault = new Writer((rings + 1) * cols);
  const archAt = (r: number, t: number, wider = 1): Place => {
    const f = ringAt(r);
    const [x, y] = shape.arch(t, rough(f.x / 5 + t * 72, f.z / 5) - 0.5);
    return at(r * step, x * wider, y * wider);
  };
  const moundAt = (r: number, c: number): Place => {
    const f = ringAt(r);
    const [x, y] = mound[c]!(rough(f.x / 17 + c * 7, f.z / 17) - 0.5);
    return at(r * step, x, y);
  };
  const [bright, beside, between, [tr, tg, tb]] = setting.tunnel;
  for (let r = 0; r <= rings; r++) {
    const s = r * step;
    const f = ringAt(r);
    const lamp = r % 7 === 0 ? bright : r % 7 === 1 || r % 7 === 6 ? beside : between;
    for (let c = 0; c < ARCH; c++) {
      const p = archAt(r, c / (ARCH - 1));
      vault.put(p.x, p.y, p.z, (c * 8) / (ARCH - 1) / 3.2, s / 13, lamp * tr, lamp * tg, lamp * tb);
    }
    mound.forEach((_, c) => {
      const p = moundAt(r, c);
      const x = (c / (mound.length - 1) - 0.5) * 68;
      const [lr, lg, lb] = light((f.rx * x) / 40, 0.75, (f.rz * x) / 40);
      vault.put(p.x, p.y, p.z, x / 24, s / 26, lr, lg, lb);
    });
  }
  // Each end: a lit rim round the hole, then across to the mound's edge.
  const FACE = 12;
  const faces = new Faces(rings);
  for (let r = 1; r <= rings; r++) {
    const toward = inTunnel[r] && !inTunnel[r - 1] ? -1 : !inTunnel[r] && inTunnel[r - 1] ? 1 : 0;
    if (!toward) continue;
    const end = toward < 0 ? r : r - 1;
    const f = ringAt(end);
    const [lr, lg, lb] = light(f.fx * toward * 0.9, 0.35, f.fz * toward * 0.9);
    const corner = (p: Place) =>
      [p, ((p.x - f.x) * f.rx + (p.z - f.z) * f.rz) / 17, (p.y - f.y) / 17] as const;
    const outer = (t: number): Place => {
      const m = t * (mound.length - 1);
      const [a, b] = [moundAt(end, Math.floor(m)), moundAt(end, Math.ceil(m))];
      return { x: mix(a.x, b.x, m % 1), y: mix(a.y, b.y, m % 1), z: mix(a.z, b.z, m % 1) };
    };
    for (let c = 0; c < FACE; c++) {
      const [t, u] = [c / FACE, (c + 1) / FACE];
      const [p, q] = [archAt(end, t, 1.13), archAt(end, u, 1.13)].map(corner) as [
        ReturnType<typeof corner>,
        ReturnType<typeof corner>,
      ];
      faces.add(end, [corner(archAt(end, t)), p, q, corner(archAt(end, u))], shape.rim);
      const [low, top] = [
        [lr * 0.7, lg * 0.7, lb * 0.7],
        [lr * 1.15, lg * 1.15, lb * 1.15],
      ] as const;
      faces.add(end, [p, corner(outer(t)), corner(outer(u)), q], low, top, top, low);
    }
  }
  return {
    strips: [
      {
        ...ringed(base, vault, cols, [ARCH - 1], (r) => inTunnel[r]! && inTunnel[r + 1]!),
        skin: shape.skin,
      },
    ],
    solids: [faces.pack(shape.skin)],
  };
}

export interface GridShape {
  /** How far below the track it lies near it, how much further out it rises
   * again, and how far it falls away under a bridge. */
  drop: number;
  skirt: number;
  over: number;
  /** The lie of it well away from the track. */
  height(x: number, z: number): number;
  tint?(over: number): readonly [number, number, number];
}
/** The land around the lap: one grid, pressed flat under the track and free away
 * from it. */
export function buildGrid(
  base: Base,
  shape: GridShape,
): { ground: Ground; heightAt(x: number, z: number): number } {
  const { course, rough, light, frame } = base;
  const { track } = course;
  const near: Array<{ x: number; z: number; y: number; over: number; s: number }> = [];
  let [lowX, highX, lowZ, highZ] = [Infinity, -Infinity, Infinity, -Infinity];
  for (let s = 0; s < track.length; s += 12) {
    const f = frame(s);
    near.push({ x: f.x, y: f.y, z: f.z, over: course.inside('bridge', s), s });
    lowX = Math.min(lowX, f.x);
    highX = Math.max(highX, f.x);
    lowZ = Math.min(lowZ, f.z);
    highZ = Math.max(highZ, f.z);
  }
  const pad = 230;
  const nx = Math.ceil((highX - lowX + pad * 2) / CELL / CHUNK) * CHUNK + 1;
  const nz = Math.ceil((highZ - lowZ + pad * 2) / CELL / CHUNK) * CHUNK + 1;
  const height = new Float32Array(nx * nz);
  const under = new Float32Array(nx * nz);
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const x = lowX - pad + i * CELL;
      const z = lowZ - pad + j * CELL;
      let sum = 0;
      let weight = 0;
      let least = Infinity;
      let over = 0;
      for (const p of near) {
        const d2 = (p.x - x) ** 2 + (p.z - z) ** 2;
        const w = 1 / (d2 + 60) ** 2;
        sum += p.y * w;
        weight += w;
        if (d2 < least) [least, over] = [d2, p.over];
      }
      const d = Math.sqrt(least);
      const by = sum / weight;
      const free = ease((d - 16) / 78);
      height[j * nx + i] =
        by -
        shape.drop +
        free * (shape.height(x, z) + shape.skirt) -
        over * shape.over * ease((60 - d) / 45 + 0.35);
      under[j * nx + i] = over * ease((90 - d) / 40);
    }
  const ground = new Writer(nx * nz);
  const heightOf = (i: number, j: number) =>
    height[Math.max(0, Math.min(nz - 1, j)) * nx + Math.max(0, Math.min(nx - 1, i))]!;
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const dx = (heightOf(i - 1, j) - heightOf(i + 1, j)) / (2 * CELL);
      const dz = (heightOf(i, j - 1) - heightOf(i, j + 1)) / (2 * CELL);
      const len = Math.hypot(dx, 1, dz);
      const [r, g, b] = light(dx / len, 1 / len, dz / len);
      const x = lowX - pad + i * CELL;
      const z = lowZ - pad + j * CELL;
      const k = 0.8 + rough(x / 40, z / 40 + 9) * 0.45;
      const [tr, tg, tb] = shape.tint?.(under[j * nx + i]!) ?? [1, 1, 1];
      ground.put(x, heightOf(i, j), z, x / 34, z / 34, r * k * tr, g * k * tg, b * k * tb);
    }
  const chunks: Chunk[] = [];
  const index: number[] = [];
  for (let cj = 0; cj < nz - 1; cj += CHUNK)
    for (let ci = 0; ci < nx - 1; ci += CHUNK) {
      const from = index.length;
      for (let j = cj; j < cj + CHUNK; j++)
        for (let i = ci; i < ci + CHUNK; i++) {
          const a = j * nx + i;
          index.push(a, a + 1, a + nx, a + 1, a + nx + 1, a + nx);
        }
      const half = (CHUNK * CELL) / 2;
      chunks.push({
        x: lowX - pad + ci * CELL + half,
        z: lowZ - pad + cj * CELL + half,
        y: heightOf(ci + CHUNK / 2, cj + CHUNK / 2),
        from,
        count: index.length - from,
      });
    }

  return {
    ground: { data: ground.buffer, vertices: ground.n, index: new Uint16Array(index), chunks },
    heightAt(x, z) {
      const [fi, fj] = [(x - lowX + pad) / CELL, (z - lowZ + pad) / CELL];
      const [i, j] = [Math.floor(fi), Math.floor(fj)];
      const [u, v] = [fi - i, fj - j];
      return mix(
        mix(heightOf(i, j), heightOf(i + 1, j), u),
        mix(heightOf(i, j + 1), heightOf(i + 1, j + 1), u),
        v,
      );
    },
  };
}

export interface BlockShape {
  s0: number;
  s1: number;
  side: number;
  /** Nearest the track, and furthest from it. */
  x0: number;
  x1: number;
  low: number;
  high: number;
  tint: readonly [number, number, number];
  /** Units one picture covers. */
  scale: number;
  lid?: boolean;
}
/** A square-cut thing standing along the track: the faces a racer coming up to
 * it and going by can see. */
export function block(
  base: Base,
  faces: Faces,
  { s0, s1, side, x0, x1, low, high, tint, scale, lid }: BlockShape,
): void {
  const { at, step } = base;
  const dim = (k: number) => [tint[0] * k, tint[1] * k, tint[2] * k] as const;
  const [u, v] = [(s1 - s0) / scale, (high - low) / scale];
  const w = (x1 - x0) / scale;
  const ring = s0 / step;
  const p = (s: number, x: number, y: number) => at(s, side * x, y);
  faces.add(
    ring,
    [
      [p(s0, x0, low), 0, v],
      [p(s0, x1, low), w, v],
      [p(s0, x1, high), w, 0],
      [p(s0, x0, high), 0, 0],
    ],
    dim(0.72),
    dim(0.72),
    dim(0.95),
    dim(0.95),
  );
  faces.add(
    ring,
    [
      [p(s0, x0, low), 0, v],
      [p(s1, x0, low), u, v],
      [p(s1, x0, high), u, 0],
      [p(s0, x0, high), 0, 0],
    ],
    dim(0.85),
    dim(0.85),
    dim(1.12),
    dim(1.12),
  );
  if (lid)
    faces.add(
      ring,
      [
        [p(s0, x0, high), 0, 0],
        [p(s1, x0, high), u, 0],
        [p(s1, x1, high), u, w],
        [p(s0, x1, high), 0, w],
      ],
      dim(1.25),
    );
}
