// A stored V2 game's recorded music (platformer2-music-*.wav,
// shooter2-music-*.wav, hshooter2-music-*.wav, fighter2-music-*.wav,
// racing2-music-*.wav, adventure2-music-*.wav), when the server made any:
// fetched as bytes for the game host, which decodes them and plays them in place
// of the spec's notes. A track that is not listed or cannot be fetched is simply
// left out; that song then plays from its notes, or in a fighter2 game from
// another bout's recording.
import type { RecordedTrackName } from '@sparkade/engine';
import {
  FIGHTER2_MUSIC_ROLES,
  GENERATED_GAME_ASSET_FILES,
  ADVENTURE2_MUSIC_ROLES,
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
  FIGHTER2_MUSIC_ROLES,
  RACING2_MUSIC_ROLES,
  ADVENTURE2_MUSIC_ROLES,
].flatMap((roles) => Object.entries(roles) as [RecordedTrackName, V2AssetRole][]);

export type RecordedMusic = Partial<Record<RecordedTrackName, ArrayBuffer>>;

/** `have`: tracks that were loaded before, for a game whose music is still being
 * recorded while it is played. */
export async function loadRecordedMusic(
  gameId: string,
  assets: Partial<GameAssetAvailability>,
  assetUrlFor: (filename: AssetFileName) => string = (filename) => api.assetUrl(gameId, filename),
  have: ReadonlySet<string> = new Set(),
): Promise<RecordedMusic> {
  const tracks: RecordedMusic = {};
  await Promise.all(
    TRACKS.map(async ([track, role]) => {
      if (!assets[role] || have.has(track)) return;
      try {
        const response = await fetch(assetUrlFor(GENERATED_GAME_ASSET_FILES[role]));
        if (response.ok) tracks[track] = await response.arrayBuffer();
      } catch {
        /* left out: the song plays from its notes */
      }
    }),
  );
  if (Object.values(FIGHTER2_MUSIC_ROLES).some((role) => assets[role])) borrow(tracks);
  return tracks;
}

/** A painted fight never drops from recorded music to notes and back: a bout
 * without a track of its own plays the one that comes nearest. */
function borrow(tracks: RecordedMusic): void {
  const near = {
    level1: ['level2', 'level3', 'boss'],
    level2: ['level3', 'level1', 'boss'],
    level3: ['level1', 'level2', 'boss'],
    boss: ['level2', 'level3', 'level1'],
  } as const;
  const own = { ...tracks };
  for (const [bout, others] of Object.entries(near) as [
    keyof typeof near,
    readonly (keyof typeof near)[],
  ][]) {
    const from = others.find((other) => own[other]);
    // A copy: decoding takes the bytes away from whoever holds them.
    if (!own[bout] && from) tracks[bout] = own[from]!.slice(0);
  }
}
