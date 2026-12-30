// A ribbon of track with nothing under it: sky all round and below, glowing
// edges that bump a racer back, rings to fly through, and things drifting past
// at every height. On water it is a river running through the air in a trough.
import { buildDrift } from './drift';
import { Faces, Writer, mix, type Place } from './mesh';
import { litOf } from './city';
import { buildGrid, buildTunnels, ringed, type Base, type Parts, type Prop } from './parts';
import { buildTowers } from './towers';

const GATE = 12;
/** Where the painted trackside has its row of lamps, and its panels under it. */
const LAMPS = [0.12, 0.41] as const;
const PANELS = [0.46, 0.96] as const;
const GATE_TINTS = [
  [0.5, 1.7, 2],
  [2, 1.5, 0.45],
  [2, 0.65, 1.5],
] as const;

export function buildFloating(base: Base): Parts {
  const { course, setting, deck, shore, lip, wet, rings, step, at, rough, next, light, least } =
    base;
  const { track } = course;
  const { city } = setting;

  // --- the ribbon's edges, sides and underside
  const foot = wet ? -2 : 0;
  const left = [
    [-shore, foot],
    [-shore, lip],
    [-shore - 0.55, lip],
    [-shore - 0.55, -1.1],
    [-shore * 0.45, -2.8],
  ] as const;
  const outline = [...left, ...left.map(([x, y]) => [-x, y] as const).reverse()];
  const cols = outline.length;
  const ribbon = new Writer((rings + 1) * cols);
  const repeats = Math.round(track.length / 16);
  for (let r = 0; r <= rings; r++) {
    const s = r * step;
    outline.forEach(([x, y], c) => {
      const k = Math.min(c, cols - 1 - c);
      const p = at(s, x, y);
      const [lr, lg, lb] = light(0, [1, 1, 1, 0.2, -1][k]!, 0);
      // The rail is its own light; the rest only catches the sky's.
      const lit = k < 3 ? 1.12 : 1;
      ribbon.put(
        p.x,
        p.y,
        p.z,
        (r / rings) * repeats,
        [0.01, 0.05, 0.11, 0.42, 0.95][k]!,
        k < 3 ? lit : lr,
        k < 3 ? lit : lg,
        k < 3 ? lit : lb,
      );
    });
  }

  // --- rings to pass through
  const gates = new Faces(rings);
  const glow = new Faces(rings);
  const SIDES = 24;
  const radius = deck + 4;
  /** The picture goes round this many times. */
  const turns = 8;
  let count = 0;
  for (let r = 0; r < rings; r += GATE) {
    if (!course.inside('gates', r * step)) continue;
    // They wear the side of the track, lamps and all, each in a light of its own.
    // A city's are lit in its colours: one, and then the other.
    const light = city
      ? litOf(count++ % 2 ? city.roof : city.lights)
      : GATE_TINTS[count++ % GATE_TINTS.length]!;
    const tint = light.map((v) => mix(1.3, v, 0.35)) as unknown as readonly [
      number,
      number,
      number,
    ];
    const spot = (k: number, wide: number, along: number): Place => {
      const a = (k / SIDES) * Math.PI * 2;
      return at(r * step + along, Math.sin(a) * radius * wide, 3 - Math.cos(a) * radius * wide);
    };
    for (let k = 0; k < SIDES; k++) {
      const dim = (by: number) => [tint[0] * by, tint[1] * by, tint[2] * by] as const;
      const [u, v] = [(k / SIDES) * turns, ((k + 1) / SIDES) * turns];
      gates.add(
        r,
        [
          [spot(k, 1, -0.8), u, LAMPS[0]],
          [spot(k + 1, 1, -0.8), v, LAMPS[0]],
          [spot(k + 1, 0.86, -0.8), v, LAMPS[1]],
          [spot(k, 0.86, -0.8), u, LAMPS[1]],
        ],
        dim(1),
      );
      gates.add(
        r,
        [
          [spot(k, 0.86, -0.8), u, PANELS[0]],
          [spot(k + 1, 0.86, -0.8), v, PANELS[0]],
          [spot(k + 1, 0.86, 0.8), v, PANELS[1]],
          [spot(k, 0.86, 0.8), u, PANELS[1]],
        ],
        dim(0.7),
      );
      // Two hoops of light, where the game has a picture that is only light.
      for (const wide of city ? [1.015, 0.87] : [])
        glow.add(
          r,
          [
            [spot(k, wide, -0.86), 0, 0],
            [spot(k + 1, wide, -0.86), 0, 0],
            [spot(k + 1, wide - 0.022, -0.86), 0, 0],
            [spot(k, wide - 0.022, -0.86), 0, 0],
          ],
          light,
        );
    }
  }

  // --- straight through a cloud, or a rock: a hole closed all round
  const round = (t: number) => Math.PI * (t * 1.64 - 0.32);
  const tunnels = buildTunnels(base, {
    skin: 'inner',
    arch: (t, wob) => [
      -Math.cos(round(t)) * (deck + 4.6 + wob * 3),
      1.6 + Math.sin(round(t)) * (9.4 + wob * 3),
    ],
    mound: Array.from({ length: 9 }, (_, c) => (wob: number) => {
      const a = round(c / 8);
      return [-Math.cos(a) * (deck + 20 + wob * 15), 1.6 + Math.sin(a) * (23 + wob * 15)] as const;
    }),
    rim: setting.id === 'space' ? [1.1, 0.7, 2] : [1.7, 1.55, 1.75],
  });

  const towers = city && buildTowers(base, city);
  const ground = towers
    ? towers.ground
    : setting.depth
      ? buildGrid(base, {
          drop: setting.depth,
          skirt: 0,
          over: 0,
          height: (x, z) =>
            (rough(x / 70, z / 70) - 0.5) * 34 + (rough(x / 30 + 50, z / 30) - 0.5) * 16,
        }).ground
      : null;

  // --- drifting things, thickest close by where they show how fast it all goes
  const props: Prop[] = towers ? towers.props : setting.roomy ? buildDrift(base) : [];
  const thick = !setting.roomy && !towers;
  for (let s = 6; s < track.length && thick; s += 7) {
    if (course.inside('tunnel', s)) continue;
    for (const side of [-1, 1]) {
      const pick = next();
      if (pick < 0.3) continue;
      const cell = pick < 0.55 ? 0 : pick < 0.78 ? 1 : pick < 0.86 ? 2 : pick < 0.93 ? 3 : 5;
      const small = cell < 2;
      const size = small ? 6 + next() * 13 : cell === 2 ? 9 + next() * 6 : 14 + next() * 12;
      const x = side * (deck + 4 + size * 0.6 + next() ** 1.6 * (small ? 45 : 60));
      const p = at(s, x, (small ? -15 : -9) + next() * (small ? 21 : 24));
      if (least(p) < deck + 2.5 + size * 0.5) continue;
      props.push({ ...p, s, cell, size, flip: next() < 0.5, shade: 0.94 + next() * 0.16 });
    }
  }
  for (let k = 0; k < 15 && thick; k++) {
    const s = (k / 15) * track.length;
    const p = at(s, (next() < 0.5 ? -1 : 1) * (80 + next() * 170), -22 + next() * 80);
    if (least(p) < 60) continue;
    props.push({ ...p, s, cell: 4, size: 50 + next() * 60, flip: next() < 0.5, shade: 1.02 });
  }
  props.sort((a, b) => a.s - b.s);
  return {
    strips: [...tunnels.strips, { ...ringed(base, ribbon, cols), skin: 'rock', whole: true }],
    solids: [
      ...(towers?.solids ?? []),
      gates.pack('rock'),
      ...(city ? [glow.pack('light')] : []),
      ...tunnels.solids,
    ],
    ground,
    props,
  };
}
