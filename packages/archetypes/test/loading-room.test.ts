// The loading room: what happens in it (pieces, the hero change, the door),
// and that it runs on the shared platformer without changing ordinary games.
import { describe, expect, it, vi } from 'vitest';
import type { InputSnapshot } from '@sparkade/engine';
import type { PlatformerSpec } from '@sparkade/shared';
import { ROOM_PROPS, type RoomArt } from '../src/loading-room/art';
import { createLoadingRoom, type LoadingRoomOptions } from '../src/loading-room/room';
import { BUILTIN_PLAIN_HERO } from '../src/platformer2/builtin-plain';
import { parseHeroManifest } from '../src/platformer2/manifest';
import {
  BELT_RIGHT,
  BELT_Y,
  DOOR,
  FLOOR_Y,
  NOZZLE,
  OUTLET,
  PIPE_MOUTH,
  ROOM_COLS,
  ROOM_ENTITIES,
  ROOM_TILES,
  loadingRoomSpec,
} from '../src/loading-room/layout';
import {
  LoadingRoomState,
  SWAP,
  TANK_SHOWS,
  pipePoint,
  pipeScale,
  storedFade,
  storedPose,
  roomPieceSize,
  type RoomCueKind,
  type RoomPiece,
  type RoomPlayer,
} from '../src/loading-room/state';
import { platformerEntityReachabilityIssue, reachableCells } from '../src/platformer/lint';
import { createPlatformerGame, type PlatformerHeroState } from '../src/platformer/game';
import { goldenPlatformerSpec, input, stubEngine } from './platformer2-fixtures';

vi.mock('@sparkade/engine', async (original) => ({
  ...(await original<typeof import('@sparkade/engine')>()),
  createSilhouetteAura: () => ({ rings: [] }),
  makeBackdrop: () => ({ procedural: true }),
}));

const picture = { image: {} as CanvasImageSource, width: 64, height: 64 };
const plate = { width: 64, height: 64, strips: [] };
/** Pictures that are never drawn: these tests have no canvas. */
const ART: RoomArt = {
  hall: plate,
  room: plate,
  glass: { ...picture, x: 0, y: 0 },
  props: Object.fromEntries(ROOM_PROPS.map((name) => [name, picture])) as RoomArt['props'],
  robot: {
    manifest: parseHeroManifest(BUILTIN_PLAIN_HERO.manifest),
    sheet: new Promise<never>(() => undefined),
    scale: 1,
  },
};

const DT = 1 / 60;
const FAR: RoomPlayer = { x: 60, feetY: FLOOR_Y, onGround: true };
const piece = (id: string, patch: Partial<RoomPiece> = {}): RoomPiece => ({
  id,
  label: id,
  look: 'sprite',
  width: 64,
  height: 64,
  ...patch,
});

function run(state: LoadingRoomState, seconds: number, player: RoomPlayer = FAR): RoomCueKind[] {
  const kinds: RoomCueKind[] = [];
  for (let step = 0; step < Math.round(seconds / DT); step++)
    kinds.push(...state.step(DT, player).map((cue) => cue.kind));
  return kinds;
}

describe('the belt', () => {
  it('carries a finished piece to the tank once, however often it is announced', () => {
    const state = new LoadingRoomState();
    expect(state.addPiece(piece('gate'))).toBe(true);
    expect(state.addPiece(piece('gate'))).toBe(false);
    const kinds = run(state, 14);
    expect(state.stored.map((stored) => stored.id)).toEqual(['gate']);
    expect(state.storedCount).toBe(1);
    expect(kinds).toContain('suck');
    expect(kinds).toContain('stored');
  });

  it('keeps pieces that arrive together apart', () => {
    const state = new LoadingRoomState();
    for (let index = 0; index < 8; index++)
      state.addPiece(piece(`wide-${index}`, { look: 'picture', width: 200, height: 100 }));
    for (let step = 0; step < 60 * 12; step++) {
      state.step(DT, FAR);
      const riding = state.moving.filter((moving) => moving.phase === 'belt');
      for (let index = 1; index < riding.length; index++) {
        const ahead = riding[index - 1]!;
        const behind = riding[index]!;
        expect(ahead.x - ahead.w / 2).toBeGreaterThan(behind.x + behind.w / 2);
      }
    }
  });

  it('turns out test parts while there is nothing real, and never stores one', () => {
    const state = new LoadingRoomState();
    const kinds = run(state, 30);
    expect(kinds.filter((kind) => kind === 'spit').length).toBeGreaterThan(5);
    expect(kinds).toContain('clunk');
    expect(state.storedCount).toBe(0);
    // A real piece goes ahead of a part still inside the machine.
    const mixed = new LoadingRoomState();
    mixed.waiting.push(piece('part-x', { look: 'part' }));
    mixed.addPiece(piece('real'));
    expect(mixed.waiting.map((waiting) => waiting.id)).toEqual(['real']);
  });

  it('hops and names a piece the player touches, one name at a time', () => {
    const state = new LoadingRoomState();
    state.addPiece(piece('one'));
    state.addPiece(piece('two'));
    run(state, 3);
    const [one, two] = state.moving;
    const touching = (x: number): RoomPlayer => ({ x, feetY: BELT_Y, onGround: true });
    expect(state.step(DT, touching(one!.x)).map((cue) => cue.kind)).toContain('bump');
    expect(one!.labelT).toBeGreaterThan(0);
    run(state, 0.7);
    state.step(DT, touching(two!.x));
    expect(two!.labelT).toBeGreaterThan(0);
    expect(one!.labelT).toBe(0);
  });

  it('shows only the newest pieces in the tank, and is full only when ready', () => {
    const state = new LoadingRoomState();
    for (let index = 0; index < 40; index++) state.addPiece(piece(`p${index}`));
    run(state, 70);
    expect(state.storedCount).toBe(40);
    expect(state.stored).toHaveLength(TANK_SHOWS);
    expect(state.fill).toBeLessThan(1);
    state.openDoor();
    run(state, 0.1);
    expect(state.fill).toBe(1);
  });

  it('opens the door at level 1 while the machine works on, and is full when all is made', () => {
    const state = new LoadingRoomState();
    state.addPiece(piece('level-1'));
    run(state, 8);
    state.openDoor({ finishing: true });
    // The news is that it can be played, whatever is painted meanwhile.
    state.setStatus('PAINTING THE BOSS');
    expect(state.status).toBe('LEVEL 1 READY');
    run(state, 3);
    expect(state.door).toBe('open');
    expect(state.ready).toBe(true);
    expect(state.fill).toBeLessThan(1);
    const before = state.storedCount;
    state.addPiece(piece('boss'));
    run(state, 14);
    expect(state.storedCount).toBe(before + 1);
    state.openDoor();
    expect(state.status).toBe('ALL DONE');
    expect(state.door).toBe('open');
    run(state, 0.1);
    expect(state.fill).toBe(1);
    // Late word of the opening changes nothing.
    state.openDoor({ finishing: true });
    expect(state.status).toBe('ALL DONE');
  });

  it('sizes a piece inside its frame', () => {
    const wide = roomPieceSize({ look: 'picture', width: 2000, height: 100 });
    expect(wide.w).toBeLessThanOrEqual(48);
    expect(wide.h).toBeGreaterThanOrEqual(10);
    expect(roomPieceSize({ look: 'sprite', width: 0, height: 0 }).w).toBeGreaterThan(0);
    const spring = roomPieceSize({ look: 'sprite', width: 120, height: 115, size: 15 });
    expect(spring.w).toBe(15);
    expect(spring.h).toBeCloseTo(14.4, 1);
    expect(pipePoint(0).x).toBeLessThan(BELT_RIGHT);
  });
});

describe('the tank', () => {
  const picture = (id: number) => ({
    id: `piece-${id}`,
    label: 'PICTURE',
    look: 'picture' as const,
    width: 480,
    height: 260,
  });
  /** Every step of a tank filling with `count` pieces. */
  function* filling(count: number) {
    const state = new LoadingRoomState();
    for (let id = 0; id < count; id++) state.addPiece(picture(id));
    for (let step = 0; step < 60 * 60; step++) {
      state.step(DT, FAR);
      yield state;
    }
  }

  it('gives each piece a place of its own, whatever arrives or leaves', () => {
    const last = new Map<string, { x: number; y: number; scale: number }>();
    let most = 0;
    for (const state of filling(20)) {
      for (const piece of state.stored) {
        const pose = storedPose(piece, state.t);
        const before = last.get(piece.id);
        if (before) most = Math.max(most, Math.hypot(pose.x - before.x, pose.y - before.y));
        // It starts exactly where the pipe let go of it.
        else expect(Math.hypot(pose.x - 628, pose.y - 49.8)).toBeLessThan(3);
        last.set(piece.id, pose);
      }
    }
    expect(last.size).toBe(20);
    // World units in one frame: a glide, never a jump.
    expect(most).toBeLessThan(3);
  });

  it('passes no piece through the pipe: it changes sides only when clear of it', () => {
    const sides = new Map<string, boolean>();
    let behind = 0;
    for (const state of filling(20))
      for (const piece of state.stored) {
        if (!sides.has(piece.id)) expect(piece.inFront).toBe(true);
        if (sides.get(piece.id) && !piece.inFront) {
          const { x, y, reach } = storedPose(piece, state.t);
          const dx = Math.max(NOZZLE.x - x, 0, x - NOZZLE.x - NOZZLE.w);
          const dy = Math.max(NOZZLE.y - y, 0, y - NOZZLE.y - NOZZLE.h);
          expect(Math.hypot(dx, dy)).toBeGreaterThan(reach);
          // It left the mouth free for the next one as soon as it settled.
          expect(state.t - piece.at).toBeLessThan(1.2);
          behind++;
        } else if (sides.has(piece.id)) expect(piece.inFront).toBe(sides.get(piece.id));
        sides.set(piece.id, piece.inFront);
      }
    expect(behind).toBeGreaterThan(10);
  });

  it('fades out the oldest, and raises its glow without a step', () => {
    let level = 0;
    let faint = 1;
    for (const state of filling(20)) {
      expect(state.level - level).toBeLessThan(0.01);
      level = state.level;
      const first = state.stored[0];
      if (first) faint = Math.min(faint, storedFade(first, state.t));
    }
    expect(faint).toBeLessThan(0.05);
    expect(level).toBeGreaterThan(0.6);
  });

  it('holds what was made before the player came in, each in a place clear of the pipe', () => {
    const state = new LoadingRoomState();
    for (let index = 0; index < 8; index++) state.addStored(piece(`p${index}`));
    state.countStored('older');
    expect(state.addStored(piece('p3'))).toBe(false);
    expect(state.addPiece(piece('older'))).toBe(false);
    expect(state.storedCount).toBe(9);
    const at = state.stored.map((stored) => storedPose(stored, state.t));
    for (const { x, y } of at)
      expect(x > NOZZLE.x + NOZZLE.w || y > NOZZLE.y + NOZZLE.h).toBe(true);
    expect(new Set(at.map(({ x, y }) => `${x.toFixed(1)},${y.toFixed(1)}`)).size).toBe(8);
    // Settled: from here they only drift.
    run(state, DT);
    state.stored.forEach((stored, index) => {
      const now = storedPose(stored, state.t);
      expect(Math.hypot(now.x - at[index]!.x, now.y - at[index]!.y)).toBeLessThan(0.6);
    });
  });

  it('takes what piled up while the room stood still, but for the newest', () => {
    const state = new LoadingRoomState();
    for (let index = 0; index < 9; index++) state.addPiece(piece(`p${index}`));
    state.catchUp(3);
    expect(state.waiting.map(({ id }) => id)).toEqual(['p6', 'p7', 'p8']);
    expect(state.stored.map(({ id }) => id)).toEqual(['p0', 'p1', 'p2', 'p3', 'p4', 'p5']);
    state.catchUp(3);
    expect(state.waiting).toHaveLength(3);
  });

  it('fits a piece through the opening it comes out of', () => {
    const scale = pipeScale(roomPieceSize(picture(0)), 1e6);
    expect(scale * roomPieceSize(picture(0)).w).toBeLessThanOrEqual(12.01);
    expect(pipePoint(1e6)).toEqual({ x: 628, y: 49.8 });
  });
});

describe('the hero change', () => {
  /** A room the player has been in for a while. */
  const lived = () => {
    const state = new LoadingRoomState();
    run(state, 5);
    return state;
  };

  it('lets a player who comes in late meet the robot first', () => {
    const state = new LoadingRoomState();
    state.callHero();
    state.openDoor();
    run(state, 1.4);
    expect(state.hero).toBe('called');
    expect(state.holdsPlayer).toBe(false);
    run(state, 0.2);
    expect(state.hero).toBe('changing');
  });

  it('waits for the robot to stand, but not for ever', () => {
    const state = lived();
    const flying = { ...FAR, onGround: false };
    state.callHero('Ada');
    run(state, 1, flying);
    expect(state.hero).toBe('called');
    run(state, 0.1, FAR);
    expect(state.hero).toBe('changing');

    const restless = lived();
    restless.callHero();
    run(restless, 1.7, flying);
    expect(restless.hero).toBe('changing');
  });

  it('holds the player, shows the hero from the burst, then gives control back', () => {
    const state = lived();
    expect(state.holdsPlayer).toBe(false);
    state.callHero();
    const kinds = run(state, SWAP.burst - 0.1);
    expect(state.holdsPlayer).toBe(true);
    expect(state.showsHero).toBe(false);
    kinds.push(...run(state, 0.3));
    expect(state.showsHero).toBe(true);
    kinds.push(...run(state, 1));
    expect(state.hero).toBe('hero');
    expect(state.holdsPlayer).toBe(false);
    expect(kinds.filter((kind) => kind.startsWith('swap'))).toEqual([
      'swapStart',
      'swapBurst',
      'swapLand',
    ]);
    // Its time keeps running, so the announcement ends.
    run(state, 3);
    expect(state.heroT).toBeGreaterThan(2.6);
  });
});

describe('the door', () => {
  const atDoor: RoomPlayer = { x: DOOR.x, feetY: FLOOR_Y, onGround: true };

  it('stays shut until the game is ready, and is walked through once', () => {
    const state = new LoadingRoomState();
    run(state, 5, atDoor);
    expect(state.door).toBe('shut');
    state.openDoor();
    const kinds = run(state, 5, atDoor);
    expect(state.door).toBe('entered');
    expect(kinds.filter((kind) => kind === 'entered')).toHaveLength(1);
  });

  it('opens after a hero that arrived just before the game did', () => {
    const state = new LoadingRoomState();
    run(state, 5);
    state.callHero();
    state.openDoor();
    run(state, 1);
    expect(state.door).toBe('shut');
    run(state, 2.5);
    expect(state.hero).toBe('hero');
    expect(state.door).toBe('open');
  });

  it('opens for a game whose hero never came', () => {
    const state = new LoadingRoomState();
    state.openDoor();
    run(state, 2);
    expect(state.door).toBe('open');
    expect(state.showsHero).toBe(false);
  });
});

describe('the room itself', () => {
  it('is a closed box of even rows with its things standing in open air', () => {
    for (const row of ROOM_TILES) expect(row).toHaveLength(ROOM_COLS);
    for (const row of ROOM_TILES) expect(row[0]! + row[ROOM_COLS - 1]!).toBe('##');
    for (const entity of ROOM_ENTITIES)
      expect(ROOM_TILES[entity.y]![entity.x], JSON.stringify(entity)).toBe('.');
    // Nothing in it can hurt or stop the player.
    const spec = loadingRoomSpec();
    const kinds = Object.values(spec.levels[0]!.legend);
    expect(kinds).not.toContain('hazard');
    for (const entity of spec.levels[0]!.entities)
      expect(['coin', 'spring', 'movingPlatform']).toContain(entity.type);
  });

  it('keeps its shelves clear of the chute and the hood of the pipe', () => {
    for (const [y, row] of ROOM_TILES.entries())
      for (const run of row.matchAll(/=+/g)) {
        if (y !== 4) continue;
        expect(run.index * 16).toBeGreaterThan(OUTLET.x + 8);
        expect((run.index + run[0].length) * 16).toBeLessThanOrEqual(PIPE_MOUTH.x - 28);
      }
  });

  it('has every bolt within reach of the shared jump', () => {
    const level = loadingRoomSpec().levels[0]!;
    const cells = reachableCells(level, 2);
    for (const entity of level.entities)
      expect(
        platformerEntityReachabilityIssue(level, entity, 2, cells),
        `${entity.type} at ${entity.x},${entity.y}`,
      ).toBeNull();
  });

  function roomGame(options: Partial<LoadingRoomOptions> = {}) {
    const onEnter = vi.fn();
    const room = createLoadingRoom({ art: ART, onEnter, ...options });
    const engine = {
      ...stubEngine(room.spec),
      platformerPoses: null,
      cards: { show: (_cards: unknown, done: () => void) => done(), skip: () => undefined },
    } as unknown as Parameters<typeof room.archetype.create>[0];
    const game = room.archetype.create(engine, room.spec);
    game.start();
    const step = (seconds: number, held: InputSnapshot = input()) => {
      for (let index = 0; index < Math.round(seconds / DT); index++) game.update(DT, held);
    };
    const at = () => (game as unknown as { player: PlatformerHeroState }).player;
    /** Run right, jumping about twice a second: over the crates. */
    const hopRight = (seconds: number) => {
      for (let index = 0; index < Math.round(seconds / DT); index++) {
        const held = input(['RIGHT', ...(index % 34 < 20 ? (['A'] as const) : [])]);
        if (index % 34 === 0) held.A = { held: true, pressed: true, released: false };
        game.update(DT, held);
      }
    };
    return { room, game, onEnter, step, hopRight, at };
  }

  it('plays on the shared platformer, and has no exit to finish it by', () => {
    const { game, step, hopRight, at } = roomGame();
    step(0.2);
    const from = at().feetX;
    step(1, input(['LEFT']));
    expect(at().feetX).toBeLessThan(from - 20);
    // Right through the room, past where a stage would have its gate.
    hopRight(5);
    step(8, input(['RIGHT']));
    expect(at().feetX).toBeGreaterThan(DOOR.x + 40);
    expect(game.result).toBeNull();
  });

  it('explains its buttons in the pause menu', () => {
    const { room } = roomGame();
    expect(room.archetype.controlHelp.length).toBeGreaterThan(3);
    for (const control of room.archetype.controlHelp) expect(control.label).toBeTruthy();
  });

  it("opens the shell's list on SELECT, until the player is on the way out", () => {
    const open = vi.fn();
    const { room, step, hopRight, at, onEnter } = roomGame({
      select: { label: 'Build list', open },
    });
    expect(room.archetype.controlHelp).toContainEqual({ button: 'SELECT', label: 'Build list' });
    const select = input();
    select.SELECT = { held: true, pressed: true, released: false };
    step(DT, select);
    expect(open).toHaveBeenCalledTimes(1);
    hopRight(3);
    room.state.openDoor();
    for (let index = 0; index < 60 * 20 && room.state.door !== 'entering'; index++)
      step(DT, input([at().feetX > DOOR.x ? 'LEFT' : 'RIGHT']));
    step(DT, select);
    expect(open).toHaveBeenCalledTimes(1);
    step(2);
    expect(onEnter).toHaveBeenCalledTimes(1);
    // A room without a list has no such button.
    expect(roomGame().room.archetype.controlHelp.map(({ button }) => button)).not.toContain(
      'SELECT',
    );
  });

  it('walks through the open door into the game', () => {
    const { room, onEnter, step, hopRight, at } = roomGame();
    hopRight(3);
    room.state.openDoor();
    for (let index = 0; index < 60 * 20 && !onEnter.mock.calls.length; index++)
      step(DT, input([at() && at().feetX > DOOR.x ? 'LEFT' : 'RIGHT']));
    expect(onEnter).toHaveBeenCalledTimes(1);
  });
});

describe('ordinary platformer games', () => {
  it('still finish a level at its exit', () => {
    const spec: PlatformerSpec = goldenPlatformerSpec();
    const game = createPlatformerGame(stubEngine(spec), spec) as unknown as {
      start(): void;
      update(dt: number, input: InputSnapshot): void;
      level: { exit: { x: number; y: number } };
      levelIndex: number;
      px: number;
      py: number;
    };
    game.start();
    expect(game.levelIndex).toBe(0);
    game.px = game.level.exit.x * 16;
    game.py = game.level.exit.y * 16 - 12;
    for (let step = 0; step < 10 && game.levelIndex === 0; step++) game.update(DT, input());
    expect(game.levelIndex).toBe(1);
  });
});
