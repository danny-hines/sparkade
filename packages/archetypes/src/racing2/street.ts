// A street: pavement and building fronts close on both sides, gaps where other
// streets cross, a railway on legs overhead, a subway, bridges between quarters.
// On water the street is a canal between quays.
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

export function buildStreet(base: Base): Parts {
  const { course, half, shore, lip, wet, rings, step, at, rough, next, light, least } = base;
  const { track } = course;
  /** Where lamps and trees stand, and where the buildings begin. */
  const curb = Math.max(half + EDGE + 1.9, wet ? shore + 1.4 : 0);
  const front = curb + 2.2;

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
  ): void => {
    const style = Math.floor(next() * FRONTS);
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
    }
  };
  const free = (s: number) => !course.inside('tunnel', s) && course.inside('bridge', s) < 0.05;
  for (const side of [-1, 1]) {
    let run = 2 + Math.floor(next() * 5);
    for (let s = 2; s < track.length - 9;) {
      if (!free(s)) {
        s += 4;
        continue;
      }
      const wide = Math.min(11 + next() * 9, track.length - s);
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
        building(s - 5, s + 17, side, front + 16, 6, 16 + next() * 22, true);
        s += 12;
        continue;
      }
      // Tall quarters and low ones, not a mix at every door.
      const f = base.frame(s);
      const tall = 9 + rough(f.x / 150 + 9, f.z / 150) ** 2 * 62 + next() * 9;
      building(s + 0.15, s + wide - 0.15, side, front + (next() < 0.3 ? 0.9 : 0), 14, tall, true);
      s += wide;
    }
    // Towers behind the front row, wherever no other street of the lap runs.
    for (let s = 12; s < track.length - 24; s += 17 + next() * 14) {
      const x = front + 20 + next() * 22;
      const wide = 11 + next() * 8;
      if (least(at(s + wide / 2, side * (x + 7), 0)) < front + 17) continue;
      building(s, s + wide, side, x, 13, 30 + next() * 38, false);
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
    solids: [fronts.pack('rock'), stone.pack('inner'), paving.pack('road'), ...tunnels.solids],
    ground,
    props,
  };
}
