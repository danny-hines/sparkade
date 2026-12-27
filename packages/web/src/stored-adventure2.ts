// A stored adventure2 game's painted art: the hero, the foes of both worlds,
// the guardian, the objects and the ground of each area in each world, read by
// the file that says what is where in them
// (packages/server/src/pipeline/adventure2-paint.ts writes it).
import {
  adventure2Archetype,
  runtimeArchetypes,
  type Adventure2Art,
  type Archetype,
} from '@sparkade/archetypes';
import {
  ADVENTURE2_ART_ROLE,
  ADVENTURE2_FIGURE_ROLES,
  GENERATED_GAME_ASSET_FILES,
  adventure2GroundRole,
  type Adventure2ArtManifest,
  type Adventure2Figure,
  type Adventure2Prop,
  type GeneratedGameAssetRole,
} from '@sparkade/shared';
import { api, type AssetFileName } from './api';

type UrlFor = (filename: AssetFileName) => string;

async function loadArt(urlFor: UrlFor): Promise<Adventure2Art> {
  const url = (role: GeneratedGameAssetRole) => urlFor(GENERATED_GAME_ASSET_FILES[role]);
  // The game draws plainly whatever is not there, one thing at a time.
  const picture = async (role: GeneratedGameAssetRole): Promise<HTMLImageElement | null> => {
    const image = new Image();
    image.src = url(role);
    try {
      await image.decode();
      return image;
    } catch (error) {
      console.error(`${role} could not be loaded:`, error);
      return null;
    }
  };
  const response = await fetch(url(ADVENTURE2_ART_ROLE));
  if (!response.ok) throw new Error(`the list of its art: HTTP ${response.status}`);
  const about = (await response.json()) as Adventure2ArtManifest;
  if (about.version !== 1) throw new Error('its art is of a later version');
  const names = Object.keys(about.figures) as Adventure2Figure[];
  const [figures, props, grounds] = await Promise.all([
    Promise.all(names.map((name) => picture(ADVENTURE2_FIGURE_ROLES[name]))),
    picture('adventure2Props'),
    Promise.all(
      about.grounds.map(async (painted, area) => {
        const [here, there] = await Promise.all(
          painted.map((is, world) =>
            is ? picture(adventure2GroundRole(area, world as 0 | 1)) : null,
          ),
        );
        return [here ?? null, there ?? null] as const;
      }),
    ),
  ]);
  return {
    glow: about.glow,
    figures: Object.fromEntries(
      names.flatMap((name, n) =>
        figures[n] ? [[name, { ...about.figures[name]!, image: figures[n] }]] : [],
      ),
    ),
    props: props
      ? Object.fromEntries(
          (Object.keys(about.props) as Adventure2Prop[]).map((name) => [
            name,
            { ...about.props[name]!, image: props },
          ]),
        )
      : {},
    grounds,
  };
}

/** The archetype for a stored adventure2 game, drawing its own art. When that
 * cannot be loaded the game is still played, drawn plainly. `startAt` opens it
 * at a later area (the number of areas: at the guardian). */
export async function storedAdventure2Archetype(
  gameId: string,
  urlFor: UrlFor = (filename) => api.assetUrl(gameId, filename),
  startAt = 0,
): Promise<Archetype> {
  try {
    return adventure2Archetype({ ...(await loadArt(urlFor)), startAt });
  } catch (error) {
    console.error(`the painted art of ${gameId} could not be loaded:`, error);
    return runtimeArchetypes.adventure2;
  }
}
