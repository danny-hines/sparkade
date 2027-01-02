// What the walls of each place of a V2 horizontal shooter are shaped like: said
// with what they are made of, and told to their painter.
import { describe, expect, it } from 'vitest';
import { WALL_FORMS } from '@sparkade/archetypes';
import type { DesignDoc } from '@sparkade/shared';
import { wallPrompt } from '../src/pipeline/hshooter2-prompts';
import {
  HSHOOTER2_WORLD_SCHEMA,
  hshooter2WorldPrompt,
  settledWorld,
} from '../src/pipeline/hshooter2-world';

const design = {
  title: 'Mist Run',
  tagline: 'A sky of paper islands',
  heroConcept: 'a courier in a teal flight coat',
  vehicleConcept: 'a small red delivery plane',
  levelPlan: [
    { name: 'Paper Bay', summary: 'folded cliffs' },
    { name: 'Ink Falls', summary: 'black water' },
    { name: 'Kite Field', summary: 'strings and wind' },
    { name: 'The Press', summary: 'a giant machine' },
  ],
  musicBrief: { bpm: 120, key: 'A minor', themeMood: 'bright flutes', bossMood: 'storm drums' },
} as unknown as DesignDoc;
const answer = (forms: Record<string, unknown>) => ({
  caves: Object.fromEntries(Object.entries(forms).map(([place, form]) => [place, { form }])),
});

describe('the form of each place’s walls', () => {
  it('is asked for, with every one there is explained', () => {
    expect(JSON.stringify(HSHOOTER2_WORLD_SCHEMA)).toContain(
      `"form":{"enum":${JSON.stringify(WALL_FORMS)}`,
    );
    const { system } = hshooter2WorldPrompt(design);
    for (const form of WALL_FORMS) expect(system).toContain(`"${form}" for `);
  });

  it('is the one the answer names, and rock where it names none there is', () => {
    const { caves } = settledWorld(
      answer({ level1: 'built', level2: 'jagged', level3: 'melted', boss: 'grown' }),
      design,
    );
    expect(Object.values(caves).map(({ form }) => form)).toEqual([
      'built',
      'jagged',
      'rock',
      'grown',
    ]);
    expect(settledWorld(null, design).caves.level1.form).toBe('rock');
  });

  it('is told to the painter: boulders and rounded masses only where there is rock', () => {
    const { caves, ...world } = settledWorld(
      answer({ level1: 'rock', level2: 'built', level3: 'jagged', boss: 'grown' }),
      design,
    );
    const asked = (place: 'level1' | 'level2' | 'level3' | 'boss', n = 0) =>
      wallPrompt({ ...world, caves }, place, n);
    for (const words of ['floating boulder', 'big rounded masses']) {
      expect(asked('level1')).toContain(words);
      for (const place of ['level2', 'level3', 'boss'] as const)
        expect(asked(place)).not.toContain(words);
    }
    for (const n of [0, 2]) expect(asked('level2', n)).toContain('square corners and sheer steps');
    // Nothing that a level leads up to is painted across its way.
    for (const n of [0, 1, 2, 3])
      expect(asked('level2', n).includes('stands across the way')).toBe(n === 3);
    expect(asked('boss')).not.toContain('stands across the way');
    expect(asked('level3')).toContain('flat facets');
    expect(asked('boss')).toContain('round bulges');
  });
});
