// The gym: when the player's robot becomes their fighter, when the gate opens,
// and the sparring in between.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Rng, type EngineContext, type InputSnapshot } from '@sparkade/engine';
import { LOGICAL_BUTTONS, type LogicalButton, type RuntimeGameSpec } from '@sparkade/shared';
import type { PaintedFighter } from '../src/fighter2/painted-fight';
import { MOVE_SLOTS, movesOf, versionsOf, type MoveMix } from '../src/fighter2/versions';
import { letGo, type GymArt, type GymRobot } from '../src/gym/art';
import { slotLine } from '../src/gym/monitor';
import { createGym } from '../src/gym/room';
import { gymSpec } from '../src/gym/spec';
import { ROBOTS, type SparringGame } from '../src/gym/sparring';
import {
  CHANGE,
  GATE_OPENING_S,
  GymState,
  LEAVE,
  type GymCue,
  type GymPlayer,
} from '../src/gym/state';
import { goldenPlatformerSpec, stubEngine } from './platformer2-fixtures';

const DT = 1 / 60;
const STANDING: GymPlayer = { standing: true, entering: false, pressed: false };
const run = (state: GymState, seconds: number, player: Partial<GymPlayer> = {}): GymCue[] => {
  const cues: GymCue[] = [];
  for (let step = 0; step < Math.round(seconds / DT); step++)
    cues.push(...state.step(DT, { ...STANDING, ...player }));
  return cues;
};
const news = (id: string, slot?: 'bout1' | 'boss') => ({
  id,
  label: `${id} is here`,
  picture: {} as CanvasImageSource,
  width: 10,
  height: 10,
  ...(slot ? { slot } : {}),
});

describe('the change into the player’s own fighter', () => {
  it('lets a player who comes in late be the robot first', () => {
    const state = new GymState();
    state.callFighter();
    expect(run(state, 2.5)).not.toContain('gather');
    expect(run(state, 1)).toContain('gather');
    expect(state.held).toBe(true);
    expect(run(state, CHANGE.free)).toEqual(expect.arrayContaining(['burst', 'stand', 'free']));
    expect(state.fighter).toBe('own');
    expect(state.held).toBe(false);
  });

  it('waits for the player to stand, but not for ever, and happens once', () => {
    const state = new GymState();
    run(state, 5);
    state.callFighter();
    expect(run(state, 1, { standing: false })).not.toContain('gather');
    expect(run(state, 1, { standing: false })).toContain('gather');
    run(state, CHANGE.free);
    state.callFighter();
    expect(run(state, 5)).not.toContain('gather');
  });

  it('gives a player who wants to fight on their fighter sooner', () => {
    const state = new GymState();
    run(state, 4);
    state.callFighter();
    run(state, CHANGE.early + 0.1, { pressed: true });
    expect(state.fighter).toBe('own');
  });

  it('is on the card the moment it bursts, and nothing else is until it is over', () => {
    const state = new GymState();
    run(state, 4);
    state.callFighter();
    run(state, CHANGE.burst - 0.1);
    expect(slotLine(state, 'you')).toMatch(/on the way/);
    state.addNews(news('Arena 3'));
    run(state, 0.2);
    expect(state.themself).toBe(true);
    expect([state.pointed, state.news]).toEqual(['you', null]);
    expect(slotLine(state, state.pointed)).toBe("That's you!");
    run(state, 1);
    expect(state.pointed).toBe('you');
    run(state, 2);
    expect(state.news?.id).toBe('Arena 3');
  });
});

describe('the gate', () => {
  const ENTERING = { entering: true };

  it('opens after the change, not in the middle of it', () => {
    const state = new GymState();
    run(state, 4);
    state.callFighter();
    state.openGate();
    expect(run(state, CHANGE.free - 0.1)).not.toContain('gate');
    expect(run(state, 0.3)).toContain('gate');
  });

  it('needs no fighter: one that did not load holds nobody back', () => {
    const state = new GymState();
    run(state, 1);
    state.openGate();
    run(state, GATE_OPENING_S + 0.1);
    expect(state.gate).toBe('open');
    const cues = run(state, LEAVE.end + 0.2, ENTERING);
    expect(cues.filter((cue) => cue === 'gone')).toHaveLength(1);
    // And one that comes while the gate is open is still shown.
    const late = new GymState();
    late.openGate();
    run(late, 5);
    late.callFighter();
    expect(run(late, 1)).toContain('gather');
  });

  it('is walked through only once it is up', () => {
    const state = new GymState();
    run(state, 1, ENTERING);
    state.openGate();
    run(state, GATE_OPENING_S - 0.2, ENTERING);
    expect(state.leave).toBe('waiting');
    expect(run(state, 0.5, ENTERING)).toContain('leaving');
  });

  it('says when only the first bout is ready, and keeps later words off it', () => {
    const state = new GymState();
    state.openGate({ finishing: true });
    state.setStatus('Painting');
    expect(state.status).toBe('Bout 1 is ready');
    state.openGate();
    state.openGate({ finishing: true });
    expect(state.status).toBe('The gate is open');
  });
});

describe('the fight card', () => {
  it('shows each piece once, in its slot if it has one, and none from before', () => {
    const state = new GymState();
    state.addNews(news('cover'));
    state.addNews(news('cover'));
    state.addNews(news('rival', 'bout1'));
    state.addNews(news('old'), true);
    run(state, 1);
    expect(state.news?.id).toBe('cover');
    run(state, 2.4);
    expect([state.news, state.pointed]).toEqual([null, 'bout1']);
    expect(slotLine(state, 'bout1')).toBe('rival is here');
    state.setSlot('boss', { name: 'Master Manto' });
    const seen = new Set<string>();
    for (let n = 0; n < 40; n++) {
      run(state, 0.5);
      if (state.news) seen.add(state.news.id);
      seen.add(state.pointed);
    }
    // Then it goes round the ones there is something to say of.
    expect(seen).toEqual(new Set(['bout1', 'you', 'boss']));
    expect(slotLine(state, 'boss')).toBe('Final: Master Manto');
  });

  it('shows how long the build has taken, whenever the player came in', () => {
    const state = new GymState();
    state.setBuildTime(40);
    run(state, 2);
    state.setBuildTime(12);
    expect(state.buildS).toBeCloseTo(42, 1);
    state.openGate();
    run(state, 5);
    state.setBuildTime(300);
    expect(state.buildS).toBeCloseTo(42, 1);
  });
});

describe('the room itself', () => {
  /** A canvas that takes any drawing: these tests have none. */
  const canvas = () => {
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
                : key === 'canvas'
                  ? { width: 1024, height: 600 }
                  : key === 'drawImage'
                    ? ({ width }: { width: number }) => {
                        // As a browser does, for a sheet that was let go.
                        if (width === 0) throw new Error('drawn from an empty canvas');
                      }
                    : () => undefined,
        set: () => true,
      },
    );
    return Object.assign({ width: 64, height: 64 }, { getContext: () => context });
  };
  beforeEach(() => {
    vi.stubGlobal('document', { createElement: canvas });
    vi.stubGlobal('Path2D', class {});
  });
  afterEach(() => void vi.unstubAllGlobals());

  /** The first version of every move. */
  const moves = movesOf({
    body: 'lean',
    ...Object.fromEntries(MOVE_SLOTS.map((slot) => [slot, versionsOf('lean', slot)[0]!])),
  } as MoveMix);
  const frames = () => {
    const names = [
      ...Array.from({ length: moves.walk.frames }, (_, n) => `walk${n}`),
      ...Array.from({ length: 10 }, (_, n) => [
        `idle${n}`,
        `win${n}`,
        `air${n}`,
        `fall${n}`,
      ]).flat(),
      ...['block0', 'block1', 'crouch0', 'crouch1'],
      ...Object.values(moves.attacks).flatMap(({ startup, active, recovery }) =>
        [...startup, ...active, ...recovery].map(([name]) => name),
      ),
    ];
    return Object.fromEntries(
      names.map((name) => [
        name,
        { sx: 0, sy: 0, w: 100, h: 280, x: -50, y: -280, tip: { x: 50, y: -200 } },
      ]),
    );
  };
  const fighter = (): PaintedFighter => {
    const sheet = canvas() as unknown as HTMLCanvasElement;
    return { sheet, frames: frames(), moves, face: { image: sheet, x: 0, y: 0, size: 96 } };
  };
  const robot = (): GymRobot => ({
    copy: (_onto, _turn, done) => done(),
    width: 512,
    height: 512,
    frames: frames(),
    moves,
    face: { x: 0, y: 0, size: 96 },
    scrap: Array.from({ length: 5 }, () => ({ x: 0, y: 0, w: 60, h: 60 })),
  });
  const art = (): GymArt => ({
    wall: { image: canvas() as unknown as CanvasImageSource, width: 2048, height: 640 },
    player: fighter(),
    robots: Object.fromEntries(ROBOTS.map((name) => [name, robot()])) as GymArt['robots'],
    playerGone: vi.fn(),
  });
  const engine = () =>
    Object.assign(stubEngine(goldenPlatformerSpec()), {
      spec: gymSpec(),
      rng: new Rng(5),
      renderer: {
        ctx: (canvas().getContext as () => CanvasRenderingContext2D)(),
        rect: () => undefined,
        frame: () => undefined,
        text: () => undefined,
        textWidth: (words: string) => words.length * 8,
        relabel: (words: string) => words,
      },
    }) as unknown as EngineContext;

  type Buttons = Partial<Record<LogicalButton, { held?: boolean; pressed?: boolean }>>;
  const input = (down: Buttons = {}) =>
    Object.fromEntries(
      LOGICAL_BUTTONS.map((button) => [
        button,
        { held: false, pressed: false, released: false, ...down[button] },
      ]),
    ) as InputSnapshot;
  function open(select?: { label: string; open(): void }, gymArt = art()) {
    const onEnter = vi.fn();
    const room = createGym({ art: gymArt, onEnter, ...(select ? { select } : {}) });
    const game = room.archetype.create(
      engine(),
      room.spec as unknown as RuntimeGameSpec,
    ) as unknown as SparringGame;
    game.start();
    const play = (
      seconds: number,
      hands: Buttons | ((step: number) => Buttons) = {},
      until: () => boolean = () => false,
    ) => {
      for (let step = 0; step < seconds * 60 && !until(); step++) {
        game.update(DT, input(typeof hands === 'function' ? hands(step) : hands));
        game.render();
        game.renderHud?.();
      }
    };
    /** Walks up to the robot and strikes, again and again. */
    const spar = (step: number): Buttons => {
      const gap = game.robotX - game.playerX;
      if (game.robot !== 'fighting') return {};
      if (Math.abs(gap) > 40) return { [gap > 0 ? 'RIGHT' : 'LEFT']: { held: true } };
      const blow = (['Y', 'X', 'B', 'A'] as const)[Math.floor(step / 24) % 4]!;
      return step % 24 === 0 ? { [blow]: { held: true, pressed: true } } : {};
    };
    return { room, game, play, spar, onEnter };
  }

  it('sends one robot after another, each of another kind than the last', () => {
    const { game, play, spar } = open();
    const met: string[] = [];
    for (let n = 0; n < 6; n++) {
      play(8, {}, () => game.robot === 'fighting');
      expect(game.robot).toBe('fighting');
      met.push(game.who);
      play(40, spar, () => game.beaten > n);
      expect(game.beaten).toBe(n + 1);
    }
    expect(new Set(met.slice(0, 3)).size).toBe(3);
    for (let n = 1; n < met.length; n++) expect(met[n]).not.toBe(met[n - 1]);
  });

  it('is never lost: whoever is knocked down gets up, and it is no game over', () => {
    const { game, play } = open();
    let downs = 0;
    let was = false;
    // Somebody who walks into every blow.
    play(
      150,
      (step) => (step % 50 ? {} : { UP: { held: true, pressed: true } }),
      () => {
        const down = game.downT >= 0;
        if (down && !was) downs++;
        was = down;
        return downs > 0 && !down;
      },
    );
    expect(downs).toBe(1);
    play(1);
    expect(game.downT).toBe(-1);
    expect(['fighting', 'dropping', 'away', 'beaten']).toContain(game.robot);
  });

  it('changes the player, which takes the robot with it, and goes on', () => {
    const { room, game, play } = open();
    play(8, {}, () => game.robot === 'fighting');
    room.showFighter(fighter());
    play(4, {}, () => room.state.themself);
    expect([game.beaten, game.robot]).toEqual([1, 'away']);
    // The corrected sheet takes the place of the first without a second change.
    play(2);
    room.showFighter(fighter());
    play(1);
    expect(room.state.fighter).toBe('own');
    play(8, {}, () => game.robot === 'fighting');
    expect(game.robot).toBe('fighting');
  });

  it('gives the memory of every sheet back as soon as it is not drawn any more', () => {
    const gymArt = art();
    const { room, game, play } = open(undefined, gymArt);
    const { player } = gymArt;
    const widthOf = ({ sheet }: PaintedFighter) => (sheet as HTMLCanvasElement).width;
    gymArt.playerGone = vi.fn(() => letGo(player.sheet));
    play(8, {}, () => game.robot === 'fighting');
    const first = fighter();
    room.showFighter(first);
    play(4, {}, () => room.state.themself);
    // The robot is lit while it changes: it is needed to the end of that.
    expect(gymArt.playerGone).not.toHaveBeenCalled();
    play(6);
    expect(gymArt.playerGone).toHaveBeenCalledTimes(1);
    expect([widthOf(player), widthOf(first)]).toEqual([0, 64]);
    const finished = fighter();
    room.showFighter(finished);
    expect([widthOf(first), widthOf(finished)]).toEqual([0, 64]);
    play(6);
    room.close();
    expect(widthOf(finished)).toBe(0);
  });

  it('takes a corrected fighter that comes before the first one was seen', () => {
    const { room, play } = open();
    play(2);
    room.showFighter(fighter());
    play(0.2);
    room.showFighter(fighter());
    play(8);
    expect(room.state.fighter).toBe('own');
  });

  it('copies the next robot only when the last one is gone, one at a time', () => {
    const gymArt = art();
    const waiting: (() => void)[] = [];
    let copies = 0;
    for (const robot of Object.values(gymArt.robots))
      robot.copy = (_onto, _turn, done) => {
        copies++;
        waiting.push(done);
      };
    const { game, play, spar } = open(undefined, gymArt);
    // The pipe stays quiet for as long as the copy takes.
    play(5);
    expect([copies, game.robot]).toEqual([1, 'away']);
    waiting.shift()!();
    play(8, {}, () => game.robot === 'fighting');
    play(40, spar, () => game.robot === 'beaten');
    expect([copies, game.robot]).toEqual([1, 'beaten']);
    play(5);
    expect([copies, game.robot]).toEqual([2, 'away']);
    waiting.shift()!();
    play(8, {}, () => game.robot === 'fighting');
    expect(game.robot).toBe('fighting');
  });

  it('leaves nobody in the way of the open gate, and is left once', () => {
    const { room, game, play, onEnter } = open();
    play(8, {}, () => game.robot === 'fighting');
    room.showArena(canvas() as unknown as CanvasImageSource);
    room.state.openGate();
    play(0.1);
    expect(game.company).toBe(false);
    play(GATE_OPENING_S);
    play(3);
    expect([game.robot, onEnter.mock.calls.length]).toEqual(['away', 0]);
    play(12, { RIGHT: { held: true } });
    expect(onEnter).toHaveBeenCalledTimes(1);
    expect(room.state.leave).toBe('gone');
  });

  it('opens the build list with SELECT, where there is one', () => {
    const select = { label: 'Build list', open: vi.fn() };
    const { room, play } = open(select);
    expect(room.archetype.controlHelp.at(-1)).toEqual({ button: 'SELECT', label: 'Build list' });
    play(2);
    play(DT, { SELECT: { held: true, pressed: true } });
    expect(select.open).toHaveBeenCalledTimes(1);
    expect(open().room.archetype.controlHelp.map(({ button }) => button)).not.toContain('SELECT');
  });
});
