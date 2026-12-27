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
import { layHurdles, newBody, pilot, rivalPace, stepWay, type Ground } from '../src/racing2/drive';
import { buildLand, type Land } from '../src/racing2/land';
import { VERTEX_BYTES, type Mesh, type RingMesh } from '../src/racing2/mesh';
import { SETTING_IDS, SETTINGS, type SettingId } from '../src/racing2/settings';
import {
  craftView,
  HOVER_SHEET,
  onCraft,
  type CraftSheet,
  type CraftView,
} from '../src/racing2/sheet';
import { SWELL, swellAt } from '../src/racing2/water';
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
  const bodies = race.racers.map(newBody);
  const inputs = race.racers.map(() => ({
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
    hurdles:
      id === 'runner' ? layHurdles(7, track.length, way.half, (s) => track.curvatureAt(s)) : [],
    room: setting.room,
    bounce: setting.bounce,
    scrape: setting.scrape,
    ...(way.surface === 'water' ? { water } : {}),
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

  it.each(everywhere)('%s, %s: nothing stands where anyone races', (place, id) => {
    const way = WAYS[id];
    const setting = SETTINGS[place];
    const course = makeCourse(7, courseFor(way, COURSE_STYLES.race3, setting));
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
