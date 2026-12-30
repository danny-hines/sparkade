// The one lap the test track is driven on. The toy track and the game's own
// world are both laid along it, so that one can turn into the other under a
// racer that never stops. Everything here is plain numbers: a worker lays the
// game's land while the player drives (packages/web/src/test-track/land.ts).
import type {
  Racing2City,
  Racing2Liquid,
  Racing2Place,
  Racing2Ride,
  Racing2Sky,
} from '@sparkade/shared';
import {
  COURSE_STYLES,
  courseFor,
  makeCourse,
  type Course,
  type CourseStyle,
} from '../racing2/course';
import { buildLand, type LaidLand, type Lay } from '../racing2/land';
import { SETTINGS, type Setting } from '../racing2/settings';
import { WAYS } from '../racing2/ways';

const STYLE: CourseStyle = {
  length: 1700,
  bend: [0.008, 0.017],
  grade: 0.022,
  pieces: [],
  plan: 'ring',
};
/** The start of the try that course 21 came out of. Finding it takes a Pi 3
 * half a minute; from here it is the first try. */
const FOUND = 3752278950;

export const roomCourse = (): Course => ({ ...makeCourse(FOUND, STYLE), seed: 21 });

/** The settings of the game's place as it is laid here: level across, as the toy
 * track is, or the two would not meet. */
export const roomSetting = ({ place, light, city, liquid }: Omit<LandAsk, 'what'>): Setting => ({
  ...SETTINGS[place],
  ...light,
  water: SETTINGS.land.water,
  bank: [0, 0],
  ...(city ? { city } : {}),
  ...(liquid ? { liquid } : {}),
});

/** What a worker is asked to lay: the track alone, which needs nothing but the
 * kind of game, or what stands around it, which is lit by the painted sky. */
export interface LandAsk {
  what: 'track' | 'around';
  ride: Racing2Ride;
  place: Racing2Place;
  light?: Racing2Sky['light'];
  bodies?: Racing2Sky['bodies'];
  /** Its own city, and what flows there, as in `Racing2ArtManifest`. */
  city?: Racing2City;
  liquid?: Racing2Liquid;
}
const NOTHING = { strips: [], solids: [], ground: null, props: [] };

export function roomLay(ask: Omit<LandAsk, 'what'>): Lay {
  const { ride, bodies } = ask;
  const way = ride === 'hover' ? null : WAYS[ride];
  return {
    half: way?.half ?? 4,
    surface: way?.surface ?? 'road',
    setting: roomSetting(ask),
    ...(bodies ? { sky: bodies } : {}),
  };
}

export function layRoomLand(ask: LandAsk): LaidLand {
  const lay = roomLay(ask);
  const { road, strips, solids, ground, props } = buildLand(roomCourse(), {
    ...lay,
    ...(ask.what === 'track' ? { build: () => NOTHING } : {}),
  });
  return { road, strips, solids, ground, props };
}

/** The buffers of a laid land, which can be handed over instead of copied. */
export const buffersOf = ({ road, strips, solids, ground }: LaidLand): ArrayBuffer[] => [
  ...new Set(
    [road, ...strips, ...solids, ...(ground ? [ground] : [])].flatMap(({ data, index }) => [
      data,
      index.buffer as ArrayBuffer,
    ]),
  ),
];

/** One of the game's three races, drawn from above: its points in a square from
 * -1 to 1. */
export interface MapAsk {
  what: 'map';
  ride: Racing2Ride;
  place: Racing2Place;
  level: 0 | 1 | 2;
  seed: number;
}
export type RaceMap = readonly (readonly [x: number, y: number])[];
export function raceMap({ ride, place, level, seed }: Omit<MapAsk, 'what'>): RaceMap {
  const way = ride === 'hover' ? null : WAYS[ride];
  const style = Object.values(COURSE_STYLES)[level]!;
  const { track } = makeCourse(
    seed,
    way || place !== 'land' ? courseFor(way, style, SETTINGS[place]) : style,
  );
  return squared(track.outline(110));
}

/** Points moved and scaled to fill a square from -1 to 1. */
export function squared(points: ReadonlyArray<{ x: number; y: number }>): RaceMap {
  const xs = points.map(({ x }) => x);
  const ys = points.map(({ y }) => y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const k = 2 / Math.max(x1 - x0, y1 - y0);
  return points.map(({ x, y }) => [(x - (x0 + x1) / 2) * k, (y - (y0 + y1) / 2) * k] as const);
}
