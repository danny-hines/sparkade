import { describe, expect, it } from 'vitest';
import { ARCHETYPE_IDS, type ArchetypeId } from '@sparkade/shared';
import { GAME_KINDS, gameKind, kindInWords } from '../src/menu/types';

describe('kinds of game', () => {
  it('are exactly the ones a player can ask for: no V2 type by name', () => {
    expect(GAME_KINDS.map((kind) => kind.id).sort()).toEqual([...ARCHETYPE_IDS].sort());
  });

  it('shows a stored V2 game as the kind it is a version of', () => {
    expect(gameKind({ archetype: 'platformer2' as ArchetypeId })?.id).toBe('platformer');
    expect(gameKind({ archetype: 'hshooter2' as ArchetypeId })?.id).toBe('hshooter');
    expect(gameKind({ archetype: 'fighter2' as ArchetypeId })?.id).toBe('fighter');
    expect(gameKind({ archetype: 'racing2' as ArchetypeId })?.id).toBe('racing');
    expect(gameKind({ archetype: 'adventure2' as ArchetypeId })?.id).toBe('adventure');
  });

  it('gets the waiting room of its painted version ready', () => {
    const rooms = Object.fromEntries(GAME_KINDS.map(({ id, room }) => [id, room]));
    expect(rooms).toEqual({
      platformer: 'workshop',
      shooter: 'hangar',
      hshooter: 'side-hangar',
      fighter: 'gym',
      racing: 'test-track',
      adventure: 'test-dungeon',
    });
  });
});

describe('kindInWords', () => {
  it.each<[string, ArchetypeId]>([
    ['A racing game with snails.', 'racing'],
    ['Make a kart racer on the moon', 'racing'],
    ['a platformer where you play as a snail', 'platformer'],
    ['I want a platform game in space!', 'platformer'],
    ['A side-scrolling shooter with bees', 'hshooter'],
    ['a horizontal scrolling shooter', 'hshooter'],
    ['Space shooter, but everyone is a cat', 'shooter'],
    ["a shoot 'em up about gardening", 'shooter'],
    ['A shooter where you are a dentist', 'shooter'],
    ['A fighting game between kitchen tools', 'fighter'],
    ['an adventure game about a lost sock', 'adventure'],
    ['An adventure game, not a racing game', 'adventure'],
  ])('%s', (idea, kind) => expect(kindInWords(idea)).toBe(kind));

  it.each([
    'A fighter pilot who is afraid of heights',
    'A firefighter saves a sweet shop',
    'Racing through the woods to warn the king',
    'An adventure in a volcano',
    'A mountaineer bounces through a glittering ice cave',
    'A train platform full of ghosts',
    'The troubleshooter',
  ])('leaves a story to the surprise: %s', (idea) => expect(kindInWords(idea)).toBeNull());
});
