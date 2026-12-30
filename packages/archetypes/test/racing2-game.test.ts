import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EngineContext, InputSnapshot } from '@sparkade/engine';
import type { RacingSpec } from '@sparkade/shared';
import golden from '../../generation/golden/golden-racing.json';

/** Stands in for the graphics chip, which tests have none of. */
const chip = vi.hoisted(() => ({
  made: 0,
  entered: 0,
  drawn: 0,
  gone: 0,
  none: false,
  crafts: [] as { spin: number; tread: number }[],
}));
vi.mock('../src/racing2/scene', async (real) => ({
  ...(await real<typeof import('../src/racing2/scene')>()),
  RacingScene: class {
    canvas = {};
    lost = false;
    constructor() {
      if (chip.none) throw new Error('no 3D here');
      chip.made++;
    }
    enter() {
      chip.entered++;
    }
    render(_view: unknown, _s: number, crafts: typeof chip.crafts) {
      chip.drawn++;
      chip.crafts = crafts;
    }
    dispose() {
      chip.gone++;
    }
  },
}));
const { racing2Archetype, racing2Controls, rivalScales, toRacing2Spec, cupSeconds } =
  await import('../src/racing2/index');
const { racing } = await import('../src/racing/index');
const { Racing2Game } = await import('../src/racing2/game');
const { BonusLap } = await import('../src/racing2/bonus-lap');
type Art = import('../src/racing2/index').Racing2Art;
type Game = InstanceType<typeof Racing2Game>;

const spec = toRacing2Spec(golden as unknown as RacingSpec);
const race = (seed: number) => ({ seed, sky: {}, haze: [0.5, 0.5, 0.5] });
const art = (more: Partial<Art> = {}) =>
  ({
    ride: 'kart',
    place: 'land',
    races: { level1: race(7), level2: race(8), level3: race(9) },
    ...more,
  }) as unknown as Art;
const none = { held: false, pressed: false, released: false };
const input = (...pressed: string[]) =>
  Object.fromEntries(
    ['UP', 'DOWN', 'LEFT', 'RIGHT', 'A', 'B', 'X', 'Y', 'L', 'R', 'START', 'SELECT'].map((b) => [
      b,
      pressed.includes(b) ? { held: true, pressed: true, released: false } : none,
    ]),
  ) as unknown as InputSnapshot;

function engineFor(more: Record<string, unknown> = {}) {
  const said: string[] = [];
  const songs: unknown[][] = [];
  const cards = {
    active: false,
    shown: [] as { title: string; artRole: string; lines: string[] }[][],
    show: (c: never) => void cards.shown.push(c),
  };
  const engine = {
    renderer: { clearThrough: () => {} },
    sfx: { play: (e: string) => void said.push(e) },
    music: { playSong: (...a: unknown[]) => void songs.push(a), stopSong: () => {} },
    cards,
    audio: null,
    portrait: 'portrait',
    portraitDefeat: 'sad',
    ...more,
  };
  return { engine: engine as unknown as EngineContext, said, songs, cards };
}
/** One race run by the rivals' own driving, then the button that leads on. */
function runRace(game: Game) {
  for (let k = 0; k < 40; k++) game.update(1 / 60, input());
  game.update(1 / 60, input('A'));
  (game as unknown as { race: { autopilot: boolean } }).race.autopilot = true;
  let k = 0;
  while (game.hud && (game as unknown as { phase: string }).phase === 'race' && k++ < 60 * 440)
    game.update(1 / 60, input());
  expect((game as unknown as { phase: string }).phase).toBe('results');
}
const onward = (game: Game) => {
  for (let k = 0; k < 40; k++) game.update(1 / 60, input());
  game.update(1 / 60, input('A'));
};

describe('racing2 cup', () => {
  beforeEach(
    () => void Object.assign(chip, { made: 0, entered: 0, drawn: 0, gone: 0, none: false }),
  );

  it('runs three races on one set of graphics, tells its story and ends in a result', () => {
    const { engine, songs, cards, said } = engineFor();
    const game = new Racing2Game(engine, spec, art());
    game.start();
    expect(cards.shown[0]![0]).toMatchObject({ artRole: 'intro', lines: spec.story.intro });
    for (const [level, name] of ['level1', 'level2', 'level3'].entries()) {
      expect(songs.at(-1)).toEqual([spec.levels[level]!.musicSong, name]);
      runRace(game);
      expect(game.result).toBeNull();
      onward(game);
    }
    expect(chip).toMatchObject({ made: 1, entered: 2, gone: 0 });
    // The last lap of the last race has its own music.
    expect(songs.at(-1)![1]).toBe('boss');
    expect(songs).toHaveLength(4);
    expect(cards.shown.map((c) => c[0]!.artRole)).toEqual(['intro', 'intro', 'boss']);
    expect(cards.shown[2]![0]!.lines.join(' ')).toContain(spec.boss.title);
    expect(new Set(said)).toContain('uiSelect');
    onward(game);
    expect(cards.shown.at(-1)![0]!.artRole).toMatch(/victory|defeat/);
    const { result } = game;
    expect(result!.outcome).toBe(cards.shown.at(-1)![0]!.artRole === 'victory' ? 'won' : 'lost');
    expect(result!.score % 1000).toBe(0);
    expect(game.complete).toBe(true);
    game.dispose();
    expect(chip.gone).toBe(1);
  }, 60_000);

  it.each([
    ['runner', 'UP', 'DOWN'],
    ['mount', 'UP', 'DOWN'],
    ['swimmer', 'DOWN', 'UP'],
  ] as const)('leaps on a %s with the stick (%s), steering or not', (ride, leaps, other) => {
    const { engine } = engineFor();
    const game = new Racing2Game(engine, spec, art({ ride }));
    game.start();
    const inside = game as unknown as {
      race: { race: { countdown: number; racers: { s: number }[] }; bodies: { y: number }[] };
    };
    for (let k = 0; k < 20; k++) game.update(1 / 60, input());
    game.update(1 / 60, input('A'));
    /** How low and how high it was in so many seconds with these held. */
    const over = (seconds: number, ...held: string[]) => {
      let [low, high] = [0, 0];
      for (let k = 0; k < seconds * 60; k++) {
        game.update(1 / 60, input('B', ...held));
        const { y } = inside.race.bodies[0]!;
        [low, high] = [Math.min(low, y), Math.max(high, y)];
      }
      return { low, high };
    };
    while (inside.race.race.countdown > 0) over(0.1);
    // The other way does nothing, and going straight on neither.
    const calm = over(1);
    const wrong = over(1, other);
    expect(Math.max(calm.high, wrong.high)).toBeLessThan(0.6);
    for (const steer of [[], ['LEFT']]) {
      const down = over(ride === 'swimmer' ? 0.8 : 0.1, leaps, ...steer);
      if (ride === 'swimmer') expect(down.low).toBeLessThan(-0.7);
      const up = over(1.6, ...steer);
      expect(Math.max(down.high, up.high)).toBeGreaterThan(1);
    }
    // Held on, it is one leap and not a string of them.
    if (ride !== 'swimmer') {
      over(1.6, leaps);
      expect(over(1, leaps).high).toBeLessThan(0.6);
    }
  });

  it('runs a race again without counting it twice', () => {
    const { engine } = engineFor();
    const game = new Racing2Game(engine, spec, art());
    game.start();
    runRace(game);
    const { score } = game.hud;
    expect(score).toBeGreaterThan(0);
    game.restart();
    expect(game.hud.score).toBeLessThan(1000);
    // The same course: its graphics are still there.
    expect(chip).toMatchObject({ made: 1, entered: 0 });
    runRace(game);
    expect(game.hud.score).toBeLessThanOrEqual(9000);
  }, 60_000);

  it('rolls the wheels with the speed, and never so fast that they seem to run back', () => {
    const { engine } = engineFor();
    const game = new Racing2Game(engine, spec, art());
    game.start();
    const inside = game as unknown as { race: { autopilot: boolean; race: { countdown: number } } };
    const spins = () => {
      game.render();
      return chip.crafts.map(({ spin }) => spin);
    };
    const grid = spins();
    for (let k = 0; k < 20; k++) game.update(1 / 60, input());
    game.update(1 / 60, input('A'));
    expect(inside.race.race.countdown).toBeGreaterThan(0);
    expect(spins()).toEqual(grid);
    inside.race.autopilot = true;
    let before = spins();
    let most = 0;
    // What the Pi 3 does at its slowest: 45 pictures a second.
    for (let k = 0; k < 45 * 30; k++) {
      game.update(1 / 45, input());
      const now = spins();
      now.forEach((spin, i) => {
        expect(spin).toBeGreaterThanOrEqual(before[i]!);
        most = Math.max(most, spin - before[i]!);
      });
      before = now;
    }
    expect(most).toBeGreaterThan(0.2);
    // Half a lug a picture looks the same both ways.
    expect(most).toBeLessThan(0.42);
  });

  describe('while the next race is still being made', () => {
    const held = { ...input(), B: { held: true, pressed: false, released: false } };
    /** Race 1 is run and the button pressed; `arrive` says race 2 is made. */
    const waiting = () => {
      let arrive!: () => void;
      const made = new Promise<void>((resolve) => (arrive = resolve));
      const prepareLevel = vi.fn((level: number) => (level === 1 ? made : null));
      const { engine, said, cards, songs } = engineFor({ lateArt: { prepareLevel } });
      const game = new Racing2Game(engine, spec, art());
      game.start();
      runRace(game);
      onward(game);
      const inside = game as unknown as {
        phase: string;
        bonus: { count: number } | null;
        race: { alone: boolean; race: { over: boolean; racers: { s: number; speed: number }[] } };
      };
      const drive = (seconds: number) => {
        for (let k = 0; k < seconds * 60; k++) game.update(1 / 60, held);
      };
      return { game, inside, drive, arrive, prepareLevel, said, cards, songs };
    };

    it('gives the player a lap to themselves, which ends when it is there', async () => {
      const { game, inside, drive, arrive, prepareLevel, said, cards, songs } = waiting();
      expect(prepareLevel).toHaveBeenCalledWith(1);
      const { score } = game.hud;
      const { shown } = cards;
      const [cardsBefore, songsBefore] = [shown.length, songs.length];
      expect(inside.phase).toBe('results');
      expect(game.waitingForArt).toBe(true);
      drive(1);
      expect(inside.phase).toBe('lap');
      expect(inside.race.alone).toBe(true);
      // On the course just raced: nothing is laid or loaded for it.
      expect(chip).toMatchObject({ made: 1, entered: 0 });
      said.length = 0;
      // Longer than a race may take: it neither ends nor counts.
      drive(480);
      expect(inside.phase).toBe('lap');
      expect(inside.race.race.over).toBe(false);
      expect(inside.bonus!.count).toBeGreaterThan(20);
      expect(new Set(said)).toContain('pickup');
      expect(game.hud.score).toBe(score);
      expect(game.result).toBeNull();
      game.render();
      expect(shown).toHaveLength(cardsBefore);

      arrive();
      await Promise.resolve();
      await Promise.resolve();
      drive(1);
      // It is said first.
      expect(inside.phase).toBe('lap');
      drive(2);
      expect(inside.phase).toBe('title');
      expect(game.waitingForArt).toBe(false);
      expect(chip.entered).toBe(1);
      expect(shown.at(-1)![0]!.title).toBe(spec.levels[1]!.name);
      expect(songs).toHaveLength(songsBefore + 1);
      runRace(game);
      onward(game);
      expect(inside.phase).toBe('title');
    }, 60_000);

    it('goes straight on when it was only a moment away', async () => {
      const { inside, drive, arrive } = waiting();
      drive(0.2);
      arrive();
      await Promise.resolve();
      await Promise.resolve();
      drive(0.1);
      expect(inside.phase).toBe('title');
    }, 60_000);

    it('can run the race before it again instead', async () => {
      const { game, inside, drive, arrive } = waiting();
      drive(3);
      expect(inside.phase).toBe('lap');
      game.restart();
      expect(inside.phase).toBe('title');
      expect(game.waitingForArt).toBe(false);
      expect(game.hud.score).toBeLessThan(1000);
      // What was waited for changes nothing now.
      arrive();
      await Promise.resolve();
      onward(game);
      drive(5);
      expect(inside.phase).toBe('race');
      expect(chip).toMatchObject({ made: 1, entered: 0 });
      game.dispose();
    }, 60_000);

    it.each(['hover', 'kart', 'moto', 'jetski', 'runner'] as const)(
      'has sparks to take and nothing to trip over for a %s',
      (ride) => {
        const { engine } = engineFor();
        const game = new Racing2Game(engine, spec, art({ ride }));
        const { race } = game as unknown as { race: ConstructorParameters<typeof BonusLap>[2] };
        const lap = new BonusLap({} as never, { seed: 7, level: 0, place: 'land', ride }, race);
        lap.race.autopilot = true;
        for (let k = 0; k < 60 * 60; k++) {
          lap.race.update(1 / 60, input());
          lap.step(1 / 60);
          expect(lap.race.cues).not.toContain('hit');
        }
        expect(lap.count).toBeGreaterThan(5);
        const specks = lap.specks();
        expect(specks.length).toBeGreaterThan(4);
        expect(specks.length).toBeLessThan(50);
        for (const { x, y, z } of specks) expect(Number.isFinite(x + y + z)).toBe(true);
      },
      60_000,
    );
  });

  it('drives itself in a demo', () => {
    const { engine } = engineFor({ attract: true });
    const game = new Racing2Game(engine, spec, art({ startAt: 2 }));
    for (let k = 0; k < 60 * 12; k++) game.update(1 / 60, input());
    expect(
      (game as unknown as { race: { race: { racers: { s: number }[] } } }).race.race.racers[0]!.s,
    ).toBeGreaterThan(150);
  });
});

describe('racing2 archetype', () => {
  beforeEach(
    () => void Object.assign(chip, { made: 0, entered: 0, drawn: 0, gone: 0, none: false }),
  );

  it('is the racing game it was designed as without art, or without 3D graphics', () => {
    const plain = { start: vi.fn(), update: vi.fn(), dispose: vi.fn() };
    const create = vi.spyOn(racing, 'create').mockReturnValue(plain as never);
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { engine } = engineFor();
    racing2Archetype().create(engine, spec);
    expect(create.mock.calls[0]![1].archetype).toBe('racing');
    chip.none = true;
    racing2Archetype(art()).create(engine, spec).start();
    expect(create).toHaveBeenCalledTimes(2);
    expect(plain.start).toHaveBeenCalledTimes(1);
    // The graphics chip is taken away in the middle of a game.
    chip.none = false;
    const game = racing2Archetype(art()).create(engine, spec);
    expect(game.worldCanvas).toBeTruthy();
    (game as unknown as { game: { race: { scene: { lost: boolean } } } }).game.race.scene.lost =
      true;
    game.update(1 / 60, input());
    expect(create).toHaveBeenCalledTimes(3);
    expect(plain.update).toHaveBeenCalledTimes(1);
    expect(game.worldCanvas).toBeNull();
    create.mockRestore();
    error.mockRestore();
  });

  it('keeps V1’s rules for a design and has its own controls and length', () => {
    expect(spec).toMatchObject({ archetype: 'racing2', lighting: 'none' });
    expect(spec.weather).toBeUndefined();
    expect(racing2Archetype().lint(spec)).toEqual(racing.lint(golden as never));
    const runner = racing2Archetype(art({ ride: 'runner' }));
    expect(runner).toMatchObject({ id: 'racing2', painted: true, ownCanvas: true });
    // What leaps does it with the stick, which the steering hand is on.
    for (const [ride, button, label] of [
      ['runner', 'UP', 'JUMP'],
      ['mount', 'UP', 'LEAP'],
      ['swimmer', 'DOWN', 'HOLD TO DIVE, LET GO TO LEAP'],
      ['kart', 'L', 'SLIDE, LET GO FOR A PUSH'],
    ] as const) {
      const help = racing2Controls(ride);
      expect(help.find((c) => c.button === button)!.label).toBe(label);
      expect(help.some((c) => c.button === 'L')).toBe(button === 'L');
    }
    expect(runner.controlHelp).toEqual(racing2Controls('runner'));
    for (const ride of ['hover', 'kart', 'moto', 'jetski', 'runner'] as const) {
      expect(cupSeconds(ride)).toBeGreaterThan(200);
      expect(cupSeconds(ride)).toBeLessThan(560);
    }
  });

  it('gives the design’s fastest rival the fastest pace, less in an easy game', () => {
    const level = {
      rivals: [{ topScale: 0.9 }, { topScale: 0.96 }, { topScale: 0.93 }, { topScale: 0.88 }],
    };
    const at = (difficulty: string) => rivalScales({ levels: [level], difficulty } as never, 0);
    expect(at('standard')).toEqual([0.975, 1, 0.99, 0.96]);
    expect(at('chill')[1]).toBeLessThan(0.96);
    expect(at('spicy')[1]).toBeGreaterThan(1);
  });

  it('draws the numbers over a race now and then, and everything else every frame', () => {
    let cleared = 0;
    const { engine, cards } = engineFor({
      renderer: { clearThrough: () => void cleared++, ctx: {} },
    });
    const game = new Racing2Game(engine, spec, art());
    const drawn = vi
      .spyOn((game as unknown as { race: { drawHud(): void } }).race, 'drawHud')
      .mockImplementation(() => {});
    const frames = (n: number) => {
      const before = cleared;
      for (let k = 0; k < n; k++) {
        game.render();
        if ((game as unknown as { phase: string }).phase === 'race') game.renderHud();
      }
      return cleared - before;
    };
    expect(frames(6)).toBe(6);
    for (let k = 0; k < 40; k++) game.update(1 / 60, input());
    game.update(1 / 60, input('A'));
    expect(frames(9)).toBe(3);
    // Never drawn over what was not cleared.
    expect(drawn).toHaveBeenCalledTimes(3);
    // What the host draws over a race needs a clean screen each time.
    game.setPaused(true);
    expect(frames(5)).toBe(5);
    game.setPaused(false);
    cards.active = true;
    expect(frames(5)).toBe(5);
  });
});
