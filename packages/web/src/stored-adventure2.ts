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
  adventure2GroundRole,
  type Adventure2ArtManifest,
  type Adventure2Figure,
  type Adventure2Prop,
  type GeneratedGameAssetRole,
} from '@sparkade/shared';
import { api } from './api';
import { KeptPictures, loadArtList, samePictures, type UrlFor } from './kept-pictures';

type Load = (role: GeneratedGameAssetRole) => Promise<HTMLImageElement | null>;

/** `coming`: the areas something is still being painted for. */
async function loadArt(
  urlFor: UrlFor,
  picture: Load,
): Promise<{ art: Adventure2Art; coming: ReadonlySet<number> }> {
  const about = await loadArtList<Adventure2ArtManifest>(urlFor, ADVENTURE2_ART_ROLE);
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
    art: {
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
    },
    coming: new Set(about.coming ?? []),
  };
}

/** Takes what `now` has in another picture into the record the game shares, and
 * leaves the rest as it is: by that the game knows what is new. */
function takeOver<Name extends string>(
  had: Partial<Record<Name, { image: unknown }>>,
  now: Partial<Record<Name, { image: unknown }>>,
): void {
  for (const name of Object.keys(now) as Name[])
    if (had[name]?.image !== now[name]!.image) had[name] = now[name]!;
}

/** A stored adventure2 game that may still be in the making
 * (`adventure2.openEarly`). */
export interface StoredAdventure2 {
  /** Draws the game's own art. Whatever of it cannot be loaded is drawn plainly,
   * all of it when the list of it cannot. */
  archetype: Archetype;
  /** Whether an area (0-based) has all that is painted for it, or never will
   * here. */
  hasLevel(level: number): boolean;
  /** Load what was painted since. A game being played wears it from the next
   * room on. */
  reload(urlFor: UrlFor): Promise<void>;
}

/** `startAt` opens it at a later area (the number of areas: at the guardian). */
export async function storedAdventure2(
  gameId: string,
  urlFor: UrlFor = (filename) => api.assetUrl(gameId, filename),
  startAt = 0,
): Promise<StoredAdventure2> {
  const pictures = new KeptPictures();
  try {
    // The game draws plainly whatever is not there, one thing at a time.
    const loaded = await loadArt(urlFor, async (role) => {
      try {
        return await pictures.load(urlFor, role);
      } catch (error) {
        console.error(`${role} could not be loaded:`, error);
        return null;
      }
    });
    let { coming } = loaded;
    const grounds = [...loaded.art.grounds];
    // The game shares these records and looks into them from room to room.
    const art = { ...loaded.art, grounds, startAt };
    return {
      archetype: adventure2Archetype(art),
      hasLevel: (level) => !coming.has(level),
      reload: async (newUrlFor) => {
        // What does not arrive now is asked for again the next time.
        const next = await loadArt(newUrlFor, (role) => pictures.load(newUrlFor, role));
        takeOver(art.figures, next.art.figures);
        takeOver(art.props, next.art.props);
        next.art.grounds.forEach((sides, area) => {
          if (!samePictures(grounds[area] ?? [], sides)) grounds[area] = sides;
        });
        ({ coming } = next);
      },
    };
  } catch (error) {
    console.error(`the painted art of ${gameId} could not be loaded:`, error);
    return {
      archetype: runtimeArchetypes.adventure2,
      hasLevel: () => true,
      reload: () => Promise.resolve(),
    };
  }
}

/** The same for a game that is only shown as it stands. */
export const storedAdventure2Archetype = async (
  ...game: Parameters<typeof storedAdventure2>
): Promise<Archetype> => (await storedAdventure2(...game)).archetype;
