// The painted fight's recorded sounds, which ship with the shell (cut by
// scripts/fight-sounds.mts): one file of blows and one for each voice, with a
// list of what is where in them. A fight can do without: what cannot be loaded
// is left out, and without the blows the synthesizer plays as it always did.
import {
  FIGHT_SOUND_MARK_S,
  type FightBlow,
  type FightCry,
  type FightSoundBank,
} from '@sparkade/archetypes';
import type { FighterVoice } from '@sparkade/shared';
import list from './sounds.json';

/** Where a sound is, in seconds from the click its file opens with: start and
 * length. */
type Places = Record<string, number[][]>;

const BLOWS = new URL('./blows.mp3', import.meta.url).href;
const VOICES: Record<FighterVoice, string> = {
  woman: new URL('./woman.mp3', import.meta.url).href,
  womanLow: new URL('./womanLow.mp3', import.meta.url).href,
  man: new URL('./man.mp3', import.meta.url).href,
  manRough: new URL('./manRough.mp3', import.meta.url).href,
  giant: new URL('./giant.mp3', import.meta.url).href,
  robot: new URL('./robot.mp3', import.meta.url).href,
};
/** Unpacked, a sound is large and a Pi 3 has little memory: voices do well
 * with less than the blows' cracks need. */
const RATE = { blows: 32000, voice: 24000 } as const;

/** The file's own click: an mp3 begins a little late, and by how much depends
 * on the browser. */
function markIn(samples: Float32Array, rate: number): number {
  const until = Math.min(samples.length, Math.floor(FIGHT_SOUND_MARK_S * 0.9 * rate));
  let mark = 0;
  for (let at = 0; at < until; at++)
    if (Math.abs(samples[at]!) > Math.abs(samples[mark]!)) mark = at;
  return mark;
}

async function load<Name extends string>(
  url: string,
  places: Places,
  rate: number,
): Promise<Record<Name, AudioBuffer[]>> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  // Unpacks at the rate it is given, and needs no key press first.
  const unpacker = new OfflineAudioContext(1, 1, rate);
  const whole = (await unpacker.decodeAudioData(await response.arrayBuffer())).getChannelData(0);
  const mark = markIn(whole, rate);
  return Object.fromEntries(
    Object.entries(places).map(([name, takes]) => [
      name,
      takes.map(([start, length]) => {
        const from = mark + Math.round(start! * rate);
        const one = new AudioBuffer({
          length: Math.max(1, Math.round(length! * rate)),
          numberOfChannels: 1,
          sampleRate: rate,
        });
        one.copyToChannel(whole.subarray(from, from + one.length), 0);
        return one;
      }),
    ]),
  ) as Record<Name, AudioBuffer[]>;
}

/** Adds a voice to a bank a fight may already be playing from. */
export async function addVoice(bank: FightSoundBank, voice: FighterVoice): Promise<void> {
  if (bank.voices[voice]) return;
  try {
    bank.voices[voice] = await load<FightCry>(VOICES[voice], list.voices[voice], RATE.voice);
  } catch (cause) {
    console.warn(`[fight-sounds] the voice ${voice} could not be loaded`, cause);
  }
}

/** The blows and these voices; null when there are no blows to be had. */
export async function loadFightSounds(
  voices: readonly FighterVoice[],
): Promise<FightSoundBank | null> {
  try {
    const bank: FightSoundBank = {
      blows: await load<FightBlow>(BLOWS, list.blows, RATE.blows),
      voices: {},
    };
    // One after another: together they would all be unpacked at once.
    for (const voice of new Set(voices)) await addVoice(bank, voice);
    return bank;
  } catch (cause) {
    console.warn('[fight-sounds] the sounds could not be loaded', cause);
    return null;
  }
}
