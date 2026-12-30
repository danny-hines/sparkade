// Shared by everything that lays out a V2 course: how a corner is packed for the
// graphics chip, rings joined into a tube, and flat-sided things standing about.
export const VERTEX_BYTES = 24;
export interface Place {
  x: number;
  y: number;
  z: number;
}
/** Which of a place's pictures something is covered with. `inner` is what its
 * other kind is made of: a subway under a city, plating outside a ship; `towers`
 * the walls of a city's own towers; `light` nothing but its own colour. */
export type Skin = 'road' | 'ground' | 'rock' | 'inner' | 'water' | 'towers' | 'light';
/** Vertex: position (3 floats), texture (2 floats), colour (4 bytes). */
export interface Mesh {
  data: ArrayBuffer;
  vertices: number;
}
/** Quads joining ring to ring: ring i's quads start at index `i * perRing`. */
export interface RingMesh extends Mesh {
  index: Uint16Array;
  perRing: number;
  rings: number;
}
/** Loose quads; those that belong to ring i start at index `from[i]`. */
export interface Solid extends Mesh {
  index: Uint16Array;
  skin: Skin;
  from: Uint32Array;
}

export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const ease = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** Smooth noise on the plane, 0 to 1. */
export function noise(seed: number): (x: number, z: number) => number {
  const hash = (i: number, j: number) => {
    let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(seed, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1103515245);
    return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32;
  };
  return (x, z) => {
    const i = Math.floor(x);
    const j = Math.floor(z);
    const u = ease(x - i);
    const v = ease(z - j);
    return mix(mix(hash(i, j), hash(i + 1, j), u), mix(hash(i, j + 1), hash(i + 1, j + 1), u), v);
  };
}

export class Writer {
  readonly buffer: ArrayBuffer;
  private f: Float32Array;
  private b: Uint8Array;
  n = 0;
  constructor(max: number) {
    this.buffer = new ArrayBuffer(max * VERTEX_BYTES);
    this.f = new Float32Array(this.buffer);
    this.b = new Uint8Array(this.buffer);
  }
  put(
    x: number,
    y: number,
    z: number,
    u: number,
    v: number,
    r: number,
    g: number,
    b: number,
    a = 1,
  ): void {
    const i = this.n * 6;
    this.f[i] = x;
    this.f[i + 1] = y;
    this.f[i + 2] = z;
    this.f[i + 3] = u;
    this.f[i + 4] = v;
    const c = this.n * VERTEX_BYTES + 20;
    this.b[c] = Math.max(0, Math.min(255, r * 128));
    this.b[c + 1] = Math.max(0, Math.min(255, g * 128));
    this.b[c + 2] = Math.max(0, Math.min(255, b * 128));
    this.b[c + 3] = Math.max(0, Math.min(255, a * 255));
    this.n++;
  }
}

/** Indices for a tube of `rows` rings, each `cols` points; `gaps` are columns
 * not joined to the next one. Quads `shown` turns down keep their place in the
 * list, as nothing, so ring r always starts at `r * perRing`. */
export function ringIndex(
  rows: number,
  cols: number,
  gaps: readonly number[] = [],
  shown: (row: number, col: number) => boolean = () => true,
): Uint16Array {
  const joined = Array.from({ length: cols - 1 }, (_, c) => c).filter((c) => !gaps.includes(c));
  const out = new Uint16Array(rows * joined.length * 6);
  let k = 0;
  for (let r = 0; r < rows; r++)
    for (const c of joined) {
      const a = r * cols + c;
      if (shown(r, c)) out.set([a, a + 1, a + cols, a + 1, a + cols + 1, a + cols], k);
      k += 6;
    }
  return out;
}

type Corner = readonly [at: Place, u: number, v: number];
type Rgb = readonly [r: number, g: number, b: number];
/** Collects flat faces, each belonging to a place along the lap, and packs them
 * in that order so a frame can draw just the stretch in view. */
/** The most faces, of four corners each, that one mesh can count. */
const MOST_FACES = 16000;
export class Faces {
  private at: number[][] = [];
  private all: Array<{ corners: readonly Corner[]; tints: readonly Rgb[] }> = [];
  constructor(private rings: number) {}

  /** Corners go round the face; one tint, or one for each corner. */
  add(ring: number, corners: readonly [Corner, Corner, Corner, Corner], ...tints: Rgb[]): void {
    const r = ((Math.floor(ring) % this.rings) + this.rings) % this.rings;
    (this.at[r] ??= []).push(this.all.length);
    this.all.push({ corners, tints });
  }
  pack(skin: Skin): Solid {
    return this.packed(skin, 0, this.rings);
  }
  /** The same in as many parts as it takes, one after the other along the lap: a
   * corner is counted in 16 bits, and a city can have more of them than that. */
  packs(skin: Skin): Solid[] {
    const parts: Solid[] = [];
    let [first, faces] = [0, 0];
    for (let r = 0; r < this.rings; r++) {
      const more = this.at[r]?.length ?? 0;
      if (faces + more > MOST_FACES) {
        parts.push(this.packed(skin, first, r));
        [first, faces] = [r, 0];
      }
      faces += more;
    }
    return [...parts, this.packed(skin, first, this.rings)];
  }
  /** What is on the rings from the first up to the last. */
  private packed(skin: Skin, first: number, last: number): Solid {
    let faces = 0;
    for (let r = first; r < last; r++) faces += this.at[r]?.length ?? 0;
    const w = new Writer(faces * 4);
    const index = new Uint16Array(faces * 6);
    const from = new Uint32Array(this.rings + 1);
    let k = 0;
    for (let r = 0; r < this.rings; r++) {
      from[r] = k;
      if (r < first || r >= last) continue;
      for (const i of this.at[r] ?? []) {
        const { corners, tints } = this.all[i]!;
        const a = w.n;
        corners.forEach(([p, u, v], c) => w.put(p.x, p.y, p.z, u, v, ...(tints[c] ?? tints[0]!)));
        index.set([a, a + 1, a + 2, a, a + 2, a + 3], k);
        k += 6;
      }
    }
    from[this.rings] = k;
    return { data: w.buffer, vertices: w.n, index, skin, from };
  }
}
