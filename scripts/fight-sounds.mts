#!/usr/bin/env tsx
// Cuts the painted fighter's sounds (packages/web/src/fight-sounds): the blows
// and the six voices every fighter2 game shares, and the robots of the gym.
//
//   npx tsx scripts/fight-sounds.mts [--takes <folder>]
//
// The takes were made once with ElevenLabs' sound effects v3 and are kept out of
// the repository, beside the list of what each was asked for (manifest.json).
// This script makes no calls: it cuts single sounds out of the chosen takes,
// brings them to one loudness, and writes one small mp3 for the blows and one
// for each voice, with a list of what is where in them. Run it by hand when the
// choice changes, never on a kiosk or in a job.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { format } from 'prettier';
import {
  FIGHT_SOUND_MARK_S,
  type FightBlow,
  type FightCry,
} from '../packages/archetypes/src/fighter2/sounds';
import type { FighterVoice } from '../packages/shared/src/fighter2';

const root = join(import.meta.dirname, '..');
const flag = process.argv.indexOf('--takes');
const takes =
  flag > 0 ? process.argv[flag + 1]! : join(root, 'data/experiments/fighter-v2/sounds/raw');
const outDir = join(root, 'packages/web/src/fight-sounds');
/** Enough for a smack, and as small as an mp3 of it gets without losing it. */
const RATE = 32000;
const BITRATE = '80k';
/** Silence between two sounds: an mp3 smears each a little. */
const GAP_S = 0.07;

// ------------------------------------------------------------ what is chosen

interface Cut {
  /** How the take's name begins. */
  take: string;
  /** Where in the take the sound begins, in milliseconds. */
  at: number;
  /** The longest it may be; it ends sooner when the sound does. */
  most?: number;
  /** Played this much slower (below 1), so lower and longer, or faster. */
  speed?: number;
  /** Mixed under it: other sounds, each this much quieter, in decibels. */
  with?: { cut: Cut; db: number }[];
  /** Without its deep part, for a smack that is laid over a thud. */
  thin?: boolean;
  /** Said by a machine. */
  machine?: boolean;
  /** Has silences in it, like a laugh: it ends only at its longest. */
  whole?: boolean;
}
const cut = (take: string, at: number, most?: number, more: Partial<Cut> = {}): Cut => ({
  take,
  at,
  ...(most ? { most } : {}),
  ...more,
});
const cuts = (take: string, ats: number[], most?: number, more?: Partial<Cut>): Cut[] =>
  ats.map((at) => cut(take, at, most, more));

/** A forearm's smack over a glove's thud: together they are a jab. */
const SMACKS = [
  cut('8h911X', 390, 120),
  cut('8h911X', 2465, 120),
  cut('Emo0TQ', 815, 120),
  cut('8h911X', 4100, 120),
  cut('Emo0TQ', 3140, 120),
];
const jab = (thud: Cut, n: number): Cut => ({
  ...thud,
  with: [{ cut: { ...SMACKS[n % SMACKS.length]!, thin: true }, db: 3 }],
});

/** How loud each kind of sound is, in decibels: a blow stands over the music,
 * a swing that hits nothing stays under it. */
const BLOWS: Record<FightBlow, { db: number; cuts: Cut[] }> = {
  swing: {
    db: -23,
    cuts: [...cuts('LUvvQ2', [720, 2325, 3715, 5115], 260), cut('eTyQGV', 0, 260)],
  },
  swingHeavy: { db: -20, cuts: cuts('76biNr', [555, 1975, 3295, 4645], 380) },
  hit: {
    db: -13,
    cuts: [
      ...cuts('4DR4iY', [365, 2625, 3930, 6065], 260),
      ...cuts('Loq0ya', [395, 3090], 260),
    ].map(jab),
  },
  hitHeavy: {
    db: -10,
    cuts: [...cuts('WWm5lY', [1220, 2735, 4285, 6160], 480), ...cuts('eModbr', [3160, 5415], 480)],
  },
  block: { db: -17, cuts: [...cuts('8h911X', [390, 2465, 4100], 200), cut('Emo0TQ', 815, 200)] },
  parry: { db: -16, cuts: [cut('JtXGfl', 435, 900), cut('c0LVhn', 330, 900)] },
  land: { db: -25, cuts: cuts('4Eyw66', [630, 2585, 5370], 200) },
  fall: { db: -13, cuts: [...cuts('Cu2b9r', [305, 2945], 600), cut('o4FCrs', 3545, 600)] },
  ko: { db: -9, cuts: [cut('TItnEq', 0, 1400), cut('0LxR1r', 290, 1400)] },
  throw: { db: -17, cuts: [cut('ANFa9j', 200, 1000), cut('jImvcc', 15, 1000)] },
  blast: { db: -11, cuts: [cut('VKoaK5', 0, 900), cut('UbxhF3', 200, 900)] },
  gong: { db: -14, cuts: [cut('nLcwUe', 0, 2600)] },
  victory: { db: -12, cuts: [cut('YOGpDG', 0, 2400)] },
  defeat: { db: -12, cuts: [cut('D2WWgA', 0, 2400)] },
  // Two strikes on a steel drum, and the same two a little lower, each over the
  // thud of a fist on a plate.
  clang: {
    db: -12,
    cuts: [
      cut('xuLfSg', 260, 420, { speed: 0.8, with: [{ cut: cut('bmIh5o', 1960, 260), db: 1 }] }),
      cut('JD1gAO', 295, 420, { speed: 0.84, with: [{ cut: cut('5KJcva', 3695, 300), db: 1 }] }),
      cut('xuLfSg', 260, 420, { speed: 0.66, with: [{ cut: cut('5KJcva', 2910, 300), db: 1 }] }),
      cut('JD1gAO', 295, 420, { speed: 0.94, with: [{ cut: cut('bmIh5o', 820, 300), db: 1 }] }),
    ],
  },
  scrap: { db: -10, cuts: [cut('Cp5Nyl', 0, 1500), cut('JMjQcf', 0, 1500)] },
};

const LOUD: Record<FightCry, number> = {
  effort: -18,
  shout: -13,
  pain: -16,
  ko: -12,
  won: -13,
};
/** A big body: the same voice, slower and lower. */
const BIG = { speed: 0.84 };
const MACHINE = { machine: true };
const VOICES: Record<FighterVoice, Record<FightCry, Cut[]>> = {
  woman: {
    effort: [...cuts('CRw4kF', [95, 965, 2260, 5545, 6945], 330), cut('hsuFFA', 3470, 300)],
    shout: cuts('SqoBLZ', [115, 2355, 4360], 1000),
    pain: [
      ...cuts('AX5ya6', [0, 1495, 3610], 400, { speed: 1.2 }),
      ...cuts('tvP07d', [270, 1870], 450),
    ],
    ko: [cut('RgEXIn', 65, 1250), cut('Gry9BY', 230, 1250)],
    won: [cut('pdezIe', 220, 1150)],
  },
  womanLow: {
    effort: cuts('DsBUWG', [345, 2545, 4965, 7130], 420, { speed: 1.07 }),
    shout: [
      cut('CTgljY', 260, 1150, { speed: 1.03 }),
      cut('RYvE2z', 325, 1150, { speed: 1.03 }),
      cut('CTgljY', 3380, 1100, { speed: 1.03 }),
    ],
    pain: [
      ...cuts('iMpfAx', [350, 2215, 4645], 420),
      ...cuts('ZUR5Nn', [2055, 3975], 420, { speed: 1.07 }),
    ],
    ko: [cut('L9Ftkc', 360, 1200, { speed: 0.93 }), cut('NCXMZi', 235, 1200)],
    won: [cut('x7Oy7k', 285, 1000, { whole: true })],
  },
  man: {
    effort: [...cuts('C5f8mT', [395, 1765, 5400, 7250], 380), ...cuts('fPcSl0', [1460, 4575], 300)],
    shout: [cut('Ujwzze', 530, 1150), cut('Zzmbp2', 3615, 1200), cut('Ujwzze', 3825, 1150)],
    pain: [...cuts('iw0NWC', [455, 2345, 4070, 6465], 420), ...cuts('0xd0aB', [795, 5715], 480)],
    ko: [cut('1G9j62', 0, 1300), cut('kY1YgY', 0, 1300)],
    won: [cut('fPcSl0', 6665, 900)],
  },
  manRough: {
    effort: [...cuts('YFvYvE', [215, 1825, 3535, 5030], 420), ...cuts('BA9gPr', [25, 2020], 460)],
    shout: [cut('T4NHCQ', 285, 1200), cut('MMRgYJ', 460, 1200)],
    pain: [...cuts('E0BIPe', [320, 2065, 4430], 500), cut('D8EHxU', 1710, 400)],
    ko: [cut('Jewbki', 40, 1300), cut('eEzY6d', 95, 1400)],
    won: [cut('Dnih8Z', 0, 1280, { whole: true })],
  },
  giant: {
    effort: [
      ...cuts('lw4eg5', [130, 2210, 4235], 520, BIG),
      ...cuts('zT1lYw', [160, 1665], 480, BIG),
    ],
    shout: [cut('sPZxKk', 655, 1200, BIG), cut('zT1lYw', 6495, 900, BIG)],
    pain: [...cuts('QqNieT', [750, 2660, 4430], 400, BIG), cut('gdk8QF', 675, 400, BIG)],
    ko: [cut('Jewbki', 40, 1300, { speed: 0.8 }), cut('eEzY6d', 95, 1300, { speed: 0.8 })],
    won: [cut('MwBiTo', 210, 1400, { ...BIG, whole: true })],
  },
  // The growls were asked for as a robot's and came out as a monster's: the
  // machine is put in afterwards.
  robot: {
    effort: [
      ...cuts('RIqE5h', [30, 1970, 3985], 420, MACHINE),
      ...cuts('A827OA', [20, 2045], 380, MACHINE),
    ],
    shout: [
      cut('RIqE5h', 6000, 1300, MACHINE),
      cut('RIqE5h', 6000, 1100, { ...MACHINE, speed: 0.84 }),
    ],
    pain: [
      ...cuts('E0BIPe', [320, 4430], 420, { ...MACHINE, speed: 0.9 }),
      ...cuts('D8EHxU', [300, 1710], 420, { ...MACHINE, speed: 0.9 }),
    ],
    ko: [cut('we7hPp', 560, 1200, { ...MACHINE, speed: 0.85 })],
    won: [cut('9vERHx', 125, 1450, { ...MACHINE, speed: 0.78, whole: true })],
  },
};

// ------------------------------------------------------------------- cutting

type Sound = Float32Array;
const files = readdirSync(takes);
const read = new Map<string, Sound>();
function takeOf(name: string): Sound {
  let sound = read.get(name);
  if (!sound) {
    const named = files.filter((file) => file.startsWith(name));
    if (named.length !== 1) throw new Error(`${named.length} takes are named ${name}…`);
    const raw = execFileSync(
      'ffmpeg',
      [
        '-v',
        'error',
        '-i',
        join(takes, named[0]!),
        '-ac',
        '1',
        '-ar',
        `${RATE}`,
        '-f',
        'f32le',
        '-',
      ],
      { maxBuffer: 1 << 26 },
    );
    sound = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
    read.set(name, sound);
  }
  return sound;
}

const samples = (ms: number): number => Math.round((ms / 1000) * RATE);
const gain = (db: number): number => 10 ** (db / 20);

/** One pole, twice: rough, and all that is needed here. */
function filtered(x: Sound, hz: number, kind: 'low' | 'high'): Sound {
  const k = 1 - Math.exp((-2 * Math.PI * hz) / RATE);
  let out = x;
  for (let pass = 0; pass < 2; pass++) {
    let low = 0;
    out = out.map((v) => {
      low += k * (v - low);
      return kind === 'low' ? low : v - low;
    });
  }
  return out;
}

/** The loudest stretch of 50 ms, as a small loudspeaker plays it: without what
 * is too deep for one. */
function loudness(x: Sound): number {
  const heard = filtered(x, 130, 'high');
  const wide = samples(50);
  const step = samples(10);
  let most = 1e-9;
  for (let from = 0; from === 0 || from + wide <= heard.length; from += step) {
    let sum = 0;
    const to = Math.min(heard.length, from + wide);
    for (let i = from; i < to; i++) sum += heard[i]! ** 2;
    most = Math.max(most, sum / wide);
  }
  return 10 * Math.log10(most);
}

/** How loud every 5 ms are. */
function outline(x: Sound): number[] {
  const step = samples(5);
  return Array.from({ length: Math.ceil(x.length / step) }, (_, n) => {
    let peak = 0;
    for (const v of x.subarray(n * step, (n + 1) * step)) peak = Math.max(peak, Math.abs(v));
    return peak;
  });
}

/** One sound out of its take: from where it begins to where it has died away. */
function single({ take, at, most = 600, whole: gaps }: Cut): Sound {
  const whole = takeOf(take);
  const step = samples(5);
  const around = outline(whole);
  const last = Math.min(around.length, Math.ceil((at + most) / 5));
  const top = Math.max(...around.slice(Math.floor(at / 5), last));
  let from = Math.floor(at / 5);
  for (let back = 0; back < 16 && from > 0 && around[from - 1]! > top * 0.03; back++) from--;
  let to = from + 1;
  for (let quiet = 0; to < last && (gaps || quiet < 16); to++)
    quiet = around[to]! < top * 0.02 ? quiet + 1 : 0;
  const out = whole.slice(from * step, to * step);
  // A sound that was cut short fades; one that had ended has nothing to fade.
  const fade = Math.min(out.length / 2, samples(to >= last ? Math.min(220, most * 0.3) : 30));
  for (let i = 0; i < fade; i++) out[out.length - 1 - i]! *= (i / fade) ** 1.5;
  const soft = Math.min(out.length, samples(2));
  for (let i = 0; i < soft; i++) out[i]! *= i / soft;
  return out;
}

function atSpeed(x: Sound, speed: number): Sound {
  if (speed === 1) return x;
  return Float32Array.from({ length: Math.floor((x.length - 1) / speed) }, (_, i) => {
    const at = i * speed;
    const n = Math.floor(at);
    return x[n]! + (x[n + 1]! - x[n]!) * (at - n);
  });
}

/** A voice out of a loudspeaker in a steel head: a hum multiplied into it, a
 * short ring, and nothing very deep or very high. */
function machined(x: Sound): Sound {
  const top = x.reduce((most, v) => Math.max(most, Math.abs(v)), 1e-6);
  const ring = [samples(4.3), samples(7.1)];
  const out = new Float32Array(x.length + samples(60));
  for (let i = 0; i < out.length; i++) {
    const v = (x[i] ?? 0) / top;
    const t = i / RATE;
    // A square hum, softened: the harsher the hum, the less of a throat is left.
    const hum = Math.tanh(4 * Math.sin(2 * Math.PI * 62 * t));
    const told = Math.tanh(2.2 * v) * (0.25 + 0.75 * hum);
    // In steps: a cheap loudspeaker driver.
    const rough = Math.round(told * 20) / 20;
    out[i] = rough + 0.5 * (out[i - ring[0]!] ?? 0) - 0.32 * (out[i - ring[1]!] ?? 0);
  }
  return filtered(filtered(out, 170, 'high'), 5200, 'low');
}

const levelled = (x: Sound, db: number): Sound => {
  const by = gain(db - loudness(x));
  return x.map((v) => v * by);
};

function made(what: Cut, db: number): Sound {
  let x = atSpeed(single(what), what.speed ?? 1);
  if (what.machine) x = machined(x);
  if (what.thin) x = filtered(x, 700, 'high');
  // What was too deep for any loudspeaker here only makes the rest quieter.
  x = levelled(filtered(x, 38, 'high'), db);
  for (const { cut: other, db: less } of what.with ?? []) {
    const under = made(other, db + less);
    const both = new Float32Array(Math.max(x.length, under.length));
    x.forEach((v, i) => (both[i] = v));
    under.forEach((v, i) => (both[i]! += v));
    x = levelled(both, db);
  }
  // Rounded off near the top, where a loud smack would otherwise be clipped.
  return x.map((v) => {
    const over = Math.abs(v) - 0.6;
    return over <= 0 ? v : Math.sign(v) * (0.6 + 0.35 * Math.tanh(over / 0.35));
  });
}

// ------------------------------------------------------------------- packing

/** Where a sound is in its file, in seconds from the mark: start and length. */
type Place = [number, number];

function pack(name: string, sounds: Record<string, { db: number; cuts: Cut[] }>) {
  // An mp3 begins a little late, by how much depends on who reads it: every
  // file opens with a click, and all times are counted from there.
  const parts: Sound[] = [new Float32Array(samples(FIGHT_SOUND_MARK_S * 1000))];
  parts[0]![samples(40)] = 0.95;
  parts[0]![samples(40) + 1] = -0.95;
  let at = parts[0]!.length - samples(40);
  const list: Record<string, Place[]> = {};
  const round = (s: number): number => Math.round(s * 10000) / 10000;
  for (const [sound, { db, cuts: all }] of Object.entries(sounds))
    list[sound] = all.map((one) => {
      const x = made(one, db);
      parts.push(x, new Float32Array(samples(GAP_S * 1000)));
      const place: Place = [round(at / RATE), round(x.length / RATE)];
      at += x.length + samples(GAP_S * 1000);
      return place;
    });
  const all = new Float32Array(parts.reduce((sum, x) => sum + x.length, 0));
  let to = 0;
  for (const x of parts) {
    all.set(x, to);
    to += x.length;
  }
  const file = join(outDir, `${name}.mp3`);
  execFileSync(
    'ffmpeg',
    ['-v', 'error', '-y', '-f', 'f32le', '-ar', `${RATE}`, '-ac', '1', '-i', '-'].concat([
      '-codec:a',
      'libmp3lame',
      '-b:a',
      BITRATE,
      '-map_metadata',
      '-1',
      file,
    ]),
    { input: Buffer.from(all.buffer) },
  );
  console.log(
    `${name}: ${(all.length / RATE).toFixed(1)} s, ${Math.round(statSync(file).size / 1024)} KB`,
  );
  return list;
}

mkdirSync(outDir, { recursive: true });
const list = {
  blows: pack('blows', BLOWS),
  voices: Object.fromEntries(
    Object.entries(VOICES).map(([voice, cries]) => [
      voice,
      pack(
        voice,
        Object.fromEntries(
          Object.entries(cries).map(([cry, all]) => [
            cry,
            { db: LOUD[cry as FightCry], cuts: all },
          ]),
        ),
      ),
    ]),
  ),
};
const file = join(outDir, 'sounds.json');
writeFileSync(file, await format(JSON.stringify(list), { parser: 'json', printWidth: 100 }));
console.log(`wrote ${file}, ${readFileSync(file, 'utf8').length} bytes`);
