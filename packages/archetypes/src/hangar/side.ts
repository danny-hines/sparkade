// The hangar of a ship that is flown from the side: it lies across the pad with
// its nose to the right, in front of the masts, and floats once it is whole.
// The arms ride above it and weld down onto it; they put the real ship in the
// frame's place from its two ends, and meet in the middle.
import type { ArmReach, Point } from './arms';
import { ARM, DOORS, MASTS, SIDE_BAY, SIDE_RIDE } from './layout';
import type { HangarHull } from './state';

/** The furthest place a torch gets to, with the arm not quite straight. */
const REACH = ARM.upper + ARM.fore + ARM.torch - 4;
/** Closer than this the arm cannot fold. */
const CLOSEST = 24;

/** The lowest a carriage may ride over a ship whose highest point is `top`. */
const lowest = (top: number) => Math.max(SIDE_RIDE.top + 8, top - SIDE_RIDE.clear);
/** Above its place on the ship, so that the arm hangs down to it. */
const rideOver = (y: number, top: number, over: number) =>
  Math.max(SIDE_RIDE.top, Math.min(lowest(top), y - over));

/** The arms' places on a ship whose highest point is `top`. */
export function sideReach(top: number): ArmReach {
  return {
    reaches(away, { y }) {
      const far = Math.hypot(away, y - lowest(top));
      return away > -6 && far > CLOSEST && far < REACH;
    },
    ride(spot, random) {
      const over = 34 + random() * 26;
      const ride = rideOver(spot.y, top, over);
      const away = Math.min(...MASTS.map(({ x }) => Math.abs(spot.x - x)));
      // As high as it likes, as long as it still gets there.
      return Math.hypot(away, spot.y - ride) < REACH ? ride : lowest(top);
    },
    idle: (side, random) => ({
      x: SIDE_BAY.x - side * (20 + random() * 30),
      y: Math.min(top + 6, SIDE_BAY.foot - 20),
    }),
  };
}

/** Where the arm on one side welds the seam that is `out` from the middle: on
 * the upper edge of the higher of the two hulls. */
export function sideSeam(
  hulls: readonly HangarHull[],
  side: number,
  out: number,
  top: number,
): Point & { ride: number } {
  const x = SIDE_BAY.x - side * out;
  const y = Math.min(...hulls.map((hull) => topAt(hull, x))) + 3;
  return { x, y, ride: rideOver(y, top, 40) };
}

/** How high a hull is at one place along it. */
export function topAt({ spots }: HangarHull, x: number): number {
  let top: number = SIDE_BAY.foot - 8;
  for (const spot of spots) if (Math.abs(spot.x - x) < 5) top = Math.min(top, spot.y);
  return top;
}

/** When the ship is through the doors and off to the right. */
export const SIDE_FLIGHT = { back: 1.1, out: 1.68, gone: 2.25 } as const;

const ease = (value: number): number => {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
};

/** The way out: it rises, drifts back through the open doors (it is seen from
 * the side all the way, and only gets smaller), and shoots off to the right.
 * `outside`: it is behind the wall, seen only through the doorway. `thrust`:
 * how long its flame is, from idling (it coasts through the doors) to all of
 * it. */
export function sideFlight(
  launchT: number,
  hullHeight: number,
): Point & { scale: number; outside: boolean; thrust: number } {
  const { back, out, gone } = SIDE_FLIGHT;
  const rise = ease(launchT / back);
  const far = ease((launchT - back) / (out - back));
  const dash = Math.max(0, Math.min(1, (launchT - out) / (gone - out)));
  const stand = SIDE_BAY.foot - SIDE_BAY.hover - hullHeight / 2;
  const door = { x: DOORS.x + DOORS.w / 2, y: DOORS.y + 96 };
  const y = stand - rise * 12;
  return {
    // Back a little before it goes, like something let off a string.
    x: SIDE_BAY.x + (door.x - SIDE_BAY.x) * far - 9 * far * (1 - dash) + dash * dash * 190,
    y: y + (door.y - y) * far - dash * 10,
    scale: 1 - 0.48 * far - 0.06 * dash,
    outside: launchT >= out,
    thrust: 0.24 * ease(launchT / 0.5) * (1 - 0.9 * far) + ease(dash * 3.5),
  };
}
