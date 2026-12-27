import { describe, expect, it } from 'vitest';
import { playerIdea } from '../src/player-idea';

describe('playerIdea', () => {
  it('is what the player said, from the brief', () => {
    expect(
      playerIdea({
        prompt: 'Muse decides the hero name. Make it a Platformer game. A snail postman.',
        creationBrief: { version: 1, archetype: 'platformer', details: '  A snail\n postman. ' },
      }),
    ).toBe('A snail postman.');
  });

  it('is nothing when the player left it to the model', () => {
    expect(
      playerIdea({ prompt: 'anything', creationBrief: { version: 1, heroName: 'Ada' } }),
    ).toBeNull();
    for (const prompt of [
      'Muse decides the hero name. Make it a Adventure game. Muse decides the story.',
      'Spark decides the hero name. Make it a Fighter game. Spark decides the story.',
      'Ada is the main character. Make it a Fighter game. Spark decides the story.',
      "I can't provide a transcript of the audio file.",
    ])
      expect(playerIdea({ prompt })).toBeNull();
  });

  it('reads the prompt of a game older than the brief, never a built-in one', () => {
    expect(playerIdea({ prompt: 'A platformer game in space.' })).toBe(
      'A platformer game in space.',
    );
    expect(playerIdea({ prompt: 'Built-in golden game', golden: true })).toBeNull();
  });

  it('cuts a long idea at a word', () => {
    const idea = playerIdea({ prompt: 'moonlit '.repeat(100) })!;
    expect(idea.length).toBeLessThanOrEqual(320);
    expect(idea).toMatch(/moonlit…$/);
  });
});
