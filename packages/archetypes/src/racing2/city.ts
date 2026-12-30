// What a game says of its own city (`Racing2City`), as buildings: how high and
// how often each of its four is built, how it ends at the top, its edges of
// light, the signs on its walls and what leads over the track. Streets on the
// ground (street.ts) and towers round a track in the air (towers.ts) both build
// with it, so two cities differ in their outlines and not only in their paint.
import type { Racing2City, Racing2Thing, Racing2Top } from '@sparkade/shared';
import { Faces, mix, type Place } from './mesh';
import type { Base, Prop } from './parts';

type Rgb = readonly [r: number, g: number, b: number];
const channels = (hex: string) => [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16) / 255);
/** A colour as the land's corners take it, `strong` times as bright. */
export const tintOf = (hex: string, strong = 1): Rgb =>
  channels(hex).map((v) => v * strong) as unknown as Rgb;
/** The same colour as a light: as bright as it goes and still that colour. */
export const litOf = (hex: string): Rgb => tintOf(hex, 1.1 / Math.max(0.1, ...channels(hex)));

/** Lowest and highest above the track, for towers in the air and for streets. */
const RISES: Record<'air' | 'street', Record<Racing2City['rise'], readonly [number, number]>> = {
  air: { low: [-6, 16], middling: [6, 40], high: [20, 74], towering: [38, 120] },
  street: { low: [9, 15], middling: [12, 28], high: [18, 52], towering: [32, 96] },
};
export const riseOf = (city: Racing2City, where: 'air' | 'street') => RISES[where][city.rise];

/** Which of the four is built next, by their shares. */
export function pick(city: Racing2City, next: () => number): number {
  const all = city.buildings.reduce((sum, { share }) => sum + share, 0);
  let at = next() * all;
  for (const [n, { share }] of city.buildings.entries()) if ((at -= share) < 0) return n;
  return 0;
}

/** Four corners of a building on the plan, going round it: the first two are on
 * the track's side, the first of them nearer to whoever is coming. */
export type Plan = readonly [Place, Place, Place, Place];
const lift = (p: Place, y: number): Place => ({ x: p.x, y, z: p.z });
const between = (a: Place, b: Place, t: number): Place => ({
  x: mix(a.x, b.x, t),
  y: mix(a.y, b.y, t),
  z: mix(a.z, b.z, t),
});
const middle = (plan: Plan): Place =>
  between(between(plan[0], plan[2], 0.5), between(plan[1], plan[3], 0.5), 0.5);
/** The same building set back all round: 0 is as it was, 1 a point. */
export const shrunk = (plan: Plan, by: number): Plan => {
  const c = middle(plan);
  return plan.map((p) => between(p, c, by)) as unknown as Plan;
};
const lengthOf = (a: Place, b: Place) => Math.hypot(b.x - a.x, b.z - a.z);
/** Which way the side from a to b looks. */
const facing = (a: Place, b: Place, c: Place): readonly [number, number] => {
  const len = Math.max(1e-6, lengthOf(a, b));
  const [nx, nz] = [(b.z - a.z) / len, -(b.x - a.x) / len];
  // Away from the middle, whichever way round the corners go.
  const out = nx * (a.x - c.x) + nz * (a.z - c.z) < 0 ? -1 : 1;
  return [nx * out, nz * out];
};

/** The roofs and edges of light of one city. `walls` is what its upper storeys
 * are covered in, whose own way of laying a picture it is given. */
export interface CityKit {
  roofs: Faces;
  /** What is flat on top of a building; the same as `roofs` on the ground. */
  flats: Faces;
  /** Plain faces that are nothing but their colour. */
  lights: Faces;
  /** Its two colours, as lights. */
  light: Rgb;
  other: Rgb;
  /** What comes on top of a building whose walls end at `y`. `wall` puts one
   * more storey of the same building on. Gives back how high it ends. */
  top(ring: number, plan: Plan, y: number, kind: Racing2Top, wall: Wall): number;
  /** A band of light round a building, or along one edge. */
  band(ring: number, plan: Plan, y: number, high: number, strong?: number): void;
  edge(ring: number, at: Place, low: number, high: number, toward: Place, wide?: number): void;
}
type Wall = (plan: Plan, low: number, high: number) => void;

/** A roof picture covers this many units. */
const ROOF = 9;
/** The ground under towers is painted as a city seen from straight above, this
 * many blocks each way. A flat roof is one of them, or a few. */
const BLOCKS = 5;
const BLOCK = 14;

/** `above`: seen from the air, where roofs are most of what there is to see. */
export function cityKit(base: Base, city: Racing2City, above = false): CityKit {
  const { rings, light } = base;
  const roofs = new Faces(rings);
  const flats = above ? new Faces(rings) : roofs;
  const lights = new Faces(rings);
  const glow = litOf(city.lights);
  // Over a picture with colours of its own the city's is only a breath.
  const roof = tintOf(city.roof, 1.7).map((v) => (above ? mix(1.1, v, 0.3) : v)) as unknown as Rgb;
  const shaded = (nx: number, ny: number, nz: number, k = 1): Rgb =>
    light(nx, ny, nz).map((v, n) => v * roof[n]! * k) as unknown as Rgb;
  let made = 0;
  const lid = (ring: number, plan: Plan, y: number) => {
    const sides = [lengthOf(plan[0], plan[1]), lengthOf(plan[1], plan[2])];
    const [w, d] = sides.map((side) =>
      above ? Math.max(1, Math.round(side / BLOCK)) / BLOCKS : side / ROOF,
    ) as [number, number];
    // Another block for each, so that no two in a row are alike.
    const [u, v] = above ? [(made % BLOCKS) / BLOCKS, ((made * 2) % BLOCKS) / BLOCKS] : [0, 0];
    made++;
    const uv = [
      [u, v + d],
      [u + w, v + d],
      [u + w, v],
      [u, v],
    ] as const;
    flats.add(
      ring,
      plan.map((p, n) => [lift(p, y), ...uv[n]!] as const) as never,
      shaded(0, 1, 0, 0.8),
    );
  };
  /** From an edge up to a point or to another edge. */
  const slope = (ring: number, a: Place, b: Place, c: Place, d: Place, inside: Place) => {
    const [nx, nz] = facing(a, b, inside);
    const w = lengthOf(a, b) / ROOF;
    const run = Math.hypot(d.x - a.x, d.y - a.y, d.z - a.z);
    const steep = Math.max(0.2, 1 - Math.abs(d.y - a.y) / Math.max(1e-6, run));
    const h = run / ROOF;
    roofs.add(
      ring,
      [
        [a, 0, h],
        [b, w, h],
        [c, w, 0],
        [d, 0, 0],
      ],
      shaded(nx * (1 - steep * 0.5), steep, nz * (1 - steep * 0.5)),
    );
  };
  const kit: CityKit = {
    roofs,
    flats,
    lights,
    light: glow,
    other: litOf(city.roof),
    band(ring, plan, y, high, strong = 1) {
      const tint = glow.map((v) => v * strong) as unknown as Rgb;
      const wide = shrunk(plan, -0.012);
      for (let k = 0; k < 4; k++) {
        const [p, q] = [wide[k]!, wide[(k + 1) % 4]!];
        lights.add(
          ring,
          [
            [lift(p, y), 0, 0],
            [lift(q, y), 0, 0],
            [lift(q, y + high), 0, 0],
            [lift(p, y + high), 0, 0],
          ],
          tint,
        );
      }
    },
    edge(ring, at, low, high, toward, wide = 0.5) {
      // A strip bent round the corner: seen from both of its sides.
      const len = Math.max(1e-6, lengthOf(at, toward));
      const [dx, dz] = [((toward.x - at.x) / len) * wide, ((toward.z - at.z) / len) * wide];
      const q = { x: at.x + dx, y: 0, z: at.z + dz };
      lights.add(
        ring,
        [
          [lift(at, low), 0, 0],
          [lift(q, low), 0, 0],
          [lift(q, high), 0, 0],
          [lift(at, high), 0, 0],
        ],
        glow.map((v) => v * 0.55) as unknown as Rgb,
        glow.map((v) => v * 0.55) as unknown as Rgb,
        glow,
        glow,
      );
    },
    top(ring, plan, y, kind, wall) {
      const across = Math.min(lengthOf(plan[0], plan[1]), lengthOf(plan[1], plan[2]));
      const c = middle(plan);
      if (kind === 'steps') {
        lid(ring, plan, y);
        const [one, two] = [shrunk(plan, 0.24), shrunk(plan, 0.5)];
        const [a, b] = [y + across * 0.5, y + across * 1.05];
        wall(one, y, a);
        lid(ring, one, a);
        wall(two, a, b);
        lid(ring, two, b);
        kit.band(ring, one, a - 0.5, 0.5);
        kit.band(ring, two, b - 0.5, 0.5);
        return b;
      }
      if (kind === 'gable') {
        // The ridge runs away from the track, so the street sees a pointed front.
        const high = y + across * 0.62;
        const front = lift(between(plan[0], plan[1], 0.5), high);
        const back = lift(between(plan[3], plan[2], 0.5), high);
        const [a, b, d, e] = plan.map((p) => lift(p, y)) as unknown as Plan;
        slope(ring, a, e, back, front, c);
        slope(ring, b, d, back, front, c);
        return high;
      }
      if (kind === 'spire') {
        // Two storeys set back, then a needle no wider than the upper one.
        const [under, one] = [shrunk(plan, 0.26), shrunk(plan, 0.56)];
        const [half, foot] = [y + across * 0.3, y + across * 0.62];
        lid(ring, plan, y);
        wall(under, y, half);
        lid(ring, under, half);
        wall(one, half, foot);
        const tip = lift(c, foot + across * 1.5);
        for (let k = 0; k < 4; k++)
          slope(ring, lift(one[k]!, foot), lift(one[(k + 1) % 4]!, foot), tip, tip, c);
        kit.band(ring, one, foot - 0.3, 0.6);
        return tip.y;
      }
      if (kind === 'dome') {
        lid(ring, plan, y);
        const radius = across * 0.42;
        const SIDES = 8;
        const spot = (k: number, up: number): Place => {
          const a = (k / SIDES) * Math.PI * 2;
          const r = Math.cos(up) * radius;
          return {
            x: c.x + Math.cos(a) * r,
            y: y + Math.sin(up) * radius * 1.12,
            z: c.z + Math.sin(a) * r,
          };
        };
        const LEVELS = [0, 0.55, 1.05, Math.PI / 2] as const;
        for (let n = 0; n < LEVELS.length - 1; n++)
          for (let k = 0; k < SIDES; k++)
            slope(
              ring,
              spot(k, LEVELS[n]!),
              spot(k + 1, LEVELS[n]!),
              spot(k + 1, LEVELS[n + 1]!),
              spot(k, LEVELS[n + 1]!),
              c,
            );
        return y + radius * 1.12;
      }
      lid(ring, plan, y);
      return y;
    },
  };
  return kit;
}

/** How likely a wall is to have a sign, and how many at most. */
const SIGNED: Record<Racing2City['signs'], readonly [chance: number, most: number]> = {
  none: [0, 0],
  few: [0.22, 1],
  many: [0.55, 2],
  everywhere: [0.92, 4],
};
export interface Signs {
  props: Prop[];
  /** Signs that stand out from a wall over the pavement, one over the other,
   * where they are seen from far down the street. */
  blades(s: number, side: number, x: number, low: number, high: number): void;
  /** One flat on the wall beside the track, or on the one that faces whoever is
   * coming, between two heights. */
  flat(
    s: number,
    side: number,
    x: number,
    low: number,
    high: number,
    size: number,
    ahead: boolean,
  ): void;
}
export function signsFor(base: Base, city: Racing2City, things: readonly Racing2Thing[]): Signs {
  const { at, next } = base;
  const signs = things.flatMap(({ spot, fill }, n) => (spot === 'sign' ? [{ n, fill }] : []));
  const props: Prop[] = [];
  const [chance, most] = signs.length ? SIGNED[city.signs] : [0, 0];
  // Each in its turn, so that the same two are never side by side.
  let turn = Math.floor(next() * 97);
  /** The one that comes next, and its longer side where it is to cover as much
   * wall as a slim one of this size: a square sign is not a giant among them. */
  const sized = (size: number): number => {
    const { fill } = signs[turn % signs.length]!;
    return size * Math.min(1, Math.sqrt(0.42 / Math.max(0.1, fill[0] * fill[1])));
  };
  const put = (s: number, x: number, y: number, size: number, wall: { x: number; z: number }) => {
    const { n } = signs[turn++ % signs.length]!;
    props.push({
      ...at(s, x, y),
      s,
      cell: 5,
      thing: n,
      size,
      flip: false,
      shade: 1.12,
      wall,
    });
  };
  return {
    props,
    blades(s, side, x, low, high) {
      if (next() > chance) return;
      const f = base.frame(s);
      const count = 1 + Math.floor(next() * most);
      let y = low + next() * 1.5;
      for (let k = 0; k < count; k++) {
        const size = sized(2.8 + next() * 2.4);
        if (y + size > high) return;
        put(s, side * (x - size * 0.42), y, size, { x: f.rx, z: f.rz });
        y += size + 0.5;
      }
    },
    flat(s, side, x, low, high, size, ahead) {
      if (next() > chance || high - low < size) return;
      const f = base.frame(s);
      const y = low + next() * (high - low - size);
      put(
        s,
        side * x,
        y,
        sized(size),
        ahead ? { x: f.rx, z: f.rz } : { x: -side * f.fx, z: -side * f.fz },
      );
    },
  };
}
