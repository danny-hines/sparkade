// Open land: hills either side, canyons, tunnels through ridges, bridges.
import { mix, Writer } from './mesh';
import { buildGrid, buildTunnels, ringed, type Base, type Parts, type Prop } from './parts';

/** How far out a river runs before its bank rises. */
export const RIVER = 15;

export function buildOpen(base: Base): Parts {
  const { course, deck: DECK, wet, rings, step, ringAt, at, frame, rough, next, light } = base;
  const { track } = course;
  // Rock stands back from a wider track, and from a river's banks.
  const back = wet ? RIVER - 8 : Math.max(0, DECK - 4.4);
  // --- verge: from the kerb out to where the grid of the land takes over
  const lanes = wet
    ? [-32, -21, -RIVER + 1.5, RIVER - 1.5, 21, 32]
    : [-19, Math.min(-11, -DECK - 3), -DECK, DECK, Math.max(11, DECK + 3), 19];
  const verge = new Writer((rings + 1) * lanes.length);
  for (let r = 0; r <= rings; r++) {
    const s = r * step;
    const over = course.inside('bridge', s);
    const f = ringAt(r);
    lanes.forEach((x, c) => {
      const edge = c === 2 || c === 3;
      const outer = c === 0 || c === 5;
      const bump = edge ? 0 : (rough(f.x / 9 + x, f.z / 9) - 0.35) * (outer ? 1.2 : 0.7);
      // Over a bridge the verge folds down into the side of the deck.
      const wide = edge ? x : mix(x, Math.sign(x) * (DECK + (outer ? 0.1 : 0.35)), over);
      const lift = edge ? 0 : mix(outer ? -3.4 + bump : -0.35 + bump, outer ? -4.6 : 0.3, over);
      // A river lies in its banks, which sink away where rock walls take over.
      const rock = Math.max(course.inside('canyon', s), course.inside('tunnel', s));
      const p = at(
        s,
        wide,
        wet
          ? edge
            ? -1.1
            : mix(outer ? -3.4 + bump : 1.5 + bump * 1.6, outer ? -3.4 : -1, rock)
          : lift,
      );
      const [lr, lg, lb] = light(0, 1, 0);
      const k = (edge ? 0.72 : 0.95 + bump * 0.35) * mix(1, 0.6, over);
      verge.put(
        p.x,
        p.y,
        p.z,
        x / 15,
        (s / track.length) * Math.round(track.length / 15),
        lr * k,
        lg * k,
        lb * k,
      );
    });
  }

  // --- canyon walls: three steps of rock each side
  const wallOut = [7.6, 9.2, 12, 20];
  const walls = new Writer((rings + 1) * 8);
  const tall = Array.from({ length: rings + 1 }, (_, r) => course.inside('canyon', r * step));
  for (let r = 0; r <= rings; r++) {
    const s = r * step;
    const up = tall[r]!;
    const f = ringAt(r);
    for (const side of [-1, 1])
      for (let c = 0; c < 4; c++) {
        const wob = rough(f.x / 13 + side * 40 + c * 3, f.z / 13);
        const height = [-1.2, 8 + wob * 5, 16 + wob * 10, 14 + wob * 12][c]!;
        const out = back + wallOut[c]! + (c === 0 ? 0 : (wob - 0.5) * 3.4);
        const p = at(s, side * mix(out + 14, out, up), up > 0 ? mix(-4, height, up) : -8);
        const [lr, lg, lb] = light(-f.rx * side * 0.85, 0.5, -f.rz * side * 0.85);
        const k = [0.5, 0.95, 1.3, 1.2][c]! * (0.85 + wob * 0.3);
        walls.put(p.x, p.y, p.z, s / 26, 1 - c * 0.42, lr * k, lg * k, lb * k);
      }
  }

  const { ground, heightAt } = buildGrid(base, {
    drop: 4.2,
    skirt: 5,
    over: 46,
    height: (x, z) => (rough(x / 95, z / 95) - 0.42) * 62 + (rough(x / 34 + 50, z / 34) - 0.5) * 20,
  });
  // --- things standing beside the road, thicker near it
  const props: Prop[] = [];
  for (let s = 20; s < track.length; s += 5.5) {
    if (
      course.inside('canyon', s) > 0.05 ||
      course.inside('tunnel', s) ||
      course.inside('bridge', s) > 0.05
    )
      continue;
    for (const side of [-1, 1]) {
      if (next() < 0.36) continue;
      const far = next();
      const x =
        side * (far < 0.55 ? 8 + next() * 7 : 18 + next() * 55) +
        side * (wet ? 11.5 : Math.max(0, DECK - 5));
      const p = at(s, x, 0);
      const least = base.least(p);
      if (least < (wet ? 18.5 : 7.5) || (Math.abs(x) > 18 && least < 17)) continue;
      const close = far < 0.55;
      const size = close ? 2.6 + next() * 3.4 : 9 + next() * 15;
      const y = close
        ? p.y + (wet ? 0.5 - Math.max(0, Math.abs(x) - 21) * 0.4 : -0.8 - (Math.abs(x) - 8) * 0.12)
        : heightAt(p.x, p.z) - 0.8;
      props.push({
        s,
        x: p.x,
        y,
        z: p.z,
        cell: Math.floor(next() * 4),
        size,
        flip: next() < 0.5,
        shade: 0.85 + next() * 0.35,
      });
    }
  }
  // Islands of rock hanging in the sky, seen from all round the lap.
  for (let k = 0; k < 14; k++) {
    const f = frame((k / 14) * track.length);
    const side = next() < 0.5 ? -1 : 1;
    const out = 55 + next() * 110;
    props.push({
      s: (k / 14) * track.length,
      x: f.x + f.rx * side * out,
      y: f.y + 34 + next() * 34,
      z: f.z + f.rz * side * out,
      cell: 4,
      size: 34 + next() * 46,
      flip: next() < 0.5,
      shade: 1.05,
    });
  }
  props.sort((a, b) => a.s - b.s);

  const radius = 7.7 + back * 0.85;
  const high = 8 + back * 0.3;
  const MOUND = [
    [-34, -6],
    [-23, 8],
    [-13, 16],
    [0, 19],
    [13, 16],
    [23, 8],
    [34, -6],
  ] as const;
  const tunnels = buildTunnels(base, {
    skin: 'inner',
    arch: (t, wob) => [
      -Math.cos(Math.PI * t) * (radius + wob * 1.1),
      -0.6 + Math.sin(Math.PI * t) * (high + wob * 1.1),
    ],
    mound: MOUND.map(([x, y]) => (wob) => [x * (1 + wob * 0.07), y + wob * 7]),
    rim: [2, 1.4, 0.7],
  });
  return {
    strips: [
      { ...ringed(base, walls, 8, [3], (r) => tall[r]! > 0 || tall[r + 1]! > 0), skin: 'rock' },
      ...tunnels.strips,
      { ...ringed(base, verge, lanes.length, [2]), skin: 'ground' },
    ],
    solids: tunnels.solids,
    ground,
    props,
  };
}
