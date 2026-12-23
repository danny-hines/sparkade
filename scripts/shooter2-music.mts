// Shooter V2 lab: recorded music from a music model, a track for each level and
// one for the boss, each cut into a loop.
//
//   npx tsx scripts/shooter2-music.mts <world.json> <out dir> [track,...] [--live]
//
// Without --live it prints the prompts and sends nothing. Tracks already made
// are kept; name another folder to have them made again. The whole clip is kept
// beside the loop (clip-<track>-<try>.wav) so it can be cut anew without paying.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { decodeWav, encodeWav16, loopTrackFromWav } from '../packages/server/src/assets/music-loop';
import { FAL_MUSIC_CLIP_USD, generateFalMusic } from '../packages/server/src/providers/fal-music';
import { Budget, readKeys } from './shooter2-paint.mts';

const TRIES = 2;
const SECONDS = 47;

interface Brief {
  mood: string;
  bpm: number;
  key: string;
}

function shooterMusicPrompt(brief: Brief, boss: boolean): string {
  return [
    `Instrumental ${boss ? 'boss battle' : 'stage'} theme for a 16-bit era vertical-scrolling arcade shoot-em-up.`,
    `Mood: ${brief.mood}.`,
    `${brief.bpm} BPM. Key of ${brief.key}.`,
    boss
      ? 'Arcade sound: urgent sampled synth leads, driving slap bass, hard rock drums, orchestral hits.'
      : 'Arcade sound: soaring sampled synth leads, driving slap bass, tight fast drums, a catchy heroic melody.',
    'Steady rhythm from the first beat to the last, no intro, no ending, no fade out, so it can loop.',
    'No vocals, no speech, no sound effects.',
  ].join(' ');
}

const args = process.argv.slice(2).filter((arg) => arg !== '--live');
const live = process.argv.includes('--live');
const [worldPath, outPath, only] = args;
if (!worldPath || !outPath) throw new Error('Usage: <world.json> <out dir> [track,...] [--live]');
const world = JSON.parse(readFileSync(resolve(worldPath), 'utf8')) as {
  budget: { tag: string; limitUsd: number };
  music: Record<string, Brief>;
};
const out = resolve(outPath);
mkdirSync(out, { recursive: true });
readKeys();
const budget = new Budget(world.budget.tag, world.budget.limitUsd);

async function make(track: string, brief: Brief): Promise<string> {
  const target = join(out, `music-${track}.wav`);
  if (existsSync(target)) return `${track}: already made`;
  const prompt = shooterMusicPrompt(brief, track === 'boss');
  if (!live) return `${track}: ${prompt}`;
  let why = '';
  for (let n = 1; n <= TRIES; n++) {
    const clip = await budget.spend(`shooter v2: music ${track}`, FAL_MUSIC_CLIP_USD, async () => ({
      value: await generateFalMusic({ prompt, seconds: SECONDS }),
      costUsd: FAL_MUSIC_CLIP_USD,
    }));
    writeFileSync(join(out, `clip-${track}-${n}.wav`), clip);
    try {
      const loop = loopTrackFromWav(clip, brief.bpm);
      if (loop) {
        writeFileSync(target, loop.wav);
        const { wav, ...about } = loop;
        return `${track}: ${JSON.stringify(about)} ${(wav.length / 1e6).toFixed(1)} MB, try ${n}`;
      }
      why = 'it would not loop';
    } catch (error) {
      why = (error as Error).message;
    }
  }
  return `${track}: given up, ${why}`;
}

/** Turns every track down to the quietest, so no level is louder than the boss. */
function level(): void {
  const tracks = Object.keys(world.music)
    .map((track) => join(out, `music-${track}.wav`))
    .filter((path) => existsSync(path))
    .map((path) => {
      const { channels, sampleRate } = decodeWav(readFileSync(path));
      const samples = channels[0]!;
      const rms = Math.sqrt(samples.reduce((sum, v) => sum + v * v, 0) / samples.length);
      return { path, samples, sampleRate, rms };
    });
  const quietest = Math.min(...tracks.map(({ rms }) => rms));
  for (const { path, samples, sampleRate, rms } of tracks)
    if (rms > quietest * 1.01)
      writeFileSync(
        path,
        encodeWav16(
          samples.map((v) => (v * quietest) / rms),
          sampleRate,
        ),
      );
}

const wanted = Object.entries(world.music).filter(([t]) => !only || only.split(',').includes(t));
for (const line of await Promise.all(wanted.map(([track, brief]) => make(track, brief))))
  console.log(line);
if (live) level();
console.log(`$${budget.spent().toFixed(3)} of $${budget.limitUsd.toFixed(2)} spent`);
