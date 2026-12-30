// Which of a game's own things stands in each spot beside the track, and how
// many of those spots stay empty. A builder says where something of a kind may
// stand; a game with a sheet of many (`Racing2Thing`) has several for each kind.
// A lap goes through quarters, each with its own few of what there is a crowd
// of, and a thing worth looking at is followed by a rest and then by another
// one, so that the same one comes again only much later.
import type { Racing2Place } from '@sparkade/shared';
import type { Base, Prop } from './parts';

interface Pace {
  /** Spots that keep the builder's rhythm, as street lamps do. */
  steps: readonly number[];
  /** Spots there is a crowd in, and the room between two of them on one side. */
  crowd: readonly number[];
  apart: number;
  /** Room after one of the others. */
  rest: number;
}
const PACE: Record<Racing2Place, Pace> = {
  land: { steps: [], crowd: [0, 1], apart: 5, rest: 46 },
  city: { steps: [0], crowd: [1], apart: 26, rest: 44 },
  ship: { steps: [], crowd: [0], apart: 24, rest: 40 },
  clouds: { steps: [], crowd: [0, 1], apart: 32, rest: 58 },
  space: { steps: [], crowd: [0, 1], apart: 11, rest: 58 },
};
/** The wide thing hangs far off, where a rest between two means nothing. */
const FAR = 4;
/** How long a quarter of the lap is, about. */
const QUARTER = 480;
/** What stands further from the track than this has rests of its own. */
const NEAR = 34;

export function varied(props: readonly Prop[], { setting, course, next }: Base): Prop[] {
  const of = new Map<number, number[]>();
  setting.things?.forEach(({ spot }, n) => {
    if (typeof spot === 'number') of.set(spot, [...(of.get(spot) ?? []), n]);
  });
  if (!of.size) return [...props];
  const { track } = course;
  const { steps, crowd, apart, rest } = PACE[setting.id];
  const quarters = Math.max(2, Math.round(track.length / QUARTER));
  /** Until where nothing else comes, on each side, near and far. */
  const until = new Map<string, number>();
  const seen = new Map<number, number>();
  const out: Prop[] = [];
  [...props]
    .sort((a, b) => a.s - b.s)
    .forEach((prop, order) => {
      const kinds = of.get(prop.cell);
      if (prop.thing !== undefined || !kinds) {
        out.push(prop);
        return;
      }
      const quarter = Math.floor((prop.s / track.length) * quarters);
      if (steps.includes(prop.cell)) {
        out.push({ ...prop, thing: kinds[quarter % kinds.length]! });
        return;
      }
      const many = crowd.includes(prop.cell);
      if (prop.cell !== FAR) {
        const p = track.pointAt(prop.s);
        const t = track.tangentAt(prop.s);
        const x = (prop.x - p.x) * -t.y + (prop.z - p.y) * t.x;
        const lane = `${Math.sign(x)}${Math.abs(x) > NEAR}`;
        if (prop.s < (until.get(lane) ?? 0)) return;
        until.set(lane, prop.s + (many ? apart : rest) * (0.7 + next() * 0.6));
      }
      // A quarter has two of a crowd's kinds, and shares one with the next.
      const own = many ? [0, 1].map((k) => kinds[(quarter + k) % kinds.length]!) : kinds;
      // The one not seen for longest.
      const thing = own.reduce((a, b) => ((seen.get(b) ?? -1) < (seen.get(a) ?? -1) ? b : a));
      seen.set(thing, order);
      out.push({ ...prop, thing });
    });
  return out;
}
