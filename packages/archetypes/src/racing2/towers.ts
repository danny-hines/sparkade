// A city of towers round a track high in the air: the lap runs down canyons of
// them, out over low roofs and back in between, with avenues crossing far
// below. It is laid on the same course, and round the same ribbon of track, as
// the clouds are (floating.ts), and built from what the game says of its own
// city (city.ts).
import type { Racing2City } from '@sparkade/shared';
import { cityKit, pick, riseOf, signsFor, type Plan } from './city';
import { Faces, mix, type Place } from './mesh';
import { buildGrid, type Base, type Parts, type Prop } from './parts';

/** The towers picture: four walls side by side, each with this many floors, and
 * the first follows on from the last. */
const WALLS = 4;
const FLOORS = 8;
const FLOOR = 3.5;
const REPEAT = FLOORS * FLOOR;
/** How far below the track the avenues are. */
export const STREETS = 66;
/** From the edge of the track to the first walls. */
const ROOM: Record<Racing2City['width'], number> = { narrow: 5, ordinary: 9, grand: 17 };

export function buildTowers(
  base: Base,
  city: Racing2City,
): Pick<Parts, 'solids' | 'ground' | 'props'> {
  const { course, deck, rings, step, at, frame, rough, next, light, least, setting } = base;
  const { track } = course;
  const kit = cityKit(base, city, true);
  const walls = [new Faces(rings), new Faces(rings)] as const;
  const signs = signsFor(base, city, setting.things ?? []);
  const gap = ROOM[city.width];
  const [lowest, highest] = riseOf(city, 'air');

  /** Four walls from `low` to `high`, their floors counted from the top. */
  const wallsOf = (
    into: Faces,
    ring: number,
    plan: Plan,
    low: number,
    high: number,
    style: number,
    own: number,
    level: number,
  ) => {
    const [u0, u1] = [(style + 0.004) / WALLS, (style + 0.996) / WALLS];
    const c = { x: (plan[0].x + plan[2].x) / 2, z: (plan[0].z + plan[2].z) / 2 };
    // Dark far below, in full light up where the track is and above it.
    const shade = (y: number) =>
      mix(0.42, 1, Math.max(0, Math.min(1, (y - level + STREETS) / (STREETS + 14))));
    const cuts = [low, ...[level + 4].filter((y) => y > low + 8 && y < high - 4), high];
    for (let k = 0; k < 4; k++) {
      const [p, q] = [plan[k]!, plan[(k + 1) % 4]!];
      const len = Math.max(1e-6, Math.hypot(q.x - p.x, q.z - p.z));
      let [nx, nz] = [(q.z - p.z) / len, -(q.x - p.x) / len];
      if (nx * (p.x - c.x) + nz * (p.z - c.z) < 0) [nx, nz] = [-nx, -nz];
      const lit = light(nx, 0.3, nz);
      const tint = (y: number) =>
        lit.map((v) => mix(v, 1.02, 0.3) * own * shade(y)) as unknown as readonly [
          number,
          number,
          number,
        ];
      for (let n = 0; n < cuts.length - 1; n++) {
        const [y0, y1] = [cuts[n]!, cuts[n + 1]!];
        const [v0, v1] = [(high - y0) / REPEAT, (high - y1) / REPEAT];
        into.add(
          ring,
          [
            [{ x: p.x, y: y0, z: p.z }, u0, v0],
            [{ x: q.x, y: y0, z: q.z }, u1, v0],
            [{ x: q.x, y: y1, z: q.z }, u1, v1],
            [{ x: p.x, y: y1, z: p.z }, u0, v1],
          ],
          tint(y0),
          tint(y0),
          tint(y1),
          tint(y1),
        );
      }
    }
  };
  const planAt = (s0: number, s1: number, side: number, x: number, depth: number): Plan => [
    at(s0, side * x, 0),
    at(s1, side * x, 0),
    at(s1, side * (x + depth), 0),
    at(s0, side * (x + depth), 0),
  ];
  /** Clear of every part of the lap, whichever way it turns. */
  const clear = (plan: Plan, room: number): boolean => {
    for (let k = 0; k < 4; k++) {
      const [p, q] = [plan[k]!, plan[(k + 1) % 4]!];
      for (const t of [0, 0.33, 0.67])
        if (least({ x: mix(p.x, q.x, t), y: 0, z: mix(p.z, q.z, t) }) < deck + room) return false;
    }
    return true;
  };
  /** Tall quarters and low ones: 0 where the roofs lie below the track, 1 where
   * it runs down a canyon. */
  const quarter = (p: Place) => {
    const v = rough(p.x / 210 + 3, p.z / 210 + 7);
    return Math.max(0, Math.min(1, (v - 0.27) / 0.34));
  };

  for (const side of [-1, 1]) {
    // --- the row beside the track, with an avenue crossing now and then
    let run = 2 + Math.floor(next() * 3);
    for (let s = 6; s < track.length - 26;) {
      const wide = 17 + next() * 15;
      if (run-- === 0) {
        run = 2 + Math.floor(next() * 4);
        s += 15 + next() * 12;
        continue;
      }
      const [s0, s1] = [s, Math.min(s + wide, track.length - 4)];
      s = s1 + 1.2 + next() * 2.2;
      if (course.inside('tunnel', s0 - 8) || course.inside('tunnel', s1 + 8)) continue;
      const x = deck + gap + next() * 3.5;
      const depth = 15 + next() * 10;
      const plan = planAt(s0, s1, side, x, depth);
      if (!clear(plan, gap * 0.62)) continue;
      const f = frame((s0 + s1) / 2);
      const open = quarter(f);
      const style = pick(city, next);
      const { top, tall } = city.buildings[style]!;
      const rise =
        open < 0.12
          ? -14 + next() * 11
          : mix(lowest, highest, open * (0.25 + next() * 0.75)) * tall;
      const high = f.y + rise;
      const ring = s0 / step;
      const own = 0.86 + next() * 0.28;
      const wall = (part: Plan, low: number, up: number) =>
        wallsOf(walls[0], ring, part, low, up, style, own, f.y);
      wall(plan, f.y - STREETS - 4, high);
      // Seen from above a needle or a point is only in the way.
      kit.top(ring, plan, high, rise < 6 && top !== 'dome' ? 'flat' : top, wall);
      if (next() < 0.55) {
        kit.band(ring, plan, high - 0.9, 0.9);
        kit.edge(ring, plan[0], f.y - 26, high, plan[1]);
      }
      if (rise > 9) {
        const top = Math.min(rise - 1, 34);
        signs.flat(s0 + wide * 0.5, side, x - 0.35, 3, top, 8 + next() * 7, false);
        signs.flat(s0 - 0.35, side, x + depth * 0.5, 5, top, 8 + next() * 6, true);
        signs.blades(s0 + 1.5, side, x, 4, Math.min(top, 26));
      }
    }
    // --- two rows behind it, taller and further apart
    for (const row of [0, 1])
      for (let s = 10 + row * 13; s < track.length - 30; s += (row ? 52 : 36) + next() * 26) {
        const wide = 20 + next() * 14;
        const x = deck + gap + 40 + row * 46 + next() * 22;
        const plan = planAt(s, s + wide, side, x, 22);
        if (!clear(plan, gap + 9)) continue;
        const f = frame(s + wide / 2);
        const style = pick(city, next);
        const { top, tall } = city.buildings[style]!;
        const open = quarter(f);
        const high =
          f.y +
          mix(lowest, highest * (1.12 + row * 0.22), (0.2 + open * 0.8) * (0.4 + next() * 0.6)) *
            tall;
        const ring = s / step;
        const own = 0.84 + next() * 0.24;
        const wall = (part: Plan, low: number, up: number) =>
          wallsOf(walls[1], ring, part, low, up, style, own, f.y);
        wall(plan, f.y - STREETS - 4, high);
        kit.top(ring, plan, high, top, wall);
        if (next() < 0.4) kit.band(ring, plan, high - 1, 1);
      }
  }

  // --- the building each tunnel runs through
  for (const { kind, start, length } of course.stretches) {
    if (kind !== 'tunnel') continue;
    const PART = 26;
    const count = Math.max(1, Math.round(length / PART));
    const style = pick(city, next);
    const f = frame(start + length / 2);
    const inner = deck + 9;
    const outer = inner + 9;
    const high = f.y + mix(24, Math.max(40, highest * 0.75), 0.4 + next() * 0.4);
    for (let k = 0; k < count; k++) {
      const [s0, s1] = [start + (k / count) * length, start + ((k + 1) / count) * length];
      const ring = s0 / step;
      const wall = (part: Plan, low: number, up: number) =>
        wallsOf(walls[0], ring, part, low, up, style, 1, f.y);
      for (const side of [-1, 1]) wall(planAt(s0, s1, side, inner, 9), f.y - STREETS - 4, high);
      const over: Plan = [at(s0, -inner, 0), at(s1, -inner, 0), at(s1, inner, 0), at(s0, inner, 0)];
      wall(over, f.y + 15, high);
      const whole: Plan = [
        at(s0, -outer, 0),
        at(s1, -outer, 0),
        at(s1, outer, 0),
        at(s0, outer, 0),
      ];
      kit.top(ring, whole, high, 'flat', wall);
      kit.band(ring, whole, high - 1, 1);
    }
  }

  // --- bridges from tower to tower, high over the track
  if (city.across === 'bridges')
    for (let s = 90; s < track.length - 60; s += 120 + next() * 110) {
      if (course.inside('tunnel', s) || course.inside('gates', s) > 0) continue;
      const f = frame(s);
      if (quarter(f) < 0.3) continue;
      const [reach, y, tall, long] = [deck + gap + 5, 19 + next() * 15, 4.4, 5];
      const ring = s / step;
      const p = (along: number, x: number, up: number): Place => at(s + along, x, y + up);
      const glass = [1.05, 1.08, 1.12] as const;
      const [w, h] = [(reach * 2) / 9, tall / 9];
      for (const along of [0, long])
        kit.roofs.add(
          ring,
          [
            [p(along, -reach, 0), 0, h],
            [p(along, reach, 0), w, h],
            [p(along, reach, tall), w, 0],
            [p(along, -reach, tall), 0, 0],
          ],
          glass,
        );
      kit.roofs.add(
        ring,
        [
          [p(0, -reach, 0), 0, 0],
          [p(long, -reach, 0), 0, long / 9],
          [p(long, reach, 0), w, long / 9],
          [p(0, reach, 0), w, 0],
        ],
        [0.5, 0.52, 0.6],
      );
      for (const up of [-0.35, tall])
        kit.lights.add(
          ring,
          [
            [p(-0.05, -reach, up), 0, 0],
            [p(-0.05, reach, up), 0, 0],
            [p(-0.05, reach, up + 0.35), 0, 0],
            [p(-0.05, -reach, up + 0.35), 0, 0],
          ],
          kit.light,
        );
    }

  const { ground } = buildGrid(base, { drop: STREETS, skirt: 0, over: 0, height: () => 0 });

  // --- a few things moving between them, each on its own
  const props: Prop[] = [...signs.props];
  for (let s = 40; s < track.length; s += 34 + next() * 30) {
    if (course.inside('tunnel', s)) continue;
    const roll = next();
    const cell = roll < 0.62 ? 2 : roll < 0.82 ? 3 : 5;
    const size = cell === 2 ? 5 + next() * 5 : 9 + next() * 6;
    const x = (next() < 0.5 ? -1 : 1) * (deck + 2 + size * 0.55 + next() * Math.max(2, gap - 4));
    props.push({
      ...at(s, x, cell === 2 ? 1 + next() * 20 : -12 + next() * 14),
      s,
      cell,
      size,
      flip: next() < 0.5,
      shade: 1,
    });
  }
  for (let k = 0; k < 5; k++) {
    const s = ((k + 0.5) / 5) * track.length;
    const p = at(s, (next() < 0.5 ? -1 : 1) * (120 + next() * 120), 60 + next() * 50);
    if (least(p) > 70)
      props.push({ ...p, s, cell: 4, size: 60 + next() * 40, flip: next() < 0.5, shade: 1.02 });
  }
  return {
    solids: [
      ...walls[0].packs('towers'),
      ...kit.roofs.packs('inner'),
      ...kit.flats.packs('ground'),
      ...kit.lights.packs('light'),
      ...walls[1].packs('towers'),
    ],
    ground,
    props,
  };
}
