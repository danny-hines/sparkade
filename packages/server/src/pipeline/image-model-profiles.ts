// What has been tuned for each image model: one profile a model.
//
// Choosing a model in a platformer2 setting (`heroImageModel`,
// `terrainImageModel`, `artImageModel`), or the painter of another V2 type
// (`art`, for what is made the older way), brings its profile with it, so the
// model is asked the way that worked for it and its answers are judged by
// limits that fit how it paints. A separate setting, where there is one,
// overrides a profile's value (`platformer2.heroStyle` over `hero.style`). A
// model with no profile of its own gets DEFAULT_IMAGE_MODEL_PROFILE, which is
// how every model was treated before profiles.
//
// To tune a model: change or add its entry here, with what was measured and
// when, and nothing else needs to know the model by name.
import type { HeroStyle } from '../assets/character-pipelines/prompts';

export interface ImageModelProfile {
  /** Drawing the hero (`platformer2.heroImageModel`). */
  hero: {
    /** The style its hero prompts ask for, unless `platformer2.heroStyle`
     * is set. */
    style: HeroStyle;
    /** Send the model sheet and the photo with every pose board. Only a
     * provider that takes further pictures is sent them. */
    references: boolean;
  };
  /** Painting a level's ground (`platformer2.terrainImageModel`). */
  terrain: {
    /** How far above the line the hero walks on its surface may stand, as
     * the median over a level's tops in sixty-fourths of a tile. Paint there
     * hides nothing and blocks nothing (the hero stands in the grass); ground
     * that sits BELOW the line has one limit for every model, because the
     * hero then floats. */
    topsHigh64ths: number;
    /** How many paintings of a level are asked for at once, the one that
     * held closest to the blocks being kept. More than one only for a model
     * cheap and fast enough that a spare painting costs less than a retry. */
    candidates: number;
    /** The same for a level with hazards in it. A hazard is a few dozen
     * pixels of a long picture and is the part a painter most often gets
     * wrong (too wide, or carried on over the ground), so more paintings are
     * needed for one to hold. */
    hazardCandidates: number;
    /** The same for the boss arena, which is short and has no hazards. */
    arenaCandidates: number;
  };
  /** A painted game's cover, story cards, backdrops, enemies, boss and items
   * (`platformer2.artImageModel`). */
  art: {
    /** Say outright what a model that takes its words literally gets wrong
     * otherwise: how large the hero is on the cover, that a story card keeps
     * the cover's animals and props, and that a backdrop is light behind the
     * characters. */
    spelledOut: boolean;
    /** Paint several things on one picture, which is then cut apart: the four
     * story cards, the four enemies, three stances of the boss, and all that
     * is picked up, fired or touched. For a model that keeps to the places it
     * is given and is paid by the picture. Painted sprites only. */
    sheets: boolean;
    /** The size to ask for in place of the one the game asks for, for a model
     * that paints exactly the size it is given. */
    sizes: Readonly<Record<string, string>>;
  };
}

export const DEFAULT_IMAGE_MODEL_PROFILE: ImageModelProfile = {
  hero: { style: 'pixel', references: true },
  terrain: { topsHigh64ths: 16, candidates: 1, hazardCandidates: 1, arenaCandidates: 1 },
  art: { spelledOut: false, sheets: false, sizes: {} },
};

type Tuned = {
  hero?: Partial<ImageModelProfile['hero']>;
  terrain?: Partial<ImageModelProfile['terrain']>;
  art?: Partial<ImageModelProfile['art']>;
};

/** `<provider>:<model id>` to what differs from the default. */
const IMAGE_MODEL_PROFILES: Record<string, Tuned> = {
  // Nano Banana 3 (the default hero and ground model): pixel-art heroes held
  // outfit and face on every first try (live game, 2026-12-12); its ground
  // stayed within 4 to 9 sixty-fourths of the tops in every trial. Google's
  // API takes one picture an edit, so no reference pictures are sent.
  'google:gemini-nano-banana-3': {},
  // Muse Image 2.0 (trials of 2026-12-16):
  //  - hero: with the pixel-art wording it drew large blocky figures, and
  //    without the sheet and photo attached its faces came out generic; with
  //    the painted wording and both pictures it drew clean, recognisable
  //    heroes at 6.5 cents each.
  //  - ground: it paints grass taller than the tops (medians of 25, 26 and 29
  //    over three levels), which looks like standing in grass once the cut
  //    keeps the grass's own outline. A solid band of grass stood at 51 to 64
  //    and is still refused.
  //  - ground, how often it holds: about 1 painting in 6 still draws the
  //    ground's top face above the line or fills the air (30 of 36 held on
  //    space, desert and ice levels, 23 of 24 on greenhouse levels, with the
  //    v4 prompt; 9 of 9 on the plain levels of two real games, 2026-12-29).
  //    Two are asked for at once and the closest kept: about 1 level in 40
  //    needs the second round, which asks for five.
  //  - ground with hazards (trials of 2026-12-16 and 17, prompt v5): only 2
  //    or 3 paintings in 6 hold, the rest widen the hazard's pit or paint the
  //    hazard on over the ground beside it. Six tries would leave about 1
  //    level in 15 on its tiles, so five are asked for at once (ten tries:
  //    under 1 in 100). Two real games held 5 of 15 on theirs (2026-12-29):
  //    fewer at once would leave more levels waiting for a second round.
  //  - the boss arena held in 14 of 22 paintings (7 of 12 on 2026-12-17, 7 of
  //    10 in two real games: 2 of 5 in the one and 5 of 5 in the other), so
  //    three are asked for, and five more when none of them held.
  //  - the rest of a painted platformer (trial of 2026-12-28: the 23 pictures
  //    `muse-image-1.0` had painted for one game, asked for again): as good
  //    or better in every group, 8 s a picture against 29. With the words
  //    written for 1.0 the cover's hero came out small, the boss card drew a
  //    lion out of the villain's line about animals (3 of 3), and the
  //    backdrops went dark, so a dark-clothed hero was lost in front of them
  //    (brightness 80 where characters stand; 135 once told to be light).
  //    `spelledOut` is the wording that fixed all three.
  //  - `sheets` (trial of 2026-12-29, 13 pictures for two real games): every
  //    sprite and card could be cut at the first try, as good as those painted
  //    alone, for 5 pictures in place of 17. One sheet came back on a dull
  //    green (`onPureGreen`).
  //  - sizes: 1.0 reads a size as a shape and answers with about 2.4 million
  //    pixels. These are the sizes it answered with, which the cutting and
  //    its checks were made on.
  'meta:muse-image-2.0': {
    hero: { style: 'painted', references: true },
    terrain: { topsHigh64ths: 40, candidates: 2, hazardCandidates: 5, arenaCandidates: 3 },
    art: {
      spelledOut: true,
      sheets: true,
      sizes: {
        '1024x1024': '1600x1600',
        '1536x1024': '1920x1280',
        '1792x1024': '2016x1152',
        '1792x768': '2352x1008',
      },
    },
  },
};

/** The profile of an image model named `<provider>:<model id>`; the default
 * for a model with none, for the server's own image model and for null. */
export function imageModelProfile(model: string | null | undefined): ImageModelProfile {
  const tuned = (model && IMAGE_MODEL_PROFILES[model]) || {};
  return {
    hero: { ...DEFAULT_IMAGE_MODEL_PROFILE.hero, ...tuned.hero },
    terrain: { ...DEFAULT_IMAGE_MODEL_PROFILE.terrain, ...tuned.terrain },
    art: { ...DEFAULT_IMAGE_MODEL_PROFILE.art, ...tuned.art },
  };
}

/** The models that have a profile of their own. */
export const PROFILED_IMAGE_MODELS: readonly string[] = Object.keys(IMAGE_MODEL_PROFILES);
