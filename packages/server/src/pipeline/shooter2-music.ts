// The recorded music of the painted V2 games (the `music` setting of each:
// generated): a theme for each level and one for the boss, asked of a music
// model from the game's world, each cut into a loop and stored with the game's
// assets. As in platformer2 (platformer2-music.ts), a track that cannot be made
// leaves that song playing from the notes in the spec; a fight then borrows
// another bout's track (packages/web/src/stored-fighter2.ts).
import { createHash } from 'node:crypto';
import type { Shooter2MusicTrack } from '@sparkade/shared';
import { decodeWav, encodeWav16 } from '../assets/music-loop';
import { FAL_MUSIC_DEFAULT_MODEL } from '../providers/fal-music';
import { MOCK_MUSIC_MODEL, type MusicTrackAsk } from './platformer2-music';
import type { Shooter2World } from './shooter2-world';

export const SHOOTER2_MUSIC_PROMPT_VERSION = 'shooter2-music-v1';
/** A fight's tracks are asked for in words of their own (`fightPrompt`). */
export const FIGHT_MUSIC_PROMPT_VERSION = 'fight-music-v2';
/** The longest clip the model makes: a level is flown for a minute and a half. */
const SECONDS = 47;

/** What is played to it. */
const GAMES = {
  vertical: 'vertical-scrolling arcade shoot-em-up',
  horizontal: 'horizontal-scrolling arcade shoot-em-up',
  race: 'arcade racing game',
  topDown: 'top-down action adventure',
} as const;
export type MusicFor = keyof typeof GAMES | 'versus';

const LOOPS =
  'Steady rhythm from the first beat to the last, no intro, no ending, no fade out, so it can loop.';
const PLAYED = 'No vocals, no speech, no sound effects.';

function prompt(
  { mood, bpm, key }: Shooter2World['music']['boss'],
  boss: boolean,
  game: MusicFor,
): string {
  if (game === 'versus') return fightPrompt({ mood, bpm, key }, boss);
  const arcade = game !== 'topDown';
  return [
    `Instrumental ${game === 'race' ? (boss ? 'final lap' : 'race') : boss ? 'boss battle' : 'stage'} theme for a 16-bit era ${GAMES[game]}.`,
    `Mood: ${mood}.`,
    `${bpm} BPM. Key of ${key}.`,
    boss
      ? arcade
        ? 'Arcade sound: urgent sampled synth leads, driving slap bass, hard rock drums, orchestral hits.'
        : 'Console adventure sound: urgent sampled strings and brass, pounding timpani and drums, a relentless bass line.'
      : arcade
        ? 'Arcade sound: soaring sampled synth leads, driving slap bass, tight fast drums, a catchy heroic melody.'
        : 'Console adventure sound: sampled flute, plucked strings, warm strings and light hand drums, a curious melody that is easy to remember.',
    LOOPS,
    PLAYED,
  ].join(' ');
}

/** Two people hit each other to it: drums and bass come first, and what the
 * place adds comes on top. A heroic lead melody, right for a flight, makes a
 * fight sound like a fair. */
const fightPrompt = ({ mood, bpm, key }: Shooter2World['music']['boss'], boss: boolean): string =>
  [
    `Instrumental battle music for a martial arts fighting game${boss ? ', the final fight against the champion' : ''}.`,
    'Aggressive, tense, dangerous, relentless.',
    `${mood}.`,
    `${bpm} BPM. Key of ${key}.`,
    boss
      ? 'Pounding war drums over a hard rock beat, a growling distorted bass riff, menacing low brass stabs, urgent staccato strings.'
      : 'Hard-hitting drums with a cracking snare, a heavy driving distorted bass riff, dark staccato stabs, short menacing riffs over the groove.',
    LOOPS,
    PLAYED,
  ].join(' ');

/** What one track is made from. The tracks are levelled to one another before
 * they are stored, so a stored one stands for all four briefs. */
export function shooter2MusicAsk(
  music: Shooter2World['music'],
  track: Shooter2MusicTrack,
  mock: boolean,
  game: MusicFor = 'vertical',
): MusicTrackAsk {
  const model = mock ? MOCK_MUSIC_MODEL : FAL_MUSIC_DEFAULT_MODEL;
  return {
    track,
    prompt: prompt(music[track], track === 'boss', game),
    model,
    promptSha256: createHash('sha256')
      .update(
        JSON.stringify([
          game === 'versus' ? FIGHT_MUSIC_PROMPT_VERSION : SHOOTER2_MUSIC_PROMPT_VERSION,
          model,
          track,
          music,
        ]),
      )
      .digest('hex'),
    seconds: SECONDS,
    bpm: music[track].bpm,
    // A bout is over after a loop or two: a loose one is hardly heard there.
    ...(game === 'versus' ? { settle: 0.2 } : {}),
    // Flutes and plucked strings repeat less strictly than drums and bass: of the
    // first real game's six clips one looped cleanly, the others at 0.27 to 0.42.
    ...(game === 'topDown' ? { settle: 0.2, fades: true } : {}),
  };
}

/** Every track turned down to the quietest, so that no level is louder than
 * the boss. */
export function levelTracks<T extends { wav: Buffer }>(tracks: readonly T[]): T[] {
  const heard = tracks.map((track) => {
    const { channels, sampleRate } = decodeWav(track.wav);
    const samples = channels[0]!;
    const loudness = Math.sqrt(samples.reduce((sum, v) => sum + v * v, 0) / samples.length);
    return { track, samples, sampleRate, loudness };
  });
  const quietest = Math.min(...heard.map(({ loudness }) => loudness));
  return heard.map(({ track, samples, sampleRate, loudness }) =>
    loudness > quietest * 1.01 && quietest > 0
      ? {
          ...track,
          wav: encodeWav16(
            samples.map((v) => (v * quietest) / loudness),
            sampleRate,
          ),
        }
      : track,
  );
}
