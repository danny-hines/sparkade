import { describe, expect, it } from 'vitest';
import { assetAvailability } from '../app/p/[id]/asset-availability';

describe('the art a shared game has', () => {
  it('lists the files it was stored with and nothing else', () => {
    const art = assetAvailability({ 'head12.png': 'https://files.example/head12.png' });
    expect(art.head12).toBe(true);
    expect(art.head16).toBe(false);
    expect(art.platformer2TerrainLevel1).toBe(false);
    expect(art.platformer2TerrainHazards).toBe(false);
  });

  it('lists a V2 platformer’s painted levels, which hold their hazards', () => {
    const art = assetAvailability({
      'platformer2-terrain-level-2.png': 'https://files.example/level-2.png',
    });
    expect(art.platformer2TerrainLevel1).toBe(false);
    expect(art.platformer2TerrainLevel2).toBe(true);
    expect(art.platformer2TerrainHazards).toBe(true);
  });
});
