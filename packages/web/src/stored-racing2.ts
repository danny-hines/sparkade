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
  RACING2_SKY_ROLES,
  type GeneratedGameAssetRole,
  type Racing2ArtManifest,
  type Racing2Picture,
  type Racing2Race,
} from '@sparkade/shared';
import { api, type AssetFileName } from './api';

type UrlFor = (filename: AssetFileName) => string;

async function loadArt(urlFor: UrlFor): Promise<Racing2Art> {
  const url = (role: GeneratedGameAssetRole) => urlFor(GENERATED_GAME_ASSET_FILES[role]);
  const load = async (role: GeneratedGameAssetRole): Promise<HTMLImageElement> => {
    const image = new Image();
    image.src = url(role);
    await image.decode();
    return image;
  };
  const picture = (what: Racing2Picture) => load(RACING2_PICTURE_ROLES[what]);
  const response = await fetch(url(RACING2_ART_ROLE));
  if (!response.ok) throw new Error(`the list of its art: HTTP ${response.status}`);
  const about = (await response.json()) as Racing2ArtManifest;
  if (about.version !== 1) throw new Error('its art is of a later version');
  const race = async (which: Racing2Race) => {
    const { seed, sky } = about.races[which];
    const { haze, horizon, tall, bodies, light } = sky;
    return {
      seed,
      sky: await load(RACING2_SKY_ROLES[which]),
      haze,
      horizon,
      skyTall: tall,
      wraps: true,
      ...(bodies ? { bodies } : {}),
      ...(light ? { light } : {}),
    };
  };
  // Racers on the water have it for a road; in a city the others see it too.
  const afloat = about.ride !== 'hover' && WAYS[about.ride].surface === 'water';
  const [
    road,
    water,
    wheels,
    ground,
    rock,
    inner,
    props,
    craft,
    bits,
    pad,
    level1,
    level2,
    level3,
  ] = await Promise.all([
    picture(afloat ? 'water' : 'road'),
    about.place === 'city' && !afloat ? picture('water') : null,
    about.wheels ? picture('wheels') : null,
    picture('ground'),
    picture('rock'),
    picture('inner'),
    picture('props'),
    picture('racers'),
    picture('bits'),
    picture('pad'),
    race('level1'),
    race('level2'),
    race('level3'),
  ]);
  return {
    ride: about.ride,
    place: about.place,
    races: { level1, level2, level3 },
    colors: about.colors,
    sheet: about.sheet,
    wide: about.wide,
    road,
    ...(water ? { water } : {}),
    ...(wheels ? { wheels } : {}),
    ownWater: true,
    ground,
    rock,
    inner,
    props,
    craft,
    bits,
    pad,
  };
}

/** The archetype for a stored racing2 game, drawing its own art. When that
 * cannot be loaded the game is still played, as the racing game it was designed
 * as. `startAt` opens it at a later race, 0 being the first. */
export async function storedRacing2Archetype(
  gameId: string,
  urlFor: UrlFor = (filename) => api.assetUrl(gameId, filename),
  startAt = 0,
): Promise<Archetype> {
  try {
    return racing2Archetype({ ...(await loadArt(urlFor)), startAt });
  } catch (error) {
    console.error(`the painted art of ${gameId} could not be loaded:`, error);
    return runtimeArchetypes.racing2;
  }
}
