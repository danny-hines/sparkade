// A ribbon of track with nothing under it: sky all round and below, glowing
// edges that bump a racer back, rings to fly through, and things drifting past
// at every height. On water it is a river running through the air in a trough.
import { buildDrift } from './drift';
import { Faces, Writer, type Place } from './mesh';
import { buildGrid, buildTunnels, ringed, type Base, type Parts, type Prop } from './parts';

const GATE = 12;
const GATE_TINTS = [
  [0.5, 1.7, 2],
  [2, 1.5, 0.45],
  [2, 0.65, 1.5],
] as const;

export function buildFloating(base: Base): Parts {
  const { course, setting, deck, shore, lip, wet, rings, step, at, rough, next, light, least } =
    base;
  const { track } = course;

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
  const SIDES = 14;
  const radius = deck + 4;
  let count = 0;
  for (let r = 0; r < rings; r += GATE) {
    if (!course.inside('gates', r * step)) continue;
    const tint = GATE_TINTS[count++ % GATE_TINTS.length]!;
    const spot = (k: number, wide: number, along: number): Place => {
      const a = (k / SIDES) * Math.PI * 2;
      return at(r * step + along, Math.sin(a) * radius * wide, 3 - Math.cos(a) * radius * wide);
    };
    for (let k = 0; k < SIDES; k++) {
      const dim = (by: number) => [tint[0] * by, tint[1] * by, tint[2] * by] as const;
      const shine = k % 2 ? 1 : 0.62;
      gates.add(
        r,
        [
          [spot(k, 1, -0.7), 0.1, 0.03],
          [spot(k + 1, 1, -0.7), 0.4, 0.03],
          [spot(k + 1, 0.88, -0.7), 0.4, 0.08],
          [spot(k, 0.88, -0.7), 0.1, 0.08],
        ],
        dim(shine),
      );
      gates.add(
        r,
        [
          [spot(k, 0.88, -0.7), 0.1, 0.03],
          [spot(k + 1, 0.88, -0.7), 0.4, 0.03],
          [spot(k + 1, 0.88, 0.7), 0.4, 0.08],
          [spot(k, 0.88, 0.7), 0.1, 0.08],
        ],
        dim(0.45),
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

  const ground = setting.depth
    ? buildGrid(base, {
        drop: setting.depth,
        skirt: 0,
        over: 0,
        height: (x, z) =>
          (rough(x / 70, z / 70) - 0.5) * 34 + (rough(x / 30 + 50, z / 30) - 0.5) * 16,
      }).ground
    : null;

  // --- drifting things, thickest close by where they show how fast it all goes
  const props: Prop[] = setting.roomy ? buildDrift(base) : [];
  for (let s = 6; s < track.length && !setting.roomy; s += 7) {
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
  for (let k = 0; k < 15 && !setting.roomy; k++) {
    const s = (k / 15) * track.length;
    const p = at(s, (next() < 0.5 ? -1 : 1) * (80 + next() * 170), -22 + next() * 80);
    if (least(p) < 60) continue;
    props.push({ ...p, s, cell: 4, size: 50 + next() * 60, flip: next() < 0.5, shade: 1.02 });
  }
  props.sort((a, b) => a.s - b.s);
  return {
    strips: [...tunnels.strips, { ...ringed(base, ribbon, cols), skin: 'rock', whole: true }],
    solids: [gates.pack('rock'), ...tunnels.solids],
    ground,
    props,
  };
}
