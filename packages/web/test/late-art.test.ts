// Keeping a running game up to date with art the server is still making
// (packages/web/src/late-art.ts).
import { describe, expect, it } from 'vitest';
import type { LikenessAssets } from '@sparkade/engine';
import type { LateArtState } from '../src/api';
import {
  createLateArt,
  heroArtVersion,
  rolesBeforeLevel,
  terrainArtVersion,
  versionedAssetUrl,
} from '../src/late-art';

const tick = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms));

function setup(
  initial: LateArtState,
  options: { maxWaitMs?: number; hasLevel?: (level: number) => boolean } = {},
) {
  let state: LateArtState | undefined = initial;
  const loads: Record<string, string>[] = [];
  const adopted: (LikenessAssets | null)[] = [];
  let failNext = false;
  const late = createLateArt<{ flags: number }>({
    initial,
    fetchState: async () => {
      if (failNext) {
        failNext = false;
        throw new Error('offline');
      }
      return { ...(state ? { lateArt: state } : {}), assets: { flags: 1 } };
    },
    load: async (_assets, versions) => {
      loads.push({ ...versions });
      return { marker: loads.length } as unknown as LikenessAssets;
    },
    adopt: (likeness) => adopted.push(likeness),
    pollMs: 10,
    waitPollMs: 5,
    ...options,
  });
  return {
    late,
    loads,
    adopted,
    serve: (next: LateArtState | undefined) => (state = next),
    failOnce: () => (failNext = true),
  };
}

describe('versionedAssetUrl', () => {
  it('adds the content version of the file’s role, and nothing for a file without one', () => {
    const versions = { platformerBoss: 'abc123' };
    expect(
      versionedAssetUrl('/api/games/g/assets/platformer-boss.png', 'platformer-boss.png', versions),
    ).toBe('/api/games/g/assets/platformer-boss.png?v=abc123');
    expect(versionedAssetUrl('/api/games/g/assets/key-art.png', 'key-art.png', versions)).toBe(
      '/api/games/g/assets/key-art.png',
    );
    expect(versionedAssetUrl('/x/head12.png', 'head12.png', versions)).toBe('/x/head12.png');
  });
});

describe('heroArtVersion', () => {
  it('changes when the stored hero changes and not with any other art', () => {
    const before = heroArtVersion({ platformer2HeroManifest: 'aaa', platformerBoss: 'x' });
    expect(heroArtVersion({ platformer2HeroManifest: 'aaa', platformerBoss: 'y' })).toBe(before);
    expect(heroArtVersion({ platformer2HeroManifest: 'bbb', platformerBoss: 'x' })).not.toBe(
      before,
    );
  });
});

describe('terrainArtVersion', () => {
  it('changes when a level’s painting is stored and not with any other art', () => {
    const before = terrainArtVersion({ platformer2TerrainLevel1: 'aaa', platformerBoss: 'x' });
    expect(terrainArtVersion({ platformer2TerrainLevel1: 'aaa', platformerBoss: 'y' })).toBe(
      before,
    );
    expect(
      terrainArtVersion({ platformer2TerrainLevel1: 'aaa', platformer2TerrainLevel2: 'bbb' }),
    ).not.toBe(before);
  });
});

describe('rolesBeforeLevel', () => {
  it('waits for nothing before the first level', () => {
    expect(rolesBeforeLevel(0)).toEqual([]);
  });
  it('waits for a level’s own background, and any enemy or prop still on the way', () => {
    const level2 = rolesBeforeLevel(1);
    expect(level2).toContain('platformerBackdropLevel2');
    expect(level2).toContain('platformerEnemyWalker');
    expect(level2).toContain('platformerPropHealth');
    expect(level2).not.toContain('platformerBackdropLevel3');
    expect(level2).not.toContain('platformerBoss');
    expect(rolesBeforeLevel(2)).toContain('platformerBackdropLevel3');
  });
  it('waits for a level’s own painted terrain, and not for another level’s or the boss arena’s', () => {
    expect(rolesBeforeLevel(1)).toContain('platformer2TerrainLevel2');
    expect(rolesBeforeLevel(1)).not.toContain('platformer2TerrainLevel3');
    expect(rolesBeforeLevel(2)).toContain('platformer2TerrainLevel3');
    expect(rolesBeforeLevel(2)).not.toContain('platformer2TerrainBoss');
    // The boss waits for its arena's painting, and for no level's.
    expect(rolesBeforeLevel(3).filter((role) => role.startsWith('platformer2Terrain'))).toEqual([
      'platformer2TerrainBoss',
    ]);
  });
  it('waits for the boss, its arena and its picture before the boss', () => {
    expect(rolesBeforeLevel(3)).toEqual(
      expect.arrayContaining(['platformerBoss', 'platformerBackdropBoss', 'storyBoss']),
    );
  });
});

describe('createLateArt', () => {
  it('does not wait for a level whose art is not on the way', () => {
    const { late } = setup({
      finishing: true,
      pending: ['platformerBackdropLevel3', 'platformerBoss'],
      versions: { keyArt: 'k1' },
    });
    expect(late.prepareLevel(0)).toBeNull();
    expect(late.prepareLevel(1)).toBeNull();
    expect(late.prepareLevel(2)).not.toBeNull();
    late.stop();
  });

  it('goes by what the game’s own loader has, where it says', async () => {
    const has = new Set([0]);
    const { late, serve } = setup(
      { finishing: true, pending: ['racing2SkyLevel2'], versions: {} },
      { hasLevel: (level) => has.has(level) },
    );
    expect(late.prepareLevel(0)).toBeNull();
    const waiting = late.prepareLevel(1);
    expect(waiting).not.toBeNull();
    let over = false;
    void waiting!.then(() => (over = true));
    // It is listed as stored before it is loaded here.
    serve({ finishing: true, pending: [], versions: { racing2SkyLevel2: 's2' } });
    await tick(30);
    expect(over).toBe(false);
    has.add(1);
    await waiting;
    expect(late.prepareLevel(1)).toBeNull();
    // When nothing more will come, there is nothing to wait for.
    const never = late.prepareLevel(2);
    serve(undefined);
    await never;
    expect(late.prepareLevel(2)).toBeNull();
    late.stop();
  });

  it('loads and adopts new art as the server reports it', async () => {
    const { late, loads, adopted, serve } = setup({
      finishing: true,
      pending: ['platformerBackdropLevel2'],
      versions: { keyArt: 'k1' },
    });
    await tick(30);
    expect(loads).toEqual([]); // nothing new yet
    serve({
      finishing: true,
      pending: [],
      versions: { keyArt: 'k1', platformerBackdropLevel2: 'b2' },
    });
    await tick(40);
    expect(loads).toEqual([{ keyArt: 'k1', platformerBackdropLevel2: 'b2' }]);
    expect(adopted).toHaveLength(1);
    expect(late.prepareLevel(1)).toBeNull();
    late.stop();
  });

  it('holds a level until its art has been loaded and adopted', async () => {
    const { late, adopted, serve } = setup({
      finishing: true,
      pending: ['platformerBackdropLevel2'],
      versions: { keyArt: 'k1' },
    });
    const wait = late.prepareLevel(1);
    expect(wait).not.toBeNull();
    let done = false;
    void wait!.then(() => (done = true));
    await tick(30);
    expect(done).toBe(false);
    serve({
      finishing: true,
      pending: [],
      versions: { keyArt: 'k1', platformerBackdropLevel2: 'b2' },
    });
    await tick(40);
    expect(done).toBe(true);
    expect(adopted).toHaveLength(1);
    late.stop();
  });

  it('stops waiting when the server has finished, even without the art', async () => {
    const { late, serve } = setup({
      finishing: true,
      pending: ['platformerBoss'],
      versions: {},
    });
    const wait = late.prepareLevel(3);
    let done = false;
    void wait!.then(() => (done = true));
    await tick(20);
    expect(done).toBe(false);
    serve({ finishing: false, pending: [], versions: {} });
    await tick(40);
    expect(done).toBe(true);
    late.stop();
  });

  it('gives up after the longest wait and survives a failed request', async () => {
    const { late, failOnce } = setup(
      { finishing: true, pending: ['platformerBackdropLevel2'], versions: {} },
      { maxWaitMs: 60 },
    );
    failOnce();
    const started = Date.now();
    await late.prepareLevel(1);
    expect(Date.now() - started).toBeGreaterThanOrEqual(55);
    expect(Date.now() - started).toBeLessThan(2000);
    late.stop();
  });

  it('treats a game the server no longer reports late art for as finished', async () => {
    const { late, serve } = setup({
      finishing: true,
      pending: ['platformerBackdropLevel2'],
      versions: {},
    });
    serve(undefined);
    await late.prepareLevel(1);
    expect(late.prepareLevel(1)).toBeNull();
    late.stop();
  });
});
