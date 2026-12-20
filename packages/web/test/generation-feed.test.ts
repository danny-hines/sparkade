import { describe, expect, it } from 'vitest';
import type { GenerationFeedEvent } from '@sparkade/shared';
import {
  generationAssetKind,
  isCompactGenerationAssetRole,
  isNearFeedBottom,
  mergeGenerationEvents,
} from '../src/generation-feed';

function event(id: number): GenerationFeedEvent {
  return {
    id,
    jobId: 'j-feed',
    gameId: 'g-feed',
    attempt: 1,
    kind: 'progress',
    message: `event ${id}`,
    at: new Date(id * 1000).toISOString(),
  };
}

describe('generation feed merging', () => {
  it('deduplicates an SSE/history race and preserves database order', () => {
    expect(
      mergeGenerationEvents([event(2), event(3)], [event(1), event(3), event(4)]).map((e) => e.id),
    ).toEqual([1, 2, 3, 4]);
  });

  it('only auto-follows while the player remains near the bottom', () => {
    expect(isNearFeedBottom(552, 400, 1000)).toBe(true);
    expect(isNearFeedBottom(300, 400, 1000)).toBe(false);
  });

  it('uses a compact preview only for small platformer prop assets', () => {
    expect(isCompactGenerationAssetRole('platformerPropHeroProjectile')).toBe(true);
    expect(isCompactGenerationAssetRole('platformerPropCollectible')).toBe(true);
    expect(isCompactGenerationAssetRole('platformerEnemyWalker')).toBe(false);
    expect(isCompactGenerationAssetRole('platformerBackdropLevel1')).toBe(false);
    expect(isCompactGenerationAssetRole(null)).toBe(false);
  });
});

describe('what a finished asset can be shown as', () => {
  it('previews only pictures: recorded music and hero data are announced without one', () => {
    expect(generationAssetKind('key-art.png')).toBe('picture');
    expect(generationAssetKind('platformer2-hero-sheet.png')).toBe('picture');
    // A platformer2 game's two music tracks and its hero's frame data.
    expect(generationAssetKind('platformer2-music-level.wav')).toBe('music');
    expect(generationAssetKind('platformer2-music-boss.wav')).toBe('music');
    expect(generationAssetKind('platformer2-hero.json')).toBe('data');
    // A file kind a later build adds is not assumed to be a picture.
    expect(generationAssetKind('something-new.bin')).toBe('data');
    // The hero's "written" notice names no file at all.
    expect(generationAssetKind(null)).toBeNull();
    expect(generationAssetKind(undefined)).toBeNull();
    expect(generationAssetKind('')).toBeNull();
  });
});
