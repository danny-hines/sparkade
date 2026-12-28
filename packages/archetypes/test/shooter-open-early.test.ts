// Both painted shooters played while the rest of them is still being painted:
// waves for the pleasure of it until the next level is there, more of a level's
// scenery while it is flown past, and a ship and a boss that get better.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameInstance } from '@sparkade/engine';
import { hshooter2Archetype } from '../src/hshooter2/index';
import { shooter2Archetype } from '../src/shooter2/index';
import {
  DT,
  WIDTH,
  canvas,
  cave,
  flyover,
  input,
  shooterEngine,
  sideArt,
  sideSpec,
  topArt,
  topSpec,
} from './shooter-fixtures';

beforeEach(() => void vi.stubGlobal('document', { createElement: () => canvas() }));
afterEach(() => void vi.unstubAllGlobals());

interface Inside {
  levelIndex: number;
  phase: string;
  invulnT: number;
  playT: number;
  bonus: { count: number; next: number } | null;
  foes: { active: boolean; fireRate: number }[];
  px: number;
  py: number;
}
type Lateness = { prepareLevel(level: number): Promise<void> | null };
const kinds = [
  [
    'from above',
    (at: number, lateArt?: Lateness) => {
      const { engine, told } = shooterEngine(lateArt ? { lateArt } : {});
      const art = topArt(at);
      return { told, art, game: shooter2Archetype(art).create(engine, topSpec()) };
    },
    topSpec,
  ],
  [
    'from the side',
    (at: number, lateArt?: Lateness) => {
      const { engine, told } = shooterEngine(lateArt ? { lateArt } : {});
      const art = sideArt(at);
      return { told, art, game: hshooter2Archetype(art).create(engine, sideSpec()) };
    },
    sideSpec,
  ],
] as const;

const fly = (game: GameInstance, seconds: number, each: (inside: Inside) => void = () => {}) => {
  const inside = game as unknown as Inside;
  for (let step = 0; step < seconds * 60; step++) {
    game.update(DT, input('Y'));
    each(inside);
  }
};
/** Flies until the level is won. Nothing hurts this pilot. */
const win = (game: GameInstance) => {
  const inside = game as unknown as Inside;
  const { levelIndex } = inside;
  for (let step = 0; step < 60 * 60 && !inside.bonus && inside.levelIndex === levelIndex; step++) {
    inside.invulnT = 1;
    game.update(DT, input('Y'));
  }
};

describe.each(kinds)(
  'a painted shooter seen %s, while the next level is painted',
  (_, make, spec) => {
    const waiting = (at = 0) => {
      let arrive!: () => void;
      const made = new Promise<void>((resolve) => (arrive = resolve));
      const prepareLevel = vi.fn(() => made);
      const { game, told } = make(at, { prepareLevel });
      game.start();
      win(game);
      return { game, told, prepareLevel, arrive, inside: game as unknown as Inside };
    };

    it('gives the player waves that cost nothing and count for nothing, until it is there', async () => {
      const { game, told, prepareLevel, arrive, inside } = waiting();
      expect(prepareLevel).toHaveBeenCalledWith(1);
      expect(inside.bonus).not.toBeNull();
      expect(game.waitingForArt).toBe(true);
      const { score, health, lives, bombs } = game.hud;
      const { playT } = inside;
      const cards = told.cards.length;
      expect(told.songs.at(-1)).toBe('level1');
      // Longer than the place is, so it is flown again; the ship is flown into
      // whatever comes, and a bomb is thrown.
      let armed = 0;
      let seen = 0;
      game.update(DT, {
        ...input(),
        B: { held: true, pressed: true, released: false },
      });
      expect(game.hud.bombs).toBe(bombs! - 1);
      fly(game, 90, ({ foes, invulnT }) => {
        const here = foes.filter(({ active }) => active);
        seen = Math.max(seen, here.length);
        armed += here.filter(({ fireRate }) => fireRate > 0).length;
        expect(invulnT).toBeLessThan(3);
      });
      expect(seen).toBeGreaterThan(3);
      expect(armed).toBe(0);
      expect(inside.bonus!.count).toBeGreaterThan(5);
      expect(game.hud).toMatchObject({ score, health, lives });
      expect(inside.playT).toBe(playT);
      expect(game.result).toBeNull();
      expect(told.cards).toHaveLength(cards);
      expect(inside.levelIndex).toBe(0);

      arrive();
      await Promise.resolve();
      await Promise.resolve();
      // It is said first.
      fly(game, 1);
      expect(inside.bonus).not.toBeNull();
      fly(game, 1.5);
      expect(inside.bonus).toBeNull();
      expect(game.waitingForArt).toBe(false);
      expect(inside.levelIndex).toBe(1);
      expect(game.hud.bombs).toBe(bombs);
      expect(told.cards).toHaveLength(cards + 1);
      expect(told.cards.at(-1)![0]!.title).toBe(spec().levels[1]!.name);
      expect(told.songs.at(-1)).toBe('level2');
    });

    it('is through with them when the level is started again', () => {
      const { game, inside, told } = waiting();
      const { bombs } = game.hud;
      game.update(DT, { ...input(), B: { held: true, pressed: true, released: false } });
      game.restart!();
      expect(inside.bonus).toBeNull();
      expect(game.waitingForArt).toBe(false);
      expect(inside.levelIndex).toBe(0);
      expect(game.hud.bombs).toBe(bombs);
      expect(told.songs.at(-1)).toBe('level1');
      win(game);
      expect(inside.bonus!.next).toBe(1);
    });

    it('waits for the boss the same way, and for nothing that is there', async () => {
      const { inside, prepareLevel, arrive, game } = waiting(2);
      expect(prepareLevel).toHaveBeenCalledWith(3);
      arrive();
      await Promise.resolve();
      await Promise.resolve();
      fly(game, 3);
      expect(inside.levelIndex).toBe(3);

      const there = make(0, { prepareLevel: () => null });
      there.game.start();
      win(there.game);
      expect(there.game as unknown as Inside).toMatchObject({ bonus: null, levelIndex: 1 });
    });
  },
);

describe('more of a level’s scenery, painted while it is flown past', () => {
  it('takes the place of the ground only ahead of the player', () => {
    const { art, game } = kinds[0][1](0);
    const flyovers = art.flyovers as Record<string, ReturnType<typeof flyover>>;
    const now = () => (game as unknown as { flyover: unknown }).flyover;
    flyovers.level1 = { ...flyover(), painted: 2000 } as never;
    game.start();
    const first = now();
    expect(first).toBe(flyovers.level1);
    fly(game, 1);
    const more = (flyovers.level1 = { ...flyover(), painted: 3000 } as never);
    fly(game, 0.1);
    expect(now()).toBe(more);
    // 170 px a second, and 576 of them on the screen: past 3000 by now.
    fly(game, 15);
    const whole = (flyovers.level1 = flyover());
    fly(game, 1);
    expect(now()).toBe(more);
    // From its start it is flown over as it is now.
    game.restart!();
    expect(now()).toBe(whole);
  });

  it('takes the place of the cave with its rock, only ahead of the player', () => {
    const { art, game } = kinds[1][1](0);
    const caves = art.caves as unknown as {
      level1: ReturnType<typeof cave> & { painted?: number };
    };
    const inside = game as unknown as { cave: unknown; walls: unknown; scrollX: number };
    caves.level1 = { ...cave(1, 'level1'), painted: 1500 };
    // The first is flown from the constructor on.
    game.start();
    fly(game, 0.5);
    const { cave: first, walls } = inside;
    const more = (caves.level1 = { ...cave(1, 'level1'), painted: 1700 });
    fly(game, 0.1);
    expect(inside.cave).toBe(more);
    expect(inside.cave).not.toBe(first);
    expect(inside.walls).not.toBe(walls);
    fly(game, 8);
    expect((inside.scrollX + 512 + 160) * 2).toBeGreaterThan(1700);
    const whole = (caves.level1 = cave(1, 'level1'));
    fly(game, 1);
    expect(inside.cave).toBe(more);
    game.restart!();
    expect(inside.cave).toBe(whole);
    expect(whole.width).toBe(WIDTH);
  });
});

describe('a ship and a boss that were painted better since', () => {
  it('are flown and fought from the next level on', () => {
    const { art, game } = kinds[0][1](2);
    game.start();
    const inside = game as unknown as {
      ship: { image: unknown };
      cast: { art: { boss: { stages: unknown[] } } };
      levelIndex: number;
    };
    const before = inside.ship.image;
    const roll = canvas(1056, 100);
    Object.assign(art.ship, { image: roll });
    const boss = { ...art.cast!.boss, stages: [canvas(), canvas(), canvas()] };
    art.cast!.boss = boss;
    fly(game, 1);
    expect(inside.ship.image).toBe(before);
    win(game);
    expect(inside.levelIndex).toBe(3);
    expect(inside.ship.image).toBe(roll);
    expect(inside.cast.art.boss.stages).toHaveLength(3);
  });

  it('is so from the side too', () => {
    const { art, game } = kinds[1][1](2);
    game.start();
    art.cast.boss = { ...art.cast.boss, stages: [canvas(), canvas(), canvas()] };
    win(game);
    const inside = game as unknown as { cast: { art: { boss: { stages: unknown[] } } } };
    expect(inside.cast.art.boss.stages).toHaveLength(3);
  });
});
