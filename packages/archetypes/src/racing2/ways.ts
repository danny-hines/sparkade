// The ways of moving a V2 race can have. A game picks one, and every racer in
// it moves that way, so a race is fair however different they look. What the
// player dreams up is only a picture on top: a bathtub sits flat like a kart, a
// dinosaur moves its body like a runner.
//
// Speeds are in track units a second, on a road some 8 of them wide.
import type { Racing2Ride } from '@sparkade/shared';

/** Every ride but the hover racers, which keep V1's rules. */
export type WayId = Exclude<Racing2Ride, 'hover'>;
export type Surface = 'road' | 'water' | 'trail';

export interface Way {
  id: WayId;
  surface: Surface;
  /** Half the width of the track, edges not counted. */
  half: number;
  /** Lap length and tightness against a kart's course. */
  course: number;
  top: number;
  /** Fastest while a burst (or a sprint) lasts. */
  burst: number;
  accel: number;
  brake: number;
  /** Share of speed lost a second with nothing pressed. */
  coast: number;
  /** Fastest possible well off the track, as a share of `top`. */
  rough: number;
  /** Fastest it can move across the track, and how hard a bend throws it out. */
  side: number;
  push: number;
  /** How quickly it answers: the rate its movement across follows the stick. */
  answer: number;
  /** The same two while Q or W is held (slide, knee down, dig in). */
  hard: { side: number; push: number; drag: number };
  /** Space one racer takes up, along and across. */
  body: readonly [long: number, wide: number];
  /** What the speed reads as, per unit. */
  kmh: number;
  camera: {
    back: number;
    up: number;
    ahead: number;
    aim: number;
    focal: number;
    /** Focal length during a burst: less is wider, which feels faster. */
    rush: number;
    /** How far the whole view tips with the racer. */
    tip: number;
  };
}

export const WAYS: Record<WayId, Way> = {
  // Sits flat. Grips, then slides on purpose: a slide held through a bend
  // carries speed round it and pays out a push when let go.
  kart: {
    id: 'kart',
    surface: 'road',
    half: 5,
    course: 1,
    top: 70,
    burst: 102,
    accel: 34,
    brake: 62,
    coast: 0.35,
    rough: 0.5,
    side: 8.4,
    push: 0.8,
    answer: 11,
    hard: { side: 10.5, push: 0.36, drag: 0.05 },
    body: [3, 2.35],
    kmh: 1.55,
    camera: { back: 7.6, up: 3.25, ahead: 13, aim: 1.1, focal: 372, rush: 290, tip: 0.35 },
  },
  // Leans. Fastest of all in a straight line, but it has to be tipped into a
  // bend before it turns, and braked for the tight ones.
  moto: {
    id: 'moto',
    surface: 'road',
    half: 4.2,
    course: 1.12,
    top: 92,
    burst: 132,
    accel: 46,
    brake: 88,
    coast: 0.22,
    rough: 0.3,
    side: 11,
    push: 0.92,
    answer: 3.3,
    hard: { side: 14.3, push: 0.92, drag: 0.12 },
    body: [3.4, 1.35],
    kmh: 3.05,
    camera: { back: 7.2, up: 2.75, ahead: 15, aim: 1.2, focal: 372, rush: 262, tip: 2.6 },
  },
  // Leans, on water. Only turns while the throttle is open, swings wide, and
  // leaves the water off the top of a swell.
  jetski: {
    id: 'jetski',
    surface: 'water',
    half: 6.4,
    course: 1,
    top: 72,
    burst: 106,
    accel: 38,
    brake: 40,
    coast: 0.95,
    rough: 0.55,
    side: 11.5,
    push: 1.25,
    answer: 2.5,
    hard: { side: 17, push: 0.85, drag: 0.12 },
    body: [3.6, 1.8],
    kmh: 1.5,
    camera: { back: 8.6, up: 3.5, ahead: 14, aim: 1.1, focal: 380, rush: 300, tip: 1.2 },
  },
  // Moves its body. Starts, stops and sidesteps at once, jumps what lies across
  // the path, and sprints only as long as its breath lasts.
  runner: {
    id: 'runner',
    surface: 'trail',
    half: 3.6,
    course: 0.62,
    top: 47,
    burst: 63,
    accel: 85,
    brake: 120,
    coast: 2.2,
    rough: 0.72,
    side: 10,
    push: 0.3,
    answer: 15,
    hard: { side: 10, push: 0.3, drag: 0 },
    body: [1.5, 1.05],
    kmh: 0.78,
    camera: { back: 5.1, up: 2.55, ahead: 11, aim: 1.35, focal: 345, rush: 285, tip: 0.5 },
  },
};
export const WAY_IDS = Object.keys(WAYS) as WayId[];
