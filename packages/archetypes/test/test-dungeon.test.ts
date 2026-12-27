// The test dungeon: its rooms can be walked in both kinds of the adventure, the
// game takes the workshop's place in order, and the gate leads out of it once.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EngineContext, GameInstance, InputSnapshot } from '@sparkade/engine';
import {
  LOGICAL_BUTTONS,
  type Adventure2Idea,
  type LogicalButton,
  type RuntimeGameSpec,
} from '@sparkade/shared';
import { findHookWay } from '../src/adventure2/hook-solve';
import type { Picture as AnyPicture } from '../src/test-dungeon/art';
import { findWay } from '../src/adventure2/solve';
import { ROOM_W, T } from '../src/adventure2/tiles';
import { createTestDungeon, type DungeonGame } from '../src/test-dungeon/dungeon';
import {
  DROP,
  HALL,
  STORE,
  YARD,
  packOf,
  testDungeonKey,
  testDungeonRooms,
} from '../src/test-dungeon/rooms';
import {
  BEAM,
  CARD,
  CHANGES,
  DungeonState,
  PIECES,
  type DungeonCue,
} from '../src/test-dungeon/state';
import { HINT_WIDTH, hintFor } from '../src/test-dungeon/status';
import { goldenPlatformerSpec, stubEngine } from './platformer2-fixtures';

const DT = 1 / 60;
const picture = () => ({ width: 8, height: 8 }) as unknown as AnyPicture;

/** Runs it for so many seconds: when each thing happened first. */
function run(
  state: DungeonState,
  seconds: number,
  where: Partial<{ calm: boolean; inHall: boolean }> = {},
): Partial<Record<DungeonCue, number>> {
  const at: Partial<Record<DungeonCue, number>> = {};
  for (let n = 0; n < seconds * 60; n++)
    for (const cue of state.step(DT, { calm: true, inHall: true, ...where })) at[cue] ??= state.t;
  return at;
}

describe('what happens in the test dungeon', () => {
  it('turns into the game a piece at a time, whatever was finished first', () => {
    const state = new DungeonState();
    for (const change of [...CHANGES].reverse()) state.offer(change);
    state.open();
    const at = run(state, 30);
    const order = Object.entries(at)
      .sort(([, a], [, b]) => a - b)
      .map(([cue]) => cue);
    expect(order).toEqual(['gear', 'rooms', 'hero', 'changed', 'guardian', 'foe1', 'foe2', 'gate']);
    // The workshop was seen first.
    expect(at.gear).toBeGreaterThanOrEqual(3);
    expect(at.changed! - at.hero!).toBeCloseTo(BEAM.grow, 1);
  });

  it('waits for the player to stand still, and shows the guardian only to one who is there', () => {
    const state = new DungeonState();
    state.offer('gear');
    state.offer('guardian');
    expect(run(state, 10, { calm: false })).toEqual({});
    expect(Object.keys(run(state, 10, { inHall: false }))).toEqual(['gear']);
    expect(Object.keys(run(state, 1))).toEqual(['guardian']);
  });

  it('opens the gate only once the game can be played', () => {
    const state = new DungeonState();
    for (const change of CHANGES) state.offer(change);
    expect(run(state, 60).gate).toBeUndefined();
    state.open();
    expect(run(state, 1).gate).toBeDefined();
    expect(state.doing).toMatch(/ready/);
  });

  it('opens it all the same when a part never came, or the player never stood still', () => {
    const lost = new DungeonState();
    lost.offer('gear');
    run(lost, 10);
    lost.open();
    expect(run(lost, 4).gate).toBeUndefined();
    expect(run(lost, 2).gate).toBeDefined();
    const busy = new DungeonState();
    for (const change of CHANGES) busy.offer(change);
    busy.open();
    expect(run(busy, 9, { calm: false }).gate).toBeDefined();
  });

  it('shows one card at a time, and none for what is old', () => {
    const state = new DungeonState();
    run(state, 1);
    state.arrive('gear', picture());
    state.arrive('area1', picture());
    state.arrive('area2', picture(), true);
    expect(state.settled('area2')).toBe(true);
    expect(state.pieces.area1!.at! - state.pieces.gear!.at!).toBeCloseTo(CARD.shows, 5);
    expect(run(state, 0.1).card).toBeDefined();
    expect(state.settled('gear')).toBe(false);
    run(state, CARD.shows + CARD.goes);
    expect([state.settled('gear'), state.settled('area1')]).toEqual([true, false]);
    state.catchUp();
    expect(state.settled('area1')).toBe(true);
  });

  it('says what is still being painted, and stops the clock when it is done', () => {
    const state = new DungeonState();
    state.setStatus('Dreaming up the design');
    expect(state.doing).toBe('Dreaming up the design');
    state.setPainting();
    for (const piece of PIECES) if (piece !== 'hero') state.arrive(piece, null, true);
    expect(state.doing).toBe('Painting your hero');
    // Painted, but not stepped in yet: that is not told.
    state.offer('hero');
    expect(state.doing).toBe('Last checks');
    state.setBuildTime(30);
    state.setBuildTime(12);
    run(state, 2);
    expect(state.buildS).toBeCloseTo(32, 1);
    state.open();
    run(state, 5);
    expect(state.buildS).toBeCloseTo(32, 1);
  });

  it('calls the areas by their names once they have some', () => {
    const state = new DungeonState();
    expect(state.nameOf('area2')).toBe('Area 2');
    state.setAreas(['The Stacks', 'The Galleries', 'The Rotunda', 'The Crab']);
    expect(state.nameOf('area2')).toBe('The Galleries');
  });
});

describe('the rooms of the test dungeon', () => {
  const [hook, worlds] = [testDungeonRooms('hook'), testDungeonRooms('worlds')];
  const both = [hook, worlds];

  it('are whole, and their doors meet', () => {
    for (const rooms of both)
      for (const [ix, { worlds, doors, start }] of rooms.entries()) {
        for (const rows of worlds) {
          expect(rows).toHaveLength(16);
          for (const row of rows) expect(row).toMatch(/^[.#~]{32}$/);
        }
        expect(worlds[0]![start.y]![start.x]).toBe('.');
        for (const { to } of doors)
          if (to >= 0) expect(rooms[to]!.doors.some((back) => back.to === ix)).toBe(true);
      }
  });

  it('are painted over again when their walls change, and only then', () => {
    expect(testDungeonKey('hook')).toBe(testDungeonKey('hook'));
    expect(testDungeonKey('hook')).not.toBe(testDungeonKey('worlds'));
    // The workshop's one floor serves both kinds.
    expect(hook.map(({ worlds }) => worlds[0])).toEqual(worlds.map((room) => room.worlds[0]));
  });

  it('are crossed with the hook, to every door and both cogs, and back', () => {
    const throws = (ix: number, to: Parameters<typeof findHookWay>[1]['to'], from?: object) =>
      findHookWay(hook[ix]!, { tool: true, to, ...(from ? { from: from as never } : {}) })?.throws;
    expect(throws(HALL, { door: 0 })).toBe(1);
    // Nobody is stuck at the gate while it is shut.
    expect(throws(HALL, { door: 2 }, { x: 15, y: 2 })).toBe(1);
    expect(throws(DROP, { door: 1 })).toBeGreaterThan(2);
    expect(throws(DROP, { x: 21, y: 3 })).toBeGreaterThan(0);
    // On from the cog, and home by the yard and the store.
    expect(throws(DROP, { door: 1 }, { x: 21, y: 3 })).toBeDefined();
    expect(throws(STORE, { x: 2, y: 8 })).toBe(2);
    expect(
      findHookWay(hook[STORE]!, { hooking: false, tool: true, to: { x: 2, y: 8 } }),
    ).toBeNull();
  });

  it('are crossed by the blueprint, to every door and both cogs, and back', () => {
    const crossings = (ix: number, to: Parameters<typeof findWay>[1]['to'], from?: object) =>
      findWay(worlds[ix]!, { tool: true, to, ...(from ? { from: from as never } : {}) })?.crossings;
    expect(crossings(HALL, { door: 0 })).toBe(1);
    expect(crossings(DROP, { door: 1 })).toBeGreaterThan(0);
    expect(crossings(DROP, { x: 21, y: 3 })).toBeGreaterThan(0);
    expect(crossings(DROP, { door: 0 }, { x: 21, y: 3, w: 0 })).toBeDefined();
    expect(crossings(STORE, { x: 2, y: 8 })).toBeGreaterThan(0);
    expect(crossings(STORE, { door: 0 }, { x: 2, y: 8, w: 0 })).toBeDefined();
    expect(findWay(worlds[STORE]!, { crossing: false, tool: true, to: { x: 2, y: 8 } })).toBeNull();
  });
});

describe('what the strip says', () => {
  it('fits in its line in every room, whatever the worlds are called', () => {
    const waiting = new DungeonState();
    const cloth = new DungeonState();
    cloth.offer('guardian');
    const ready = new DungeonState();
    ready.open();
    run(ready, 9);
    expect(ready.gateAt).not.toBeNull();
    const names = ['The Kingdom of Endless Noon', 'The Kingdom of Endless Night'];
    for (const state of [waiting, cloth, ready])
      for (const idea of ['hook', 'worlds'] as const)
        for (const ix of [HALL, DROP, YARD, STORE])
          for (const w of idea === 'hook' ? ([0] as const) : ([0, 1] as const))
            for (const crossed of [false, true]) {
              const hint = hintFor(state, { idea, ix, w, names, crossed });
              expect(hint.length, hint).toBeLessThanOrEqual(HINT_WIDTH);
              expect(hint).not.toBe('');
            }
  });
});

// ------------------------------------------------------------- the room, run

const context = (): CanvasRenderingContext2D =>
  new Proxy({} as Record<string, unknown>, {
    get: (_, name) =>
      /^create.*Gradient$/.test(String(name)) ? () => ({ addColorStop: () => {} }) : () => {},
    set: () => true,
  }) as unknown as CanvasRenderingContext2D;
beforeEach(() => {
  const canvas = () => ({ width: 1, height: 1, getContext: context });
  vi.stubGlobal('document', { createElement: canvas });
});
afterEach(() => void vi.unstubAllGlobals());

const pressing = (...pressed: LogicalButton[]) =>
  Object.fromEntries(
    LOGICAL_BUTTONS.map((button) => {
      const on = pressed.includes(button);
      return [button, { held: on, pressed: on, released: false }];
    }),
  ) as InputSnapshot;
const SHEET = { columns: 4, rows: 6, cell: [60, 56], foot: [28, 43] } as const;
const sheet = () => ({ ...SHEET, image: picture() }) as never;

function open(idea: Adventure2Idea = 'hook') {
  const [entered, listed, gone] = [vi.fn(), vi.fn(), vi.fn()];
  const played: unknown[][] = [];
  const stub = stubEngine(goldenPlatformerSpec());
  const engine: EngineContext = Object.assign(stub, {
    renderer: {
      ctx: context(),
      rect: () => {},
      text: () => {},
      button: (b: string) => b,
      relabel: (s: string) => s,
    },
    music: {
      ...stub.music,
      playSong: (...song: unknown[]) => void played.push(song),
      setRecordedTrack: () => {},
    },
    audio: { context: () => ({ decodeAudioData: async () => ({}) }) },
  }) as unknown as EngineContext;
  const dungeon = createTestDungeon({
    idea,
    art: {
      glow: ['#ffb347', '#8fd4ff'],
      figures: {
        heroWalk: sheet(),
        heroAct: sheet(),
        heroHook: sheet(),
        foe1: sheet(),
        foe2: sheet(),
      },
      props: {},
      grounds: [[picture(), idea === 'worlds' ? picture() : null]],
      cloth: picture(),
      floorsGone: gone,
    },
    onEnter: entered,
    select: { label: 'Build list', open: listed },
  });
  const game = dungeon.archetype.create(engine, dungeon.spec as RuntimeGameSpec) as GameInstance &
    DungeonGame;
  game.start();
  const step = (seconds: number, ...buttons: LogicalButton[]) => {
    for (let n = 0; n < seconds * 60; n++) {
      game.update(DT, pressing(...buttons));
      game.render();
      game.renderHud();
    }
  };
  step(0.3);
  return { dungeon, game, step, entered, listed, gone, played };
}
/** All a finished game has. */
function finish({ dungeon }: ReturnType<typeof open>, worlds = 1) {
  const done = vi.fn();
  dungeon.showGear({ stone: { image: picture(), x: 0, y: 0, w: 4, h: 4 } });
  dungeon.showRooms({
    paintings: Array.from({ length: worlds }, picture),
    glow: ['#ffffff', '#00ffff'],
    names: worlds > 1 ? ['Noon', 'Midnight'] : ['The Stacks'],
    done,
  });
  for (const name of ['guardian', 'foe1', 'foe2', 'heroWalk', 'heroAct'] as const)
    dungeon.showFigure(name, sheet());
  dungeon.state.open();
  return done;
}

describe('the test dungeon, played', () => {
  it('takes the cloth off wherever in the hall the player stands, and then maps it', () => {
    const { dungeon, game, step } = open('hook');
    const card = picture();
    game.sim.hero.y = 14 * T;
    dungeon.showFigure('guardian', sheet(), card);
    step(2);
    expect(dungeon.state.has('guardian')).toBe(false);
    expect(dungeon.state.pieces.guardian).toBeUndefined();
    step(3);
    expect(dungeon.state.has('guardian')).toBe(true);
    expect(dungeon.state.pieces.guardian?.picture).toBe(card);
  });

  it('has the hero on the map once they have stepped in, and not before', () => {
    const { dungeon, step } = open('hook');
    const card = picture();
    dungeon.showFigure('heroWalk', sheet(), card);
    step(5);
    expect(dungeon.state.pieces.hero).toBeUndefined();
    dungeon.showFigure('heroAct', sheet());
    step(3);
    expect(dungeon.state.changed).toBe(true);
    expect(dungeon.state.pieces.hero?.picture).toBe(card);
  });

  it.each(['hook', 'worlds'] as const)('turns into a game of the %s, and leads into it', (idea) => {
    const room = open(idea);
    const { game, step, entered, dungeon } = room;
    // The workshop's floors are laid out in the first frames, and let go of.
    expect(room.gone).toHaveBeenCalledOnce();
    const robot = game.view.look.figure('heroHook');
    expect(robot).toBeDefined();
    const done = finish(room, idea === 'worlds' ? 2 : 1);
    // In the hall, where the cloth comes off.
    step(22);
    expect(done).toHaveBeenCalled();
    expect(dungeon.state.changed).toBe(true);
    expect(dungeon.state.has('guardian')).toBe(true);
    expect(dungeon.state.gateAt).not.toBeNull();
    // The robot's throw went with the robot.
    expect(game.view.look.figure('heroHook')).toBeUndefined();
    expect(game.view.look.glow).toEqual(['#ffffff', '#00ffff']);
    // Out through the gate, from where the bridge or the hook ends.
    game.sim.hero.x = ROOM_W / 2;
    game.sim.hero.y = 1.5 * T;
    step(0.5, 'UP');
    expect(dungeon.state.leftAt).not.toBeNull();
    expect(entered).not.toHaveBeenCalled();
    step(1, 'UP');
    expect(entered).toHaveBeenCalledOnce();
    step(2, 'UP');
    expect(entered).toHaveBeenCalledOnce();
  });

  it('keeps its gate shut until then, and wears nobody down', () => {
    const { game, step, entered } = open();
    game.sim.hero.x = ROOM_W / 2;
    game.sim.hero.y = 1.5 * T;
    step(1, 'UP');
    expect(game.sim.leftArea).toBe(false);
    expect(entered).not.toHaveBeenCalled();
    const { health } = game.sim;
    game.sim.hero.x = 11 * T;
    game.sim.hero.y = 12 * T;
    for (let n = 0; n < 6; n++) game.sim.bring({ kind: 'grunt', x: 9 + (n % 3), y: 12, w: 0 });
    step(12);
    expect(game.sim.hits).toBeGreaterThan(3);
    expect(game.sim.health).toBe(health);
    expect(game.sim.over).toBe(false);
  });

  it('fills the yard again, with throwers once the game has painted them', () => {
    const { game, step, dungeon } = open();
    game.sim.hero.x = 15 * T + T;
    game.sim.hero.y = 14.5 * T;
    // By the store, to the yard.
    step(1.6, 'DOWN');
    expect(game.sim.ix).toBe(STORE);
    game.sim.hero.x = 30.4 * T;
    game.sim.hero.y = 8 * T;
    step(1.2, 'RIGHT');
    expect(game.sim.ix).toBe(YARD);
    expect(game.sim.foes.map(({ kind }) => kind).sort()).toEqual(['grunt', 'grunt', 'shield']);
    dungeon.showFigure('foe2', sheet());
    game.sim.hero.x = 28 * T;
    game.sim.hero.y = 13 * T;
    game.sim.foes = [];
    step(1);
    expect(game.sim.foes).toEqual([]);
    step(5);
    game.sim.foes = [];
    step(2);
    expect(game.sim.foes.map(({ kind }) => kind)).toContain('archer');
    expect(packOf('worlds', true)).toEqual(packOf('worlds', false));
  });

  it('takes a throw of the hero’s own that came late', () => {
    const { game, step, dungeon } = open();
    dungeon.showFigure('heroWalk', sheet());
    dungeon.showFigure('heroAct', sheet());
    step(6);
    expect(dungeon.state.changed).toBe(true);
    expect(game.view.look.figure('heroHook')).toBeUndefined();
    dungeon.showFigure('heroHook', sheet());
    step(0.2);
    expect(game.view.look.figure('heroHook')).toBeDefined();
  });

  it('plays its own tune until its rooms are the game’s', async () => {
    const room = open();
    const { step, played, dungeon } = room;
    dungeon.record(new ArrayBuffer(4));
    await new Promise((resolve) => setTimeout(resolve, 0));
    step(1);
    expect(played).toEqual([['theme']]);
    finish(room);
    step(9);
    expect(played).toEqual([['theme'], ['theme', 'level1']]);
  });

  it('opens the build list, and stands still for it', () => {
    const { step, listed, dungeon } = open();
    const { t } = dungeon.state;
    step(DT, 'SELECT');
    expect(listed).toHaveBeenCalledOnce();
    expect(dungeon.state.t).toBe(t);
  });

  it('is drawn no more once it was closed', () => {
    const { step, dungeon, game } = open();
    dungeon.close();
    dungeon.close();
    const { time } = game.sim;
    step(1);
    expect(game.sim.time).toBe(time);
  });
});
