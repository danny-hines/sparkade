// One race of the V2 racer in 3D: the course, everyone on it, what they throw
// up behind them, and the eye that follows the player. The cup around it, with
// its titles, sounds and scores, is game.ts. Any ride can race in any place; the
// hover racers keep V1's own rules.
import { drawText, type InputSnapshot } from '@sparkade/engine';
import { INTERNAL_HEIGHT as H, INTERNAL_WIDTH as W, type Racing2Ride } from '@sparkade/shared';
import {
  aiInputFor,
  createRaceFor,
  PLAYER_INDEX,
  stepRace,
  type RaceState,
} from '../racing/simulation';
import { RACE_CIRCUITS, type RaceCircuit } from '../racing/track';
import { COURSE_STYLES, courseFor, makeCourse, seeded, type Course } from './course';
import {
  LEGS,
  hold,
  keepApart,
  layHurdles,
  bodyFor,
  pilot,
  placeOf,
  rivalPace,
  stepWay,
  type Body,
  type Ground,
  type Hurdle,
} from './drive';
import { Effects } from './effects';
import { ceilingOf, layRings, RING, type Stick } from './flight';
import { buildLand, type Land } from './land';
import type { Place } from './mesh';
import { RacingScene, type CraftPose, type Post, type SceneArt, type Speck } from './scene';
import { STRIDES } from './sheet';
import { PLAIN_WATER, SETTINGS, type Setting, type SettingId } from './settings';
import { FULL, HOOP, layHoops, wouldClear } from './swim';
import { SWELL, swellAt } from './water';
import { WAYS, type Way, type WayId } from './ways';

export interface RaceOptions {
  seed: number;
  /** Which of the three it is, 0 first: each is longer, tighter and faster. */
  level: 0 | 1 | 2;
  ride: Racing2Ride | WayId;
  place: SettingId;
  /** The player's racer drives itself. */
  autopilot?: boolean;
  /** How fast each rival is against the player, in grid order. */
  scales?: readonly number[];
  /** Each racer's colour on the little map, the player's first. */
  colors?: readonly string[];
  /** The race before, whose graphics are used again. With the same course it is
   * that race run again. */
  after?: Race;
  /** A drive on a track that is laid already: no count, no end, and nobody else
   * on it while `alone` (../test-track, ./bonus-lap.ts). */
  practice?: { course: Course; land: Land; scene: RacingScene };
  width?: number;
  height?: number;
}
/** What happened to the player in the last step that wants a sound. */
export type Cue =
  | 'count'
  | 'go'
  | 'lap'
  | 'last'
  | 'boost'
  | 'push'
  | 'ring'
  | 'jump'
  | 'splash'
  | 'hit'
  | 'scrape'
  | 'place';

/** A race nobody can finish still ends. */
const TIMEOUT = 420;
/** The most lugs of a tyre that ever pass in a second. Really it would be
 * hundreds, which at 60 pictures a second look like any speed, or like rolling
 * backwards; this many can still be followed at the Pi 3's 45. */
const LUGS_A_SECOND = 19;
const COUNTDOWN = 3;
/** How fast each rival is unless the game says otherwise. */
export const RIVAL_SCALES = [1, 0.99, 0.975, 0.96] as const;
/** Each racer's colour on the little map unless the game says otherwise. */
export const COLORS: readonly string[] = ['#ffb02e', '#5a93ff', '#3fa86a', '#f2f0e6', '#ff4fe8'];
const ORDINAL = ['1ST', '2ND', '3RD', '4TH', '5TH'];
const HOVER_CAMERA: Way['camera'] = {
  back: 9.4,
  up: 4.1,
  ahead: 15,
  aim: 1.5,
  focal: 390,
  rush: 300,
  tip: 1,
};
const SHADE: Record<WayId | 'hover', readonly [number, number]> = {
  hover: [1.7, 2.3],
  kart: [1.6, 1.7],
  moto: [0.75, 1.7],
  jetski: [1, 1.9],
  runner: [0.6, 0.55],
  plane: [2, 1.7],
  mount: [0.95, 1.7],
  swimmer: [0.9, 1.9],
};
/** Those that carry nothing that goes over pads on the ground. */
const PADLESS: ReadonlyArray<Racing2Ride | WayId> = ['runner', 'plane', 'mount', 'swimmer'];
/** Those that leave the ground, or the water, by themselves. */
const LEAPS: readonly WayId[] = ['runner', 'mount', 'swimmer'];
/** Where the stick leaps, or takes a swimmer down for one: the hand that steers
 * is on it already, and L is out of reach on a cabinet. L and R do it as well. */
export const LEAPS_ON: Partial<Record<Racing2Ride | WayId, 'UP' | 'DOWN'>> = {
  runner: 'UP',
  mount: 'UP',
  swimmer: 'DOWN',
};
const DUST = [1.25, 0.95, 0.95] as const;

/** Writes with a dark edge on both sides: white numbers must be read over white
 * clouds. */
const shadowedOn =
  (ctx: CanvasRenderingContext2D) =>
  (
    text: string,
    x: number,
    y: number,
    color: string,
    scale: number,
    align: 'left' | 'right' | 'center' = 'left',
  ): void => {
    for (const by of [scale, -scale / 2])
      drawText(ctx, text, x + by, y + by, '#120a20', { scale, align });
    drawText(ctx, text, x, y, color, { scale, align });
  };

export class Race {
  readonly course: Course;
  land: Land;
  readonly scene: RacingScene;
  readonly race: RaceState;
  way: Way | null;
  readonly bodies: Body[];
  readonly effects: Effects;
  autopilot: boolean;
  /** The player's racer keeps itself on the track while it is not steered. */
  guided = false;
  /** Only the player is on the track. */
  alone = false;
  /** Small things over the track that are none of a race's own. */
  extra: readonly Speck[] = [];
  cues: Cue[] = [];
  private colors: readonly string[];
  /** What flows on the track, where anything does. */
  private liquid = PLAIN_WATER;
  private wasBurst = false;
  private wasPlace = 5;
  private scraped = 0;
  private ground!: Ground;
  private posts: Array<Hurdle & { kind: 'buoy' | 'hurdle' }> = [];
  private camera: Way['camera'];
  /** Where the eye is on its way to being where `camera` has it. */
  private seat: Pick<Way['camera'], 'back' | 'up' | 'ahead' | 'aim'>;
  private inputs: Stick[];
  private t = 0;
  private camX = 1.4;
  private camY = 0;
  private focal = 390;
  private roll = 0;
  private lean: number[] = [];
  private yaw: number[] = [];
  /** How far each racer's wheels have rolled, in lugs of their tread. */
  private spin: number[] = [];
  private outline: Array<{ x: number; y: number }>;
  private boostHeld = false;
  private jumpHeld = false;
  private jumpFor = 0;
  private due = 0;
  /** Which race of three this is, for how hard the rivals try. */
  private level: 0 | 1 | 2;

  constructor(
    art: SceneArt,
    private options: RaceOptions,
  ) {
    const { ride, place, level, seed, after, practice } = options;
    const way = ride === 'hover' ? null : WAYS[ride];
    this.way = way;
    this.level = level;
    this.camera = way?.camera ?? HOVER_CAMERA;
    this.seat = { ...this.camera };
    this.focal = this.camera.focal;
    this.autopilot = options.autopilot ?? false;
    this.colors = options.colors ?? COLORS;
    const setting: Setting = {
      ...SETTINGS[place],
      ...art.light,
      ...(art.ownWater ? { water: SETTINGS.land.water } : {}),
      ...(art.city ? { city: art.city } : {}),
      ...(art.things ? { things: art.things.list } : {}),
      ...(art.liquid ? { liquid: art.liquid } : {}),
    };
    const again = after?.options.seed === seed && after.options.level === level;
    if (practice) {
      this.course = practice.course;
      this.land = practice.land;
      this.scene = practice.scene;
    } else if (again) {
      this.course = after.course;
      this.land = after.land;
      this.scene = after.scene;
    } else {
      const style = Object.values(COURSE_STYLES)[level]!;
      this.course = makeCourse(
        seed,
        way || place !== 'land' ? courseFor(way, style, setting) : style,
      );
      this.land = buildLand(this.course, {
        half: way?.half ?? 4,
        surface: way?.surface ?? 'road',
        setting,
        sky: art.bodies,
      });
      if (after) (this.scene = after.scene).enter(this.land, art);
      else this.scene = new RacingScene(this.land, art, options.width, options.height);
    }
    this.effects = new Effects(this.land);
    const { track } = this.course;
    const next = seeded(seed + 99);
    const pads = PADLESS.includes(ride)
      ? []
      : [0, 1, 2].map((k) => {
          let s = 150 + (k * track.length) / 3 + next() * 120;
          while (Math.abs(track.curvatureAt(s + 20)) > 0.004 && s < track.length - 80) s += 12;
          return { start: s, length: 45 };
        });
    const base = RACE_CIRCUITS[0]!;
    const circuit: RaceCircuit = {
      ...base,
      id: `racing2-${seed}`,
      track,
      pads,
      pickups: [],
      boostMode: 'pads',
      laps: practice ? 1e6 : 3,
      timeout: practice ? Infinity : TIMEOUT,
      aiScales: [1, ...(options.scales ?? RIVAL_SCALES)],
      discipline: 'hover',
    };
    delete circuit.fork;
    delete circuit.ramps;
    this.race = createRaceFor(circuit, practice ? 0 : COUNTDOWN);
    // Count from the line, not from each grid slot: otherwise the last car on
    // the grid reads as first until everyone passes the first gate.
    for (const r of this.race.racers) r.gateS = 0;
    if (way) {
      // The grid of V1 is spaced for hover racers: close it up, or open it out.
      for (const [i, r] of this.race.racers.entries()) {
        r.s = i ? -((i - 1) * way.body[0] * 1.5) : -4 * way.body[0] * 1.5 - 2;
        r.x = (i % 2 ? -1 : 1) * way.half * 0.42;
      }
      this.race.racers[PLAYER_INDEX]!.boost = LEGS[way.id] ? 1 : 0.6;
    }
    this.bodies = this.race.racers.map(() => bodyFor(way));
    this.equip(setting);
    if (this.ground.sky) this.camY = this.follow(this.bodies[PLAYER_INDEX]!.y);
    this.inputs = this.race.racers.map(() => ({
      steer: 0,
      accel: false,
      brake: false,
      boost: false,
      drift: false,
    }));
    this.lean = this.race.racers.map(() => 0);
    this.yaw = this.race.racers.map(() => 0);
    this.spin = this.race.racers.map((_, i) => i * 0.37);
    const pts = track.outline(90);
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    const [lx, hx, ly, hy] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const k = 58 / Math.max(hx - lx, hy - ly);
    this.outline = pts.map((p) => ({ x: (p.x - lx) * k, y: (p.y - ly) * k }));
  }

  /** What this ride meets on this land. */
  private equip(setting: Setting): void {
    const { way, course } = this;
    const { track } = course;
    this.liquid = setting.liquid ?? PLAIN_WATER;
    const hurdles =
      way && LEGS[way.id]
        ? layHurdles(course.seed, track.length, way.half, (s) => track.curvatureAt(s))
        : [];
    this.ground = {
      hurdles,
      room: setting.room,
      bounce: setting.bounce,
      scrape: setting.scrape,
      ...(this.land.surface === 'water'
        ? { water: (s: number, x: number) => this.waterAt(s, x) }
        : {}),
      ...(way?.id === 'plane' ? { sky: this.skyOver(setting, way) } : {}),
      ...(way?.id === 'swimmer' ? { hoops: layHoops(course, way.half, this.level) } : {}),
    };
    this.posts = hurdles.map((h) => ({ ...h, kind: 'hurdle' }));
    // A river in the air has its own lit edges.
    if (way?.surface === 'water' && setting.kind !== 'floating')
      for (let s = 4; s < track.length; s += 15)
        for (const side of [-1, 1])
          this.posts.push({ s, x: side * (way.half + 0.7), half: 0.5, kind: 'buoy' });
  }

  /** What is over the track for planes: a ceiling, and rings for a push. */
  private skyOver(setting: Setting, way: Way) {
    const { course } = this;
    const ceiling = ceilingOf(course, setting);
    return { ceiling, rings: layRings(course, way.half, ceiling, this.level) };
  }
  /** How much higher the eye is for a racer this high. */
  private follow(y: number): number {
    return y * (this.camera.follow?.[0] ?? 0.35);
  }

  /** The same drive goes on over other land laid along the same course, in the
   * same ride or another. */
  onto(land: Land, setting: Setting, ride?: Racing2Ride): void {
    this.land = land;
    this.effects.land = land;
    if (ride) {
      const way = ride === 'hover' ? null : WAYS[ride];
      this.way = way;
      this.camera = way?.camera ?? HOVER_CAMERA;
      this.bodies.splice(0, this.bodies.length, ...this.race.racers.map(() => bodyFor(way)));
      const me = this.race.racers[PLAYER_INDEX]!;
      me.boost = ride === 'runner' ? 1 : Math.max(me.boost, 0.6);
      if (PADLESS.includes(ride)) this.race.circuit.pads = [];
    }
    this.equip(setting);
  }

  /** Nothing stands on the track between two places along the lap. */
  clear(from: number, to: number): void {
    const { track } = this.course;
    const free = ({ s }: { s: number }) => track.wrap(s - from) > to - from;
    const { hurdles, sky, hoops } = this.ground;
    this.ground = {
      ...this.ground,
      hurdles: hurdles.filter(free),
      ...(sky ? { sky: { ...sky, rings: sky.rings.filter(free) } } : {}),
      ...(hoops ? { hoops: hoops.filter(free) } : {}),
    };
    this.posts = this.posts.filter(free);
    this.race.circuit.pads = this.race.circuit.pads.filter(({ start }) => free({ s: start }));
  }

  private waterAt(s: number, x: number): number {
    const p = this.land.at(s, x, 0);
    return swellAt(p.x, p.z, this.t, SWELL) * this.land.swell(x);
  }

  /** A place over the track, or over the water on it as that is now. */
  spot(s: number, x: number, up: number): Place {
    return this.land.at(s, x, up + (this.ground.water ? this.waterAt(s, x) : 0));
  }

  /** Where the player stands, 1 being first. */
  get place(): number {
    return placeOf(this.race, PLAYER_INDEX);
  }
  get length(): number {
    return this.course.track.length;
  }
  /** What is over the track for a plane; nothing for any other ride. */
  get sky(): Ground['sky'] {
    return this.ground.sky;
  }
  /** Whether the player holds the throttle. */
  get driving(): boolean {
    return this.inputs[PLAYER_INDEX]!.accel;
  }

  update(dt: number, input: InputSnapshot): void {
    const { race, way } = this;
    const legs = way && LEGS[way.id];
    const before = {
      count: Math.ceil(race.countdown),
      lap: race.racers[PLAYER_INDEX]!.lap,
      turbo: this.bodies[PLAYER_INDEX]!.turbo,
      y: this.bodies[PLAYER_INDEX]!.y,
    };
    const held = (b: keyof InputSnapshot) => input[b].held;
    race.racers.forEach((_, i) => {
      if (way) pilot(race, way, this.ground, this.bodies, i, this.inputs[i]!);
      else aiInputFor(race, i, this.inputs[i]!);
    });
    if (!this.autopilot) {
      const mine = this.inputs[PLAYER_INDEX]!;
      const stick = way && LEAPS_ON[way.id];
      const hard = held('L') || held('R') || (!!stick && held(stick));
      mine.steer = (held('RIGHT') ? 1 : 0) - (held('LEFT') ? 1 : 0);
      mine.accel = held('B');
      mine.brake = held('Y');
      mine.boost = held('A') && (!!legs || !this.boostHeld);
      mine.drift = hard;
      mine.climb = (held('UP') ? 1 : 0) - (held('DOWN') ? 1 : 0);
      if (this.guided && way && !mine.steer) hold(race, way, this.bodies, PLAYER_INDEX, mine);
      if (legs) {
        // A jump pressed a moment early still counts.
        this.jumpFor = hard && !this.jumpHeld ? 0.13 : Math.max(0, this.jumpFor - dt);
        mine.drift = this.jumpFor > 0;
        if (this.bodies[PLAYER_INDEX]!.vy > 0) this.jumpFor = 0;
      }
      this.jumpHeld = hard;
      this.boostHeld = held('A');
    }
    this.keepClose();
    // Time moves first: the water the racers ride is the water about to be drawn.
    this.t += dt;
    if (way) stepWay(race, way, this.ground, this.bodies, this.inputs, dt);
    else {
      stepRace(race, this.inputs, dt);
      // V1 lets its narrower craft overlap; these are wider than that.
      const wall = this.land.whole ? this.land.deck - 1.1 : 6.4;
      if (race.countdown <= 0 && !race.over) keepApart(race, [4.4, 2.8], wall, null, dt);
      race.racers.forEach((r, i) => {
        // V1's own wall stands further out than a ribbon in the air reaches.
        this.bodies[i]!.wall = 0;
        if (Math.abs(r.x) <= wall) return;
        this.bodies[i]!.wall = r.x > 0 ? 1 : -1;
        r.x = Math.sign(r.x) * wall;
        if (r.latV * r.x > 0) r.latV *= -0.5;
        r.speed -= r.speed * 0.5 * dt;
      });
    }
    const me = race.racers[PLAYER_INDEX]!;
    const mine = this.bodies[PLAYER_INDEX]!;
    const near = (v: number, to: number, rate: number) => v + (to - v) * Math.min(1, dt * rate);
    const { camera, seat } = this;
    for (const k of ['back', 'up', 'ahead', 'aim'] as const)
      seat[k] = near(seat[k], camera[k], 2.5);
    this.camX = near(this.camX, me.x * 0.82, 7);
    const rushing = me.boostT > 0 || mine.turbo > 0;
    this.focal = near(
      this.focal,
      rushing ? camera.rush : camera.focal - (me.speed / (way?.top ?? 80)) * 30,
      4,
    );
    const bend = this.course.track.curvatureAt(me.s + 10);
    const most = way ? 0.16 : 0.09;
    const tipped = way
      ? mine.lean * 0.042 * camera.tip + bend * me.speed * 0.02
      : bend * me.speed * 0.045 + me.steerPos * 0.025;
    this.roll = near(this.roll, Math.max(-most, Math.min(most, tipped)), 4);
    if (this.ground.water)
      this.camY = near(
        this.camY,
        this.waterAt(me.s, me.x) * 0.8 + mine.y * (mine.y < 0 ? 0.25 : 0.5),
        8,
      );
    else this.camY = near(this.camY, this.follow(mine.y), camera.follow ? 6 : 9);
    race.racers.forEach((r, i) => {
      const curve = this.course.track.curvatureAt(r.s) * r.speed * 0.16;
      const b = this.bodies[i]!;
      const across = r.latV / Math.max(12, r.speed);
      const [lean, yaw] = !way
        ? [(r.steerPos * 0.5 + curve) * 0.75, r.steerPos * 0.22]
        : way.id === 'kart'
          ? [-r.steerPos * 0.035 - b.slide * 0.05, r.steerPos * 0.11 + b.slide * 0.46]
          : way.id === 'moto'
            ? [b.lean * 0.66, b.lean * 0.17]
            : way.id === 'jetski'
              ? [b.lean * 0.34, b.lean * (r.drifting ? 0.36 : 0.22)]
              : way.id === 'plane'
                ? [b.lean * 0.58 + curve * 0.3, b.lean * 0.16]
                : way.id === 'mount'
                  ? [b.lean * 0.13 + curve * 0.14, b.lean * 0.2]
                  : way.id === 'swimmer'
                    ? [b.lean * 0.3, b.lean * 0.27]
                    : [across * 0.5 + curve * 0.12, across * 0.9];
      this.lean[i] = near(this.lean[i]!, lean, way ? 11 : 8);
      this.yaw[i] = near(this.yaw[i]!, yaw, 7);
      const fast = Math.abs(r.speed) / (way?.top ?? 80);
      this.spin[i] = this.spin[i]! + (LUGS_A_SECOND * fast * dt) / (fast + 0.3);
    });
    if (way) this.trails(way, dt);
    if (this.land.whole) this.rubs();
    this.effects.update(dt);
    this.listen(before, dt);
  }

  private listen(
    before: { count: number; lap: number; turbo: number; y: number },
    dt: number,
  ): void {
    const { race, cues } = this;
    cues.length = 0;
    const me = race.racers[PLAYER_INDEX]!;
    const body = this.bodies[PLAYER_INDEX]!;
    const count = Math.ceil(race.countdown);
    if (count !== before.count) cues.push(count ? 'count' : 'go');
    if (count) return;
    if (me.lap !== before.lap && !me.finished)
      cues.push(me.lap === race.circuit.laps - 1 ? 'last' : 'lap');
    const burst = me.boostT > 0;
    if (burst && !this.wasBurst) cues.push('boost');
    this.wasBurst = burst;
    if (body.ring) cues.push('ring');
    else if (body.turbo > before.turbo) cues.push('push');
    if (this.way && LEAPS.includes(this.way.id) && body.y > 0.1 && before.y <= 0.1)
      cues.push('jump');
    if (body.landed > 0.3 && this.ground.water) cues.push('splash');
    if (body.hit) cues.push('hit');
    this.scraped = Math.max(0, this.scraped - dt);
    if (body.wall && me.speed > 15 && !this.scraped) {
      cues.push('scrape');
      this.scraped = 0.35;
    }
    const { place } = this;
    // The field is still sorting itself out at first.
    if (place !== this.wasPlace && race.t > 4) cues.push('place');
    this.wasPlace = place;
  }

  /** Rivals ease off when well ahead of the player and push on when behind, so
   * there is someone to race all lap. Each keeps its own pace within that. */
  private keepClose(): void {
    const { race } = this;
    const me = race.racers[PLAYER_INDEX]!;
    race.racers.forEach((r, i) => {
      if (i === PLAYER_INDEX) return;
      const ahead = r.s - me.s - (2 - i) * 12;
      if (this.way) {
        r.topScale = rivalPace(this.level, race.circuit.aiScales[i]!, ahead);
        return;
      }
      r.topScale = race.circuit.aiScales[i]! * (1 - Math.max(-0.05, Math.min(0.09, ahead / 1100)));
    });
  }

  /** Sparks off the lit edge of a floating track. */
  private rubs(): void {
    const me = this.race.racers[PLAYER_INDEX]!;
    this.race.racers.forEach((r, i) => {
      const { wall } = this.bodies[i]!;
      if (!wall || r.speed < 8 || Math.abs(r.s - me.s - 30) > 40) return;
      const edge = wall * (this.land.deck - 0.2);
      for (let k = 0; k < 3; k++)
        this.effects.puff(r.s, edge, this.ground.water ? 1.3 : 0.4, r.speed, {
          cell: 'spark',
          from: [0, 0, k * 0.6 - 0.6],
          go: [-wall * (2 + k * 2), 3 + k, 0.8],
          size: 0.75,
          life: 0.3,
          color: [2, 1.5, 0.9],
          alpha: 1,
          fall: 13,
          glow: true,
          loose: 1,
        });
    });
  }

  /** Smoke, sparks, dust, spray and wakes for whoever is near the player. */
  private trails(way: Way, dt: number): void {
    const { race, effects, bodies } = this;
    if (race.countdown > 0) return;
    this.due += dt;
    // At most every thirtieth of a second, however fast the game runs.
    const now = this.due >= 1 / 30;
    if (now) this.due = 0;
    const me = race.racers[PLAYER_INDEX]!;
    if (now && this.ground.water && this.liquid.glow > 0.5 && effects.specks.length < 60) {
      const { foam } = this.liquid;
      // Embers rise off what is molten, all over what lies ahead.
      effects.puff(
        me.s + 8 + Math.random() * 52,
        (Math.random() * 2 - 1) * this.land.deck,
        this.ground.water(me.s, 0),
        0,
        {
          cell: 'spark',
          from: [0, 0.3, 0],
          go: [0, 3.4, 0],
          size: 0.42,
          life: 1.5,
          color: foam,
          alpha: 0.95,
          fall: -0.6,
          glow: true,
          loose: 0.9,
        },
      );
    }
    race.racers.forEach((r, i) => {
      const gap = r.s - me.s;
      if (gap < -4 || gap > 70) return;
      const b = bodies[i]!;
      const water = this.ground.water?.(r.s, r.x) ?? 0;
      const puff = (p: Parameters<Effects['puff']>[4]) =>
        effects.puff(r.s, r.x, water + b.y, r.speed, p);
      const down = b.y < 0.12;
      const fast = r.speed / way.top;
      if (way.id === 'jetski') {
        const { foam, glow, thick } = this.liquid;
        const thrown = (k: number) => [foam[0] * k, foam[1] * k, foam[2] * k] as const;
        const shines = glow > 0.5 ? { glow: true } : {};
        effects.line(`wake${i}`, down && r.speed > 12, r.s - 1.4, r.x, 0.5, {
          cell: 'foam',
          color: thrown(1),
          alpha: 0.8 - thick * 0.25,
          life: 1,
          grow: 1.5,
          step: 2.6,
        });
        if (now && down && fast > 0.25) {
          puff({
            cell: 'spray',
            from: [0, 0.2, -2],
            go: [0, 3.1 * fast, 0.62],
            size: 0.5 + 0.35 * fast,
            grow: 2.2,
            life: 0.3,
            color: thrown(1),
            ...shines,
            alpha: 0.7,
            fall: 9,
          });
          const out = Math.sign(b.lean);
          if (Math.abs(b.lean) > 0.45)
            puff({
              cell: 'spray',
              from: [-out * 0.75, 0.15, -1],
              go: [-out * 8, r.drifting ? 4.6 : 2.6, 0.74],
              size: r.drifting ? 1.15 : 0.7,
              grow: 3,
              life: 0.42,
              color: thrown(1.02),
              ...shines,
              alpha: 0.9,
              fall: 14,
            });
        }
        if (b.landed)
          for (const side of [-1, -0.5, 0.5, 1])
            puff({
              cell: 'spray',
              from: [side * 0.7, 0.3, 0.3],
              go: [side * 6.5 * b.landed, 5.5 * b.landed, 0.86],
              size: 1 + b.landed,
              grow: 4,
              life: 0.5,
              color: thrown(1.06),
              ...shines,
              alpha: 0.95,
              fall: 15,
              loose: 0.3,
            });
        return;
      }
      if (way.id === 'swimmer') return this.wash(i, now, dt);
      if (way.id === 'kart') {
        const slides = b.slide !== 0;
        for (const side of [-1, 1])
          effects.line(
            `tyre${i}${side}`,
            slides && !r.offroad,
            r.s - 0.9,
            r.x + side * 0.95,
            0.17,
            { cell: 'mark', color: [0.09, 0.07, 0.11], alpha: 0.72, life: 2.4, grow: 0, step: 1.6 },
          );
        if (now && slides) {
          for (const side of [-1, 1])
            puff({
              cell: Math.random() < 0.5 ? 'puff' : 'cloud',
              from: [side * 0.98, 0.25, -1.1],
              go: [-b.slide * 3, 1.5, 0.7],
              size: 0.55,
              grow: 2.6,
              life: 0.42,
              color: [1.15, 1.1, 1.15],
              alpha: 0.5,
            });
          if (b.charge > 0.6) {
            const color = b.charge > 1.3 ? ([2, 1, 0.3] as const) : ([0.5, 1.4, 2] as const);
            for (const side of [-1, 1])
              puff({
                cell: 'spark',
                from: [side * 0.98, 0.12, -1.15],
                go: [side * 2.5, 3.4, 0.86],
                size: 0.62,
                life: 0.22,
                color,
                alpha: 1,
                fall: 12,
                glow: true,
              });
          }
        }
      }
      if (way.id === 'moto' && now && Math.abs(b.lean) > 1.08 && r.speed > 35) {
        const side = Math.sign(b.lean);
        for (let k = 0; k < 2; k++)
          puff({
            cell: 'spark',
            from: [side * 0.95, 0.1, -0.2],
            go: [side * 1.5, 3, 0.7],
            size: 0.42,
            life: 0.26,
            color: [2, 1.3, 0.5],
            alpha: 1,
            fall: 14,
            glow: true,
            loose: 0.8,
          });
      }
      if (LEGS[way.id]) {
        // An animal throws up more, and from wider apart; so large a puff starts
        // higher, or the ground would cut it off flat.
        const [heavy, apart, up] = way.id === 'mount' ? [2.4, 2.6, 0.45] : [1, 1, 0];
        const step =
          Math.floor(b.stride * 2) !== Math.floor((b.stride - (r.speed * dt) / 16 + 1) * 2) % 2;
        if (down && step && fast > 0.4)
          puff({
            cell: 'puff',
            from: [(b.stride < 0.5 ? -1 : 1) * 0.14 * apart, 0.1 + up, -0.1 * heavy * apart],
            go: [0, 0.9 + up * 4, 0.55],
            size: (0.24 + (r.boostT > 0 ? 0.16 : 0)) * heavy,
            grow: 1.4 * heavy,
            life: 0.34,
            color: DUST,
            alpha: 0.6,
          });
        if (b.landed)
          for (const side of [-1, 1])
            puff({
              cell: 'cloud',
              from: [side * 0.2 * apart, 0.12 + up, 0],
              go: [side * 2 * heavy, 0.8 * heavy + up * 3, 0.7],
              size: 0.42 * heavy,
              grow: 1.8 * heavy,
              life: 0.34,
              color: DUST,
              alpha: 0.6,
            });
        if (b.hit)
          for (let k = 0; k < 6; k++)
            puff({
              cell: k % 2 ? 'puff' : 'cloud',
              from: [(k - 2.5) * 0.25, 0.6, 0.3],
              go: [(k - 2.5) * 1.8, 2, 0.8],
              size: 0.5,
              grow: 2,
              life: 0.45,
              color: [1.3, 1.2, 1.1],
              alpha: 0.8,
              fall: 5,
            });
        return;
      }
      if (way.id === 'plane') {
        // Vapour off the wingtips while they work hard, and light where a ring was.
        for (const side of [-1, 1])
          effects.line(
            `tip${i}${side}`,
            fast > 0.5 && (r.drifting || r.boostT > 0 || b.turbo > 0 || Math.abs(b.vy) > 9),
            r.s - 0.6,
            r.x + side * 1.7 * Math.cos(this.lean[i]!),
            0.12,
            {
              cell: 'foam',
              color: [1.3, 1.3, 1.35],
              alpha: 0.38,
              life: 0.45,
              grow: 0.12,
              step: 2.4,
            },
            b.y + 0.55 - side * 1.7 * Math.sin(this.lean[i]!),
          );
        if (b.ring) this.through(b.ring, r.speed);
        return;
      }
      if (now && r.offroad && fast > 0.2)
        puff({
          cell: 'cloud',
          from: [(Math.random() - 0.5) * way.body[1], 0.25, -1.1],
          go: [0, 2.2, 0.68],
          size: 0.7,
          grow: 3,
          life: 0.45,
          color: DUST,
          alpha: 0.6,
        });
    });
  }

  /** What a swimmer does to the water: a wake, the wave at its shoulders, a
   * burst where it leaves and where it falls, and little to see of it under. */
  private wash(i: number, now: boolean, dt: number): void {
    const { effects, way } = this;
    const r = this.race.racers[i]!;
    const b = this.bodies[i]!;
    const { foam, glow, thick } = this.liquid;
    const water = this.ground.water?.(r.s, r.x) ?? 0;
    const thrown = (k: number) => [foam[0] * k, foam[1] * k, foam[2] * k] as const;
    const shines = glow > 0.5 ? { glow: true } : {};
    const puff = (p: Parameters<Effects['puff']>[4]) =>
      effects.puff(r.s, r.x, water, r.speed, { ...shines, ...p });
    const fast = r.speed / way!.top;
    const [out, deep] = [b.y > 0.15, b.y < -0.75];
    const style = { cell: 'foam', color: thrown(1), life: 0.9, step: 2.6 } as const;
    effects.line(`wake${i}`, !out && !deep && r.speed > 10, r.s - 1.9, r.x, 0.42, {
      ...style,
      alpha: 0.72 - thick * 0.25,
      grow: 1.7,
    });
    effects.line(`under${i}`, deep && r.speed > 10, r.s - 1.2, r.x, 0.3, {
      ...style,
      alpha: 0.34,
      grow: 0.7,
    });
    if (now && !out && !deep && fast > 0.2)
      for (const side of [-1, 1])
        puff({
          cell: 'spray',
          from: [side * 0.62, 0.02, 0.5],
          go: [side * (2.2 + 2 * fast), 1.5 * fast, 0.62],
          size: 0.4 + 0.42 * fast,
          grow: 1.6,
          life: 0.32,
          color: thrown(1.04),
          alpha: 0.7,
          fall: 7,
        });
    // The tail comes round once a stroke.
    if (now && !out && !deep && r.boostT > 0)
      puff({
        cell: 'spray',
        from: [0, 0.1, -2.2],
        go: [0, 4.4, 0.55],
        size: 1,
        grow: 3,
        life: 0.36,
        color: thrown(1.04),
        alpha: 0.85,
        fall: 13,
      });
    const left = b.air > 0 && b.air <= dt * 1.5;
    if (left || b.landed) {
      const hard = left ? Math.min(1, b.vy / 13) : b.landed;
      for (const side of [-1, -0.5, 0, 0.5, 1])
        puff({
          cell: 'spray',
          from: [side * 0.8, 0.2, left ? -0.6 : 0.6],
          go: [side * 6 * hard, (left ? 6 : 7.5) * hard, left ? 0.5 : 0.82],
          size: 0.9 + 1.1 * hard,
          grow: 4.2,
          life: 0.55,
          color: thrown(1.06),
          alpha: 0.95,
          fall: 15,
          loose: 0.3,
        });
    }
    // Water runs off it in the air.
    if (now && out)
      puff({
        cell: 'spray',
        from: [(Math.random() - 0.5) * 0.9, b.y - 0.1, -1],
        go: [0, 0.4, 0.86],
        size: 0.42,
        grow: 0.8,
        life: 0.38,
        color: thrown(1.06),
        alpha: 0.75,
        fall: 13,
      });
    if (b.ring) this.through(b.ring, r.speed);
  }

  /** Light flies off a ring that was just gone through. */
  private through(ring: { s: number; x: number; y: number }, speed: number): void {
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      this.effects.puff(ring.s, ring.x, ring.y, speed, {
        cell: 'spark',
        from: [Math.cos(a) * 2, Math.sin(a) * 2, 0],
        go: [Math.cos(a) * 7, Math.sin(a) * 7, 0.55],
        size: 0.95,
        life: 0.4,
        color: [2, 1.6, 0.6],
        alpha: 1,
        glow: true,
        loose: 0.3,
      });
    }
  }

  private poses(): CraftPose[] {
    const { race, land, course, way, bodies } = this;
    const me = race.racers[PLAYER_INDEX]!;
    const { back } = this.seat;
    const racers = this.alone ? race.racers.slice(0, 1) : race.racers;
    return racers.map((r, i) => {
      const f = land.frame(r.s);
      const b = bodies[i]!;
      const p = land.at(r.s, r.x, 0);
      let grade = course.track.gradeAt(r.s);
      let roll = this.lean[i]!;
      let lift = way ? b.y : 0.72 + Math.sin(this.t * 3.1 + i * 2) * 0.05;
      if (this.ground.water) {
        p.y += this.waterAt(r.s, r.x);
        // The hull pitches with the water under it, and in the air noses up.
        const rise =
          b.y > 0.1
            ? b.vy / Math.max(20, r.speed)
            : (this.waterAt(r.s + 1.5, r.x) - this.waterAt(r.s - 1.5, r.x)) / 3;
        grade += rise * 0.8;
        roll -= (this.waterAt(r.s, r.x + 0.8) - this.waterAt(r.s, r.x - 0.8)) / 1.6;
      }
      // Its nose shows where it is going more than the slope of its way there does.
      if (way?.id === 'plane') {
        grade += (b.vy / 13) * 0.42;
        lift += Math.sin(this.t * 2.7 + i * 2) * 0.07;
      }
      // Rough ground shakes what rolls on it.
      if (way && !LEGS[way.id] && way.id !== 'plane' && !this.ground.water && r.offroad)
        lift += Math.abs(Math.sin(this.t * 41 + i)) * 0.1 * Math.min(1, r.speed / 30);
      const step = Math.floor(b.stride * STRIDES) % STRIDES;
      let frame = 0;
      if (way && LEGS[way.id]) {
        if (b.stumble > 0) frame = STRIDES + 1;
        else if (b.y > 0.1) frame = STRIDES;
        else if (r.speed < 2) frame = way.id === 'mount' ? STRIDES + 2 : 2;
        else frame = step;
      } else if (way?.id === 'swimmer') {
        // Out of the water nose up, over the top, and nose down back in; a dive
        // begins as that ends.
        if (b.rising || (b.air > 0 && b.vy > 3.5)) frame = STRIDES;
        else if (b.air > 0 && b.vy > -4) frame = STRIDES + 1;
        else if (b.air > 0 || b.vy < -2.2) frame = STRIDES + 2;
        else frame = step;
      }
      return {
        ...p,
        fx: f.fx,
        fz: f.fz,
        rx: f.rx,
        rz: f.rz,
        grade,
        bank: f.bank,
        yaw: this.yaw[i]!,
        roll,
        cell: i,
        burn: r.boostT > 0 || b.turbo > 0 ? 1 : Math.min(0.5, r.speed / 170),
        idle: !way || way.id === 'plane',
        lift,
        hang: way?.id === 'kart' ? r.steerPos : b.lean,
        frame,
        shade: SHADE[way?.id ?? 'hover'],
        spin: this.spin[i]!,
        // Going fast it runs together a little.
        tread: 1 - 0.3 * Math.min(1, Math.abs(r.speed) / (way?.top ?? 80)),
        seen:
          i === PLAYER_INDEX
            ? 1
            : Math.max(0, Math.min(1, ((r.s - me.s + back) / back - 0.34) / 0.3)),
        ...(way?.id === 'swimmer'
          ? {
              water: {
                level: -lift,
                tilt: Math.sin(this.lean[i]!),
                wash: Math.min(1, (r.speed / way.top) * 1.1),
              },
            }
          : {}),
      };
    });
  }

  /** The rings ahead, as they are drawn now: the next one brightest. */
  private rings(): Speck[] {
    const { sky, hoops } = this.ground;
    const all = sky?.rings ?? hoops;
    if (!all) return [];
    const { track } = this.course;
    const me = this.race.racers[PLAYER_INDEX]!;
    const at = track.wrap(me.s);
    const mine = this.bodies[PLAYER_INDEX]!;
    const seen = all
      .map((ring) => {
        const on = track.wrap(ring.s - at);
        return { ring, gap: on > track.length / 2 ? on - track.length : on };
      })
      .filter(({ gap }) => gap > -this.seat.back && gap < 300)
      .sort((a, b) => a.gap - b.gap);
    const first = seen.find(({ gap }) => gap > 0)?.ring;
    return seen.map(({ ring, gap }) => {
      const near = Math.min(1, (300 - gap) / 60);
      let beat = ring === first ? 1.18 + Math.sin(this.t * 9) * 0.18 : 0.92;
      // White hot while a leap begun now would go through it.
      if (hoops && ring === first && wouldClear(mine, ring, me.x, gap, me.speed)) beat = 1.95;
      return {
        ...this.land.at(ring.s, ring.x, ring.y),
        size: hoops ? HOOP.size : RING.size,
        cell: 'ring',
        tint: [beat, beat, beat, near],
      };
    });
  }

  /** What stands along the track near the player, where it stands now. */
  private standing(from: number): Post[] {
    const { track } = this.course;
    const here = track.wrap(from + this.seat.back);
    const out: Post[] = [];
    for (const post of this.posts) {
      let gap = post.s - here;
      if (gap < -track.length / 2) gap += track.length;
      if (gap < -this.seat.back || gap > (post.kind === 'buoy' ? 150 : 190)) continue;
      if (post.kind === 'buoy') {
        const p = this.land.at(post.s, post.x, -0.25 + this.waterAt(post.s, post.x));
        out.push({ ...p, w: 1.25, h: 1.25, cell: 'buoy' });
        continue;
      }
      const parts = Math.max(1, Math.round((post.half * 2) / 2.4));
      const w = (post.half * 2) / parts;
      for (let k = 0; k < parts; k++)
        out.push({
          ...this.land.at(post.s, post.x - post.half + w * (k + 0.5), 0),
          w,
          h: (this.way && LEGS[this.way.id]?.hurdle) || 0.72,
          cell: 'hurdle',
        });
    }
    return out;
  }

  /** Draws the 3D picture on `scene.canvas`: from behind the player, or, given
   * the seconds of `flight` so far, flying along the course ahead. */
  render(flight?: number): void {
    const me = this.race.racers[PLAYER_INDEX]!;
    const { land, camera, seat, camY } = this;
    const from = flight === undefined ? me.s - seat.back : me.s + 60 + flight * 42;
    const aim = seat.aim + camY * (camera.follow?.[1] ?? 0.6);
    const [eye, look] =
      flight === undefined
        ? [
            land.at(from, this.camX, seat.up + camY),
            land.at(me.s + seat.ahead, this.camX * 0.72, aim),
          ]
        : [
            land.at(from, Math.sin(flight * 0.4) * 1.5, camera.up + 1.3),
            land.at(from + camera.ahead * 2, 0, camera.aim),
          ];
    const high = this.ground.water ? SWELL : 0;
    this.scene.render(
      {
        eye,
        look,
        roll: flight === undefined ? this.roll : 0,
        focal: flight === undefined ? this.focal : camera.focal,
      },
      from,
      this.poses(),
      this.race.circuit.pads,
      this.t,
      {
        specks: [...this.effects.specks, ...this.extra, ...this.rings()],
        posts: this.standing(from),
        bands: this.effects.bands(high ? (p) => swellAt(p.x, p.z, this.t, high) : undefined),
        high,
      },
    );
  }

  /** Lets time pass for what moves by itself, while nobody races. */
  idle(dt: number): void {
    this.t += dt;
    this.effects.update(dt);
  }

  /** Place, lap, speed, boost and the little map, on a 512 x 300 canvas. */
  drawHud(ctx: CanvasRenderingContext2D): void {
    const { race } = this;
    const me = race.racers[PLAYER_INDEX]!;
    const { place } = this;
    const shadowed = shadowedOn(ctx);
    shadowed(ORDINAL[place - 1] ?? '', 12, 10, place === 1 ? '#ffd45e' : '#ffffff', 4);
    shadowed(`LAP ${Math.min(3, me.lap + 1)}/3`, 14, 46, '#ffffff', 1);
    this.drawDash(ctx);
    // The lap, small.
    const [ox, oy] = [W - 74, 12];
    ctx.lineJoin = 'round';
    for (const [width, color] of [
      [5, 'rgba(18,10,32,0.7)'],
      [2, '#ffffff'],
    ] as const) {
      ctx.lineWidth = width;
      ctx.strokeStyle = color;
      ctx.beginPath();
      this.outline.forEach((p, i) =>
        i ? ctx.lineTo(ox + p.x, oy + p.y) : ctx.moveTo(ox + p.x, oy + p.y),
      );
      ctx.stroke();
    }
    for (let i = race.racers.length - 1; i >= 0; i--) {
      const at =
        this.outline[
          Math.floor(
            (race.circuit.track.wrap(race.racers[i]!.s) / race.circuit.track.length) * 90,
          ) % 90
        ]!;
      const size = i === 0 ? 6 : 4;
      ctx.fillStyle = '#120a20';
      ctx.fillRect(ox + at.x - size / 2 - 1, oy + at.y - size / 2 - 1, size + 2, size + 2);
      ctx.fillStyle = this.colors[i] ?? '#ffffff';
      ctx.fillRect(ox + at.x - size / 2, oy + at.y - size / 2, size, size);
    }
    if (race.countdown > 0)
      shadowed(`${Math.ceil(race.countdown)}`, W / 2, 96, '#ffd45e', 8, 'center');
    else if (race.t < 0.9) shadowed('GO!', W / 2, 96, '#5ef0ff', 8, 'center');
    const lapped = race.t - me.lapStartT;
    if (me.lap === race.circuit.laps - 1 && lapped < 2 && Math.floor(lapped * 6) % 3)
      shadowed('LAST LAP', W / 2, 62, '#ffd45e', 3, 'center');
  }

  /** Speed and boost, along the foot of the screen. */
  drawDash(ctx: CanvasRenderingContext2D): void {
    const me = this.race.racers[PLAYER_INDEX]!;
    const mine = this.bodies[PLAYER_INDEX]!;
    const { way } = this;
    const shadowed = shadowedOn(ctx);
    const bar = (x: number, y: number, w: number, fill: number, color: string) => {
      ctx.fillStyle = 'rgba(18,10,32,0.6)';
      ctx.fillRect(x, y, w, 8);
      ctx.fillStyle = color;
      ctx.fillRect(x + 1, y + 1, (w - 2) * Math.max(0, Math.min(1, fill)), 6);
    };
    shadowed(
      `${Math.round(Math.abs(me.speed) * (way?.kmh ?? 3.4))}`,
      W - 14,
      H - 36,
      '#ffffff',
      3,
      'right',
    );
    shadowed('KM/H', W - 14, H - 11, '#cfc6e8', 1, 'right');
    const legs = way && LEGS[way.id];
    if (legs)
      bar(
        12,
        H - 20,
        88,
        me.boost,
        me.boostT > 0 ? '#ffffff' : me.boost > 0.3 && !mine.winded ? '#7dff9a' : '#ff8a5e',
      );
    // Boost: one bar per burst banked.
    else
      for (let k = 0; k < 2; k++) {
        const fill = me.boost * 2 - k;
        bar(
          12 + k * 46,
          H - 20,
          42,
          fill,
          me.boostT > 0 ? '#ffffff' : fill >= 1 ? '#5ef0ff' : '#7a6cc0',
        );
      }
    shadowed(legs ? 'BREATH' : 'BOOST', 13, H - 32, '#cfc6e8', 1);
    if (way?.id === 'swimmer' && mine.charge > 0)
      bar(W / 2 - 30, H - 16, 60, mine.charge / FULL, mine.charge < FULL ? '#5ef0ff' : '#ffb02e');
    if (mine.slide)
      bar(
        W / 2 - 30,
        H - 16,
        60,
        mine.charge / 1.3,
        mine.charge > 1.3 ? '#ffb02e' : mine.charge > 0.6 ? '#5ef0ff' : '#cfc6e8',
      );
  }

  dispose(): void {
    this.scene.dispose();
  }
}
