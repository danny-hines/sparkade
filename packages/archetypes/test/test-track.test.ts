// The test track's rules, its floor, and the game's land laid along it.
import { describe, expect, it } from 'vitest';
import type { Racing2City, Racing2Place, Racing2Ride } from '@sparkade/shared';
import { buffersOf, layRoomLand, raceMap, roomCourse, roomLay } from '../src/test-track/course';
import { floorLay } from '../src/test-track/floor';
import { racerCut, lookCut } from '../src/test-track/looks';
import { testTrackSpec } from '../src/test-track/spec';
import {
  CHANGES,
  DOOR,
  NEWS_ROWS,
  NEWS_S,
  STOPS,
  TrackState,
  type TrackCue,
} from '../src/test-track/state';
import { kartAt } from '../src/test-track/status';
import { buildLand } from '../src/racing2/land';
import { hold, newBody, stepWay } from '../src/racing2/drive';
import { VERTEX_BYTES } from '../src/racing2/mesh';
import { WAYS, WAY_IDS } from '../src/racing2/ways';
import { SETTING_IDS } from '../src/racing2/settings';
import { createRaceFor } from '../src/racing/simulation';
import { RACE_CIRCUITS } from '../src/racing/track';

const DT = 1 / 60;
/** Runs it for so many seconds: when each thing happened. */
function run(state: TrackState, seconds: number): Partial<Record<TrackCue, number>> {
  const at: Partial<Record<TrackCue, number>> = {};
  for (let k = 0; k < seconds * 60; k++) for (const cue of state.step(DT)) at[cue] = state.t;
  return at;
}

describe('what happens on the test track', () => {
  it('turns into the game in one order, whatever was finished first', () => {
    const state = new TrackState();
    for (const change of ['racers', 'land', 'track'] as const) state.offer(change);
    state.open();
    const at = run(state, 30);
    const order = Object.entries(at)
      .sort(([, a], [, b]) => a - b)
      .map(([cue]) => cue);
    expect(order).toEqual(['track', 'land', 'racers', 'changed', 'joined', 'door', 'opens']);
    // The toys were seen first, and one change is over before the next.
    expect(at.track).toBeGreaterThanOrEqual(4);
    expect(at.land! - at.track!).toBeGreaterThan(2);
    expect(at.racers! - at.land!).toBeGreaterThan(3);
    expect(at.opens! - at.door!).toBeCloseTo(DOOR.waits, 1);
  });

  it('holds back what comes later until what comes before it is here', () => {
    const state = new TrackState();
    state.offer('racers');
    state.offer('land');
    expect(run(state, 20)).toEqual({});
    state.offer('track');
    expect(Object.keys(run(state, 1))).toEqual(['track']);
  });

  it('puts up no door before the game can be played', () => {
    const state = new TrackState();
    for (const change of CHANGES) state.offer(change);
    expect(run(state, 60).door).toBeUndefined();
    state.open();
    expect(run(state, 1).door).toBeDefined();
  });

  it('lets the player in when a part of it never came', () => {
    const state = new TrackState();
    state.offer('track');
    run(state, 10);
    state.open();
    const at = run(state, 12);
    expect(at.door).toBeDefined();
    // And what comes once the door is there stays away.
    state.offer('land');
    expect(run(state, 10).land).toBeUndefined();
  });

  it('is left once', () => {
    const state = new TrackState();
    expect(state.leave()).toBe(true);
    expect(state.leave()).toBe(false);
  });

  it('tells each piece of news once, a few at a time, and lets them go', () => {
    const state = new TrackState();
    for (let n = 0; n < 9; n++) state.tell({ id: `${n}`, label: `${n}` });
    expect(state.tell({ id: '3', label: 'again' })).toBe(false);
    expect(state.news.length).toBeLessThanOrEqual(NEWS_ROWS + 1);
    expect(state.news[0]!.label).toBe('8');
    run(state, NEWS_S + 0.2);
    expect(state.news).toEqual([]);
    // What was done before the player came is none.
    expect(state.tell({ id: 'old', label: 'old' }, true)).toBe(false);
    expect(state.news).toEqual([]);
  });

  it('says what is being made, and stops the clock when it can be played', () => {
    const state = new TrackState();
    state.setStatus('Dreaming up the design');
    expect(state.doing).toBe('Dreaming up the design');
    state.setWorks([
      { what: 'a', done: true },
      { what: 'b', done: false },
    ]);
    expect(state.doing).toBe('b');
    state.setWorks([{ what: 'a', done: true }]);
    expect(state.doing).toBe('Last checks');
    state.setBuildTime(30);
    state.setBuildTime(12);
    run(state, 2);
    expect(state.buildS).toBeCloseTo(32, 1);
    state.open();
    run(state, 5);
    expect(state.buildS).toBeCloseTo(32, 1);
  });

  it('drives the little kart along as things are finished, never back', () => {
    const state = new TrackState();
    let last = kartAt(state);
    const forward = () => {
      const now = kartAt(state);
      expect(now).toBeGreaterThanOrEqual(last);
      last = now;
    };
    for (const stop of STOPS) {
      state.finish(stop);
      for (let k = 0; k < 90; k++) {
        state.step(DT);
        forward();
      }
    }
    expect(state.made.map(({ stop }) => stop)).toEqual([...STOPS]);
  });
});

describe('the course of the test track', () => {
  const course = roomCourse();

  it('is one flat, gentle lap that takes about twenty seconds', () => {
    expect(course.track.length).toBeGreaterThan(1300);
    expect(course.track.length).toBeLessThan(2200);
    for (let s = 0; s < course.track.length; s += 10)
      expect(Math.abs(course.track.curvatureAt(s))).toBeLessThan(0.022);
  });

  it('has a floor with toys on it, none of them on the track', () => {
    const land = buildLand(course, floorLay());
    expect(land.ground).not.toBeNull();
    expect(land.props.length).toBeGreaterThan(60);
    for (const { x, z, size } of land.props) {
      let least = Infinity;
      for (let s = 0; s < course.track.length; s += 4) {
        const p = course.track.pointAt(s);
        least = Math.min(least, Math.hypot(p.x - x, p.y - z));
      }
      expect(least).toBeGreaterThan(size > 9 ? 16 : 7);
    }
  });
});

describe('the game laid along it', () => {
  const cases = SETTING_IDS.map(
    (place, n) => [WAY_IDS[n % WAY_IDS.length]!, place] as [Racing2Ride, Racing2Place],
  );

  it.each(cases)('is the same track from a worker: %s, %s', (ride, place) => {
    const course = roomCourse();
    const ask = { ride, place };
    const track = layRoomLand({ what: 'track', ...ask });
    const around = layRoomLand({ what: 'around', ...ask });
    expect(track.strips).toEqual([]);
    expect(track.props).toEqual([]);
    expect(around.strips.length + around.solids.length).toBeGreaterThan(0);
    expect(new Uint8Array(around.road.data)).toEqual(new Uint8Array(track.road.data));

    // Handed over and put together again it is the land laid here.
    const sent = structuredClone(around, { transfer: buffersOf(around) });
    expect(around.road.data.byteLength).toBe(0);
    const there = buildLand(course, roomLay(ask), sent);
    const here = buildLand(course, roomLay(ask));
    expect(there.road.vertices).toBe(here.road.vertices);
    expect(there.props).toEqual(here.props);
    expect(there.deck).toBe(here.deck);
    expect(there.at(100, 2, 0)).toEqual(here.at(100, 2, 0));
  });

  it.each(['city', 'clouds'] as const)('is a city of its own from a worker: %s', (place) => {
    const city: Racing2City = {
      buildings: (['flat', 'steps', 'gable', 'spire'] as const).map((top, n) => ({
        share: 1 + (n % 3),
        top,
        tall: 0.8 + n * 0.2,
      })),
      rise: 'towering',
      width: 'narrow',
      signs: 'many',
      across: 'bridges',
      roof: '#4a5470',
      lights: '#ffc878',
    };
    const ask = { ride: 'moto' as const, place, city };
    const around = layRoomLand({ what: 'around', ...ask });
    const skins = new Set(around.solids.map(({ skin }) => skin));
    expect(skins).toContain('light');
    expect(skins.has('towers')).toBe(place === 'clouds');
    const here = buildLand(roomCourse(), roomLay(ask));
    expect(buildLand(roomCourse(), roomLay(ask), around).props).toEqual(here.props);
    // No piece has more corners than one can be drawn with.
    for (const { vertices } of here.solids) expect(vertices).toBeLessThanOrEqual(65_536);
  });

  it('meets the toy track: both are at the same height all the way', () => {
    const course = roomCourse();
    const toy = buildLand(course, floorLay());
    const own = buildLand(course, roomLay({ ride: 'kart', place: 'land' }));
    for (let s = 0; s < course.track.length; s += 25)
      for (const x of [-3, 0, 3]) expect(own.at(s, x, 0).y).toBeCloseTo(toy.at(s, x, 0).y, 6);
  });

  it('has a floor that makes way for water, and only under the track', () => {
    const [verge] = buildLand(roomCourse(), floorLay()).strips;
    const bytes = new Uint8Array(verge!.data);
    const marks = Array.from({ length: 8 }, (_, n) => bytes[n * VERTEX_BYTES + 23]);
    expect(marks).toEqual([255, 254, 254, 254, 254, 254, 254, 255]);
  });

  it('draws a map of each race that fills its square', () => {
    for (const level of [0, 1, 2] as const) {
      const map = raceMap({ ride: 'kart', place: 'city', level, seed: 11 + level });
      const all = map.flat();
      expect(Math.max(...all)).toBeCloseTo(1, 5);
      expect(Math.min(...all)).toBeCloseTo(-1, 5);
    }
  });
});

describe('a player who only holds the throttle', () => {
  it.each(WAY_IDS)('stays on the track: %s', (id) => {
    const way = WAYS[id];
    const { track } = roomCourse();
    const base = RACE_CIRCUITS[0]!;
    const race = createRaceFor({ ...base, track, pads: [], pickups: [], laps: 1e6 }, 0);
    race.racers.length = 1;
    const bodies = [newBody()];
    const input = { steer: 0, accel: true, brake: false, boost: false, drift: false };
    let most = 0;
    for (let k = 0; k < 60 * 40; k++) {
      Object.assign(input, { steer: 0, accel: true });
      hold(race, way, bodies, 0, input);
      stepWay(race, way, { hurdles: [] }, bodies, [input], DT);
      most = Math.max(most, Math.abs(race.racers[0]!.x));
    }
    expect(most).toBeLessThan(way.half);
    expect(race.racers[0]!.s).toBeGreaterThan(track.length);
  });
});

describe('the little pictures', () => {
  it('are cut from inside the painting', () => {
    for (const name of ['road', 'ground', 'props', 'sky1', 'intro'] as const)
      for (const size of [
        { width: 1024, height: 1024 },
        { width: 2048, height: 512 },
      ]) {
        const { from } = lookCut(name, size);
        const [x, y, w, h] = from;
        expect(Math.min(x, y)).toBeGreaterThanOrEqual(0);
        expect(x + w).toBeLessThanOrEqual(size.width + 0.01);
        expect(y + h).toBeLessThanOrEqual(size.height + 0.01);
      }
  });

  it('have the player seen from straight behind', () => {
    const cuts = Array.from({ length: 6 }, (_, n) => [n * 100, 0, 90, 80, 0, 0, 1, 1]);
    const block = {
      turns: [0, 14],
      hangs: [-1, 0, 1],
      frames: 1,
      cuts,
      cell: [0, 0],
      from: [0, 0],
    };
    const sheet = { size: [2048, 2048], racers: [{ blocks: [block] }] } as never;
    // Half size, as a small machine has it.
    expect(racerCut(sheet, { width: 1024, height: 1024 })?.from).toEqual([100, 0, 45, 40]);
    expect(racerCut({ size: [1, 1], racers: [] } as never, { width: 1, height: 1 })).toBe(null);
  });
});

it('has a game of its own to run in, which the shell can show', () => {
  const spec = testTrackSpec();
  expect(spec.archetype).toBe('racing');
  expect(spec.music).toBeDefined();
});
