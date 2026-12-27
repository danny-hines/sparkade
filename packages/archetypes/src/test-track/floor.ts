// The workshop's floor under the toy track, and the toys left lying on it.
import { SETTINGS, type Setting } from '../racing2/settings';
import { Writer } from '../racing2/mesh';
import { buildGrid, ringed, type Base, type Parts, type Prop } from '../racing2/parts';
import type { Lay } from '../racing2/land';
import { WAYS } from '../racing2/ways';

/** Night, and lamps along the walls. */
const SETTING: Setting = {
  ...SETTINGS.land,
  sun: [0.42, 0.36, 0.34],
  shade: [0.62, 0.6, 0.78],
  bank: [0, 0],
};
/** The floor goes on under the track up to here: the game's own may be narrower
 * than the toy one, and lies over it for a moment before the land comes. */
const UNDER = 3.4;
/** As good as solid, one step short of it: told apart by the drawing alone. */
const SUNK = 254.5 / 255;
/** How far apart two toys stand at least, in halves of their sizes. */
const APART = 1.5;

export const floorLay = (): Lay => ({
  half: WAYS.kart.half,
  surface: 'road',
  setting: SETTING,
  build: buildFloor,
});

function buildFloor(base: Base): Parts {
  const { course, deck, rings, step, at, next, light } = base;
  const { track } = course;
  // From the track down to where the grid of the floor takes over. What lies in
  // the way of water says so: it sinks as that comes (`SINKS` in ./scene.ts).
  const lanes = [
    [-19, -3.4, 1],
    [-11, -0.35, SUNK],
    [-deck, 0, SUNK],
    [-UNDER, -0.12, SUNK],
    [UNDER, -0.12, SUNK],
    [deck, 0, SUNK],
    [11, -0.35, SUNK],
    [19, -3.4, 1],
  ] as const;
  const verge = new Writer((rings + 1) * lanes.length);
  const [r, g, b] = light(0, 1, 0);
  for (let ring = 0; ring <= rings; ring++) {
    const s = ring * step;
    lanes.forEach(([x, lift, a]) => {
      const p = at(s, x, lift);
      const k = Math.abs(x) <= deck ? 0.72 : 0.95;
      const along = (s / track.length) * Math.round(track.length / 15);
      verge.put(p.x, p.y, p.z, x / 15, along, r * k, g * k, b * k, a);
    });
  }
  const { ground, heightAt } = buildGrid(base, {
    drop: 4.2,
    skirt: 5,
    over: 46,
    height: () => 0,
  });

  /** How far the floor has gone down this far from the middle of the track. */
  const down = (x: number) =>
    x < 11 ? (-0.35 * (x - deck)) / (11 - deck) : -0.35 - (3.05 * (x - 11)) / 8;
  const props: Prop[] = [];
  const put = (prop: Prop) => {
    const free = props.every(
      ({ x, z, size }) => Math.hypot(x - prop.x, z - prop.z) > ((size + prop.size) / 2) * APART,
    );
    if (free) props.push(prop);
  };
  for (let s = 20; s < track.length; s += 5.5)
    for (const side of [-1, 1]) {
      if (next() < 0.6) continue;
      const close = next() < 0.5;
      const x = side * (close ? 8.4 + next() * 7 : 20 + next() * 52);
      const p = at(s, x, 0);
      if (base.least(p) < (close ? 7.9 : 18)) continue;
      const size = close ? 2.4 + next() * 2.6 : 10 + next() * 13;
      const cell = Math.floor(next() * 5);
      put({
        s,
        x: p.x,
        // On a slope: it stands by its side towards the track.
        y: close ? p.y + down(Math.abs(x) - size * 0.25) - 0.1 : heightAt(p.x, p.z) - 0.6,
        z: p.z,
        cell: cell === 4 ? 5 : cell,
        size,
        flip: next() < 0.5,
        shade: 0.9 + next() * 0.25,
      });
    }
  return {
    strips: [{ ...ringed(base, verge, lanes.length, [3]), skin: 'ground' }],
    solids: [],
    ground,
    props,
  };
}
