// platformer2 is requestable only through the server's platformer2 switch;
// the kiosk wizard and "surprise me" must never offer or produce it.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ARCHETYPE_IDS } from '@sparkade/shared';
import { drawSurpriseArchetype } from '../src/surprise';

describe('platformer2 is not offered by the kiosk', () => {
  it('"surprise me" never returns platformer2, even from a tampered saved bag', () => {
    const tampered = { version: 1, remaining: ['platformer2', 'platformer2'], last: 'platformer2' };
    const first = drawSurpriseArchetype(tampered, () => 0);
    expect(first.archetype).not.toBe('platformer2');
    let state: unknown = tampered;
    const seen = new Set<string>();
    for (let index = 0; index < ARCHETYPE_IDS.length * 50; index++) {
      const drawn = drawSurpriseArchetype(state, () => ((index * 7919) % 1000) / 1000);
      seen.add(drawn.archetype);
      expect(drawn.state.remaining as string[]).not.toContain('platformer2');
      state = drawn.state;
    }
    expect([...seen].sort()).toEqual([...ARCHETYPE_IDS].sort());
  });

  it("the wizard's archetype cards are exactly ARCHETYPE_IDS, without platformer2", () => {
    const source = readFileSync(new URL('../src/screens/wizard.tsx', import.meta.url), 'utf8');
    const block = /const ARCHETYPES: readonly ArchetypeChoice\[\] = \[([\s\S]*?)\n\];/.exec(source);
    expect(block).not.toBeNull();
    const ids = [...block![1]!.matchAll(/^\s{4}id: '([^']+)'/gm)].map((match) => match[1]);
    expect(ids).toEqual([...ARCHETYPE_IDS]);
    expect(source).not.toContain('platformer2');
  });
});
