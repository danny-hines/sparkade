// A stored platformer2 game's recorded music (platformer2-music-*.wav), when
// the server made any: fetched as bytes for the game host, which decodes them
// and plays them in place of the spec's notes. A track that is not listed or
// cannot be fetched is simply left out; that song then plays from its notes.
import type { RecordedTrackName } from '@sparkade/engine';
import { GENERATED_GAME_ASSET_FILES, PLATFORMER2_MUSIC_ROLES } from '@sparkade/shared';
import { api, type AssetFileName, type GameAssetAvailability } from './api';

export type RecordedMusic = Partial<Record<RecordedTrackName, ArrayBuffer>>;

export async function loadRecordedMusic(
  gameId: string,
  assets: Partial<GameAssetAvailability>,
  assetUrlFor: (filename: AssetFileName) => string = (filename) => api.assetUrl(gameId, filename),
): Promise<RecordedMusic> {
  const tracks: RecordedMusic = {};
  await Promise.all(
    (Object.keys(PLATFORMER2_MUSIC_ROLES) as (keyof typeof PLATFORMER2_MUSIC_ROLES)[]).map(
      async (track) => {
        if (!assets[PLATFORMER2_MUSIC_ROLES[track]]) return;
        try {
          const response = await fetch(
            assetUrlFor(GENERATED_GAME_ASSET_FILES[PLATFORMER2_MUSIC_ROLES[track]]),
          );
          if (response.ok) tracks[track] = await response.arrayBuffer();
        } catch {
          /* left out: the song plays from its notes */
        }
      },
    ),
  );
  return tracks;
}
