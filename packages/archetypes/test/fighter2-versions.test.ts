import { describe, expect, it } from 'vitest';
import {
  castMoves,
  MOVE_SLOTS,
  MOVE_VERSIONS,
  movesOf,
  temperOf,
  versionName,
  versionsOf,
  type CastMember,
  type FighterTemper,
  type MannequinBody,
  type MoveMix,
} from '../src/fighter2/versions';

const TEMPERS: FighterTemper[] = ['quick', 'calm', 'showy', 'rough'];
const BODIES: MannequinBody[] = ['lean', 'heavy'];
const SEEDS = Array.from({ length: 300 }, (_, i) => i * 7919 + 1);
const ladder = (heavy: number): CastMember[] =>
  [0, 1, 2, 3].map((i) => ({ temper: TEMPERS[i]!, heavy: i >= 4 - heavy }));
const whole = (mix: MoveMix) => [mix.body, ...MOVE_SLOTS.map((slot) => mix[slot])].join(' ');

describe('dealing the moves', () => {
  it('deals the same moves for the same game', () => {
    expect(castMoves(42, { temper: 'calm' }, ladder(1))).toEqual(
      castMoves(42, { temper: 'calm' }, ladder(1)),
    );
  });

  it('never gives the player the heavy body, whoever the opponents are', () => {
    for (const seed of SEEDS)
      for (const temper of TEMPERS)
        expect(castMoves(seed, { temper }, ladder(4))[0]!.body).toBe('lean');
  });

  it('keeps the capoeira guard, which hides the face, for opponents', () => {
    const seen = new Set<string>();
    for (const seed of SEEDS)
      for (const temper of TEMPERS) {
        const [player, ...foes] = castMoves(seed, { temper }, ladder(0));
        expect(player!.stance).not.toBe('dance');
        for (const { stance } of foes) seen.add(stance);
      }
    expect(seen).toContain('dance');
  });

  it('gives a heavy opponent heavy moves only', () => {
    for (const seed of SEEDS) {
      const [, ...foes] = castMoves(seed, { temper: 'quick' }, ladder(2));
      expect(foes.map((mix) => mix.body)).toEqual(['lean', 'lean', 'heavy', 'heavy']);
      for (const mix of foes)
        for (const slot of MOVE_SLOTS) expect(versionsOf(mix.body, slot)).toContain(mix[slot]);
    }
  });

  it('has no opponent stand like the player, and none like another while it can', () => {
    for (const seed of SEEDS) {
      const cast = castMoves(seed, { temper: 'rough' }, ladder(1));
      const stances = cast.map((mix) => `${mix.body} ${mix.stance}`);
      expect(new Set(stances).size).toBe(5);
      const lean = castMoves(seed, { temper: 'rough' }, ladder(0));
      expect(lean.slice(1).map((mix) => mix.stance)).not.toContain(lean[0]!.stance);
      expect(new Set(lean.map((mix) => mix.stance)).size).toBe(4);
    }
  });

  it('gives no two fighters of a game the same moves throughout', () => {
    for (const seed of SEEDS)
      for (const heavy of [0, 1, 2]) {
        const cast = castMoves(seed, { temper: 'quick' }, ladder(heavy));
        expect(new Set(cast.map(whole)).size).toBe(5);
      }
  });

  it('uses every version, and favours the ones that suit', () => {
    const seen = new Map<string, number>();
    for (const seed of SEEDS) {
      const [, rival] = castMoves(seed, { temper: 'calm' }, [{ temper: 'rough', heavy: false }]);
      seen.set(rival!.stance, (seen.get(rival!.stance) ?? 0) + 1);
    }
    expect([...seen.keys()].sort()).toEqual(versionsOf('lean', 'stance').sort());
    expect(Math.max(...seen.values())).toBe(seen.get('brawl'));
  });

  it('reads a temper off the numbers', () => {
    expect(temperOf({ powerScale: 1.1 })).toBe('rough');
    expect(temperOf({ speedScale: 1.1 })).toBe('quick');
    expect(temperOf({ combatProfile: 'counter' })).toBe('calm');
    expect(temperOf({ combatProfile: 'rangedControl' })).toBe('showy');
  });
});

describe('the versions', () => {
  it('each have a name of their own and make a whole set of moves', () => {
    for (const body of BODIES)
      for (const slot of MOVE_SLOTS) {
        const ids = versionsOf(body, slot);
        expect(new Set(ids.map((id) => versionName(body, slot, id))).size).toBe(ids.length);
        for (const id of ids) {
          const base = Object.fromEntries(MOVE_SLOTS.map((s) => [s, versionsOf(body, s)[0]]));
          const moves = movesOf({ body, ...base, [slot]: id } as MoveMix);
          for (const attack of Object.values(moves.attacks)) {
            for (const part of [attack.startup, attack.active, attack.recovery])
              expect(part.length).toBeGreaterThan(0);
            // The blow itself is one frame, still out when the drawing back begins.
            expect(attack.recovery[0]![0]).toBe(attack.active[0]![0]);
          }
          const untils = moves.jump.map(([, until]) => until);
          expect(untils).toEqual([...untils].sort((a, b) => a - b));
        }
      }
  });

  it('give the player several ways to do each move', () => {
    for (const slot of MOVE_SLOTS)
      expect(Object.keys(MOVE_VERSIONS.lean[slot]).length).toBeGreaterThanOrEqual(3);
  });

  it('refuse a mix that does not exist', () => {
    const [mix] = castMoves(1, { temper: 'calm' }, []);
    expect(() => movesOf({ ...mix!, body: 'heavy' })).toThrow(/version/);
  });
});
