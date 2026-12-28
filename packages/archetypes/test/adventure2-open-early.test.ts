// An adventure2 game played while the rest of it is still being painted: gems to
// gather until the next area is there, and pictures that come and get better.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EngineContext, GameInstance, InputSnapshot } from '@sparkade/engine';
import {
  LOGICAL_BUTTONS,
  type Adventure2Idea,
  type Adventure2Law,
  type Adventure2Spec,
  type AdventureSpec,
  type LogicalButton,
} from '@sparkade/shared';
import { adventure2Archetype, makeDungeon, toAdventure2Spec } from '../src/adventure2/index';
import { findHookWay } from '../src/adventure2/hook-solve';
import { Look, type Adventure2Art } from '../src/adventure2/look';
import type { Adventure2Sim } from '../src/adventure2/sim';
import { findWay } from '../src/adventure2/solve';
import { at, cell, doorTiles } from '../src/adventure2/tiles';
import type { TreasureHunt } from '../src/adventure2/treasure';
import golden from '../../generation/golden/golden-adventure.json';
import { goldenPlatformerSpec, stubEngine } from './platformer2-fixtures';

const DT = 1 / 60;
const input = (...pressed: LogicalButton[]) =>
  Object.fromEntries(
    LOGICAL_BUTTONS.map((button) => {
      const on = pressed.includes(button);
      return [button, { held: on, pressed: on, released: false }];
    }),
  ) as InputSnapshot;
const context = (): CanvasRenderingContext2D =>
  new Proxy({} as Record<string, unknown>, {
    get: () => () => undefined,
    set: () => true,
  }) as unknown as CanvasRenderingContext2D;
beforeEach(() => {
  const canvas = () => ({ width: 1, height: 1, getContext: context });
  vi.stubGlobal('document', { createElement: canvas });
});
afterEach(() => void vi.unstubAllGlobals());

const spec = (idea: Adventure2Idea, law: Adventure2Law = 'calm'): Adventure2Spec =>
  toAdventure2Spec(golden as unknown as AdventureSpec, {
    version: 1,
    idea,
    names: idea === 'hook' ? ['The Mast'] : ['Noon', 'Midnight'],
    tool: 'Moon Glass',
    shard: 'Bell Shard',
    weapon: 'sword',
    law,
    temper: 'embers',
    areas: makeDungeon(7919, law, idea).map((rooms, n) => ({
      name: `Area ${n + 1}`,
      line: 'Go on.',
      weather: idea === 'hook' ? (['none'] as const) : (['none', 'snow'] as const),
      rooms,
    })),
  });

interface Inside {
  sim: Adventure2Sim;
  hunt: TreasureHunt | null;
  playT: number;
  view: { look: Look };
}
const picture = () => ({ width: 1, height: 1 }) as unknown as HTMLImageElement;
const figure = () => ({
  columns: 6,
  rows: 3,
  cell: [40, 50] as const,
  foot: [20, 40] as const,
  image: picture(),
});
type Filling = {
  figures: Adventure2Art['figures'];
  props: Adventure2Art['props'];
  grounds: Adventure2Art['grounds'][number][];
};

function open(
  made: Adventure2Spec,
  lateArt?: { prepareLevel(level: number): Promise<void> | null },
  startAt = 0,
) {
  const cards: { title?: string }[] = [];
  const said: string[] = [];
  const stub = stubEngine(goldenPlatformerSpec());
  const engine: EngineContext = Object.assign(stub, {
    renderer: {
      ctx: context(),
      theme: new Proxy({}, { get: () => '#ffffff' }),
      rect: () => undefined,
      frame: () => undefined,
      text: (text: string) => void said.push(text),
      dim: () => undefined,
    },
    cards: {
      show: (list: { title?: string }[], done: () => void) => {
        cards.push(...list);
        done();
      },
    },
    music: {
      playJingle: (): void => undefined,
      playSong: (): void => undefined,
      stopSong: (): void => undefined,
    },
    ...(lateArt ? { lateArt } : {}),
  });
  const art: Filling = {
    figures: { heroWalk: figure(), heroAct: figure() },
    props: { shard: { image: picture(), x: 0, y: 0, w: 9, h: 9 } },
    grounds: [[picture(), picture()]],
  };
  const game: GameInstance = adventure2Archetype({
    glow: ['#ffffff', '#88ccff'],
    ...art,
    startAt,
  }).create(engine, made);
  game.start();
  return { game, inside: game as unknown as Inside, cards, said, art };
}

const wait = (game: GameInstance, seconds: number, ...pressed: LogicalButton[]) => {
  for (let step = 0; step < seconds * 60; step++) game.update(DT, input(...pressed));
};
/** Puts the hero in the way out of the area, and lets them walk. */
const walkOut = ({ game, inside }: ReturnType<typeof open>) => {
  const { sim } = inside;
  const last = sim['rooms' as never] as unknown as Adventure2Spec['quest']['areas'][0]['rooms'];
  const ix = last.findIndex(({ doors }) => doors.some(({ to }) => to < 0));
  (sim as unknown as { enter(ix: number, from: null): void }).enter(ix, null);
  const door = sim.room.doors.find(({ to }) => to < 0)!;
  const [first] = doorTiles(door);
  sim.hero.x = at(first!.x);
  sim.hero.y = at(first!.y);
  sim.foes = [];
  // Whatever its bars want is taken as done.
  sim.shards = sim.shardsWanted;
  const way = ({ e: 'RIGHT', w: 'LEFT', n: 'UP', s: 'DOWN' } as const)[door.side];
  const { area } = sim;
  for (let step = 0; step < 60 && !inside.hunt && sim.area === area; step++)
    game.update(DT, input(way));
};
const settled = async () => {
  await Promise.resolve();
  await Promise.resolve();
};

describe.each(['worlds', 'hook'] as const)(
  'an adventure of the idea %s, while its next area is painted',
  (idea) => {
    const waiting = (law?: Adventure2Law, startAt = 0) => {
      let arrive!: () => void;
      const made = new Promise<void>((resolve) => (arrive = resolve));
      const prepareLevel = vi.fn((_: number): Promise<void> | null => made);
      const played = open(spec(idea, law), { prepareLevel }, startAt);
      walkOut(played);
      return { ...played, prepareLevel, arrive };
    };

    it('keeps the hero in the last room with gems to gather, for nothing', async () => {
      const { game, inside, prepareLevel, arrive, cards, said } = waiting();
      const { sim } = inside;
      expect(prepareLevel).toHaveBeenCalledWith(1);
      expect(inside.hunt).not.toBeNull();
      expect(game.waitingForArt).toBe(true);
      expect(sim.area).toBe(0);
      const { gems } = sim.hunt!;
      expect(gems.length).toBeGreaterThanOrEqual(6);
      if (idea === 'worlds') expect(new Set(gems.map(({ w }) => w)).size).toBe(2);
      const { score, lives, health } = game.hud;
      const { playT } = inside;
      const shown = cards.length;

      // Every one of them can be got to, by the rules.
      const from = { x: cell(sim.hero.x), y: cell(sim.hero.y) };
      const stones = sim.stones.map(({ x, y }) => ({ x, y }));
      for (const gem of gems) {
        const to = { x: cell(gem.x), y: cell(gem.y), w: gem.w };
        const way =
          idea === 'hook'
            ? findHookWay(sim.room, { tool: true, to, from: { ...from, stones } })
            : findWay(sim.room, { tool: true, to, from: { ...from, w: sim.w, stones } });
        expect(way, JSON.stringify(gem)).not.toBeNull();
      }
      // Taken, they are counted; when all are, there are others.
      for (let taken = 0; taken < gems.length; taken++) {
        const [gem] = sim.hunt!.gems;
        Object.assign(sim.hero, { x: gem!.x, y: gem!.y });
        sim.w = gem!.w;
        game.update(DT, input());
        expect(inside.hunt!.count).toBe(taken + 1);
      }
      expect(sim.hunt!.gems.length).toBeGreaterThanOrEqual(6);

      // No way out, no blow and no want of air does anything.
      (sim as unknown as { hurt(x: number, y: number): void }).hurt(0, 0);
      wait(game, 2);
      expect(sim.room.doors.every((door) => sim.isShut(door))).toBe(true);
      expect(game.hud).toMatchObject({ score, lives, health });
      expect(inside.playT).toBe(playT);
      expect(cards).toHaveLength(shown);
      game.render();
      game.renderHud!();
      expect(said).toContain('Area 2 is still being painted.');
      expect(said).toContain(`Gather gems while you wait: ${inside.hunt!.count}`);

      arrive();
      await settled();
      wait(game, 1);
      // It is said first, with the way on open and no other.
      expect(inside.hunt).not.toBeNull();
      expect(sim.hunt!.gems).toHaveLength(0);
      for (const door of sim.room.doors) expect(sim.isShut(door)).toBe(door.to >= 0);
      game.renderHud!();
      expect(said).toContain('Area 2 is ready.');
      wait(game, 1.5);
      expect(inside.hunt).toBeNull();
      expect(sim.hunt).toBeNull();
      expect(game.waitingForArt).toBe(false);
      expect(sim.area).toBe(1);
      expect(cards.at(-1)!.title).toBe('Area 2');
      expect(game.hud.score).toBe(score + golden.scoring.events.levelClear);
    });

    it('lays the gems anew when the room is set right, and is over when the area is begun again', () => {
      const { game, inside } = waiting();
      const { sim } = inside;
      const before = sim.hunt!.gems;
      const { score } = game.hud;
      wait(game, DT, 'X');
      expect(sim.hunt!.gems).not.toBe(before);
      expect(sim.hunt!.gems.length).toBeGreaterThanOrEqual(6);
      expect(sim.foes).toHaveLength(0);
      expect(sim.turrets).toHaveLength(0);
      game.restart!();
      expect(inside.hunt).toBeNull();
      expect(sim.hunt).toBeNull();
      expect(game.waitingForArt).toBe(false);
      expect(sim).toMatchObject({ area: 0, ix: 0 });
      expect(game.hud.score).toBe(score);
    });

    it('waits for the third area the same way, and for nothing that is there', async () => {
      const { game, inside, prepareLevel, arrive } = waiting('calm', 1);
      expect(prepareLevel).toHaveBeenCalledWith(2);
      arrive();
      await settled();
      wait(game, 2.5);
      expect(inside.sim.area).toBe(2);

      const there = open(spec(idea), { prepareLevel: () => null });
      walkOut(there);
      expect(there.inside).toMatchObject({ hunt: null });
      expect(there.inside.sim.area).toBe(1);
    });
  },
);

it('has air enough for a hunt where there is none in the other world', () => {
  const made = open(spec('worlds', 'breath'), { prepareLevel: () => new Promise(() => {}) });
  walkOut(made);
  const { game, inside } = made;
  const gem = inside.sim.hunt!.gems.find(({ w }) => w === 1)!;
  Object.assign(inside.sim.hero, { x: gem.x, y: gem.y });
  inside.sim.w = 1;
  const { health } = inside.sim;
  wait(game, 20);
  expect(inside.sim).toMatchObject({ health, w: 1 });
});

describe('pictures that come while an adventure is played', () => {
  /** Into the next room, as the rules have it. */
  const moveOn = ({ game, inside }: ReturnType<typeof open>) => {
    const { sim } = inside;
    const was = sim.ix;
    const door = sim.room.doors.find(({ to }) => to >= 0)!;
    (sim as unknown as { enter(ix: number, from: null): void }).enter(door.to, null);
    (game as unknown as { moveOn(from: number): void }).moveOn(was);
  };

  it('are worn from the next room on, and the others are not made again', () => {
    const made = open(spec('worlds'));
    const { inside, art, game } = made;
    const first = inside.view.look;
    expect(first.figure('foe1')).toBeUndefined();
    game.render();
    moveOn(made);
    // Nothing came.
    expect(inside.view.look).toBe(first);

    const { heroAct } = art.figures;
    art.figures.foe1 = figure();
    const better = (art.figures.heroWalk = { ...figure(), columns: 8 });
    expect(inside.view.look.figure('foe1')).toBeUndefined();
    moveOn(made);
    const { look } = inside.view;
    expect(look).not.toBe(first);
    expect(look.figure('foe1')).toMatchObject({ columns: 6 });
    expect(look.figure('heroWalk')).toMatchObject({ columns: better.columns });
    // Of the one that did not change, the very same canvas.
    const sheets = (of: Look) =>
      (of as unknown as { figures: Record<string, { sheet: { width: number } }> }).figures;
    expect(sheets(look).heroAct!.sheet).toBe(sheets(first).heroAct!.sheet);
    expect(art.figures.heroAct).toBe(heroAct);
    // And of the one that did, the old one's memory is given back.
    expect(sheets(first).heroWalk!.sheet.width).toBe(0);
    expect(sheets(look).heroWalk!.sheet.width).toBeGreaterThan(0);
  });

  it('take a ground’s place in the area the hero is in, and in one they come to', () => {
    const made = open(spec('worlds'));
    const { inside, art, game } = made;
    const { grounds } = inside.view.look;
    const laid = () => (grounds as unknown as { rooms: Map<string, unknown> }).rooms;
    game.render();
    expect(laid().size).toBeGreaterThan(0);
    moveOn(made);
    expect(laid().size).toBeGreaterThan(0);
    art.grounds[0] = [picture(), picture()];
    moveOn(made);
    expect(laid().size).toBe(0);
    game.render();
    art.grounds[1] = [picture(), picture()];
    moveOn(made);
    expect(laid().size).toBeGreaterThan(0);
  });
});
