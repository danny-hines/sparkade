import type { Racing2City, Racing2Thing } from '@sparkade/shared';
import { describe, expect, it } from 'vitest';
import { createRaceFor } from '../src/racing/simulation';
import { RACE_CIRCUITS } from '../src/racing/track';
import {
  COURSE_ROOM,
  COURSE_STYLES,
  courseFor,
  courseProblem,
  makeCourse,
} from '../src/racing2/course';
import { LARGE, meet, together, viewsOf, type SkyBody } from '../src/racing2/drift';
import {
  bodyFor,
  layHurdles,
  LEGS,
  pilot,
  rivalPace,
  stepWay,
  type Ground,
} from '../src/racing2/drive';
import { ceilingOf, HIGH, layRings, LOW, RING, type Stick } from '../src/racing2/flight';
import { buildLand, type Land } from '../src/racing2/land';
import { VERTEX_BYTES, type Mesh, type RingMesh } from '../src/racing2/mesh';
import { SETTING_IDS, SETTINGS, type Setting, type SettingId } from '../src/racing2/settings';
import {
  craftView,
  HOVER_SHEET,
  onCraft,
  type CraftSheet,
  type CraftView,
} from '../src/racing2/sheet';
import { SWELL, swellAt } from '../src/racing2/water';
import { FULL, layHoops, wouldClear } from '../src/racing2/swim';
import { WAY_IDS, WAYS, type WayId } from '../src/racing2/ways';

const styles = Object.entries(COURSE_STYLES);
const meshesOf = (land: Land): Array<Mesh & { index: Uint16Array }> => [
  land.road,
  ...land.strips,
  ...land.solids,
  ...(land.ground ? [land.ground] : []),
];
/** The Pi 3 counts corners in 16 bits. */
const fits = (land: Land): void => {
  for (const mesh of meshesOf(land)) {
    expect(mesh.vertices).toBeLessThan(65536);
    expect(mesh.index.reduce((a, b) => Math.max(a, b), 0)).toBeLessThan(Math.max(1, mesh.vertices));
  }
};

describe('racing2 courses', () => {
  it('draws the same course for the same seed and another for the next', () => {
    const shape = (seed: number) =>
      JSON.stringify(makeCourse(seed, COURSE_STYLES.race2).track.outline(40));
    expect(shape(7)).toBe(shape(7));
    expect(shape(7)).not.toBe(shape(8));
  });

  // Every game ever made is raced on the course its title gives. These are as
  // they were first drawn; a change here moves the track of games people have.
  it.each([
    [
      7,
      'plane',
      'clouds',
      'race1',
      [
        [-52, -554],
        [474, -40],
        [123, 536],
      ],
      893,
    ],
    [
      1204,
      'kart',
      'land',
      'race2',
      [
        [-488, -240],
        [171, -380],
        [411, 130],
      ],
      535,
    ],
    [
      88031,
      'runner',
      'space',
      'race3',
      [
        [132, 294],
        [-231, 71],
        [-165, -380],
      ],
      382,
    ],
    [
      7,
      'moto',
      'city',
      'race3',
      [
        [4175, 3874],
        [3511, 4270],
        [3255, 3874],
      ],
      636,
    ],
    [
      561,
      'jetski',
      'land',
      'race1',
      [
        [-402, 73],
        [-217, -505],
        [334, -111],
      ],
      971,
    ],
  ] as const)(
    'seed %s, %s, %s, %s: still the course it was',
    (seed, id, place, race, at, start) => {
      const style = courseFor(WAYS[id], COURSE_STYLES[race], SETTINGS[place]);
      const { track, stretches } = makeCourse(seed, style);
      const outline = track.outline(4).slice(1, 4);
      expect(outline.map(({ x, y }) => [Math.round(x), Math.round(y)])).toEqual(at);
      expect(Math.round(stretches[0]!.start)).toBe(start);
    },
  );

  it.each(styles)(
    '%s: raceable, with its set pieces clear of the start and each other',
    (_, style) => {
      for (let seed = 1; seed <= 6; seed++) {
        const { track, stretches } = makeCourse(seed, style);
        expect(courseProblem(track, style)).toBeNull();
        expect(stretches.map((p) => p.kind)).toEqual([...style.pieces]);
        let end = COURSE_ROOM;
        for (const p of stretches) {
          expect(p.start).toBeGreaterThan(end);
          end = p.start + p.length;
        }
        expect(end).toBeLessThan(track.length);
        for (let s = 0; s < track.length; s += 10)
          expect(Math.abs(track.gradeAt(s))).toBeLessThanOrEqual(style.grade * 1.05);
      }
    },
  );
});

describe('racing2 land', () => {
  const course = makeCourse(7, COURSE_STYLES.race2);
  const land = buildLand(course);
  const step = course.track.length / land.rings;
  const drawn = (mesh: RingMesh, r: number) =>
    mesh.index.slice(r * mesh.perRing, (r + 1) * mesh.perRing).some((v) => v > 0);

  it('fits what the Pi 3 can index', () => {
    fits(land);
  });

  it('leaves both tunnel mouths open and draws walls only in canyons', () => {
    const tunnels = course.stretches.filter((p) => p.kind === 'tunnel');
    const [walls, vault] = [land.strips[0]!, land.strips[1]!];
    // Twelve pieces round each end, each a lit rim and a face.
    expect(land.solids[0]!.vertices).toBe(tunnels.length * 2 * 12 * 2 * 4);
    for (let r = 0; r < land.rings; r++) {
      const both = (kind: 'tunnel' | 'canyon') => [
        course.inside(kind, r * step),
        course.inside(kind, (r + 1) * step),
      ];
      expect(drawn(vault, r)).toBe(both('tunnel').every((v) => v > 0));
      expect(drawn(walls, r)).toBe(both('canyon').some((v) => v > 0));
    }
  });
});

describe('racing2 craft seen from behind', () => {
  const see = (cell: number, turn: number, above: number, last?: CraftView) =>
    craftView(HOVER_SHEET, cell, { turn, above }, last);

  it('shows the view nearest the real angle, mirrored for the other way', () => {
    const right = see(2, 13, 17);
    const left = see(2, -13, 17);
    expect([right.turn, left.turn]).toEqual([14, -14]);
    expect(left.uv).toEqual([right.uv[2], right.uv[1], right.uv[0], right.uv[3]]);
    expect(see(2, 90, 5)).toMatchObject({ turn: 28, above: 7 });
    expect(see(0, 90, 5)).toMatchObject({ turn: 14, above: 17 });
  });

  it('holds a view until the angle has clearly moved on', () => {
    const first = see(1, 3, 17);
    expect(first.turn).toBe(0);
    expect(see(1, 4.5, 11, first)).toMatchObject({ turn: 0, above: 17 });
    expect(see(1, 6, 8, first)).toMatchObject({ turn: 7, above: 7 });
  });

  it('keeps every view on the sheet and engines behind and below the middle', () => {
    for (let cell = 0; cell < 5; cell++)
      for (const turn of [-40, -9, 0, 9, 40])
        for (const above of [2, 20]) {
          const view = see(cell, turn, above);
          for (const v of view.uv) expect(v > 0 && v < 1).toBe(true);
          const [x, y] = onCraft(HOVER_SHEET, 0.98, -0.2, -1.72, view);
          expect(Math.abs(x)).toBeLessThan(1);
          expect(y).toBeLessThan(0);
          expect(y).toBeGreaterThan(-1);
        }
  });

  it('mirrors a lean and a stride along with the picture', () => {
    const block = {
      above: 15,
      turns: [0, 10],
      hangs: [-1, 0, 1],
      frames: 10,
      cell: [10, 10],
      from: [0, 0],
      cols: 10,
    } as const;
    const sheet: CraftSheet = {
      size: [100, 60],
      half: [1, 1],
      mid: 1,
      far: 8,
      racers: [{ blocks: [block] }],
    };
    const cellOf = ({ uv }: CraftView) => [
      Math.floor(Math.min(uv[0], uv[2]) * 10),
      Math.floor(uv[1] * 6),
    ];
    // Row 1 is leaning left and turned; seen in a mirror that is leaning right.
    expect(cellOf(craftView(sheet, 0, { turn: 10, above: 15, hang: -1, frame: 2 }))).toEqual([
      2, 1,
    ]);
    expect(cellOf(craftView(sheet, 0, { turn: -10, above: 15, hang: 1, frame: 2 }))).toEqual([
      6, 1,
    ]);
    // A jump and a stumble have no other foot to swap to.
    expect(cellOf(craftView(sheet, 0, { turn: -10, above: 15, hang: 0, frame: 8 }))).toEqual([
      8, 3,
    ]);
  });
  it('shows a trimmed picture where the whole one would have been, mirrored too', () => {
    const cuts = [
      [10, 20, 100, 50, -0.5, -0.8, 0.25, 0.6],
      [200, 20, 80, 50, -0.4, -0.8, 0.3, 0.6],
    ] as const;
    const trimmed: CraftSheet = {
      size: [1000, 1000],
      half: [2, 2],
      mid: 1,
      far: 8,
      racers: [
        {
          blocks: [
            {
              above: 15,
              turns: [0, 14],
              hangs: [0],
              frames: 1,
              cell: [0, 0],
              from: [0, 0],
              cols: 1,
              cuts,
            },
          ],
        },
      ],
    };
    const ahead = craftView(trimmed, 0, { turn: 1, above: 15 });
    expect(ahead.box).toEqual([-0.5, -0.8, 0.25, 0.6]);
    expect(ahead.uv.map((v) => Math.round(v * 1000))).toEqual([11, 21, 109, 69]);
    const left = craftView(trimmed, 0, { turn: -14, above: 15 });
    expect(left.box).toEqual([-0.3, -0.8, 0.4, 0.6]);
    expect(left.uv.map((v) => Math.round(v * 1000))).toEqual([279, 21, 201, 69]);
    expect(craftView(HOVER_SHEET, 0, { turn: 0, above: 17 }).box).toEqual([-1, -1, 1, 1]);
  });
});

const start = (
  id: WayId,
  style: keyof typeof COURSE_STYLES = 'race2',
  place: SettingId = 'land',
) => {
  const way = WAYS[id];
  const setting = SETTINGS[place];
  const course = makeCourse(7, courseFor(way, COURSE_STYLES[style], setting));
  const { track } = course;
  const circuit = {
    ...RACE_CIRCUITS[0]!,
    track,
    pads: [],
    pickups: [],
    boostMode: 'pads' as const,
    laps: 1,
    timeout: 200,
    aiScales: [1, 1, 0.99, 0.975, 0.96],
  };
  delete circuit.fork;
  delete circuit.ramps;
  const race = createRaceFor(circuit, 0.01);
  const bodies = race.racers.map(() => bodyFor(way));
  const inputs: Stick[] = race.racers.map(() => ({
    steer: 0,
    accel: false,
    brake: false,
    boost: false,
    drift: false,
  }));
  const water = (s: number, x: number) => {
    const [p, t] = [track.pointAt(s), track.tangentAt(s)];
    return swellAt(p.x - t.y * x, p.y + t.x * x, race.t, SWELL);
  };
  const ground: Ground = {
    hurdles: LEGS[id] ? layHurdles(7, track.length, way.half, (s) => track.curvatureAt(s)) : [],
    ...(id === 'swimmer' ? { hoops: layHoops(course, way.half, 1) } : {}),
    room: setting.room,
    bounce: setting.bounce,
    scrape: setting.scrape,
    ...(way.surface === 'water' ? { water } : {}),
    ...(id === 'plane'
      ? {
          sky: {
            ceiling: ceilingOf(course, setting),
            rings: layRings(course, way.half, ceilingOf(course, setting), 1),
          },
        }
      : {}),
  };
  return { way, course, race, bodies, inputs, ground, me: race.racers[0]!, body: bodies[0]! };
};
type Run = ReturnType<typeof start>;
const run = (r: Run, seconds: number, each?: () => void) => {
  for (let t = 0; t < seconds && !r.race.over; t += 1 / 60) {
    each?.();
    stepWay(r.race, r.way, r.ground, r.bodies, r.inputs, 1 / 60);
  }
};

describe('racing2 ways of moving', () => {
  it.each(WAY_IDS)('%s: every rival gets round the lap, on the track and near the others', (id) => {
    const r = start(id, 'race3');
    let off = 0;
    let steps = 0;
    run(r, 120, () => {
      r.race.racers.forEach((_, i) => pilot(r.race, r.way, r.ground, r.bodies, i, r.inputs[i]!));
      steps += r.race.racers.length;
      off += r.race.racers.filter((x) => x.offroad).length;
    });
    expect(r.me.finished).toBe(true);
    expect(r.race.t).toBeGreaterThan(30);
    expect(r.race.t).toBeLessThan(60);
    expect(off / steps).toBeLessThan(0.05);
    for (const x of r.race.racers) expect(r.me.s - x.s).toBeLessThan(400);
  });

  const alone = (id: WayId) => {
    const r = start(id);
    for (const x of r.race.racers.slice(1)) x.finished = true;
    Object.assign(r.me, { s: 0, x: 0, speed: r.way.top });
    r.inputs[0]!.accel = true;
    return r;
  };

  it('answers the stick at once on foot, late on a motorcycle, and not at all on idle water', () => {
    const moved = (id: WayId, accel = true) => {
      const r = alone(id);
      Object.assign(r.inputs[0]!, { steer: 1, accel });
      run(r, 0.25);
      return r.me.x / r.way.side;
    };
    expect(moved('runner')).toBeGreaterThan(moved('moto') * 1.5);
    expect(moved('kart')).toBeGreaterThan(moved('jetski') * 1.5);
    expect(moved('jetski')).toBeGreaterThan(moved('jetski', false) * 1.2);
  });

  it('pays a kart for a slide held long enough', () => {
    const pushed = (seconds: number) => {
      const r = alone('kart');
      Object.assign(r.inputs[0]!, { steer: 0.4, drift: true });
      run(r, seconds);
      expect(r.body.slide).toBe(1);
      r.inputs[0]!.drift = false;
      run(r, 1 / 60);
      return r.body.turbo;
    };
    expect(pushed(0.2)).toBe(0);
    expect(pushed(1.7)).toBeGreaterThan(pushed(0.9));
  });

  it('trips a runner who does not jump, and lets one who does past', () => {
    const over = (jump: boolean) => {
      const r = alone('runner');
      r.ground = { hurdles: [{ s: 40, x: 0, half: r.way.half }] };
      let hit = false;
      run(r, 1.2, () => {
        r.inputs[0]!.drift = jump && r.me.s > 30 && r.me.s < 40;
        hit ||= r.body.hit;
      });
      return hit;
    };
    expect(over(false)).toBe(true);
    expect(over(true)).toBe(false);
  });

  it('gives an animal that clears a hurdle breath back, and one ridden too hard a rest', () => {
    const r = alone('mount');
    r.ground = { hurdles: [{ s: 60, x: 0, half: r.way.half }] };
    r.me.boost = 0.4;
    run(r, 1.4, () => (r.inputs[0]!.drift = r.me.s > 45 && r.me.s < 60));
    expect(r.body.hit || r.body.stumble > 0).toBe(false);
    expect(r.me.boost).toBeGreaterThan(0.4 + LEGS.mount!.clears);
    r.inputs[0]!.boost = true;
    let spent = 0;
    run(r, 5, () => (spent = Math.max(spent, r.body.winded)));
    expect(spent).toBeGreaterThan(1);
    const top = r.way.top;
    r.body.winded = 5;
    run(r, 3);
    expect(r.me.speed).toBeLessThan(top * 0.9);
  });

  it('dives a swimmer while the button is held, and lets it leap the higher the longer', () => {
    const leapt = (seconds: number) => {
      const r = alone('swimmer');
      r.inputs[0]!.drift = true;
      run(r, seconds);
      const deep = r.body.y;
      r.inputs[0]!.drift = false;
      let [high, down] = [0, 0];
      run(r, 2.5, () => {
        high = Math.max(high, r.body.y);
        down = Math.max(down, r.body.landed);
      });
      expect(down).toBeGreaterThan(0);
      // Back where it lies as it swims, most of it under.
      expect(r.body.y).toBeLessThan(0);
      expect(r.body.y).toBeGreaterThan(-0.4);
      return { deep, high };
    };
    const [tap, long] = [leapt(0.05), leapt(1)] as const;
    expect(long.deep).toBeLessThan(-1);
    expect(tap.high).toBeGreaterThan(0.5);
    expect(long.high).toBeGreaterThan(tap.high * 2.5);
  });

  it('pays a swimmer for a leap through a hoop, and shows when to begin it', () => {
    const r = alone('swimmer');
    const hoop = { s: 150, x: 0, y: 3 };
    r.ground = { ...r.ground, hoops: [hoop] };
    let [through, shown] = [false, false];
    run(r, 4, () => {
      const ready = wouldClear(r.body, hoop, r.me.x, hoop.s - r.me.s, r.me.speed);
      shown ||= ready;
      Object.assign(r.me, { x: 0, latV: 0 });
      r.inputs[0]!.drift = r.me.s > 55 && !shown;
      through ||= r.body.ring === hoop;
    });
    expect(shown).toBe(true);
    expect(through).toBe(true);
    expect(FULL).toBeGreaterThan(1);
  });

  it('sends rivals through most of the hoops they go for', () => {
    const r = start('swimmer', 'race2');
    let through = 0;
    run(r, 60, () => {
      r.race.racers.forEach((_, i) => pilot(r.race, r.way, r.ground, r.bodies, i, r.inputs[i]!));
      through += r.bodies.filter((b) => b.ring).length;
    });
    expect(through).toBeGreaterThan(r.ground.hoops!.length * r.race.racers.length * 0.35);
  });

  it('climbs and dives a plane between the track and the sky, and trades height for speed', () => {
    const flown = (climb: number, y: number) => {
      const r = alone('plane');
      r.ground = { hurdles: [], sky: { ceiling: () => HIGH, rings: [] } };
      r.body.y = y;
      Object.assign(r.inputs[0]!, { climb });
      run(r, 0.6);
      return r;
    };
    const [up, level, down] = [flown(1, 7), flown(0, 7), flown(-1, 7)] as const;
    expect(level.body.y).toBeCloseTo(7, 1);
    expect(up.body.y).toBeGreaterThan(10);
    expect(down.body.y).toBeLessThan(4);
    expect(down.me.speed).toBeGreaterThan(level.me.speed + 1);
    expect(up.me.speed).toBeLessThan(level.me.speed - 1);
    // It stops short of both by itself.
    run(up, 3);
    run(down, 3);
    expect(up.body.y).toBeGreaterThan(HIGH - 0.6);
    expect(up.body.y).toBeLessThanOrEqual(HIGH + 0.01);
    expect(down.body.y).toBeGreaterThanOrEqual(LOW);
    expect(down.body.y).toBeLessThan(LOW + 0.5);
  });

  it('brings a plane under whatever is low in good time, stick up or not', () => {
    for (const place of SETTING_IDS) {
      const r = start('plane', 'race3', place);
      for (const x of r.race.racers.slice(1)) x.finished = true;
      const { ceiling } = r.ground.sky!;
      let over = 0;
      run(r, 40, () => {
        pilot(r.race, r.way, r.ground, r.bodies, 0, r.inputs[0]!);
        r.inputs[0]!.climb = 1;
        over = Math.max(over, r.body.y - ceiling(r.me.s));
      });
      expect(over, place).toBeLessThan(0.6);
    }
  });

  it('has rings a plane can fly through one after the other, which push it', () => {
    for (const place of SETTING_IDS)
      for (const level of [0, 1, 2] as const) {
        const { course, way } = start('plane', 'race3', place);
        const ceiling = ceilingOf(course, SETTINGS[place]);
        const rings = layRings(course, way.half, ceiling, level);
        expect(rings.length, place).toBeGreaterThan(9);
        for (const { s, x, y } of rings) {
          expect(Math.abs(x)).toBeLessThan(way.half - 1);
          expect(y).toBeGreaterThan(LOW);
          expect(y).toBeLessThanOrEqual(ceiling(s));
        }
      }
    const r = alone('plane');
    r.ground = {
      hurdles: [],
      sky: { ceiling: () => HIGH, rings: [{ s: 30, x: 0, y: r.body.y + 0.75 }] },
    };
    r.me.boost = 0;
    let through = 0;
    run(r, 0.6, () => {
      if (r.body.ring) through++;
    });
    expect(through).toBe(1);
    expect(r.me.boost).toBeGreaterThan(0.1);
    expect(r.me.speed).toBeGreaterThan(r.way.top);
    // Beside it is not through it.
    const past = alone('plane');
    past.ground = {
      hurdles: [],
      sky: { ceiling: () => HIGH, rings: [{ s: 30, x: RING.catches + 1, y: 3 }] },
    };
    past.me.boost = 0;
    run(past, 0.6);
    expect(past.me.boost).toBeLessThan(0.1);
  });

  it('throws a jet ski off the swell and banks boost for it', () => {
    const r = alone('jetski');
    r.me.boost = 0;
    let highest = 0;
    let landings = 0;
    run(r, 12, () => {
      pilot(r.race, r.way, r.ground, r.bodies, 0, r.inputs[0]!);
      r.inputs[0]!.boost = false;
      highest = Math.max(highest, r.body.y);
      if (r.body.landed) landings++;
    });
    expect(highest).toBeGreaterThan(0.4);
    expect(highest).toBeLessThan(4);
    expect(landings).toBeGreaterThan(2);
  });

  it('lays water level across, with banks that stand above the swell', () => {
    const { way, course } = start('jetski');
    const land = buildLand(course, { half: way.half, surface: 'water' });
    expect(land.surface).toBe('water');
    for (const s of [0, 700, 1500]) expect(land.at(s, 6, 0).y).toBeCloseTo(land.at(s, -6, 0).y, 5);
    expect(land.swell(0)).toBe(1);
    expect(land.swell(way.half)).toBe(1);
    expect(land.swell(15)).toBe(0);
    fits(land);
  });

  it('makes each race of a game a step harder', () => {
    expect(rivalPace(0, 1, 0)).toBeLessThan(rivalPace(1, 1, 0));
    expect(rivalPace(1, 1, 0)).toBeLessThan(rivalPace(2, 1, 0));
    expect(rivalPace(1, 1, 300)).toBeLessThan(rivalPace(1, 1, -300));
  });
});

describe('racing2 places', () => {
  const others = SETTING_IDS.filter((id) => id !== 'land');
  const everywhere = others.flatMap((place) => WAY_IDS.map((id) => [place, id] as const));

  it('leaves open land and the hover racers as they were', () => {
    expect(courseFor(null, COURSE_STYLES.race2)).toMatchObject({
      length: COURSE_STYLES.race2.length,
      grade: COURSE_STYLES.race2.grade,
      pieces: COURSE_STYLES.race2.pieces,
      plan: 'ring',
    });
  });

  it('turns square corners in a city, and has streets of different lengths', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const { track } = makeCourse(seed, courseFor(WAYS.kart, COURSE_STYLES.race3, SETTINGS.city));
      const straights: number[] = [];
      let turned = 0;
      let from = 0;
      for (let s = 0; s < track.length; s += 2) {
        const bend = Math.abs(track.curvatureAt(s));
        turned += bend * 2;
        if (bend < 0.002) continue;
        if (s - from > 30) straights.push(s - from);
        from = s;
      }
      // Eight right angles or more; a plain square has four.
      expect(turned).toBeGreaterThan(8 * 1.45);
      expect(Math.max(...straights)).toBeGreaterThan(Math.min(...straights) * 1.5);
    }
  });

  it.each(others)('%s: leaves its own kind of place for part of every lap', (place) => {
    const away = {
      city: ['tunnel', 'bridge'],
      ship: ['hull'],
      clouds: ['tunnel'],
      space: ['tunnel'],
    }[place as 'city'];
    for (const way of WAY_IDS) {
      const { stretches } = makeCourse(
        7,
        courseFor(WAYS[way], COURSE_STYLES.race1, SETTINGS[place]),
      );
      expect(stretches.some((p) => away.includes(p.kind))).toBe(true);
    }
  });

  it.each(WAY_IDS)(
    'space, %s: large things stand apart, and no planet is seen beside its double',
    (id) => {
      const way = WAYS[id];
      const sky: SkyBody[] = [
        { turn: 0.951, up: 0.143, half: 0.353 },
        { turn: 1.427, up: 0.323, half: 0.08 },
      ];
      for (const seed of [1, 7, 11]) {
        const course = makeCourse(seed, courseFor(way, COURSE_STYLES.race2, SETTINGS.space));
        const land = buildLand(course, {
          half: way.half,
          surface: way.surface,
          setting: SETTINGS.space,
          sky,
        });
        const views = viewsOf({ course, at: land.at, frame: land.frame });
        // Rocks are cells 0 and 1; the rest are planets, stations and satellites.
        const marks = land.props
          .filter((p) => p.cell > 1)
          .map((p) => ({ cell: p.cell, planet: p.size >= LARGE, sight: views.of(p, p.size) }));
        expect(marks.length).toBeGreaterThan(2);
        expect(marks.length).toBeLessThan(9);
        marks.forEach((a, i) => {
          for (const b of marks.slice(i + 1)) {
            expect(meet(a.sight, b.sight, 0.05)).toBe(false);
            if (a.planet === b.planet && (a.planet || a.cell === b.cell))
              expect(together(a.sight, b.sight)).toBe(false);
          }
          if (a.planet)
            for (const body of sky)
              for (const again of [0, 1])
                expect(meet(a.sight, views.ofSky(body, again), 0.07)).toBe(false);
        });
      }
    },
  );

  /** Nothing solid and nothing painted is where anyone races, or hangs low over it. */
  const standsClear = (id: WayId, setting: Setting, seed = 7): Land => {
    const way = WAYS[id];
    const course = makeCourse(seed, courseFor(way, COURSE_STYLES.race3, setting));
    const land = buildLand(course, { half: way.half, surface: way.surface, setting });
    fits(land);
    const step = course.track.length / land.rings;
    const line = Array.from({ length: land.rings }, (_, r) => land.frame(r * step));
    const clear = way.half + setting.room;
    /** Sideways from the middle of the nearest part of the lap, and above it. */
    const beside = (x: number, y: number, z: number) => {
      let [best, at] = [Infinity, line[0]!];
      for (const f of line) {
        const d = (f.x - x) ** 2 + (f.z - z) ** 2;
        if (d < best) [best, at] = [d, f];
      }
      const across = (x - at.x) * at.rx + (z - at.z) * at.rz;
      return { across: Math.abs(across), over: y - at.y + at.bank * across };
    };
    let inTheWay = 0;
    for (const mesh of [...land.strips, ...land.solids]) {
      const f = new Float32Array(mesh.data);
      const used = new Set(mesh.index);
      for (const v of used) {
        if ('perRing' in mesh && v === 0) continue;
        const p = beside(
          ...([0, 1, 2].map((k) => f[(v * VERTEX_BYTES) / 4 + k]!) as [number, number, number]),
        );
        if (p.across < clear && p.over > 0.6 && p.over < 5) inTheWay++;
      }
    }
    expect(inTheWay).toBe(0);
    for (const prop of land.props) {
      const p = beside(prop.x, prop.y, prop.z);
      if (p.over < 5 && p.over + prop.size > 0) expect(p.across).toBeGreaterThan(clear + 0.4);
    }
    return land;
  };
  it.each(everywhere)('%s, %s: nothing stands where anyone races', (place, id) => {
    standsClear(id, SETTINGS[place]);
  });

  const cityOf = (over: Partial<Racing2City> = {}): Racing2City => ({
    buildings: [
      { share: 3, top: 'flat', tall: 1 },
      { share: 2, top: 'spire', tall: 1.3 },
      { share: 2, top: 'gable', tall: 0.7 },
      { share: 1, top: 'dome', tall: 1 },
    ],
    rise: 'high',
    width: 'ordinary',
    signs: 'many',
    across: 'strings',
    roof: '#4a5a8a',
    lights: '#46e6ff',
    ...over,
  });
  /** Three for every spot, and four signs. */
  const sheet: Racing2Thing[] = [0, 1, 2, 3, 4, 5, 0, 1, 2, 3, 4, 5, 0, 1, 2, 3, 4, 5].map(
    (spot) => ({ spot, box: [0, 0, 100, 100], fill: [0.8, 0.8] }),
  );
  for (let k = 0; k < 4; k++) sheet.push({ spot: 'sign', box: [0, 0, 40, 100], fill: [0.4, 1] });
  const cities: Array<[string, Racing2City]> = [
    ['an alley hung with lights', cityOf({ width: 'narrow', rise: 'low', signs: 'everywhere' })],
    ['towers over an alley', cityOf({ width: 'narrow', rise: 'towering', across: 'bridges' })],
    ['a grand avenue', cityOf({ width: 'grand', rise: 'middling', across: 'nothing' })],
    [
      'nothing but domes',
      cityOf({ buildings: Array(4).fill({ share: 1, top: 'dome', tall: 1.4 }) }),
    ],
    ['stepped towers', cityOf({ buildings: Array(4).fill({ share: 1, top: 'steps', tall: 1 }) })],
    [
      'a mix nobody asked for',
      cityOf({ buildings: Array(4).fill({ share: 0, top: 'gable', tall: 9 }) }),
    ],
  ];
  it.each(cities)(
    '%s: a city of its own leaves the whole track clear, on the ground and in the air',
    (_, city) => {
      const own = { city, things: sheet };
      for (const id of ['moto', 'jetski'] as const) standsClear(id, { ...SETTINGS.city, ...own });
      for (const id of ['plane', 'kart'] as const) {
        const land = standsClear(id, { ...SETTINGS.clouds, ...own });
        expect(land.solids.some(({ skin }) => skin === 'towers')).toBe(true);
      }
    },
    20000,
  );
  it('wears its paintings on its roofs and gates, and its own colour as light', () => {
    const land = standsClear('plane', {
      ...SETTINGS.clouds,
      city: cityOf({ lights: '#ff9e4a', roof: '#7a6aa8' }),
      things: sheet,
    });
    // Flat roofs are the city painted from above, gates the side of the track.
    const skins = land.solids.map(({ skin }) => skin);
    for (const skin of ['ground', 'rock', 'inner', 'light'] as const) expect(skins).toContain(skin);
    const seen = new Set<string>();
    for (const { skin, data, vertices } of land.solids) {
      if (skin !== 'light') continue;
      const bytes = new Uint8Array(data);
      for (let v = 0; v < vertices; v++) {
        const [r, g, b] = bytes.subarray(v * VERTEX_BYTES + 20, v * VERTEX_BYTES + 23);
        // Orange, however bright: a colour that is cut off turns yellow.
        if (r! > g! && g! > b!) seen.add((g! / r!).toFixed(1));
      }
    }
    expect([...seen]).toEqual(['0.6']);
  });
  it('has signs where a city wants them, flat on a wall, and none where it does not', () => {
    const signs = (over: Partial<Racing2City>) =>
      standsClear('moto', { ...SETTINGS.city, city: cityOf(over), things: sheet }).props.filter(
        ({ thing }) => thing !== undefined && sheet[thing]!.spot === 'sign',
      );
    expect(signs({ signs: 'none' })).toHaveLength(0);
    const [few, all] = [signs({ signs: 'few' }), signs({ signs: 'everywhere' })];
    expect(few.length).toBeGreaterThan(8);
    expect(all.length).toBeGreaterThan(few.length * 2);
    for (const { wall } of all) expect(Math.hypot(wall!.x, wall!.z)).toBeCloseTo(1, 1);
  });
  it.each(SETTING_IDS)('%s: a sheet of many things is less crowded and repeats less', (place) => {
    const [before, after] = [{}, { things: sheet }].map((own) => {
      const setting = { ...SETTINGS[place], ...own };
      const course = makeCourse(7, courseFor(WAYS.kart, COURSE_STYLES.race3, setting));
      return buildLand(course, { half: WAYS.kart.half, surface: 'road', setting }).props;
    }) as [Land['props'], Land['props']];
    expect(after.length).toBeLessThan(before.length);
    // Nearly all there is a place for is seen on a lap; a sky has room for only a
    // few landmarks. And what is looked at differs from what came just before it.
    const spots = new Set(before.map(({ cell }) => cell));
    const own = sheet.flatMap(({ spot }, n) => (spots.has(spot as number) ? [n] : []));
    const met = own.filter((n) => after.some(({ thing }) => thing === n));
    expect(met.length).toBeGreaterThan(own.length * 0.7);
    const looked = after.filter(({ cell }) => cell === 2 || cell === 3);
    let again = 0;
    looked.forEach(({ thing }, k) => (again += Number(k > 0 && looked[k - 1]!.thing === thing)));
    expect(again).toBe(0);
  });

  it.each(everywhere)('%s, %s: every rival gets round the lap', (place, id) => {
    const r = start(id, 'race3', place);
    let held = 0;
    let steps = 0;
    run(r, 120, () => {
      r.race.racers.forEach((_, i) => pilot(r.race, r.way, r.ground, r.bodies, i, r.inputs[i]!));
      steps += r.race.racers.length;
      held += r.bodies.filter((b) => b.wall).length;
    });
    expect(r.me.finished).toBe(true);
    expect(r.race.t).toBeGreaterThan(30);
    expect(r.race.t).toBeLessThan(62);
    expect(held / steps).toBeLessThan(0.01);
  });

  it('makes leaning on the edge of a floating track slower than keeping off it', () => {
    const reach = (lean: number) => {
      const r = start('moto', 'race1', 'clouds');
      for (const x of r.race.racers.slice(1)) x.finished = true;
      Object.assign(r.me, { s: 0, x: 0, speed: r.way.top });
      r.inputs[0]!.accel = true;
      run(r, 4, () => (r.inputs[0]!.steer = lean));
      expect(Math.abs(r.me.x)).toBeLessThanOrEqual(r.way.half + SETTINGS.clouds.room);
      return r.me;
    };
    const [leaning, clear] = [reach(1), reach(0)];
    expect(leaning.s).toBeLessThan(clear.s * 0.85);
    // Slower, but never stuck.
    expect(leaning.speed).toBeGreaterThan(WAYS.moto.top * 0.45);
  });
});
