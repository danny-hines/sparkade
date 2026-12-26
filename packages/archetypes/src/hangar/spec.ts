// The spec the GameHost boots the hangar with. It is never stored, linted or
// generated: the hangar has no levels, no story and no boss, and draws itself.
import type { ShooterSpec } from '@sparkade/shared';

/** Steel, shadow and warm lamps; the game's own colour arrives with its
 * design (`HangarState.setGame`). */
const PALETTE: readonly string[] = [
  '#000000',
  '#0b0f1a',
  '#141c2e',
  '#22304a',
  '#3a4d6e',
  '#3fd0c9',
  '#2a8f95',
  '#b9c6d8',
  '#4a6db5',
  '#7a97d8',
  '#ffd75e',
  '#e0503a',
  '#ff9e3a',
  '#ffcf3e',
  '#9ad8ff',
  '#f1f5fb',
];

const REST = Array.from({ length: 16 }, () => '-');
const quiet = { pulse1: REST, pulse2: REST, bass: REST, drums: REST };

/** A night shift that is nearly over: a walking bass, brushes on the hat, and
 * a slow climbing figure over long low notes. */
const bar = (root: string, fifth: string, octave: string, climb: readonly string[]) => ({
  bass: `${root}:2 - ${root}:1 - ${fifth}:2 - ${octave}:2 - ${root}:2 - ${root}:1 - ${octave}:2 - ${fifth}:2 -`
    .split(' ')
    .slice(0, 16),
  drums: 'K - H - S - H H K - H K S - H -'.split(' '),
  pulse1: climb.flatMap((note) => [`${note}:2`, '-', '-', '-']).slice(0, 16),
  pulse2: [
    `${climb[0]!.replace(/\d/, '4')}:8`,
    ...REST.slice(0, 7),
    `${climb[2]!.replace(/\d/, '4')}:8`,
    ...REST.slice(0, 7),
  ],
});

export function hangarSpec(): ShooterSpec {
  return {
    specVersion: 1,
    archetype: 'shooter',
    seed: 20261226,
    meta: { title: 'The hangar', tagline: '', heroConcept: '' },
    palette: [...PALETTE],
    story: { intro: [], levelIntros: [''], bossIntro: '', victory: [], defeat: [] },
    sprites: { assign: {}, custom: {} },
    playerCraft: { visualConcept: '' },
    levels: [
      { name: 'The hangar', musicSong: 'theme', scroll: 0, durationS: 1, waves: [], pickups: [] },
    ],
    boss: { name: '', hp: 1, pods: 0, podHp: 0, phases: [] },
    music: {
      bpm: 112,
      key: 'D minor',
      instruments: {
        pulse1: { duty: 0.25, decay: 0.3, vol: 0.26 },
        pulse2: { duty: 0.5, decay: 0.9, vol: 0.12 },
        bass: { decay: 0.26, vol: 0.5 },
        drums: { vol: 0.28 },
      },
      patterns: {
        shiftA: bar('D2', 'A2', 'D3', ['D5', 'F5', 'A5', 'G5']),
        shiftB: bar('A#1', 'F2', 'A#2', ['F5', 'D5', 'G5', 'F5']),
        shiftC: bar('F2', 'C3', 'F3', ['A5', 'C5', 'F5', 'E5']),
        shiftD: bar('C2', 'G2', 'C3', ['E5', 'G5', 'E5', 'C5']),
        rest: quiet,
      },
      songs: { theme: ['shiftA', 'shiftB', 'shiftC', 'shiftD'], boss: ['rest'] },
      jingles: { victory: quiet, gameover: quiet, levelIntro: quiet },
    },
    weather: 'none',
    lighting: 'none',
    scoring: {
      events: { enemyKill: 0, pickup: 0, bossHit: 0, levelClear: 0 },
      timeBonusPerSecond: 0,
    },
  } as unknown as ShooterSpec;
}
