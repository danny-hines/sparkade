// The kinds of game a player can ask for, in the words the menu uses.
import {
  designArchetypeFor,
  type ArchetypeId,
  type GameListItem,
  type RuntimeArchetypeId,
} from '@sparkade/shared';
import type { RoomKind } from '../loading-room/feed';

export interface GameKind {
  id: ArchetypeId;
  /** On the machine's plate and in the filters. */
  sign: string;
  /** In the prompt a game is made from. */
  label: string;
  /** The waiting room this kind may have (it has none on a kiosk that makes
   * the first version of it). */
  room?: RoomKind;
}

export const GAME_KINDS: readonly GameKind[] = [
  { id: 'platformer', sign: 'PLATFORMER', label: 'Platformer', room: 'workshop' },
  { id: 'fighter', sign: 'FIGHTER', label: 'Fighter', room: 'gym' },
  { id: 'shooter', sign: 'V-SHOOTER', label: 'Vertical Shooter', room: 'hangar' },
  { id: 'hshooter', sign: 'H-SHOOTER', label: 'Side-Scroll Shooter', room: 'side-hangar' },
  { id: 'adventure', sign: 'ADVENTURE', label: 'Adventure', room: 'test-dungeon' },
  { id: 'racing', sign: 'RACER', label: 'Racing', room: 'test-track' },
];

export const kindOf = (id: ArchetypeId): GameKind => GAME_KINDS.find((kind) => kind.id === id)!;

/** A stored V2 game is of the kind it is a version of (a platformer2 game is a
 * platformer); list items only claim `ArchetypeId`. */
export function gameKind(game: Pick<GameListItem, 'archetype'>): GameKind | undefined {
  const id = designArchetypeFor(game.archetype as RuntimeArchetypeId);
  return GAME_KINDS.find((kind) => kind.id === id);
}

/** Words that can only mean a kind of game. "A fighter pilot" or "racing
 * through the woods" is a story, and is left to the surprise. */
const SAID: readonly [ArchetypeId, RegExp][] = [
  [
    'hshooter',
    /\b(side|horizontal)(ly)?[- ]?(scroll(ing|er)?)?[- ](space )?shooter\b|\bh-shooter\b/,
  ],
  [
    'shooter',
    /\b(vertical|top[- ]down|arcade|space)?[- ]?(scroll(ing|er)? )?(shooter|shooting) (game|where|with|about|in|on|set|that|starring)\b|\bshoot ?('|e)?em[- ]?ups?\b|\bshmup\b|\bvertical(ly)? (scrolling )?shooter\b|\bv-shooter\b|\bspace shooter\b|\bshooter$/,
  ],
  ['platformer', /\bplatformer\b|\bplatform(ing)? game\b|\bjump(ing)? (and|n|&) run\b/],
  [
    'fighter',
    /\b(fighting|fighter|fight|boxing|karate|kung fu|wrestling) game\b|\bbeat ?('|e)?em[- ]?ups?\b|\bbrawler\b/,
  ],
  [
    'racing',
    /\b(racing|race|racer|driving|kart|karting) game\b|\b(kart|car|go-kart) rac(er|ing)\b/,
  ],
  [
    'adventure',
    /\badventure game\b|\b(role[- ]playing|rpg|exploration) game\b|\brpg\b|\bdungeon crawler\b/,
  ],
];

/** The kind of game the player asked for in so many words, or null. The first
 * one said wins. */
export function kindInWords(idea: string): ArchetypeId | null {
  const words = idea
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[^a-z0-9'& -]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  let best: ArchetypeId | null = null;
  let at = Infinity;
  for (const [id, said] of SAID) {
    const found = said.exec(words);
    if (found && found.index < at) {
      best = id;
      at = found.index;
    }
  }
  return best;
}
