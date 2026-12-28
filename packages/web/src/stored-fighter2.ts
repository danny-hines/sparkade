// A stored fighter2 game's painted art: five fighters, each with their own
// frames and moves, and the arena of every bout, read by the file that says
// what is where in them (packages/server/src/pipeline/fighter2-paint.ts writes
// it).
import {
  fighter2Archetype,
  standingAs,
  statureOf,
  type Archetype,
  type PaintedArena,
  type PaintedFightArt,
  type PaintedFighter,
} from '@sparkade/archetypes';
import {
  FIGHTER2_ARENA_ROLES,
  FIGHTER2_ART_ROLE,
  FIGHTER2_SHEET_ROLES,
  GENERATED_GAME_ASSET_FILES,
  type Fighter2ArtManifest,
  type Fighter2Place,
  type Fighter2Slot,
  type GeneratedGameAssetRole,
} from '@sparkade/shared';
import { api, type AssetFileName } from './api';
import { loadPicture } from './load-picture';
import { loadFightSounds } from './fight-sounds/load';

type UrlFor = (filename: AssetFileName) => string;

/** Who waits in which arena, bout by bout. */
const BOUTS = [
  ['opponent1', 'level1'],
  ['opponent2', 'level2'],
  ['opponent3', 'level3'],
  ['boss', 'boss'],
] as const satisfies readonly (readonly [Fighter2Slot, Fighter2Place])[];

async function loadArt(urlFor: UrlFor): Promise<PaintedFightArt> {
  const url = (role: GeneratedGameAssetRole) => urlFor(GENERATED_GAME_ASSET_FILES[role]);
  const picture = (role: GeneratedGameAssetRole) => loadPicture(url(role));
  const response = await fetch(url(FIGHTER2_ART_ROLE));
  if (!response.ok) throw new Error(`the list of its art: HTTP ${response.status}`);
  const about = (await response.json()) as Fighter2ArtManifest;
  if (about.version !== 1) throw new Error('its art is of a later version');
  const fighter = async (slot: Fighter2Slot): Promise<PaintedFighter> => {
    const sheet = await picture(FIGHTER2_SHEET_ROLES[slot]);
    const { frames, moves, face, voice, mix } = about.fighters[slot];
    const painted = { sheet, frames, moves, face: { image: sheet, ...face } };
    return standingAs({ ...painted, ...(voice ? { voice } : {}) }, statureOf(slot, mix?.body));
  };
  const arena = async (place: Fighter2Place): Promise<PaintedArena> => ({
    image: await picture(FIGHTER2_ARENA_ROLES[place]),
    ...about.arenas[place],
  });
  const voices = Object.values(about.fighters).flatMap(({ voice }) => voice ?? []);
  const [sounds, player, ...bouts] = await Promise.all([
    loadFightSounds(voices),
    fighter('player'),
    ...BOUTS.map(async ([slot, place]) => {
      const [who, where] = await Promise.all([fighter(slot), arena(place)]);
      return { fighter: who, arena: where };
    }),
  ] as const);
  return { player, bouts, ...(sounds ? { sounds } : {}) };
}

/** The archetype for a stored fighter2 game, drawing its own art. Rejects when
 * that cannot be loaded: these fighters exist nowhere else, so there is no
 * plainer form of the game to play instead. `startAt` opens it at a later bout. */
export async function storedFighter2Archetype(
  gameId: string,
  urlFor: UrlFor = (filename) => api.assetUrl(gameId, filename),
  startAt = 0,
): Promise<Archetype> {
  try {
    return fighter2Archetype({ ...(await loadArt(urlFor)), startAt });
  } catch (error) {
    console.error(`the painted art of ${gameId} could not be loaded:`, error);
    throw new Error('This game’s painted fighters could not be loaded. Please try again.');
  }
}
