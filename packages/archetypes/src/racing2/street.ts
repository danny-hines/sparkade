// A street: pavement and building fronts close on both sides, gaps where other
// streets cross, a railway on legs overhead, a subway, bridges between quarters.
// On water the street is a canal between quays.
import type { Racing2City } from '@sparkade/shared';
import { cityKit, pick, riseOf, signsFor, type Plan } from './city';
import { Faces, mix, Writer, type Place } from './mesh';
import { block, buildGrid, buildTunnels, ringed, type Base, type Parts, type Prop } from './parts';
import { EDGE } from './settings';

/** The fronts picture: four buildings side by side, each with six floors, then a
 * ledge, then its shop. Taller ones repeat the floors above the first, which
 * belongs to the shop; a copy of the ledge runs along the roof. */
const FRONTS = 4;
const FLOORS = 6;
const LEDGE_AT = 768 / 1024;
const SHOP_AT = 816 / 1024;
const FLOOR_V = LEDGE_AT / FLOORS;
/** Heights in the world: a floor, and the shop with its ledge. */
const FLOOR = 3.6;
const SHOP = 6.4;
/** From the kerb to the walls, by how wide a game's own streets are. */
const PAVEMENT: Record<Racing2City['width'], number> = { narrow: 0.6, ordinary: 2.2, grand: 8 };

export function buildStreet(base: Base): Parts {
  const { course, half, shore, lip, wet, rings, step, at, rough, next, light, least } = base;
  const { track } = course;
  const { city, things = [] } = base.setting;
  const kit = city && cityKit(base, city);
  const signs = city && signsFor(base, city, things);
  /** Where lamps and trees stand, and where the buildings begin. */
  const kerb = city?.width === 'narrow' ? 0.8 : 1.9;
  const curb = Math.max(half + EDGE + kerb, wet ? shore + 1.4 : 0);
  const front = curb + PAVEMENT[city?.width ?? 'ordinary'];

  // --- pavement out to the buildings, or to a parapet on bridges
  const foot = wet ? -2 : 0;
  const far = front + 18;
  /** Outside in: how far out and how high, on a street and then on a bridge. */
  const lane = [
    [far, lip - 2.4, curb + 0.6, -4.6, 0.7],
    [front, lip, curb + 0.6, lip + 1, 0.92],
    [front, lip, curb, lip + 1, 1.05],
    [front, lip, curb, lip, 0.92],
    [shore, lip, shore, lip, 1.12],
    [shore, foot, shore, foot, 0.7],
  ] as const;
  const COLS = lane.length * 2;
  const verge = new Writer((rings + 1) * COLS);
  const [lr, lg, lb] = light(0, 1, 0);
  for (let r = 0; r <= rings; r++) {
    const s = r * step;
    const over = course.inside('bridge', s);
    const dark = Math.max(course.inside('tunnel', s) * 0.55, course.inside('overpass', s) * 0.35);
    const v = (r / rings) * Math.round(track.length / 9);
    for (let c = 0; c < COLS; c++) {
      const [x, y, bx, by, k] = lane[Math.min(c, COLS - 1 - c)]!;
      const side = c < lane.length ? -1 : 1;
      const p = at(s, side * mix(x, bx, over), mix(y, by, over));
      const shade = k * (1 - dark);
      verge.put(
        p.x,
        p.y,
        p.z,
        (side * (x + (y === foot ? 0.4 : 0))) / 9,
        v,
        lr * shade,
        lg * shade,
        lb * shade,
      );
    }
  }

  const fronts = new Faces(rings);
  const stone = new Faces(rings);
  const paving = new Faces(rings);
  /** One building from s0 to s1, `x` out from the middle of the street. */
  const building = (
    s0: number,
    s1: number,
    side: number,
    x: number,
    depth: number,
    tall: number,
    shop: boolean,
    style = Math.floor(next() * FRONTS),
  ): void => {
    const [u0, u1] = [(style + 0.01) / FRONTS, (style + 0.99) / FRONTS];
    const own = 0.86 + next() * 0.3;
    const [a, b, c] = [
      at(s0, side * x, lip),
      at(s1, side * x, lip),
      at(s0, side * (x + depth), lip),
    ];
    const middle = (a.y + b.y) / 2;
    const up = (p: Place, y: number): Place => ({ x: p.x, y, z: p.z });
    const f = base.frame((s0 + s1) / 2);
    const ring = s0 / step;
    let ends = 0;
    const across: readonly [number, number] = side > 0 ? [u1, u0] : [u0, u1];
    // The face on the street, then the end that faces whoever is coming.
    const faces = [
      [a, b, across, light(-f.rx * side, 0.3, -f.rz * side)],
      [c, a, across, light(-f.fx, 0.3, -f.fz)],
    ] as const;
    for (const [p, q, [up0, up1], lit] of faces) {
      // Lit windows shine whichever way they face, the shops' most of all.
      const glow = (k: number, share: number, by = own) =>
        lit.map((v) => mix(v, 1.08, share) * k * by) as unknown as readonly [
          number,
          number,
          number,
        ];
      const tint = (k: number) => glow(k, 0.35);
      const from = shop ? middle + SHOP : middle - 2.5;
      const count = Math.max(1, Math.round((tall - (from - middle)) / FLOOR));
      const top = from + count * FLOOR;
      if (shop)
        fronts.add(
          ring,
          [
            [up(p, p.y - 0.4), up0, 0.999],
            [up(q, q.y - 0.4), up1, 0.999],
            [up(q, from), up1, LEDGE_AT],
            [up(p, from), up0, LEDGE_AT],
          ],
          glow(1.05, 0.75, 1),
          glow(1.05, 0.75, 1),
          tint(1),
          tint(1),
        );
      // Darker towards the street, lighter towards the sky.
      const rise = (floor: number) => tint(0.8 + 0.36 * (floor / count));
      for (let done = 0; done < count;) {
        const first = done || !shop ? 1 : 0;
        const some = Math.min(FLOORS - first, count - done);
        const [low, high] = [LEDGE_AT - first * FLOOR_V, LEDGE_AT - (first + some) * FLOOR_V];
        const [y0, y1] = [from + done * FLOOR, from + (done + some) * FLOOR];
        const [dim, lit1] = [rise(done), rise(done + some)];
        fronts.add(
          ring,
          [
            [up(p, y0), up0, low],
            [up(q, y0), up1, low],
            [up(q, y1), up1, high],
            [up(p, y1), up0, high],
          ],
          dim,
          dim,
          lit1,
          lit1,
        );
        done += some;
      }
      fronts.add(
        ring,
        [
          [up(p, top), up0, SHOP_AT - 0.004],
          [up(q, top), up1, SHOP_AT - 0.004],
          [up(q, top + 1.3), up1, LEDGE_AT + 0.004],
          [up(p, top + 1.3), up0, LEDGE_AT + 0.004],
        ],
        tint(1.2),
      );
      ends = top + 1.3;
    }
    if (!kit || !signs) return;
    // --- what this game's own city has on top of it, and on its walls
    const plan: Plan = [
      at(s0, side * x, lip),
      at(s1, side * x, lip),
      at(s1, side * (x + depth), lip),
      at(s0, side * (x + depth), lip),
    ];
    const above = light(-f.rx * side, 0.3, -f.rz * side);
    kit.top(ring, plan, ends, city.buildings[style]!.top, (part, low, high) => {
      const count = Math.max(1, Math.round((high - low) / FLOOR));
      const v = Math.min(FLOORS, count) * FLOOR_V;
      for (let k = 0; k < 4; k++) {
        const [p, q] = [part[k]!, part[(k + 1) % 4]!];
        const k1 = [1, 0.7, 0.8, 0.95][k]! * own;
        fronts.add(
          ring,
          [
            [up(p, low), u0, LEDGE_AT],
            [up(q, low), u1, LEDGE_AT],
            [up(q, high), u1, LEDGE_AT - v],
            [up(p, high), u0, LEDGE_AT - v],
          ],
          above.map((c) => mix(c, 1.08, 0.35) * k1 * 1.1) as unknown as readonly [
            number,
            number,
            number,
          ],
        );
      }
    });
    if (city.buildings[style]!.top === 'gable') gabled(ring, plan, ends, [u0, u1], own, above);
    if (!shop) return;
    const high = ends - middle;
    signs.blades(s0 + 1.1, side, x, SHOP + 0.2, Math.min(high, 24));
    if (city.signs === 'everywhere')
      signs.blades((s0 + s1) / 2, side, x, SHOP + 0.2, Math.min(high, 18));
    signs.flat((s0 + s1) / 2, side, x - 0.2, SHOP + 2, Math.min(high, 26), 4 + next() * 3, false);
  };
  /** The pointed end of a roof, over the front it belongs to. */
  const gabled = (
    ring: number,
    plan: Plan,
    y: number,
    [u0, u1]: readonly [number, number],
    own: number,
    lit: readonly [number, number, number],
  ): void => {
    const across = Math.min(
      Math.hypot(plan[1].x - plan[0].x, plan[1].z - plan[0].z),
      Math.hypot(plan[2].x - plan[1].x, plan[2].z - plan[1].z),
    );
    const tip = {
      x: (plan[0].x + plan[1].x) / 2,
      y: y + across * 0.62,
      z: (plan[0].z + plan[1].z) / 2,
    };
    const um = (u0 + u1) / 2;
    const v = (across * 0.62 * FLOOR_V) / FLOOR;
    fronts.add(
      ring,
      [
        [{ ...plan[0], y }, u0, LEDGE_AT - FLOOR_V * 0.1],
        [{ ...plan[1], y }, u1, LEDGE_AT - FLOOR_V * 0.1],
        [tip, um, LEDGE_AT - FLOOR_V * 0.1 - v],
        [tip, um, LEDGE_AT - FLOOR_V * 0.1 - v],
      ],
      lit.map((c) => mix(c, 1.08, 0.35) * own * 1.12) as unknown as readonly [
        number,
        number,
        number,
      ],
    );
  };
  /** A string of small lanterns, in two colours by turns, that sags between the
   * walls high enough for whoever flies under it. */
  const hung = (s: number): void => {
    if (!kit) return;
    const COUNT = 11;
    const [ends, sag] = [15.5 + next() * 2, 1.6 + next()];
    const slant = (next() - 0.5) * 7;
    const reach = front + 0.6;
    const spot = (t: number): Place =>
      at(s + slant * (t - 0.5), (t * 2 - 1) * reach, lip + ends - sag * 4 * t * (1 - t));
    const f = base.frame(s);
    const down = (p: Place, x: number, y: number): Place => ({
      x: p.x + f.rx * x,
      y: p.y + y,
      z: p.z + f.rz * x,
    });
    for (let k = 0; k < COUNT; k++) {
      const [p, q] = [spot(k / COUNT), spot((k + 1) / COUNT)];
      kit.lights.add(
        s / step,
        [
          [p, 0, 0],
          [q, 0, 0],
          [down(q, 0, 0.09), 0, 0],
          [down(p, 0, 0.09), 0, 0],
        ],
        [0.16, 0.13, 0.18],
      );
      if (!k) continue;
      const tint = k % 2 ? kit.light : kit.other;
      const dim = tint.map((v) => v * 0.72) as unknown as typeof tint;
      const high = 0.95;
      kit.lights.add(
        s / step,
        [
          [down(p, -0.24, -0.1), 0, 0],
          [down(p, 0.24, -0.1), 0, 0],
          [down(p, 0.42, -high / 2 - 0.1), 0, 0],
          [down(p, -0.42, -high / 2 - 0.1), 0, 0],
        ],
        tint,
      );
      kit.lights.add(
        s / step,
        [
          [down(p, -0.42, -high / 2 - 0.1), 0, 0],
          [down(p, 0.42, -high / 2 - 0.1), 0, 0],
          [down(p, 0.24, -high - 0.1), 0, 0],
          [down(p, -0.24, -high - 0.1), 0, 0],
        ],
        tint,
        tint,
        dim,
        dim,
      );
    }
  };
  /** A closed footbridge from one house to the one across the street. */
  const bridge = (s: number): void => {
    if (!kit) return;
    const [y, tall, long] = [lip + 18 + next() * 6, 3.8, 4];
    const reach = front + 1;
    const p = (along: number, x: number, up: number): Place => at(s + along, x, y + up);
    for (const along of [0, long])
      kit.roofs.add(
        s / step,
        [
          [p(along, -reach, 0), 0, tall / 9],
          [p(along, reach, 0), (reach * 2) / 9, tall / 9],
          [p(along, reach, tall), (reach * 2) / 9, 0],
          [p(along, -reach, tall), 0, 0],
        ],
        [1, 0.98, 1],
      );
    kit.roofs.add(
      s / step,
      [
        [p(0, -reach, 0), 0, 0],
        [p(long, -reach, 0), 0, long / 9],
        [p(long, reach, 0), (reach * 2) / 9, long / 9],
        [p(0, reach, 0), (reach * 2) / 9, 0],
      ],
      [0.5, 0.48, 0.55],
    );
    kit.lights.add(
      s / step,
      [
        [p(-0.05, -reach, -0.3), 0, 0],
        [p(-0.05, reach, -0.3), 0, 0],
        [p(-0.05, reach, 0), 0, 0],
        [p(-0.05, -reach, 0), 0, 0],
      ],
      kit.light,
    );
  };
  const free = (s: number) => !course.inside('tunnel', s) && course.inside('bridge', s) < 0.05;
  for (const side of [-1, 1]) {
    let run = 2 + Math.floor(next() * 5);
    for (let s = 2; s < track.length - 9;) {
      if (!free(s)) {
        s += 4;
        continue;
      }
      const wide = Math.min(
        city ? { narrow: 7, ordinary: 11, grand: 16 }[city.width] + next() * 8 : 11 + next() * 9,
        track.length - s,
      );
      if (!free(s + wide)) {
        s += wide;
        continue;
      }
      if (run-- === 0) {
        // A street crossing this one, closed off by a building at its far end.
        run = 3 + Math.floor(next() * 5);
        if (!wet) {
          const spot = (t: number, x: number) =>
            [at(s + 1 + t * 10, side * x, lip + 0.03), t, x / 22] as const;
          paving.add(
            s / step,
            [spot(0, shore), spot(1, shore), spot(1, front + 16), spot(0, front + 16)],
            [0.95, 0.92, 1],
          );
        }
        const tall = city ? mix(...riseOf(city, 'street'), 0.3 + next() * 0.4) : 16 + next() * 22;
        building(
          s - 5,
          s + 17,
          side,
          front + 16,
          6,
          tall,
          true,
          city ? pick(city, next) : undefined,
        );
        s += 12;
        continue;
      }
      // Tall quarters and low ones, not a mix at every door.
      const f = base.frame(s);
      const quarter = rough(f.x / 150 + 9, f.z / 150) ** 2;
      const plain = city ? 0 : 9 + quarter * 62 + next() * 9;
      const x = front + (next() < 0.3 ? 0.9 : 0);
      const style = city && pick(city, next);
      const tall = city
        ? mix(...riseOf(city, 'street'), Math.min(1, quarter * 1.5) * 0.7 + next() * 0.3) *
          city.buildings[style!]!.tall
        : plain;
      const [p, q] = [s + 0.15, s + wide - 0.15];
      building(p, q, side, x, 14, city ? Math.max(SHOP + FLOOR, tall) : tall, true, style);
      s += wide;
    }
    // Towers behind the front row, wherever no other street of the lap runs.
    for (let s = 12; s < track.length - 24; s += 17 + next() * 14) {
      const x = front + 20 + next() * 22;
      const wide = 11 + next() * 8;
      if (least(at(s + wide / 2, side * (x + 7), 0)) < front + 17) continue;
      const tall = city ? riseOf(city, 'street')[1] * (0.75 + next() * 0.7) : 30 + next() * 38;
      building(s, s + wide, side, x, 13, tall, false, city ? pick(city, next) : undefined);
    }
  }

  // --- the railway overhead: a deck on portals, one every five rings
  const rails = Array.from(
    { length: rings + 1 },
    (_, r) => course.inside('overpass', r * step) > 0,
  );
  const DECK_AT = 8.7 + lip;
  const outline = [
    [-6.4, 0],
    [-6.4, 1.9],
    [6.4, 1.9],
    [6.4, 0],
    [-6.4, 0],
  ] as const;
  const deck = new Writer((rings + 1) * outline.length);
  for (let r = 0; r <= rings; r++) {
    const s = r * step;
    outline.forEach(([x, y], c) => {
      const p = at(s, x, DECK_AT + y);
      const k = [0.5, 1.15, 1.15, 0.5, 0.36][c]! * (r % 5 ? 1 : 0.75);
      deck.put(p.x, p.y, p.z, [0, 0.12, 0.88, 1, 0][c]! * 1.6, s / 12, k, k * 0.96, k * 1.05);
    });
  }
  for (let r = 0; r < rings; r += 5) {
    if (!rails[r] || !rails[r + 1]) continue;
    const s = r * step;
    for (const side of [-1, 1])
      block(base, stone, {
        s0: s,
        s1: s + 1.3,
        side,
        x0: curb - 1.1,
        x1: curb + 0.1,
        low: -1,
        high: DECK_AT + 0.2,
        tint: [0.95, 0.92, 1],
        scale: 9,
      });
    block(base, stone, {
      s0: s,
      s1: s + 1.3,
      side: 1,
      x0: -curb - 0.1,
      x1: curb + 0.1,
      low: DECK_AT - 1.1,
      high: DECK_AT + 0.2,
      tint: [1.1, 1.05, 1.1],
      scale: 9,
    });
  }

  // --- the subway: a tiled hall under a block of stone
  const tunnels = buildTunnels(base, {
    skin: 'inner',
    arch: (t) => {
      const a = Math.PI * t;
      const square = (v: number) => Math.sign(v) * Math.abs(v) ** 0.62;
      return [-square(Math.cos(a)) * (front - 0.9), lip - 0.5 + square(Math.sin(a)) * 9.6];
    },
    mound: (
      [
        [-1, -4],
        [-1, 14],
        [-0.4, 14],
        [0, 14],
        [0.4, 14],
        [1, 14],
        [1, -4],
      ] as const
    ).map(([x, y]) => () => [x * (front + 17), y + lip]),
    rim: [2, 1.6, 0.8],
  });

  // --- a river under each bridge, level with the bed's banks either side
  const river = new Writer((rings + 1) * 2);
  const spans = Array.from(
    { length: rings + 1 },
    (_, r) => !wet && course.inside('bridge', r * step) > 0,
  );
  for (let r = 0; r <= rings; r++)
    for (const side of [-1, 1]) {
      const p = at(r * step, side * 95, -6.9);
      river.put(p.x, p.y, p.z, p.x / 26, p.z / 26, 0.98, 0.9, 1.05);
    }

  const { ground } = buildGrid(base, {
    drop: 6,
    skirt: 2,
    over: 13,
    height: () => 0,
    // Down by the river the stone is damp and in the shade.
    tint: (over) => [mix(1, 0.62, over), mix(1, 0.6, over), mix(1, 0.72, over)],
  });

  // --- lamps in step down both sides, and whatever else a pavement collects
  const props: Prop[] = [];
  const put = (s: number, x: number, cell: number, size: number) => {
    props.push({
      ...at(s, x, lip - 0.06),
      s,
      cell,
      size,
      flip: x > 0,
      shade: 0.95 + next() * 0.15,
    });
  };
  for (let r = 3; r < rings; r += 6) {
    const s = r * step;
    if (course.inside('tunnel', s) || rails[r]) continue;
    const side = (r / 3) % 4 < 2 ? -1 : 1;
    const bridge = course.inside('bridge', s) > 0.05;
    put(s, side * (bridge ? curb + 0.3 : curb), 0, 9);
    if (bridge) continue;
    for (const other of [-1, 1]) {
      const pick = next();
      const [cell, size] =
        pick < 0.4
          ? [1, 5.5 + next() * 2]
          : pick < 0.56
            ? [2, 4.4]
            : pick < 0.7
              ? [3, 3.7]
              : pick < 0.8
                ? [5, 7.5]
                : [-1, 0];
      if (cell >= 0) put(s + step * 3, other * (curb + 0.5), cell!, size!);
    }
  }
  for (let k = 0; k < 8; k++) {
    const s = ((k + 0.5) / 8) * track.length;
    const p = at(s, (next() < 0.5 ? -1 : 1) * (30 + next() * 90), 62 + next() * 30);
    props.push({ ...p, s, cell: 4, size: 40 + next() * 14, flip: next() < 0.5, shade: 1.02 });
  }
  // --- strings of lights over the street, or bridges from house to house
  if (kit && city.across !== 'nothing')
    for (let s = 24; s < track.length - 12;) {
      const strings = city.across === 'strings';
      s += strings ? 15 + next() * 22 : 95 + next() * 90;
      if (course.inside('tunnel', s) || course.inside('overpass', s) > 0) continue;
      if (course.inside('bridge', s) > 0.05) continue;
      if (strings) hung(s);
      else if (riseOf(city, 'street')[1] > 26) bridge(s);
    }
  props.push(...(signs?.props ?? []));
  props.sort((a, b) => a.s - b.s);
  return {
    strips: [
      {
        ...ringed(base, deck, outline.length, [], (r) => rails[r]! && rails[r + 1]!),
        skin: 'inner',
      },
      ...tunnels.strips,
      ...(wet
        ? []
        : [
            {
              ...ringed(base, river, 2, [], (r) => spans[r]! && spans[r + 1]!),
              skin: 'water' as const,
            },
          ]),
      { ...ringed(base, verge, COLS, [lane.length - 1]), skin: 'ground' },
    ],
    solids: [
      ...fronts.packs('rock'),
      ...(kit ? [...kit.roofs.packs('inner'), ...kit.lights.packs('light')] : []),
      stone.pack('inner'),
      paving.pack('road'),
      ...tunnels.solids,
    ],
    ground,
    props,
  };
}
