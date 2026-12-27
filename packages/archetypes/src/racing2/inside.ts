// Inside something huge: a corridor closed all round, that opens into halls with
// tall windows, squeezes through ducts, and now and then runs out along the
// outside of the hull under the open sky.
import { Faces, mix, Writer, type Place } from './mesh';
import { block, ringed, type Base, type Parts, type Prop } from './parts';
import { EDGE } from './settings';

/** How high up the wall each corner of the outline is, floor to ceiling, and so
 * which part of the wall picture it shows. */
const UP = [0, 0.26, 0.64, 0.87, 1] as const;
const OUT = [1, 1.03, 1.03, 0.8, 0.4] as const;
const COLS = UP.length * 2;
/** A light ring every seventh ring. */
const RIB = 7;

export function buildInside(base: Base): Parts {
  const { course, half, shore, lip, wet, rings, step, ringAt, at, next, light } = base;
  const { track } = course;
  const narrow = Math.max(half + EDGE + 1.7, wet ? shore + 1.8 : 0);
  let tight = 0;
  for (let s = 0; s < track.length; s += 8) tight = Math.max(tight, Math.abs(track.curvatureAt(s)));
  /** As wide as a hall may be without its inner wall folding over in a bend. */
  const room = Math.min(20, 0.74 / tight - narrow);

  const hull = Array.from({ length: rings + 1 }, (_, r) => course.inside('hull', r * step) > 0);
  const outside = (r: number) => hull[r]! && hull[(r + 1) % rings]!;
  const hall = Array.from({ length: rings + 1 }, (_, r) => course.inside('hall', r * step));
  const size = (r: number): readonly [wide: number, high: number] => {
    const duct = course.inside('duct', r * step);
    return [
      mix(mix(narrow, narrow - 0.8, duct), narrow + room, hall[r]!),
      lip + mix(mix(9.8, 7.4, duct), 27, hall[r]!),
    ];
  };
  /** Corner `c` of the outline at ring r, left to right over the ceiling. */
  const corner = (r: number, c: number, inset = 0, along = 0): Place => {
    const k = Math.min(c, COLS - 1 - c);
    const side = c < UP.length ? -1 : 1;
    const [wide, high] = size(r);
    return at(
      r * step + along,
      side * (wide * OUT[k]! - inset),
      k ? mix(lip, high, UP[k]!) - (k > 2 ? inset : 0) : lip - 0.05,
    );
  };

  // --- walls and ceiling, brighter by each light
  const near = (r: number) => [1.55, 1.12, 0.86, 0.76][Math.min(r % RIB, RIB - (r % RIB))]!;
  const shell = new Writer((rings + 1) * COLS);
  const long = Math.round(track.length / 44);
  for (let r = 0; r <= rings; r++)
    for (let c = 0; c < COLS; c++) {
      const p = corner(r % rings, c);
      const k = Math.min(c, COLS - 1 - c);
      const lit = mix(near(r), 0.95, hall[r]! * 0.7) * [0.85, 1, 1, 0.95, 0.9][k]!;
      shell.put(p.x, p.y, p.z, (r / rings) * long, 1 - UP[k]!, lit * 0.98, lit, lit * 1.08);
    }
  // Windows: most of a hall's wall, and a short row now and then elsewhere.
  const glass = (r: number, c: number) => {
    if (c !== 1 && c !== COLS - 3) return false;
    if (hall[r]! > 0.7 && hall[(r + 1) % rings]! > 0.7) return r % 4 !== 0;
    const block_ = Math.floor(r / 21);
    return r % 21 > 11 && r % 21 < 16 && (block_ % 2 === 0) === (c === 1);
  };

  // --- the floor beside the track, and the hull that takes its place outside
  const foot = wet ? -2 : 0;
  const floor = new Writer((rings + 1) * 6);
  const plates = new Writer((rings + 1) * 8);
  for (let r = 0; r <= rings; r++) {
    const s = r * step;
    const [wide] = size(r % rings);
    const v = (r / rings) * Math.round(track.length / 8);
    const lit = mix(near(r), 0.95, hall[r]! * 0.7);
    for (const [x, y, k] of [
      [-wide, lip - 0.03, 0.75],
      [-shore, lip - 0.03, 1.05],
      [-shore, foot, 0.7],
      [shore, foot, 0.7],
      [shore, lip - 0.03, 1.05],
      [wide, lip - 0.03, 0.75],
    ] as const) {
      const p = at(s, x, y);
      floor.put(p.x, p.y, p.z, x / 8, v, lit * k, lit * k, lit * k * 1.05);
    }
    const [lr, lg, lb] = light(0, 1, 0);
    for (const [x, y, k] of [
      [-44, -16, 0.6],
      [-18, lip - 0.7, 0.95],
      [-shore, lip, 1.15],
      [-shore, foot, 0.7],
      [shore, foot, 0.7],
      [shore, lip, 1.15],
      [18, lip - 0.7, 0.95],
      [44, -16, 0.6],
    ] as const) {
      const p = at(s, x, y);
      plates.put(p.x, p.y, p.z, x / 18, v / 2.25, lr * k, lg * k, lb * k);
    }
  }

  // --- light rings, and the bulkhead at each way in from outside
  const ribs = new Faces(rings);
  const cool = [1.1, 1.85, 2] as const;
  for (let r = 0; r < rings; r += RIB) {
    if (hull[r]) continue;
    const inset = hall[r]! > 0.5 ? 1.5 : 0.55;
    for (let c = 0; c < COLS - 1; c++) {
      const [a, b] = [corner(r, c, -0.1, -0.5), corner(r, c + 1, -0.1, -0.5)];
      const [p, q] = [corner(r, c, inset, -0.5), corner(r, c + 1, inset, -0.5)];
      const [m, n] = [corner(r, c, inset, 0.5), corner(r, c + 1, inset, 0.5)];
      const u = c / 3;
      ribs.add(
        r,
        [
          [a, u, 0],
          [b, u + 0.33, 0],
          [q, u + 0.33, 0.08],
          [p, u, 0.08],
        ],
        [0.62, 0.68, 0.82],
      );
      ribs.add(
        r,
        [
          [p, u, 0.1],
          [q, u + 0.33, 0.1],
          [n, u + 0.33, 0.16],
          [m, u, 0.16],
        ],
        c > 0 && c < COLS - 2 ? cool : [0.7, 0.8, 0.95],
      );
    }
  }
  const face = new Faces(rings);
  const FACE = [
    [-34, -12],
    [-34, 7],
    [-30, 17],
    [-22, 22],
    [-8, 25],
  ] as const;
  for (let r = 1; r <= rings; r++) {
    const toward = !hull[r] && hull[r - 1] ? -1 : hull[r] && !hull[r - 1] ? 1 : 0;
    if (!toward) continue;
    const end = toward < 0 ? r : r;
    const f = ringAt(end);
    const [lr, lg, lb] = light(f.fx * toward, 0.4, f.fz * toward);
    const out = (c: number): Place => {
      const [x, y] = FACE[Math.min(c, COLS - 1 - c)]!;
      return at(end * step, c < UP.length ? x : -x, y + lip);
    };
    const put = (p: Place) =>
      [p, ((p.x - f.x) * f.rx + (p.z - f.z) * f.rz) / 18, (f.y - p.y) / 18] as const;
    for (let c = 0; c < COLS - 1; c++) {
      const [a, b, p, q] = [
        corner(end, c),
        corner(end, c + 1),
        corner(end, c, -0.8),
        corner(end, c + 1, -0.8),
      ];
      face.add(end, [put(a), put(b), put(q), put(p)], [2, 1.35, 0.5]);
      const [low, high] = [
        [lr * 0.75, lg * 0.75, lb * 0.75],
        [lr * 1.2, lg * 1.2, lb * 1.2],
      ] as const;
      face.add(end, [put(p), put(q), put(out(c + 1)), put(out(c))], low, low, high, high);
    }
  }

  // --- pillars and cargo in the halls, towers and masts on the hull
  const walls = new Faces(rings);
  const props: Prop[] = [];
  const put = (s: number, x: number, lift: number, cell: number, large: number) =>
    props.push({
      ...at(s, x, lift),
      s,
      cell,
      size: large,
      flip: next() < 0.5,
      shade: 0.95 + next() * 0.15,
    });
  for (let r = 0; r < rings; r++) {
    const s = r * step;
    const [wide, high] = size(r);
    if (hall[r]! > 0.85 && room > 9) {
      if (r % RIB === 3)
        for (const side of [-1, 1])
          block(base, walls, {
            s0: s,
            s1: s + 3,
            side,
            x0: narrow + 2.6,
            x1: narrow + 5.6,
            low: lip - 0.1,
            high: high * 0.97,
            tint: [1.02, 1.05, 1.15],
            scale: 22,
          });
      else if (r % 2 === 0)
        for (const side of [-1, 1]) {
          const kind = Math.floor(next() * 4);
          if (kind < 3)
            put(
              s,
              side * (narrow + 0.8 + next() * (wide - narrow - 4)),
              lip - 0.1,
              kind,
              [4.2, 7, 5][kind]! + next() * 1.5,
            );
        }
    }
    if (outside(r) && outside((r + 4) % rings) && r % 3 === 0)
      for (const side of [-1, 1]) {
        const x = 21 + next() * 13;
        const y = lip - 0.7 - ((x - 18) / 26) * 15;
        if (next() < 0.42) {
          const deep = 4 + next() * 9;
          block(base, face, {
            s0: s,
            s1: s + deep,
            side,
            x0: x,
            x1: x + 5 + next() * 6,
            low: y - 6,
            high: y + 2.5 + next() * 9,
            tint: light(-ringAt(r).rx * side, 0.6, -ringAt(r).rz * side),
            scale: 18,
            lid: true,
          });
        } else if (next() < 0.5)
          put(s, side * (15 + next() * 4), lip - 0.7, next() < 0.55 ? 3 : 5, 6 + next() * 4);
      }
  }
  // Worlds hanging outside the windows.
  for (let k = 0; k < 7; k++) {
    const s = ((k + 0.4) / 7) * track.length;
    const p = at(s, (k % 2 ? -1 : 1) * (210 + next() * 160), 30 + next() * 70);
    props.push({ ...p, s, cell: 4, size: 110 + next() * 80, flip: next() < 0.5, shade: 1 });
  }
  props.sort((a, b) => a.s - b.s);
  return {
    strips: [
      { ...ringed(base, floor, 6, [2], (r) => !outside(r)), skin: 'ground' },
      { ...ringed(base, shell, COLS, [], (r, c) => !outside(r) && !glass(r, c)), skin: 'rock' },
      { ...ringed(base, plates, 8, [3], outside), skin: 'inner' },
    ],
    solids: [ribs.pack('inner'), walls.pack('rock'), face.pack('inner')],
    ground: null,
    props,
  };
}
