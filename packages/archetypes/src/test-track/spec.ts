// The spec the GameHost boots the test track with. It is never stored, linted or
// generated: the room has no levels, no story and no boss, and draws itself.
import type { RacingSpec } from '@sparkade/shared';

/** The workshop's blues and brass; the game's own colour arrives with its
 * design. */
const PALETTE: readonly string[] = [
  '#000000',
  '#0a0a1c',
  '#141a3a',
  '#1c2f6d',
  '#3f74d8',
  '#6ff3ea',
  '#2a8f95',
  '#b9c0d4',
  '#8a5a2c',
  '#c99b5e',
  '#ffd45e',
  '#d2483e',
  '#f2a03c',
  '#ffb84a',
  '#6df09a',
  '#f4e9d2',
];

const REST = Array.from({ length: 16 }, () => '-');
const quiet = { pulse1: REST, pulse2: REST, bass: REST, drums: REST };

/** A toy on wheels: a bouncing bass, a brush of drums and a tune that skips. */
const bar = (root: string, fifth: string, octave: string, tune: string) => ({
  bass: `${root}:1 - ${octave}:1 - ${root}:1 - ${fifth}:1 - ${root}:1 - ${octave}:1 - ${fifth}:1 - ${octave}:1 -`.split(
    ' ',
  ),
  drums: 'K - H H S - H - K H H - S - H H'.split(' '),
  pulse1: tune.split(' '),
  pulse2: [
    `${octave.replace('3', '4')}:7`,
    ...REST.slice(0, 7),
    `${fifth.replace(/\d/, '4')}:7`,
    ...REST.slice(0, 7),
  ],
});

export function testTrackSpec(): RacingSpec {
  return {
    specVersion: 1,
    archetype: 'racing',
    seed: 20261227,
    meta: { title: 'The test track', tagline: '', heroConcept: '' },
    palette: [...PALETTE],
    story: { intro: [], levelIntros: ['', '', ''], bossIntro: '', victory: [], defeat: [] },
    sprites: { assign: {}, custom: {} },
    levels: [{ name: 'The test track', musicSong: 'theme', rivals: [] }],
    boss: { name: '', title: '', rivalIndex: 1 },
    music: {
      bpm: 138,
      key: 'G major',
      instruments: {
        pulse1: { duty: 0.25, decay: 0.16, vol: 0.24 },
        pulse2: { duty: 0.5, decay: 0.8, vol: 0.1 },
        bass: { decay: 0.16, vol: 0.5 },
        drums: { vol: 0.3 },
      },
      patterns: {
        rollA: bar('G2', 'D3', 'G3', 'G5:1 - B5:1 - D6:2 - B5:1 - G5:1 - A5:1 B5:1 A5:2 - D5:1 -'),
        rollB: bar(
          'E2',
          'B2',
          'E3',
          'E5:1 - G5:1 - B5:2 - G5:1 - E5:1 - F#5:1 G5:1 F#5:2 - B4:1 -',
        ),
        rollC: bar('C2', 'G2', 'C3', 'C5:1 - E5:1 - G5:2 - E5:1 - C6:1 - B5:1 A5:1 G5:2 - E5:1 -'),
        rollD: bar('D2', 'A2', 'D3', 'F#5:1 - A5:1 - D6:2 - C6:1 - B5:1 - A5:1 F#5:1 D5:2 - - -'),
        turnA: bar('G2', 'D3', 'G3', 'B5:3 - - D6:1 - B5:1 - G5:1 - A5:1 - B5:1 - D5:1 - -'),
        turnB: bar('C2', 'G2', 'C3', 'E5:3 - - G5:1 - E5:1 - C5:1 - D5:1 - E5:1 - G5:1 - -'),
        rest: quiet,
      },
      songs: {
        theme: ['rollA', 'rollB', 'rollC', 'rollD', 'turnA', 'turnB', 'rollC', 'rollD'],
        boss: ['rest'],
      },
      jingles: { victory: quiet, gameover: quiet, levelIntro: quiet },
    },
    weather: 'none',
    lighting: 'none',
    scoring: { events: {}, timeBonusPerSecond: 0 },
  } as unknown as RacingSpec;
}
