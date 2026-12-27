import { describe, expect, it, vi } from 'vitest';
import type { ArchetypeId, GameListItem } from '@sparkade/shared';
import { PilotBroker } from '../src/demo-pilot';
import { REEL, Reel, Shuffle, playable, type ReelGame } from '../src/menu/reel';
import { SHOW } from '../src/menu/scene';

const game = (id: string, archetype: string, more: Partial<GameListItem> = {}) =>
  ({
    id,
    archetype: archetype as ArchetypeId,
    title: id,
    status: 'ready',
    cover: { hasKeyArt: true },
    ...more,
  }) as unknown as GameListItem;

const GAMES = [
  game('p1', 'platformer'),
  game('p2', 'platformer2'),
  game('p3', 'platformer'),
  game('r1', 'racing'),
  game('s1', 'shooter2'),
];

/** Dice that are fair enough, and the same each time. */
function dice(seed = 7): () => number {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

describe('the order of the attract mode', () => {
  it('shows every kind before one comes again, and none twice before all of its kind', () => {
    const shuffle = new Shuffle(dice());
    const shown = Array.from({ length: 60 }, () => shuffle.next(GAMES)!);
    const kind = (id: string) => id[0];
    shown.slice(1).forEach(({ id }, n) => expect(kind(id)).not.toBe(kind(shown[n]!.id)));
    for (let n = 0; n + 3 <= shown.length; n += 3)
      expect(new Set(shown.slice(n, n + 3).map(({ id }) => kind(id))).size).toBe(3);
    const platformers = shown.filter(({ id }) => kind(id) === 'p').map(({ id }) => id);
    for (let n = 0; n + 3 <= platformers.length; n += 3)
      expect(new Set(platformers.slice(n, n + 3)).size).toBe(3);
  });

  it('goes on with a cabinet of one kind, and of none', () => {
    const shuffle = new Shuffle(dice());
    const one = [game('a', 'fighter'), game('b', 'fighter')];
    expect(new Set([shuffle.next(one)!.id, shuffle.next(one)!.id]).size).toBe(2);
    expect(shuffle.next([])).toBeNull();
  });

  it('shows only finished games that have a cover', () => {
    const some = [
      game('a', 'racing'),
      game('b', 'racing', { status: 'generating' }),
      game('c', 'racing', { cover: { hasKeyArt: false } as GameListItem['cover'] }),
    ];
    expect(playable(some).map(({ id }) => id)).toEqual(['a']);
  });

  it('leaves out the 3D race, which has no room on a cabinet to play itself', () => {
    const some = [game('a', 'racing2'), game('b', 'fighter2'), game('c', 'racing')];
    expect(playable(some).map(({ id }) => id)).toEqual(['b', 'c']);
  });
});

/** A cabinet with nobody at it, whose time goes on only when told. */
function cabinet(over: { broken?: string[]; slow?: boolean } = {}) {
  let t = 100;
  let lastInput = 0;
  let showing = -99;
  const log: string[] = [];
  const on = { stuck: false };
  const build = vi.fn((id: string): ReelGame => {
    if (over.broken?.includes(id)) throw new Error('cannot be played');
    log.push(`build ${id}`);
    return {
      start: () => log.push(`start ${id}`),
      hold: (held) => log.push(`${held ? 'hold' : 'go on'} ${id}`),
      get stuck() {
        return on.stuck;
      },
      dispose: () => log.push(`dispose ${id}`),
    };
  });
  const reel = new Reel<string>(
    {
      now: () => t,
      idle: () => t - lastInput,
      games: () => GAMES,
      show: async ({ id }) => {
        showing = t;
        log.push(`show ${id}`);
        return true;
      },
      shown: (now, working) => {
        if (working) showing = Math.max(showing, now - SHOW.done + 0.05);
        return now - showing;
      },
      load: ({ id }) => (over.slow ? new Promise(() => {}) : Promise.resolve(id)),
      build,
      changed: () => {},
    },
    dice(),
  );
  const pass = async (seconds: number, until: () => boolean = () => false) => {
    for (const end = t + seconds; t < end && !until();) {
      t += 0.05;
      reel.tick(t, true);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    }
  };
  return {
    reel,
    log,
    on,
    pass,
    to: (step: string) => pass(60, () => reel.step === step),
    touch: () => (lastInput = t),
    now: () => t,
  };
}

describe('the course of the attract mode', () => {
  it('waits until nobody has been there for a while', async () => {
    const { reel, touch, pass } = cabinet();
    touch();
    await pass(REEL.idle - 1);
    expect(reel.step).toBe('off');
    await pass(2);
    expect(reel.step).toBe('idea');
    expect(reel.covers).toBe(false);
  });

  it('makes a game, plays it for half a minute, and goes on to the next', async () => {
    const { reel, log, to, now } = cabinet();
    await to('dive');
    expect(reel.covers).toBe(true);
    await to('play');
    const began = now();
    const first = reel.game!.id;
    const turn = (id: string) =>
      ['show', 'build', 'start', 'hold', 'go on'].map((word) => `${word} ${id}`);
    expect(log).toEqual(turn(first));
    await to('out');
    expect(now() - began).toBeCloseTo(REEL.play, 0);
    await to('play');
    const second = reel.game!.id;
    expect(second).not.toBe(first);
    expect(log.slice(5)).toEqual([`dispose ${first}`, ...turn(second)]);
  });

  it('goes at once when somebody is there', async () => {
    const { reel, log, touch, to, pass } = cabinet();
    await to('play');
    touch();
    reel.stop();
    expect(reel.step).toBe('off');
    expect(log.at(-1)).toMatch(/^dispose/);
    await pass(REEL.idle - 1);
    expect(reel.step).toBe('off');
  });

  it('leaves the machine to somebody who comes while it makes one', async () => {
    const { reel, log, touch, to, pass } = cabinet();
    await to('idea');
    touch();
    await pass(5);
    expect(reel.step).toBe('off');
    expect(log.some((line) => line.startsWith('build'))).toBe(false);
  });

  it('goes on early when the bot gets no further', async () => {
    const { on, to, now } = cabinet();
    await to('play');
    const began = now();
    on.stuck = true;
    await to('out');
    expect(now() - began).toBeCloseTo(REEL.least, 0);
  });

  it('never asks again for a game it cannot play', async () => {
    const { reel, log, to, pass } = cabinet({ broken: ['r1', 's1'] });
    for (let turn = 0; turn < 8; turn++) {
      await to('play');
      expect(['p1', 'p2', 'p3']).toContain(reel.game!.id);
      await pass(REEL.play + 1);
    }
    expect(log.filter((line) => line === 'show r1').length).toBeLessThanOrEqual(1);
  });

  it('gives up a game that never arrives', async () => {
    const { reel, log, to, pass } = cabinet({ slow: true });
    await to('idea');
    const first = reel.game!.id;
    await pass(REEL.patience + SHOW.all);
    expect(log.length).toBeGreaterThan(1);
    expect(reel.game?.id).not.toBe(first);
  });
});

describe('the attract mode’s buttons', () => {
  it('are what the game’s own bot holds down', () => {
    const broker = new PilotBroker('platformer');
    let held: ReturnType<NonNullable<PilotBroker['host']>['pilot']> = { A: true };
    broker.host = { pilot: () => held };
    expect(broker.poll().A).toEqual({ held: true, pressed: true, released: false });
    expect(broker.poll().A).toEqual({ held: true, pressed: false, released: false });
    held = {};
    expect(broker.poll().A).toEqual({ held: false, pressed: false, released: true });
    expect(broker.stuck).toBe(false);
    held = null;
    broker.poll();
    expect(broker.stuck).toBe(true);
  });

  it('come from the timed script for a game without a bot', () => {
    const broker = new PilotBroker('shooter');
    broker.host = { pilot: () => undefined };
    expect(broker.poll().Y.held).toBe(true);
  });
});
