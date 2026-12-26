// The hangar: the practice flight, the arms, when the player's own ship takes
// the frame's place, and the way into the game.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EngineContext, InputSnapshot } from '@sparkade/engine';
import { LOGICAL_BUTTONS, type LogicalButton, type RuntimeGameSpec } from '@sparkade/shared';
import { ARM_PART_NAMES, TARGET_KINDS, type HangarArt } from '../src/hangar/art';
import { RobotArm, armPose } from '../src/hangar/arms';
import { ARM, BAY, MASTS, RIDE, SIM } from '../src/hangar/layout';
import { createHangar } from '../src/hangar/room';
import { BUMP_S, HangarSim, SIM_BOX, TARGETS, type SimCue } from '../src/hangar/sim';
import {
  CHANGE,
  DOORS_OPENING_S,
  HangarState,
  LIFTOFF,
  flightAway,
  halfAt,
  type HangarHull,
} from '../src/hangar/state';
import { goldenPlatformerSpec, stubEngine } from './platformer2-fixtures';

const DT = 1 / 60;
type Buttons = Partial<Record<LogicalButton, { held?: boolean; pressed?: boolean }>>;
const input = (down: Buttons = {}) =>
  Object.fromEntries(
    LOGICAL_BUTTONS.map((button) => [
      button,
      { held: false, pressed: false, released: false, ...down[button] },
    ]),
  ) as InputSnapshot;
/** The same "random" numbers every time. */
const seeded =
  (seed = 7) =>
  () =>
    (seed = (seed * 16807) % 2147483647) / 2147483647;

describe('the practice flight', () => {
  const fly = (sim: HangarSim, seconds: number, held: Buttons = {}) => {
    const cues: SimCue[] = [];
    for (let step = 0; step < Math.round(seconds / DT); step++)
      cues.push(...sim.step(DT, input(held)));
    return cues;
  };

  it('keeps the ship in its box, whatever is held', () => {
    const sim = new HangarSim(seeded());
    fly(sim, 4, { LEFT: { held: true }, UP: { held: true } });
    expect([sim.x, sim.y]).toEqual([SIM_BOX.left, SIM_BOX.top]);
    fly(sim, 6, { RIGHT: { held: true }, DOWN: { held: true } });
    expect([sim.x, sim.y]).toEqual([SIM_BOX.right, SIM_BOX.bottom]);
  });

  it('pays for what is shot down, and lets go of what leaves the glass', () => {
    const sim = new HangarSim(seeded());
    const cues: SimCue[] = [];
    for (let step = 0; step < 60 * 90; step++) {
      // From side to side, firing all the time.
      const right = Math.floor(step / 90) % 2 === 0;
      cues.push(
        ...sim.step(
          DT,
          input({ Y: { held: true }, LEFT: { held: !right }, RIGHT: { held: right } }),
        ),
      );
      expect(sim.targets.length).toBeLessThan(10);
      for (const { x, y } of sim.targets) {
        expect(x).toBeGreaterThan(0);
        expect(x).toBeLessThan(SIM.w);
        expect(y).toBeLessThan(SIM.h + 20);
      }
    }
    expect(cues.filter((cue) => cue === 'pop').length).toBeGreaterThan(20);
    expect(sim.score).toBeGreaterThan(200);
    expect(sim.shots.length).toBeLessThan(20);
  });

  it('costs nothing to be hit, once in a while at most, and a roll goes through', () => {
    const sim = new HangarSim(seeded());
    const inTheWay = () => {
      sim.targets.length = 0;
      sim.targets.push({
        id: 1,
        kind: 'rock',
        x: sim.x,
        y: sim.y,
        hp: 3,
        t: 0,
        phase: 0,
        vx: 0,
        hitT: 9,
        dodged: false,
      });
    };
    inTheWay();
    expect(sim.step(DT, input())).toEqual(['bump']);
    expect(sim.score).toBe(0);
    inTheWay();
    expect(sim.step(DT, input())).toEqual([]);
    fly(sim, BUMP_S);

    sim.step(DT, input({ RIGHT: { held: true, pressed: true } }));
    sim.step(DT, input());
    expect(sim.step(DT, input({ RIGHT: { held: true, pressed: true } }))).toContain('roll');
    inTheWay();
    expect(sim.step(DT, input())).toContain('dodge');
    expect(sim.score).toBe(TARGETS.rock.points);
    // Once for each.
    expect(sim.step(DT, input())).not.toContain('dodge');
  });

  it('knows what the player has tried, for the hints', () => {
    const sim = new HangarSim(seeded());
    fly(sim, 1);
    expect(sim.learned).toEqual({ move: false, fire: false, roll: false });
    fly(sim, 1, { LEFT: { held: true }, Y: { held: true } });
    expect(sim.learned).toEqual({ move: true, fire: true, roll: false });
  });
});

describe('a robot arm', () => {
  it('stays in one piece wherever it reaches', () => {
    for (const mast of MASTS)
      for (let x = 170; x <= 343; x += 9)
        for (let y = 20; y <= 236; y += 12) {
          const pose = armPose(mast, 120, { x, y });
          const long = (a: { x: number; y: number }, b: { x: number; y: number }) =>
            Math.hypot(a.x - b.x, a.y - b.y);
          expect(long(pose.shoulder, pose.elbow)).toBeCloseTo(ARM.upper, 4);
          expect(long(pose.elbow, pose.wrist)).toBeCloseTo(ARM.fore, 4);
          expect(long(pose.wrist, pose.tip)).toBeCloseTo(ARM.torch, 4);
        }
  });

  it('rides its mast, welds on its own half of the ship, and moves without a jump', () => {
    const spots = Array.from({ length: 40 }, (_, n) => ({
      x: BAY.x + (n % 2 ? 1 : -1) * (8 + n),
      y: 60 + n * 4,
    }));
    for (const which of [0, 1] as const) {
      const arm = new RobotArm(which, seeded(3 + which));
      let before = { ...arm.tip };
      let welds = 0;
      for (let step = 0; step < 60 * 40; step++) {
        const was = arm.task;
        arm.step(DT, spots);
        if (arm.task === 'weld' && was !== 'weld') {
          welds++;
          expect((arm.tip.x - BAY.x) * arm.mast.side).toBeLessThan(8);
        }
        expect(Math.hypot(arm.tip.x - before.x, arm.tip.y - before.y)).toBeLessThan(6);
        expect(arm.ride).toBeGreaterThanOrEqual(RIDE.top);
        expect(arm.ride).toBeLessThanOrEqual(RIDE.bottom);
        before = { ...arm.tip };
      }
      expect(welds).toBeGreaterThan(8);
    }
  });
});

const hull = (half: number, top: number): HangarHull => ({
  top,
  spots: Array.from({ length: 40 }, (_, n) => ({
    x: BAY.x + (n % 2 ? half : -half),
    y: top + ((BAY.foot - top) * n) / 39,
  })),
});
const FRAME = hull(60, 40);
const SHIP = hull(40, 50);

function run(state: HangarState, seconds: number, held: Buttons = {}) {
  const kinds: string[] = [];
  for (let step = 0; step < Math.round(seconds / DT); step++)
    for (const cue of state.step(DT, input(held))) if (cue.from === 'hangar') kinds.push(cue.kind);
  return kinds;
}
const news = (id: string, picture = true) => ({
  id,
  label: id,
  picture: picture ? ({} as CanvasImageSource) : null,
  width: 10,
  height: 10,
});

describe('the ship in the hangar', () => {
  it('takes the place of the frame from its foot up, once', () => {
    const state = new HangarState(FRAME, seeded());
    run(state, 5);
    expect(state.built).toBe(0);
    state.showShip(SHIP);
    let before = 0;
    const kinds: string[] = [];
    for (let step = 0; step < 60 * (CHANGE.end + 0.1); step++) {
      kinds.push(...run(state, DT));
      expect(state.built).toBeGreaterThanOrEqual(before);
      before = state.built;
    }
    expect(state.ship).toBe('whole');
    expect(kinds.filter((kind) => kind === 'changed')).toHaveLength(1);
    // Announced again by a retry: nothing to see.
    state.showShip(FRAME);
    expect(run(state, 6)).toEqual([]);
    expect(state.ship).toBe('whole');
  });

  it('lets a player who comes in late see the frame first', () => {
    const state = new HangarState(FRAME, seeded());
    state.showShip(SHIP);
    state.flyShip();
    expect(run(state, 3.5)).toEqual([]);
    expect(run(state, 8)).toEqual(['gather', 'changed', 'ownShip']);
    expect(state.flying).toBe('own');
  });

  it('is flown on the monitor only after it stands there', () => {
    const state = new HangarState(FRAME, seeded());
    run(state, 5);
    state.showShip(SHIP);
    run(state, 1);
    state.flyShip();
    expect(state.flying).toBe('trainer');
    run(state, CHANGE.end + 1);
    expect(state.flying).toBe('own');
  });

  it('gives the arms the edge of the wider hull to follow', () => {
    expect(halfAt(FRAME, 120)).toBe(60);
    expect(halfAt(SHIP, 120)).toBe(40);
    expect(halfAt(SHIP, 10)).toBe(6);
  });
});

describe('the way into the game', () => {
  const A = { A: { held: true, pressed: true } };

  it('opens after the change, not in the middle of it', () => {
    const state = new HangarState(FRAME, seeded());
    run(state, 5);
    state.showShip(SHIP);
    run(state, 1);
    state.openDoors();
    expect(state.ready).toBe(true);
    expect(state.status).toBe('All systems go');
    run(state, 1);
    expect(state.doors).toBe('shut');
    expect(run(state, CHANGE.end)).toContain('doors');
  });

  it('is entered with A once the button is lit, and only once', () => {
    const state = new HangarState(FRAME, seeded());
    state.showShip(SHIP);
    run(state, 10);
    expect(run(state, 0.2, A)).toEqual([]);
    state.openDoors();
    // Hammering the button as the doors begin to open does nothing yet.
    expect(run(state, 0.5, A)).toEqual(['doors']);
    run(state, DOORS_OPENING_S);
    expect(run(state, LIFTOFF.end + 1, A)).toEqual(['ignite', 'away', 'gone']);
    expect(run(state, 2, A)).toEqual([]);
  });

  it('needs no ship: one that did not load holds nobody back', () => {
    const state = new HangarState(FRAME, seeded());
    state.openDoors();
    run(state, DOORS_OPENING_S + 0.1);
    expect(run(state, LIFTOFF.end - LIFTOFF.close + 0.1, A)).toEqual(['ignite', 'gone']);
  });

  it('says when only the first level is ready, and keeps later words off it', () => {
    const state = new HangarState(FRAME, seeded());
    state.openDoors({ finishing: true });
    state.setStatus('Painting');
    expect(state.status).toBe('Level 1 is ready');
    state.openDoors();
    expect(state.status).toBe('All systems go');
  });

  it('is flown from the pad to far away without a jump', () => {
    let before = flightAway(0, 180);
    expect(before.scale).toBe(1);
    for (let t = 0; t <= LIFTOFF.close; t += DT) {
      const at = flightAway(t, 180);
      expect(Math.hypot(at.x - before.x, at.y - before.y)).toBeLessThan(4);
      expect(at.scale).toBeLessThanOrEqual(before.scale);
      before = at;
    }
    expect(before.scale).toBeLessThan(0.06);
  });
});

describe('the news monitor', () => {
  it('shows each piece once as news, and goes round what it has when there is none', () => {
    const state = new HangarState(FRAME, seeded());
    for (const id of ['cast', 'music', 'cast', 'boss']) state.addNews(news(id, id !== 'music'));
    expect(state.madeCount).toBe(3);
    const shown: string[] = [];
    for (let step = 0; step < 60 * 30; step++) {
      run(state, DT);
      const id = state.news?.id;
      if (id && shown.at(-1) !== id) shown.push(id);
    }
    expect(shown.slice(0, 3)).toEqual(['cast', 'music', 'boss']);
    expect(shown.slice(3)).toContain('cast');
    // Nothing to see of the music, so it is not shown again.
    expect(shown.slice(3)).not.toContain('music');
  });

  it('counts what was made before the player came in, but does not announce it', () => {
    const state = new HangarState(FRAME, seeded());
    state.addNews(news('cast'), true);
    state.addNews(news('boss'), true);
    expect(run(state, 3)).toEqual([]);
    expect(state.madeCount).toBe(2);
    expect(state.news?.id).toBe('cast');
  });

  it('shows how long the build has taken, whenever the player came in', () => {
    const state = new HangarState(FRAME, seeded());
    state.setBuildTime(42);
    state.setBuildTime(12);
    run(state, 2);
    expect(state.buildS).toBeCloseTo(44, 1);
    state.openDoors();
    run(state, 5);
    state.setBuildTime(300);
    expect(state.buildS).toBeCloseTo(44, 1);
  });
});

describe('the room itself', () => {
  /** A canvas that takes any drawing: these tests have none. */
  const canvas = () => {
    const size = { width: 1, height: 1 };
    const context: unknown = new Proxy(
      {},
      {
        get: (_target, key) =>
          key === 'getImageData' || key === 'createImageData'
            ? (...box: number[]) => {
                const [width, height] = box.slice(-2) as [number, number];
                return { data: new Uint8ClampedArray(width * height * 4).fill(255), width, height };
              }
            : key === 'measureText'
              ? () => ({ width: 8 })
              : key === 'createRadialGradient' || key === 'createLinearGradient'
                ? () => ({ addColorStop: () => undefined })
                : () => undefined,
        set: () => true,
      },
    );
    return Object.assign(size, { getContext: () => context });
  };
  beforeEach(() => void vi.stubGlobal('document', { createElement: canvas }));
  afterEach(() => void vi.unstubAllGlobals());

  const picture = (width = 60, height = 90) => ({
    image: canvas() as unknown as CanvasImageSource,
    width,
    height,
  });
  const art = (): HangarArt => ({
    bay: picture(1024, 600),
    sky: picture(242, 420),
    desk: { ...picture(1024, 376), top: 112 },
    range: picture(268, 456),
    frame: picture(292, 396),
    arm: Object.fromEntries(
      ARM_PART_NAMES.map((name) => [name, { ...picture(), joint: [4, 4] }]),
    ) as unknown as HangarArt['arm'],
    targets: Object.fromEntries(
      TARGET_KINDS.map((kind) => [kind, picture(36, 36)]),
    ) as HangarArt['targets'],
    trainer: { image: picture(432, 72).image, frameWidth: 48, frameHeight: 72 },
  });
  const engine = () => {
    const stub = stubEngine(goldenPlatformerSpec());
    const ctx = (canvas().getContext as () => CanvasRenderingContext2D)();
    return Object.assign(stub, {
      renderer: {
        ctx,
        rect: () => undefined,
        text: () => undefined,
        textWidth: (words: string) => words.length * 8,
        relabel: (words: string) => words,
      },
    }) as unknown as EngineContext;
  };

  it('plays from the bare frame to the player’s own game', () => {
    const onEnter = vi.fn();
    const open = vi.fn();
    const room = createHangar({ art: art(), onEnter, select: { label: 'Build list', open } });
    const game = room.archetype.create(engine(), room.spec as unknown as RuntimeGameSpec);
    game.start();
    const play = (seconds: number, held: Buttons = {}) => {
      for (let step = 0; step < seconds * 60; step++) {
        game.update(DT, input(held));
        game.render();
        game.renderHud?.();
      }
    };
    play(5, { Y: { held: true } });
    game.update(DT, input({ SELECT: { held: true, pressed: true } }));
    expect(open).toHaveBeenCalledTimes(1);
    room.state.setGame({ title: 'Lampfall Squadron', accent: '#ffcc00' });
    room.state.addNews(news('cast'));
    room.showShip(picture(375, 480));
    play(CHANGE.end + 1);
    room.flyShip({ image: picture().image, frameWidth: 94, frameHeight: 140 });
    play(2);
    expect(room.state.flying).toBe('own');
    room.state.openDoors();
    play(DOORS_OPENING_S + 0.5);
    expect(onEnter).not.toHaveBeenCalled();
    play(0.1, { A: { held: true, pressed: true } });
    play(LIFTOFF.end + 0.5);
    expect(onEnter).toHaveBeenCalledTimes(1);
    game.dispose();
  });

  it('makes do with the flight pictures when the ship never came by itself', () => {
    const room = createHangar({ art: art(), onEnter: () => undefined });
    room.flyShip({ image: picture().image, frameWidth: 94, frameHeight: 140 });
    run(room.state, 12);
    expect(room.state.ship).toBe('whole');
    expect(room.state.flying).toBe('own');
  });
});
