import { describe, expect, it } from 'vitest';
import {
  gameAssetContentType,
  isForeignGameAsset,
  isGeneratedGameAsset,
  knownGameAssets,
  platformer2HeroRoleProblem,
} from '../src/asset-manifest';
import { ARCHETYPE_IDS, PLATFORMER2_HERO_ROLES } from '../src/constants';

const known = {
  role: 'keyArt',
  filename: 'key-art.png',
  mimeType: 'image/png',
  width: 480,
  height: 320,
  model: 'muse-image-1.0',
  promptVersion: 'v1',
  promptSha256: 'a'.repeat(64),
  sha256: 'b'.repeat(64),
};
/** An entry a newer build might add. */
const foreign = { ...known, role: 'futureThing', filename: 'future-thing.png' };

describe('asset manifest validation', () => {
  it('keeps known entries and skips well-formed entries from newer builds', () => {
    expect(isForeignGameAsset(foreign)).toBe(true);
    expect(knownGameAssets([known, foreign])).toEqual([known]);
  });

  it("skips a newer build's data and sound files too, each only with its own content type", () => {
    const data = { ...foreign, filename: 'future-thing.json', mimeType: 'application/json' };
    const sound = {
      ...foreign,
      role: 'futureSong',
      filename: 'future-song.wav',
      mimeType: 'audio/wav',
    };
    expect(knownGameAssets([known, data, sound])).toEqual([known]);
    expect(knownGameAssets([{ ...data, mimeType: 'image/png' }])).toBeNull();
    expect(knownGameAssets([{ ...sound, mimeType: 'application/json' }])).toBeNull();
    expect(knownGameAssets([{ ...foreign, filename: 'future-thing.js' }])).toBeNull();
    // A known role's JSON or WAV file is still not an unknown role's to claim.
    expect(knownGameAssets([{ ...data, filename: 'platformer2-hero.json' }])).toBeNull();
  });

  it('still rejects malformed, impostor, and duplicate entries', () => {
    // A known role with a bad field is corruption, not a newer build.
    expect(knownGameAssets([{ ...known, sha256: 'nope' }])).toBeNull();
    // An unknown role may not claim a known role's file or escape the folder.
    expect(knownGameAssets([{ ...foreign, filename: 'key-art.png' }])).toBeNull();
    expect(knownGameAssets([{ ...foreign, filename: '../escape.png' }])).toBeNull();
    expect(knownGameAssets([{ ...foreign, sha256: 'x' }])).toBeNull();
    expect(
      knownGameAssets([known, { ...foreign, filename: 'key-art.png', role: 'other' }]),
    ).toBeNull();
    expect(knownGameAssets([foreign, foreign])).toBeNull();
    expect(knownGameAssets('not a list')).toBeNull();
  });
});

describe('platformer2 hero roles', () => {
  const heroManifest = {
    ...known,
    role: 'platformer2HeroManifest',
    filename: 'platformer2-hero.json',
    mimeType: 'application/json',
  };
  const heroSheet = {
    ...known,
    role: 'platformer2HeroSheet1x',
    filename: 'platformer2-hero-sheet-1x.png',
  };

  it('accepts the hero manifest only as JSON and the sheets only as PNG', () => {
    expect(isGeneratedGameAsset(heroManifest)).toBe(true);
    expect(isGeneratedGameAsset({ ...heroManifest, mimeType: 'image/png' })).toBe(false);
    expect(isGeneratedGameAsset(heroSheet)).toBe(true);
    expect(isGeneratedGameAsset({ ...heroSheet, mimeType: 'application/json' })).toBe(false);
    expect(isGeneratedGameAsset({ ...known, mimeType: 'application/json' })).toBe(false);
  });

  it('allows the hero roles in platformer2 games and in no other archetype', () => {
    expect(platformer2HeroRoleProblem('platformer2', PLATFORMER2_HERO_ROLES)).toBeNull();
    for (const archetype of ARCHETYPE_IDS) {
      expect(platformer2HeroRoleProblem(archetype, ['keyArt'])).toBeNull();
      for (const role of PLATFORMER2_HERO_ROLES)
        expect(platformer2HeroRoleProblem(archetype, ['keyArt', role])).toMatch(
          new RegExp(`${role}.*cannot be stored in a ${archetype} game`),
        );
    }
  });
});

describe('the content type a game asset file is served with', () => {
  it('follows the file kind, and is null for anything else', () => {
    expect(gameAssetContentType('key-art.png')).toBe('image/png');
    expect(gameAssetContentType('platformer2-hero.json')).toBe('application/json');
    expect(gameAssetContentType('platformer2-music-level.wav')).toBe('audio/wav');
    for (const name of ['notes.txt', 'index.html', 'no-extension', 'hero.JSON', ''])
      expect(gameAssetContentType(name), name).toBeNull();
  });
});
