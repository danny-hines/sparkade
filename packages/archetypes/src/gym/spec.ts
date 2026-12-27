// The spec the GameHost boots the gym with. It is never stored, linted or
// generated: the gym has no bouts and no boss, and draws itself.
import type { FighterCharacter, FighterSpec } from '@sparkade/shared';

/** Brick, canvas and lamplight; the game's own colour arrives with its design
 * (`GymState.setGame`). */
const PALETTE: readonly string[] = [
  '#000000',
  '#140a1e',
  '#2a1a24',
  '#4a2c2a',
  '#7a4a34',
  '#ff9e3a',
  '#c8642e',
  '#d8cbe0',
  '#3f7f86',
  '#7fd6d2',
  '#ffd75e',
  '#e8412c',
  '#ff9a3a',
  '#ffcf3a',
  '#9ad8ff',
  '#f4f4f4',
];

const REST = Array.from({ length: 16 }, () => '-');
const quiet = { pulse1: REST, pulse2: REST, bass: REST, drums: REST };

/** Training to a beat: a bass that skips rope, claps on two and four, and a
 * short riff that answers itself. */
const bar = (
  root: string,
  up: string,
  riff: readonly string[],
  hold: string,
): Record<string, string[]> => ({
  bass: `${root}:1 ${root}:1 - ${up}:1 - ${root}:1 ${root}:1 - ${root}:1 ${root}:1 - ${up}:1 ${root}:2 - ${up}:1 -`.split(
    ' ',
  ),
  drums: 'K - H H S - H K K - H H S - H H'.split(' '),
  pulse1: riff.slice(),
  pulse2: [`${hold}:6`, ...REST.slice(0, 7), `${hold}:4`, ...REST.slice(0, 7)],
});
const riff = (notes: string): string[] => notes.split(' ');

/** Who stands in the gym: the numbers the rules need of a fighter. */
export const gymFighter = (
  name: string,
  hp: number,
  rest: Partial<FighterCharacter> = {},
): FighterCharacter => ({
  name,
  visualConcept: '',
  build: 'balanced',
  outfit: 'street',
  colorSlot: 5,
  hp,
  ...rest,
});

export const PLAYER_HP = 100;

export function gymSpec(): FighterSpec {
  return {
    specVersion: 1,
    archetype: 'fighter',
    seed: 20261227,
    meta: { title: 'The gym', tagline: '', heroConcept: '' },
    palette: [...PALETTE],
    story: { intro: [], levelIntros: [''], bossIntro: '', victory: [], defeat: [] },
    sprites: { assign: {}, custom: {} },
    difficulty: 'chill',
    player: gymFighter('You', PLAYER_HP),
    levels: [{ name: 'The gym', musicSong: 'theme', opponent: gymFighter('Robot', 20) }],
    boss: { ...gymFighter('', 1), phases: [] },
    music: {
      bpm: 124,
      key: 'A minor',
      instruments: {
        pulse1: { duty: 0.25, decay: 0.16, vol: 0.24 },
        pulse2: { duty: 0.5, decay: 0.7, vol: 0.12 },
        bass: { decay: 0.16, vol: 0.52 },
        drums: { vol: 0.36 },
      },
      patterns: {
        roundA: bar('A1', 'A2', riff('A4 - C5 - D5 - C5 A4 - - G4 - A4 - - -'), 'E4'),
        roundB: bar('A1', 'A2', riff('A4 - C5 - E5 - D5 C5 - - D5 - C5 - A4 -'), 'C4'),
        roundC: bar('F1', 'F2', riff('C5 - - A4 C5 - F5 - E5 - C5 - A4 - - -'), 'F4'),
        roundD: bar('G1', 'G2', riff('D5 - - B4 D5 - G5 - E5 - D5 - B4 - G4 -'), 'D4'),
        rest: quiet,
      },
      songs: {
        theme: ['roundA', 'roundB', 'roundA', 'roundB', 'roundC', 'roundD', 'roundA', 'roundB'],
        boss: ['rest'],
      },
      jingles: { victory: quiet, gameover: quiet, levelIntro: quiet },
    },
    weather: 'none',
    lighting: 'none',
    scoring: {
      events: { enemyKill: 0, pickup: 0, bossHit: 0, levelClear: 0 },
      timeBonusPerSecond: 0,
    },
  } as unknown as FighterSpec;
}
