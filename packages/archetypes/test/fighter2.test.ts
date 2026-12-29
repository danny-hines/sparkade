import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { LOGICAL_BUTTONS, type FighterSpec } from '@sparkade/shared';
import {
  Rng,
  STEP,
  type CardContent,
  type EngineContext,
  type InputSnapshot,
} from '@sparkade/engine';
import { createFighterGame, FLOOR_Y, type Actor, type Move } from '../src/fighter/game';
import { toFighter2Spec } from '../src/fighter2/index';
import type { FighterHit, FighterLook, FighterScene } from '../src/fighter/look';
import {
  attackFrame,
  frameOf,
  newMotion,
  stepMotion,
  type FighterMoves,
} from '../src/fighter2/frames';

const golden = JSON.parse(
  readFileSync(join(__dirname, '../../generation/golden/golden-fighter.json'), 'utf8'),
) as FighterSpec;

const moves: FighterMoves = {
  walk: { frames: 8, stride: 80 },
  idle: { frames: ['idle0', 'idle1'], beatS: 0.2 },
  attacks: {
    punchHigh: {
      startup: [['wind', 1]],
      active: [['out', 1]],
      recovery: [
        ['out', 1],
        ['back', 3],
      ],
    },
  },
  jump: [
    ['up', -190],
    ['top', 170],
    ['down', 999],
  ],
  win: { frames: ['win0', 'win1', 'win2', 'win3'], beatS: 0.12 },
};
const punch = { startup: 0.1, active: 0.05, recovery: 0.2 } as Move;
const actor = (over: Partial<Actor> = {}): Actor =>
  ({ state: 'idle', x: 100, y: FLOOR_Y, vx: 0, vy: 0, facing: 1, crouch: false, ...over }) as Actor;

describe('the design of a painted fight', () => {
  it('lays no tint and no fog over the paintings, and keeps other weather', () => {
    const dressed: FighterSpec = { ...golden, lighting: 'dusk', weather: 'fog' };
    expect(toFighter2Spec(dressed)).toMatchObject({
      archetype: 'fighter2',
      lighting: 'none',
      weather: 'none',
    });
    expect(toFighter2Spec({ ...dressed, weather: 'rain' }).weather).toBe('rain');
    const { weather: _, ...plain } = dressed;
    expect('weather' in toFighter2Spec(plain as FighterSpec)).toBe(false);
  });
});

describe('painted fighter frames', () => {
  it('follows the timing of the rules, not of the sheet', () => {
    const at = (t: number) => attackFrame(moves.attacks.punchHigh!, punch, t);
    expect([0, 0.09, 0.1, 0.149, 0.16, 0.19, 0.21, 0.34, 0.5].map(at)).toEqual([
      'wind',
      'wind',
      'out',
      'out',
      'out',
      'out',
      'back',
      'back',
      'back',
    ]);
  });

  it('walks by the ground covered, and backward when backing off', () => {
    const m = newMotion();
    const a = actor({ state: 'walk', vx: 60 });
    const seen: string[] = [];
    for (let i = 0; i < 4; i++) {
      stepMotion(m, a, moves, 0.02, 10.1, -1, false);
      seen.push(frameOf(m, a, moves, null));
    }
    stepMotion(m, a, moves, 0.02, -10.1, -1, false);
    seen.push(frameOf(m, a, moves, null));
    expect(seen).toEqual(['walk1', 'walk2', 'walk3', 'walk4', 'walk3']);
  });

  it('plays the fall once and stays down', () => {
    const m = newMotion();
    const a = actor({ state: 'ko' });
    const seen = new Set<string>();
    for (let i = 0; i < 90; i++) {
      stepMotion(m, a, moves, 1 / 60, 0, i / 60, false);
      seen.add(frameOf(m, a, moves, null));
    }
    expect([...seen]).toEqual(['fall1', 'fall2', 'fall3', 'fall4', 'fall5']);
    expect(frameOf(m, a, moves, null)).toBe('fall5');
  });

  it('lets a last blow finish, then shows the winner winning', () => {
    const m = newMotion();
    const a = actor({ state: 'attack', move: 'punchHigh', moveT: 0.12 });
    stepMotion(m, a, moves, 0.02, 0, 0.1, true);
    expect(frameOf(m, a, moves, punch)).toBe('out');
    stepMotion(m, a, moves, 0.02, 0, 0.5, true);
    expect(frameOf(m, a, moves, punch)).toBe('idle0');
    for (let t = 0.8; t < 2; t += 0.02) stepMotion(m, a, moves, 0.02, 0, t, true);
    expect(frameOf(m, a, moves, punch)).toBe('win3');
  });
});

/** A look that draws nothing and writes down what it is told. */
class Notes implements FighterLook {
  readonly stage = { min: 26, max: 514, startGap: 150, maxGap: 220 };
  readonly roundEndS = 3;
  hits: FighterHit[] = [];
  scenes = 0;
  thrown = 0;
  track = (bout: number) => (['level1', 'level2', 'level3', 'boss'] as const)[bout]!;
  gaps: number[] = [];
  last: FighterScene | null = null;
  reset(): void {}
  pace(): number {
    return 1;
  }
  step(_dt: number, scene: FighterScene): void {
    this.last = scene;
    this.scenes++;
    this.thrown = Math.max(this.thrown, scene.pulses.length);
    this.gaps.push(Math.abs(scene.o.x - scene.p.x));
  }
  hit(hit: FighterHit): void {
    this.hits.push(hit);
  }
  parry(): void {}
  draw(): void {}
  drawHud(): void {}
}

const PLAYER_FACE = { of: 'player' } as unknown as CanvasImageSource;
const BOSS_FACE = { of: 'boss' } as unknown as CanvasImageSource;

function boot(look: FighterLook, spec = golden) {
  const calls: string[] = [];
  const songs: unknown[][] = [];
  const shown: CardContent[] = [];
  const note = (name: string) => () => void calls.push(name);
  const engine = {
    rng: new Rng(4),
    portrait: PLAYER_FACE,
    cards: {
      show: (cards: CardContent[], done: () => void) => (shown.push(...cards), done()),
    },
    music: {
      playJingle: note('jingle'),
      playSong: (...song: unknown[]) => void songs.push(song),
      stopSong: note('stop'),
    },
    sfx: { play: note('sfx') },
    particles: { burst: note('particles') },
    camera: { snap: note('snap') },
    shake: note('shake'),
    hitStop: note('hitStop'),
    fighterAtlases: null,
    fighterArenaAtlas: null,
  } as unknown as EngineContext;
  const game = createFighterGame(engine, spec, look);
  game.start();
  return { game, calls, songs, shown };
}

const input = (...held: string[]): InputSnapshot =>
  Object.fromEntries(
    LOGICAL_BUTTONS.map((b) => [b, { held: held.includes(b), pressed: false, released: false }]),
  ) as unknown as InputSnapshot;

describe('a fight with a look', () => {
  it('starts without the pixel roster and draws its own bars', () => {
    const { game } = boot(new Notes());
    expect(game.renderHud).toBeTypeOf('function');
    expect(() => (game.render(), game.renderHud!())).not.toThrow();
  });

  it('starts at the look’s distance and never leaves its view', () => {
    const look = new Notes();
    const { game } = boot(look);
    for (let i = 0; i < 60 * 9; i++) game.update(STEP, input('LEFT'));
    expect(look.gaps[0]).toBeCloseTo(150);
    expect(Math.max(...look.gaps)).toBeLessThanOrEqual(220.01);
    expect(look.last!.p.x).toBeGreaterThanOrEqual(26);
  });

  it('is told of every blow, which shakes and sparks only in the look', () => {
    const look = new Notes();
    const { game, calls } = boot(look);
    for (let i = 0; i < 60 * 40 && !look.hits.some((h) => h.ko); i++) game.update(STEP, input());
    expect(look.hits.length).toBeGreaterThan(3);
    expect(look.hits.every((h) => h.by === 'o')).toBe(true);
    expect(look.hits.at(-1)!.ko).toBe(true);
    expect(calls).not.toContain('shake');
    expect(calls).not.toContain('particles');
  });

  it('leaves the synthesizer alone when the look has recordings, and only then', () => {
    const plain = boot(new Notes());
    const recorded = Object.assign(new Notes(), {
      recorded: true,
      opening: vi.fn(),
      ending: vi.fn(),
    });
    const own = boot(recorded);
    for (const { game } of [plain, own])
      for (let i = 0; i < 60 * 40; i++) game.update(STEP, input());
    expect(plain.calls).toContain('sfx');
    expect(plain.calls).toContain('jingle');
    expect(own.calls).not.toContain('sfx');
    expect(own.calls).not.toContain('jingle');
    expect(recorded.opening).toHaveBeenCalled();
    expect(plain.game.soundEnding!('won')).toBe(false);
    expect(own.game.soundEnding!('lost')).toBe(true);
    expect(recorded.ending).toHaveBeenCalledWith(false);
  });

  it('asks for the recorded music of its bout, and stays with the song without one', () => {
    const song = golden.levels[0]!.musicSong;
    expect(boot(new Notes()).songs.at(-1)).toEqual([song, 'level1']);
    const plain = new Notes();
    Object.assign(plain, { track: undefined });
    expect(boot(plain).songs.at(-1)).toEqual([song]);
  });

  it('shows the boss’s own face where the boss speaks, and the player’s on every other card', () => {
    const last = golden.levels.length;
    const bossCard = (look: Notes, startAt: number) => {
      const { shown } = boot(Object.assign(look, { startAt }));
      const faces = shown.filter((card) => card.portrait);
      return { faces, boss: faces.find((card) => card.artRole === 'boss') };
    };
    const faceOf = vi.fn(() => BOSS_FACE);
    const own = bossCard(Object.assign(new Notes(), { faceOf }), last);
    expect(own.boss).toMatchObject({ title: golden.boss.name, portrait: BOSS_FACE });
    expect(own.faces.filter((card) => card.portrait === BOSS_FACE)).toHaveLength(1);
    expect(faceOf).toHaveBeenCalledWith(last);
    const first = bossCard(Object.assign(new Notes(), { faceOf }), 0);
    expect(first.boss).toBeUndefined();
    expect(first.faces.every((card) => card.portrait === PLAYER_FACE)).toBe(true);
    // Without a face of its own, or from an older look, the card is as it was.
    expect(bossCard(new Notes(), last).boss!.portrait).toBe(PLAYER_FACE);
    const none = Object.assign(new Notes(), { faceOf: () => null });
    expect(bossCard(none, last).boss!.portrait).toBe(PLAYER_FACE);
  });

  it('sees which bout it is, what is in the air and how each fighter fights', () => {
    const look = new Notes();
    const ranged = structuredClone(golden);
    for (const who of [ranged.player, ranged.levels[0]!.opponent])
      Object.assign(who, {
        combatProfile: 'rangedControl',
        projectile: { name: 'Hot Loaf', kind: 'fireball' },
      });
    const { game } = boot(look, ranged);
    for (let i = 0; i < 60 * 25; i++) game.update(STEP, input());
    expect(look.last!.bout).toBe(0);
    expect(look.last!.status.p).toMatch(/CAST|RECHARGE|\S/);
    expect(look.thrown).toBeGreaterThan(0);
  });
});
