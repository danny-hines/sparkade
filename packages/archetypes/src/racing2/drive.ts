// How racers move in each way of moving, and the rivals that drive them. The
// race around it (grid, laps, places) keeps V1's state, so a race of either
// kind reads the same from outside.
import type { RaceState, RacerInput, RacerState } from '../racing/simulation';
import { seeded } from './course';
import { climbTo, fly, ringAhead, TAKEOFF, THICK, type Ring, type Sky, type Stick } from './flight';
import { EDGE } from './settings';
import { divesFor, swim } from './swim';
import type { Way, WayId } from './ways';

/** What a racer's body is doing, beside where it is on the track. */
export interface Body {
  /** -1 to 1 (a little more with a knee down): how far it is tipped over. */
  lean: number;
  /** Which way it is sliding, or 0, and how much that slide has earned. */
  slide: -1 | 0 | 1;
  charge: number;
  /** Seconds left of the push a slide paid out. */
  turbo: number;
  /** Height above the ground or water, and its speed; time off the ground. */
  y: number;
  vy: number;
  air: number;
  /** Seconds left of a stumble. */
  stumble: number;
  /** How far through a stride, 0 to 1. */
  stride: number;
  /** 0 to 1: how open the throttle has been a moment. */
  thrust: number;
  /** Set for one step when it happens, for the picture to show. */
  landed: number;
  hit: boolean;
  /** The side it is held at the edge of the track on, or 0. */
  wall: -1 | 0 | 1;
  /** 1 on touching it, then fading: how much that still slows it. */
  scrape: number;
  /** The ring it flew through in this step. */
  ring: Ring | null;
  /** A swimmer on its way up out of a dive. */
  rising: boolean;
  /** Seconds left of a ridden animal getting its breath back. */
  winded: number;
}
/** How fast a racer that keeps touching a floating track's edge is dragged down. */
const SCRAPE = 8;
/** Something lying across the path: jump it or go round it. */
export interface Hurdle {
  s: number;
  x: number;
  half: number;
}
export interface Ground {
  hurdles: readonly Hurdle[];
  /** Height of the water under a place on the track, now. */
  water?: (s: number, x: number) => number;
  /** Room past the edge of the track before a racer is stopped, and how much of
   * its speed across it is thrown back with. Left out: `EDGE`, and hardly any. */
  room?: number;
  bounce?: number;
  /** Share of top speed it is dragged towards just after touching the edge. */
  scrape?: number;
  /** What a plane has over the track. */
  sky?: Sky;
  /** What a swimmer leaps through. */
  hoops?: readonly Ring[];
}

/** What goes on legs, its own or an animal's: how it leaps and how long it can
 * sprint. */
export const LEGS: Partial<
  Record<
    WayId,
    {
      jump: number;
      gravity: number;
      /** How high what lies across its path is. */
      hurdle: number;
      /** Breath a sprint costs a second, and what comes back running and not. */
      drain: number;
      rest: readonly [running: number, resting: number];
      /** Length of a stride, standing still and for each unit of speed. */
      stride: readonly [number, number];
      /** Breath a hurdle cleared gives back. */
      clears: number;
      /** Seconds it is spent for when its breath runs out. */
      winded: number;
    }
  >
> = {
  runner: {
    jump: 11.6,
    gravity: 40,
    hurdle: 0.72,
    drain: 0.3,
    rest: [0.13, 0.24],
    stride: [11, 0.11],
    clears: 0,
    winded: 0,
  },
  mount: {
    jump: 13,
    gravity: 33,
    hurdle: 1.05,
    drain: 0.31,
    rest: [0.11, 0.22],
    stride: [12, 0.2],
    clears: 0.12,
    winded: 1.7,
  },
};
/** What a spent animal still manages, as a share of its usual pace. */
const SPENT = 0.86;
/** Gentler over water, so a jet ski hangs off the top of a swell. */
const FLOAT = 24;
/** How hard a bend throws a racer out: V1's figure. */
const THROW = 0.25;
const BURST = 1.1;
const BURST_COST = 0.5;

const clamp = (v: number, low: number, high: number) => (v < low ? low : v > high ? high : v);

export const newBody = (): Body => ({
  lean: 0,
  slide: 0,
  charge: 0,
  turbo: 0,
  y: 0,
  vy: 0,
  air: 0,
  stumble: 0,
  stride: 0,
  thrust: 0,
  landed: 0,
  hit: false,
  wall: 0,
  scrape: 0,
  ring: null,
  rising: false,
  winded: 0,
});
/** A racer's body as the race starts: a plane is in the air already. */
export const bodyFor = (way: Way | null): Body => ({
  ...newBody(),
  ...(way?.id === 'plane' ? { y: TAKEOFF } : {}),
});

/** Rows of hurdles on the straighter parts: some right across, some leaving a
 * way round. */
export function layHurdles(
  seed: number,
  length: number,
  half: number,
  bend: (s: number) => number,
): Hurdle[] {
  const next = seeded(seed * 13 + 3);
  const out: Hurdle[] = [];
  for (let s = 130 + next() * 40; s < length - 90; s += 78 + next() * 85) {
    if (Math.abs(bend(s)) > 0.014) continue;
    const kind = next();
    if (kind < 0.36) out.push({ s, x: 0, half });
    else {
      const side = next() < 0.5 ? -1 : 1;
      out.push({ s, x: side * half * 0.5, half: half * 0.5 });
      // Now and then its other half follows at once: weave, or jump twice.
      if (kind > 0.72) out.push({ s: s + 26, x: -side * half * 0.5, half: half * 0.5 });
    }
  }
  return out;
}

const sideAt = (way: Way, speed: number, hard: boolean) =>
  (hard ? way.hard.side : way.side) * (1 - Math.exp(-Math.abs(speed) / 14));
const throwAt = (way: Way, curve: number, speed: number, hard: boolean) =>
  curve * speed * Math.abs(speed) * THROW * (hard ? way.hard.push : way.push);

/** The fastest a bend can be taken without being carried off the outside. */
export function holdSpeed(way: Way, curve: number, hard: boolean): number {
  const k = Math.abs(curve) * THROW * (hard ? way.hard.push : way.push);
  return k < 1e-6 ? 1e3 : Math.sqrt(((hard ? way.hard.side : way.side) * 0.94) / k);
}

function drive(
  race: RaceState,
  way: Way,
  ground: Ground,
  r: RacerState,
  b: Body,
  input: Stick,
  dt: number,
): void {
  const { track } = race.circuit;
  const curve = track.curvatureAt(r.s);
  // Off the ground with nothing to push against, which a plane never is.
  const flying = way.id !== 'plane' && b.y > 0.1;
  const legs = LEGS[way.id];
  const runs = !!legs;
  const swims = way.id === 'swimmer';
  b.hit = false;
  b.landed = 0;
  r.steerPos += clamp(input.steer - r.steerPos, -11 * dt, 11 * dt);
  b.thrust += ((input.accel ? 1 : 0) - b.thrust) * Math.min(1, dt * 7);

  // --- the hard button: a slide, a knee down, a dug-in turn, or a jump
  let hard = input.drift && !flying;
  if (way.id === 'kart') {
    if (b.slide === 0 && hard && Math.abs(input.steer) > 0.3 && r.speed > 32) {
      b.slide = input.steer > 0 ? 1 : -1;
      b.charge = 0;
    } else if (b.slide !== 0 && (!input.drift || r.speed < 24)) {
      if (b.charge > 0.6) b.turbo = b.charge > 1.3 ? 1.5 : 0.8;
      b.slide = 0;
    }
    hard = b.slide !== 0;
    if (hard) b.charge = Math.min(2, b.charge + dt * (0.75 + 0.45 * input.steer * b.slide));
  }
  if (swims) hard = false;
  if (legs) {
    if (input.drift && !flying && b.vy <= 0 && b.stumble <= 0) {
      b.vy = legs.jump;
      b.y = 0.11;
    }
    hard = false;
  }

  // --- pace
  const off = clamp((Math.abs(r.x) - way.half - 0.3) / (EDGE - 0.6), 0, 1);
  let top = way.top * r.topScale;
  const wantsBurst = runs
    ? input.boost && input.accel && r.boost > 0.02
    : input.boost && r.boost >= BURST_COST && r.boostT <= 0;
  if (legs) {
    // A sprint is held, not fired: it ends when the breath does.
    const can = b.stumble <= 0 && b.winded <= 0 && (r.boostT > 0 || r.boost > 0.16);
    const was = r.boostT > 0;
    r.boostT = wantsBurst && can ? 0.1 : 0;
    if (was && r.boost <= 0.03) b.winded = legs.winded;
    r.boost = clamp(
      r.boost + dt * (r.boostT > 0 ? -legs.drain : legs.rest[input.accel ? 0 : 1]),
      0,
      1,
    );
  } else {
    if (wantsBurst) {
      r.boost -= BURST_COST;
      r.boostT = BURST;
      r.boostDelay = 1.6;
    }
    if (r.boostT <= 0) {
      if (r.boostDelay > 0) r.boostDelay -= dt;
      else r.boost = clamp(r.boost + dt * 0.045, 0, 1);
    }
  }
  if (r.boostT > 0) top = way.burst * (0.5 + r.topScale / 2);
  else if (b.turbo > 0) top = (way.top * 0.4 + way.burst * 0.6) * r.topScale;
  if (!flying) top *= 1 - off * (1 - way.rough);
  if (b.stumble > 0) top *= 0.45;
  if (b.winded > 0) top *= SPENT;
  const pull = way.accel * (r.boostT > 0 || b.turbo > 0 ? 2 : 1);
  // Water and wheels only drive what touches them.
  const grip = flying ? (runs ? 0.4 : 0.15) : 1;
  if (r.speed < top) {
    if (input.accel)
      r.speed = Math.min(
        top,
        r.speed + pull * grip * Math.min(1, (1 - r.speed / top) * 3.4 + 0.06) * dt,
      );
  } else r.speed += (top - r.speed) * Math.min(1, (off > 0.2 ? 3.2 : 1.7) * dt);
  if (!input.accel && !flying) r.speed -= r.speed * way.coast * dt;
  if (input.brake && !flying) r.speed -= way.brake * dt;
  if (hard) r.speed -= r.speed * way.hard.drag * dt;
  if (!flying) r.speed -= clamp(track.gradeAt?.(r.s) ?? 0, -0.15, 0.15) * (runs ? 22 : 36) * dt;
  r.speed = clamp(r.speed, 0, 150);
  r.boostT = Math.max(0, r.boostT - dt);
  b.turbo = Math.max(0, b.turbo - dt);
  b.stumble = Math.max(0, b.stumble - dt);
  b.winded = Math.max(0, b.winded - dt);

  // --- across the track
  // Loose ground takes grip as well as pace, so running wide runs wider.
  const hold = runs ? 1 : 1 - off * 0.5;
  const side = sideAt(way, r.speed, hard) * hold;
  const out = throwAt(way, curve, r.speed, hard);
  if (way.id === 'moto') {
    // It turns by leaning, and a lean takes time: quick to stand up, slower to
    // fall in, and braking stands it up.
    const want = input.steer * (hard ? 1.3 : 1) * (input.brake ? 0.72 : 1);
    const rate = Math.sign(want - b.lean) === -Math.sign(b.lean) ? way.answer * 1.6 : way.answer;
    b.lean += clamp(want - b.lean, -rate * dt, rate * dt);
    r.latV = b.lean * sideAt(way, r.speed, false) * hold - out;
  } else {
    let want = input.steer * side;
    let answer = way.answer;
    if (b.slide !== 0) {
      // In a slide the stick only tightens or widens the line.
      want = b.slide * side * (0.54 + 0.46 * input.steer * b.slide);
      answer = 5;
    }
    if (way.id === 'jetski') want *= 0.28 + 0.72 * b.thrust;
    if (flying) [want, answer] = swims ? [want * 0.7, answer * 0.5] : [want * 0.5, answer * 0.25];
    r.latV += (want - out - r.latV) * Math.min(1, answer * dt);
    b.lean += (r.steerPos * (hard ? 1.25 : 1) - b.lean) * Math.min(1, dt * 6);
  }
  if (b.stumble > 0) r.latV *= 1 - Math.min(1, 4 * dt);
  r.x += r.latV * dt;
  // The edge of a floating track slows a racer only this far, however long it
  // is leant on; any other wall can stop one dead.
  const least = (ground.scrape ?? 1) < 1 ? way.top * ground.scrape! : 0;
  if (b.scrape > 0) {
    b.scrape = Math.max(0, b.scrape - dt * 0.6);
    r.speed -= Math.max(0, r.speed - (least || way.top)) * Math.min(1, SCRAPE * b.scrape * dt);
  }
  const wall = way.half + (ground.room ?? EDGE);
  const held = b.wall;
  b.wall = 0;
  if (Math.abs(r.x) > wall) {
    b.wall = r.x > 0 ? 1 : -1;
    if (ground.scrape && !held) b.scrape = 1;
    r.x = clamp(r.x, -wall, wall);
    // Hitting it hurts more than leaning on it.
    if (r.speed > least)
      r.speed = Math.max(least, r.speed * (1 - clamp((Math.abs(r.latV) - 3) * 0.03, 0, 0.3)));
    r.latV *= -(ground.bounce ?? 0.15);
    if (r.speed > least) r.speed = Math.max(least, r.speed - r.speed * 1.6 * dt);
  }
  r.offroad = off > 0.1;
  r.drifting = hard;

  // --- up and down
  const before = ground.water?.(r.s, r.x) ?? 0;
  r.s += r.speed * dt;
  if (ground.sky) fly(r, b, input.climb ?? 0, ground.sky, track.length, r.speed * dt, dt);
  else if (swims) {
    swim(r, b, input.drift, ground.hoops ?? [], track.length, r.speed * dt, dt);
    b.stride = (b.stride + (Math.max(9, r.speed) * dt) / (14 + r.speed * 0.36)) % 1;
  } else if (ground.water) {
    // `y` is above the water, `vy` against the world: it follows the swell up,
    // and flies when the swell drops away faster than it can fall.
    const rise = (ground.water(r.s, r.x) - before) / Math.max(dt, 1e-6);
    b.vy -= FLOAT * dt;
    const height = b.y + (b.vy - rise) * dt;
    if (height <= 0) {
      if (b.air > 0.16) {
        b.landed = clamp((rise - b.vy) / 16, 0.25, 1);
        // Air pays: each landing banks some of the next burst.
        r.boost = clamp(r.boost + b.air * 0.22, 0, 1);
      }
      b.air = 0;
      b.y = 0;
      b.vy = rise;
    } else {
      b.y = height;
      b.air += dt;
    }
  } else if (b.y > 0 || b.vy > 0) {
    b.vy -= (legs?.gravity ?? 40) * dt;
    b.y += b.vy * dt;
    b.air += dt;
    if (b.y <= 0) {
      b.landed = 0.5;
      b.y = b.vy = b.air = 0;
    }
  }
  if (legs) {
    if (b.y <= 0)
      b.stride = (b.stride + (r.speed * dt) / (legs.stride[0] + r.speed * legs.stride[1])) % 1;
    const at = track.wrap(r.s);
    for (const h of ground.hurdles)
      if (at >= h.s && at - r.speed * dt < h.s && Math.abs(r.x - h.x) < h.half + 0.25) {
        if (b.y >= legs.hurdle * 0.8) {
          r.boost = Math.min(1, r.boost + legs.clears);
          continue;
        }
        b.stumble = 0.55;
        b.hit = true;
        r.speed *= 0.5;
      }
  }
}

/** Gives one step of the race to everyone. */
export function stepWay(
  race: RaceState,
  way: Way,
  ground: Ground,
  bodies: readonly Body[],
  inputs: readonly Stick[],
  dt: number,
): void {
  if (race.over) return;
  if (race.countdown > 0) {
    race.countdown = Math.max(0, race.countdown - dt);
    return;
  }
  race.t += dt;
  race.racers.forEach((r, i) => {
    if (r.finished) return;
    drive(race, way, ground, r, bodies[i]!, inputs[i]!, dt);
    const lap = Math.floor(r.s / race.circuit.track.length);
    if (lap > r.lap) {
      r.lap = lap;
      r.lapTimes.push(race.t - r.lapStartT);
      r.lapStartT = race.t;
    }
    // Pads give a push for free, once each time they are driven onto.
    const at = race.circuit.track.wrap(r.s);
    const on =
      race.circuit.pads.some(
        (p) => at >= p.start && at <= p.start + p.length && Math.abs(r.x) < 2.4,
      ) && bodies[i]!.y < 0.5;
    if (on && !r.padOn && r.boostT <= 0) r.boostT = 0.8;
    r.padOn = on;
    if (r.lap >= race.circuit.laps) {
      r.finished = true;
      r.finishT = race.t;
      r.place = race.finishOrder.length;
      race.finishOrder.push(i);
    }
  });
  const wall = way.half + (ground.room ?? EDGE);
  keepApart(race, way.body, wall, bodies, dt, ground.sky ? THICK : 1);
  race.over = race.racers[0]!.finished || race.t >= race.circuit.timeout;
}

/** How fast each rival may go, `ahead` being how far it is in front of the
 * player: it eases off when well ahead and pushes on a little when behind. Each
 * race of a game is a step harder than the one before. */
export function rivalPace(race: 0 | 1 | 2, scale: number, ahead: number): number {
  return scale * (0.965 + race * 0.0125) * (1 - clamp(ahead / 1100, -0.025, 0.08));
}

/** Racers that overlap push each other aside, and the one behind loses pace. */
export function keepApart(
  race: RaceState,
  [long, wide]: Way['body'],
  wall: number,
  bodies: readonly Body[] | null,
  dt: number,
  tall = 1,
): void {
  const { racers } = race;
  for (let i = 0; i < racers.length; i++)
    for (let j = i + 1; j < racers.length; j++) {
      const [a, b] = [racers[i]!, racers[j]!];
      if (a.finished || b.finished) continue;
      if (bodies && Math.abs(bodies[i]!.y - bodies[j]!.y) > tall) continue;
      const along = a.s - b.s;
      const across = a.x - b.x;
      if (Math.abs(along) >= long || Math.abs(across) >= wide) continue;
      const way = across >= 0 ? 1 : -1;
      const push = (wide - Math.abs(across)) * Math.min(1, dt * 14) * 0.5;
      a.x = clamp(a.x + way * push, -wall, wall);
      b.x = clamp(b.x - way * push, -wall, wall);
      // Sliding into someone stops there, instead of carrying on through them.
      const meet = (b.latV - a.latV) * way;
      if (meet > 0) {
        const stop = way * meet * 0.5 * Math.min(1, dt * 24);
        a.latV += stop;
        b.latV -= stop;
      }
      const [front, back] = along >= 0 ? [a, b] : [b, a];
      // Nose to tail, not side by side: the one behind has to give way.
      if (Math.abs(along) > long * 0.45 && back.speed > front.speed) {
        const bump = (back.speed - front.speed) * Math.min(1, dt * 8);
        back.speed -= bump;
        front.speed += bump * 0.4;
      }
    }
}

/** 1 for the leader: finishers in their order, then by distance covered. */
export function placeOf(race: RaceState, i: number): number {
  const ahead = (a: RacerState, b: RacerState) =>
    a.finished || b.finished
      ? a.finished && b.finished
        ? a.place < b.place
        : a.finished
      : a.s > b.s;
  return 1 + race.racers.filter((r, j) => j !== i && ahead(r, race.racers[i]!)).length;
}

/** Keeps a racer on the track where it is when nobody steers, and lets go of the
 * throttle where it could not be held. */
export function hold(
  race: RaceState,
  way: Way,
  bodies: readonly Body[],
  i: number,
  out: RacerInput,
): void {
  const r = race.racers[i]!;
  const { track } = race.circuit;
  const here = track.curvatureAt(r.s + r.speed * 0.1);
  let sharp = Math.abs(here);
  for (let d = 6; d < 10 + r.speed * 0.7; d += 6)
    sharp = Math.max(sharp, Math.abs(track.curvatureAt(r.s + d)));
  const room = way.half * 0.55;
  const line = clamp(r.x, -room, room);
  const want = clamp((line - (r.x + r.latV * 0.2)) * 2.3, -7, 7);
  const force = throwAt(way, here, r.speed, bodies[i]!.slide !== 0);
  out.steer = clamp((want + force) / Math.max(1, sideAt(way, r.speed, false)), -1, 1);
  if (r.speed > holdSpeed(way, sharp, false) * 0.94) out.accel = false;
}

/** A rival's hands. It has the same buttons as the player and no others. */
export function pilot(
  race: RaceState,
  way: Way,
  ground: Ground,
  bodies: readonly Body[],
  i: number,
  out: Stick,
): void {
  const r = race.racers[i]!;
  const b = bodies[i]!;
  const { track } = race.circuit;
  // How long this one takes to answer, which is how early it must act.
  const lead = {
    kart: 0.08,
    moto: 0.3,
    jetski: 0.34,
    runner: 0.08,
    plane: 0.24,
    mount: 0.16,
    swimmer: 0.24,
  }[way.id];
  const legs = LEGS[way.id];
  const swims = way.id === 'swimmer';
  const here = track.curvatureAt(r.s + r.speed * lead);
  let sharp = 0;
  let limit = 1e3;
  for (let k = 0; k <= 10; k++) {
    const d = (k / 10) * (18 + r.speed * 1.1);
    const c = track.curvatureAt(r.s + d);
    if (Math.abs(c) > Math.abs(sharp)) sharp = c;
    const hold = holdSpeed(way, c, !legs && !swims) * 0.95;
    limit = Math.min(
      limit,
      Math.sqrt(hold * hold + 2 * way.brake * 0.8 * Math.max(0, d - r.speed * 0.15)),
    );
  }
  const spread = ((i * 0.618) % 1) - 0.5;
  const room = way.half - way.body[1] * 0.6;
  let line = clamp(sharp * 90, -0.5, 0.5) * way.half + spread * way.half * 0.75;
  // Round whoever is slower ahead, on the side with more room.
  let close = 1e9;
  for (const [j, o] of race.racers.entries()) {
    const gap = o.s - r.s;
    if (j === i || o.finished || gap <= 0 || gap > 12 + r.speed * 0.4 || gap > close) continue;
    if (Math.abs(o.x - r.x) > way.body[1] * 1.3 || o.speed > r.speed + 3) continue;
    close = gap;
    const by = way.body[1] * 1.45;
    line =
      o.x +
      (o.x > 0 ? -by : by) *
        (Math.abs(r.x - o.x) > 0.5 &&
        Math.sign(r.x - o.x) !== (o.x > 0 ? -1 : 1) &&
        Math.abs(o.x) < room - by
          ? -1
          : 1);
  }
  if (ground.sky) {
    // For the next ring, unless another is in the way: over or under that one.
    const ring = ringAhead(ground.sky, track.wrap(r.s), r.speed, track.length);
    const wants = ring && (i + Math.round(ring.s)) % 4 !== 0;
    let height = 2.4 + i * 1.25;
    if (wants) {
      height = ring.y - 0.75;
      if (close > 20) line = ring.x;
    }
    if (close < 26) height += i % 2 ? 1.9 : -1.9;
    out.climb = climbTo(b, height);
  }
  let jump = false;
  if (swims) {
    // For the next hoop, unless it leaves that one to the others; and now and
    // then a small leap for its own sake.
    const at = track.wrap(r.s);
    let next = 1e9;
    for (const hoop of ground.hoops ?? []) {
      const gap = track.wrap(hoop.s - at);
      if (gap > 6 + r.speed * 1.9 || gap > next || (i + Math.round(hoop.s)) % 4 === 0) continue;
      next = gap;
      if (close > 14) line = hoop.x;
      jump = divesFor(b, hoop, gap, r.speed);
    }
    if (next > 1e8) jump = Math.sin(race.t * 0.9 + i * 1.7) > 0.93 && Math.abs(sharp) < 0.012;
  }
  if (legs) {
    const at = track.wrap(r.s);
    for (const h of ground.hurdles) {
      const gap = h.s - at;
      if (gap < -1 || gap > 46) continue;
      const blocked = Math.abs(line - h.x) < h.half + 0.5;
      // Half of them go round when there is a way round.
      if (blocked && h.half < way.half && (i + Math.round(h.s)) % 2 && gap > 20)
        line = -Math.sign(h.x) * way.half * 0.45;
      if (
        Math.abs(r.x + r.latV * 0.2 - h.x) < h.half + 0.4 &&
        gap > 0 &&
        gap < r.speed * (way.id === 'runner' ? 0.24 + 0.03 * i : 0.2 + 0.035 * i)
      )
        jump = true;
    }
  }
  line = clamp(line, -room, room);
  const slides =
    way.id === 'kart' &&
    r.speed > 40 &&
    Math.abs(sharp) > 0.0075 &&
    Math.abs(here) > (b.slide ? 0.0045 : 0.0065);
  const digs = way.id !== 'kart' && !legs && !swims && r.speed > holdSpeed(way, here, false) * 0.94;
  const hard = slides || digs;
  const loose = way.id === 'jetski' || way.id === 'plane' || swims;
  const want = clamp((line - (r.x + r.latV * lead)) * (loose ? 1.5 : 2.3), -7, 7);
  const force = throwAt(way, here, r.speed, hard || b.slide !== 0);
  let steer = (want + force) / Math.max(1, sideAt(way, r.speed, way.id === 'moto' ? false : hard));
  if (b.slide !== 0) steer = ((steer * b.slide - 0.54) / 0.46) * b.slide;
  if (slides && b.slide === 0) steer = Math.sign(here);
  out.steer = clamp(steer + Math.sin(race.t * 0.8 + i * 2.1) * 0.05, -1, 1);
  out.brake = r.speed > limit + 1 + (i % 3);
  out.accel = !out.brake;
  out.drift = legs || swims ? jump : hard;
  const clear = Math.abs(sharp) < 0.005 && close > 25;
  out.boost = legs
    ? r.boostT > 0
      ? r.boost > (legs.winded ? 0.12 : 0.05)
      : r.boost > 0.8 && close > 6
    : clear && r.boost >= BURST_COST && r.speed > way.top * 0.7;
}
