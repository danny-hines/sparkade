// What a player's own words settle about a V2 racer before a model reads them:
// the kind of place, and whether everyone flies or rides on an animal. The model
// that writes the
// world (racing2-world.ts) picks from what is left, so a race through a city
// cannot be held in a sky full of clouds, however well those would suit planes.
//
// Only words that can mean nothing else count: a castle stands on a hill as
// well as it has halls. Whoever names no place leaves them all open.
import type { CreationBrief, Racing2Ride } from '@sparkade/shared';
import { RACING2_RIDES, isRacing2Creatures } from '@sparkade/shared';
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
  /** Whether whoever plays the game has the rides on animals. */
  creatures?: boolean;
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

/** Animals somebody can sit on, by how they get about. One alone asks for
 * nothing: it may drive a kart, or cheer (see `creaturesAsked`). */
const RUNS =
  'horses?|pon(?:y|ies)|stallions?|mares?|unicorns?|zebras?|donkeys?|mules?|camels?|llamas?|alpacas?|giraffes?|deer|reindeer|stags?|moose|elks?|goats?|sheep|cows?|bulls?|bison|buffalos?|pigs?|boars?|elephants?|mammoths?|rhinos?|rhinoceros(?:es)?|hippos?|bears?|wol(?:f|ves)|fox(?:es)?|dogs?|corgis?|cats?|lions?|tigers?|leopards?|cheetahs?|panthers?|rabbits?|bunn(?:y|ies)|hares?|hamsters?|guinea pigs?|mouse|mice|rats?|squirrels?|hedgehogs?|raccoons?|kangaroos?|ostrich(?:es)?|emus?|chickens?|roosters?|ducks?|geese|goose|penguins?|dinosaurs?|dinos?|raptors?|velociraptors?|t[- ]?rex(?:es)?|tyrannosaur(?:us|s)?|triceratops|lizards?|geckos?|crocodiles?|alligators?|frogs?|toads?|tortoises?|snails?|ladybugs?|ladybirds?|ants?|spiders?|scorpions?|crabs?|insects?|grasshoppers?|caterpillars?';
const SWIMS =
  'dolphins?|porpoises?|orcas?|killer whales?|whales?|narwhals?|sharks?|sea ?turtles?|manta rays?|stingrays?|sea ?horses?|seals?|sea lions?|walrus(?:es)?|sea (?:serpents?|monsters?|dragons?|creatures?)|serpents?|eels?|octopus(?:es)?|squids?|krakens?|swordfish|gold ?fish|fish|loch ness monster';
const EITHER = 'turtles?|animals?|beasts?|creatures?|critters?|monsters?';
/** These have wings, which only a plane's shape has. */
const FLIES =
  'dragons?|wyverns?|griffins?|gryphons?|pegasus|phoenix(?:es)?|eagles?|owls?|hawks?|falcons?|birds?|swans?|pterodactyls?|pterosaurs?|butterfl(?:y|ies)|dragonfl(?:y|ies)|bees?|bats?';
/** Cars are sold under these names: only on their backs are they animals. */
const SOLD = 'mustangs?|jaguars?|beetles?|bugs?|rams?';
/** A machine that is driven, whatever sits in it, and a race on foot. */
const OTHERWISE =
  /\b(on foot|foot ?race|runners?|marathon|karts?|go[- ]?karts?|cars?|trucks?|bugg(y|ies)|motor ?(cycl\w+|bikes?)|bikes?|bicycles?|scooters?|jet ?skis?|speed ?boats?|boats?|hover\w*|space ?ships?|rockets?|engines?|wheels?|driv(e|es|er|ers|ing))\b/i;
const kind = (animals: string, sold = '') =>
  new RegExp(
    // Riding one, on the back of one, a race of or on them; in between only what
    // is said of it, not "on a rainbow with bears".
    `\\b(?:(?:rid(?:e|es|er|ers|ing|den)|astride|atop|mounted on|saddled?|on|on top of|backs? of) (?:(?!(?:with|and|or|past|by|against|near|through|over|across|from|to|in|for|at|while|like|between)\\b)[\\w'-]+ ){0,4}?(?:${animals}${sold && `|${sold}`})|(?:${animals})(?:[- ]?back)?[- ](?:rac(?:e|es|ers?|ing)|derb(?:y|ies)|rid(?:e|es|ers?|ing)|jockeys?|rodeos?|stampedes?|gallops?))\\b`,
    'i',
  );
const [RUNNING, SWIMMING, SOME, FLYING] = [
  kind(RUNS, SOLD),
  kind(SWIMS),
  kind(EITHER),
  kind(FLIES),
];
const HORSEMEN =
  /\b(horse ?back|jockeys?|cavalry|steeplechases?|equestrians?|joust(s|ers?|ing)?)\b/i;

/** The rides on animals somebody asked for in so many words, or null: a race on
 * dinosaurs is one, dinosaurs in karts and a hamster on foot are not. */
export function creaturesAsked({ request = '' }: Racing2Ask): readonly Racing2Ride[] | null {
  const words = request.replace(UNWANTED, ' ');
  if (OTHERWISE.test(words)) return null;
  if (FLYING.test(words)) return ['plane', 'mount'];
  const swims = SWIMMING.test(words);
  const runs = RUNNING.test(words) || HORSEMEN.test(words);
  if (runs !== swims) return runs ? ['mount'] : ['swimmer'];
  return runs || SOME.test(words) ? ['mount', 'swimmer'] : null;
}

/** The ride a design means whose player rides `craft`, or whose other words (its
 * title and the like) have a race on animals in them. */
export function animalRide(craft: string | undefined, others: string): Racing2Ride | null {
  if (craft && OTHERWISE.test(craft)) return null;
  const is = (animals: string) => new RegExp(`\\b(?:${animals})\\b`, 'i').test(craft ?? '');
  if (is(SWIMS)) return 'swimmer';
  if (is(`${RUNS}|${SOLD}`)) return 'mount';
  return creaturesAsked({ request: others })?.find(isRacing2Creatures) ?? null;
}

/** The ways of moving left to choose from: whoever asks for planes, or to ride
 * an animal, gets that wherever it can be raced, and where it cannot nobody is
 * offered it. */
export function ridesFor(asked: Racing2Ask): readonly Racing2Ride[] {
  const { request = '', planes = true, creatures = true } = asked;
  if (planes && PLANES.test(request.replace(UNWANTED, ' '))) return ['plane'];
  const animals = creatures ? creaturesAsked(asked) : null;
  if (animals) return planes ? animals : animals.filter((ride) => ride !== 'plane');
  return RACING2_RIDES.filter(
    (ride) => (planes || ride !== 'plane') && (creatures || !isRacing2Creatures(ride)),
  );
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
