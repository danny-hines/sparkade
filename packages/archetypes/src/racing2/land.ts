// The world a V2 course runs through, as triangles laid ring by ring along the
// lap. This lays the track itself and its height, lean and light; what stands
// around it is built by the kind of place it is in. Everything is made once,
// before the race; a frame only picks which rings to draw.
//
// World axes: x and z are the track plane (z is the plan's y), y is up. A place
// on the road is (s, x): distance along the lap and offset to the right.
import type { Course } from './course';
import { seeded } from './course';
import type { SkyBody } from './drift';
import { buildFloating } from './floating';
import { buildInside } from './inside';
import { mix, noise, Writer, type Place, type RingMesh, type Solid } from './mesh';
import { buildOpen, RIVER } from './open';
import {
  ringed,
  type Base,
  type Frame,
  type Ground,
  type Parts,
  type Prop,
  type Strip,
} from './parts';
import { SETTINGS, type Setting } from './settings';
import { buildStreet } from './street';
import { varied } from './variety';
import type { Surface } from './ways';

export const RING = 4;
/** The painted edge on each side of the track: V1 races on 4.0 plus 0.4. */
export const KERB = 0.4;
/** What a course is laid as. */
export interface Lay {
  /** Half the width raced on. */
  half: number;
  surface: Surface;
  /** Left out: open land. */
  setting?: Setting;
  /** Planets painted in the far view, which others keep clear of. */
  sky?: readonly SkyBody[];
  /** What stands around the track, in place of what its kind of place has. */
  build?(base: Base): Parts;
}
/** The triangles of a land, which can be made elsewhere (a worker) and handed
 * to `buildLand`. */
export type LaidLand = Pick<Land, 'road' | keyof Parts>;
export interface Land {
  rings: number;
  /** Half the width raced on with its edges, and what it is made of. */
  deck: number;
  surface: Surface;
  /** How much of the full swell reaches a place this far from the middle. */
  swell(x: number): number;
  /** The ring a distance along the lap falls on, with its fraction. */
  ringOf(s: number): number;
  frame(s: number, out?: Frame): Frame;
  at(s: number, x: number, lift: number, out?: Place): Place;
  road: RingMesh;
  /** The whole lap of track is drawn, where nothing would hide it. */
  whole: boolean;
  /** Everything laid ring by ring beside, over and under the track. */
  strips: Strip[];
  solids: Solid[];
  /** The land around, as one grid; not every place has any. */
  ground: Ground | null;
  props: Prop[];
}
const SUN = { x: -0.55, y: 0.62, z: 0.56 };
export function buildLand(
  course: Course,
  lay: Lay = { half: 4, surface: 'road' },
  laid?: LaidLand,
): Land {
  const { track } = course;
  const setting = lay.setting ?? SETTINGS.land;
  const { kind } = setting;
  // A ribbon in the air is as wide as the racers on it, not just the track.
  const DECK = lay.half + KERB + (kind === 'floating' ? 0.9 : 0);
  const wet = lay.surface === 'water';
  const shore =
    !wet || kind === 'floating' ? DECK : kind === 'open' ? RIVER : lay.half + setting.room + 1;
  const lip = {
    open: 0,
    street: wet ? 1.5 : 0.18,
    inside: wet ? 1.1 : 0.02,
    floating: wet ? 1.3 : 0.35,
  }[kind];
  /** Full swell inside this, none at the shore. */
  const calm = kind === 'open' ? DECK + 3 : kind === 'floating' ? DECK - 2.4 : DECK;
  const swell = (x: number) => Math.max(0, Math.min(1, (shore - Math.abs(x)) / (shore - calm)));
  const rings = Math.round(track.length / RING);
  const step = track.length / rings;
  const rough = noise(course.seed + 11);
  const next = seeded(course.seed * 7 + 5);

  const [gain, most] = setting.bank;
  // Every ring's frame, looked up instead of worked out again each time.
  const table: Frame[] = Array.from({ length: rings }, (_, i) => {
    const s = i * step;
    const p = track.pointAt(s);
    const t = track.tangentAt(s);
    const bend = (track.curvatureAt(s - 12) + track.curvatureAt(s) + track.curvatureAt(s + 12)) / 3;
    const bank = wet ? 0 : Math.max(-most, Math.min(most, bend * gain));
    return { x: p.x, y: track.heightAt(s), z: p.y, fx: t.x, fz: t.y, rx: -t.y, rz: t.x, bank };
  });
  const blank = (): Frame => ({ x: 0, y: 0, z: 0, fx: 0, fz: 1, rx: 1, rz: 0, bank: 0 });
  const frame = (s: number, out: Frame = blank()): Frame => {
    const f = track.wrap(s) / step;
    const i = Math.floor(f) % rings;
    const a = table[i]!;
    const b = table[(i + 1) % rings]!;
    const t = f - Math.floor(f);
    for (const k of ['x', 'y', 'z', 'fx', 'fz', 'rx', 'rz', 'bank'] as const)
      out[k] = mix(a[k], b[k], t);
    return out;
  };
  const scratch = blank();
  const at = (s: number, x: number, lift: number, out: Place = { x: 0, y: 0, z: 0 }): Place => {
    const f = frame(s, scratch);
    out.x = f.x + f.rx * x;
    out.z = f.z + f.rz * x;
    // Bends lean inward: a right-hand bend drops its right side.
    out.y = f.y - f.bank * x + lift;
    return out;
  };
  const ringAt = (r: number) => table[r % rings]!;

  const plan = {
    rings,
    deck: DECK,
    surface: lay.surface,
    swell,
    ringOf: (s: number) => track.wrap(s) / step,
    frame,
    at,
    whole: kind === 'floating',
  };
  if (laid) return { ...plan, ...laid };

  // --- road: two points a ring, the painting laid across it
  const edges = !wet
    ? [-DECK, DECK]
    : kind === 'open'
      ? [-RIVER, -DECK - 3, -DECK, -DECK / 3, DECK / 3, DECK, DECK + 3, RIVER]
      : [-shore, -calm, -calm / 3, calm / 3, calm, shore];
  const road = new Writer((rings + 1) * edges.length);
  const deckLength = wet ? 20 : DECK * 2 * 2.2;
  const repeats = Math.round(track.length / deckLength);
  for (let r = 0; r <= rings; r++) {
    const s = r * step;
    const dark = course.inside('tunnel', s);
    const lamp = setting.under[r % 7 === 0 ? 0 : r % 7 === 1 || r % 7 === 6 ? 1 : 2];
    // Under a railway the light comes through in bars.
    const shade = mix(mix(1.12, lamp, dark), r % 3 ? 0.62 : 1.05, course.inside('overpass', s));
    const [wr, wg, wb] = wet ? setting.water : [1.02, 1, 1.02];
    for (const x of edges) {
      const p = at(s, x, 0);
      // Water shows its bed near the banks, and tells the swell how high to go.
      const k = shade * (wet && Math.abs(x) > DECK ? 1.22 : 1);
      road.put(
        p.x,
        p.y,
        p.z,
        wet ? x / 20 : (x / DECK + 1) / 2,
        // A track is painted with its far end at the top: arrows point onward.
        wet ? (r / rings) * repeats : (1 - r / rings) * repeats,
        k * wr,
        k * wg,
        k * wb,
        wet ? swell(x) : 1,
      );
    }
  }

  const samples = Array.from({ length: Math.ceil(track.length / 12) }, (_, k) => frame(k * 12));
  const least = (p: Place) =>
    samples.reduce((most, q) => Math.min(most, Math.hypot(q.x - p.x, q.z - p.z)), Infinity);
  const light = (nx: number, ny: number, nz: number): [number, number, number] => {
    const d = Math.max(0, nx * SUN.x + ny * SUN.y + nz * SUN.z);
    return [0, 1, 2].map((k) => setting.shade[k]! + setting.sun[k]! * d) as [
      number,
      number,
      number,
    ];
  };
  const base: Base = {
    course,
    setting,
    half: lay.half,
    deck: DECK,
    wet,
    shore,
    lip,
    rings,
    step,
    ringAt,
    frame,
    at,
    rough,
    next,
    light,
    least,
    sky: lay.sky ?? [],
  };
  const build =
    lay.build ??
    {
      open: buildOpen,
      street: buildStreet,
      inside: buildInside,
      floating: buildFloating,
    }[kind];
  const parts = build(base);
  return {
    ...plan,
    road: ringed(base, road, edges.length),
    ...parts,
    props: varied(parts.props, base),
  };
}
