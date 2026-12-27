// The spec the GameHost boots the test dungeon with. It is never stored, linted
// or generated: the dungeon has no story and no boss, and draws itself.
import type { AdventureSpec } from '@sparkade/shared';

/** The workshop's ink and brass; the game's own colour arrives with its design. */
const PALETTE: readonly string[] = [
  '#000000',
  '#0b1224',
  '#131d3a',
  '#2a3a63',
  '#c08a3e',
  '#ff9a4a',
  '#a8622c',
  '#ffd9a0',
  '#2f8f92',
  '#7fd6d2',
  '#7a4a34',
  '#e8412c',
  '#ffb347',
  '#ffc25e',
  '#7286b0',
  '#e8eefb',
];

const REST = Array.from({ length: 16 }, () => '-');
const quiet = { pulse1: REST, pulse2: REST, bass: REST, drums: REST };

/** Clockwork: a bass that ticks over, a broken chord on top of it, and a tune
 * that goes looking for something. */
const bar = (
  root: string,
  fifth: string,
  chord: readonly [string, string, string],
  tune: string,
) => ({
  bass: `${root}:2 - - ${fifth}:1 - - ${root}:1 - ${root}:2 - - ${fifth}:1 - - ${fifth}:1 -`.split(
    ' ',
  ),
  drums: 'K - H - H - S - K - H - H - S H'.split(' '),
  pulse1: tune.split(' '),
  pulse2: [0, 1, 2, 1, 0, 1, 2, 1].flatMap((n) => [`${chord[n]}:1`, '-']),
});

export function testDungeonSpec(): AdventureSpec {
  return {
    specVersion: 1,
    archetype: 'adventure',
    seed: 20261228,
    meta: { title: 'The test dungeon', tagline: '', heroConcept: '' },
    palette: [...PALETTE],
    story: { intro: [], levelIntros: ['', '', ''], bossIntro: '', victory: [], defeat: [] },
    sprites: { assign: {}, custom: {} },
    levels: [{ name: 'The test dungeon', musicSong: 'theme' }],
    boss: { name: '', title: '' },
    music: {
      bpm: 104,
      key: 'A minor',
      instruments: {
        pulse1: { duty: 0.5, decay: 0.4, vol: 0.2 },
        pulse2: { duty: 0.25, decay: 0.14, vol: 0.1 },
        bass: { decay: 0.2, vol: 0.45 },
        drums: { vol: 0.2 },
      },
      patterns: {
        searchA: bar('A2', 'E3', ['A4', 'C5', 'E5'], 'E5:3 - - - D5:1 - C5:2 - - - A4:2 - - - - -'),
        searchB: bar('F2', 'C3', ['F4', 'A4', 'C5'], 'C5:3 - - - D5:1 - E5:2 - - - - - G5:1 - - -'),
        searchC: bar('C3', 'G3', ['G4', 'C5', 'E5'], 'E5:2 - - - G5:2 - - - A5:3 - - - G5:1 - - -'),
        searchD: bar('G2', 'D3', ['G4', 'B4', 'D5'], 'D5:3 - - - - - B4:1 - D5:2 - - - - - - -'),
        findA: bar(
          'D3',
          'A3',
          ['A4', 'D5', 'F5'],
          'F5:2 - - - A5:2 - - - G5:2 - - - F5:1 - E5:1 -',
        ),
        findB: bar('E2', 'B2', ['G#4', 'B4', 'E5'], 'E5:3 - - - - - G#5:1 - B5:3 - - - - - - -'),
        rest: quiet,
      },
      songs: {
        theme: ['searchA', 'searchB', 'searchC', 'searchD', 'searchA', 'searchB', 'findA', 'findB'],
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
  } as unknown as AdventureSpec;
}
