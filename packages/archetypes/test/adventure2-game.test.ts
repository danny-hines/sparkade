// The two-worlds adventure as the engine runs it, with no pictures at all: a
// whole game from the first card to the last, and what the buttons do.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CardContent, EngineContext, InputSnapshot } from '@sparkade/engine';
import {
  LOGICAL_BUTTONS,
  type Adventure2Foe,
  type Adventure2Spec,
  type AdventureSpec,
  type LogicalButton,
} from '@sparkade/shared';
import { adventure2Archetype, makeDungeon, toAdventure2Spec } from '../src/adventure2/index';
import { Look, type Adventure2Art } from '../src/adventure2/look';
import type { Foe, Adventure2Sim } from '../src/adventure2/sim';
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

/** Pictures nobody looks at. */
const drawn = { count: 0 };
const context = (): CanvasRenderingContext2D =>
  new Proxy({} as Record<string, unknown>, {
    get: () => () => void drawn.count++,
    set: () => true,
  }) as unknown as CanvasRenderingContext2D;
beforeEach(() => {
  drawn.count = 0;
  const canvas = () => ({ width: 1, height: 1, getContext: context });
  vi.stubGlobal('document', { createElement: canvas });
});
afterEach(() => void vi.unstubAllGlobals());

const spec = (law: Adventure2Spec['quest']['law'] = 'calm'): Adventure2Spec =>
  toAdventure2Spec(golden as unknown as AdventureSpec, {
    version: 1,
    idea: 'worlds',
    names: ['Noon', 'Midnight'],
    tool: 'Moon Glass',
    shard: 'Bell Shard',
    weapon: 'sword',
    law,
    temper: 'embers',
    areas: makeDungeon(7919, law).map((rooms, n) => ({
      name: `Area ${n + 1}`,
      line: 'Go on.',
      weather: ['none', 'snow'] as const,
      rooms,
    })),
  });

interface Inside {
  sim: Adventure2Sim;
  phase: string;
  map: boolean;
  slide: object | null;
}
function open(
  startAt = 0,
  more: Partial<EngineContext> = {},
  made = spec(),
  figures: Adventure2Art['figures'] = {},
) {
  const cards: CardContent[] = [];
  const songs: unknown[][] = [];
  const stub = stubEngine(goldenPlatformerSpec());
  const engine: EngineContext = Object.assign(stub, {
    renderer: {
      ctx: context(),
      theme: new Proxy({}, { get: () => '#ffffff' }),
      rect: () => undefined,
      frame: () => undefined,
      text: () => undefined,
      dim: () => undefined,
    },
    cards: {
      show: (list: CardContent[], done: () => void) => {
        cards.push(...list);
        done();
      },
    },
    music: {
      playJingle: (): void => undefined,
      playSong: (...song: unknown[]): void => void songs.push(song),
      stopSong: (): void => undefined,
    },
    ...more,
  });
  const archetype = adventure2Archetype({
    glow: ['#ffffff', '#88ccff'],
    figures,
    props: {},
    grounds: [],
    startAt,
  });
  const game = archetype.create(engine, made);
  game.start();
  return { game, inside: game as unknown as Inside, cards, songs, made, archetype };
}

describe('adventure2 as a game', () => {
  it.each([
    [6, 6, 3, 6, 3, [1, 2, 3, 4], 5],
    [8, 8, 3, 4, 6, [1, 2, 3, 4, 5, 6], 7],
  ])(
    'plays a hero painted in %i frames for each way to face',
    (frames, walkColumns, walkRows, columns, rows, swing, hurt) => {
      const sheet = (columns: number, rows: number) => ({
        columns,
        rows,
        cell: [40, 50] as const,
        foot: [20, 40] as const,
        image: {} as HTMLImageElement,
      });
      const shown = vi.spyOn(Look.prototype, 'frame');
      const { game, inside } = open(0, {}, spec(), {
        heroWalk: sheet(walkColumns, walkRows),
        heroAct: sheet(columns, rows),
      });
      /** The sheet and the frame in it for each step, facing right. */
      const play = (steps: number, ...pressed: LogicalButton[]) => {
        const seen: string[] = [];
        for (let i = 0; i < steps; i++) {
          game.update(DT, input(...pressed));
          shown.mockClear();
          game.render();
          const hero = shown.mock.calls.find(([, name]) => name.startsWith('hero'));
          if (hero) seen.push(`${hero[1]} ${hero[2] - frames}`);
        }
        return [...new Set(seen)];
      };
      expect(play(50, 'RIGHT').sort()).toEqual(
        Array.from({ length: frames }, (_, n) => `heroWalk ${n}`),
      );
      expect(play(3)).toContain('heroAct 0');
      expect([...play(1, 'B'), ...play(14)]).toEqual([...swing, 0].map((n) => `heroAct ${n}`));
      Object.assign(inside.sim.hero, { knock: 0.1, safe: 1 });
      expect(play(1)).toEqual([`heroAct ${hurt}`]);
      shown.mockRestore();
    },
  );

  it.each([
    [6, 6, 3, [0, 1, 2, 3], [4], [5], [0]],
    [12, 6, 6, [0, 1, 2, 3, 4, 5, 6, 7], [8, 9], [10, 11], [11, 8]],
  ])(
    'plays a foe painted in %i frames for each way to face',
    (frames, columns, rows, steps, wind, lunge, rest) => {
      const sheet = {
        columns,
        rows,
        cell: [40, 50] as const,
        foot: [20, 40] as const,
        image: {} as HTMLImageElement,
      };
      const shown = vi.spyOn(Look.prototype, 'frame');
      const { game, inside } = open(0, {}, spec(), { foe1: sheet, foe2: sheet });
      const { sim } = inside;
      const { makeFoe } = sim as unknown as { makeFoe(foe: Adventure2Foe): Foe };
      const foe = makeFoe.call(sim, { kind: 'grunt', x: 5, y: 5, w: sim.w });
      Object.assign(foe, { notice: 0, face: 0 });
      sim.foes.splice(0, sim.foes.length, foe);
      const seen = (state: 'walk' | 'wind' | 'lunge' | 'rest', long: number) => {
        const all = Array.from({ length: Math.round(long * 60) }, (_, n) => {
          Object.assign(foe, { state, t: n / 60 });
          shown.mockClear();
          game.render();
          return shown.mock.calls.find(([, name]) => name.startsWith('foe'))![2] - frames;
        });
        return [...new Set(all)];
      };
      expect(seen('walk', 0.7)).toEqual(steps);
      expect(seen('wind', 0.42)).toEqual(wind);
      expect(seen('lunge', 0.17)).toEqual(lunge);
      expect(seen('rest', 0.6)).toEqual(rest);
      shown.mockRestore();
    },
  );

  it.each([
    [6, 3, 2, [0, 1], [2, 3], [4, 5], [0, 1]],
    [16, 4, 4, [0, 1, 2, 3, 4, 5, 6, 7], [8, 9, 10, 11, 12], [13, 14, 15], [1]],
  ])(
    'plays a guardian painted in %i frames',
    (_frames, columns, rows, steps, raise, stuck, waiting) => {
      const guardian = {
        columns,
        rows,
        cell: [80, 88] as const,
        foot: [40, 68] as const,
        image: {} as HTMLImageElement,
      };
      const shown = vi.spyOn(Look.prototype, 'frame');
      const { game, inside } = open(3, {}, spec(), { guardian });
      const { sim } = inside;
      const b = sim.guardian!;
      const seen = (state: 'stalk' | 'raise' | 'stuck', long: number) => {
        const all = Array.from({ length: Math.floor(long * 60) }, (_, n) => {
          game.update(DT, input());
          Object.assign(b, { state, t: n / 60, need: 1.05, long: 2.1, w: sim.w });
          shown.mockClear();
          game.render();
          return shown.mock.calls.find(([, name]) => name === 'guardian')![2];
        });
        return [...new Set(all)];
      };
      expect(seen('stalk', 1.2).sort()).toEqual(steps);
      expect(seen('raise', 1.05)).toEqual(raise);
      expect(seen('stuck', 2.1).sort()).toEqual(stuck);
      const away = Array.from({ length: 40 }, () => {
        game.update(DT, input());
        Object.assign(b, { state: 'stalk', t: 0, away: 0, w: 1 - sim.w });
        shown.mockClear();
        game.render();
        return shown.mock.calls.find(([, name]) => name === 'guardian')![2];
      });
      expect([...new Set(away)].sort()).toEqual(waiting);
      shown.mockRestore();
    },
  );

  it('plays itself from the first card to the victory, drawing every frame', () => {
    const { game, inside, cards, songs, made } = open(0, { attract: true });
    let frames = 0;
    for (; !game.result && frames < 60 * 900; frames++) {
      game.update(DT, input());
      if (frames % 7) continue;
      game.render();
      game.renderHud!();
    }
    expect(game.result?.outcome, `stopped in ${inside.sim.area}:${inside.sim.ix}`).toBe('won');
    expect(game.result!.score).toBeGreaterThan(0);
    expect(drawn.count).toBeGreaterThan(1000);
    const titles = cards.map((card) => card.title);
    for (const title of ['Area 1', 'Area 2', 'Area 3', 'Moon Glass', made.boss.name])
      expect(titles).toContain(title);
    expect(cards.at(-1)!.artRole).toBe('victory');
    expect(songs).toEqual([
      ['theme', 'level1'],
      ['theme', 'level2'],
      ['theme', 'level3'],
      ['boss'],
    ]);
  });

  it('shows the guardian’s own face where it speaks, and the player’s on every other card', () => {
    const player = { of: 'player' } as unknown as CanvasImageSource;
    const cut: unknown[][] = [];
    const canvas = (made: object) =>
      new Proxy({} as Record<string, unknown>, {
        get: (_, key) =>
          key === 'drawImage' ? (...a: unknown[]) => cut.push([made, ...a]) : () => 0,
        set: () => true,
      });
    vi.stubGlobal('document', {
      createElement: () => {
        const made = { width: 1, height: 1, getContext: (): unknown => canvas(made) };
        return made;
      },
    });
    const image = { width: 1600, height: 1504, of: 'guardian' } as unknown as HTMLCanvasElement;
    const guardian = { image, columns: 4, rows: 4, cell: [100, 94], foot: [50, 73] } as const;
    const faces = (figures: Adventure2Art['figures']) =>
      open(3, { portrait: player }, spec(), figures).cards.map((card) => ({
        role: card.artRole,
        own: card.portrait !== player,
        face: card.portrait,
      }));
    const shown = faces({ guardian });
    expect(shown.filter((card) => card.own)).toHaveLength(1);
    const { role, face } = shown.at(-1)!;
    expect(role).toBe('boss');
    expect(face).toMatchObject({ width: 128, height: 128 });
    // Its head and shoulders in the first frame, filling the card's square.
    const [, , ...where] = cut.find(([made, , ...rest]) => made === face && rest.length === 8)!;
    expect(where).toEqual([144, 120, 144, 144, 0, 0, 128, 128]);
    // Nobody painted it: the card is as it was.
    expect(faces({}).every((card) => !card.own)).toBe(true);
  });

  it('opens at the guardian when asked to, as a trial does', () => {
    const { inside, cards, made } = open(3);
    expect(inside.sim.guardian).not.toBeNull();
    expect(cards.at(-1)!.title).toBe(made.boss.name);
    // The rooms of a dead end come after the guardian's in the list.
    const other = spec();
    makeDungeon(1, 'calm').forEach((rooms, n) => (other.quest.areas[n]!.rooms = rooms));
    expect(other.quest.areas[2]!.rooms.at(-1)!.kind).not.toBe('guardian');
    expect(open(3, {}, other).inside.sim.guardian).not.toBeNull();
  });

  it('stands still while the map is open, and closes it again', () => {
    const { game, inside } = open();
    game.update(DT, input('SELECT'));
    expect(inside.map).toBe(true);
    game.renderHud!();
    const { x } = inside.sim.hero;
    game.update(DT, input('RIGHT'));
    expect(inside.sim.hero.x).toBe(x);
    game.update(DT, input('SELECT'));
    game.update(DT, input('RIGHT'));
    expect(inside.sim.hero.x).toBeGreaterThan(x);
  });

  it('ends in defeat once the last life is gone', () => {
    const { game, inside, cards } = open();
    for (let life = 0; life < 4; life++) {
      inside.sim.health = 1;
      Object.assign(inside.sim.hero, { fallen: 0.01 });
      for (let n = 0; n < 5; n++) game.update(DT, input());
    }
    expect(game.result?.outcome).toBe('lost');
    expect(cards.at(-1)!.artRole).toBe('defeat');
  });

  it('is long enough, names its buttons and passes its own checks', () => {
    const { archetype, made } = open();
    expect(archetype.estimateDurationS(made)).toBeGreaterThan(300);
    expect(archetype.lint(made)).toEqual([]);
    const help = archetype.controlHelpFor!(made);
    expect(help.find((h) => h.button === 'A')!.label).toContain('Midnight');
    const shut = structuredClone(made);
    const [first] = shut.quest.areas[0]!.rooms;
    (first!.worlds as unknown as string[][])[1] = Array.from({ length: 16 }, () => '#'.repeat(32));
    expect(archetype.lint(shut).map((issue) => issue.path)).toContain('/quest/areas/0/rooms/0');
  });
});
