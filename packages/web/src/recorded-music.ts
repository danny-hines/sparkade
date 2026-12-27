// A stored V2 game's recorded music (platformer2-music-*.wav,
// shooter2-music-*.wav, hshooter2-music-*.wav, racing2-music-*.wav), when the
// server made any: fetched as bytes for the game host, which decodes them and
// plays them in place of the spec's notes. A track that is not listed or cannot
// be fetched is simply left out; that song then plays from its notes.
import type { RecordedTrackName } from '@sparkade/engine';
import {
  GENERATED_GAME_ASSET_FILES,
  HSHOOTER2_MUSIC_ROLES,
  PLATFORMER2_MUSIC_ROLES,
  RACING2_MUSIC_ROLES,
  SHOOTER2_MUSIC_ROLES,
} from '@sparkade/shared';
import { api, type AssetFileName, type GameAssetAvailability, type V2AssetRole } from './api';

/** Every recorded track a game may have; a game holds those of its own type. */
const TRACKS = [
  PLATFORMER2_MUSIC_ROLES,
  SHOOTER2_MUSIC_ROLES,
  HSHOOTER2_MUSIC_ROLES,
  RACING2_MUSIC_ROLES,
].flatMap((roles) => Object.entries(roles) as [RecordedTrackName, V2AssetRole][]);

export type RecordedMusic = Partial<Record<RecordedTrackName, ArrayBuffer>>;

export async function loadRecordedMusic(
  gameId: string,
  assets: Partial<GameAssetAvailability>,
  assetUrlFor: (filename: AssetFileName) => string = (filename) => api.assetUrl(gameId, filename),
): Promise<RecordedMusic> {
  const tracks: RecordedMusic = {};
  await Promise.all(
    TRACKS.map(async ([track, role]) => {
      if (!assets[role]) return;
      try {
        const response = await fetch(assetUrlFor(GENERATED_GAME_ASSET_FILES[role]));
        if (response.ok) tracks[track] = await response.arrayBuffer();
      } catch {
        /* left out: the song plays from its notes */
      }
    }),
  );
  return tracks;
}
