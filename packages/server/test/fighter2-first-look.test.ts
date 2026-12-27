// The player's fighter before their faulty boards are painted again: what the
// gym shows while the game is still being made. No provider: the painter here
// is a function.
import sharp from 'sharp';
import { describe, expect, it, vi } from 'vitest';
import {
  FIGHTER2_SHEET_ROLES,
  sheetList,
  type DesignDoc,
  type GeneratedGameAssetRole,
} from '@sparkade/shared';
import { movesOf } from '@sparkade/archetypes';
import { missingFrames } from '../src/assets/fighter2-frames';
import { FIGHTER2_GAME } from '../src/pipeline/fighter2-job';
import {
  insteadOf,
  mockFighter2Painting,
  paintFighter2,
  type Fighter2Paintings,
} from '../src/pipeline/fighter2-paint';
import { mixesOf, worldFromDesign, type Fighter2World } from '../src/pipeline/fighter2-world';
import type { PaintAsk, PaintKit } from '../src/pipeline/painting';
import { spoiled } from '../testing/fighter2-boards';

const design = {
  title: 'Midnight Oven',
  heroConcept: 'a cheerful baker in a teal jacket',
  levelPlan: [1, 2, 3, 4].map((n) => ({ name: `Place ${n}`, summary: 'lanterns' })),
  musicBrief: { bpm: 120, key: 'A minor', themeMood: 'brass', bossMood: 'drums' },
} as unknown as DesignDoc;
const mix = mixesOf(worldFromDesign(design)).player;
const player = FIGHTER2_SHEET_ROLES.player;

/** Paints the player only, one of whose boards comes out wrong at first. */
function studio(wrong: RegExp | null) {
  const asked: string[] = [];
  const kit = {
    world: worldFromDesign(design),
    version: 'test',
    model: 'test',
    paint: async ({ role, image }: PaintAsk) => {
      asked.push(role);
      if (!role.startsWith('fighter2-player')) throw new Error('refused');
      const painting = (await mockFighter2Painting(role, image))!;
      return wrong?.test(role) ? spoiled(painting) : painting;
    },
    cache: { getOrCompute: async (_key: string, make: () => Promise<unknown>) => make() },
    rethrow: () => {},
    note: () => {},
  } as unknown as PaintKit<Fighter2World>;
  return { kit, asked };
}

describe('the player’s fighter at first', () => {
  it('is whole at once, without the frames that came out wrong, at no extra painting', async () => {
    const { kit, asked } = studio(/-walk$/);
    const { fighters, playerFirst } = paintFighter2(kit);
    const order: string[] = [];
    const [first, sheet] = await Promise.all([
      playerFirst().then((made) => (order.push('first'), made!)),
      fighters.player.then((made) => (order.push('whole'), made)),
    ]);
    expect(asked.filter((role) => role.endsWith('-again'))).toEqual(['fighter2-player-walk-again']);
    for (const made of [first, sheet]) {
      expect(missingFrames(movesOf(mix), made.frames)).toEqual([]);
      const list = sheetList(made.webp)!;
      expect(list.frames).toEqual(made.frames);
      expect(list.moves).toEqual(JSON.parse(JSON.stringify(movesOf(mix))));
      expect(await sharp(made.webp).metadata()).toMatchObject({ format: 'webp', width: 2048 });
    }
    const places = (made: typeof sheet) =>
      new Set(Object.values(made.frames).map(({ sx, sy }) => `${sx},${sy}`)).size;
    expect(places(sheet)).toBe(Object.keys(sheet.frames).length);
    expect(places(first)).toBeLessThan(places(sheet));
    expect(Object.keys(first.frames).sort()).toEqual(Object.keys(sheet.frames).sort());
  }, 60_000);

  it('is not made when nothing is painted again', async () => {
    const { kit } = studio(null);
    const { fighters, playerFirst } = paintFighter2(kit);
    expect(await playerFirst()).toBeNull();
    await fighters.player;
  }, 60_000);

  it('puts the nearest good frame of the same move in the place of a wrong one', () => {
    const [landing] = movesOf(mix).attacks.punchHigh!.active[0]!;
    const board = (faults: Record<string, string>, ...ids: string[]) => ({
      frames: ids.map((id) => ({ id })),
      faults: ids.map((id) => faults[id] ?? null),
    });
    const faults = { walk3: 'x', walk4: 'x', idle0: 'x', [landing]: 'x', fall1: 'x' };
    expect(
      insteadOf(mix, [
        board(faults, 'walk0', 'walk1', 'walk2', 'walk3'),
        board(faults, 'walk4', 'walk5', 'idle0', landing, 'punch9', 'fall1'),
      ]),
    ).toEqual({ walk3: 'walk2', walk4: 'walk5' });
  });
});

describe('storing the player’s fighter', () => {
  const sheet = (name: string) => ({ webp: Buffer.from(name), frames: {}, face: {}, mix });
  const later = <T>() => {
    let resolve!: (value: T) => void;
    let reject!: (error: Error) => void;
    const promise = new Promise<T>((yes, no) => ([resolve, reject] = [yes, no]));
    promise.catch(() => {});
    return { promise, resolve, reject };
  };
  const settle = () => new Promise((resolve) => setTimeout(resolve, 5));
  function job(has = false) {
    const whole = later<ReturnType<typeof sheet>>();
    const first = later<ReturnType<typeof sheet> | null>();
    const playerFirst = vi.fn(() => first.promise);
    const stored: string[] = [];
    const other = Promise.resolve(sheet('rival'));
    const place = Promise.resolve({ webp: Buffer.from('arena'), floorTop: 1, feet: 2 });
    const done = FIGHTER2_GAME.store(
      {
        fighters: {
          player: whole.promise,
          opponent1: other,
          opponent2: other,
          opponent3: other,
          boss: other,
        },
        arenas: { level1: place, level2: place, level3: place, boss: place },
        playerFirst,
      } as unknown as Fighter2Paintings,
      async ([role], [file], how) => {
        await settle();
        if (role === player) stored.push(`${file}${how?.early ? ' early' : ''}`);
      },
      (role: GeneratedGameAssetRole) => has && role === player,
    );
    done.catch(() => {});
    return { whole, first, playerFirst, stored, done };
  }

  it('shows the first version, then the finished one in its place', async () => {
    const { whole, first, stored, done } = job();
    first.resolve(sheet('first'));
    whole.resolve(sheet('whole'));
    await settle();
    await done;
    expect(stored.at(-1)).toBe('whole');
    const slow = job();
    slow.first.resolve(sheet('first'));
    await settle();
    slow.whole.resolve(sheet('whole'));
    await slow.done;
    expect(slow.stored).toEqual(['first early', 'whole']);
  });

  it('keeps a first version from a finished one, whichever way round they come', async () => {
    const { whole, first, stored, done } = job();
    whole.resolve(sheet('whole'));
    await settle();
    first.resolve(sheet('first'));
    await done;
    expect(stored).toEqual(['whole']);
  });

  it('makes none when there is one from a pass or a try before', async () => {
    const { whole, playerFirst, stored, done } = job(true);
    whole.resolve(sheet('whole'));
    await done;
    expect(playerFirst).not.toHaveBeenCalled();
    expect(stored).toEqual(['whole']);
  });

  it('has stored it when a pass ends without the finished one', async () => {
    const { whole, first, stored, done } = job();
    whole.reject(new Error('to be continued'));
    await settle();
    first.resolve(sheet('first'));
    await expect(done).rejects.toThrow('to be continued');
    expect(stored).toEqual(['first early']);
  });

  it('does without one that cannot be made', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { whole, first, stored, done } = job();
    first.reject(new Error('no room'));
    whole.resolve(sheet('whole'));
    await done;
    expect(stored).toEqual(['whole']);
    vi.restoreAllMocks();
  });
});
