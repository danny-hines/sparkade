// An hshooter2 is designed as an hshooter but flies through painted caves: its
// tile walls are neither checked nor kept.
import { describe, expect, it } from 'vitest';
import type { HShooter2Spec, HShooterSpec } from '@sparkade/shared';
import { analyzeHShooterRoute } from '../src/hshooter/traversal';
import { lintHShooter } from '../src/hshooter/lint';
import { lintHShooter2Design, toHShooter2Spec } from '../src/hshooter2/index';
import { plainWalls } from '../src/hshooter2/plain-walls';
import golden from '../../generation/golden/golden-hshooter.json';

const design = () => structuredClone(golden) as unknown as HShooterSpec;
const codes = (errors: readonly { code: string }[]) => errors.map(({ code }) => code);
const flight = { stages: {} } as unknown as HShooter2Spec['flight'];

describe('the walls of an hshooter2', () => {
  // The slowest, the fastest and the longest levels the schema takes.
  it.each([
    [20, 45],
    [60, 90],
    [120, 45],
    [120, 150],
  ])('can be flown to the end at %s px/s for %s s', (scroll, durationS) => {
    const level = { ...design().levels[0]!, scroll, durationS };
    const walls = plainWalls(level);
    expect(walls.scroll).toBeGreaterThanOrEqual(20);
    expect(walls.scroll).toBeLessThanOrEqual(scroll);
    for (const row of walls.tiles) {
      expect(row.length).toBe(walls.tiles[0]!.length);
      expect(row.length).toBeGreaterThanOrEqual(40);
      expect(row.length).toBeLessThanOrEqual(340);
    }
    expect(analyzeHShooterRoute({ ...level, ...walls }).reachable).toBe(true);
  });

  it('say nothing against a wave that would not fit an hshooter’s', () => {
    const spec = design();
    // Three turrets in a line stand in one column, which has room for two.
    Object.assign(spec.levels[1]!.waves[0]!, { enemyType: 'turret', count: 3, formation: 'line' });
    spec.levels[2]!.tiles = spec.levels[2]!.tiles.map((row) => '#'.repeat(row.length));
    expect(codes(lintHShooter(spec))).toEqual(
      expect.arrayContaining(['HSHOOT_TURRET_NO_SURFACE', 'HSHOOT_ROUTE_CLEARANCE']),
    );
    expect(codes(lintHShooter2Design(spec))).toEqual([]);
    // What has nothing to do with walls still counts.
    spec.levels[0]!.waves.reverse();
    expect(codes(lintHShooter2Design(spec))).toContain('HSHOOT_WAVES_UNSORTED');
  });

  it('are the plain ones once it is stored, for a game whose paintings do not load', () => {
    const spec = design();
    spec.levels[2]!.tiles = spec.levels[2]!.tiles.map((row) => '#'.repeat(row.length));
    const stored = toHShooter2Spec(spec, flight);
    for (const level of stored.levels) expect(level).toMatchObject(plainWalls(level));
    const played = { ...stored, archetype: 'hshooter' } as unknown as HShooterSpec;
    expect(
      codes(lintHShooter(played)).filter((code) => /ROUTE|STAGE|ROW|LEGEND/.test(code)),
    ).toEqual([]);
  });
});
