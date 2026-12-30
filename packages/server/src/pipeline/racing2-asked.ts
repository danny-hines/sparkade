// What a player's own words settle about a V2 racer before a model reads them:
// the kind of place, and whether everyone flies. The model that writes the
// world (racing2-world.ts) picks from what is left, so a race through a city
// cannot be held in a sky full of clouds, however well those would suit planes.
//
// Only words that can mean nothing else count: a castle stands on a hill as
// well as it has halls. Whoever names no place leaves them all open.
import type { CreationBrief, Racing2Ride } from '@sparkade/shared';
import { RACING2_RIDES } from '@sparkade/shared';
import { SCENERIES, type Scenery } from '../assets/racing2-places';

/** What a game is asked to be, beside its design. */
export interface Racing2Ask {
  /** The player's own words; left out, or empty, the design decides alone. */
  request?: string;
  /** Whether whoever plays the game knows how to fly a plane. Kiosks before
   * planes were added do not. */
  planes?: boolean;
  /** Its city, its liquid and a large sheet of objects are its own as well
   * (racing2-tailored.ts), for whoever can show them. */
  tailored?: boolean;
}

/** The first of each is the likeliest. */
const NAMED: readonly (readonly [RegExp, readonly Scenery[]])[] = [
  [
    /\b(city|cities|cityscapes?|metropolis|megacity|downtown|skyscrapers?|skylines?|streets?|high[- ]rises?|new york|manhattan|tokyo|hong kong|las vegas|los angeles|san francisco|london|paris|dubai)\b/i,
    ['city', 'skycity'],
  ],
  [/\b(villages?|towns?|suburbs?|neighbou?rhoods?)\b/i, ['city', 'land']],
  [
    /\b(clouds?|cloud ?lands?|heavens?|rainbow road|floating islands?|sky (islands?|kingdoms?|worlds?)|(in|across|through) the (sky|skies|air))\b/i,
    ['clouds', 'skycity'],
  ],
  [
    /\b(outer space|deep space|in space|through space|space rac(e|es|ing)|asteroids?|galax(y|ies)|nebulas?|milky way|solar system|rings of saturn)\b/i,
    ['space'],
  ],
  [/\bplanets?\b/i, ['space', 'land']],
  [/\bspace stations?\b/i, ['ship', 'space']],
  [
    /\b((inside|aboard|on ?board|through|in) (of )?(an?|the|my|our) ([\w-]+ )?(space ?ships?|star ?ships?|submarines?)|factory|factories|haunted (house|mansion)|sewers?|mine ?shafts?)\b/i,
    ['ship'],
  ],
  [/\b(under ?water|under the (sea|ocean)|sea ?beds?|ocean floor|deep sea)\b/i, ['land', 'space']],
  [
    /\b(deserts?|jungles?|(rain)?forests?|woods|mountains?|volcano(es)?|canyons?|beach(es)?|countryside|farms?|farmland|meadows?|savannah?s?|swamps?|glaciers?|arctic|antarctica|north pole|tundra|dunes?)\b/i,
    ['land'],
  ],
];
/** What is said not to be wanted, up to the end of its phrase. */
const UNWANTED = /\b(no|not|never|without|instead of|rather than|except)\b[^.,;!?\n]*/gi;
/** A city with any of these is one in the air. */
const ALOFT = /\b(clouds?|sky|skies|air|floating|hovering|above|heavens?)\b/i;

/** The kinds of place a player's words leave to choose from, likeliest first,
 * or null when they name none. Of several named ones all are kept: a race from
 * the city to the desert can be held in either. */
export function askedPlaces({ request = '' }: Racing2Ask): readonly Scenery[] | null {
  const words = request.replace(UNWANTED, ' ');
  const kinds = NAMED.filter(([said]) => said.test(words)).map(([, places]) => places);
  if (!kinds.length) return null;
  const all = [...new Set(kinds.flat())];
  if (!all.includes('city')) return all;
  // Its towers in the sky are what a city in the clouds is; plain clouds, or a
  // street on the ground, would be only half of it.
  return ALOFT.test(words)
    ? ['skycity', ...all.filter((place) => !['city', 'skycity', 'clouds'].includes(place))]
    : all.filter((place) => place !== 'clouds');
}
export const placesFor = (asked: Racing2Ask): readonly Scenery[] => askedPlaces(asked) ?? SCENERIES;

const PLANES =
  /\b((air|aero|sea|bi|jet|war|rocket|paper|stunt|fighter)[- ]?planes?|planes?|aircraft|fighter jets?|jets|jet (fighters?|rac(e|es|ers?|ing))|gliders?|airliners?|jumbo jets?|crop ?dusters?)\b/i;

/** The ways of moving left to choose from: whoever asks for planes gets them
 * wherever they can be flown, and where they cannot nobody is offered them. */
export function ridesFor({ request = '', planes = true }: Racing2Ask): readonly Racing2Ride[] {
  if (!planes) return RACING2_RIDES.filter((ride) => ride !== 'plane');
  return PLANES.test(request.replace(UNWANTED, ' ')) ? ['plane'] : RACING2_RIDES;
}

/** The player's words as a job holds them, without the name they gave: a hero
 * called Misty Meadows asks for no meadow. */
export function racing2Request(job: {
  promptText: string;
  creationBrief?: CreationBrief | undefined;
}): string {
  const { details, heroName } = job.creationBrief ?? {};
  const words = `${job.promptText}\n${details ?? ''}`;
  const name = heroName?.trim();
  return (name ? words.replaceAll(name, ' ') : words).trim();
}
