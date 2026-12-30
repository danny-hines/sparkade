// A stored racing2 game's painted art: five racers from behind, the place they
// race in and a sky for every race, read by the file that says what is where in
// them (packages/server/src/pipeline/racing2-paint.ts writes it).
import {
  racing2Archetype,
  runtimeArchetypes,
  WAYS,
  type Archetype,
  type Racing2Art,
} from '@sparkade/archetypes';
import {
  GENERATED_GAME_ASSET_FILES,
  RACING2_ART_ROLE,
  RACING2_PICTURE_ROLES,
  RACING2_RACES,
  RACING2_SKY_ROLES,
  type GeneratedGameAssetRole,
  type Racing2ArtManifest,
  type Racing2Picture,
  type Racing2Race,
} from '@sparkade/shared';
import { api, type AssetFileName } from './api';
import { loadPicture } from './load-picture';

type UrlFor = (filename: AssetFileName) => string;

type RaceArt = Racing2Art['races'][Racing2Race];
const addressOf = (urlFor: UrlFor) => (role: GeneratedGameAssetRole) =>
  urlFor(GENERATED_GAME_ASSET_FILES[role]);

async function loadList(urlFor: UrlFor): Promise<Racing2ArtManifest> {
  const response = await fetch(addressOf(urlFor)(RACING2_ART_ROLE));
  if (!response.ok) throw new Error(`the list of its art: HTTP ${response.status}`);
  const about = (await response.json()) as Racing2ArtManifest;
  if (about.version !== 1) throw new Error('its art is of a later version');
  return about;
}

/** What a race looks like; null for one whose sky is still being painted. */
async function loadRace(
  { races }: Racing2ArtManifest,
  which: Racing2Race,
  urlFor: UrlFor,
): Promise<RaceArt | null> {
  const { seed, sky } = races[which];
  if (!sky) return null;
  const { haze, horizon, tall, bodies, light } = sky;
  return {
    seed,
    sky: await loadPicture(addressOf(urlFor)(RACING2_SKY_ROLES[which])),
    haze,
    horizon,
    skyTall: tall,
    wraps: true,
    ...(bodies ? { bodies } : {}),
    ...(light ? { light } : {}),
  };
}

/** `missing`: the races raced under the first one's sky, for want of their own. */
async function loadArt(urlFor: UrlFor): Promise<{ art: Racing2Art; missing: Set<Racing2Race> }> {
  const picture = (what: Racing2Picture) =>
    loadPicture(addressOf(urlFor)(RACING2_PICTURE_ROLES[what]));
  /** One the race can do without: a kiosk that took the game in before it knew
   * of such pictures has the list that names it, but not the file. */
  const extra = (what: Racing2Picture) =>
    picture(what).catch((error: unknown) => {
      console.warn(`this racing game has no ${what} here:`, error);
      return null;
    });
  const about = await loadList(urlFor);
  const race = (which: Racing2Race) => loadRace(about, which, urlFor);
  // Racers on the water have it for a road; in a city the others see it too.
  const afloat = about.ride !== 'hover' && WAYS[about.ride].surface === 'water';
  // A city in the air stands on towers, which have a picture of their own.
  const risen = !!about.city && about.place === 'clouds';
  const [
    road,
    water,
    wheels,
    depths,
    ground,
    rock,
    inner,
    props,
    craft,
    bits,
    pad,
    towers,
    things,
    level1,
    level2,
    level3,
  ] = await Promise.all([
    picture(afloat ? 'water' : 'road'),
    about.place === 'city' && !afloat ? picture('water') : null,
    about.wheels ? picture('wheels') : null,
    about.depths ? picture('depths') : null,
    picture('ground'),
    picture('rock'),
    picture('inner'),
    picture('props'),
    picture('racers'),
    picture('bits'),
    picture('pad'),
    risen ? extra('towers') : null,
    about.things ? extra('things') : null,
    race('level1'),
    race('level2'),
    race('level3'),
  ]);
  if (!level1) throw new Error('its first race is not painted');
  const missing = new Set<Racing2Race>();
  const orFirst = (which: Racing2Race, made: RaceArt | null): RaceArt => {
    if (made) return made;
    missing.add(which);
    return { ...level1, seed: about.races[which].seed };
  };
  const art = {
    ride: about.ride,
    place: about.place,
    races: { level1, level2: orFirst('level2', level2), level3: orFirst('level3', level3) },
    colors: about.colors,
    sheet: about.sheet,
    wide: about.wide,
    road,
    ...(water ? { water } : {}),
    ...(wheels ? { wheels } : {}),
    ...(depths ? { depths } : {}),
    ...(about.beasts ? { beasts: about.beasts } : {}),
    ownWater: true,
    ground,
    rock,
    inner,
    props,
    craft,
    bits,
    pad,
    ...(about.liquid ? { liquid: about.liquid } : {}),
    ...(about.city && (towers || !risen) ? { city: about.city } : {}),
    ...(towers ? { towers } : {}),
    ...(about.things && things ? { things: { ...about.things, picture: things } } : {}),
  };
  return { art, missing };
}

/** A stored racing2 game that may still be in the making (`racing2.openEarly`). */
export interface StoredRacing2 {
  /** Draws the game's own art; when that cannot be loaded, the game is still
   * played, as the racing game it was designed as. */
  archetype: Archetype;
  /** Whether a race (0-based) has its own sky, or never will here. */
  hasRace(level: number): boolean;
  /** Load the skies that were not painted yet, if they are now. A race takes its
   * own from its start on. */
  reload(urlFor: UrlFor): Promise<void>;
}

/** `startAt` opens it at a later race, 0 being the first. */
export async function storedRacing2(
  gameId: string,
  urlFor: UrlFor = (filename) => api.assetUrl(gameId, filename),
  startAt = 0,
): Promise<StoredRacing2> {
  try {
    const { art, missing } = await loadArt(urlFor);
    return {
      archetype: racing2Archetype({ ...art, startAt }),
      hasRace: (level) => !missing.has(RACING2_RACES[level]!),
      reload: async (newUrlFor) => {
        if (!missing.size) return;
        const about = await loadList(newUrlFor);
        await Promise.all(
          [...missing].map(async (which) => {
            const race = await loadRace(about, which, newUrlFor);
            if (!race) return;
            // The game shares this record and reads it when a race begins.
            art.races[which] = race;
            missing.delete(which);
          }),
        );
      },
    };
  } catch (error) {
    console.error(`the painted art of ${gameId} could not be loaded:`, error);
    return {
      archetype: runtimeArchetypes.racing2,
      hasRace: () => true,
      reload: () => Promise.resolve(),
    };
  }
}

/** The same for a game that is only shown as it stands. */
export const storedRacing2Archetype = async (
  ...game: Parameters<typeof storedRacing2>
): Promise<Archetype> => (await storedRacing2(...game)).archetype;
