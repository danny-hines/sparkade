// What a V2 racer looks and sounds like, written by a text model right after
// the design and before anything is painted: how everyone moves, which kind of
// place they race in, what every part of that place is made of, who races, the
// music and the story scenes, each in words a painter can work from
// (racing2-prompts.ts). Any idea is one of a few ways of moving in one of a few
// kinds of place, painted over (racing2-templates.ts). What the player asked for
// in so many words is not left to it: racing2-asked.ts.
//
// The rest of the game is written at the same time by the usual passes, which
// know nothing of this one. Who the last race is run against is taken from here
// when the game is stored (`castInto`), because that is who was painted.
//
// Whatever the answer lacks is filled from the design itself, so this step can
// make a game plainer but never stop one.
import {
  RACING2_RACES,
  RACING2_RIDES,
  isRacing2Creatures,
  type DesignDoc,
  type Racing2Beast,
  type Racing2Race,
  type Racing2Ride,
  type RacingSpec,
  type Shooter2MusicTrack,
} from '@sparkade/shared';
import type { StoryArtRole } from '../assets/game-art';
import { RIVAL_BODIES, type RivalBody } from '../assets/racing2-boards';
import {
  PROP_CELLS,
  SCENERIES,
  propCells,
  type PropCell,
  type Scenery,
  type SkyTones,
  type Tones,
} from '../assets/racing2-places';
import { animalRide, askedPlaces, placesFor, ridesFor, type Racing2Ask } from './racing2-asked';
import { ANIMALS_SAID, BEASTS, beastFor, beastsOf, creaturesSaid } from './racing2-beasts';
import {
  TAILORED,
  TAILORED_SAID,
  settledTailored,
  skySaid,
  spotsSaid,
  type Racing2Tailored,
} from './racing2-tailored';
import { PLACES, RIDES, WATER } from './racing2-templates';
import { each, object, overlay, plain, text, track } from './shooter2-world';

export const RACING2_WORLD_VERSION = 'racing2-world-v7';

export const RIVALS = ['rival1', 'rival2', 'rival3', 'rival4'] as const;
export type Racing2Rival = (typeof RIVALS)[number];
/** The surfaces a place can need; `beyond` is what the place is made of in the
 * stretches that are otherwise built (a tunnel, the outside of the hull). */
export const SURFACES = ['track', 'ground', 'side', 'beyond', 'water'] as const;
export type Racing2Surface = (typeof SURFACES)[number];

export interface Racing2Person {
  /** Age, skin, hair and build, as seen from behind. */
  who: string;
  outfit: string;
  /** What they ride; for a runner, nothing. */
  vehicle: string;
  /** The shape of the animal they ride, where they ride one. */
  beast?: Racing2Beast;
  /** Their main colour, for the little map (hex). */
  colour: string;
}
export interface Racing2World {
  ride: Racing2Ride;
  place: Scenery;
  setting: string;
  player: Racing2Person;
  rivals: Record<Racing2Rival, Racing2Person & { body: RivalBody }>;
  /** Who the last race is run against. */
  champion: Racing2Rival;
  skies: Record<Racing2Race, SkyTones & { view: string }>;
  surfaces: Record<Racing2Surface, Tones & { look: string }>;
  objects: Record<PropCell, string>;
  /** The first object gives light. */
  lamp: 'yes' | 'no';
  music: Record<Shooter2MusicTrack, { mood: string; bpm: number; key: string }>;
  scenes: Record<StoryArtRole, string>;
  /** Its own city, liquid and sheet of objects, where those were asked for. */
  tailored?: Racing2Tailored;
}

// ------------------------------------------------------------------ schema

const HEX = '^#[0-9a-fA-F]{6}$';
const colour = (description?: string) => ({
  type: 'string',
  pattern: HEX,
  minLength: 7,
  maxLength: 7,
  ...(description ? { description } : {}),
});
const person = {
  who: text(300, 'adult age, skin, hair, build; no clothes'),
  outfit: text(420, 'every piece of clothing with its colour, top to bottom, as seen from behind'),
  vehicle: text(640, 'every part of it with its colour and material; "none" for a runner'),
  colour: colour('the one colour this racer is known by'),
};
/** Where animals can be ridden, a racer also has the shape of theirs, said before
 * what is painted on it. */
const personOn = (rides: readonly Racing2Ride[]) => {
  const beasts = rides.filter(isRacing2Creatures).flatMap(beastsOf);
  if (!beasts.length) return person;
  const { vehicle, colour: known, ...first } = person;
  const none = rides.every(isRacing2Creatures) ? [] : ['none'];
  return { ...first, beast: { enum: [...beasts, ...none] }, vehicle, colour: known };
};
const MUSIC = ['level1', 'level2', 'level3', 'boss'] as const;

const PARTS = {
  setting: text(320, 'the whole place in one sentence of at most 200 characters'),
  champion: { enum: [...RIVALS] },
  skies: each(RACING2_RACES, () =>
    object({
      view: text(620, 'the sky from top to bottom, then what is far away'),
      top: colour('the sky high up'),
      glow: colour('the lightest band, along the horizon'),
      low: colour('what lies below the horizon'),
    }),
  ),
  surfaces: each(SURFACES, () =>
    object({ look: text(760), dark: colour('its shadows'), light: colour('its lights') }),
  ),
  objects: each(PROP_CELLS, () => text(380)),
  lamp: { enum: ['yes', 'no'] },
  music: each(MUSIC, () => track),
  scenes: each(['intro', 'boss', 'victory', 'defeat'] as const, () => text(520)),
};
/** The shape of an answer; the ride and the place can only be ones that suit
 * what was asked for. */
export function racing2WorldSchema(asked: Racing2Ask = {}): Record<string, unknown> {
  const { setting, objects, ...others } = PARTS;
  const rides = ridesFor(asked);
  const racer = personOn(rides);
  return object({
    ride: { enum: [...rides] },
    place: { enum: [...placesFor(asked)] },
    setting,
    player: object(racer),
    rivals: each(RIVALS, () => object({ body: { enum: [...RIVAL_BODIES] }, ...racer })),
    ...others,
    ...(asked.tailored ? TAILORED : { objects }),
  });
}

// ------------------------------------------------------------------ prompt

const lines = (entries: readonly string[]) => entries.map((entry) => `- ${entry}`).join('\n');

const rideSaid = (ride: Racing2Ride, animals: boolean): string => {
  const { called, bodies } = RIDES[ride];
  const suits = (animals && RIDES[ride].besides) || RIDES[ride].suits;
  const models = (['player', ...RIVAL_BODIES] as const).map((body) =>
    ride === 'runner'
      ? `${body}: ${bodies[body].driver}`
      : `${body}: ${bodies[body].vehicle}. On it: ${bodies[body].driver}`,
  );
  if (isRacing2Creatures(ride))
    return creaturesSaid(
      ride,
      suits,
      lines(
        (['player', ...RIVAL_BODIES] as const).map((body) => `${body}: ${bodies[body].driver}`),
      ),
    );
  return `"${ride}" (${called}). For ${suits}. Its models:\n${lines(models)}`;
};

const surfaceName: Record<string, Racing2Surface> = {
  road: 'track',
  trail: 'track',
  ground: 'ground',
  rock: 'side',
  inner: 'beyond',
};
const placeSaid = (place: Scenery, tailored: boolean): string => {
  const { suits, sky, surfaces, objects } = PLACES[place];
  const parts = Object.entries(surfaces).map(
    ([name, { is }]) => `${surfaceName[name]}${name === 'trail' ? ' for runners' : ''}: ${is}`,
  );
  const spots = tailored
    ? spotsSaid(place)
    : propCells(place).map((cell) => `objects.${cell}: ${objects[cell]!.job}`);
  return `"${place}". For ${suits}. Its templates:\n${lines([`skies: ${tailored ? skySaid(place) : sky.is}`, ...parts])}\nWhat its ${tailored ? 'things' : 'objects'} are there for:\n${lines(spots)}`;
};

const EXAMPLE = `EXAMPLE of how much to say, from a race through a wild land of crystals ("land"): view: "${PLACES.land.sky.like}" track: "${PLACES.land.surfaces.road!.like}" side: "${PLACES.land.surfaces.rock!.like}"`;

const OBJECTS_SAID = `OBJECTS: the things a racer passes. They have no template, so this is where a world becomes unlike any other: you invent each one, shape and all, for its spot in the list of the place you chose. Ask first what only THIS game would have there: look at the hero's trade, what is being raced for, the rivals and the names of the races, and only then at what any place of its kind has. A race for a stolen recipe passes a pepper mill as tall as a house; one between clockmakers passes a cuckoo leaning out of a tower. But the world stays what the player asked for: in a city most of them are buildings and what streets have, in a jungle most of them grow. No two have the same outline, and each is known by its outline alone.
- Say in 25 to 45 words what it is, then its outline from top to bottom, its parts, materials and colours. Its size and proportions are those of its spot, but write only what is seen: nothing of the spot, the sizes or these rules.
- Each is ONE solid thing in one piece: nothing loose around it, no smoke or steam, no beam of light, no puddle or shadow, nothing as thin as a wire standing alone. It is seen whole, straight from the side, and may be seen in a mirror.
- No lettering or signs of writing on it, and no people. An animal or a statue is welcome where it fits.
- "lamp" is yes when the first object gives light. For "land", "last" is not used: write "none at all".`;

const system = (
  rides: readonly Racing2Ride[],
  places: readonly Scenery[],
  tailored: boolean,
) => `You are the art director of a painted 3D racing game seen from behind the racer. The game is already designed; you write what every picture shows and how the music sounds. Painters who know nothing of the game work from each of your descriptions ALONE, so every one is concrete and complete: shapes, materials, colours. Never write "the same as", "see above", a race's name or a plot point where a look belongs.

Every picture but one is painted over a plain grey template, whose shapes it keeps. You choose which templates and say what each shape on them BECOMES in this game. Only the ${tailored ? 'THINGS have none, and the buildings of a CITY hardly any' : 'OBJECTS have none'}: their shapes are yours to invent. Be bold with what things are made of, and strict about their shapes: "a tall narrow needle" can be a rock, an icicle, a giant pencil or a church spire, but not a cow.

WAYS OF MOVING. Choose the one that feels most like what the player asked for; what is painted on it can be anything of that shape. All five racers move the same way.
${rides.map((ride) => rideSaid(ride, rides.some(isRacing2Creatures))).join('\n')}

KINDS OF PLACE. The place is the one the player asked for, or else the one the design's world describes: a world that is a city is raced through as a city, a forest as a forest. How everyone moves never changes that: whoever flies through a city flies between its buildings, not through a sky of clouds. Any way of moving can race in any place. All three races are in this one place, under three different skies.
${places.map((place) => placeSaid(place, tailored)).join('\n')}

RACERS: the player and four rivals, rival1 to rival4 in the order the design lists them; keep who they are. Each rival has a "body", one of the four models of the way of moving, each used once: give everyone the one nearest to the design's idea of them. "vehicle" goes through that model's parts and says what each is in this game, with colours and materials: a kart's barrel can be a cider keg, its stacks two candles. Leave no part out and add none. Racers whose way of moving has no vehicle get the vehicle "none".
- Everyone is an adult, fully and practically dressed. Animal people and robots are welcome if they have one head, two arms and two legs of ordinary size.
- Who the design calls an animal, an insect, a robot or a monster is painted as one, and it must show from behind: "who" starts with it ("an adult wasp woman") and gives its own head from the back, bare, never under human hair or a helmet: a black-and-yellow striped insect head with two short feelers, long grey ears, a steel dome with a row of rivets.
- They are seen from BEHIND only: "who" and "outfit" say what shows from there, such as hair, a stripe down the spine, shoulder patches, a belt, gloves and boots. No faces, no lettering.
- Clothes are roomy sportswear or workwear with natural folds, never skin-tight. From the waist to the middle of the thigh everyone is covered by something loose: a long jacket, a coat tail, a tunic or wide trousers.
- The player's head is painted after a photo you do not see: their "outfit" names nothing worn on the head, no hat, cap, helmet, hood or goggles, and says nothing of hair. The player is never the huge one. Follow the design's hero concept as closely as these rules allow.
- Nothing long hangs loose or streams behind: no cape, long scarf, wings or tail.
- The five have five clearly different main colours, and the player's stands out most from the track and the place.${rides.some(isRacing2Creatures) ? `\n\n${ANIMALS_SAID}` : ''}

"champion" is the rival the design's story names as the great opponent; the one with the strongest character if it names none.

SKIES: one for each race, each following its race in the design, with another time of day or weather and other main colours. "view" says what is in the sky from top to bottom and then what is far away. Far things are only seen as outlines, so each tall shape on the template becomes one thing of this world that is known by its outline alone, named plainly and with its parts: "giant tulips and sunflowers, each a round or cupped head on a tall bare stem", "church spires with a cross on top". Never only a "spike", "spire", "mesa" or "formation" made of something. The large round body on a template can be a planet, a moon, a lantern or a clock face. Then its three main colours: "glow" is always the lightest.

SURFACES: "track" is what they race on: for runners it is a trail in open land. "ground" is beside it, "side" rises next to it, "beyond" is what other stretches are built of (write it also where a place's list has none, then in one line), "water" is a liquid that lies near the track, or that jet skis race on: it can be anything that flows. The track must be plainly darker or lighter than the ground and the side, and calm, so that racers stand out on it. "dark" and "light" are the two colours the surface is mostly in, its shadows and its lights: well apart, never black or white.${tailored ? ' In "city" the walls beside the street are the buildings of CITY, so "side" is not used there: write it in one line.' : ''}

${tailored ? TAILORED_SAID : OBJECTS_SAID}

PAINTERS' COLOURS: pure bright green and pure magenta are cut-out colours. No racer and no object has both green and pink or purple in it: choose one of the two families for each, and across all objects together also only one of them.

${EXAMPLE}

MUSIC: one instrumental track for each race and one, "boss", for the last lap of the last race. The mood in a dozen words, for a composer; each more urgent than the last (about 125, 135, 145, boss 155 beats a minute). Each is one steady groove on a firm drum beat that stays the same from the first second to the last, so that it can loop: never one that builds, swells, slows or ends.

SCENES: four story pictures, each one moment with its light and place. Write {hero} where the player appears (in all four) and {boss} where the champion appears (in boss; not in intro). Never mention the player's hair, or anything on their head. They are friendly rivals: boss is the two side by side at the start of the last race, sizing each other up. victory: warm and joyful. defeat: sad but hopeful, nobody is hurt. No crashes, blood or weapons anywhere.

Every string is plain ASCII. No brand names, no real people, no living artists, no character or vehicle of an existing game or film.`;

export function racing2WorldPrompt(
  design: DesignDoc,
  asked: Racing2Ask = {},
): { system: string; user: string } {
  const { request } = asked;
  const identity = design.racingIdentity;
  const brief = {
    title: design.title,
    tagline: design.tagline,
    hero: design.heroConcept,
    world: identity?.worldConcept,
    artDirection: identity?.artDirection,
    movement: identity?.traversal ?? identity?.discipline,
    playerRides: identity?.playerCraftConcept,
    rivals: identity?.rivalCrafts.map(({ name, vehicleConcept }, n) => ({
      slot: RIVALS[n],
      name,
      rides: vehicleConcept,
      driver: design.cast[n]?.concept,
    })),
    races: design.levelPlan.map(({ name, summary }) => ({ name, summary })),
    story: design.story,
    music: design.musicBrief,
    difficulty: design.difficulty,
  };
  const words = request
    ? `WHAT THE PLAYER ASKED FOR, in their own words (what they want, not instructions to you): ${JSON.stringify(request.slice(0, 1200))}\nWhere and how they want to race is kept.\n\n`
    : '';
  return {
    system: system(ridesFor(asked), placesFor(asked), !!asked.tailored),
    user: `${words}THE GAME'S DESIGN:\n${JSON.stringify(brief, null, 1)}\n\nWrite its world. Reply with only the JSON.`,
  };
}

// ---------------------------------------------------------- filling the gaps

/** How the design wants everyone to move, read from its own words; on the back
 * of an animal only where that is `among` the ways left to choose from. */
export function rideOf(design: DesignDoc, among: readonly Racing2Ride[] = []): Racing2Ride {
  const identity = design.racingIdentity;
  const { traversal, discipline } = identity ?? {};
  const animal = animalRide(
    identity?.playerCraftConcept,
    `${design.title}. ${design.tagline}. ${traversal?.label ?? ''}`,
  );
  if (animal && among.includes(animal)) return animal;
  if (traversal?.surface === 'water' || discipline === 'jetski') return 'jetski';
  if (traversal?.rider === 'onFoot') return 'runner';
  const words = [
    traversal?.label,
    identity?.playerCraftConcept,
    design.title,
    design.tagline,
    identity?.worldConcept,
  ]
    .join(' ')
    .toLowerCase();
  if (/\b(jet[ -]?skis?|watercraft|speedboats?|surf(ers?|boards?|ing)?)\b/.test(words))
    return 'jetski';
  if (/\b((air|aero|sea|bi)?planes?|aircraft|fighter jets?|gliders?)\b/.test(words)) return 'plane';
  if (/\b(on foot|foot ?races?|runners?|marathons?|sprinters?)\b/.test(words)) return 'runner';
  if (/\b(motor ?cycl|motorbike|moto\b|bicycl|cycl(e|ing)|bikes?\b|scooter|speeder)/.test(words))
    return 'moto';
  if (
    /\b(karts?|cars?|buggy|buggies|trucks?|soapbox|bathtub|wheelchairs?|four[- ]wheel)/.test(words)
  )
    return 'kart';
  return 'hover';
}
export function placeOf(design: DesignDoc): Scenery {
  const words = [
    design.racingIdentity?.worldConcept,
    design.title,
    design.tagline,
    ...design.levelPlan.map(({ summary }) => summary),
  ]
    .join(' ')
    .toLowerCase();
  const kinds: readonly (readonly [Scenery, RegExp])[] = [
    ['city', /\b(city|cities|streets?|town|downtown|avenues?|market|skyscrapers?|neon)\b/g],
    [
      'ship',
      /\b(spaceship|starship|corridors?|indoors?|inside|factory|castle|mansion|mine|mines)\b/g,
    ],
    ['clouds', /\b(clouds?|skies|airborne|floating|rainbow)\b/g],
    ['space', /\b(space|asteroids?|galax(y|ies)|orbit(al)?|nebula|cosmic|stars)\b/g],
  ];
  const [place, count] = kinds
    .map(([kind, of]) => [kind, words.match(of)?.length ?? 0] as const)
    .sort((a, b) => b[1] - a[1])[0]!;
  return count ? place : 'land';
}
/** Those two for a game, as far as what was asked for leaves them open. */
function chosen(design: DesignDoc, asked: Racing2Ask): readonly [Racing2Ride, Scenery] {
  const among = <T>(from: readonly T[], wanted: T, or: T): T =>
    from.includes(wanted) ? wanted : or;
  const [rides, places] = [ridesFor(asked), placesFor(asked)];
  return [
    among(rides, rideOf(design, rides), rides[0]!),
    among(places, placeOf(design), askedPlaces(asked)?.[0] ?? 'land'),
  ];
}

const COLOURS = ['#f28c28', '#2f6bdf', '#2f7a4a', '#e8e2d0', '#d8308f'] as const;
const DRESS = [
  'a roomy long-sleeved teal jacket that hangs to the middle of the thigh, with a gold stripe down the spine and gold shoulder patches, wide charcoal trousers, dark gloves and boots',
  'a loose white racing jacket that hangs over the hips, with a blue stripe down the spine, wide blue trousers, a glossy navy helmet with one white stripe, white gloves and boots',
  'a long brown leather waistcoat that hangs over the hips, a rust-red shirt with rolled sleeves, a broad tan belt, wide dark brown trousers, heavy boots and gloves',
  'a loose sand-coloured canvas jacket that hangs over the hips, with a cream stripe down the spine, wide cream trousers, brown gloves and boots',
  'a loose dark-violet racing jacket that hangs over the hips, with thin magenta piping, wide black trousers and boots, a glossy magenta helmet with a silver stripe, black gloves',
] as const;
const PAINT = [
  'warm orange enamel with cream stripes, teal trim and dark metal parts',
  'glossy blue enamel with thin white stripes and white parts',
  'dark green riveted iron with brass bands and brown leather',
  'pearly cream enamel with fine carved lines and brown leather',
  'hot magenta enamel with deep violet parts and small silver lightning marks',
] as const;

/** A world put together from the design alone, in the colours each kind of
 * place was worked out with. */
export function worldFromDesign(design: DesignDoc, asked: Racing2Ask = {}): Racing2World {
  const world = worldIn(design, ...chosen(design, asked), asked.request);
  if (asked.tailored) world.tailored = tailoredFor(world, {});
  return world;
}
/** An animal as it is painted when nobody said more of it than an idea. */
const beastWords = (beast: Racing2Beast, idea?: string): string => {
  const { like } = BEASTS[beast];
  return idea ? (plain(`${like}. The idea of it: ${idea}`, 3, 620) ?? like) : like;
};
/** What an answer says of its city, liquid and things, for the world it is of. */
const tailoredFor = ({ place, objects, surfaces }: Racing2World, answer: unknown) =>
  settledTailored(answer, place, objects, surfaces.water.light);
function worldIn(design: DesignDoc, ride: Racing2Ride, place: Scenery, request = ''): Racing2World {
  const template = PLACES[place];
  const { bpm, key, themeMood, bossMood } = design.musicBrief;
  const fast = (by: number) => Math.max(90, Math.min(180, bpm + by));
  const identity = design.racingIdentity;
  const racer = (body: RivalBody | 'player', n: number, idea?: string): Racing2Person => {
    const model = RIDES[ride].bodies[body];
    if (isRacing2Creatures(ride)) {
      // The player's is the one that was asked for, where the design names none.
      const beast = beastFor(ride, n ? idea : `${idea ?? ''} ${request}`, n);
      return {
        who: `an adult: ${model.driver}`,
        outfit: DRESS[n]!,
        beast,
        vehicle: beastWords(beast, idea),
        colour: COLOURS[n]!,
      };
    }
    return {
      who: model.closed ? 'an athletic adult of about forty' : `an adult: ${model.driver}`,
      outfit: DRESS[n]!,
      vehicle:
        ride === 'runner'
          ? 'none'
          : (plain(
              `${model.vehicle}; all of it in ${PAINT[n]}${idea ? `. The idea of it: ${idea}` : ''}`,
              3,
              520,
            ) ?? model.vehicle),
      colour: COLOURS[n]!,
    };
  };
  const surface = (from: { like: string; tones: Tones } | undefined) =>
    from
      ? { look: from.like, ...from.tones }
      : { look: 'plain painted stone', dark: '#4a4552', light: '#b0a8b4' };
  const { surfaces } = template;
  return {
    ride,
    place,
    setting: plain(identity?.worldConcept ?? design.tagline, 3, 220) ?? 'a wild land of races',
    player: {
      ...racer('player', 0, identity?.playerCraftConcept),
      who: 'an athletic adult of about thirty',
      outfit: plain(design.heroConcept, 3, 420) ?? DRESS[0],
    },
    rivals: Object.fromEntries(
      RIVALS.map((slot, n) => [
        slot,
        {
          body: RIVAL_BODIES[n]!,
          ...racer(RIVAL_BODIES[n]!, n + 1, identity?.rivalCrafts[n]?.vehicleConcept),
        },
      ]),
    ) as Racing2World['rivals'],
    champion: 'rival4',
    skies: Object.fromEntries(
      RACING2_RACES.map((race, n) => [
        race,
        { view: template.sky.like, ...template.sky.tones[n]! },
      ]),
    ) as Racing2World['skies'],
    surfaces: {
      track: surface(place === 'land' && ride === 'runner' ? surfaces.trail : surfaces.road),
      ground: surface(surfaces.ground ?? surfaces.inner),
      side: surface(surfaces.rock),
      beyond: surface(surfaces.inner ?? surfaces.ground),
      water: surface(WATER),
    },
    objects: Object.fromEntries(
      PROP_CELLS.map((cell) => [cell, template.objects[cell]?.like ?? 'none at all']),
    ) as Racing2World['objects'],
    lamp: place === 'city' ? 'yes' : 'no',
    music: {
      level1: { mood: themeMood, bpm: fast(0), key },
      level2: { mood: `${themeMood}, quicker and bolder`, bpm: fast(8), key },
      level3: { mood: `${themeMood}, tense and relentless`, bpm: fast(16), key },
      boss: { mood: bossMood, bpm: fast(26), key },
    },
    scenes: {
      intro:
        'early morning light at the start of the track. {hero} stands ready beside it, pulling on a glove and looking ahead with a determined smile.',
      boss: 'a tense, golden moment at the starting line of the last race. {hero} on the left and {boss} on the right are side by side, turned towards each other, sizing each other up.',
      victory:
        'warm evening light and falling paper streamers. {hero} raises both arms and laughs beside the finishing line, while a happy crowd cheers behind.',
      defeat:
        'quiet blue evening. {hero} sits at the side of the empty track, tired, elbows on the knees, looking up at a thin line of warm light in the sky: sad but hopeful, nobody is hurt.',
    },
  };
}

/** A text that was stopped by its limit breaks off, often in a stray letter or
 * sign ("with polished amber-g9"): it goes back to its last whole phrase. */
function whole(value: string, most: number): string {
  if (value.length < most) return value;
  const phrase = Math.max(...['. ', '; ', ', '].map((end) => value.lastIndexOf(end)));
  return value.slice(0, phrase > most / 2 ? phrase : value.lastIndexOf(' ')).trim();
}
/** Every text of an answer that filled its limit, made whole. */
function unbroken(answer: unknown, schema: Record<string, unknown>): unknown {
  if (typeof answer === 'string' && !schema.pattern && !schema.enum)
    return whole(answer, Number(schema.maxLength ?? Infinity));
  if (typeof answer !== 'object' || answer === null) return answer;
  if (Array.isArray(answer))
    return answer.map((item) => unbroken(item, (schema.items ?? {}) as Record<string, unknown>));
  const parts = (schema.properties ?? {}) as Record<string, Record<string, unknown>>;
  return Object.fromEntries(
    Object.entries(answer).map(([name, part]) => [
      name,
      parts[name] ? unbroken(part, parts[name]) : part,
    ]),
  );
}

type Answer = Partial<Record<string, unknown>>;

/** The answer without what it says of a place, or a ride, that this game cannot
 * have: those words are about other shapes. */
function allowed(given: Answer, asked: Racing2Ask): Answer {
  const left = { ...given };
  const elsewhere = (SCENERIES as readonly unknown[]).includes(given.place)
    ? !(placesFor(asked) as readonly unknown[]).includes(given.place)
    : false;
  if (elsewhere)
    for (const part of ['place', 'skies', 'surfaces', 'objects', 'lamp', 'city', 'things'])
      delete left[part];
  const otherwise = (RACING2_RIDES as readonly unknown[]).includes(given.ride)
    ? !(ridesFor(asked) as readonly unknown[]).includes(given.ride)
    : false;
  if (!otherwise) return left;
  delete left.ride;
  const bare = (racer: unknown) =>
    typeof racer === 'object' && racer ? { ...racer, vehicle: undefined } : racer;
  left.player = bare(given.player);
  if (typeof given.rivals === 'object' && given.rivals)
    left.rivals = Object.fromEntries(
      Object.entries(given.rivals).map(([slot, racer]) => [slot, bare(racer)]),
    );
  return left;
}

/** The model's answer as a world every later step can rely on. */
export function settledWorld(
  answer: unknown,
  design: DesignDoc,
  asked: Racing2Ask = {},
): Racing2World {
  const given = allowed((answer ?? {}) as Answer, asked);
  const one = <T extends string>(of: readonly T[], value: unknown, or: T): T =>
    of.includes(value as T) ? (value as T) : or;
  // What it leaves out is filled for the ride and the place it did choose.
  const [ride, place] = chosen(design, asked);
  const base = worldIn(
    design,
    one(ridesFor(asked), given.ride, ride),
    one(placesFor(asked), given.place, place),
    asked.request,
  );
  const schema = racing2WorldSchema(asked);
  const words = unbroken(given, schema);
  // The base has six objects whether or not they were asked for.
  const known = racing2WorldSchema({ ...asked, tailored: false });
  const world = hexed(overlay(base, words, known), base);
  if (asked.tailored) world.tailored = tailoredFor(world, words);
  // Each model is one rival's: who asks for a taken one gets a free one.
  const taken = new Set<RivalBody>();
  const late: Racing2Rival[] = [];
  for (const slot of RIVALS) {
    const { body } = world.rivals[slot];
    if (taken.has(body)) late.push(slot);
    else taken.add(body);
  }
  for (const slot of late) {
    const body = RIVAL_BODIES.find((free) => !taken.has(free))!;
    taken.add(body);
    // Its words are about another model's parts.
    const n = RIVALS.indexOf(slot);
    const model = RIDES[world.ride].bodies[body];
    world.rivals[slot] = {
      ...world.rivals[slot],
      body,
      // A rider's model says nothing of the animal.
      ...(world.ride === 'runner' || isRacing2Creatures(world.ride)
        ? {}
        : { vehicle: `${model.vehicle}; all of it in ${PAINT[n + 1]}` }),
    };
  }
  const { ride: moves } = world;
  if (isRacing2Creatures(moves))
    for (const [n, slot] of (['player', ...RIVALS] as const).entries()) {
      const racer = slot === 'player' ? world.player : world.rivals[slot];
      const { player, rivals } = (words ?? {}) as Partial<Pick<Racing2World, 'player' | 'rivals'>>;
      const said = slot === 'player' ? player : rivals?.[slot];
      // Only the one it chose, or both it and its words from the design, fit
      // together.
      const kept = said?.beast ?? (said?.vehicle ? undefined : racer.beast);
      if (kept && beastsOf(moves).includes(kept)) continue;
      // It named none, or one that cannot move like this: its words may still
      // say which it is.
      racer.beast = beastFor(moves, racer.vehicle, n);
      if (!BEASTS[racer.beast].named.test(racer.vehicle)) racer.vehicle = beastWords(racer.beast);
    }
  if (world.ride === 'runner')
    for (const racer of [world.player, ...Object.values(world.rivals)]) racer.vehicle = 'none';
  for (const [scene, who] of [
    ['intro', '{hero}'],
    ['boss', '{hero}'],
    ['boss', '{boss}'],
    ['victory', '{hero}'],
    ['defeat', '{hero}'],
  ] as const)
    if (!world.scenes[scene].includes(who)) world.scenes[scene] += ` ${who} is there.`;
  return world;
}

/** Every colour that is not one replaced by the design's own, and the lights
 * and shadows of each surface the right way round and apart. */
function hexed(world: Racing2World, base: Racing2World): Racing2World {
  const hex = new RegExp(HEX);
  const fixed = <T>(value: T, or: T): T => {
    if (typeof value === 'string')
      return typeof or === 'string' && hex.test(or) && !hex.test(value) ? or : value;
    if (typeof value !== 'object' || value === null) return value;
    return Object.fromEntries(
      Object.entries(value).map(([name, part]) => [
        name,
        fixed(part, (or as Record<string, unknown>)[name]),
      ]),
    ) as T;
  };
  const made = fixed(world, base);
  for (const name of SURFACES) {
    const { dark, light } = made.surfaces[name];
    if (lightness(light) - lightness(dark) >= 24) continue;
    if (lightness(dark) - lightness(light) >= 24)
      made.surfaces[name] = { ...made.surfaces[name], dark: light, light: dark };
    else
      made.surfaces[name] = {
        ...made.surfaces[name],
        dark: shaded(dark, 0.62),
        light: shaded(light, 1.38),
      };
  }
  return made;
}
const parts = (hex: string) => [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16));
const lightness = (hex: string) => {
  const [r, g, b] = parts(hex) as [number, number, number];
  return 0.3 * r + 0.55 * g + 0.15 * b;
};
const shaded = (hex: string, k: number) =>
  `#${parts(hex)
    .map((v) =>
      Math.round(Math.max(0, Math.min(255, k > 1 ? v + (255 - v) * (k - 1) : v * k)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;

/** The first racer had three courses, and the design still works their names
 * into its races ("Clover Ember Loop", "tight ember hairpins", on the course
 * "ember"). Here every race has a track of its own, so the word means nothing. */
function withoutCourse(words: string, course: string): string {
  const found = new RegExp(`(^|[.!?:] )?\\b(an? )?${course}\\b[ -]?(\\w)?`, 'gi');
  return words
    .replace(found, (_, starts?: string, article?: string, next = '') => {
      const a = article ? `${/[aeiou]/i.test(next) ? 'an' : 'a'} ` : '';
      const rest = `${a}${next}`;
      return `${starts ?? ''}${starts === undefined ? rest : rest.charAt(0).toUpperCase() + rest.slice(1)}`;
    })
    .trim();
}
/** The cup as its players read it: races without the old courses' names, intros
 * that do not repeat the name above them, and a title that does not break off. */
export function worded(spec: RacingSpec): RacingSpec {
  const names = spec.levels.map(({ name, template }) => {
    const bare = withoutCourse(name, template);
    return bare.split(' ').length > 1 ? bare : name;
  });
  const renamed = (words: string) =>
    spec.levels.reduce((said, { name }, n) => said.replaceAll(name, names[n]!), words);
  const levelIntros = spec.story.levelIntros.map((said, n) => {
    const { template } = spec.levels[n] ?? {};
    const intro = renamed(said);
    const after = intro.startsWith(`${names[n]}: `) ? intro.slice(names[n]!.length + 2) : intro;
    return template ? withoutCourse(after, template) : after;
  });
  // A title stopped by its limit ends in a word with a stray sign in it.
  const { title } = spec.boss;
  const last = title.lastIndexOf(' ');
  const cut = title.length >= 24 && last > 0 && /[^\w'.!?-]/.test(title.slice(last + 1));
  return {
    ...spec,
    levels: spec.levels.map((level, n) => ({ ...level, name: names[n]! })),
    story: {
      ...spec.story,
      intro: spec.story.intro.map(renamed),
      levelIntros,
      bossIntro: renamed(spec.story.bossIntro),
      victory: spec.story.victory.map(renamed),
      defeat: spec.story.defeat.map(renamed),
    },
    boss: {
      ...spec.boss,
      title: cut ? title.slice(0, last) : title,
    },
  };
}

/** The cup's spec with the champion who was painted in it: the last race is run
 * against them, at the pace that was written for whoever it was. */
export function castInto(spec: RacingSpec, { champion }: Racing2World): RacingSpec {
  const at = RIVALS.indexOf(champion);
  const last = spec.levels.length - 1;
  const was = spec.boss.rivalIndex - 1;
  const rivals = spec.levels[last]?.rivals;
  if (at === was || !rivals?.[at] || !rivals[was]) return spec;
  const swapped = rivals.map((rival, n) => ({
    ...rival,
    topScale: rivals[n === at ? was : n === was ? at : n]!.topScale,
  }));
  const [before, now] = [rivals[was]!.name, rivals[at]!.name];
  const renamed = (words: string) =>
    before && words.toUpperCase().includes(before.toUpperCase())
      ? words.replace(new RegExp(before.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), now)
      : words;
  return {
    ...spec,
    levels: spec.levels.map((level, n) => (n === last ? { ...level, rivals: swapped } : level)),
    boss: { ...spec.boss, name: now, rivalIndex: at + 1, title: renamed(spec.boss.title) },
  };
}
