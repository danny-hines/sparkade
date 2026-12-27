// What hangs beside a track in empty space. Thrown in by chance, planets and
// stations piled up in front of each other and the same one stood five times in
// one view. So there are few, and each is tried against what a racer really sees
// all round the lap: it stays out where it would cover another large thing, or
// be in view together with its own double. Rocks come in belts, with nothing but
// stars between them.
import { mix, type Place } from './mesh';
import type { Base, Prop } from './parts';

/** Something large painted in the far view: its place round the compass, how
 * high it is and half its width, all as angles. */
export interface SkyBody {
  turn: number;
  up: number;
  half: number;
}
/** Where something is in a view and half its width there, over its distance;
 * null in the views it is out of. */
type Sight = ReadonlyArray<{ x: number; y: number; r: number } | null>;

/** Half as wide as a view gets, and how far off things are still drawn. */
const WIDE = 0.72;
const FAR = { large: 620, small: 400 };
/** Large enough to be drawn as far off as the wide picture is. */
export const LARGE = 40;
/** Smaller than this in a view, something is only a speck. */
const SPECK = 0.02;

const PLANET = 'planet';
const LANDMARKS = [
  { cell: 4, kind: PLANET, count: 2, size: [64, 92], out: [120, 240], up: [4, 62] },
  { cell: 5, kind: PLANET, count: 1, size: [46, 64], out: [110, 210], up: [6, 54] },
  { cell: 3, kind: 'station', count: 2, size: [26, 38], out: [36, 78], up: [-6, 18] },
  { cell: 2, kind: 'satellite', count: 3, size: [8, 12], out: [10, 26], up: [-1, 9] },
] as const;

/** Every view a racer has round the lap, one each 24 units. */
export function viewsOf({ course, at, frame }: Pick<Base, 'course' | 'at' | 'frame'>) {
  const views = Array.from({ length: Math.ceil(course.track.length / 24) }, (_, k) => {
    const { fx, fz } = frame(k * 24);
    return { ...at(k * 24, 0, 4), fx, fz };
  });
  const see = (place: (eye: Place) => Place, size: number, far: number): Sight =>
    views.map((eye) => {
      const p = place(eye);
      const [dx, dz] = [p.x - eye.x, p.z - eye.z];
      const d = dx * eye.fx + dz * eye.fz;
      const x = (dz * eye.fx - dx * eye.fz) / d;
      const r = size / 2 / d;
      return d < 4 || d > far || Math.abs(x) - r > WIDE ? null : { x, y: (p.y - eye.y) / d, r };
    });
  return {
    of: (p: Place, size: number): Sight =>
      see(
        () => ({ x: p.x, y: p.y + size / 2, z: p.z }),
        size,
        size >= LARGE ? FAR.large : FAR.small,
      ),
    /** The far view goes round with the eye, and twice round the lap. */
    ofSky: ({ turn, up, half }: SkyBody, again: number): Sight =>
      see(
        ({ x, y, z }) => ({
          x: x + Math.sin(turn + again * Math.PI) * 1e4,
          y: y + Math.tan(up) * 1e4,
          z: z + Math.cos(turn + again * Math.PI) * 1e4,
        }),
        Math.tan(half) * 2e4,
        Infinity,
      ),
  };
}
/** Whether one is ever in front of the other, or nearer to it than `room`. */
export const meet = (a: Sight, b: Sight, room: number, least = SPECK): boolean =>
  a.some((p, i) => {
    const q = b[i];
    return (
      !!p &&
      !!q &&
      p.r > least &&
      q.r > least &&
      Math.hypot(p.x - q.x, p.y - q.y) < p.r + q.r + room
    );
  });
/** Whether both are ever in one view. */
export const together = (a: Sight, b: Sight): boolean =>
  a.some((p, i) => !!p && !!b[i] && p.r > SPECK && b[i]!.r > SPECK);

export function buildDrift(base: Base): Prop[] {
  const { course, deck, at, next, least, sky } = base;
  const { length } = course.track;
  const views = viewsOf(base);
  const above = sky.flatMap((body) => [0, 1].map((again) => views.ofSky(body, again)));
  const props: Prop[] = [];
  const marks: Array<{ kind: string; sight: Sight }> = [];
  const put = (p: Place, s: number, cell: number, size: number) =>
    props.push({ ...p, s, cell, size, flip: next() < 0.5, shade: 0.96 + next() * 0.12 });

  for (const { cell, kind, count, size: sizes, out, up } of LANDMARKS)
    for (let k = 0; k < count; k++)
      for (let tries = 0; tries < 70; tries++) {
        const s = ((k + next()) / count) * length;
        const size = mix(sizes[0], sizes[1], next());
        const p = at(
          s,
          (next() < 0.5 ? -1 : 1) * (deck + size / 2 + mix(out[0], out[1], next())),
          mix(up[0], up[1], next()),
        );
        if (course.inside('tunnel', s) || least(p) < deck + size * 0.5 + out[0] * 0.6) continue;
        const sight = views.of(p, size);
        if (
          marks.some(
            (m) => meet(sight, m.sight, 0.06) || (m.kind === kind && together(sight, m.sight)),
          )
        )
          continue;
        if (kind === PLANET && above.some((body) => meet(sight, body, 0.08))) continue;
        put(p, s, cell, size);
        marks.push({ kind, sight });
        break;
      }

  const stones: Sight[] = [];
  const stone = (
    s: number,
    side: number,
    away: number,
    lift: number,
    cell: number,
    size: number,
  ) => {
    const p = at(s, side * (deck + 3 + size / 2 + away), lift - size / 2);
    if (course.inside('tunnel', s) || least(p) < deck + 2.5 + size / 2) return;
    const sight = views.of(p, size);
    if (
      marks.some((m) => meet(sight, m.sight, 0)) ||
      stones.some((other) => meet(sight, other, 0, 0.035))
    )
      return;
    put(p, s, cell, size);
    stones.push(sight);
  };
  const belts = Math.round(length / 260);
  for (let b = 0; b < belts; b++) {
    const from = ((b + 0.2 + next() * 0.4) / belts) * length;
    const side = next() < 0.5 ? -1 : 1;
    // One great rock with crystals on it, and its splinters around it.
    stone(from + 40, side, 6 + next() * 16, -6 + next() * 16, 1, 13 + next() * 6);
    for (let k = 0; k < 9; k++)
      stone(
        from + next() * 80,
        side,
        next() * 34,
        -13 + next() * 26,
        k % 4 === 3 ? 1 : 0,
        2 + next() ** 2 * 6,
      );
  }
  // A lone pebble now and then, close by, to tell how fast it all goes.
  for (let s = 10; s < length; s += 26)
    if (next() < 0.45)
      stone(s, next() < 0.5 ? -1 : 1, next() * 5, -5 + next() * 7, 0, 1.2 + next() * 1.6);
  return props;
}
